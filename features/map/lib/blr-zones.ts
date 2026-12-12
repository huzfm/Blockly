/**
 * Plain-language names, colours and one-line meanings for the Bengaluru RMP-2015
 * zone codes, used on the map (labels, colour key, hover card). The official
 * names stay in the rule panels; these are for reading the map at a glance.
 *
 * Colours follow the BDA legend where they can (yellow homes, orange mixed,
 * blue commercial, purple industry, green parks) but public/semi-public is
 * pink rather than the BDA red, because red marks the mapped-area outline.
 */
export interface BlrZoneStyle {
  /** Short map label. */
  name: string;
  /** Official RMP-2015 name. */
  official: string;
  /** What the land is for, in one line. */
  meaning: string;
  colour: string;
  /** True when the app has building rules for the zone (floor space, height, setbacks). */
  modelled: boolean;
}

export const BLR_ZONE_STYLES: Record<string, BlrZoneStyle> = {
  "R-MAIN": {
    name: "Homes",
    official: "Residential (Main)",
    meaning: "Houses and apartments; only small shops and services.",
    colour: "#FACC15",
    modelled: true,
  },
  "R-MIX": {
    name: "Homes + shops",
    official: "Residential (Mixed)",
    meaning: "Homes mixed with shops, offices and services.",
    colour: "#F97316",
    modelled: true,
  },
  "C-CENTRAL": {
    name: "Central business",
    official: "Commercial (Central)",
    meaning: "Dense central commercial area.",
    colour: "#1D4ED8",
    modelled: true,
  },
  "C-BUSINESS": {
    name: "Business",
    official: "Commercial (Business)",
    meaning: "Shops, offices and business premises.",
    colour: "#2563EB",
    modelled: true,
  },
  "MUTATION-CORRIDOR": {
    name: "Changing corridor",
    official: "Mutation Corridor",
    meaning: "Road frontage being converted to commercial use.",
    colour: "#6366F1",
    modelled: true,
  },
  "C-AXES": {
    name: "Main-road commercial",
    official: "Commercial Axes",
    meaning: "Plots along main roads where commercial use is allowed.",
    colour: "#06B6D4",
    modelled: true,
  },
  "I-GEN": {
    name: "Industry",
    official: "Industrial (General)",
    meaning: "Factories, workshops and warehouses.",
    colour: "#7C3AED",
    modelled: true,
  },
  "I-HITECH": {
    name: "Hi-tech industry",
    official: "High Tech",
    meaning: "IT and hi-tech industry.",
    colour: "#C084FC",
    modelled: false,
  },
  PSP: {
    name: "Schools, hospitals, public",
    official: "Public / Semi-public",
    meaning: "Schools, colleges, hospitals, temples, government offices.",
    colour: "#DB2777",
    modelled: false,
  },
  "G-PARK": {
    name: "Park",
    official: "Parks and open spaces",
    meaning: "Parks, playgrounds and cemeteries.",
    colour: "#16A34A",
    modelled: false,
  },
  "G-LAKE": {
    name: "Lake",
    official: "Lake / tank",
    meaning: "Lakes and tanks; no building.",
    colour: "#38BDF8",
    modelled: false,
  },
  "T-TRANS": {
    name: "Transport",
    official: "Traffic and Transportation",
    meaning: "Bus depots, railway land and major roads.",
    colour: "#6B7280",
    modelled: false,
  },
  "U-UTIL": {
    name: "Utilities",
    official: "Public Utilities",
    meaning: "Power, water and waste facilities.",
    colour: "#A16207",
    modelled: false,
  },
  UNCLASSIFIED: {
    name: "Defence / unzoned",
    official: "Unclassified use",
    meaning: "Land the plan leaves unzoned, mostly defence land.",
    colour: "#94A3B8",
    modelled: false,
  },
};

/** Zones that appear on the digitised map, in the order the colour key lists them. */
export const BLR_KEY_ORDER = ["R-MAIN", "R-MIX", "C-BUSINESS", "C-AXES", "I-GEN", "I-HITECH", "PSP", "G-PARK", "G-LAKE", "T-TRANS", "U-UTIL", "UNCLASSIFIED"] as const;

export const blrZoneStyle = (code: string): BlrZoneStyle | undefined => BLR_ZONE_STYLES[code];
