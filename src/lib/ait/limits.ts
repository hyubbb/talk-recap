export const AIT_LIMITS = {
  lite: { maxBytes: 300_000, maxChunks: 2 },
  full: { maxBytes: 700_000, maxChunks: 3 },
} as const;
export const AIT_MAX_MEMBERS = 12;
export const AIT_MAX_SYNTH_BYTES = 200_000;
export const AIT_RETRY_ALLOWANCE = 3;
