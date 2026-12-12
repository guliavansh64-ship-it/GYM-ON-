import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NotificationConfigStore } from '../notifications/config-store.js';
import { NotificationDeliveryLogger } from '../notifications/delivery-logger.js';
import { ContactVerificationService } from '../notifications/contacts.js';

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, text: async () => JSON.stringify(body) });

function setup({ users = [], now = Date.now, fetchImpl = async () => reply(200, { status: 'SUCCESS', requestId: 'sms_otp_1', deliveryReceipt: 'PENDING' }) } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gymon-contact-'));
  const secret = 'test-secret-abcdefghijklmnop-0123456789';
  const config = new NotificationConfigStore({ dir, secret });
  config.saveProvider('sms', { apiKey: 'private-key', enabled: true, simSlot: 0, priority: 'NORMAL' });
  const events = structuredClone(config.state.events);
  events['contact.phone_verification'].sms = true;
  config.updateEvents(events);
  const db = { users };
  const logger = new NotificationDeliveryLogger({ file: path.join(dir, 'deliveries.json') });
  const service = new ContactVerificationService({ db, saveDb: () => {}, secret, config, deliveryLogger: logger, now, fetchImpl });
  return { dir, db, config, logger, service };
}

test('phone OTP is sent only through configured server-side SMS API; only a hash is stored', async () => {
  const user = { id: 'u1', name: 'Mira' };
  let sentBody;
  let otp;
  const f = setup({ users: [user], fetchImpl: async (_url, opts) => {
    sentBody = JSON.parse(opts.body);
    otp = /(\d{6})/.exec(sentBody.message)?.[1];
    return reply(200, { status: 'SUCCESS', requestId: 'sms_otp_1', deliveryReceipt: 'PENDING' });
  } });
  const result = await f.service.begin(user, 'phone', '+919876543210');
  assert.equal(result.sent, true);
  assert.equal(sentBody.phoneNumber, '+919876543210');
  assert.equal(sentBody.simSlot, 0);
  assert.ok(user.contacts.phone.challenge.hash);
  assert.equal(user.contacts.phone.number, undefined); // an unverified destination is not yet the saved contact
  assert.equal(f.service.view(user).contacts.phone.pendingNumber, '+919876543210');
  assert.equal(JSON.stringify(user.contacts).includes(otp), false);
  assert.equal(JSON.stringify(f.logger.state).includes(otp), false);
  assert.equal(f.service.verify(user, 'phone', otp).verified, true);
  assert.equal(user.contacts.phone.number, '+919876543210');
  assert.ok(user.contacts.phone.verifiedAt);
});

test('phone replacement keeps the old verified number until the replacement OTP succeeds', async () => {
  const oldNumber = '+919876543210';
  const replacement = '+919876543211';
  const user = { id: 'u1', name: 'Mira', contacts: { phone: { number: oldNumber, verifiedAt: 1000 } } };
  const other = { id: 'u2', name: 'Noor' };
  let now = 2_000_000;
  let otp;
  const f = setup({ users: [user, other], now: () => now, fetchImpl: async (_url, opts) => {
    const message = JSON.parse(opts.body).message;
    otp = /(\d{6})/.exec(message)?.[1];
    return reply(200, { status: 'SUCCESS', requestId: 'sms_replacement_1', deliveryReceipt: 'PENDING' });
  } });

  await f.service.begin(user, 'phone', replacement);
  assert.equal(user.contacts.phone.number, oldNumber);
  assert.equal(user.contacts.phone.verifiedAt, 1000);
  assert.equal(f.service.view(user).contacts.phone.number, oldNumber);
  assert.equal(f.service.view(user).contacts.phone.pendingNumber, replacement);
  assert.equal(f.service.view(user).contacts.phone.pending, true);

  await assert.rejects(f.service.begin(other, 'phone', oldNumber), error => error.code === 'contact-taken');
  await assert.rejects(f.service.begin(other, 'phone', replacement), error => error.code === 'contact-taken');

  now += 1000;
  assert.equal(f.service.verify(user, 'phone', otp).verified, true);
  assert.equal(user.contacts.phone.number, replacement);
  assert.equal(user.contacts.phone.verifiedAt, now);
  assert.equal(f.service.view(user).contacts.phone.pendingNumber, null);
  await f.service.begin(other, 'phone', oldNumber); // the released number can now be verified by its new owner
});

test('SMS verification is unavailable when its template omits the verification-code variable', async () => {
  const user = { id: 'u1', name: 'Mira' };
  const f = setup({ users: [user] });
  const templates = structuredClone(f.config.state.templates);
  templates['contact.phone_verification'].sms.content = 'GymOn security notice.';
  f.config.updateTemplates(templates);
  assert.equal(f.service.view(user).deliveryAvailability.sms, false);
  await assert.rejects(f.service.begin(user, 'phone', '+919876543210'), error => error.code === 'verification-template-invalid');
});

test('email verification remains disabled instead of using undocumented SMTP or guessed API', async () => {
  const f = setup();
  await assert.rejects(f.service.begin({ id: 'u1', name: 'Mira' }, 'email', 'mira@example.test'), error => error.code === 'documentation-unavailable');
});

test('verified phone contact values are unique across accounts', async () => {
  const f = setup({ users: [
    { id: 'u1', contacts: { phone: { number: '+919876543210', verifiedAt: 1 } } },
  ] });
  await assert.rejects(f.service.begin({ id: 'u3', name: 'Test' }, 'phone', '+919876543210'), error => error.code === 'contact-taken');
});
