import { BLR_ZONE_CODES } from "@/data/regulations/banglore";
import { getZone } from "@/data/regulations/bangkok";
import type { CityId } from "@/features/regulations/engine/city";
import type { ZoneMatch } from "@/features/regulations/engine/types";

export function coverageWarning(match: ZoneMatch, plotArea: number, city: CityId) {
  const review = city === "bengaluru"
    ? "Find the plot on the BDA RMP-2015 land-use map, then choose its zone under Review local planning details."
    : "Check the outline against the Bangkok zoning map. The planner supports zone ย.9.";
  if (match.status === "pending") return null;
  if (match.status === "outside" || match.status === "unmapped" || !match.parts.length) {
    return { title: "Zoning unavailable for this area", detail: "The zoning map has no coverage for this outline. " + review };
  }
  if (match.status === "mixed") {
    const shares = match.parts.map(p => `${p.zone} ${(100 * p.share).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`);
    if (match.unmappedM2 > 0 && plotArea > 0) {
      const percent = (100 * match.unmappedM2 / plotArea).toLocaleString("en-US", { maximumFractionDigits: 1 });
      shares.push(`${percent}% unmapped (${Math.round(match.unmappedM2).toLocaleString("en-US")} m²)`);
    }
    return {
      title: match.unmappedM2 > 0 ? "Part of this plot has no zoning data" : "Plot spans more than one zone",
      detail: shares.join(" · ") + ". Adjust the outline to fit one mapped zone. " + review,
    };
  }
  const code = match.parts[0]?.zone;
  if (code && !(city === "bengaluru" ? BLR_ZONE_CODES.some(z => z === code) : getZone(code))) {
    return { title: "Buildable area unavailable for this zone", detail: `The plot is mapped as ${code}. The planner has no building-area rules for this zone. ` + review };
  }
  return null;
}
