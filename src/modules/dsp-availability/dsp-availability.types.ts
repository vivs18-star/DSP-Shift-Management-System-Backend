export const DSP_AVAILABILITY_STATUS = {
  ACTIVE: 'ACTIVE',
} as const;

export type DspAvailabilityStatus =
  (typeof DSP_AVAILABILITY_STATUS)[keyof typeof DSP_AVAILABILITY_STATUS];
