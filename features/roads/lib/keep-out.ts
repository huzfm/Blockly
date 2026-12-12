import { rulesForZone } from "@/data/regulations/bangkok";
import type { KeepOut } from "@/features/envelope/lib/compute-envelope";
import { requireRule, roadSetbackFromBoundary } from "@/features/regulations/engine/rules";
import type { SiteEvaluation } from "@/features/regulations/engine/types";
import { differencePolygons } from "@/lib/geo/polygons";
import type { Ring2 } from "@/types/geo";
import { roadKeepOut, roadSurface, type LocalRoad } from "./roads";

/** Rule ids of the two keep-out areas a verified road through the plot creates. */
export const ROAD_SURFACE_RULE_ID = "road.mapped-surface";
export const ROAD_SURFACE_SETBACK_RULE_ID = "road.mapped-setback";

/**
 * What a verified road through the plot keeps free of building: the road itself (centreline ± half its width) and
 * the ordinance ข้อ 50 road setback measured from its boundary. `tiered` is whether the width-dependent tiers apply
 * (a building over 2 storeys / 8 m, or a large one); the site-level envelope assumes they do, like the edge
 * setbacks, and the checker decides from the measured building.
 */
export function mappedRoadKeepOut(plot: Ring2, roads: LocalRoad[] | undefined, evaluation: SiteEvaluation, tiered: boolean, frontSetbackM?: number): KeepOut[] {
  if (!roads?.length || !evaluation.zone) return [];
  const surface = roadSurface(plot, roads);
  let setback: (widthM: number) => number;
  if (evaluation.city === "bengaluru") {
    // A road through the plot is another road front: keep the front setback from it. The site envelope uses the
    // lowest regime's front setback; the checker passes the measured building's own.
    const m = frontSetbackM ?? evaluation.scenarios[0]?.edgeSetbacks.find((e) => e.role === "road")?.metres ?? 0;
    setback = () => m;
  } else {
    const params = requireRule(rulesForZone(evaluation.zone), "bc.road-setback", "road-setback-tiers").params;
    setback = (w) => roadSetbackFromBoundary(params, w, tiered).metres;
  }
  const all = roadKeepOut(plot, roads, setback);
  return [
    { ruleId: ROAD_SURFACE_RULE_ID, polygons: surface },
    { ruleId: ROAD_SURFACE_SETBACK_RULE_ID, polygons: differencePolygons(all, surface) },
  ].filter((k) => k.polygons.length > 0);
}
