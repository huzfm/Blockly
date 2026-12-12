import {
  C_CENTRAL_RELIEF,
  NARROW_ROAD_CAP,
  SMALL_PLOT_CAP,
  STILT,
  TABLE8,
  TABLE8_MAX_HEIGHT_M,
  TABLE8_PLOT_LIMIT_M2,
  TABLE9,
  type FarZoneCode,
  type Table8Side,
} from "@/data/regulations/banglore";
import type { EdgeSetback } from "../types";

/**
 * Bengaluru setbacks and height bands (RMP-2015 3.1, Tables 8 and 9, as amended in 2025-26).
 *
 * Unlike Bangkok, a Bengaluru setback depends on the building's TOTAL height and applies to the whole building:
 * a 30 m building keeps 10 m on every side from the ground up. So each Table 9 height band is its own regime,
 * not a step in one envelope.
 *
 * Height is counted two ways (2025-26 amendments):
 * - total height H, from average ground level, including an open stilt parking floor;
 * - "rule height": H minus the stilt floor (≤ 3 m), but only while H ≤ 15 m.
 * Table 8 applies while the rule height is ≤ 12 m, i.e. H ≤ 12 m + stilt.
 */

export type SideKey = "front" | "rear" | "side";

export interface SideSetbacks {
  front: number;
  rear: number;
  side: number;
  /** Table 8 rows for the smallest plots require the side setback on one side only. */
  oneSideOnly: boolean;
  /** Which rule and row produced the numbers (rule id + short label). */
  ruleId: string;
  label: string;
}

/** Plot-size band lookup: (lo, hi]; the first band includes 0. */
export function inBand(v: number, band: readonly [number, number | null], first: boolean, maxExclusive = false): boolean {
  const [lo, hi] = band;
  const aboveLo = first ? v >= lo : v > lo;
  const belowHi = hi === null || (maxExclusive ? v < hi : v <= hi);
  return aboveLo && belowHi;
}

function sideMetres(v: Table8Side | undefined, depthM: number, widthM: number): number {
  if (v === null || v === undefined) return 0;
  if (typeof v === "number") return v;
  if ("pct_of_depth" in v) return (v.pct_of_depth / 100) * depthM;
  return (v.pct_of_width / 100) * widthM;
}

/** Table 8: setbacks for a building whose rule height is ≤ 12 m. */
export function table8Setbacks(plotAreaM2: number, depthM: number, widthM: number): SideSetbacks {
  if (plotAreaM2 > TABLE8_PLOT_LIMIT_M2) {
    const m = TABLE8.above4000AllSidesM;
    return { front: m, rear: m, side: m, oneSideOnly: false, ruleId: "blr.setback.table8", label: `plot > ${TABLE8_PLOT_LIMIT_M2.toLocaleString("en-US")} m²: ${m} m all round` };
  }
  const i = TABLE8.rows.findIndex((r, k) => inBand(plotAreaM2, r.plot_m2, k === 0));
  const row = TABLE8.rows[Math.max(0, i)];
  const front = sideMetres(row.front, depthM, widthM);
  const rear = sideMetres(row.rear, depthM, widthM);
  const oneSide = !!row.sides;
  const side = row.sides ? row.sides.metres : Math.max(sideMetres(row.left, depthM, widthM), sideMetres(row.right, depthM, widthM));
  const [lo, hi] = row.plot_m2;
  return { front, rear, side, oneSideOnly: oneSide, ruleId: "blr.setback.table8", label: `Table 8, plot ${i === 0 ? "up to" : `${lo}–`}${hi ?? ""} m²` };
}

export interface HeightTier {
  id: string;
  /** Total height range (m, incl. stilt): (fromM, toM]; toM null = no upper bound. */
  fromM: number;
  toM: number | null;
  table: "8" | "9";
  label: string;
}

/** Height of the stilt floor actually built: the floor-to-floor height, up to the legal maximum. */
export const stiltHeight = (stilt: boolean, floorHeightM: number) => (stilt ? Math.min(STILT.stilt_floor_max_height_m, floorHeightM) : 0);

const fmt = (v: number) => (Math.round(v * 100) / 100).toLocaleString("en-US");

/**
 * Height regimes for a plot: Table 8 up to 12 m (+ stilt), then one per Table 9 band. A band that the stilt
 * allowance already covers (12–15 m with a 3 m stilt) is left out.
 */
export function heightTiers(stiltM: number): HeightTier[] {
  const t8Top = TABLE8_MAX_HEIGHT_M + stiltM;
  const tiers: HeightTier[] = [
    { id: "blr-t8", fromM: 0, toM: t8Top, table: "8", label: stiltM > 0 ? `Up to ${fmt(t8Top)} m (12 m + stilt)` : `Up to ${fmt(t8Top)} m` },
  ];
  for (const b of TABLE9) {
    const from = Math.max(b.fromM, t8Top);
    if (b.toM !== null && from >= b.toM - 1e-9) continue;
    tiers.push({
      id: `blr-${b.fromM}-${b.toM ?? "up"}`,
      fromM: from,
      toM: b.toM,
      table: "9",
      label: b.toM === null ? `Over ${fmt(from)} m` : `${fmt(from)}–${fmt(b.toM)} m`,
    });
  }
  return tiers;
}

/** The tier a building of total height H belongs to (for the checker). */
export function tierForHeight(heightM: number, stiltM: number): HeightTier {
  const tiers = heightTiers(stiltM);
  return tiers.find((t) => heightM > t.fromM - 1e-9 && (t.toM === null || heightM <= t.toM + 1e-9)) ?? tiers[tiers.length - 1];
}

/**
 * Setbacks for a building in this tier. Table 9's first band (12–15 m) depends on the stilt and the plot size; the
 * Commercial (Central) zone waives rear/side (and, up to 150 m², all but front) setbacks for buildings under Table 8.
 */
export function tierSetbacks(
  tier: HeightTier,
  site: { plotAreaM2: number; depthM: number; widthM: number; stiltM: number; farZone: FarZoneCode },
): SideSetbacks {
  const t8 = table8Setbacks(site.plotAreaM2, site.depthM, site.widthM);
  if (tier.table === "8") {
    if (site.farZone === "C-CENTRAL" && site.plotAreaM2 <= C_CENTRAL_RELIEF.noRearSidesUpToM2) {
      return { ...t8, rear: 0, side: 0, oneSideOnly: false, ruleId: "blr.setback.commercial-central-relief", label: `Commercial (Central) relief, plot ≤ ${C_CENTRAL_RELIEF.noRearSidesUpToM2} m²: front only` };
    }
    return t8;
  }
  const band = TABLE9.find((b) => b.fromM <= tier.fromM + 1e-9 && (b.toM === null || tier.fromM < b.toM))!;
  if (band.allRound !== undefined) {
    return { front: band.allRound, rear: band.allRound, side: band.allRound, oneSideOnly: false, ruleId: "blr.setback.table9", label: `Table 9: ${band.allRound} m all round` };
  }
  // 12–15 m band.
  if (site.plotAreaM2 <= SMALL_PLOT_CAP.plot_area_max_m2) return { ...t8, label: `${t8.label} (plot ≤ ${SMALL_PLOT_CAP.plot_area_max_m2} m², up to 15 m incl. stilt: Table 8)` };
  if (site.stiltM > 0 && site.plotAreaM2 <= TABLE8_PLOT_LIMIT_M2 && band.stiltSmall) {
    const s = band.stiltSmall;
    return {
      front: Math.max(s.front, s.orTable8IfHigher ? t8.front : 0),
      rear: Math.max(s.rear, s.orTable8IfHigher ? t8.rear : 0),
      side: Math.max(s.sides, s.orTable8IfHigher ? t8.side : 0),
      oneSideOnly: false,
      ruleId: "blr.setback.table9",
      label: `Table 9, 12–15 m with stilt: ${s.front} / ${s.rear} / ${s.sides} m or Table 8, whichever is higher`,
    };
  }
  const m = site.stiltM > 0 ? band.stiltLarge! : band.noStilt!;
  return { front: m, rear: m, side: m, oneSideOnly: false, ruleId: "blr.setback.table9", label: `Table 9, 12–15 m ${site.stiltM > 0 ? "with stilt, plot > 4,000 m²" : "without stilt"}: ${m} m all round` };
}

/** Rule id shown for each side (map colours and legends). */
export const SIDE_RULE_IDS: Record<SideKey, string> = { front: "blr.setback.front", rear: "blr.setback.rear", side: "blr.setback.side" };

/**
 * Per-edge setbacks. The road edge is the front; the others are rear or side by their direction. Where Table 8
 * asks for a side setback on "any one side", it is put on the longest side edge (an assumption: the owner chooses).
 */
export function edgeSetbacksFor(roles: readonly ("front" | "side" | "rear")[], lengths: readonly number[], roadEdgeIndex: number, sb: SideSetbacks): EdgeSetback[] {
  let oneSide = -1;
  if (sb.oneSideOnly) {
    let best = -1;
    roles.forEach((r, i) => {
      if (r === "side" && i !== roadEdgeIndex && (lengths[i] ?? 0) > best) {
        best = lengths[i] ?? 0;
        oneSide = i;
      }
    });
  }
  return roles.map((role0, i) => {
    const role = i === roadEdgeIndex ? "front" : role0;
    const metres = role === "front" ? sb.front : role === "rear" ? sb.rear : sb.oneSideOnly && i !== oneSide ? 0 : sb.side;
    const ruleId = SIDE_RULE_IDS[role];
    const components = metres > 0 ? [{ ruleId, metres }] : [];
    return { edgeIndex: i, role: i === roadEdgeIndex ? "road" : "neighbour", metres, governingRuleId: metres > 0 ? ruleId : null, components };
  });
}

export interface HeightCap {
  /** Max total height including the stilt floor (m). */
  maxTotalM: number;
  reason: string;
  ruleId: string;
}

/** Absolute height caps from plot size (≤ 250 m²) and, in Residential (Main), roads under 9 m. Lowest wins. */
export function heightCaps(site: { plotAreaM2: number; roadWidthM: number; stiltM: number; farZone: FarZoneCode }): HeightCap | null {
  const caps: HeightCap[] = [];
  if (site.plotAreaM2 <= SMALL_PLOT_CAP.plot_area_max_m2) {
    caps.push({
      maxTotalM: SMALL_PLOT_CAP.max_height_m + site.stiltM,
      reason: `Plots up to ${SMALL_PLOT_CAP.plot_area_max_m2} m² may be at most ${SMALL_PLOT_CAP.max_height_m} m tall, excluding a stilt floor`,
      ruleId: "blr.height.small-plot-cap",
    });
  }
  if (site.farZone === "R-MAIN" && site.roadWidthM < NARROW_ROAD_CAP.road_width_below_m) {
    caps.push({
      maxTotalM: NARROW_ROAD_CAP.max_height_m,
      reason: `In Residential (Main), on a road narrower than ${NARROW_ROAD_CAP.road_width_below_m} m the height is limited to ${NARROW_ROAD_CAP.max_height_m} m including the stilt`,
      ruleId: "blr.height.narrow-road-cap-rmain",
    });
  }
  return caps.length ? caps.reduce((a, b) => (b.maxTotalM < a.maxTotalM ? b : a)) : null;
}
