import { CHANNELS, EVENTS, VARIABLES } from './events.js';
import { ProviderError } from './errors.js';
import { normalizePhone } from './providers.js';
import { SENDDESK_LIVE_SENDING_APPROVED } from './config-store.js';

const safeString = (value, max = 300) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const fail = (status, error, code) => { throw new ProviderError(error, { status, code }); };

export function notificationRoutes({ json, readBody, requireAdmin, system, audit = () => {} }) {
  const guard = fn => async (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    try { await fn(req, res, admin); }
    catch (error) {
      if (error?.status) return json(res, error.status, { error: error.message, ...(error.code ? { code: error.code } : {}) });
      throw error;
    }
  };
  const clientFor = (channel) => system.manager.client(channel);

  return {
    'GET /api/admin/notifications': guard(async (_req, res) => {
      json(res, 200, { ...system.config.getAll(), deliveries: system.logger.summary(), indiaMail: { available: false, docsUrl: 'https://indiamail.toolsnetwork.online/?i=1#developers' } });
    }),

    'PUT /api/admin/notifications/provider': guard(async (req, res, admin) => {
      const body = await readBody(req);
      const provider = safeString(body.provider, 20);
      const saved = system.config.saveProvider(provider, body.settings || {});
      audit(req, 'admin.notification.provider', { user: admin, msg: `${provider}:${saved.enabled ? 'enabled' : 'disabled'}` });
      json(res, 200, { provider: saved });
    }),

    'POST /api/admin/notifications/test-connection': guard(async (req, res, admin) => {
      const body = await readBody(req);
      const provider = safeString(body.provider, 20);
      const result = await system.manager.testConnection(provider);
      audit(req, 'admin.notification.test-connection', { user: admin, msg: provider });
      json(res, 200, result);
    }),

    'POST /api/admin/notifications/test-message': guard(async (req, res, admin) => {
      const body = await readBody(req);
      const channel = safeString(body.channel, 20);
      if (!CHANNELS.includes(channel)) return json(res, 400, { error: 'unknown channel' });
      if (channel === 'whatsapp' && !SENDDESK_LIVE_SENDING_APPROVED) return json(res, 409, { error: 'SendDesk live WhatsApp sending is disabled until official WhatsApp Business Platform approval and compliance are verified.', code: 'senddesk-approval-unverified' });
      const settings = system.config.state.providers[channel];
      const requested = safeString(body.recipient, 254);
      const allowedRecipient = channel === 'email' ? settings.testRecipient : settings.testPhone;
      // Test sends cannot target arbitrary users: the configured, admin-controlled test address
      // is the only destination accepted, even if the browser sends a different one.
      const recipient = requested && requested === allowedRecipient ? requested : allowedRecipient;
      if (!recipient) return json(res, 400, { error: 'configure a test recipient first' });
      const content = safeString(body.content, channel === 'sms' ? 1200 : 4000);
      const result = await system.manager.testSend(channel, { recipient, event: EVENTS.includes(body.event) ? body.event : 'user.registered', content, variables: body.variables });
      audit(req, 'admin.notification.test-message', { user: admin, msg: `${channel}:${result.delivery?.status || 'accepted'}` });
      json(res, 200, result);
    }),

    'GET /api/admin/notifications/sms/status': guard(async (req, res, admin) => {
      const url = new URL(req.url, 'http://x');
      const id = safeString(url.searchParams.get('id'), 120);
      if (!id) return json(res, 400, { error: 'request ID required' });
      const result = await clientFor('sms').getStatus(id);
      system.config.updateProviderState('sms', { lastSuccessAt: Date.now(), lastError: null, status: 'connected' });
      audit(req, 'admin.notification.sms-status', { user: admin, msg: result.status });
      json(res, 200, result);
    }),

    'GET /api/admin/notifications/whatsapp/sessions': guard(async (_req, res) => json(res, 200, { sessions: await clientFor('whatsapp').listSessions() })),
    'POST /api/admin/notifications/whatsapp/start': guard(async (req, res, admin) => {
      if (!SENDDESK_LIVE_SENDING_APPROVED) return json(res, 409, { error: 'WhatsApp pairing is disabled until SendDesk official-provider approval and compliance are verified.', code: 'senddesk-approval-unverified' });
      const p = system.config.state.providers.whatsapp;
      const result = await clientFor('whatsapp').startSession(p.sessionId);
      system.config.updateProviderState('whatsapp', { sessionStatus: result.status || 'STARTING', lastSuccessAt: Date.now(), lastError: null });
      audit(req, 'admin.notification.whatsapp.start', { user: admin, msg: result.status || 'started' });
      json(res, 200, result);
    }),
    'GET /api/admin/notifications/whatsapp/qr': guard(async (_req, res) => {
      if (!SENDDESK_LIVE_SENDING_APPROVED) return json(res, 409, { error: 'WhatsApp pairing is disabled until SendDesk official-provider approval and compliance are verified.', code: 'senddesk-approval-unverified' });
      const p = system.config.state.providers.whatsapp;
      const qr = await clientFor('whatsapp').getQr(p.sessionId);
      json(res, 200, qr, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    }),
    'GET /api/admin/notifications/whatsapp/status': guard(async (_req, res) => {
      const p = system.config.state.providers.whatsapp;
      const result = await clientFor('whatsapp').sessionStatus(p.sessionId);
      system.config.updateProviderState('whatsapp', { sessionStatus: result.status, lastSuccessAt: Date.now(), lastError: null, status: 'connected' });
      json(res, 200, result);
    }),
    'POST /api/admin/notifications/whatsapp/stop': guard(async (req, res, admin) => {
      const p = system.config.state.providers.whatsapp;
      const result = await clientFor('whatsapp').stopSession(p.sessionId);
      system.config.updateProviderState('whatsapp', { sessionStatus: result.status, status: 'disconnected', lastSuccessAt: Date.now(), lastError: null });
      audit(req, 'admin.notification.whatsapp.stop', { user: admin, msg: result.status });
      json(res, 200, result);
    }),
    'GET /api/admin/notifications/whatsapp/wallet': guard(async (_req, res) => {
      const service = clientFor('whatsapp');
      const [balance, pricing] = await Promise.all([service.walletBalance(), service.walletPricing()]);
      system.config.updateProviderState('whatsapp', { wallet: balance, pricing, lastSuccessAt: Date.now(), lastError: null });
      json(res, 200, { balance, pricing });
    }),
    'POST /api/admin/notifications/whatsapp/wallet/order': guard(async (req, res, admin) => {
      const body = await readBody(req);
      const result = await clientFor('whatsapp').createWalletOrder({ amount: body.amount, customerMobile: body.customerMobile });
      audit(req, 'admin.notification.whatsapp.wallet-order', { user: admin, msg: `₹${result.amount}` });
      json(res, 200, result);
    }),
    'POST /api/admin/notifications/whatsapp/wallet/verify-order': guard(async (req, res, admin) => {
      const body = await readBody(req);
      const result = await clientFor('whatsapp').verifyWalletOrder(body.orderId);
      audit(req, 'admin.notification.whatsapp.wallet-verify', { user: admin, msg: result.status });
      json(res, 200, result);
    }),
    'POST /api/admin/notifications/whatsapp/check-number': guard(async (req, res) => {
      const body = await readBody(req);
      const p = system.config.state.providers.whatsapp;
      json(res, 200, await clientFor('whatsapp').checkNumber(body.phone, p.sessionId));
    }),

    'PUT /api/admin/notifications/events': guard(async (req, res, admin) => {
      const body = await readBody(req);
      if (!body.events || typeof body.events !== 'object') return json(res, 400, { error: 'event channel settings required' });
      const events = system.config.updateEvents(body.events);
      audit(req, 'admin.notification.events', { user: admin, msg: 'channel rules updated' });
      json(res, 200, { events });
    }),
    'PUT /api/admin/notifications/templates': guard(async (req, res, admin) => {
      const body = await readBody(req);
      try {
        const templates = system.config.updateTemplates(body.templates);
        audit(req, 'admin.notification.templates', { user: admin, msg: 'templates updated' });
        json(res, 200, { templates });
      } catch (error) {
        if (error?.status) return json(res, error.status, { error: error.message, code: error.code });
        throw error;
      }
    }),
    'POST /api/admin/notifications/templates/restore': guard(async (req, res, admin) => {
      const templates = system.config.restoreTemplates();
      audit(req, 'admin.notification.templates.restore', { user: admin });
      json(res, 200, { templates });
    }),
    'GET /api/admin/notifications/deliveries': guard(async (req, res) => {
      const query = new URL(req.url, 'http://x').searchParams;
      const channel = safeString(query.get('channel'), 20);
      const status = safeString(query.get('status'), 20);
      if (channel && !CHANNELS.includes(channel)) return json(res, 400, { error: 'invalid channel' });
      if (status && !['pending', 'accepted', 'delivered', 'failed', 'unknown'].includes(status)) return json(res, 400, { error: 'invalid status' });
      const rows = system.logger.list({
        channel, status, user: safeString(query.get('user'), 80),
        from: Number(query.get('from')) || null, to: Number(query.get('to')) || null,
        limit: Number(query.get('limit')) || 100,
      });
      json(res, 200, { deliveries: rows, summary: system.logger.summary() });
    }),

    'POST /api/admin/notifications/preview': guard(async (req, res) => {
      const body = await readBody(req);
      if (!EVENTS.includes(body.event) || !CHANNELS.includes(body.channel)) return json(res, 400, { error: 'event and channel are required' });
      const content = safeString(body.content, body.channel === 'sms' ? 1200 : 4000);
      const checked = system.manager.templates.validate(content, body.channel);
      if (!checked.ok) return json(res, 400, { error: checked.error });
      const variables = body.variables && typeof body.variables === 'object' ? body.variables : {};
      const rendered = checked.content.replace(/{{\s*([^{}\s]+)\s*}}/g, (_all, key) => VARIABLES.includes(key) ? safeString(String(variables[key] ?? ''), 500) : '');
      json(res, 200, { preview: rendered });
    }),
  };
}
