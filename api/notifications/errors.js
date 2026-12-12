export class ProviderError extends Error {
  constructor(message, { status = 502, code = 'provider-error', retryAfterMs = 0, outcomeUnknown = false } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
    this.outcomeUnknown = outcomeUnknown;
  }
}

export function providerMessage(provider, status) {
  if (provider === 'sms') {
    return ({
      400: 'SMS gateway rejected the phone number or request.',
      401: 'SMS gateway API key was rejected.',
      429: 'SMS gateway rate limit or carrier throttle was reached.',
      503: 'SMS gateway device is offline or unavailable.',
    })[status] || 'SMS gateway request failed.';
  }
  if (provider === 'whatsapp') {
    return ({
      400: 'SendDesk rejected the request parameters.',
      401: 'SendDesk API key was rejected.',
      402: 'SendDesk wallet balance is insufficient.',
    })[status] || 'SendDesk request failed.';
  }
  return 'Notification provider request failed.';
}
