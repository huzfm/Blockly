import type { BuildingType } from "@/data/regulations/schema";

/** Cities whose regulations the tool models. */
export type CityId = "bangkok" | "bengaluru";
export const CITY_IDS: readonly CityId[] = ["bangkok", "bengaluru"];

export interface CityConfig {
  id: CityId;
  name: string;
  appTitle: string;
  /** Header badge: what is evaluated. */
  badge: string;
  badgeTitle: string;
  /** Who to confirm results with. */
  authority: string;
  /** Short phrase for empty states, e.g. "a valid plot in zone ย.9". */
  plotScope: string;
  /** Place search limits (Nominatim). */
  search: { bbox: { west: number; south: number; east: number; north: number }; countryCodes: string; placeholder: string; notFound: string; acceptLanguage: string };
  defaultView: { center: [number, number]; zoom: number };
  /** coverage: optional outline of the area the zoning map covers, drawn as a red line. */
  /** places: optional named places (schools, temples, parks…) shown as map labels. */
  data: { zoning: string; stations: string; coverage?: string; places?: string };
  /** Shown on the map next to a red-line swatch when the zoning map covers only part of the city. */
  coverageNote?: { title: string; body: string };
  zoningAttribution: string;
  buildingTypes: { value: BuildingType; label: string }[];
  /** Typical floor-to-floor height for the default building type (m). */
  defaultFloorHeightM: number;
  defaultRoadWidthM: number;
  /** Legal-text language shown on source cards. */
  sourceLanguage: string;
}

export const CITIES: Record<CityId, CityConfig> = {
  bangkok: {
    id: "bangkok",
    name: "Bangkok",
    appTitle: "Bangkok Plot Feasibility",
    badge: "Zone ย.9 · high-density residential",
    badgeTitle: "Bangkok Comprehensive Plan B.E. 2556 (2013). Only zone ย.9 is evaluated.",
    authority: "the Bangkok Metropolitan Administration",
    plotScope: "a valid plot in zone ย.9",
    search: {
      bbox: { west: 100.32, south: 13.49, east: 100.94, north: 13.96 },
      countryCodes: "th",
      placeholder: "Search a place or enter 13.7808, 100.5405",
      notFound: "No place found in Bangkok.",
      acceptLanguage: "en,th",
    },
    defaultView: { center: [100.5876, 13.7354], zoom: 15.5 },
    data: { zoning: "/data/bkk-zoning-2556.geojson", stations: "/data/bkk-rail-stations.geojson" },
    zoningAttribution: "Zoning: Bangkok Comprehensive Plan 2013, BMA",
    buildingTypes: [
      { value: "condo", label: "Condominium (apartment building)" },
      { value: "office", label: "Office (partly supported)" },
      { value: "hotel", label: "Hotel (partly supported)" },
      { value: "townhouse", label: "Townhouse (not supported)" },
    ],
    defaultFloorHeightM: 3.2,
    defaultRoadWidthM: 10,
    sourceLanguage: "Thai",
  },
  bengaluru: {
    id: "bengaluru",
    name: "Bengaluru",
    appTitle: "Bengaluru Plot Feasibility",
    badge: "RMP-2015 zoning · as amended to Oct 2026",
    badgeTitle:
      "Revised Master Plan 2015 zoning regulations for the Bengaluru and Greater Bengaluru LPA, with amendments up to UDD 338 MNJ 2026(E) of 17.10.2026.",
    authority: "the City Corporation (GBA) or BDA",
    plotScope: "a valid plot with a zone and a road width",
    search: {
      bbox: { west: 77.3, south: 12.75, east: 77.85, north: 13.25 },
      countryCodes: "in",
      placeholder: "Search a place or enter 12.9354, 77.6312",
      notFound: "No place found in Bengaluru.",
      acceptLanguage: "en",
    },
    // Opens over the example lot in Koramangala, inside the digitised RMP-2015 zoning map.
    defaultView: { center: [77.6312, 12.9354], zoom: 15.5 },
    data: { zoning: "/data/blr-rmp2015-zones.geojson", stations: "/data/blr-metro-stations.geojson", coverage: "/data/blr-rmp2015-coverage.geojson", places: "/data/blr-rmp2015-places.geojson" },
    zoningAttribution: "Zoning: BDA RMP-2015 land-use maps, PD 2.07–2.11, machine-traced from the BDA sheets; metro: GBA",
    coverageNote: {
      title: "Zoning data only inside the red line",
      body: "Only four areas of the BDA master-plan map (RMP-2015) have been digitised so far: Koramangala, Shanti Nagar, Jayanagar and Banashankari. Outside the red line the app can't tell which zone your plot is in. You can still check it: look the plot up on the BDA map, then pick that zone in the \"Zone (RMP-2015)\" list on the left.",
    },
    buildingTypes: [
      { value: "condo", label: "Apartment building" },
      { value: "townhouse", label: "Independent house / villa" },
      { value: "office", label: "Office building (partly supported)" },
      { value: "hotel", label: "Hotel / lodge (partly supported)" },
    ],
    defaultFloorHeightM: 3.0,
    defaultRoadWidthM: 9,
    sourceLanguage: "English",
  },
};

export const cityOf = (id: CityId | undefined): CityConfig => CITIES[id ?? "bangkok"];
