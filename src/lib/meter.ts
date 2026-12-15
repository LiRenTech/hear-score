export const METERS = ["4/4", "3/4", "2/4", "6/8"] as const;
export type Meter = typeof METERS[number];
