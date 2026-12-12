const DAY_MS = 86400000;

function dueDay(endAt, now) {
  return Math.ceil((endAt - now) / DAY_MS);
}

export class NotificationScheduler {
  constructor({ users, subscriptions, manager, save, now = Date.now, intervalMs = 60000 }) {
    this.users = users;
    this.subscriptions = subscriptions;
    this.manager = manager;
    this.save = save;
    this.now = now;
    this.intervalMs = intervalMs;
    this.timer = null;
    this.running = false;
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const now = this.now();
      for (const sub of this.subscriptions()) {
        if (!sub || sub.status !== 'active' || !Number.isFinite(sub.expiresAt)) continue;
        const user = this.users().find(row => row.id === sub.userId);
        if (!user || user.disabled) continue;
        if (sub.expiresAt <= now) {
          sub.status = 'expired';
          sub.updatedAt = now;
          this.save();
          this.manager.enqueueEvent(user, sub.kind === 'trial' ? 'trial.expired' : 'subscription.expired', `subscription:${sub.id}:expired`, {
            plan_name: sub.planName || '', plan_price: sub.planPrice || '', expiry_date: new Date(sub.expiresAt).toISOString().slice(0, 10), remaining_days: 0,
            transaction_id: sub.paymentId || '',
          });
          continue;
        }
        const remaining = dueDay(sub.expiresAt, now);
        const family = sub.kind === 'trial' ? 'trial' : 'subscription';
        if (remaining === 3) this.manager.enqueueEvent(user, `${family}.ending_3_days`, `subscription:${sub.id}:ending:3`, {
          plan_name: sub.planName || '', plan_price: sub.planPrice || '', expiry_date: new Date(sub.expiresAt).toISOString().slice(0, 10), remaining_days: 3,
          transaction_id: sub.paymentId || '',
        });
        if (remaining === 1) this.manager.enqueueEvent(user, `${family}.ending_1_day`, `subscription:${sub.id}:ending:1`, {
          plan_name: sub.planName || '', plan_price: sub.planPrice || '', expiry_date: new Date(sub.expiresAt).toISOString().slice(0, 10), remaining_days: 1,
          transaction_id: sub.paymentId || '',
        });
      }
    } finally {
      this.running = false;
    }
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => { this.tick().catch(() => {}); }, this.intervalMs);
    this.timer.unref?.();
    this.tick().catch(() => {});
  }

  stop() { clearInterval(this.timer); this.timer = null; }
}
