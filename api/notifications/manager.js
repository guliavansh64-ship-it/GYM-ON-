import crypto from 'node:crypto';
import { CHANNELS, EVENTS } from './events.js';
import { SmsGatewayService, SendDeskWhatsAppService, IndiaMailEmailService, normalizePhone } from './providers.js';
import { ProviderError } from './errors.js';
import { NotificationTemplateService } from './template-service.js';
import { SENDDESK_LIVE_SENDING_APPROVED } from './config-store.js';

const safeText = (value, max = 300) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, max);
const toDate = value => {
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).toISOString().slice(0, 10);
  if (typeof value === 'string' && value) return value.slice(0, 10);
  return '';
};

export class NotificationManager {
  constructor({ config, logger, users, now = Date.now, fetchImpl = globalThis.fetch }) {
    this.config = config;
    this.logger = logger;
    this.users = users;
    this.now = now;
    this.fetch = fetchImpl;
    this.templates = new NotificationTemplateService(config);
    this.email = new IndiaMailEmailService();
    this.processing = false;
    this.timers = new Map();
    this.testRates = new Map();
  }

  client(channel) {
    if (channel === 'sms') {
      const p = this.config.state.providers.sms;
      return new SmsGatewayService({ apiKey: p.apiKey, fetchImpl: this.fetch });
    }
    if (channel === 'whatsapp') {
      const p = this.config.state.providers.whatsapp;
      return new SendDeskWhatsAppService({ apiKey: p.apiKey, sessionId: p.sessionId, fetchImpl: this.fetch });
    }
    if (channel === 'email') return this.email;
    return null;
  }

  async testConnection(provider) {
    const p = this.config.state.providers[provider];
    if (!p || provider === 'email') throw new ProviderError('IndiaMail API contract is not verified.', { status: 503, code: 'documentation-unavailable' });
    const service = this.client(provider);
    try {
      const result = provider === 'sms' ? await service.getBalance() : await service.listSessions();
      const now = this.now();
      this.config.updateProviderState(provider, {
        lastTestAt: now, lastSuccessAt: now, lastError: null, status: 'connected',
        ...(provider === 'sms' ? { usage: result } : {}),
      });
      return { ok: true, provider, result, testedAt: now };
    } catch (error) {
      this.config.updateProviderState(provider, {
        lastTestAt: this.now(), lastError: error?.message || 'Connection test failed.', status: 'disconnected',
      });
      throw error;
    }
  }

  eventVariables(user, data = {}) {
    const contacts = user?.contacts || {};
    const active = this.users().find(x => x.id === user?.id) || user || {};
    return {
      user_name: safeText(active.name, 80),
      user_email: contacts.email?.verifiedAt ? safeText(contacts.email.address, 254) : '',
      user_phone: contacts.phone?.verifiedAt ? safeText(contacts.phone.number, 80) : '',
      plan_name: safeText(data.plan_name ?? data.planName ?? '', 100),
      plan_price: safeText(data.plan_price ?? data.planPrice ?? '', 60),
      expiry_date: toDate(data.expiry_date ?? data.expiryDate),
      remaining_days: Number.isFinite(data.remaining_days) ? String(Math.max(0, Math.min(3650, Math.floor(data.remaining_days)))) : '',
      renewal_link: safeText(data.renewal_link ?? data.renewalLink ?? '', 400),
      transaction_id: safeText(data.transaction_id ?? data.transactionId ?? '', 100),
    };
  }

  recipient(user, channel) {
    const contacts = user?.contacts || {};
    if (channel === 'sms' || channel === 'whatsapp') {
      const row = contacts.phone;
      if (!row?.verifiedAt || !normalizePhone(row.number)) return null;
      return normalizePhone(row.number);
    }
    if (channel === 'email') {
      const row = contacts.email;
      if (!row?.verifiedAt || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(row.address || ''))) return null;
      return row.address;
    }
    return null;
  }

  consented(user, channel, event) {
    if (event.startsWith('contact.')) return true;
    const pref = user?.notificationPreferences;
    return pref?.transactional?.[channel] === true;
  }

  async enqueueEvent(user, event, idempotencyKey, data = {}) {
    if (!EVENTS.includes(event) || !user?.id) return { skipped: true, reason: 'invalid-event' };
    const key = `${safeText(idempotencyKey, 180)}:${user.id}`;
    if (this.logger.hasEvent(key)) return { duplicate: true, queued: 0 };
    const eventChannels = this.config.state.events[event] || {};
    const providerOn = this.config.state.providers;
    const variables = this.eventVariables(user, data);
    // Do not copy contact addresses into the durable queue. They are re-read from the user's
    // verified contact record when the job is sent; only event-specific fields are persisted.
    const queueVariables = Object.fromEntries(['plan_name', 'plan_price', 'expiry_date', 'remaining_days', 'renewal_link', 'transaction_id']
      .map(name => [name, variables[name]]));
    let queued = 0;
    for (const channel of CHANNELS) {
      if (channel === 'whatsapp' && !SENDDESK_LIVE_SENDING_APPROVED) continue;
      if (!eventChannels[channel] || !this.config.state.templates[event]?.[channel]?.enabled || !providerOn[channel]?.enabled) continue;
      if (!this.consented(user, channel, event)) continue;
      const recipient = this.recipient(user, channel);
      if (!recipient) continue;
      const rendered = this.templates.render(event, channel, variables);
      if (!rendered) continue;
      const result = this.logger.enqueue({
        dedupeKey: `${key}:${channel}`, event, channel, userId: user.id,
        variables: queueVariables,
      });
      if (result.queued) queued += 1;
    }
    this.logger.markEvent(key);
    return { queued, duplicate: false };
  }

  async testSend(channel, { recipient, event, variables, content } = {}) {
    if (!CHANNELS.includes(channel)) throw new ProviderError('Unknown notification channel.', { status: 400, code: 'invalid-channel' });
    if (channel === 'whatsapp' && !SENDDESK_LIVE_SENDING_APPROVED) throw new ProviderError('SendDesk live WhatsApp sending is disabled until official WhatsApp Business Platform approval and compliance are verified.', { status: 409, code: 'senddesk-approval-unverified' });
    const p = this.config.state.providers[channel];
    if (!p?.enabled) throw new ProviderError('Enable and configure this notification service first.', { status: 409, code: 'service-disabled' });
    const target = safeText(recipient || (channel === 'email' ? p.testRecipient : p.testPhone), 254);
    if (!target) throw new ProviderError('Set an admin-controlled test recipient first.', { status: 400, code: 'missing-test-recipient' });
    const ev = EVENTS.includes(event) ? event : 'user.registered';
    const sample = {
      user_name: 'GymOn Admin', user_email: target.includes('@') ? target : '', user_phone: target.includes('@') ? '' : target,
      plan_name: 'Test plan', plan_price: '₹0', expiry_date: new Date(this.now() + 86400000).toISOString().slice(0, 10),
      remaining_days: 1, renewal_link: '', transaction_id: 'TEST-ONLY',
    };
    const variablesForTest = { ...sample, ...(variables && typeof variables === 'object' ? variables : {}) };
    const message = typeof content === 'string'
      ? this.templates.renderContent(content, channel, variablesForTest)
      : this.templates.render(ev, channel, variablesForTest);
    if (!message) throw new ProviderError('A valid test message is required.', { status: 400, code: 'invalid-template' });
    const rateKey = `${channel}:${target}`;
    const allowedAt = this.testRates.get(rateKey) || 0;
    if (allowedAt > this.now()) throw new ProviderError('Wait before sending another test message to this recipient.', { status: 429, code: 'test-rate-limited' });
    this.testRates.set(rateKey, this.now() + 10000);
    if (this.testRates.size > 1000) for (const [key, until] of this.testRates) if (until <= this.now()) this.testRates.delete(key);
    const service = this.client(channel);
    const delivery = this.logger.begin({ id: 'test', dedupeKey: `admin-test:${this.now()}:${crypto.randomBytes(6).toString('hex')}`, channel, event: 'admin.test', userId: '' }, {
      userId: null, userName: 'GymOn admin test', event: 'admin.test', channel, recipient: target, templateId: ev, provider: channel,
    });
    try {
      let result;
      if (channel === 'sms') result = await service.sendSms({ phoneNumber: target, message, simSlot: p.simSlot, priority: p.priority });
      else if (channel === 'whatsapp') result = await service.sendText({ phoneNumber: target, text: message, sessionId: p.sessionId });
      else result = await this.email.send({ to: target, text: message });
      const saved = this.logger.updateDelivery(delivery.id, {
        status: result.status || 'accepted', providerMessageId: result.requestId || result.messageId || null,
        providerStatus: result.providerStatus || result.deliveryReceipt || null,
        deliveredAt: result.status === 'delivered' ? this.now() : null,
      });
      this.config.updateProviderState(channel, { lastTestAt: this.now(), lastSuccessAt: this.now(), lastError: null, status: 'connected' });
      this.logger.discardJob({ id: 'test' });
      return { ok: true, delivery: saved, providerResult: result };
    } catch (error) {
      this.logger.updateDelivery(delivery.id, { status: error.outcomeUnknown ? 'unknown' : 'failed', error: error.message, providerStatus: error.code });
      this.config.updateProviderState(channel, { lastTestAt: this.now(), lastError: error.message, status: 'disconnected' });
      this.logger.discardJob({ id: 'test' });
      throw error;
    }
  }

  async processQueue() {
    if (this.processing) return;
    this.processing = true;
    try {
      for (const job of this.logger.dueJobs(this.now())) {
        if (job.channel === 'whatsapp' && !SENDDESK_LIVE_SENDING_APPROVED) {
          this.logger.finishJob(job);
          continue;
        }
        const user = this.users().find(row => row.id === job.userId);
        const p = this.config.state.providers[job.channel];
        const recipient = this.recipient(user, job.channel);
        if (!user || !recipient || !this.consented(user, job.channel, job.event) || !p?.enabled) {
          this.logger.finishJob(job);
          continue;
        }
        const variables = this.eventVariables(user, job.variables || {});
        const text = this.templates.render(job.event, job.channel, variables);
        if (!text) {
          this.logger.finishJob(job);
          continue;
        }
        const delayKey = `${job.channel}:${user.id}`;
        const until = this.timers.get(delayKey) || 0;
        if (until > this.now()) continue;
        this.timers.set(delayKey, this.now() + 1000);
        const row = this.logger.begin(job, {
          userId: user.id, userName: user.name, event: job.event, channel: job.channel,
          recipient, templateId: job.event, provider: job.channel,
        });
        try {
          let result;
          const service = this.client(job.channel);
          if (job.channel === 'sms') result = await service.sendSms({ phoneNumber: recipient, message: text, simSlot: p.simSlot, priority: p.priority });
          else if (job.channel === 'whatsapp') result = await service.sendText({ phoneNumber: recipient, text, sessionId: p.sessionId });
          else result = await service.send({ to: recipient, text });
          this.logger.updateDelivery(row.id, {
            status: result.status || 'accepted', providerMessageId: result.requestId || result.messageId || null,
            providerStatus: result.providerStatus || result.deliveryReceipt || null,
            deliveredAt: result.status === 'delivered' ? this.now() : null,
          });
          this.logger.finishJob(job);
          this.config.updateProviderState(job.channel, { lastSuccessAt: this.now(), lastError: null, status: 'connected' });
        } catch (error) {
          this.logger.updateDelivery(row.id, {
            status: error.outcomeUnknown ? 'unknown' : error.retryAfterMs ? 'pending' : 'failed',
            error: error.message, providerStatus: error.code, retryCount: job.attempts + (error.retryAfterMs ? 1 : 0),
          });
          if (error.retryAfterMs) this.logger.finishJob(job, { retryAfterMs: error.retryAfterMs });
          else this.logger.finishJob(job);
          this.config.updateProviderState(job.channel, { lastError: error.message, status: 'disconnected' });
        }
      }
    } finally {
      this.processing = false;
    }
  }

  start(intervalMs = 5000) {
    if (this.queueTimer) return;
    this.queueTimer = setInterval(() => this.processQueue().catch(() => {}), intervalMs);
    this.queueTimer.unref?.();
    this.processQueue().catch(() => {});
  }

  stop() { clearInterval(this.queueTimer); this.queueTimer = null; }
}
