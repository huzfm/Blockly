"use client";

import type { ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { usePlannerStore } from "@/store/planner-store";

/** Plain-language definitions of the planning terms used in the interface. */
export const GLOSSARY = {
  far: "Floor Area Ratio: total floor area divided by plot area. In ย.9 the limit is 7, so a 1,000 m² plot may hold up to 7,000 m² of floor area.",
  gfa: "Gross floor area: the sum of every floor's area, measured from each floor's outline.",
  osr: "Open Space Ratio, as the Bangkok plan defines it: open (unbuilt) ground divided by total floor area, in percent. Not open ground divided by plot area.",
  setback: "The minimum distance a building must keep from a plot boundary or road. It can grow with the building's height.",
  row: "Right-of-way: the full legal width of the road, boundary to boundary, not just the paved lanes. Many rules depend on it.",
  skyPlane: "A sloping height limit from the road: at any point, the building may be at most twice as tall as the distance to the far side of the road.",
  envelope: "The largest 3D space a building may occupy after setbacks, height limits and the sky plane. A design fills only part of it.",
  frontage: "Length of the plot edge that faces the road.",
  highRise: "Under Bangkok building law a high-rise is 23 m or taller, and an extra-large building has 10,000 m² or more floor area. Both bring stricter access, setback and fire rules.",
  floorToFloor: "Vertical distance from one floor level to the next, including the slab.",
  coverage: "Share of the plot covered by the building's footprint seen from above.",
  rai: "Thai land unit: 1 rai = 1,600 m².",
  roadEdge: "The plot edge that adjoins the public road. Road setbacks, the sky plane and access rules are measured from it.",
  blrZone: "Land-use zone of the Revised Master Plan 2015 (e.g. Residential Main, Commercial Business). It decides the permitted uses and the FAR table.",
  ring: "RMP-2015 divides Bengaluru into three rings: I inside the Core Ring Road, II up to the Outer Ring Road, III beyond. Offices and hotels in residential zones, and some FAR bonuses, depend on it.",
  premiumFar: "Extra floor area above the zone's FAR: Premium FAR is bought from the City Corporation; TDR comes from development-rights certificates. Together up to 60% more on roads of 9 m or wider.",
  stilt: "An open ground floor on columns used only for car parking (up to 3 m). It is not counted as floor area, nor in height while the building is 15 m or less.",
} as const;

/** Bengaluru wording where the meaning differs from Bangkok's. */
const BENGALURU: Partial<Record<keyof typeof GLOSSARY, string>> = {
  far: "Floor Area Ratio: total floor area divided by plot area. In Bengaluru it depends on the zone, the plot size and the road width (e.g. 1.75 in Residential Main for a plot up to 360 m² or a road up to 12 m; the lower of the two rows applies).",
  setback: "The open space a building must keep from each plot boundary. In Bengaluru it is set by the plot size up to 12 m of height, then by the building's total height (5 m to 16 m all round), from the ground up.",
  highRise: "In Bengaluru a high-rise building is 21 m or taller (including stilt). It needs a Fire NOC; from 15 m, National Building Code fire provisions apply.",
  coverage: "Share of the plot covered by the building, seen from above. In Bengaluru the coverage limit is not applied to plots up to 4,000 m².",
  envelope: "The largest 3D space a building may occupy after setbacks and height limits. A design fills only part of it.",
  roadEdge: "The plot edge that adjoins the public road: the front. Front, rear and side setbacks are measured from the plot's edges.",
  row: "Road width: the full width of the road boundary to boundary, including footpaths and drains, measured at the middle of the plot. FAR, height and uses depend on it.",
};

export type TermKey = keyof typeof GLOSSARY;

/** The definition shown for a term in a city. */
export const glossaryText = (k: TermKey, city: string) => (city === "bengaluru" ? BENGALURU[k] : undefined) ?? GLOSSARY[k];

/** A term with a dotted underline that explains itself on hover or keyboard focus. */
export function Term({ k, children }: { k: TermKey; children: ReactNode }) {
  const city = usePlannerStore((s) => s.city);
  const text = glossaryText(k, city);
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span tabIndex={0} />}
        className="cursor-help underline decoration-muted-foreground/60 decoration-dotted underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {children}
      </TooltipTrigger>
      <TooltipContent className="max-w-72 leading-snug">{text}</TooltipContent>
    </Tooltip>
  );
}
