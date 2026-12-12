"use client";

import dynamic from "next/dynamic";
import { Building2, ChartNoAxesColumn, ChevronDown, MapPinned, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, PenLine, RotateCcw, Sparkles, TriangleAlert } from "lucide-react";
import { useState, type ReactNode } from "react";
import { AreaWarning } from "@/components/planner/area-warning";
import { DesignPanel } from "@/components/planner/design-panel";
import { LayerToggles } from "@/components/planner/layer-toggles";
import { PlotAssistant } from "@/components/planner/plot-assistant";
import { LocationSearch } from "@/components/planner/location-search";
import { MassingPanel } from "@/components/planner/massing-panel";
import { BengaluruInputs, PlotActions, PlotInputs, PlotMeasurementsView, loadExampleSite } from "@/components/planner/plot-panel";
import { PlainSummary } from "@/components/planner/plain-summary";
import { RegulationList } from "@/components/planner/regulation-list";
import { AllowedSpace, CollisionStatus, RoadOverlapStatus, ZoneStatus } from "@/components/planner/site-summary";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PlannerProvider, usePlanner } from "@/features/planner/planner-context";
import { exampleSiteFor, isExamplePlot } from "@/features/plot/lib/example-site";
import { CITIES, CITY_IDS, type CityId } from "@/features/regulations/engine/city";
import { fmtM2 } from "@/features/regulations/engine/evaluate-site";
import { cn } from "@/lib/utils";
import { usePlannerStore } from "@/store/planner-store";
import { ErrorBoundary } from "./error-boundary";
import { HelpDialog } from "./help-dialog";

// MapLibre and Terra Draw touch `window`; render them on the client only.
const SiteMap = dynamic(() => import("@/features/map/components/site-map"), {
  ssr: false,
  loading: () => <div className="grid h-full w-full place-items-center bg-muted text-sm text-muted-foreground">Loading map…</div>,
});

function Step({ n, title, children, aside }: { n?: number; title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="mx-3 my-3 space-y-3 rounded-xl border bg-card p-3.5 shadow-xs" aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          {n !== undefined && (
            <span className="grid size-6 place-items-center rounded-md bg-teal-50 text-xs font-semibold text-teal-800" aria-hidden>
              {n}
            </span>
          )}
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Collapsible({ title, children, defaultOpen = false }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between px-4 py-3 text-xs font-semibold hover:bg-muted/50">
        {title}
        <ChevronDown className={cn("size-3.5 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open && <div className="px-4 pb-3.5">{children}</div>}
    </section>
  );
}

function ProjectLabel() {
  const plot = usePlannerStore((s) => s.plot);
  const city = usePlannerStore((s) => s.city);
  const { measurements } = usePlanner();
  const label = !plot ? "No plot yet" : isExamplePlot(plot, city) ? exampleSiteFor(city).name : `Custom plot${measurements ? ` · ${fmtM2(measurements.areaM2)}` : ""}`;
  return (
    <p className="max-sm:col-start-2 max-sm:row-start-2 max-sm:text-right min-w-0 truncate text-xs text-muted-foreground" title={label}>
      <span className="sr-only">Current project: </span>
      {label}
    </p>
  );
}

const PANEL_LABEL = { inputs: "Inputs panel", results: "Results panel" } as const;

/** Show or hide a side panel (wide screens only; on narrow screens the panels stack under the map). */
function PanelToggle({ which, className }: { which: "inputs" | "results"; className?: string }) {
  const open = usePlannerStore((s) => s.panels[which]);
  const toggle = usePlannerStore((s) => s.togglePanel);
  const Icon = which === "inputs" ? (open ? PanelLeftClose : PanelLeftOpen) : open ? PanelRightClose : PanelRightOpen;
  const label = `${open ? "Hide" : "Show"} ${PANEL_LABEL[which].toLowerCase()}`;
  return (
    <Button size="icon-sm" variant="ghost" className={cn("hidden lg:inline-flex", className)} onClick={() => toggle(which)} aria-label={label} title={label} aria-expanded={open}>
      <Icon />
    </Button>
  );
}

/**
 * A side column that collapses to a slim rail on wide screens, giving the map
 * the space. The map resizes itself (MapLibre observes its container).
 */
function SidePanel({ which, title, className, children }: { which: "inputs" | "results"; title: string; className: string; children: ReactNode }) {
  const open = usePlannerStore((s) => s.panels[which]);
  const left = which === "inputs";
  return (
    <aside
      aria-label={title}
      id={which}
      className={cn(
        "shrink-0 border-t bg-background lg:border-t-0 lg:transition-[width] lg:duration-200",
        left ? "order-2 lg:order-1 lg:border-r" : "order-3 lg:border-l",
        open ? className : "lg:w-11",
      )}
    >
      {!open && (
        <div className="hidden h-full flex-col items-center gap-3 py-2 lg:flex">
          <PanelToggle which={which} />
          <button
            type="button"
            onClick={() => usePlannerStore.getState().togglePanel(which)}
            className="text-xs font-medium text-muted-foreground [writing-mode:vertical-rl] hover:text-foreground"
          >
            {title}
          </button>
        </div>
      )}
      <div className={cn("lg:h-full", !open && "lg:hidden")}>{children}</div>
    </aside>
  );
}

function Header() {
  const reset = usePlannerStore((s) => s.resetWorkspace);
  const city = usePlannerStore((s) => s.city);
  const setCity = usePlannerStore((s) => s.setCity);
  const cfg = CITIES[city];
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b bg-background px-4 max-sm:grid max-sm:h-auto max-sm:grid-cols-[auto_minmax(0,1fr)] max-sm:gap-x-2 max-sm:gap-y-1 max-sm:px-3 max-sm:py-2">
      <div className="flex shrink-0 items-center gap-2">
        <Building2 className="size-5" aria-hidden />
        <h1 className="text-sm font-semibold">{cfg.appTitle}</h1>
      </div>
      <label className="sr-only" htmlFor="city">City</label>
      <select
        id="city"
        className="max-sm:h-9 max-sm:justify-self-start h-7 shrink-0 rounded-md border bg-transparent px-1.5 text-xs"
        value={city}
        onChange={(e) => setCity(e.target.value as CityId)}
        title="Whose regulations to apply. Switching city starts a fresh workspace."
      >
        {CITY_IDS.map((c) => (
          <option key={c} value={c}>
            {CITIES[c].name}
          </option>
        ))}
      </select>
      <span className="hidden shrink-0 rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground xl:inline" title={cfg.badgeTitle}>
        {cfg.badge}
      </span>
      <span className="hidden h-4 w-px bg-border md:block" aria-hidden />
      <ProjectLabel />
      <div className="ml-auto flex shrink-0 items-center gap-1 max-sm:col-start-2 max-sm:row-start-1 max-sm:[&_button]:size-9">
        <HelpDialog />
        <Button size="sm" variant="ghost" onClick={reset} aria-label="Reset" title="Clear the plot and restore all inputs and layers to their defaults">
          <RotateCcw /> <span className="hidden sm:inline">Reset</span>
        </Button>
      </div>
    </header>
  );
}

function PanelHeading({ which, title }: { which: "inputs" | "results"; title: string }) {
  const Icon = which === "inputs" ? MapPinned : ChartNoAxesColumn;
  return (
    <div className="flex shrink-0 items-center gap-2.5 border-b bg-background px-4 py-3">
      <span className="grid size-8 place-items-center rounded-lg bg-teal-50 text-teal-800">
        <Icon className="size-4" aria-hidden />
      </span>
      <h2 className="flex-1 text-base font-semibold tracking-tight">{title}</h2>
      <PanelToggle which={which} />
    </div>
  );
}

function InputSidebar() {
  const city = usePlannerStore((s) => s.city);
  const cfg = CITIES[city];
  return (
    <>
      <PanelHeading which="inputs" title="Set up your site" />
      <Collapsible title="Find a location">
        <LocationSearch />
      </Collapsible>
      <Step n={1} title="Outline your plot">
        <PlotActions />
        <PlotAssistant key={city} city={city} />
        <PlotMeasurementsView />
        <ZoneStatus />
        <RoadOverlapStatus />
        <CollisionStatus />
      </Step>
      <Step n={2} title="Set road and building details">
        <PlotInputs />
      </Step>
      {city === "bengaluru" && (
        <Step n={3} title="Review local planning details">
          <BengaluruInputs />
        </Step>
      )}
      <Collapsible title="Map layers">
        <LayerToggles />
      </Collapsible>
      <p className="px-4 py-3 text-[10px] leading-snug text-muted-foreground">
        A feasibility aid, not legal advice. Values come from the {cfg.sourceLanguage === "Thai" ? "Thai legal texts" : "notified regulations"} cited on each rule; confirm
        with {cfg.authority} before design or purchase.
      </p>
    </>
  );
}

function Rules() {
  const { evaluation, validation, measurements } = usePlanner();
  if (!measurements) return <Empty>Draw a plot or load the example to see which rules apply. Nothing is checked until there is a plot.</Empty>;
  if (!validation?.valid) return <Empty>Fix the plot outline (see step 1) to see the rules.</Empty>;
  if (!evaluation) return <Empty>Checking…</Empty>;
  if (!evaluation.cards.length) return <Empty>No rules can be shown for this plot. See the zone status in step 1.</Empty>;
  return <RegulationList cards={evaluation.cards} />;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-md border border-dashed p-3 text-xs leading-relaxed text-muted-foreground">{children}</p>;
}

function ResultsPanel() {
  const { evaluation } = usePlanner();
  const city = usePlannerStore((s) => s.city);
  const unresolved = evaluation?.cards.filter((c) => c.status === "unknown" || c.status === "unsupported").length ?? 0;
  return (
    <Tabs defaultValue="concepts" className="flex h-full min-h-0 flex-col gap-0">
      <PanelHeading which="results" title="Site results" />
      <div className="flex shrink-0 border-b bg-background px-3 py-2">
        <TabsList aria-label="Site results" className="min-w-0 flex-1">
          <TabsTrigger value="concepts" className="text-xs">Building options</TabsTrigger>
          <TabsTrigger value="rules" className="text-xs">
            Rules{evaluation?.cards.length ? <span className="text-muted-foreground tabular-nums">{evaluation.cards.length}</span> : null}
          </TabsTrigger>
          <TabsTrigger value="envelope" className="text-xs">Buildable space</TabsTrigger>
        </TabsList>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <TabsContent value="concepts" className="p-4">
          <ErrorBoundary label="concepts panel">
            <DesignPanel />
          </ErrorBoundary>
        </TabsContent>
        <TabsContent value="rules" className="space-y-4 p-4">
          <PlainSummary />
          <p className="text-[11px] text-muted-foreground">
            The rules behind these limits, grouped by topic. Click one for the full explanation and the {city === "bangkok" ? "original Thai legal text" : "notification it comes from, with the quoted text"}.
          </p>
          {unresolved > 0 && (
            <p className="flex gap-1.5 rounded-md border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-900">
              <TriangleAlert className="size-3.5 shrink-0" />
              {unresolved} rule{unresolved === 1 ? " is" : "s are"} unresolved or not modelled. Full legal compliance cannot be confirmed with this tool.
            </p>
          )}
          <ErrorBoundary label="rules panel">
            <Rules />
          </ErrorBoundary>
        </TabsContent>
        <TabsContent value="envelope" className="space-y-5 p-4">
          <ErrorBoundary label="envelope panel">
            <section className="space-y-2">
              <h2 className="text-xs font-semibold">Allowed building space</h2>
              <p className="text-[11px] text-muted-foreground">
                The largest shape a building may fill, after setbacks and height limits. Real designs (see Building options) use only part of it.
              </p>
              <AllowedSpaceOrEmpty />
            </section>
            <section className="space-y-2">
              <h2 className="text-xs font-semibold">3D envelope and floors</h2>
              <MassingPanel />
            </section>
          </ErrorBoundary>
        </TabsContent>
      </div>
    </Tabs>
  );
}

function AllowedSpaceOrEmpty() {
  const { evaluation, data, zoneMatch, validation } = usePlanner();
  const city = usePlannerStore((s) => s.city);
  if (!validation?.valid) return <Empty>Draw a valid outline to see the buildable area.</Empty>;
  if (data.status === "error" && !evaluation?.scenarios.length) {
    return <AreaWarning title="Buildable area unavailable">The zoning map could not load. Check your connection and reload.</AreaWarning>;
  }
  if (!evaluation || (!zoneMatch && data.status !== "error")) return <Empty>Checking the zoning map…</Empty>;
  if (evaluation.blocking.length) {
    return <AreaWarning title="Buildable area unavailable">{evaluation.blocking.map(reason => <p key={reason}>{reason}</p>)}</AreaWarning>;
  }
  if (!evaluation.scenarios.length) return <Empty>The planner has no height bands for this site in {CITIES[city].name}.</Empty>;
  return <AllowedSpace />;
}

/** Shown over the map until there is a plot: the two ways to start. */
function MapEmptyState() {
  const plot = usePlannerStore((s) => s.plot);
  const drawing = usePlannerStore((s) => s.drawing);
  const send = usePlannerStore((s) => s.send);
  const city = usePlannerStore((s) => s.city);
  if (plot || drawing) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-16 flex justify-center px-4 max-lg:static max-lg:order-first max-lg:p-2">
      <div className="pointer-events-auto w-full max-w-sm max-lg:max-w-full space-y-2.5 rounded-lg border bg-background/95 p-4 text-center shadow-sm backdrop-blur">
        <p className="text-sm font-medium">What can be built on a {CITIES[city].name} plot?</p>
        <p className="text-xs text-muted-foreground">
          {city === "bengaluru"
            ? "Load an example (an empty 420 m² lot in Koramangala), or draw your own plot on the map."
            : "Load a real example site in zone ย.9, or draw your own plot on the map."}
        </p>
        <div className="flex max-lg:flex-wrap justify-center gap-2">
          <Button size="sm" onClick={loadExampleSite}>
            <Sparkles /> Load example site
          </Button>
          <Button size="sm" variant="outline" onClick={() => send({ kind: "draw" })}>
            <PenLine /> Draw a plot
          </Button>
        </div>
      </div>
    </div>
  );
}

function ComputeError() {
  const { computeError } = usePlanner();
  if (!computeError) return null;
  return (
    <div role="alert" className="absolute inset-x-3 bottom-10 mx-auto max-w-md rounded-md border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800 shadow-sm">
      <p className="font-medium">A calculation failed, so its results are hidden.</p>
      <p>{computeError}. Adjust the plot or inputs, or reset the workspace.</p>
    </div>
  );
}

export function PlannerShell() {
  return (
    <PlannerProvider>
      <div className="flex h-dvh w-full flex-col overflow-hidden">
        <Header />
        <nav aria-label="Planner sections" className="grid shrink-0 grid-cols-3 border-b bg-background text-center text-sm font-medium lg:hidden">
          {(["Map", "Inputs", "Results"] as const).map((label) => (
            <a key={label} href={`#${label.toLowerCase()}`} className="py-2.5 hover:bg-muted focus-visible:bg-muted">{label}</a>
          ))}
        </nav>
        {/* Below 1024 px the panels stack under the map and the page scrolls; above, three independent columns. */}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
          <SidePanel which="inputs" title="Inputs" className="lg:w-[300px] xl:w-[320px]">
            <div className="bg-sidebar lg:h-full lg:overflow-y-auto">
              <InputSidebar />
            </div>
          </SidePanel>
          <main id="map" className="max-lg:flex max-lg:h-auto max-lg:flex-col relative order-1 h-[60dvh] min-h-[360px] shrink-0 lg:order-2 lg:h-auto lg:min-w-0 lg:flex-1 lg:shrink">
            <ErrorBoundary label="map">
              <SiteMap />
            </ErrorBoundary>
            <MapEmptyState />
            <ComputeError />
          </main>
          <SidePanel which="results" title="Results" className="lg:w-[360px] xl:w-[400px]">
            <ResultsPanel />
          </SidePanel>
        </div>
      </div>
    </PlannerProvider>
  );
}
