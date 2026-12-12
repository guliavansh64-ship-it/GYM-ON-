import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NotificationConfigStore } from '../notifications/config-store.js';
import { notificationRoutes } from '../notifications/routes.js';

function harness() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gymon-notification-routes-'));
  const config = new NotificationConfigStore({ dir, secret: 'route-test-secret-0123456789abcdef' });
  config.saveProvider('whatsapp', { apiKey: 'private-senddesk-key', enabled: false, testPhone: '+919876543210' });
  let sends = 0;
  const system = {
    config,
    manager: {
      client: () => ({ startSession: async () => { throw new Error('must not start session'); }, getQr: async () => { throw new Error('must not get QR'); } }),
      testSend: async () => { sends += 1; throw new Error('must not send'); },
    },
  };
  const json = (res, status, body, headers) => { Object.assign(res, { status, body, headers }); return body; };
  const routes = notificationRoutes({
    json, readBody: async req => req.body || {}, requireAdmin: () => ({ id: 'admin-1' }), system,
  });
  const call = async (route, req = {}) => {
    const res = {};
    await routes[route]({ url: route, ...req }, res);
    return res;
  };
  return { call, get sends() { return sends; } };
}

test('admin API blocks SendDesk test sends, QR pairing and session startup pending approval', async () => {
  const h = harness();
  const testSend = await h.call('POST /api/admin/notifications/test-message', {
    body: { channel: 'whatsapp', recipient: '+919876543210', content: 'test' },
  });
  assert.equal(testSend.status, 409);
  assert.equal(testSend.body.code, 'senddesk-approval-unverified');

  const start = await h.call('POST /api/admin/notifications/whatsapp/start', { body: {} });
  assert.equal(start.status, 409);
  assert.equal(start.body.code, 'senddesk-approval-unverified');

  const qr = await h.call('GET /api/admin/notifications/whatsapp/qr');
  assert.equal(qr.status, 409);
  assert.equal(qr.body.code, 'senddesk-approval-unverified');
  assert.equal(h.sends, 0);
});
