import { FIRE_NOC, HIGH_RISE, STILT, blrRule, blrSources } from "@/data/regulations/banglore";
import type { ComplianceCheck, ComplianceReport, DesignGeometry } from "@/features/designs/types";
import { polygonArea } from "@/features/envelope/lib/setbacks";
import { isSelfIntersecting } from "@/features/plot/lib/validate";
import { edgeSetbacksFor, heightCaps, tierForHeight, tierSetbacks, type SideKey } from "@/features/regulations/engine/bengaluru/tiers";
import { mappedRoadKeepOut } from "@/features/roads/lib/keep-out";
import { areaOutside, distanceToSegment, totalArea } from "@/lib/geo/polygons";
import { area } from "@/lib/geo/ring";
import { collisionClearCheck, finish, measureDesign, roadClearCheck, type ComplianceContext } from "./check-design";

const TOL_M = 0.02;
const TOL_M2 = 0.05;
const fmtM2 = (v: number) => `${Math.round(v).toLocaleString("en-US")} m²`;
const fmtM = (v: number) => `${(Math.round(v * 100) / 100).toLocaleString("en-US")} m`;
/** Clear fire driveway around buildings from these heights (RMP 9.1; 3.16 (xvi)(d) as amended 2026). */
const FIRE_DRIVEWAY = [
  { fromM: 30, widthM: 8 },
  { fromM: 15, widthM: 6 },
] as const;

/**
 * Independent checker for Bengaluru designs. Like the Bangkok checker it sees only the plot, the site facts and the
 * finished floors. It measures the building's own height and stilt floor, works out which setback table and height
 * band that building falls in, and rebuilds every requirement from the regulation data.
 */
export function checkDesignBengaluru(ctx: ComplianceContext, g: DesignGeometry): ComplianceReport {
  const checks: ComplianceCheck[] = [];
  const push = (c: Omit<ComplianceCheck, "sources"> & { sources?: ComplianceCheck["sources"] }) => checks.push({ sources: [], ...c });
  const ev = ctx.evaluation;
  const s = ev.blr;
  const plotAreaM2 = area(ctx.plot);

  push({
    id: "zoning",
    ruleId: "blr.use",
    category: "zoning",
    name: "Plot has a modelled RMP-2015 zone",
    required: "A zone with a FAR table",
    actual: ev.zone ? `${ev.zone.code} (${ev.zone.nameEn})` : "none",
    unit: "",
    status: ev.zone && !ev.blocking.length ? "pass" : "fail",
    explanation: ev.zone && !ev.blocking.length ? `Zone ${s?.zoneSource === "map" ? "from the digitised map" : "chosen by you"}.` : ev.blocking.join(" "),
    method: "Zoning map lookup or the zone you chose.",
    conditions: "",
  });
  if (!ev.zone || !s || ev.blocking.length) return finish(checks, { highRise: false, extraLarge: false, large: false });

  const max = { m2: ev.intensity?.maxGfaM2 ?? 0, exclusive: false };
  const m = measureDesign(plotAreaM2, g, max);
  const stiltFloor = g.floors.find((f) => f.stilt);
  const stiltM = stiltFloor ? stiltFloor.toM - stiltFloor.fromM : 0;
  const H = m.heightM;
  const highRise = H >= HIGH_RISE.high_rise_min_height_m - 1e-9;

  // ── Use ──────────────────────────────────────────────────────────────────
  if (ev.use) {
    push({
      id: "use",
      ruleId: "blr.use",
      category: "use",
      name: "Land use",
      required: "Permitted main use",
      actual: ev.use.permission,
      unit: "",
      status: ev.use.permission === "permitted" ? "pass" : ev.use.permission === "prohibited" ? "fail" : "unknown",
      explanation: ev.use.detail,
      method: "RMP-2015 land-use tables and their 2015 / 2026 amendments for the zone and building type.",
      conditions: "",
      sources: ev.cards.find((c) => c.ruleId === "blr.use")?.sources ?? [],
    });
  }

  // ── Geometry ─────────────────────────────────────────────────────────────
  const bad = g.floors.filter((f) => f.footprints.some((p) => [p.outer, ...p.holes].some((r) => r.length < 3 || isSelfIntersecting(r))));
  const recount = g.floors.reduce((t, f) => t + (f.stilt ? 0 : f.footprints.reduce((u, p) => u + polygonArea(p), 0)), 0);
  const gaps = g.floors.filter((f, i) => i > 0 && Math.abs(f.fromM - g.floors[i - 1].toM) > 1e-6);
  const misplacedStilt = g.floors.filter((f, i) => f.stilt && i !== 0);
  push({
    id: "geometry",
    ruleId: null,
    category: "geometry",
    name: "Valid geometry and floor-area accounting",
    required: "Simple polygons; stacked floors; stilt only at ground; Σ floor areas = GFA",
    actual: `${bad.length} invalid floor(s); Σ ${fmtM2(recount)} vs GFA ${fmtM2(m.gfaM2)}`,
    unit: "",
    status: !bad.length && !gaps.length && !misplacedStilt.length && Math.abs(recount - m.gfaM2) < 0.01 && g.floors.length > 0 ? "pass" : "fail",
    explanation: "Each floor's area is recomputed from its polygons; the open stilt floor is left out of floor area (3.4, 8.1).",
    method: "Self-intersection test on every ring; shoelace area of every polygon; sum over non-stilt floors.",
    conditions: "",
    floors: [...bad, ...gaps, ...misplacedStilt].map((f) => f.index),
  });

  // ── Stilt ────────────────────────────────────────────────────────────────
  if (stiltFloor) {
    const ok = stiltM <= STILT.stilt_floor_max_height_m + 1e-6;
    push({
      id: "stilt",
      ruleId: "blr.height.stilt-exclusion",
      category: "height",
      name: "Stilt parking floor",
      required: `≤ ${STILT.stilt_floor_max_height_m} m floor to floor`,
      actual: fmtM(stiltM),
      unit: "m",
      status: ok ? "pass" : "fail",
      explanation:
        H <= STILT.exclusion_applies_if_total_height_max_m + 1e-6
          ? `Total height ${fmtM(H)} ≤ ${STILT.exclusion_applies_if_total_height_max_m} m, so the stilt does not count towards height.`
          : `Total height ${fmtM(H)} is over ${STILT.exclusion_applies_if_total_height_max_m} m, so the stilt counts towards height (it still does not count as floor area).`,
      method: "Height of the ground floor marked as stilt.",
      conditions: "The stilt floor must be open on all sides and used only for parking.",
      sources: blrSources("blr.height.stilt-exclusion"),
      floors: ok ? [] : [stiltFloor.index],
    });
  }

  // ── Floor area ───────────────────────────────────────────────────────────
  const farDeficit = m.gfaM2 - s.totalFar * plotAreaM2;
  push({
    id: "far",
    ruleId: "blr.far",
    category: "intensity",
    name: "Floor area ratio (FAR)",
    required: `≤ ${Math.round(s.totalFar * 100) / 100}${s.additionalFarRatio ? ` (base ${s.baseFar} + premium/TDR)` : ""}`,
    actual: m.far.toFixed(2),
    unit: "ratio",
    status: farDeficit <= 1e-6 ? "pass" : "fail",
    explanation: `${fmtM2(m.gfaM2)} of floor area (stilt excluded) on ${fmtM2(plotAreaM2)} of plot.`,
    method: "Sum of non-stilt floor polygons ÷ plot area.",
    conditions: "Staircases, lift wells, service rooms, ducts (with limits) and parking are also excluded by 3.4 but are not separated in a massing study, so this is conservative.",
    sources: ev.cards.find((c) => c.ruleId === "blr.far")?.sources ?? [],
    deficit: farDeficit,
  });

  const coverCap = s.coverageMaxPct !== null ? (s.coverageMaxPct / 100) * plotAreaM2 : null;
  push({
    id: "coverage",
    ruleId: "blr.coverage.not-applied-up-to-4000",
    category: "open-space",
    name: "Ground coverage",
    required: coverCap === null ? "No cap for plots up to 4,000 m²" : `≤ ${s.coverageMaxPct}% (${fmtM2(coverCap)})`,
    actual: `${fmtM2(m.footprintM2)} (${Math.round(m.coverageRatio * 100)}%)`,
    unit: "m²",
    status: coverCap === null ? "not-applicable" : m.footprintM2 <= coverCap + TOL_M2 ? "pass" : "fail",
    explanation: "Coverage is the plan area of the building above plinth, stilt floor included.",
    method: "Area of the union of all floor polygons.",
    conditions: "",
    sources: blrSources("blr.coverage.not-applied-up-to-4000"),
    deficit: coverCap === null ? undefined : m.footprintM2 - coverCap,
  });

  // ── Height ───────────────────────────────────────────────────────────────
  const tier = tierForHeight(H, stiltM);
  const cap = heightCaps({ plotAreaM2, roadWidthM: ctx.site.roadWidthM, stiltM, farZone: s.farZone });
  push({
    id: "height-cap",
    ruleId: cap?.ruleId ?? "blr.height.stilt-exclusion",
    category: "height",
    name: "Height limit from plot size and road width",
    required: cap ? `≤ ${fmtM(cap.maxTotalM)} including stilt` : "No absolute cap from these rules",
    actual: fmtM(H),
    unit: "m",
    status: !cap || H <= cap.maxTotalM + 1e-6 ? "pass" : "fail",
    explanation: cap ? `${cap.reason}.` : "Height is limited by the setbacks that grow with height, by FAR and by airport limits.",
    method: "Top of the highest floor above ground.",
    conditions: "Rooftop service structures up to 4.5 m and parapets up to 1.2 m are excluded from height (3.4-A), but not near airports.",
    sources: cap ? blrSources(cap.ruleId) : [],
    deficit: cap ? H - cap.maxTotalM : undefined,
    closestFloor: g.floors.length - 1,
  });
  push({
    id: "airport",
    ruleId: "blr.height.airport",
    category: "height",
    name: "Airport height limit",
    required: "Within the AAI permissible top elevation",
    actual: fmtM(H),
    unit: "m",
    status: "unknown",
    explanation: "Read the permissible top elevation for this site on AAI NOCAS (Colour Coded Zoning Map) and compare with ground level + total height, rooftop structures included.",
    method: "—",
    conditions: "",
    sources: blrSources("blr.height.airport"),
  });
  push({
    id: "class",
    ruleId: "blr.highrise.definition",
    category: "classification",
    name: "High-rise classification (from the design's height)",
    required: `High-rise ≥ ${HIGH_RISE.high_rise_min_height_m} m; Fire NOC ≥ ${FIRE_NOC.fire_noc_min_height_m} m`,
    actual: `${fmtM(H)} → ${highRise ? "high-rise: Fire NOC needed" : H >= 15 ? "not high-rise; NBC fire provisions apply" : "ordinary building"}`,
    unit: "",
    status: "pass",
    explanation: `Setback band: ${tier.label} (Table ${tier.table}).`,
    method: "Height to the top of the last floor.",
    conditions: "A draft notification of 03.11.2026 would raise the high-rise threshold to 24 m; not applied.",
    sources: blrSources("blr.highrise.definition"),
  });

  // ── Setbacks for THIS building's band ────────────────────────────────────
  const sb = tierSetbacks(tier, { plotAreaM2, depthM: s.depthM, widthM: s.widthM, stiltM, farZone: s.farZone });
  const roles = ctx.site.edgeRoles ?? ctx.plot.map((_, i) => (i === ctx.site.roadEdgeIndex ? "front" : "side"));
  const edges = edgeSetbacksFor(roles, ctx.site.edgeLengthsM ?? roles.map(() => 0), ctx.site.roadEdgeIndex, sb);
  const plot = ctx.plot;
  const seg = (i: number) => [plot[i], plot[(i + 1) % plot.length]] as const;
  const sideOf = (i: number): SideKey => (i === ctx.site.roadEdgeIndex ? "front" : roles[i] === "rear" ? "rear" : "side");
  for (const side of ["front", "rear", "side"] as SideKey[]) {
    const mine = edges.filter((e) => sideOf(e.edgeIndex) === side && e.metres > 0);
    let worst = Infinity;
    let worstReq = 0;
    let worstActual = Infinity;
    let worstFloor = -1;
    const failing = new Set<number>();
    for (const f of g.floors) {
      for (const e of mine) {
        const [a, b] = seg(e.edgeIndex);
        const d = distanceToSegment(f.footprints, a, b);
        if (d - e.metres < worst) {
          worst = d - e.metres;
          worstReq = e.metres;
          worstActual = d;
          worstFloor = f.index;
        }
        if (d < e.metres - TOL_M) failing.add(f.index);
      }
    }
    const applies = mine.length > 0;
    const ruleId = sb.ruleId === "blr.setback.table9" ? "blr.setback.table9" : "blr.setback.table8";
    push({
      id: `setback:${side}`,
      ruleId: `blr.setback.${side}`,
      category: "setback",
      name: `${side === "front" ? "Front" : side === "rear" ? "Rear" : "Side"} setback`,
      required: applies ? `≥ ${[...new Set(mine.map((e) => fmtM(e.metres)))].join(" / ")}` : "none required",
      actual: applies ? `closest ${fmtM(worstActual)} (needs ${fmtM(worstReq)})` : "—",
      unit: "m",
      status: !applies ? "not-applicable" : failing.size ? "fail" : "pass",
      explanation: `${sb.label}. Checked on every floor, stilt included, against every ${side} edge.${failing.size ? ` Floors ${[...failing].map((i) => i + 1).join(", ")} are too close.` : ""}`,
      method: "Exact minimum distance between each floor polygon and each plot edge segment.",
      conditions: sb.oneSideOnly && side === "side" ? "This plot size needs a side setback on one side only; the longest side edge is used." : "",
      sources: blrSources(ruleId),
      floors: [...failing],
      closestFloor: applies && worstFloor >= 0 ? worstFloor : undefined,
      deficit: applies ? -worst : 0,
    });
  }

  // ── Fire driveway ────────────────────────────────────────────────────────
  // Height for this rule: the stilt is left out while the total is ≤ 15 m. "Height of 15 m" is read as above 15 m,
  // which matches Table 9's 6 m band for 15–18 m (interpretation).
  const ruleH = H <= STILT.exclusion_applies_if_total_height_max_m + 1e-6 ? H - stiltM : H;
  const drive = FIRE_DRIVEWAY.find((d) => ruleH > d.fromM + 1e-6);
  {
    let minD = Infinity;
    for (const f of g.floors) for (let i = 0; i < plot.length; i++) minD = Math.min(minD, distanceToSegment(f.footprints, ...seg(i)));
    push({
      id: "fire-driveway",
      ruleId: "blr.fire.driveway",
      category: "access",
      name: "Clear fire driveway around the building",
      required: drive ? `≥ ${drive.widthM} m clear on all sides` : "Not required under 15 m",
      actual: Number.isFinite(minD) ? `closest edge ${fmtM(minD)}` : "—",
      unit: "m",
      status: !drive ? "not-applicable" : minD >= drive.widthM - TOL_M ? "pass" : "fail",
      explanation: "The open space around the building must take an 18 t fire engine. Checked as distance from the building to every plot edge; surfaces and gates are not designed.",
      method: "Minimum distance from any floor to any plot edge.",
      conditions: "Widths from the 2026 road-widening clause and RMP 9.1. Interpretation: applied above 15 m and 30 m of rule height (stilt excluded up to 15 m total).",
      sources: blrSources("blr.fire.driveway"),
      deficit: drive ? drive.widthM - minD : undefined,
    });
  }

  // ── Containment ──────────────────────────────────────────────────────────
  const outside = g.floors.filter((f) => areaOutside(f.footprints, [{ outer: plot, holes: [] }]) > TOL_M2).map((f) => f.index);
  push({
    id: "contain-plot",
    ruleId: null,
    category: "geometry",
    name: "Building stays inside the plot",
    required: "0 m² outside",
    actual: outside.length ? `${outside.length} floor(s) cross the boundary` : "0 m² outside",
    unit: "m²",
    status: outside.length ? "fail" : "pass",
    explanation: "Each floor polygon is clipped against the plot outline.",
    method: "Polygon difference (floor − plot), area summed.",
    conditions: "",
    floors: outside,
  });

  checks.push(roadClearCheck(ctx, g, mappedRoadKeepOut(plot, ctx.roads, ev, true, sb.front), "blr.setback.front", "0 m² on the road or within the front setback from it"));
  checks.push(collisionClearCheck(ctx, g));

  // ── Parking (estimate) and unmodelled ────────────────────────────────────
  const parkingCard = ev.cards.find((c) => c.ruleId === "blr.parking.table23");
  const per = /per (\d+) m²/.exec(parkingCard?.value ?? "")?.[1];
  const need = per ? Math.ceil(m.gfaM2 / Number(per)) : null;
  // ~25 m² per car including aisles is a design assumption (D-B1), not a legal value.
  const stiltSpaces = stiltFloor ? Math.floor(totalArea(stiltFloor.footprints) / 25) : 0;
  push({
    id: "parking",
    ruleId: "blr.parking.table23",
    category: "unmodelled",
    name: "Car parking (Table 23)",
    required: need !== null ? `${need} spaces` : "Not computed (ambiguous row for apartments)",
    actual: stiltFloor ? `stilt floor holds roughly ${stiltSpaces} cars at ~25 m² each` : "no stilt floor",
    unit: "",
    status: "unknown",
    explanation: "A massing study does not lay out parking. Basement levels (up to 5) can add spaces; parking area is not counted as floor area.",
    method: "Table 23 rate × floor area; stilt capacity estimated at 25 m² per car including aisles (design assumption).",
    conditions: "",
    sources: blrSources("blr.parking.table23"),
  });
  push({
    id: "unmodelled",
    ruleId: null,
    category: "unmodelled",
    name: "Other rules not evaluated",
    required: "Nala and lake buffers, building lines, road widening, basement, projections, dwelling-unit limits",
    actual: "Not evaluated",
    unit: "",
    status: "unknown",
    explanation: `These apply to real projects and can reduce the buildable area. See the Rules tab and the data notes (${blrRule("blr.buffer.nala").name.toLowerCase()}, lake buffers, Table 26 building lines).`,
    method: "—",
    conditions: "",
  });

  return finish(checks, { highRise, extraLarge: false, large: false });
}
