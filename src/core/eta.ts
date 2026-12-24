import { RIDER_KMH } from "./constants";

export type Point = { lat: number; lng: number };

export const EARTH_RADIUS_KM = 6371;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Straight-line (haversine) distance. */
export function distanceKm(a: Point, b: Point): number {
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Dishes cook in parallel, so the slowest one sets the preparation time. */
export function etaMinutes(prepMinutes: readonly number[], from: Point, to: Point): number {
  if (prepMinutes.length === 0) throw new Error("etaMinutes needs at least one dish");
  return Math.ceil(Math.max(...prepMinutes) + (distanceKm(from, to) / RIDER_KMH) * 60);
}
