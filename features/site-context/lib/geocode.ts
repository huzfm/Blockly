import { CITIES, type CityId } from "@/features/regulations/engine/city";
import { loadStations } from "./stations";
import type { LngLat } from "@/types/geo";

/** Bangkok bounding box, used to keep search results local. */
export const BANGKOK_BBOX = CITIES.bangkok.search.bbox;

type BBox = { west: number; south: number; east: number; north: number };
const inBox = ([lng, lat]: LngLat, b: BBox) => lng >= b.west && lng <= b.east && lat >= b.south && lat <= b.north;

export interface GeocodeResult {
  label: string;
  center: LngLat;
}

/**
 * Parse "lat, lng" or "lng, lat" typed by the user. Where a value over 90 can only be a longitude (Bangkok ~100.5)
 * the order is clear. Where both fit either (Bengaluru 12.9, 77.6), "lat, lng" is assumed unless only the swapped
 * order lands inside the given city box.
 */
export function parseCoordinates(text: string, bbox?: BBox): LngLat | null {
  const m = text.trim().match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  const [lat, lng] = Math.abs(a) <= 90 && Math.abs(b) > 90 ? [a, b] : Math.abs(b) <= 90 && Math.abs(a) > 90 ? [b, a] : [a, b];
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (bbox && !inBox([lng, lat], bbox) && Math.abs(lng) <= 90 && inBox([lat, lng], bbox)) return [lat, lng];
  return [lng, lat];
}

/**
 * Place search via OpenStreetMap Nominatim, restricted to the city's box. Called only
 * on submit (no autocomplete), per the Nominatim usage policy.
 */
export async function searchPlace(query: string, signal?: AbortSignal, city: CityId = "bangkok"): Promise<GeocodeResult[]> {
  const cfg = CITIES[city].search;
  const citySuffix = city === "bengaluru" ? /[ ,]+(?:bengaluru|bangalore)$/i : /[ ,]+bangkok$/i;
  const name = query.trim().replace(/[.!?]$/, "").replace(citySuffix, "").trim();
  const stationName = /^(.+?)\s+(?:metro(?:\s+station)?|(?:railway\s+)?station)$/i.exec(name)?.[1];
  if (stationName) {
    const stations = await loadStations(city).catch(() => []);
    signal?.throwIfAborted();
    const matches = stations.filter(s => s.name?.toLowerCase() === stationName.toLowerCase() && inBox(s.position, cfg.bbox));
    if (matches.length) return matches.map(s => ({
      label: `${s.name} Station${s.network ? " · " + s.network : ""}, ${CITIES[city].name}`,
      center: s.position,
    }));
  }
  const { west, south, east, north } = cfg.bbox;
  const params = new URLSearchParams({
    q: query,
    format: "jsonv2",
    limit: "5",
    countrycodes: cfg.countryCodes,
    viewbox: `${west},${north},${east},${south}`,
    bounded: "1",
    "accept-language": cfg.acceptLanguage,
  });
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, { signal });
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  const json = (await res.json()) as { display_name: string; lat: string; lon: string }[];
  return json.map((r) => ({ label: r.display_name, center: [Number(r.lon), Number(r.lat)] }));
}
