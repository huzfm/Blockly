import { CITIES, type CityId } from "@/features/regulations/engine/city";
import type { LocalProjection } from "@/lib/geo/local-projection";
import type { LngLat, Ring2, Vec2 } from "@/types/geo";

export interface Station {
  name: string | null;
  network: string | null;
  /** Operational / under construction / planned, where the data says (Bengaluru metro). */
  status?: string | null;
  position: LngLat;
}

const stationFiles = new Map<CityId, Promise<Station[]>>();

export function loadStations(city: CityId): Promise<Station[]> {
  const cached = stationFiles.get(city);
  if (cached) return cached;
  const pending = fetch(CITIES[city].data.stations).then(async response => {
    if (!response.ok) throw new Error(`Station data failed to load (${response.status})`);
    const collection: { features: { properties: Omit<Station, "position">; geometry: { coordinates: LngLat } }[] } = await response.json();
    return collection.features.map(({ properties, geometry }) => ({
      name: properties.name, network: properties.network, status: properties.status ?? null, position: geometry.coordinates,
    }));
  }).catch(error => {
    stationFiles.delete(city);
    throw error;
  });
  stationFiles.set(city, pending);
  return pending;
}

function pointInRing(p: Vec2, ring: Ring2): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Distance from a point to a polygon (0 if inside). */
export function distanceToPolygon(p: Vec2, ring: Ring2): number {
  if (pointInRing(p, ring)) return 0;
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) best = Math.min(best, distToSegment(p, ring[i], ring[(i + 1) % ring.length]));
  return best;
}

/** Nearest station to the plot, measured from the plot's nearest point to the station point. */
export function nearestStation(stations: readonly Station[], plotLocal: Ring2, proj: LocalProjection) {
  let best: { station: Station; distanceM: number } | null = null;
  for (const s of stations) {
    const d = distanceToPolygon(proj.toLocal(s.position), plotLocal);
    if (!best || d < best.distanceM) best = { station: s, distanceM: d };
  }
  return best;
}
