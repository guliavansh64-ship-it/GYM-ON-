# GymOn notification services

The SMS and SendDesk adapters use the provider-owned API contracts confirmed during implementation. IndiaMail is deliberately blocked: its official documentation URL returned HTTP 500 during inspection, and there was no indexed API reference. No IndiaMail endpoint, authentication header, request body, SMTP support, Gmail OAuth flow or delivery guarantee is guessed.

Provider keys are encrypted with AES-256-GCM using the existing `DATA_DIR/secret`-derived key, stored under `DATA_DIR/notifications/config.json` with mode `0600`, and never returned by admin APIs. Delivery history omits message bodies and OTPs. QR pairing data is returned only through the standalone-admin API and is marked no-store.

The durable queue deduplicates event keys and retries only explicit SMS `429`/device-offline `503` or SendDesk `429` responses. A timed-out POST or a crash during a send becomes `unknown` rather than being retried automatically, because the provider contracts do not document idempotency keys. `delivered` is reported only for SMS Gateway's documented `DELIVERED` receipt/status; SendDesk's documented send responses are `PENDING`/accepted and are not promoted to delivered.
