import {
  BUILDING_TYPE_NAMES,
  COVERAGE_NOT_APPLIED,
  FAR_ZONES,
  FIRE_NOC,
  HIGH_RISE,
  LAND_USE_SOURCES,
  METRO,
  PREMIUM_FAR,
  RING_BONUS,
  SMALL_PLOT_CAP,
  SPACE_STANDARDS,
  STILT,
  TABLE8_MAX_HEIGHT_M,
  ZONE_USES,
  blrRule,
  blrSources,
  type BlrBuildingType,
  type BlrUse,
  type BlrZoneCode,
  type FarRow,
  type FarZoneCode,
} from "@/data/regulations/banglore";
import { coverageWarning } from "@/features/zoning/lib/coverage-warning";
import type { VerificationStatus, Zone } from "@/data/regulations/schema";
import type { BengaluruOptions, BengaluruSummary, Outcome, RuleCard, Scenario, SiteEvaluation, SiteInput, UseEvaluation } from "../types";
import { edgeSetbacksFor, heightCaps, heightTiers, inBand, stiltHeight, table8Setbacks, tierSetbacks, type SideSetbacks } from "./tiers";

const fmtM2 = (v: number) => `${Math.round(v).toLocaleString("en-US")} m²`;
const fmtM = (v: number) => `${(Math.round(v * 100) / 100).toLocaleString("en-US")} m`;
const fmtR = (v: number) => (Math.round(v * 100) / 100).toLocaleString("en-US");

export const DEFAULT_BLR_OPTIONS: BengaluruOptions = { zone: null, axesBaseZone: "R-MAIN", ring: null, stilt: true, extraFar: "none", floorHeightM: 3 };

/** Verification wording in the data → the shared status badge. */
export function badgeStatus(verification: string, interpretationFlagged = false): VerificationStatus {
  if (/not-extracted|unverified|not-obtained/.test(verification)) return "unknown";
  if (interpretationFlagged) return "assumed";
  return /verified/.test(verification) ? "verified" : "unknown";
}

const ZONE_COLOURS: Record<BlrZoneCode, string> = {
  "R-MAIN": "#E8C547",
  "R-MIX": "#E8923A",
  "C-CENTRAL": "#1D4ED8",
  "C-BUSINESS": "#3B82F6",
  "MUTATION-CORRIDOR": "#6366F1",
  "C-AXES": "#60A5FA",
  "I-GEN": "#8E5CB5",
};

/** The shared Zone shape, built from the Bengaluru data (its rules live in the JSON, not in Zone.rules). */
function zoneObject(code: BlrZoneCode, source: "map" | "selected"): Zone {
  const use = ZONE_USES[code];
  return {
    code,
    nameTh: "",
    nameEn: use.name,
    colour: ZONE_COLOURS[code],
    purposeEn: `Main use: ${use.mainUse}`,
    geography: {
      dataset: "blr-rmp2015-zones",
      property: "zone",
      value: code,
      areaCount: 0,
      status: source === "map" ? "assumed" : "unknown",
      note:
        source === "map"
          ? "From the RMP-2015 Proposed Land Use map (PD 2.07–2.11), machine-traced from the BDA sheets and not human-verified. Boundaries can be a few metres out: confirm against the BDA map sheet."
          : "Zone chosen by you. Confirm it on the RMP-2015 Proposed Land Use map for the planning district.",
    },
    supportedBuildingTypes: ["condo", "townhouse"],
    partiallySupportedBuildingTypes: ["office", "hotel"],
    rules: [],
  };
}

function empty(blocking: string[], zone: Zone | null = null, cards: RuleCard[] = []): SiteEvaluation {
  return { zone, blocking, support: "unsupported", use: null, intensity: null, openSpace: null, scenarios: [], cards, warnings: [], city: "bengaluru" };
}

/** Pick the FAR row(s) for a plot and road. */
function farRow(zone: FarZoneCode, plotM2: number, roadM: number): { row: FarRow; coveragePct: number; detail: string } | { gap: string } {
  const z = FAR_ZONES[zone];
  const byRoad = (r: FarRow, k: number) => !r.road_m || inBand(roadM, r.road_m, k === 0, r.road_max_exclusive);
  const byPlot = (r: FarRow, k: number) => !r.plot_m2 || inBand(plotM2, r.plot_m2, k === 0);
  if (z.lowerOfPlotAndRoad) {
    const p = z.rows.find(byPlot);
    const r = z.rows.find(byRoad);
    if (!p || !r) return { gap: `No ${z.table} row matches a ${fmtM2(plotM2)} plot on a ${fmtM(roadM)} road.` };
    const row = p.far <= r.far ? p : r;
    return {
      row,
      coveragePct: Math.min(p.coverage_max_pct, r.coverage_max_pct),
      detail: `plot-size row FAR ${p.far}, road-width row FAR ${r.far}: the lower applies (3.4 (iii)-(iv))`,
    };
  }
  const row = z.rows.find((r, k) => byRoad(r, k) && byPlot(r, k));
  if (!row) {
    return {
      gap:
        zone === "C-BUSINESS"
          ? `${z.table} has a row for roads "less than 9" m and "above 9" m; a road of exactly ${fmtM(roadM)} falls in neither (flagged for manual review).`
          : `No ${z.table} row matches this plot and road.`,
    };
  }
  return { row, coveragePct: row.coverage_max_pct, detail: row.road_m ? `road-width row ${row.road_m[0]}–${row.road_m[1] ?? "…"} m` : row.plot_m2 ? `plot-size row` : "single row" };
}

/** Use permission from the land-use matrix. */
function evaluateUse(zone: BlrZoneCode, farZone: FarZoneCode, input: SiteInput, opts: BengaluruOptions): UseEvaluation {
  const bt = input.buildingType as BlrBuildingType;
  const typeName = BUILDING_TYPE_NAMES[bt].split(" - ")[0];
  let use: BlrUse | undefined = ZONE_USES[zone].uses[bt];
  // Commercial Axes: the base zone's uses, plus C2/C3 on plots above 240 m².
  if (zone === "C-AXES") {
    const base = ZONE_USES[farZone].uses[bt];
    const extra = ZONE_USES["C-AXES"].uses[bt];
    if (extra && input.plotAreaM2 > (extra.min_plot_m2_exclusive ?? 0) && input.roadWidthM >= (extra.min_road_m ?? 0)) use = { permission: "permitted", space_standard: bt === "office" || bt === "hotel" ? bt : undefined };
    else use = base;
  }
  if (!use) return { permission: "prohibited", detail: `${typeName} is not listed as a use in this zone.`, maxGfaM2: null };

  const notes: string[] = [];
  if (use.permission === "prohibited") return { permission: "prohibited", detail: `${typeName}: not a permitted main use in ${ZONE_USES[zone].name}. ${use.note ?? ""}`.trim(), maxGfaM2: null };

  if (use.prohibited_if && input.roadWidthM < use.prohibited_if.road_below_m && input.plotAreaM2 < use.prohibited_if.plot_below_m2) {
    return { permission: "prohibited", detail: `On a road under ${use.prohibited_if.road_below_m} m and a plot under ${use.prohibited_if.plot_below_m2} m², only C2, I-2, R and U4 uses are allowed.`, maxGfaM2: null };
  }

  if (use.permission === "by-ring") {
    if (!opts.ring) {
      return {
        permission: "conditional",
        detail: `Depends on the ring: not allowed as the main use in Rings I and II; in Ring III only on a plot over ${use.ring_III?.min_plot_m2_exclusive} m² with ${use.ring_III?.min_frontage_m} m frontage on a road over ${use.ring_III?.min_road_m_exclusive} m. Choose the ring in Review local planning details.`,
        maxGfaM2: null,
      };
    }
    if (opts.ring !== "III" || !use.ring_III) {
      return { permission: "prohibited", detail: `In Ring ${opts.ring}, offices and hotels are allowed here only as an ancillary use (up to 20% of floor area or 50 m², on roads of 12 m or more), not as the main use.`, maxGfaM2: null };
    }
    const c = use.ring_III;
    const missing = [
      input.plotAreaM2 > c.min_plot_m2_exclusive ? null : `plot over ${c.min_plot_m2_exclusive} m² (you have ${fmtM2(input.plotAreaM2)})`,
      input.roadFrontageM >= c.min_frontage_m ? null : `frontage of ${c.min_frontage_m} m or more (you have ${fmtM(input.roadFrontageM)})`,
      input.roadWidthM > c.min_road_m_exclusive ? null : `road wider than ${c.min_road_m_exclusive} m (you entered ${fmtM(input.roadWidthM)})`,
    ].filter(Boolean);
    if (missing.length) return { permission: "prohibited", detail: `In Ring III this is allowed as the main use only with a ${missing.join(", a ")}.`, maxGfaM2: null };
    notes.push(`Ring III: ${c.category} allowed (plot, frontage and road conditions met).`);
  }

  if (use.permission === "conditional" && use.min_road_m !== undefined && !use.ring_III) {
    if (input.roadWidthM < use.min_road_m) return { permission: "prohibited", detail: `Apartments need a road of at least ${use.min_road_m} m (you entered ${fmtM(input.roadWidthM)}).`, maxGfaM2: null };
    notes.push(`Road ≥ ${use.min_road_m} m: met.`);
    if (use.note) notes.push(use.note);
  }

  const std = use.space_standard ? SPACE_STANDARDS[use.space_standard] : null;
  if (std) {
    if (input.roadWidthM < std.min_road_m || input.plotAreaM2 < std.min_plot_m2) {
      return {
        permission: "prohibited",
        detail: `Table 7 space standard for ${std.applies_to.toLowerCase()}: road ≥ ${std.min_road_m} m and plot ≥ ${std.min_plot_m2} m² (you have ${fmtM(input.roadWidthM)} and ${fmtM2(input.plotAreaM2)}).`,
        maxGfaM2: null,
      };
    }
    notes.push(`Table 7: road ≥ ${std.min_road_m} m and plot ≥ ${std.min_plot_m2} m² met.`);
  }
  if (use.small_site_note) notes.push(use.small_site_note);
  const conditional = use.permission === "conditional" && bt === "condo";
  return {
    permission: conditional ? "conditional" : "permitted",
    detail: [`${typeName}: permitted in ${ZONE_USES[zone].name}.`, ...notes].join(" "),
    maxGfaM2: null,
  };
}

export function evaluateBengaluru(input: SiteInput): SiteEvaluation {
  const opts = input.blr ?? DEFAULT_BLR_OPTIONS;
  const zm = input.zoneMatch;

  // ── Zone ─────────────────────────────────────────────────────────────────
  let zone: BlrZoneCode | null = opts.zone;
  let zoneSource: "map" | "selected" = "selected";
  if (!zone) {
    if (zm.status === "pending") return empty(["Checking the zoning map…"]);
    const warning = coverageWarning(zm, input.plotAreaM2, "bengaluru");
    if (warning) return empty([warning.title + ". " + warning.detail]);
    zone = zm.parts[0].zone as BlrZoneCode;
    zoneSource = "map";
  }
  const farZone: FarZoneCode = zone === "C-AXES" ? opts.axesBaseZone : zone;
  const zoneObj = zoneObject(zone, zoneSource);
  const bt = input.buildingType as BlrBuildingType;
  const support = bt === "condo" || bt === "townhouse" ? "supported" : "partial";

  // ── Use ──────────────────────────────────────────────────────────────────
  const use = evaluateUse(zone, farZone, input, opts);
  const useCard = cardFromUse(zone, use);
  if (use.permission === "prohibited") return { ...empty([use.detail], zoneObj, [useCard]), support };

  const far = FAR_ZONES[farZone];
  if (far.plotAreaMaxM2 !== null && input.plotAreaM2 > far.plotAreaMaxM2) {
    return {
      ...empty(
        [`${far.name} tables cover plots up to ${fmtM2(far.plotAreaMaxM2)}. Larger plots fall under the development-plan regulations (Chapter 7), which this tool does not model.`],
        zoneObj,
        [useCard],
      ),
      support,
    };
  }
  if (far.minFrontageM !== null && input.roadFrontageM < far.minFrontageM) {
    return { ...empty([`${far.name} benefits need a frontage of at least ${far.minFrontageM} m on the corridor (this plot has ${fmtM(input.roadFrontageM)}).`], zoneObj, [useCard]), support };
  }

  // ── FAR ──────────────────────────────────────────────────────────────────
  const fr = farRow(farZone, input.plotAreaM2, input.roadWidthM);
  if ("gap" in fr) return { ...empty([fr.gap], zoneObj, [useCard]), support };
  const baseFar = fr.row.far;
  const premRow = PREMIUM_FAR.find((r) => input.roadWidthM >= r.road_m.min_inclusive && (r.road_m.max_exclusive === null || input.roadWidthM < r.road_m.max_exclusive));
  const extraRatio =
    opts.extraFar === "none" || !premRow ? 0 : opts.extraFar === "premium" ? (premRow.max_additional_far_premium_only ?? 0) : premRow.max_additional_far_with_tdr_and_premium;
  const totalFar = baseFar * (1 + extraRatio);
  const maxGfa = totalFar * input.plotAreaM2;
  const coverageApplies = input.plotAreaM2 > COVERAGE_NOT_APPLIED.plot_area_max_m2;

  // ── Height regimes ───────────────────────────────────────────────────────
  const stiltM = stiltHeight(opts.stilt, opts.floorHeightM);
  const depthM = input.plotDepthM ?? Math.sqrt(input.plotAreaM2);
  const widthM = input.plotWidthM ?? Math.sqrt(input.plotAreaM2);
  const roles = input.edgeRoles ?? Array.from({ length: input.edgeCount }, (_, i) => (i === input.roadEdgeIndex ? "front" : "side"));
  const lengths = input.edgeLengthsM ?? roles.map(() => 0);
  const cap = heightCaps({ plotAreaM2: input.plotAreaM2, roadWidthM: input.roadWidthM, stiltM, farZone });
  const site = { plotAreaM2: input.plotAreaM2, depthM, widthM, stiltM, farZone };

  const scenarios: Scenario[] = heightTiers(stiltM).map((t) => {
    const sb = tierSetbacks(t, site);
    const edges = edgeSetbacksFor(roles, lengths, input.roadEdgeIndex, sb);
    const capped = cap && (t.toM === null || cap.maxTotalM < t.toM - 1e-9);
    const unavailable = cap && cap.maxTotalM <= t.fromM + 1e-9;
    const top = capped ? cap.maxTotalM : t.toM;
    const highRise = t.fromM >= HIGH_RISE.high_rise_min_height_m - 1e-9;
    return {
      id: t.id,
      label: t.label,
      description: `${sb.label}. ${t.table === "8" ? `Up to ${fmtR(TABLE8_MAX_HEIGHT_M)} m${stiltM > 0 ? ` plus a ${fmtM(stiltM)} stilt parking floor` : ""}: setbacks by plot size, front / rear as a share of depth, sides of width.` : "All-round setback set by the building's total height, kept on every floor from the ground up."}${highRise ? ` High-rise (≥ ${HIGH_RISE.high_rise_min_height_m} m): Fire NOC needed.` : ""}`,
      heightRangeM: { min: t.fromM, max: top, maxExclusive: false },
      maxGfaM2: maxGfa,
      maxGfaExclusive: false,
      edgeSetbacks: edges,
      bands: [{ fromM: 0, toM: null, edgeSetbacks: edges }],
      maxHeightM: top,
      maxHeightExclusive: false,
      heightPlane: { ratio: null, roadWidthM: input.roadWidthM, roadEdgeIndex: input.roadEdgeIndex },
      heightAtFrontLineM: Number.POSITIVE_INFINITY,
      stiltM,
      highRise,
      access: {
        outcome: highRise ? ("conditional" as Outcome) : ("not-applicable" as Outcome),
        detail: highRise
          ? `High-rise: a Fire NOC is required from ${FIRE_NOC.fire_noc_min_height_m} m, and a clear fire driveway (6 m from 15 m, 8 m from 30 m) must fit in the setbacks.`
          : t.fromM >= 15 - 1e-9
            ? "15 m and above: NBC fire and life-safety provisions apply and a 6 m clear fire driveway is needed."
            : "Below the fire NOC threshold.",
      },
      available: !unavailable,
      unavailableReason: unavailable ? `${cap!.reason}.` : null,
    } satisfies Scenario;
  });

  const summary: BengaluruSummary = {
    zone,
    zoneSource,
    farZone,
    ring: opts.ring,
    baseFar,
    additionalFarRatio: extraRatio,
    totalFar,
    coverageMaxPct: coverageApplies ? fr.coveragePct : null,
    coverageTablePct: fr.coveragePct,
    stiltM,
    heightCapM: cap?.maxTotalM ?? null,
    heightCapReason: cap?.reason ?? null,
    highRiseMinM: HIGH_RISE.high_rise_min_height_m,
    depthM,
    widthM,
  };

  const warnings = [
    "Only the edge you marked faces a road; every other edge is treated as a neighbour. Corner plots (two road fronts) are not modelled: both road sides would be fronts.",
    `Setbacks use the plot's overall depth (${fmtM(depthM)}) and width along the road (${fmtM(widthM)}). On irregular plots the law measures them where they vary, without averaging; check with an architect.`,
    "Road width is the right-of-way you entered, boundary to boundary including footpaths and drains, measured at the middle of the plot. Verify it with the City Corporation.",
    zoneSource === "map" ? `Zone from the digitised RMP-2015 map: ${zoneObj.geography.note}` : zoneObj.geography.note,
    "Not checked here: airport height limits (NOCAS), nala and lake buffers, building lines on named roads and the CTP's road-widening lines. Each can reduce what may be built.",
  ];
  if (zone === "C-AXES") warnings.push(`Commercial Axes take the FAR and coverage of the zone they pass through; ${far.name} is assumed. Change it in Review local planning details if the axis runs through another zone.`);
  if (opts.stilt) warnings.push(`The ground floor is open stilt parking (${fmtM(stiltM)}), excluded from floor area, and from height while the building is at most ${STILT.exclusion_applies_if_total_height_max_m} m.`);

  const ev: SiteEvaluation = {
    zone: zoneObj,
    blocking: [],
    support,
    use,
    intensity: { far: totalFar, maxGfaM2: maxGfa, bonusCeilingGfaM2: baseFar * (1 + (premRow?.max_additional_far_with_tdr_and_premium ?? 0)) * input.plotAreaM2 },
    openSpace: null,
    scenarios,
    cards: [],
    warnings,
    city: "bengaluru",
    blr: summary,
  };
  ev.cards = buildCards(input, ev, summary, fr.detail, useCard, table8Setbacks(input.plotAreaM2, depthM, widthM));
  return ev;
}

function cardFromUse(zone: BlrZoneCode, use: UseEvaluation): RuleCard {
  const z = ZONE_USES[zone];
  return {
    ruleId: "blr.use",
    name: `Land use in ${z.name}`,
    layer: "zoning",
    category: "use",
    status: badgeStatus(z.verification),
    value: `Main use: ${z.mainUse}`,
    result: use.permission === "permitted" ? "Permitted" : use.permission === "conditional" ? "Conditional" : "Not permitted",
    outcome: use.permission === "permitted" ? "pass" : use.permission === "conditional" ? "conditional" : "fail",
    explanation: [use.detail, z.interpretation].filter(Boolean).join(" "),
    sources: [...z.sources, ...LAND_USE_SOURCES],
  };
}

function ruleCard(id: string, over: Partial<RuleCard> & Pick<RuleCard, "value" | "result" | "outcome" | "category">): RuleCard {
  const r = blrRule(id);
  return {
    ruleId: id,
    name: r.name,
    layer: id.startsWith("blr.byelaw") ? "building-control" : "zoning",
    status: badgeStatus(r.verification, /assum|flag|review|interpret/i.test(r.interpretation) && !/verified-visual/.test(r.verification)),
    explanation: r.interpretation || `${r.name} (${r.status}).`,
    sources: r.sources,
    ...over,
  };
}

function buildCards(input: SiteInput, ev: SiteEvaluation, s: BengaluruSummary, farDetail: string, useCard: RuleCard, t8: SideSetbacks): RuleCard[] {
  const cards: RuleCard[] = [useCard];
  const plot = input.plotAreaM2;
  const zoneFar = FAR_ZONES[s.farZone];
  const bt = input.buildingType;

  // Floor area
  cards.push({
    ruleId: "blr.far",
    name: `Floor area ratio, ${zoneFar.name} (${zoneFar.table})`,
    layer: "zoning",
    category: "intensity",
    status: badgeStatus(zoneFar.verification),
    value: `FAR ${s.baseFar} (${farDetail})`,
    result: `Base floor area ≤ ${fmtM2(s.baseFar * plot)}`,
    outcome: "info",
    explanation: `${blrRule("blr.far.lower-of-plot-and-road").interpretation} Stilt and basement parking, staircases, lift wells, service rooms and the other items in 3.4 do not count towards FAR.`,
    sources: [...zoneFar.sources, ...blrSources("blr.far.lower-of-plot-and-road"), ...blrSources("blr.far.exclusions")],
  });
  const prem = blrRule("blr.premium-far.table27");
  cards.push({
    ruleId: "blr.premium-far.table27",
    name: prem.name,
    layer: "zoning",
    category: "intensity",
    status: "assumed",
    value: PREMIUM_FAR.map((r) => `road ${r.road_m.min_inclusive}${r.road_m.max_exclusive ? `–${r.road_m.max_exclusive}` : "+"} m: +${r.max_additional_far_with_tdr_and_premium}× with TDR, +${r.max_additional_far_premium_only ?? "nil"}× premium only`).join("; "),
    result:
      s.additionalFarRatio > 0
        ? `Applied: +${fmtR(s.additionalFarRatio)}× → FAR ${fmtR(s.totalFar)}, ≤ ${fmtM2(s.totalFar * plot)}`
        : input.roadWidthM < PREMIUM_FAR[0].road_m.min_inclusive
          ? `Not available on a road under ${PREMIUM_FAR[0].road_m.min_inclusive} m`
          : `Not applied (choose it in Review local planning details). With TDR it could reach ${fmtM2(ev.intensity!.bonusCeilingGfaM2)}`,
    outcome: "info",
    explanation: `${prem.interpretation} Premium FAR is bought from the City Corporation (50% of the guidance value of the notional extra land, at least 28% of guidance value per m²); TDR comes from development-rights certificates.`,
    sources: prem.sources,
  });
  const station = input.nearestStationM;
  cards.push(
    ruleCard("blr.tod.metro-150m-far4", {
      category: "intensity",
      value: `≤ ${METRO.distance_m} m from a metro station: FAR up to ${METRO.max_far}`,
      result:
        station === null
          ? "Distance to a station unknown"
          : station <= METRO.distance_m
            ? `Station ${Math.round(station)} m away${input.nearestStation?.status ? ` (${input.nearestStation.status})` : ""}: may qualify, subject to BMRCL confirmation. Not applied`
            : `Nearest station ${Math.round(station)} m away: does not apply`,
      outcome: station !== null && station <= METRO.distance_m ? "conditional" : "not-applicable",
    }),
  );
  cards.push(
    ruleCard("blr.far.ring-redevelopment-bonus", {
      category: "intensity",
      value: `Ring I: +${RING_BONUS.ring_I.map((r) => r.additional_far).filter((v) => v > 0).join(" / +")}; Ring II: +${RING_BONUS.ring_II.map((r) => r.additional_far).filter((v) => v > 0).join(" / +")} by plot size`,
      result: "Only for plots amalgamated after 2007 in Rings I–II. Not applied",
      outcome: "info",
    }),
  );

  // Coverage
  cards.push(
    ruleCard("blr.coverage.not-applied-up-to-4000", {
      category: "open-space",
      value: `Table coverage ${s.coverageTablePct}%; not applied up to ${COVERAGE_NOT_APPLIED.plot_area_max_m2.toLocaleString("en-US")} m²`,
      result: s.coverageMaxPct === null ? "No coverage cap on this plot: setbacks, FAR and height limit the footprint" : `Ground coverage ≤ ${s.coverageMaxPct}% (${fmtM2((s.coverageMaxPct / 100) * plot)})`,
      outcome: "info",
    }),
  );

  // Setbacks
  cards.push(
    ruleCard("blr.setback.table8", {
      category: "setback",
      value: `${t8.label}: front ${fmtM(t8.front)}, rear ${fmtM(t8.rear)}, ${t8.oneSideOnly ? "one side" : "sides"} ${fmtM(t8.side)}`,
      result: `For buildings up to ${TABLE8_MAX_HEIGHT_M} m${s.stiltM > 0 ? " + stilt" : ""} on this plot`,
      outcome: "info",
    }),
  );
  cards.push(
    ruleCard("blr.setback.table9", {
      category: "setback",
      value: "5–16 m all round, by total height",
      result: "Each height band is a separate regime: pick it under Space",
      outcome: "info",
    }),
  );
  cards.push(ruleCard("blr.setback.table-selection", { category: "setback", value: "Table 8 up to 12 m (excl. stilt), Table 9 above", result: "Applied per regime", outcome: "info" }));
  cards.push(ruleCard("blr.setback.measurement", { category: "setback", value: "front/rear from depth, sides from width; corner plot: both road sides are front", result: "One road front modelled", outcome: "info" }));
  cards.push(ruleCard("blr.setback.projections", { category: "setback", value: "balconies ≤ 1/3 of setback (max 1.2 m first floor, 1.75 m above second)", result: "Not modelled: the envelope excludes projections", outcome: "info" }));

  // Height
  cards.push(
    ruleCard("blr.height.stilt-exclusion", {
      category: "height",
      value: `stilt ≤ ${STILT.stilt_floor_max_height_m} m, excluded from height if total ≤ ${STILT.exclusion_applies_if_total_height_max_m} m`,
      result: s.stiltM > 0 ? `Stilt floor ${fmtM(s.stiltM)} modelled` : "No stilt floor",
      outcome: "info",
    }),
  );
  if (s.heightCapM !== null) {
    const id = plot <= SMALL_PLOT_CAP.plot_area_max_m2 ? "blr.height.small-plot-cap" : "blr.height.narrow-road-cap-rmain";
    cards.push(ruleCard(id, { category: "height", value: s.heightCapReason ?? "", result: `Height ≤ ${fmtM(s.heightCapM)} including the stilt`, outcome: "conditional" }));
  }
  cards.push(
    ruleCard("blr.highrise.definition", {
      category: "classification",
      value: `high-rise ≥ ${HIGH_RISE.high_rise_min_height_m} m`,
      result: "Decides fire NOC and fire-driveway rules; a 24 m draft (Nov 2026) is not applied",
      outcome: "info",
    }),
  );
  cards.push(ruleCard("blr.fire.noc-threshold", { category: "access", value: `Fire NOC ≥ ${FIRE_NOC.fire_noc_min_height_m} m; NBC fire provisions from 15 m`, result: "Per regime (see Space)", outcome: "info" }));
  cards.push(ruleCard("blr.fire.driveway", { category: "access", value: "6 m clear driveway (≥ 15 m), 8 m (≥ 30 m)", result: "Fits inside the Table 9 setbacks of those bands", outcome: "info" }));
  cards.push(ruleCard("blr.height.airport", { category: "height", value: "AAI permissible top elevation (NOCAS)", result: "Not checked: read the limit for this site on NOCAS", outcome: "unknown" }));

  // Parking
  const parking = blrRule("blr.parking.table23");
  const rows = (parking.params.rows as { sl: number; per_floor_area_m2?: number; within_1km_either_side_of_metro_corridor_per_floor_area_m2?: number }[]) ?? [];
  const per = bt === "office" ? rows.find((r) => r.sl === 8) : bt === "hotel" ? rows.find((r) => r.sl === 6) : null;
  cards.push({
    ruleId: "blr.parking.table23",
    name: parking.name,
    layer: "zoning",
    category: "other",
    status: per ? "verified" : "unknown",
    value: per ? `1 car space (2.5 × 5.5 m) per ${per.per_floor_area_m2} m² of floor area` : "Multi-dwelling units: Table 23 row 13 (ambiguous text)",
    result: per?.per_floor_area_m2 ? `About ${Math.ceil((s.totalFar * plot) / per.per_floor_area_m2)} spaces at full FAR` : "Not computed: the row's wording is ambiguous (see manual review)",
    outcome: per ? "info" : "unknown",
    explanation: `${parking.interpretation ?? ""} Parking floor area (stilt, basement) does not count towards FAR.`.trim(),
    sources: parking.sources,
  });
  cards.push(ruleCard("blr.basement.envelope", { category: "other", value: "≤ 1.2 m above ground, ≤ 4.5 m high, up to 5 levels", result: "Not modelled (below ground)", outcome: "info" }));
  cards.push(ruleCard("blr.buffer.nala", { category: "other", value: "15 / 10 / 5 m each side of primary / secondary / tertiary drains", result: "Not checked: no drain data", outcome: "unknown" }));
  cards.push(ruleCard("blr.buffer.lake", { category: "other", value: "0–30 m by tank area", result: "Not checked: no lake data", outcome: "unknown" }));
  return cards;
}
