"use client";

import { Dialog } from "@base-ui/react/dialog";
import { CircleHelp, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { glossaryText, type TermKey } from "@/components/planner/term";
import { CITIES } from "@/features/regulations/engine/city";
import { usePlannerStore } from "@/store/planner-store";

const BLR_STEPS: [string, string][] = [
  ["City", "Choose Bengaluru or Bangkok at the top. Each city has its own rules, map data and example site."],
  ["Plot", "Click “Example” to load an empty 420 m² lot in Koramangala, or “Draw” and click the corners of your plot on the map. Click the first corner to finish."],
  ["Road", "Pick the plot edge that faces the road (the front), then enter the road width, boundary to boundary."],
  ["Zone and options", "Outside Koramangala, Shanti Nagar, Jayanagar and Banashankari, choose the RMP-2015 zone from the BDA map. Set the ring, a stilt parking floor and any premium FAR / TDR."],
  ["Results", "The right panel shows two building options with a rule check, the rules that apply, and the allowed space for each height band. Setbacks grow with the building's total height, so taller is not always bigger."],
];

const STEPS: [string, string][] = [
  ["Plot", "Click “Example” to load a real plot in zone ย.9, or “Draw” and click the corners of your plot on the map. Click the first corner to finish."],
  ["Road", "Pick the plot edge that faces the road (list or “Pick” on the map), then enter the road’s right-of-way width."],
  ["Building type", "Choose what you want to build. Condominium is fully supported; office and hotel partly."],
  ["Results", "The right panel shows two building concepts with a compliance checklist, the rules that apply, and the allowed building envelope. Everything updates as you edit."],
];

const BLR_TERMS: [string, TermKey][] = [
  ["FAR", "far"],
  ["Premium FAR / TDR", "premiumFar"],
  ["Setback", "setback"],
  ["Stilt", "stilt"],
  ["Road width", "row"],
  ["Ring", "ring"],
  ["Coverage", "coverage"],
  ["High-rise", "highRise"],
];

const TERMS: [string, TermKey][] = [
  ["FAR", "far"],
  ["GFA", "gfa"],
  ["OSR", "osr"],
  ["Setback", "setback"],
  ["Right-of-way", "row"],
  ["Sky plane", "skyPlane"],
  ["Envelope", "envelope"],
  ["High-rise / extra-large", "highRise"],
];

export function HelpDialog() {
  const city = usePlannerStore((s) => s.city);
  const cfg = CITIES[city];
  const steps = city === "bengaluru" ? BLR_STEPS : STEPS;
  const terms = city === "bengaluru" ? BLR_TERMS : TERMS;
  return (
    <Dialog.Root>
      <Dialog.Trigger render={<Button size="sm" variant="ghost" aria-label="How to use this tool" />}>
        <CircleHelp /> <span className="hidden sm:inline">Help</span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/30" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 max-h-[85dvh] w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border bg-background p-5 text-sm shadow-lg outline-none">
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="text-base font-semibold">How to use {cfg.appTitle}</Dialog.Title>
            <Dialog.Close render={<Button size="icon-sm" variant="ghost" aria-label="Close help" />}>
              <X />
            </Dialog.Close>
          </div>
          <Dialog.Description className="mt-1 text-xs text-muted-foreground">
            {city === "bengaluru"
              ? "A first check of what Bengaluru's RMP-2015 zoning regulations (as amended to October 2026) allow on a plot. Not legal advice or a sanction."
              : "A first check of what Bangkok's rules allow on a plot in zone ย.9 (high-density residential). Not legal advice or a permit."}
          </Dialog.Description>
          <ol className="mt-4 space-y-2.5">
            {steps.map(([title, text], i) => (
              <li key={title} className="flex gap-3">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-foreground text-[11px] font-medium text-background">{i + 1}</span>
                <p className="text-xs leading-relaxed">
                  <span className="font-medium">{title}. </span>
                  {text}
                </p>
              </li>
            ))}
          </ol>
          <h3 className="mt-5 text-xs font-semibold">Terms</h3>
          <dl className="mt-2 space-y-1.5 text-xs">
            {terms.map(([label, key]) => (
              <div key={key}>
                <dt className="inline font-medium">{label}: </dt>
                <dd className="inline text-muted-foreground">{glossaryText(key, city)}</dd>
              </div>
            ))}
          </dl>
          <h3 className="mt-5 text-xs font-semibold">What the statuses mean</h3>
          <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
            <li><span className="font-medium text-foreground">Pass / Fail</span>: measured from the generated geometry against a rule with a cited source.</li>
            <li><span className="font-medium text-foreground">Cannot confirm</span>: the rule applies but needs information a massing study does not have (parking, landscaping, EIA).</li>
            <li><span className="font-medium text-foreground">Verified / Assumed / Not modelled</span>: how firmly each rule value is established from the legal text.</li>
          </ul>
          <p className="mt-4 text-[11px] text-muted-foreground">
            Map: drag to pan, scroll to zoom. Right-drag (or Ctrl + drag, or two fingers on a touchpad) turns the view a full 360° and tilts it.
            The ↺ / ↻ buttons turn it 45°, Orbit circles the plot, and Shift + arrow keys also rotate. Use 2D for ground-level setbacks and 3D for heights.
          </p>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
