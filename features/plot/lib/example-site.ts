import type { CityId } from "@/features/regulations/engine/city";
import type { LngLatRing } from "@/types/geo";

/**
 * The example site: a large plot in zone ย.9 on Soi Sukhumvit 63 (Ekkamai),
 * a main road in OpenStreetMap, among tall residential buildings. It fronts the
 * road on its first edge, so both regimes are available and the compact
 * concept can become a high-rise.
 *
 * The outline is ILLUSTRATIVE, not a title-deed parcel: it was drawn 12 m off
 * the road's centreline, wholly inside the ย.9 area of the 2013 zoning map.
 * OpenStreetMap does not record the road's legal right-of-way; the example's
 * width is an assumption the user should replace with a surveyed value.
 */
export const EXAMPLE_SITE = {
  name: "Ekkamai (Sukhumvit 63), Watthana (illustrative plot)",
  plot: [
    [100.5877338, 13.7350843],
    [100.5879017, 13.7356015],
    [100.587519, 13.7357678],
    [100.5872126, 13.7357206],
    [100.5871276, 13.7352346],
    [100.5877338, 13.7350843],
  ] as LngLatRing,
  roadEdgeIndex: 0,
  roadWidthM: 20,
  roadWidthNote: "Assumed 20 m right-of-way for Ekkamai Road; not surveyed.",
  /** Treated as a redevelopment site: the existing buildings on it are marked for demolition when it loads. */
  redevelopment: true,
} as const;

/**
 * A small plot on a narrow lane (Soi Ari 4, Phaya Thai; OSM way 124710070), the
 * earlier example. Kept as a test fixture: an 8 m soi rules out a high-rise.
 */
export const SOI_ARI_SITE = {
  name: "Soi Ari 4, Phaya Thai (illustrative plot)",
  plot: [
    [100.5406639, 13.7807887],
    [100.5409587, 13.7811133],
    [100.5407082, 13.781355],
    [100.5405009, 13.7813174],
    [100.5403796, 13.7811566],
    [100.5404441, 13.7809554],
    [100.5406639, 13.7807887],
  ] as LngLatRing,
  roadEdgeIndex: 0,
  roadWidthM: 8,
} as const;

/**
 * Bengaluru example: an EMPTY residential lot on 1st Cross Road, Koramangala (OSM way 584410555, tagged
 * landuse=greenfield: open land with no building on it; about 24 × 17-19 m, 420 m²). On the BDA RMP-2015 sheet
 * (PD 2.07-2.08) and the digitised layer it lies wholly inside one Residential (Main) area, and no OpenStreetMap
 * building overlaps it, so nothing needs demolishing.
 *
 * The outline is the OpenStreetMap lot outline, ILLUSTRATIVE and not a khata/survey parcel. Its first edge faces
 * 1st Cross Road (OSM way 111786740), about 8 m from the road's centreline.
 */
export const BENGALURU_EXAMPLE_SITE = {
  name: "Koramangala, 1st Cross Road · empty 420 m² lot (illustrative plot)",
  plot: [
    [77.6313194, 12.9353328],
    [77.631169, 12.9354903],
    [77.6310382, 12.935374],
    [77.6312025, 12.9352368],
    [77.6313194, 12.9353328],
  ] as LngLatRing,
  roadEdgeIndex: 0,
  roadWidthM: 9,
  roadWidthNote: "Assumed 9 m right-of-way for 1st Cross Road; not surveyed. Confirm it with the City Corporation.",
  /** An empty lot: nothing on it to demolish. */
  redevelopment: false,
} as const;

export type ExampleSite = typeof EXAMPLE_SITE | typeof BENGALURU_EXAMPLE_SITE;

export const exampleSiteFor = (city: CityId | undefined): ExampleSite => (city === "bengaluru" ? BENGALURU_EXAMPLE_SITE : EXAMPLE_SITE);

/** True while the plot is still the city's example outline (by coordinates: the map may hand back a copy). */
export function isExamplePlot(plot: LngLatRing | null, city?: CityId): boolean {
  const ex = exampleSiteFor(city).plot;
  return !!plot && plot.length === ex.length && plot.every((p, i) => Math.abs(p[0] - ex[i][0]) < 1e-9 && Math.abs(p[1] - ex[i][1]) < 1e-9);
}
