export const THROTTLE_AUTH = { default: { limit: 5, ttl: 60_000 } }; // 5 req/min
export const THROTTLE_MAIL = { default: { limit: 3, ttl: 300_000 } }; // 3 req/5min
export const THROTTLE_RESEND_VERIFICATION = { default: { limit: 3, ttl: 300_000 } }; // 3 req/5min
