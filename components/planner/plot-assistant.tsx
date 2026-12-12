"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createLocalProjection, ringToLocal } from "@/lib/geo/local-projection";
import { usePlanner } from "@/features/planner/planner-context";
import { measurePlot } from "@/features/plot/lib/measure";
import { coverageWarning } from "@/features/zoning/lib/coverage-warning";
import { matchPlotToZones } from "@/features/zoning/lib/zone-index";
import { AreaWarning } from "./area-warning";
import { Button } from "@/components/ui/button";
import { outlineFor, parsePlotDescription, readPlotDescription, type PlotDescription } from "@/features/plot/lib/plot-description";
import { CITIES, type CityId } from "@/features/regulations/engine/city";
import { parseCoordinates, searchPlace, type GeocodeResult } from "@/features/site-context/lib/geocode";
import { usePlannerStore } from "@/store/planner-store";

function OutlinePreview({ description }: { description: PlotDescription }) {
  const origin: [number, number] = [0, 0];
  const points = ringToLocal(outlineFor(description, origin), createLocalProjection(origin));
  const width = Math.max(...points.map(p => p.x)) - Math.min(...points.map(p => p.x));
  const height = Math.max(...points.map(p => p.y)) - Math.min(...points.map(p => p.y));
  const scale = Math.min(136 / width, 58 / height);
  const left = Math.min(...points.map(p => p.x));
  const top = Math.max(...points.map(p => p.y));
  const vertices = points.map(p => `${(160 - width * scale) / 2 + (p.x - left) * scale},${(76 - height * scale) / 2 + (top - p.y) * scale}`);
  return (
    <svg viewBox="0 0 160 76" className="h-20 w-full rounded-md bg-teal-50" aria-label="Proposed plot outline" role="img">
      <polygon points={vertices.join(" ")} fill="#99f6e4" stroke="#0f766e" strokeWidth="1.5" />
    </svg>
  );
}

export function PlotAssistant({ city }: { city: CityId }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [useCoordinates, setUseCoordinates] = useState(false);
  const [coordinateText, setCoordinateText] = useState("");
  const [coordinateError, setCoordinateError] = useState("");
  const [locationHint, setLocationHint] = useState("");
  const [savedShape, setSavedShape] = useState<PlotDescription | null>(null);
  const coordinateInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (useCoordinates) coordinateInput.current?.focus();
  }, [useCoordinates]);
  const [draft, setDraft] = useState<{ description: PlotDescription; places: GeocodeResult[] } | null>(null);
  const [index, setIndex] = useState(0);
  const active = useRef<AbortController | null>(null);
  const hasPlot = usePlannerStore(s => !!s.plot);
  const example = city === "bengaluru" ? "40 x 60 ft near Jayanagar Metro Station" : "20 x 30 m near Ekkamai";
  useEffect(() => () => active.current?.abort(), []);

  const { data } = usePlanner();
  const warning = useMemo(() => {
    if (!draft || data.status !== "ready") return null;
    const plot = outlineFor(draft.description, draft.places[index].center);
    const m = measurePlot(plot);
    const match = matchPlotToZones(data.data.zoneIndex, m.vertices, m.local, m.projection);
    return coverageWarning(match, m.areaM2, city);
  }, [draft, index, data, city]);

  async function preview(e: FormEvent) {
    e.preventDefault();
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setMessage("");
    setDraft(null);
    setBusy(true);
    try {
      const cfg = CITIES[city];
      const bbox = cfg.search.bbox;
      const pin = useCoordinates ? parseCoordinates(coordinateText, bbox) : null;
      if (useCoordinates && (!pin || pin[0] < bbox.west || pin[0] > bbox.east || pin[1] < bbox.south || pin[1] > bbox.north)) {
        setCoordinateError(pin ? `${pin[1]}, ${pin[0]} is outside the ${cfg.name} search area. Check the pin or choose the matching city.` : "Enter two decimal numbers with latitude first, separated by a comma.");
        coordinateInput.current?.focus();
        return;
      }
      const pinLabel = pin ? pin[1] + ", " + pin[0] : undefined;
      let description = savedShape ?? parsePlotDescription(text.trim(), pinLabel);
      if (!description && !useCoordinates) {
        const shape = parsePlotDescription(text.trim(), "pin");
        if (shape && !/\b(?:at|in|near)\s+\S/i.test(text)) {
          setSavedShape(shape);
          setLocationHint("Where should this plot go? Paste a map pin below, or choose “Use a place name instead”.");
          setUseCoordinates(true);
          return;
        }
      }
      description ??= await readPlotDescription(pinLabel ? text + " near " + pinLabel : text.trim(), controller.signal);
      outlineFor(description, pin ?? cfg.defaultView.center);
      const coords = pin ?? parseCoordinates(description.place, bbox);
      let matches: GeocodeResult[];
      if (coords) {
        matches = [{ label: coords[1] + ", " + coords[0], center: coords }];
      } else {
        try {
          matches = await searchPlace(description.place, controller.signal, city);
        } catch {
          if (controller.signal.aborted) return;
          setSavedShape(description);
          setLocationHint("Place search is unavailable. Paste coordinates to preview this plot.");
          setUseCoordinates(true);
          return;
        }
      }
      const places = matches.filter(({ center: [x, y] }) => x >= bbox.west && x <= bbox.east && y >= bbox.south && y <= bbox.north);
      if (!places.length && !controller.signal.aborted) {
        setSavedShape(description);
        setLocationHint(`We couldn’t locate “${description.place}” in ${cfg.name}. Paste the coordinates of your site, or choose “Use a place name instead” to try another landmark.`);
        setUseCoordinates(true);
        return;
      }
      if (!controller.signal.aborted) {
        setLocationHint("");
        setDraft({ description, places });
        setIndex(0);
      }
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof Error && !(error instanceof TypeError) && !error.message.startsWith("Search failed") ? error.message : "Place search is unavailable. Try latitude, longitude instead.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function apply() {
    if (!draft) return;
    const state = usePlannerStore.getState();
    const ring = outlineFor(draft.description, draft.places[index].center);
    state.setRoadEdgeIndex(0);
    if (city === "bengaluru") state.setBlr({ zone: null });
    state.send({ kind: "load-plot", plot: ring });
    setDraft(null);
    setMessage("Outline added. Drag it into position, adjust its corners, then select the road-facing edge.");
  }

  return (
    <details className="rounded-lg border bg-muted/25 p-2.5 text-xs">
      <summary className="cursor-pointer font-semibold">Describe a plot</summary>
      <form className="mt-3 space-y-2" onSubmit={preview}>
        <label htmlFor="plot-description">{useCoordinates ? "Enter the plot dimensions and units." : "Enter a location and two side lengths, or three sides for a triangle."}</label>
        <textarea id="plot-description" rows={2} maxLength={400} required value={text} placeholder={useCoordinates ? "40 × 60 ft" : example}
          className="w-full resize-y rounded-md border bg-background p-2" onChange={e => {
            active.current?.abort();
            setBusy(false);
            setDraft(null);
            setMessage("");
            setSavedShape(null);
            setLocationHint("");
            const nextText = e.target.value;
            if (useCoordinates) {
              // A pasted description can include a replacement for the pin that just failed.
              const location = /\b(?:at|near|in)\s+([^\n]+?)[.!?]?\s*$/i.exec(nextText)?.[1];
              const pin = location && parseCoordinates(location, CITIES[city].search.bbox);
              if (pin) {
                setCoordinateText(pin[1] + ", " + pin[0]);
                setCoordinateError("");
              }
            }
            setText(nextText);
          }} />
        <button type="button" aria-expanded={useCoordinates} aria-controls="plot-pin-fields"
          className="block cursor-pointer font-medium text-teal-800 underline underline-offset-2" onClick={() => {
            active.current?.abort();
            setBusy(false);
            setUseCoordinates(!useCoordinates);
            setCoordinateError("");
            setLocationHint("");
            setSavedShape(null);
            setMessage("");
            setDraft(null);
          }}>
          {useCoordinates ? "Use a place name instead" : "Use coordinates"}
        </button>
        <div id="plot-pin-fields" hidden={!useCoordinates} className="space-y-1.5">
          {locationHint && <p id="plot-pin-reason" role="status" className="rounded-md bg-amber-50 p-2 text-amber-950">{locationHint}</p>}
          <label htmlFor="plot-pin" className="block font-semibold">Plot centre (latitude, longitude)</label>
          <p id="plot-pin-hint" className="text-muted-foreground">Paste a pin from your map, for example {city === "bengaluru" ? "12.929674, 77.580104" : "13.719539, 100.585111"}.</p>
          <input id="plot-pin" ref={coordinateInput} type="text" autoComplete="off" spellCheck={false}
            aria-describedby={["plot-pin-hint", locationHint && "plot-pin-reason", coordinateError && "plot-pin-error"].filter(Boolean).join(" ")}
            aria-invalid={!!coordinateError} value={coordinateText} className="w-full rounded-md border bg-background p-2 text-sm"
            onChange={e => {
              active.current?.abort();
              setBusy(false);
              setCoordinateText(e.target.value);
              setCoordinateError("");
              setMessage("");
              setDraft(null);
            }} />
          {coordinateError && <p id="plot-pin-error" role="alert" className="text-rose-700">{coordinateError}</p>}
          <details className="text-muted-foreground">
            <summary className="cursor-pointer">Where do I find coordinates?</summary>
            <p className="mt-1">In Google Maps on a computer, right-click the centre of your site and click the coordinate pair to copy it. On a phone, press and hold an unlabelled spot to drop a pin and view its coordinates.</p>
          </details>
        </div>
        <Button size="sm" variant="outline" type="submit" disabled={!text.trim() || busy}>{busy ? "Finding plot location…" : "Preview outline"}</Button>
      </form>
      {draft && <div className="mt-3 space-y-2 border-t pt-3">
        <p className="font-semibold">{draft.description.sides.length === 3 ? "Triangle" : "Rectangle"} · {draft.description.sides.join(" × ")} {draft.description.unit}</p>
        <OutlinePreview description={draft.description} />
        {draft.places.length > 1 && <label className="block">Choose the location
          <select className="mt-1 w-full rounded border bg-background p-1.5" value={index} onChange={e => setIndex(Number(e.target.value))}>
            {draft.places.map((p, i) => <option key={i} value={i}>{p.label}</option>)}
          </select>
        </label>}
        <p>{draft.places[index].label}</p>
        <p className="text-muted-foreground">This sketch starts at the selected location. Move it to your site and check the boundary against your survey.</p>
        {data.status === "loading" && <p role="status">Checking zoning coverage…</p>}
        {data.status === "error" && <AreaWarning title="Zoning map unavailable">Check your connection and reload to verify coverage.</AreaWarning>}
        {warning && <AreaWarning title={warning.title}>{warning.detail}</AreaWarning>}
        <Button size="sm" onClick={apply}>{hasPlot ? "Replace current plot" : "Add to map"}</Button>
      </div>}
      {message && <p role="status" className="mt-2">{message}</p>}
    </details>
  );
}
