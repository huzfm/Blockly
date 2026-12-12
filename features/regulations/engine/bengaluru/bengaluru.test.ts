import { describe, expect, it } from "vitest";
import { computeEnvelope } from "@/features/envelope/lib/compute-envelope";
import { classifyEdges } from "@/features/envelope/lib/setbacks";
import { checkDesign } from "@/features/compliance/check-design";
import { generateDesigns } from "@/features/designs/lib/generate";
import { recommendScenario } from "@/features/planner/derive";
import type { BuildingType } from "@/data/regulations/schema";
import type { Ring2 } from "@/types/geo";
import { evaluateSite } from "../evaluate-site";
import type { BengaluruOptions, SiteInput } from "../types";
import { heightTiers, table8Setbacks } from "./tiers";

const rect = (w: number, d: number): Ring2 => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: d },
  { x: 0, y: d },
];
const FT = 0.3048;

function site(w: number, d: number, roadWidthM: number, blr: Partial<BengaluruOptions>, buildingType: BuildingType = "condo"): { plot: Ring2; input: SiteInput } {
  const plot = rect(w, d);
  return {
    plot,
    input: {
      plotAreaM2: w * d,
      edgeCount: 4,
      roadEdgeIndex: 0,
      roadFrontageM: w,
      roadWidthM,
      buildingType,
      zoneMatch: { status: "outside", parts: [], unmappedM2: 0 },
      nearestStationM: null,
      city: "bengaluru",
      plotDepthM: d,
      plotWidthM: w,
      edgeRoles: classifyEdges(plot, 0),
      edgeLengthsM: [w, d, w, d],
      blr: { zone: "R-MAIN", axesBaseZone: "R-MAIN", ring: "III", stilt: true, extraFar: "none", floorHeightM: 3, ...blr },
    },
  };
}

function designs(plot: Ring2, input: SiteInput) {
  let ev = evaluateSite(input);
  const envs = Object.fromEntries(ev.scenarios.map((s) => [s.id, computeEnvelope(plot, s, [])]));
  ev = { ...ev, recommendedScenarioId: recommendScenario(ev, envs, 3) };
  return { ev, set: generateDesigns({ plot, site: input, evaluation: ev, floorHeightM: 3 }) };
}

describe("Bengaluru height bands and setbacks", () => {
  it("with a 3 m stilt, Table 8 reaches 15 m and the 12–15 m band disappears", () => {
    const t = heightTiers(3);
    expect(t[0]).toMatchObject({ id: "blr-t8", toM: 15, table: "8" });
    expect(t[1]).toMatchObject({ fromM: 15, toM: 18 });
  });

  it("without a stilt, the 12–15 m band applies with 5 m all round", () => {
    const { input } = site(30, 40, 12, { stilt: false });
    const ev = evaluateSite(input);
    const b = ev.scenarios.find((s) => s.heightRangeM.min === 12)!;
    expect(b.edgeSetbacks.every((e) => e.metres === 5)).toBe(true);
  });

  it("Table 8 rows: smallest plots need a side setback on one side only; 250–4000 m² scale with depth and width", () => {
    expect(table8Setbacks(9.14 * 12.19, 12.19, 9.14)).toMatchObject({ front: 0.9, rear: 0.7, side: 0.7, oneSideOnly: true });
    const mid = table8Setbacks(1200, 40, 30);
    expect(mid.front).toBeCloseTo(0.12 * 40);
    expect(mid.rear).toBeCloseTo(0.08 * 40);
    expect(mid.side).toBeCloseTo(0.08 * 30);
    expect(table8Setbacks(6400, 80, 80)).toMatchObject({ front: 5, rear: 5, side: 5 });
  });

  it("puts a one-side setback on one side edge only", () => {
    const { input } = site(30 * FT, 40 * FT, 9, {});
    const sides = evaluateSite(input).scenarios[0].edgeSetbacks.filter((e) => e.edgeIndex === 1 || e.edgeIndex === 3);
    expect(sides.map((e) => e.metres).sort()).toEqual([0, 0.7]);
  });

  it("Table 9 bands are all-round and grow with height", () => {
    const { input } = site(30, 40, 12, {});
    const ev = evaluateSite(input);
    expect(ev.scenarios.find((s) => s.id === "blr-15-18")!.edgeSetbacks.map((e) => e.metres)).toEqual([6, 6, 6, 6]);
    expect(ev.scenarios.find((s) => s.id === "blr-27-30")!.edgeSetbacks[0].metres).toBe(10);
    expect(ev.scenarios.every((s) => s.heightPlane.ratio === null)).toBe(true);
  });
});

describe("Bengaluru site evaluation", () => {
  it("40 × 60 ft site on a 9 m road: FAR 1.75, height capped at 12 m + stilt", () => {
    const { input } = site(40 * FT, 60 * FT, 9, {});
    const ev = evaluateSite(input);
    expect(ev.blocking).toEqual([]);
    expect(ev.blr).toMatchObject({ baseFar: 1.75, totalFar: 1.75, heightCapM: 15, coverageMaxPct: null });
    expect(ev.scenarios.filter((s) => s.available).map((s) => s.id)).toEqual(["blr-t8"]);
  });

  it("premium FAR with TDR adds 0.6× base FAR on a 12 m road; premium only adds 0.4×", () => {
    expect(evaluateSite(site(30, 40, 12, { extraFar: "premium-tdr" }).input).blr!.totalFar).toBeCloseTo(1.75 * 1.6);
    expect(evaluateSite(site(30, 40, 12, { extraFar: "premium" }).input).blr!.totalFar).toBeCloseTo(1.75 * 1.4);
    expect(evaluateSite(site(30, 40, 9, { extraFar: "premium" }).input).blr!.totalFar).toBeCloseTo(1.75);
  });

  it("offices in Residential (Main) are refused in Ring II", () => {
    const ev = evaluateSite(site(30, 40, 15, { ring: "II" }, "office").input);
    expect(ev.blocking[0]).toMatch(/Ring II/);
  });

  it("apartments need a 9 m road", () => {
    expect(evaluateSite(site(12, 18, 7, {}).input).blocking[0]).toMatch(/9 m/);
    expect(evaluateSite(site(12, 18, 7, {}, "townhouse").input).blocking).toEqual([]);
  });

  it("flags the C-Business gap for a road of exactly 9 m instead of guessing", () => {
    expect(evaluateSite(site(20, 30, 9, { zone: "C-BUSINESS" }).input).blocking[0]).toMatch(/manual review/);
  });

  it("asks for a zone where the map has none", () => {
    const { input } = site(20, 30, 9, { zone: null });
    expect(evaluateSite(input).blocking[0]).toMatch(/choose its zone/);
  });
});

describe("Bengaluru designs", () => {
  it("builds stilt + floors that pass every evaluated check, with the stilt left out of floor area", () => {
    const { plot, input } = site(40 * FT, 60 * FT, 9, {});
    const { ev, set } = designs(plot, input);
    expect(set.designs).toHaveLength(2);
    for (const d of set.designs) {
      expect(d.feasible).toBe(true);
      expect(d.report!.counts.fail).toBe(0);
      expect(d.geometry.floors[0].stilt).toBe(true);
      expect(d.geometry.floors[0].toM).toBe(3);
      expect(d.metrics!.gfaM2).toBeLessThanOrEqual(ev.intensity!.maxGfaM2 + 1e-6);
      expect(d.metrics!.heightM).toBeLessThanOrEqual(15);
      const habitable = d.geometry.floors.filter((f) => !f.stilt).reduce((s, f) => s + f.areaM2, 0);
      expect(d.metrics!.gfaM2).toBeCloseTo(habitable);
    }
  });

  it("the checker measures the building's own band: a full-plot block fails its setbacks", () => {
    const { plot, input } = site(30, 40, 12, {});
    const { ev, set } = designs(plot, input);
    const tall = set.designs.find((d) => d.metrics!.heightM > 15)!;
    expect(tall).toBeDefined();
    // Same floors, pushed out to the plot boundary.
    const fat = { ...tall.geometry, floors: tall.geometry.floors.map((f) => ({ ...f, footprints: [{ outer: plot, holes: [] }], areaM2: 1200 })) };
    const report = checkDesign({ plot, site: input, evaluation: ev }, fat);
    expect(report.checks.find((c) => c.id === "setback:front")!.status).toBe("fail");
    expect(report.checks.find((c) => c.id === "far")!.status).toBe("fail");
  });
});
