import { ContactVerificationService } from './contacts.js';

const safe = (value, max = 300) => typeof value === 'string' ? value.trim().slice(0, max) : '';

export function contactRoutes({ json, readBody, readSession, contactService, audit = () => {} }) {
  const userGuard = fn => async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    try { await fn(req, res, user); }
    catch (error) {
      if (error?.status) return json(res, error.status, { error: error.message, ...(error.code ? { code: error.code } : {}) });
      throw error;
    }
  };
  return {
    'GET /api/account/contacts': userGuard(async (_req, res, user) => json(res, 200, contactService.view(user))),
    'POST /api/account/contacts/email/start': userGuard(async (req, res, user) => {
      const body = await readBody(req);
      const result = await contactService.begin(user, 'email', body.email);
      audit(req, 'contact.email.challenge', { user });
      json(res, 200, result);
    }),
    'POST /api/account/contacts/phone/start': userGuard(async (req, res, user) => {
      const body = await readBody(req);
      const result = await contactService.begin(user, 'phone', body.phone);
      audit(req, 'contact.phone.challenge', { user });
      json(res, 200, result);
    }),
    'POST /api/account/contacts/email/verify': userGuard(async (req, res, user) => {
      const body = await readBody(req);
      const result = contactService.verify(user, 'email', body.code);
      audit(req, 'contact.email.verified', { user });
      json(res, 200, { ...result, ...contactService.view(user) });
    }),
    'POST /api/account/contacts/phone/verify': userGuard(async (req, res, user) => {
      const body = await readBody(req);
      const result = contactService.verify(user, 'phone', body.code);
      audit(req, 'contact.phone.verified', { user });
      json(res, 200, { ...result, ...contactService.view(user) });
    }),
    'PUT /api/account/notification-preferences': userGuard(async (req, res, user) => {
      const body = await readBody(req);
      json(res, 200, contactService.updatePreferences(user, body));
    }),
  };
}

export { ContactVerificationService };
