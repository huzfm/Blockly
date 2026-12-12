"use client";

import type React from "react";
import { MousePointerClick, PenLine, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { BuildingType } from "@/data/regulations/schema";
import { roadWidthIssue, ROAD_WIDTH_RANGE_M } from "@/features/planner/derive";
import { usePlanner } from "@/features/planner/planner-context";
import { exampleSiteFor, isExamplePlot } from "@/features/plot/lib/example-site";
import { CITIES } from "@/features/regulations/engine/city";
import { BLR_ZONE_CODES, FAR_ZONE_CODES, ZONE_USES, FAR_ZONES } from "@/data/regulations/banglore";
import type { Ring } from "@/features/regulations/engine/types";
import { Switch } from "@/components/ui/switch";
import { usePlannerStore, type BlrInputs } from "@/store/planner-store";
import { Term } from "./term";

/** Load the example plot with its road edge and (assumed) road width. */
export function loadExampleSite() {
  const { send, setRoadEdgeIndex, setRoadWidthM, setBuildingType, setDemolishAll, city, setBlr } = usePlannerStore.getState();
  const EXAMPLE_SITE = exampleSiteFor(city);
  send({ kind: "load-plot", plot: EXAMPLE_SITE.plot });
  // The Bengaluru example lies on the digitised zoning map: let the map decide its zone.
  if (city === "bengaluru") setBlr({ zone: null });
  // A redevelopment example marks its existing buildings for demolition (shown, and reversible); an empty lot has none.
  setDemolishAll(EXAMPLE_SITE.redevelopment);
  setRoadEdgeIndex(EXAMPLE_SITE.roadEdgeIndex);
  setRoadWidthM(EXAMPLE_SITE.roadWidthM);
  setBuildingType("condo");
}


const compass = (deg: number) => ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8];
const n1 = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 1 });

function Stat({ label, value }: { label: React.ReactNode; value: string }) {
  return (
    <div>
      <dt className="text-[10px] text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium tabular-nums">{value}</dd>
    </div>
  );
}

export function PlotActions() {
  const send = usePlannerStore((s) => s.send);
  const drawing = usePlannerStore((s) => s.drawing);
  const plot = usePlannerStore((s) => s.plot);
  const city = usePlannerStore((s) => s.city);
  const ex = exampleSiteFor(city);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="default" onClick={() => send({ kind: "draw" })}>
          <PenLine /> {plot ? "Redraw" : "Draw plot"}
        </Button>
        <Button size="sm" variant="outline" onClick={loadExampleSite} title={`Load an example plot: ${ex.name}`}>
          <Sparkles /> Example
        </Button>
        {plot && (
          <Button size="sm" variant="ghost" onClick={() => send({ kind: "clear" })}>
            <Trash2 /> Clear
          </Button>
        )}
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground" aria-live="polite">
        {drawing
          ? "Click to place corners; click the first corner (or double-click) to finish. Self-crossing outlines are rejected."
          : plot
            ? "Drag corners to edit, drag a midpoint to add a corner, right-click a corner to delete it, drag the plot to move it."
            : city === "bengaluru"
              ? "Draw a plot of any shape, or load the example: an empty 420 m² lot in Koramangala."
              : "Draw a plot of any shape, or load the example site in zone ย.9."}
      </p>
    </div>
  );
}

export function PlotInputs() {
  const { measurements } = usePlanner();
  const roadEdgeIndex = usePlannerStore((s) => s.roadEdgeIndex);
  const setRoadEdgeIndex = usePlannerStore((s) => s.setRoadEdgeIndex);
  const roadWidthM = usePlannerStore((s) => s.roadWidthM);
  const setRoadWidthM = usePlannerStore((s) => s.setRoadWidthM);
  const buildingType = usePlannerStore((s) => s.buildingType);
  const setBuildingType = usePlannerStore((s) => s.setBuildingType);
  const picking = usePlannerStore((s) => s.pickingRoadEdge);
  const setPicking = usePlannerStore((s) => s.setPickingRoadEdge);
  const plot = usePlannerStore((s) => s.plot);
  const city = usePlannerStore((s) => s.city);
  const EXAMPLE_SITE = exampleSiteFor(city);
  const TYPES = CITIES[city].buildingTypes;
  const isExample = isExamplePlot(plot, city) && roadWidthM === EXAMPLE_SITE.roadWidthM;
  const widthIssue = roadWidthIssue(roadWidthM);

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="road-edge" className="text-xs">
          <Term k="roadEdge">Road-facing edge</Term>
        </Label>
        <div className="flex gap-1.5">
          <select
            id="road-edge"
            className="h-8 min-w-0 flex-1 rounded-md border bg-transparent px-2 text-xs"
            value={roadEdgeIndex}
            disabled={!measurements}
            onChange={(e) => setRoadEdgeIndex(Number(e.target.value))}
          >
            {measurements?.edges.map((e) => (
              <option key={e.index} value={e.index}>
                Edge {e.index + 1} · {n1(e.lengthM)} m · faces {compass(e.facingDeg)}
              </option>
            )) ?? <option>Draw a plot first</option>}
          </select>
          <Button size="sm" variant={picking ? "default" : "outline"} disabled={!measurements} onClick={() => setPicking(!picking)} title="Pick the edge on the map">
            <MousePointerClick /> Pick
          </Button>
        </div>
        {measurements && (
          <p className="text-xs leading-relaxed text-muted-foreground">
            The red line marks the side facing the road. To change it, choose an edge above or pick one on the map.
          </p>
        )}
      </div>
      <div className="grid gap-2.5">
        <div className="space-y-1.5">
          <Label htmlFor="road-width" className="text-xs">
            <Term k="row">Road width</Term> (m)
          </Label>
          <Input
            id="road-width"
            type="number"
            inputMode="decimal"
            min={ROAD_WIDTH_RANGE_M.min}
            max={ROAD_WIDTH_RANGE_M.max}
            aria-invalid={widthIssue ? true : undefined}
            aria-describedby={widthIssue ? "road-width-help road-width-error" : "road-width-help"}
            step={0.5}
            className="h-8 text-xs"
            value={Number.isFinite(roadWidthM) ? roadWidthM : ""}
            onChange={(e) => setRoadWidthM(e.target.value === "" ? Number.NaN : Number(e.target.value))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="building-type" className="text-xs">Building type</Label>
          <select
            id="building-type"
            className="h-8 w-full rounded-md border bg-transparent px-2 text-xs"
            value={buildingType}
            onChange={(e) => setBuildingType(e.target.value as BuildingType)}
          >
            {TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p id="road-width-help" className="text-xs text-muted-foreground">Use the full width between the road boundaries, including footpaths.</p>
      {widthIssue && (
        <p id="road-width-error" role="alert" className="text-xs text-rose-600">
          {widthIssue} {city === "bengaluru" ? "Floor area, height limits and permitted uses depend on it" : "Road setbacks, the sky plane and access rules depend on it"}, so nothing is calculated until it is set.
        </p>
      )}
      {isExample && (
        <p className="flex gap-1.5 text-[11px] text-amber-700">
          <TriangleAlert className="size-3.5 shrink-0" /> {EXAMPLE_SITE.roadWidthNote} The plot outline is illustrative, not a title-deed parcel.
        </p>
      )}
    </div>
  );
}

export function PlotMeasurementsView() {
  const { measurements, validation, dimensions } = usePlanner();
  const city = usePlannerStore((s) => s.city);
  const issues = validation?.issues.map((i) => (
    <p
      key={i.code}
      role={i.severity === "error" ? "alert" : undefined}
      className={i.severity === "error" ? "rounded-md bg-rose-50 p-2 text-xs text-rose-700" : "rounded-md bg-amber-50 p-2 text-xs text-amber-800"}
    >
      <span className="font-medium">{i.severity === "error" ? "Error: " : "Warning: "}</span>
      {i.message}
    </p>
  ));
  if (!measurements) return issues?.length ? <div className="space-y-2">{issues}</div> : null;
  return (
    <div className="space-y-2">
      {issues}
      <dl className="grid grid-cols-3 gap-2 rounded-lg bg-muted/60 p-2.5">
        <Stat label="Area" value={`${n1(measurements.areaM2)} m²`} />
        <Stat label="Perimeter" value={`${n1(measurements.perimeterM)} m`} />
        <Stat label={<Term k="frontage">Frontage</Term>} value={dimensions ? `${n1(dimensions.frontageM)} m` : "—"} />
        <Stat label="Width along road" value={dimensions ? `${n1(dimensions.widthAlongRoadM)} m` : "—"} />
        <Stat label="Depth" value={dimensions ? `${n1(dimensions.depthM)} m` : "—"} />
        {city === "bengaluru" ? (
          <Stat label="Area (sq ft)" value={Math.round(measurements.areaM2 / 0.09290304).toLocaleString("en-US")} />
        ) : (
          <Stat label={<Term k="rai">Area (rai)</Term>} value={(measurements.areaM2 / 1600).toFixed(2)} />
        )}
      </dl>
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground">Coordinates and edges</summary>
        <p className="mt-1 text-muted-foreground">
          Centroid {measurements.centroid[1].toFixed(6)}, {measurements.centroid[0].toFixed(6)}
        </p>
        <table className="mt-1 w-full text-[11px] tabular-nums">
          <thead className="text-muted-foreground">
            <tr>
              <th className="text-left font-normal">#</th>
              <th className="text-left font-normal">Lat</th>
              <th className="text-left font-normal">Lng</th>
              <th className="text-right font-normal">Edge →</th>
            </tr>
          </thead>
          <tbody>
            {measurements.vertices.map(([lng, lat], i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>{lat.toFixed(6)}</td>
                <td>{lng.toFixed(6)}</td>
                <td className="text-right">{n1(measurements.edges[i].lengthM)} m</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

const RING_LABELS: Record<Ring, string> = {
  I: "Ring I · inside the Core Ring Road",
  II: "Ring II · Core Ring Road to Outer Ring Road",
  III: "Ring III · beyond the Outer Ring Road",
};

const EXTRA_FAR: { value: BlrInputs["extraFar"]; label: string }[] = [
  { value: "none", label: "None (base FAR only)" },
  { value: "premium", label: "Premium FAR (purchased)" },
  { value: "premium-tdr", label: "Premium FAR + TDR (maximum)" },
];

/**
 * Bengaluru site facts the map cannot give: the RMP-2015 zone (digitised only for PD 2.07–2.11), the
 * ring, a stilt parking floor, and any additional FAR the owner will buy.
 */
export function BengaluruInputs() {
  const blr = usePlannerStore((s) => s.blr);
  const setBlr = usePlannerStore((s) => s.setBlr);
  const { zoneMatch, evaluation } = usePlanner();
  const mapZone = zoneMatch?.status === "inside" ? zoneMatch.parts[0].zone : null;
  const sel = "h-8 w-full rounded-md border bg-transparent px-2 text-xs";
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="blr-zone" className="text-xs">
          <Term k="blrZone">Zone (RMP-2015)</Term>
        </Label>
        <select id="blr-zone" className={sel} value={blr.zone ?? ""} onChange={(e) => setBlr({ zone: (e.target.value || null) as BlrInputs["zone"] })}>
          <option value="">{mapZone ? `From the zoning map (${mapZone})` : "From the zoning map (where digitised)"}</option>
          {BLR_ZONE_CODES.map((z) => (
            <option key={z} value={z}>
              {ZONE_USES[z].name}
            </option>
          ))}
        </select>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Only Koramangala, Shanti Nagar, Jayanagar and Banashankari (PD 2.07–2.11) are on the digitised map. Elsewhere, read the zone from the BDA RMP-2015 Proposed Land Use map and choose it here.
        </p>
      </div>
      {evaluation?.blr?.zone === "C-AXES" || blr.zone === "C-AXES" ? (
        <div className="space-y-1.5">
          <Label htmlFor="blr-axes" className="text-xs">Zone the commercial axis runs through</Label>
          <select id="blr-axes" className={sel} value={blr.axesBaseZone} onChange={(e) => setBlr({ axesBaseZone: e.target.value as BlrInputs["axesBaseZone"] })}>
            {FAR_ZONE_CODES.map((z) => (
              <option key={z} value={z}>
                {FAR_ZONES[z].name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="grid gap-2.5">
        <div className="space-y-1.5">
          <Label htmlFor="blr-ring" className="text-xs">
            <Term k="ring">Ring</Term>
          </Label>
          <select id="blr-ring" className={sel} value={blr.ring ?? ""} onChange={(e) => setBlr({ ring: (e.target.value || null) as Ring | null })}>
            <option value="">Not known</option>
            {(Object.keys(RING_LABELS) as Ring[]).map((r) => (
              <option key={r} value={r}>
                {RING_LABELS[r]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="blr-extra" className="text-xs">
            <Term k="premiumFar">Additional FAR</Term>
          </Label>
          <select id="blr-extra" className={sel} value={blr.extraFar} onChange={(e) => setBlr({ extraFar: e.target.value as BlrInputs["extraFar"] })}>
            {EXTRA_FAR.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <label className="flex items-center justify-between gap-2 text-xs">
        <span>
          <Term k="stilt">Stilt parking floor</Term> at ground level
          <span className="block text-[11px] text-muted-foreground">Open, parking only, up to 3 m; not counted as floor area.</span>
        </span>
        <Switch checked={blr.stilt} onCheckedChange={(on) => setBlr({ stilt: on })} aria-label="Stilt parking floor" />
      </label>
    </div>
  );
}
