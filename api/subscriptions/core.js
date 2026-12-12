import crypto from 'node:crypto';

const DAY_MS = 86400000;
const isoDate = ms => new Date(ms).toISOString().slice(0, 10);
const text = (value, max = 200) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

export const DEFAULT_PLANS = Object.freeze([
  { id: 'weekly', name: 'Weekly', durationDays: 7, durationMonths: 0, currency: null, priceMinor: null, enabled: true },
  { id: 'monthly', name: 'Monthly', durationDays: 0, durationMonths: 1, currency: null, priceMinor: null, enabled: true },
  { id: 'six-months', name: '6 Months', durationDays: 0, durationMonths: 6, currency: null, priceMinor: null, enabled: true },
  { id: 'yearly', name: 'Yearly', durationDays: 0, durationMonths: 12, currency: null, priceMinor: null, enabled: true },
]);

function addUtcMonths(timestamp, months) {
  const source = new Date(timestamp);
  const day = source.getUTCDate();
  const target = new Date(Date.UTC(source.getUTCFullYear(), source.getUTCMonth() + months, 1, source.getUTCHours(), source.getUTCMinutes(), source.getUTCSeconds(), source.getUTCMilliseconds()));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.getTime();
}

function normalizePlans(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 20) throw Object.assign(new Error('plans must be a list of 1–20 entries'), { status: 400, code: 'invalid-plans' });
  const ids = new Set();
  return input.map(row => {
    const id = text(row?.id, 40).toLowerCase();
    const name = text(row?.name, 80);
    const durationDays = Number(row?.durationDays) || 0;
    const durationMonths = Number(row?.durationMonths) || 0;
    const priceMinor = row?.priceMinor == null || row?.priceMinor === '' ? null : Number(row.priceMinor);
    if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(id) || ids.has(id)) throw Object.assign(new Error('plan IDs must be unique and use letters, numbers, hyphens or underscores'), { status: 400, code: 'invalid-plan-id' });
    if (!name || name.length > 80 || (durationDays > 0) === (durationMonths > 0) || durationDays > 3660 || durationMonths > 120) throw Object.assign(new Error('each plan needs a name and exactly one valid duration'), { status: 400, code: 'invalid-plan' });
    if (priceMinor !== null && (!Number.isSafeInteger(priceMinor) || priceMinor < 0 || priceMinor > 100000000)) throw Object.assign(new Error('plan price must be a non-negative integer number of minor currency units'), { status: 400, code: 'invalid-plan-price' });
    const currency = row?.currency == null || row.currency === '' ? null : text(row.currency, 3).toUpperCase();
    if (currency !== null && !/^[A-Z]{3}$/.test(currency)) throw Object.assign(new Error('currency must be a 3-letter currency code when explicitly selected'), { status: 400, code: 'invalid-currency' });
    if (priceMinor !== null && currency === null) throw Object.assign(new Error('set an explicit currency before storing a plan price'), { status: 400, code: 'currency-required' });
    ids.add(id);
    return { id, name, durationDays, durationMonths, currency, priceMinor, enabled: row?.enabled !== false };
  });
}

export class SubscriptionSystem {
  constructor({ db, saveDb, users, notifications, now = Date.now }) {
    this.db = db;
    this.saveDb = saveDb;
    this.users = users;
    this.notifications = notifications;
    this.now = now;
    if (!Array.isArray(db.productPlans)) db.productPlans = structuredClone(DEFAULT_PLANS);
    if (!db.productConfig || typeof db.productConfig !== 'object' || Array.isArray(db.productConfig)) db.productConfig = { trialEnabled: true, trialDays: 7, paymentGateway: null };
    db.productConfig.trialEnabled = db.productConfig.trialEnabled !== false;
    db.productConfig.trialDays = Number.isInteger(db.productConfig.trialDays) && db.productConfig.trialDays >= 1 && db.productConfig.trialDays <= 90 ? db.productConfig.trialDays : 7;
    db.productConfig.paymentGateway = null;
    if (!Array.isArray(db.productSubscriptions)) db.productSubscriptions = [];
    if (!Array.isArray(db.productPayments)) db.productPayments = [];
  }

  config() {
    return { trialEnabled: this.db.productConfig.trialEnabled, trialDays: this.db.productConfig.trialDays, paymentGateway: null };
  }

  plans({ enabledOnly = false } = {}) {
    const list = this.db.productPlans.map(row => ({ ...row }));
    return enabledOnly ? list.filter(row => row.enabled) : list;
  }

  #user(id) { return this.users().find(row => row.id === id) || null; }

  current(userId) {
    const now = this.now();
    return this.db.productSubscriptions.filter(row => row.userId === userId && row.status === 'active' && row.expiresAt > now)
      .sort((a, b) => b.expiresAt - a.expiresAt)[0] || null;
  }

  history(userId) {
    return this.db.productSubscriptions.filter(row => row.userId === userId).sort((a, b) => b.createdAt - a.createdAt).slice(0, 50).map(row => ({ ...row }));
  }

  contactReady(user) {
    return !!user?.contacts?.email?.verifiedAt && !!user?.contacts?.phone?.verifiedAt;
  }

  summary(userId) {
    const user = this.#user(userId);
    const hadTrial = this.db.productSubscriptions.some(row => row.userId === userId && row.kind === 'trial');
    const current = this.current(userId);
    return {
      config: this.config(),
      plans: this.plans({ enabledOnly: true }).map(({ id, name, durationDays, durationMonths, currency, priceMinor }) => ({ id, name, durationDays, durationMonths, currency, priceMinor })),
      current: current ? { ...current, remainingMs: Math.max(0, current.expiresAt - this.now()), remainingDays: Math.ceil(Math.max(0, current.expiresAt - this.now()) / DAY_MS) } : null,
      history: this.history(userId),
      contactVerified: { email: !!user?.contacts?.email?.verifiedAt, phone: !!user?.contacts?.phone?.verifiedAt },
      trialEligible: !!this.db.productConfig.trialEnabled && !hadTrial && this.contactReady(user) && !current,
      checkoutEnabled: false,
    };
  }

  setConfig({ trialEnabled, trialDays, plans } = {}) {
    if (trialEnabled !== undefined && typeof trialEnabled !== 'boolean') throw Object.assign(new Error('trialEnabled must be a boolean'), { status: 400, code: 'invalid-trial-setting' });
    if (trialDays !== undefined && (!Number.isInteger(trialDays) || trialDays < 1 || trialDays > 90)) throw Object.assign(new Error('trialDays must be between 1 and 90'), { status: 400, code: 'invalid-trial-days' });
    if (plans !== undefined) this.db.productPlans = normalizePlans(plans);
    if (trialEnabled !== undefined) this.db.productConfig.trialEnabled = trialEnabled;
    if (trialDays !== undefined) this.db.productConfig.trialDays = trialDays;
    this.saveDb();
    return { config: this.config(), plans: this.plans() };
  }

  activateTrial(userId) {
    const user = this.#user(userId);
    if (!user) throw Object.assign(new Error('no such user'), { status: 404, code: 'missing-user' });
    if (!this.db.productConfig.trialEnabled) throw Object.assign(new Error('free trials are disabled'), { status: 409, code: 'trial-disabled' });
    if (!this.contactReady(user)) throw Object.assign(new Error('verify both email and mobile before starting the trial'), { status: 403, code: 'contacts-unverified' });
    if (this.db.productSubscriptions.some(row => row.userId === userId && row.kind === 'trial')) throw Object.assign(new Error('this account has already used its free trial'), { status: 409, code: 'trial-used' });
    if (this.current(userId)) throw Object.assign(new Error('an active subscription already exists'), { status: 409, code: 'subscription-active' });
    const startedAt = this.now();
    const days = this.db.productConfig.trialDays;
    const row = {
      id: 'sub_' + crypto.randomBytes(10).toString('base64url'), userId, kind: 'trial', planId: 'trial', planName: `${days}-day free trial`,
      planPrice: '', currency: null, status: 'active', startedAt, expiresAt: startedAt + days * DAY_MS,
      createdAt: startedAt, updatedAt: startedAt, createdBy: userId, source: 'server-trial', paymentId: null,
    };
    this.db.productSubscriptions.push(row);
    this.saveDb();
    this.notifications?.enqueueEvent(user, 'trial.activated', `subscription:${row.id}:activated`, {
      plan_name: row.planName, expiry_date: isoDate(row.expiresAt), remaining_days: days,
    }).catch(() => {});
    return { ...row };
  }

  grantManual({ userId, planId, days, reason, adminId }) {
    const user = this.#user(userId);
    if (!user) throw Object.assign(new Error('no such user'), { status: 404, code: 'missing-user' });
    const plan = this.db.productPlans.find(row => row.id === planId);
    const customDays = Number.isInteger(days) && days >= 1 && days <= 3660 ? days : 0;
    if (!plan && !customDays) throw Object.assign(new Error('select a plan or a valid manual duration'), { status: 400, code: 'invalid-plan' });
    const current = this.current(userId);
    if (current) current.status = 'superseded';
    const now = this.now();
    const durationDays = customDays || plan.durationDays || 0;
    const expiresAt = durationDays ? now + durationDays * DAY_MS : addUtcMonths(now, plan.durationMonths);
    const record = {
      id: 'sub_' + crypto.randomBytes(10).toString('base64url'), userId,
      kind: 'manual', planId: plan?.id || 'manual', planName: plan?.name || `Manual ${durationDays}-day access`,
      planPrice: '', currency: plan?.currency || null, status: 'active', startedAt: now, expiresAt,
      createdAt: now, updatedAt: now, createdBy: adminId, source: 'admin-manual-grant', paymentId: null,
      adminReason: text(reason, 240),
    };
    this.db.productSubscriptions.push(record);
    this.saveDb();
    // Manual grants are audited, but they are not called a purchase and do not emit payment
    // confirmation events. No provider-verified GymOn payment gateway is configured.
    return { ...record };
  }

  adminSnapshot() {
    const users = new Map(this.users().map(row => [row.id, row]));
    return {
      config: this.config(), plans: this.plans(),
      subscriptions: this.db.productSubscriptions.slice(-2000).sort((a, b) => b.createdAt - a.createdAt).map(row => ({
        ...row, userName: users.get(row.userId)?.name || '(deleted user)',
        contactsVerified: this.contactReady(users.get(row.userId)),
      })),
      payments: this.db.productPayments.slice(-500).reverse().map(row => ({ ...row })),
      paymentGateway: { enabled: false, reason: 'No GymOn payment gateway has been selected or configured.' },
    };
  }

  listPayments() { return this.db.productPayments.slice(-500).reverse().map(row => ({ ...row })); }
}

export const utcDate = isoDate;
