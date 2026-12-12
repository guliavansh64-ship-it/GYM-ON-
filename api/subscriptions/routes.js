const safeString = (value, max = 240) => typeof value === 'string' ? value.trim().slice(0, max) : '';

export function subscriptionRoutes({ json, readBody, readSession, requireAdmin, subscriptions, audit = () => {} }) {
  const userGuard = fn => async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in' });
    try { await fn(req, res, user); }
    catch (error) {
      if (error?.status) return json(res, error.status, { error: error.message, ...(error.code ? { code: error.code } : {}) });
      throw error;
    }
  };
  const adminGuard = fn => async (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    try { await fn(req, res, admin); }
    catch (error) {
      if (error?.status) return json(res, error.status, { error: error.message, ...(error.code ? { code: error.code } : {}) });
      throw error;
    }
  };

  return {
    'GET /api/subscription': userGuard(async (_req, res, user) => json(res, 200, subscriptions.summary(user.id))),
    'POST /api/subscription/trial': userGuard(async (req, res, user) => {
      const row = subscriptions.activateTrial(user.id);
      audit(req, 'subscription.trial.activated', { user, msg: row.id });
      json(res, 200, { subscription: row, ...subscriptions.summary(user.id) });
    }),
    'POST /api/subscription/checkout': userGuard(async (_req, res) => {
      json(res, 503, { error: 'Online checkout is disabled because no GymOn payment gateway has been selected or configured.', code: 'payment-gateway-unconfigured' });
    }),

    'GET /api/admin/subscriptions': adminGuard(async (_req, res) => json(res, 200, subscriptions.adminSnapshot())),
    'PUT /api/admin/subscriptions/config': adminGuard(async (req, res, admin) => {
      const body = await readBody(req);
      const saved = subscriptions.setConfig(body);
      audit(req, 'admin.subscription.config', { user: admin, msg: `trial:${saved.config.trialEnabled ? saved.config.trialDays : 'off'}d;plans:${saved.plans.length}` });
      json(res, 200, saved);
    }),
    'POST /api/admin/subscriptions/grant': adminGuard(async (req, res, admin) => {
      const body = await readBody(req);
      const row = subscriptions.grantManual({
        userId: safeString(body.userId, 80), planId: safeString(body.planId, 40),
        days: Number.isInteger(body.days) ? body.days : 0, reason: safeString(body.reason, 240), adminId: admin.id,
      });
      audit(req, 'admin.subscription.manual-grant', { user: admin, uid: row.userId, name: row.planName, msg: row.adminReason || row.id });
      json(res, 200, { subscription: row });
    }),
    'GET /api/admin/subscriptions/payments': adminGuard(async (_req, res) => json(res, 200, {
      payments: subscriptions.listPayments(), gateway: { enabled: false, reason: 'No GymOn payment gateway has been selected or configured.' },
    })),
  };
}
