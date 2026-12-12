const DAY_MS = 24 * 60 * 60 * 1000;
const record = value => !!value && typeof value === 'object' && !Array.isArray(value);
const records = value => Array.isArray(value) ? value.filter(record) : [];

function isoDay(ms) {
  if (!Number.isFinite(ms) || Math.abs(ms) > 8.64e15) return null;
  try { return new Date(ms).toISOString().slice(0, 10); } catch { return null; }
}

function timestamp(value) {
  if (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 8.64e15) return value;
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function workoutDay(workout) {
  const day = typeof workout?.d === 'string' ? workout.d : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    const parsed = Date.parse(`${day}T00:00:00.000Z`);
    if (Number.isFinite(parsed) && isoDay(parsed) === day) return day;
  }
  const started = timestamp(workout?.start);
  return started === null ? null : isoDay(started);
}

function dayDistance(iso, fromMs) {
  const t = Date.parse(`${iso}T00:00:00.000Z`);
  return Number.isFinite(t) ? Math.floor((t - fromMs) / DAY_MS) : -1;
}

/**
 * Build an aggregate-only admin report from the server's current records.
 * No user identifiers, contact values, workout names or exercise-level details are returned.
 */
export function buildAdminAnalytics({
  users = [],
  readState = () => null,
  lastSyncOf = () => null,
  subscriptions = [],
  payments = [],
  notificationSummary = {},
  liveTrainingSessions = 0,
  storageWritable = null,
  auditLoggingEnabled = true,
  dataViewEnabled = false,
  now = Date.now(),
  days = 30,
} = {}) {
  const boundedDays = [7, 30, 90].includes(Number(days)) ? Number(days) : 30;
  const todayMs = Math.floor(now / DAY_MS) * DAY_MS;
  const today = isoDay(todayMs);
  const fromMs = todayMs - (boundedDays - 1) * DAY_MS;
  const from = isoDay(fromMs);
  const to = today;
  const bucketDays = boundedDays > 30 ? 7 : 1;
  const bucketCount = Math.ceil(boundedDays / bucketDays);
  const series = Array.from({ length: bucketCount }, (_, index) => {
    const startMs = fromMs + index * bucketDays * DAY_MS;
    const endMs = Math.min(todayMs, startMs + (bucketDays - 1) * DAY_MS);
    return {
      from: isoDay(startMs),
      to: isoDay(endMs),
      signups: 0,
      loggedWorkouts: 0,
      trainingProfiles: 0,
      _trainingUsers: new Set(),
    };
  });
  const indexForDay = day => {
    if (!day || day < from || day > to) return -1;
    const offset = dayDistance(day, fromMs);
    const index = Math.floor(offset / bucketDays);
    return index >= 0 && index < series.length ? index : -1;
  };

  let enabledProfiles = 0;
  let disabledProfiles = 0;
  let createdInRange = 0;
  let syncedInRange = 0;
  let emailVerified = 0;
  let phoneVerified = 0;
  let bothContactsVerified = 0;
  let loggedWorkouts = 0;
  let undatedWorkoutRecords = 0;
  const trainingUsers = new Set();

  for (const user of records(users)) {
    if (user.disabled) disabledProfiles += 1;
    else enabledProfiles += 1;

    const createdAt = timestamp(user.created);
    const createdDay = createdAt === null ? null : isoDay(createdAt);
    const signupBucket = createdAt !== null && createdAt <= now ? indexForDay(createdDay) : -1;
    if (signupBucket >= 0) {
      createdInRange += 1;
      series[signupBucket].signups += 1;
    }

    const state = readState(user.id) || {};
    const lastSync = Number(lastSyncOf(user, state)) || 0;
    if (lastSync >= fromMs && lastSync <= now) syncedInRange += 1;

    const emailOk = !!user.contacts?.email?.verifiedAt;
    const phoneOk = !!user.contacts?.phone?.verifiedAt;
    if (emailOk) emailVerified += 1;
    if (phoneOk) phoneVerified += 1;
    if (emailOk && phoneOk) bothContactsVerified += 1;

    for (const workout of records(state.workouts)) {
      const bucket = indexForDay(workoutDay(workout));
      if (bucket < 0) {
        if (!workoutDay(workout)) undatedWorkoutRecords += 1;
        continue;
      }
      loggedWorkouts += 1;
      trainingUsers.add(user.id);
      series[bucket].loggedWorkouts += 1;
      series[bucket]._trainingUsers.add(user.id);
    }
  }

  for (const bucket of series) {
    bucket.trainingProfiles = bucket._trainingUsers.size;
    delete bucket._trainingUsers;
  }

  const rows = records(subscriptions);
  const activeRows = rows.filter(row => row.status === 'active' && Number(row.expiresAt) > now);
  const expiringBy = now + 7 * DAY_MS;
  const subscriptionCreatedInRange = rows.filter(row => {
    const at = timestamp(row.createdAt ?? row.startedAt);
    return at !== null && at >= fromMs && at <= now;
  }).length;
  const expiredRows = rows.filter(row => row.status === 'expired').length;
  const recordedPayments = Array.isArray(payments) ? payments.length : 0;

  return {
    generatedAt: now,
    range: { days: boundedDays, from, to, bucket: bucketDays === 1 ? 'day' : 'week' },
    users: {
      totalProfiles: records(users).length,
      enabledProfiles,
      disabledProfiles,
      createdInRange,
      syncedInRange,
      series: series.map(({ from: bucketFrom, to: bucketTo, signups }) => ({ from: bucketFrom, to: bucketTo, signups })),
    },
    contacts: {
      emailVerified,
      phoneVerified,
      bothContactsVerified,
    },
    training: {
      loggedWorkouts,
      trainingProfiles: trainingUsers.size,
      undatedWorkoutRecords,
      series: series.map(({ from: bucketFrom, to: bucketTo, loggedWorkouts: count, trainingProfiles: profiles }) => ({
        from: bucketFrom, to: bucketTo, loggedWorkouts: count, trainingProfiles: profiles,
      })),
      definition: 'A workout counts when it is present in saved workout history and has a valid recorded date. This does not count abandoned live sessions.',
    },
    subscriptions: {
      active: activeRows.length,
      activeTrials: activeRows.filter(row => row.kind === 'trial').length,
      activeManualGrants: activeRows.filter(row => row.kind === 'manual').length,
      expiringWithin7Days: activeRows.filter(row => Number(row.expiresAt) <= expiringBy).length,
      createdInRange: subscriptionCreatedInRange,
      expiredRecords: expiredRows,
    },
    payments: {
      recordedPayments,
      verifiedRevenueMinor: null,
      currency: null,
      available: false,
      reason: 'No GymOn payment gateway is selected or configured; verified revenue and payment-failure analytics are unavailable.',
    },
    notifications: { ...notificationSummary },
    operations: {
      liveTrainingSessions: Math.max(0, Number(liveTrainingSessions) || 0),
      storageWritable: typeof storageWritable === 'boolean' ? storageWritable : null,
      auditLoggingEnabled: !!auditLoggingEnabled,
      adminDataViewEnabled: !!dataViewEnabled,
      serverBackupManaged: false,
    },
  };
}

export { workoutDay };
