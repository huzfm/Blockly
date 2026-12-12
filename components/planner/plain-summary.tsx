"use client";

import { ArrowUpFromLine, CircleCheck, CircleHelp, CircleX, Layers, MoveHorizontal, Trees } from "lucide-react";
import type { ReactNode } from "react";
import { usePlanner } from "@/features/planner/planner-context";
import { fmtM, fmtM2 } from "@/features/regulations/engine/evaluate-site";
import type { Scenario } from "@/features/regulations/engine/types";
import { usePlannerStore } from "@/store/planner-store";
import { Term } from "./term";

const TYPE_NAME: Record<string, string> = {
  condo: "Condominiums",
  office: "Offices",
  hotel: "Hotels",
  townhouse: "Townhouses",
};

function Line({ icon, title, children }: { icon: ReactNode; title: ReactNode; children: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden>
        {icon}
      </span>
      <div className="min-w-0 space-y-0.5">
        <p className="text-xs font-medium">{title}</p>
        <p className="text-[11px] leading-snug text-muted-foreground">{children}</p>
      </div>
    </li>
  );
}

const neighbourM = (s: Scenario, band: number) => Math.max(0, ...(s.bands[band]?.edgeSetbacks ?? []).filter((e) => e.role !== "road").map((e) => e.metres));
const roadM = (s: Scenario) => s.edgeSetbacks.find((e) => e.role === "road")?.metres ?? 0;

/**
 * The site's main limits as five plain sentences, before any table: what may
 * be built, how much, how tall, how far back, and how much ground stays open.
 * Every figure is read from the same rule evaluation the detailed cards use.
 */
export function PlainSummary() {
  const { evaluation, siteInput, measurements } = usePlanner();
  const storeFloorHeight = usePlannerStore((st) => st.floorHeightM);
  if (!evaluation || !siteInput || !measurements || evaluation.blocking.length || !evaluation.intensity || !evaluation.use) return null;
  if (evaluation.city === "bengaluru") return <BengaluruSummary />;
  const low = evaluation.scenarios.find((s) => s.id === "low-rise");
  const high = evaluation.scenarios.find((s) => s.id === "high-rise");
  const base = low?.available ? low : high?.available ? high : null;
  const highOk = !!high?.available;
  const { far, maxGfaM2 } = evaluation.intensity;
  const use = evaluation.use;
  const UseIcon = use.permission === "permitted" ? CircleCheck : use.permission === "prohibited" ? CircleX : CircleHelp;
  const os = evaluation.openSpace;
  const floorHeightM = storeFloorHeight >= 2.6 ? storeFloorHeight : 3.2;
  const typeName = TYPE_NAME[siteInput.buildingType] ?? "This building type";

  return (
    <section className="space-y-2.5 rounded-lg border bg-muted/30 p-3" aria-label="What the rules allow on this plot">
      <h3 className="text-sm font-semibold">What the rules allow on this {fmtM2(measurements.areaM2)} plot</h3>
      <ul className="space-y-2.5">
        <Line icon={<UseIcon className="size-4" />} title={use.permission === "permitted" ? `${typeName} are allowed here` : use.permission === "prohibited" ? `${typeName} are not allowed here` : `${typeName} are allowed with conditions`}>
          {use.detail}
        </Line>
        <Line
          icon={<Layers className="size-4" />}
          title={
            highOk ? (
              <>Up to {fmtM2(high!.maxGfaM2)} of floor space</>
            ) : (
              <>
                Up to {low?.maxGfaExclusive ? "just under " : ""}
                {fmtM2(low?.maxGfaM2 ?? maxGfaM2)} of floor space
              </>
            )
          }
        >
          All floors added together. The zone allows <Term k="far">{far} times the plot area</Term> ({fmtM2(maxGfaM2)})
          {!highOk && high?.unavailableReason ? <>. A bigger or taller building is not possible here: {high.unavailableReason}</> : "."}
        </Line>
        <Line icon={<ArrowUpFromLine className="size-4" />} title={highOk ? "Can rise above 23 m" : `Must stay under 23 m (up to ${Math.ceil(23 / floorHeightM) - 1} storeys at ${fmtM(floorHeightM)} each)`}>
          {base && (
            <>
              Height is also limited by a <Term k="skyPlane">slope rising from the road</Term>: about {fmtM(base.heightAtFrontLineM)} at the front of the building,
              more further back.
            </>
          )}
        </Line>
        {base && (
          <Line icon={<MoveHorizontal className="size-4" />} title="Keep back from the edges">
            At least {fmtM(roadM(base))} from the road and {fmtM(neighbourM(base, 0))} from neighbours at ground level
            {neighbourM(base, base.bands.length - 1) > neighbourM(base, 0) ? `, ${fmtM(neighbourM(base, base.bands.length - 1))} higher up` : ""}. These are the{" "}
            <Term k="setback">setbacks</Term>; the shaded bands on the map show them.
          </Line>
        )}
        {os && (
          <Line icon={<Trees className="size-4" />} title={`Leave at least ${fmtM2(os.buildingControlMinM2)} of open ground`}>
            {os.buildingControlPercentOfPlot}% of the plot, and never less than {os.osrPercent}% of the floor space. Half of the open ground must be
            planted soil.
          </Line>
        )}
      </ul>
    </section>
  );
}

const BLR_TYPE_NAME: Record<string, string> = {
  condo: "Apartments",
  office: "Offices",
  hotel: "Hotels and lodges",
  townhouse: "Independent houses",
};

/**
 * Bengaluru in plain sentences. Differences from Bangkok worth saying out loud: setbacks are set by the building's
 * total height and hold from the ground up; there is no sky plane; a stilt parking floor is free of floor area.
 */
function BengaluruSummary() {
  const { evaluation, siteInput, measurements, scenarioId, envelopes } = usePlanner();
  if (!evaluation?.blr || !evaluation.use || !evaluation.intensity || !siteInput || !measurements) return null;
  const b = evaluation.blr;
  const use = evaluation.use;
  const UseIcon = use.permission === "permitted" ? CircleCheck : use.permission === "prohibited" ? CircleX : CircleHelp;
  const typeName = BLR_TYPE_NAME[siteInput.buildingType] ?? "This building type";
  const rec = evaluation.scenarios.find((s) => s.id === evaluation.recommendedScenarioId) ?? evaluation.scenarios[0];
  const shown = evaluation.scenarios.find((s) => s.id === scenarioId) ?? rec;
  const available = evaluation.scenarios.filter((s) => s.available);
  const top = available[available.length - 1];
  const sb = (role: "road" | "neighbour") => Math.max(0, ...shown.edgeSetbacks.filter((e) => e.role === role).map((e) => e.metres));
  const env = envelopes[shown.id];
  const sqft = (m2: number) => `${Math.round(m2 / 0.09290304).toLocaleString("en-US")} sq ft`;
  return (
    <section className="space-y-2.5 rounded-lg border bg-muted/30 p-3" aria-label="What the rules allow on this plot">
      <h3 className="text-sm font-semibold">
        What the rules allow on this {fmtM2(measurements.areaM2)} ({sqft(measurements.areaM2)}) plot
      </h3>
      <ul className="space-y-2.5">
        <Line
          icon={<UseIcon className="size-4" />}
          title={use.permission === "permitted" ? `${typeName} are allowed here` : use.permission === "prohibited" ? `${typeName} are not allowed here` : `${typeName} are allowed with conditions`}
        >
          {use.detail}
        </Line>
        <Line icon={<Layers className="size-4" />} title={<>Up to {fmtM2(evaluation.intensity.maxGfaM2)} of floor space ({sqft(evaluation.intensity.maxGfaM2)})</>}>
          All floors added together: <Term k="far">FAR {Math.round(b.totalFar * 100) / 100}</Term>
          {b.additionalFarRatio > 0 ? ` (base ${b.baseFar} plus premium FAR / TDR)` : ""}.{b.stiltM > 0 ? " The stilt parking floor does not count." : ""}
          {b.additionalFarRatio === 0 && evaluation.intensity.bonusCeilingGfaM2 > evaluation.intensity.maxGfaM2 + 1
            ? ` Buying premium FAR and TDR could raise it to ${fmtM2(evaluation.intensity.bonusCeilingGfaM2)}.`
            : ""}
        </Line>
        <Line
          icon={<ArrowUpFromLine className="size-4" />}
          title={b.heightCapM !== null ? `At most ${fmtM(b.heightCapM)} tall` : top ? `Height bands up to ${top.maxHeightM === null ? "50 m and above" : fmtM(top.maxHeightM)}` : "Height"}
        >
          {b.heightCapReason ? `${b.heightCapReason}. ` : ""}
          The taller the building, the wider the open space it must leave on every side (Table 9: 6 m from 15 m up to 16 m above 50 m), so going higher
          shrinks every floor. The lowest band that holds the full floor area here: {rec.label.toLowerCase()}. From {b.highRiseMinM} m it is a{" "}
          <Term k="highRise">high-rise</Term> and needs a Fire NOC. No sky plane.
        </Line>
        <Line icon={<MoveHorizontal className="size-4" />} title={`Keep back from the edges (${shown.label.toLowerCase()})`}>
          At least {fmtM(sb("road"))} at the front and up to {fmtM(sb("neighbour"))} at the sides and rear, from the ground up. These are the{" "}
          <Term k="setback">setbacks</Term>; the shaded bands on the map show them{env ? `, leaving a ${fmtM2(env.footprintAreaM2)} footprint` : ""}.
        </Line>
        <Line icon={<Trees className="size-4" />} title={b.coverageMaxPct === null ? "No separate ground-coverage limit" : `Cover at most ${b.coverageMaxPct}% of the plot`}>
          {b.coverageMaxPct === null
            ? "Plots up to 4,000 m² have no coverage cap since January 2026: the setbacks decide how much ground is built on."
            : `${fmtM2((b.coverageMaxPct / 100) * measurements.areaM2)} of building footprint at most.`}
        </Line>
      </ul>
    </section>
  );
}
