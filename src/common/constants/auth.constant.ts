export const AUTH_TTL = {
  VERIFY_EMAIL: 60 * 60 * 24, // 24h  — seconds
  RESET_PASSWORD: 60 * 15, // 15min
  REFRESH_TOKEN: 60 * 60 * 24 * 7, // 7d
} as const;

export const AUTH_TTL_LABEL: Record<keyof typeof AUTH_TTL, string> = {
  VERIFY_EMAIL: '24 hours',
  RESET_PASSWORD: '15 minutes',
  REFRESH_TOKEN: '7 days',
};
