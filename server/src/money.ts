export const SHANNONS_PER_CKB = 100_000_000;

/** Shannons paid for one demo hour at the demo rate. */
export function hourPayShannons(hourlyRateCents: number, centsPerCkb: number): number {
  return Math.round((hourlyRateCents / centsPerCkb) * SHANNONS_PER_CKB);
}

export function shannonsToCkb(shannons: number): number {
  return shannons / SHANNONS_PER_CKB;
}

/** Demo dollars for an amount of shannons, in cents (rounded). */
export function shannonsToCents(shannons: number, centsPerCkb: number): number {
  return Math.round((shannons / SHANNONS_PER_CKB) * centsPerCkb);
}

export function toHex(n: number | bigint): string {
  return "0x" + BigInt(n).toString(16);
}

export function fromHex(h: string | null | undefined): number {
  if (!h) return 0;
  return Number(BigInt(h));
}
