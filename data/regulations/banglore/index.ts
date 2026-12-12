import { z } from "zod";
import type { SourceRef } from "../schema";
import sourcesJson from "./sources.json";
import farJson from "./rules/far-coverage.json";
import setbacksJson from "./rules/setbacks.json";
import heightJson from "./rules/height.json";
import fireJson from "./rules/high-rise-fire.json";
import premiumJson from "./rules/premium-far-tdr-tod.json";
import parkingJson from "./rules/parking-basement.json";
import buffersJson from "./rules/buffers-plots-use.json";
import byelawJson from "./rules/bye-law-deviations.json";
import landUseJson from "./rules/land-use.json";

/**
 * Bengaluru regulations, read from the JSON rule files in this folder (the single source of every legal value).
 * This module only parses and types them; it holds no values of its own. The shapes the engine relies on are
 * checked with zod when the module loads, so a data edit that breaks them fails loudly instead of being guessed.
 */

// ── Sources ────────────────────────────────────────────────────────────────

const rawSourceSchema = z.object({
  doc: z.string(),
  instrument: z.string().optional(),
  clause: z.string(),
  page: z.union([z.number(), z.string(), z.null()]).optional(),
  notified: z.string().optional(),
  effective: z.string().nullable().optional(),
  quote: z.string().optional(),
});
type RawSource = z.infer<typeof rawSourceSchema>;

export interface BlrDocument {
  id: string;
  title: string;
  instrument: string;
  notified: string | null;
  status: string;
  sourceUrl: string;
}

const docs = new Map<string, BlrDocument>(
  (sourcesJson.documents as { id: string; title: string; instrument?: string; notified?: string; status: string; source_url: string }[]).map((d) => [
    d.id,
    { id: d.id, title: d.title, instrument: d.instrument ?? "", notified: d.notified ?? null, status: d.status, sourceUrl: d.source_url },
  ]),
);

export function getBlrDocument(id: string): BlrDocument | undefined {
  return docs.get(id);
}

function toSourceRef(s: RawSource): SourceRef {
  const when = s.effective ? `in force ${s.effective}` : s.notified ? `notified ${s.notified}` : "";
  return {
    documentId: s.doc,
    clause: [s.instrument, s.clause].filter(Boolean).join(", "),
    page: s.page === null || s.page === undefined ? "—" : String(s.page),
    translationEn: [s.quote ? `“${s.quote}”` : "", when ? `(${when})` : ""].filter(Boolean).join(" "),
  };
}

// ── Rules by id ────────────────────────────────────────────────────────────

const rawRuleSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  status: z.string().optional(),
  verification: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
  interpretation: z.string().optional(),
  sources: z.array(rawSourceSchema).optional(),
});

export interface BlrRule {
  id: string;
  name: string;
  status: string;
  verification: string;
  interpretation: string;
  sources: SourceRef[];
  params: Record<string, unknown>;
}

const RULES = new Map<string, BlrRule>();
function addRule(raw: unknown) {
  const r = rawRuleSchema.parse(raw);
  RULES.set(r.id, {
    id: r.id,
    name: r.name ?? r.id,
    status: r.status ?? "unknown",
    verification: r.verification ?? "unknown",
    interpretation: r.interpretation ?? "",
    sources: (r.sources ?? []).map(toSourceRef),
    params: r.params ?? {},
  });
}
for (const file of [farJson, setbacksJson, heightJson, fireJson, premiumJson, parkingJson, buffersJson, byelawJson] as { rules?: unknown[] }[]) {
  for (const r of file.rules ?? []) addRule(r);
}
addRule({ ...setbacksJson.selection, name: "How the setback table is chosen", params: {} });
addRule({ ...landUseJson.space_standards, params: {} });

/** A rule from the Bengaluru data by id; throws if the data no longer has it. */
export function blrRule(id: string): BlrRule {
  const r = RULES.get(id);
  if (!r) throw new Error(`Bengaluru rule ${id} missing from regulation data`);
  return r;
}

/** Source references for a rule id. */
export const blrSources = (id: string): SourceRef[] => blrRule(id).sources;

// ── Typed parameters used by the engine ────────────────────────────────────

const num = z.number();
const band = z.tuple([num, num.nullable()]);

/** Zones with FAR / coverage tables (Chapter 4). C-AXES takes its FAR from the surrounding zone. */
export const FAR_ZONE_CODES = ["R-MAIN", "R-MIX", "C-CENTRAL", "C-BUSINESS", "MUTATION-CORRIDOR", "I-GEN"] as const;
export type FarZoneCode = (typeof FAR_ZONE_CODES)[number];
export type BlrZoneCode = FarZoneCode | "C-AXES";
export const BLR_ZONE_CODES: readonly BlrZoneCode[] = [...FAR_ZONE_CODES, "C-AXES"];

const farRowSchema = z.object({
  plot_m2: band.optional(),
  road_m: band.optional(),
  road_max_exclusive: z.boolean().optional(),
  coverage_max_pct: num,
  far: num,
});
export type FarRow = z.infer<typeof farRowSchema>;

const farZoneSchema = z.object({
  code: z.enum(FAR_ZONE_CODES),
  name: z.string(),
  status: z.string(),
  verification: z.string(),
  table: z.string(),
  rows: z.array(farRowSchema).min(1),
  plot_area_max_m2: num.optional(),
  sources: z.array(rawSourceSchema),
  eligibility: z.object({ min_frontage_m: num }).optional(),
});

export interface BlrFarZone {
  code: FarZoneCode;
  name: string;
  table: string;
  status: string;
  verification: string;
  rows: FarRow[];
  /** Plots above this are outside the table (development plans, not modelled). */
  plotAreaMaxM2: number | null;
  /** R-MAIN only: FAR is the lower of the plot-size row and the road-width row. */
  lowerOfPlotAndRoad: boolean;
  minFrontageM: number | null;
  sources: SourceRef[];
}

export const FAR_ZONES: Record<FarZoneCode, BlrFarZone> = Object.fromEntries(
  farJson.zones.map((raw) => {
    const z0 = farZoneSchema.parse(raw);
    const rowsHaveBoth = z0.rows.every((r) => r.plot_m2 && r.road_m);
    return [
      z0.code,
      {
        code: z0.code,
        name: z0.name,
        table: z0.table,
        status: z0.status,
        verification: z0.verification,
        rows: z0.rows,
        plotAreaMaxM2: z0.plot_area_max_m2 ?? (z0.code === "R-MAIN" ? (z0.rows[z0.rows.length - 1].plot_m2?.[1] ?? null) : null),
        lowerOfPlotAndRoad: rowsHaveBoth,
        minFrontageM: z0.eligibility?.min_frontage_m ?? null,
        sources: z0.sources.map(toSourceRef),
      } satisfies BlrFarZone,
    ];
  }),
) as Record<FarZoneCode, BlrFarZone>;
for (const c of FAR_ZONE_CODES) if (!FAR_ZONES[c]) throw new Error(`Bengaluru FAR table for ${c} missing`);

/** Commercial (Central) setback relief: none but front up to 150 m², no rear/sides 150–500 m². */
export const C_CENTRAL_RELIEF = { frontOnlyUpToM2: 150, noRearSidesUpToM2: 500 } as const;
{
  const quote = farJson.zones.find((z) => z.code === "C-CENTRAL")?.sources[0]?.quote ?? "";
  if (!quote.includes("150 sq.m") || !quote.includes("500sqm")) throw new Error("C-CENTRAL setback relief text changed; review C_CENTRAL_RELIEF");
}

// Table 8 (setbacks for buildings up to 12 m excluding stilt)
const t8Side = z.union([num, z.object({ pct_of_depth: num }), z.object({ pct_of_width: num }), z.null()]);
const t8RowSchema = z.object({
  plot_m2: band,
  front: t8Side,
  rear: t8Side,
  sides: z.object({ mode: z.literal("any_one_side"), metres: num }).optional(),
  left: t8Side.optional(),
  right: t8Side.optional(),
});
export type Table8Side = z.infer<typeof t8Side>;
export type Table8Row = z.infer<typeof t8RowSchema>;
const t8params = z
  .object({ plot_area_up_to_4000: z.array(t8RowSchema), plot_area_above_4000: z.object({ all_sides_min: num }) })
  .parse(blrRule("blr.setback.table8").params);
export const TABLE8 = { rows: t8params.plot_area_up_to_4000, above4000AllSidesM: t8params.plot_area_above_4000.all_sides_min };
export const TABLE8_PLOT_LIMIT_M2 = TABLE8.rows[TABLE8.rows.length - 1].plot_m2[1] ?? 4000;

// Table 9 (all-round setbacks above 12 m)
const minOrT8 = z.object({ min: num, or_table8_if_higher: z.boolean() });
const t9RowSchema = z.object({
  height_m: band,
  condition: z.string().optional(),
  all_round: num.optional(),
  front: minOrT8.optional(),
  rear: minOrT8.optional(),
  sides: minOrT8.optional(),
});
const t9rows = z.object({ rows: z.array(t9RowSchema) }).parse(blrRule("blr.setback.table9").params).rows;
export interface Table9Band {
  fromM: number;
  toM: number | null;
  /** Above 12 up to 15 m only: depends on stilt and plot size. */
  stiltSmall?: { front: number; rear: number; sides: number; orTable8IfHigher: boolean };
  stiltLarge?: number;
  noStilt?: number;
  allRound?: number;
}
export const TABLE9: Table9Band[] = (() => {
  const first = t9rows.filter((r) => r.height_m[0] === t9rows[0].height_m[0]);
  const stiltSmall = first.find((r) => r.condition?.includes("stilt floor constructed") && r.condition.includes("250"));
  const stiltLarge = first.find((r) => r.condition?.includes("stilt floor constructed") && r.condition.includes("above 4000"));
  const noStilt = first.find((r) => r.condition?.includes("not constructed"));
  if (!stiltSmall?.front || !stiltSmall.rear || !stiltSmall.sides || stiltLarge?.all_round === undefined || noStilt?.all_round === undefined) {
    throw new Error("Table 9 first band (12-15 m) does not have the expected stilt / plot-size variants");
  }
  const out: Table9Band[] = [
    {
      fromM: first[0].height_m[0],
      toM: first[0].height_m[1],
      stiltSmall: { front: stiltSmall.front.min, rear: stiltSmall.rear.min, sides: stiltSmall.sides.min, orTable8IfHigher: stiltSmall.front.or_table8_if_higher },
      stiltLarge: stiltLarge.all_round,
      noStilt: noStilt.all_round,
    },
  ];
  for (const r of t9rows.slice(first.length)) {
    if (r.all_round === undefined) throw new Error(`Table 9 row ${r.height_m.join("-")} has no all-round setback`);
    out.push({ fromM: r.height_m[0], toM: r.height_m[1], allRound: r.all_round });
  }
  return out;
})();
/** Total height (excluding stilt) up to which Table 8 applies. */
export const TABLE8_MAX_HEIGHT_M = TABLE9[0].fromM;

const P = <T extends z.ZodTypeAny>(id: string, schema: T): z.infer<T> => schema.parse(blrRule(id).params);

export const STILT = P("blr.height.stilt-exclusion", z.object({ stilt_floor_max_height_m: num, exclusion_applies_if_total_height_max_m: num }));
export const SMALL_PLOT_CAP = P("blr.height.small-plot-cap", z.object({ plot_area_max_m2: num, max_height_m: num }));
export const NARROW_ROAD_CAP = P("blr.height.narrow-road-cap-rmain", z.object({ road_width_below_m: num, max_height_m: num }));
export const COVERAGE_NOT_APPLIED = P("blr.coverage.not-applied-up-to-4000", z.object({ plot_area_max_m2: num }));
export const HIGH_RISE = P("blr.highrise.definition", z.object({ high_rise_min_height_m: num }));
export const FIRE_NOC = P("blr.fire.noc-threshold", z.object({ fire_noc_min_height_m: num }));
export const METRO = P("blr.tod.metro-150m-far4", z.object({ distance_m: num, max_far: num }));
export const SMALL_SITE_FRONT_SETBACK_NOTE = SMALL_PLOT_CAP.plot_area_max_m2;

const premiumRow = z.object({
  road_m: z.object({ min_inclusive: num, max_exclusive: num.nullable() }),
  max_additional_far_with_tdr_and_premium: num,
  max_additional_far_premium_only: num.nullable(),
});
export const PREMIUM_FAR = P("blr.premium-far.table27", z.object({ rows: z.array(premiumRow).min(1) })).rows;

const ringRow = z.object({ plot_m2: band, additional_far: num });
export const RING_BONUS = P("blr.far.ring-redevelopment-bonus", z.object({ ring_I: z.array(ringRow), ring_II: z.array(ringRow) }));

const apt = P(
  "blr.use.apartments-rmain",
  z.object({ min_road_width_m: num }),
);
export const APARTMENT_MIN_ROAD_M = apt.min_road_width_m;

// ── Land use ───────────────────────────────────────────────────────────────

const ringCondition = z.object({
  permission: z.literal("conditional"),
  min_plot_m2_exclusive: num,
  min_frontage_m: num,
  min_road_m_exclusive: num,
  category: z.string(),
});
const useSchema = z.object({
  permission: z.enum(["permitted", "conditional", "prohibited", "by-ring"]),
  min_road_m: num.optional(),
  min_plot_m2_exclusive: num.optional(),
  space_standard: z.enum(["office", "hotel"]).optional(),
  prohibited_if: z.object({ road_below_m: num, plot_below_m2: num }).optional(),
  ring_I_II: z.literal("prohibited-as-main").optional(),
  ring_III: ringCondition.optional(),
  note: z.string().optional(),
  category: z.string().optional(),
  small_site_note: z.string().optional(),
});
export type BlrUse = z.infer<typeof useSchema>;
export type BlrBuildingType = "condo" | "townhouse" | "office" | "hotel";
const zoneUseSchema = z.object({
  name: z.string(),
  main_use: z.string(),
  status: z.string(),
  verification: z.string(),
  uses: z.record(z.string(), useSchema),
  interpretation: z.string().optional(),
  sources: z.array(rawSourceSchema),
});
export interface BlrZoneUse {
  code: BlrZoneCode;
  name: string;
  mainUse: string;
  status: string;
  verification: string;
  uses: Partial<Record<BlrBuildingType, BlrUse>>;
  interpretation: string;
  sources: SourceRef[];
}
export const ZONE_USES = Object.fromEntries(
  Object.entries(landUseJson.zones).map(([code, raw]) => {
    const u = zoneUseSchema.parse(raw);
    return [code, { code: code as BlrZoneCode, name: u.name, mainUse: u.main_use, status: u.status, verification: u.verification, uses: u.uses, interpretation: u.interpretation ?? "", sources: u.sources.map(toSourceRef) }];
  }),
) as Record<BlrZoneCode, BlrZoneUse>;
for (const c of BLR_ZONE_CODES) if (!ZONE_USES[c]) throw new Error(`Bengaluru land-use entry for ${c} missing`);

export const SPACE_STANDARDS = z
  .object({ office: z.object({ min_road_m: num, min_plot_m2: num, applies_to: z.string() }), hotel: z.object({ min_road_m: num, min_plot_m2: num, applies_to: z.string() }) })
  .parse(landUseJson.space_standards.rows);
export const BUILDING_TYPE_NAMES = landUseJson.building_types as Record<BlrBuildingType, string>;
export const LAND_USE_SOURCES = landUseJson.categories.sources.map((s) => toSourceRef(rawSourceSchema.parse(s)));

/** Zone code in the GIS layer → engine zone code (null: no envelope modelled for that zone). */
export const GIS_ZONE_CODES = Object.fromEntries(Object.entries(landUseJson.gis_zone_codes).filter(([k]) => k !== "note")) as Record<string, BlrZoneCode | null>;
