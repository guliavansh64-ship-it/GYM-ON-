import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SmsGatewayService, SendDeskWhatsAppService, normalizePhone } from '../notifications/providers.js';
import { ProviderError } from '../notifications/errors.js';

function reply(status, data, headers = {}) {
  return {
    ok: status >= 200 && status < 300, status,
    headers: { get: name => headers[name.toLowerCase()] || null },
    text: async () => JSON.stringify(data),
  };
}

test('phone normalization accepts international and local digit strings without changing digits', () => {
  assert.equal(normalizePhone('+91 98765-43210'), '+919876543210');
  assert.equal(normalizePhone('9876543210'), '9876543210');
  assert.equal(normalizePhone('not a number'), null);
  assert.equal(normalizePhone('123'), null);
});

test('SMS send uses documented X-API-Key and request body; only documented delivery receipt means delivered', async () => {
  let request;
  const service = new SmsGatewayService({ apiKey: 'secret-test', fetchImpl: async (url, opts) => {
    request = { url, opts };
    return reply(200, { status: 'SUCCESS', requestId: 'sms_123', recipient: '+919876543210', simSlot: 1, deliveryReceipt: 'PENDING' });
  } });
  const result = await service.sendSms({ phoneNumber: '+919876543210', message: 'Test only', simSlot: 1, priority: 'NORMAL' });
  assert.equal(request.url, 'https://api.smsgatewayoffical.online/api/send-sms');
  assert.equal(request.opts.headers['X-API-Key'], 'secret-test');
  assert.deepEqual(JSON.parse(request.opts.body), { phoneNumber: '+919876543210', message: 'Test only', simSlot: 1, priority: 'NORMAL' });
  assert.equal(result.status, 'accepted');
  assert.equal(result.requestId, 'sms_123');
});

test('SMS delivery receipt and status lookup preserve explicit delivered state and device usage', async () => {
  const calls = [];
  const service = new SmsGatewayService({ apiKey: 'k', fetchImpl: async url => {
    calls.push(url);
    if (url.endsWith('/api/balance')) return reply(200, { status: 'ACTIVE', deviceOnline: true, batteryPercent: 86, dailyLimit: 5000, sentToday: 14, activeSimSlots: 2 });
    return reply(200, { requestId: 'sms_123', status: 'DELIVERED', deliveredAt: 1728130092450, carrierACK: 'RADIO_ACK_SUCCESS' });
  } });
  assert.deepEqual(await service.getStatus('sms_123'), {
    requestId: 'sms_123', status: 'delivered', providerStatus: 'DELIVERED', deliveredAt: 1728130092450,
    carrierACK: 'RADIO_ACK_SUCCESS', signalRssiDbm: null,
  });
  assert.equal((await service.getBalance()).deviceOnline, true);
  assert.ok(calls.some(url => url.endsWith('/api/status/sms_123')));
});

test('SMS documented provider errors map to safe status and messages without echoing response bodies or key', async () => {
  for (const [status, code] of [[400, 'invalid-parameters'], [401, 'invalid-api-key'], [429, 'rate-limited'], [503, 'device-offline']]) {
    const service = new SmsGatewayService({ apiKey: 'DO-NOT-ECHO', fetchImpl: async () => reply(status, { error: 'DO-NOT-ECHO' }, { 'retry-after': '3' }) });
    await assert.rejects(service.getBalance(), error => error instanceof ProviderError && error.code === code && !error.message.includes('DO-NOT-ECHO'));
  }
});

test('SendDesk detailed text schema uses chatId/text and PENDING stays pending', async () => {
  let call;
  const service = new SendDeskWhatsAppService({ apiKey: 'senddesk-test', fetchImpl: async (url, opts) => {
    call = { url, opts };
    return reply(200, { success: true, id: 'true_91_3EB0', timestamp: 1731555000, status: 'PENDING' });
  } });
  const result = await service.sendText({ phoneNumber: '919876543210', text: 'GymOn test only' });
  assert.equal(new URL(call.url).pathname, '/api/message/send-text');
  assert.equal(new URL(call.url).searchParams.get('sessionId'), 'default');
  assert.equal(call.opts.headers['X-API-Key'], 'senddesk-test');
  assert.deepEqual(JSON.parse(call.opts.body), { chatId: '919876543210@c.us', text: 'GymOn test only' });
  assert.equal(result.status, 'pending');
});

test('SendDesk media/poll schemas use detailed documented fields', async () => {
  const bodies = [];
  const service = new SendDeskWhatsAppService({ apiKey: 'k', fetchImpl: async (_url, opts) => {
    bodies.push(JSON.parse(opts.body));
    return reply(200, { success: true, id: 'msg-1' });
  } });
  await service.sendMedia({ phoneNumber: '+919876543210', url: 'https://example.test/invoice.pdf', filename: 'invoice.pdf', caption: 'GymOn details' });
  await service.sendPoll({ phoneNumber: '+919876543210', pollName: 'GymOn', pollOptions: ['Good', 'Great'] });
  assert.deepEqual(bodies[0], { chatId: '919876543210@c.us', url: 'https://example.test/invoice.pdf', filename: 'invoice.pdf', caption: 'GymOn details' });
  assert.deepEqual(bodies[1], { chatId: '919876543210@c.us', pollName: 'GymOn', pollOptions: ['Good', 'Great'] });
});

test('SendDesk session, QR, number check, wallet and wallet order contracts', async () => {
  const calls = [];
  const service = new SendDeskWhatsAppService({ apiKey: 'k', fetchImpl: async (url, opts = {}) => {
    calls.push({ url: new URL(url), opts });
    const path = new URL(url).pathname;
    if (path.endsWith('/qr')) return reply(200, { success: true, qr: 'pairing-secret', format: 'raw' });
    if (path.endsWith('/status')) return reply(200, { sessionId: 'default', status: 'WORKING', connected: true });
    if (path.endsWith('/contacts/check/919876543210')) return reply(200, { number: '919876543210', isRegistered: true, jid: '919876543210@s.whatsapp.net' });
    if (path.endsWith('/wallet/balance')) return reply(200, { balance: 450.5, currency: 'INR', lowBalance: false });
    if (path.endsWith('/wallet/pricing')) return reply(200, { costPerMessage: 0.1, minimumRecharge: 100, lowBalanceThreshold: 10, currency: 'INR' });
    if (path.endsWith('/wallet/create-order')) return reply(200, { orderId: 'ZP1234', amount: 100, paymentUrl: 'https://app.zetpay.online/test.html?order=ZP1234', mode: 'test' });
    if (path.endsWith('/wallet/verify-order/ZP1234')) return reply(200, { status: 'pending', balance: 450.5 });
    if (path.endsWith('/sessions/start')) return reply(200, { success: true, sessionId: 'default', status: 'SCAN_QR_CODE' });
    return reply(200, [{ sessionId: 'default', status: 'WORKING', me: { id: '91@c.us' }, uptime: 42 }]);
  } });
  assert.equal((await service.listSessions())[0].status, 'WORKING');
  assert.equal((await service.startSession()).status, 'SCAN_QR_CODE');
  assert.equal((await service.getQr()).qr, 'pairing-secret');
  assert.equal((await service.sessionStatus()).connected, true);
  assert.equal((await service.checkNumber('+919876543210')).isRegistered, true);
  assert.equal((await service.walletBalance()).balance, 450.5);
  assert.equal((await service.walletPricing()).costPerMessage, 0.1);
  const order = await service.createWalletOrder({ amount: 100 });
  assert.equal(order.orderId, 'ZP1234');
  assert.equal(new URL(order.paymentUrl).hostname, 'app.zetpay.online');
  assert.equal((await service.verifyWalletOrder('ZP1234')).status, 'pending');
  assert.ok(calls.some(call => call.url.pathname.endsWith('/wallet/verify-order/ZP1234') && call.opts.method === 'POST'));
});

test('SendDesk maps invalid key, parameters and low wallet without leaking provider body', async () => {
  for (const [status, code] of [[400, 'invalid-parameters'], [401, 'invalid-api-key'], [402, 'insufficient-balance']]) {
    const service = new SendDeskWhatsAppService({ apiKey: 'secret-key', fetchImpl: async () => reply(status, { error: 'secret-key' }) });
    await assert.rejects(service.walletBalance(), error => error instanceof ProviderError && error.code === code && !error.message.includes('secret-key'));
  }
});

test('IndiaMail stays unavailable rather than inventing transport details', async () => {
  const { IndiaMailEmailService } = await import('../notifications/providers.js');
  const service = new IndiaMailEmailService();
  await assert.rejects(service.send({ to: 'person@example.test', text: 'test' }), error => error.code === 'documentation-unavailable');
});
