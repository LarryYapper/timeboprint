export { SNAP, MIN_BLOCK, snapMinutes, clamp } from '../../shared/date.ts';

/** True when intervals share interior (touching endpoints is NOT overlap). */
export function rangesOverlap(a1: number, a2: number, b1: number, b2: number): boolean {
  return a1 < b2 && b1 < a2;
}

/** True when intervals meet exactly at an endpoint. */
export function rangesAdjacent(a1: number, a2: number, b1: number, b2: number): boolean {
  return a2 === b1 || b2 === a1;
}
