export const CHANNELS = Object.freeze(['sms', 'whatsapp', 'email']);

export const EVENTS = Object.freeze([
  'user.registered',
  'trial.activated',
  'trial.ending_3_days',
  'trial.ending_1_day',
  'trial.expired',
  'subscription.purchased',
  'payment.succeeded',
  'subscription.ending_3_days',
  'subscription.ending_1_day',
  'subscription.expired',
  'subscription.renewed',
  'payment.failed',
  'contact.email_verification',
  'contact.phone_verification',
]);

export const VARIABLES = Object.freeze([
  'user_name', 'user_email', 'user_phone', 'plan_name', 'plan_price', 'expiry_date',
  'remaining_days', 'renewal_link', 'transaction_id',
]);

export const DEFAULT_EVENT_CHANNELS = Object.freeze(Object.fromEntries(
  EVENTS.map(event => [event, Object.fromEntries(CHANNELS.map(channel => [channel, false]))])
));

const messages = {
  'user.registered': 'Welcome to GymOn, {{user_name}}. Your account is ready.',
  'trial.activated': 'Your GymOn {{plan_name}} trial is active until {{expiry_date}}.',
  'trial.ending_3_days': 'Your GymOn trial ends in {{remaining_days}} days on {{expiry_date}}.',
  'trial.ending_1_day': 'Your GymOn trial ends tomorrow, {{expiry_date}}.',
  'trial.expired': 'Your GymOn trial ended on {{expiry_date}}. You can review available plans in GymOn.',
  'subscription.purchased': 'Your GymOn {{plan_name}} subscription is active until {{expiry_date}}.',
  'payment.succeeded': 'GymOn received payment {{transaction_id}} for {{plan_name}}. Access ends {{expiry_date}}.',
  'subscription.ending_3_days': 'Your GymOn {{plan_name}} subscription ends in {{remaining_days}} days on {{expiry_date}}.',
  'subscription.ending_1_day': 'Your GymOn {{plan_name}} subscription ends tomorrow, {{expiry_date}}.',
  'subscription.expired': 'Your GymOn {{plan_name}} subscription ended on {{expiry_date}}.',
  'subscription.renewed': 'Your GymOn {{plan_name}} subscription was renewed until {{expiry_date}}.',
  'payment.failed': 'GymOn could not confirm payment {{transaction_id}}. Check your payment status before trying again.',
  'contact.email_verification': 'Your GymOn email verification code is {{transaction_id}}. It expires shortly. Do not share it.',
  'contact.phone_verification': 'Your GymOn phone verification code is {{transaction_id}}. It expires shortly. Do not share it.',
};

// Plain-text defaults are deliberately used for SMS and WhatsApp. Email HTML is not enabled
// until IndiaMail's actual API contract is available and confirms the supported format.
export const DEFAULT_TEMPLATES = Object.freeze(Object.fromEntries(EVENTS.map(event => [
  event,
  Object.fromEntries(CHANNELS.map(channel => [channel, {
    enabled: true,
    content: messages[event],
  }]))
])));

export function cloneDefaultEventChannels() {
  return Object.fromEntries(EVENTS.map(event => [
    event, Object.fromEntries(CHANNELS.map(channel => [channel, false]))
  ]));
}

export function cloneDefaultTemplates() {
  return Object.fromEntries(EVENTS.map(event => [
    event, Object.fromEntries(CHANNELS.map(channel => [
      channel, { ...DEFAULT_TEMPLATES[event][channel] }
    ]))
  ]));
}
