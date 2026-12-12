import { createLocalProjection, ringToLngLat, ringToLocal } from "@/lib/geo/local-projection";
import type { LngLat } from "@/types/geo";
import { validatePlot } from "./validate";

export interface PlotDescription {
  sides: number[];
  unit: "ft" | "m";
  place: string;
}

const size = /(?<![\d.+-])(\d+(?:\.\d+)?)(?:\s*(?:x|×|by)\s*\d+(?:\.\d+)?){1,2}\s*(feet|foot|ft|metres?|meters?|m)\b/i;
const formatHint = "Include the side lengths, feet or metres, and a place. For three sides, specify a triangle.";

export function parsePlotDescription(text: string, suppliedPlace?: string): PlotDescription | null {
  const match = size.exec(text);
  if (!match) return null;
  const before = text.slice(0, match.index).trim();
  const after = text.slice(match.index + match[0].length).trim();
  // Accept the place either before or after the dimensions.
  const place = suppliedPlace ?? /^(?:plot\s+)?(?:near|at|in)\s+(.+)$/i.exec(after)?.[1]
    ?? /\b(?:near|at|in)\s+(.+?)(?:,?\s+(?:measuring|sized?|of size|with dimensions))?[, ]*$/i.exec(before)?.[1];
  if (!place || (!suppliedPlace && after && !/^(?:plot\s+)?(?:near|at|in)\s/i.test(after))) return null;
  const sides = (match[0].match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  const triangle = /\btriang(?:le|ular)\b/i.test(text);
  if ((sides.length === 3) !== triangle || /(?:[\dx×]\s*[x×]\s*|\d\s+by\s*)$/i.test(before)) {
    throw new Error(formatHint);
  }
  if (/\b(?:circle|circular|trapez\w*|pentagon|l-shaped)\b/i.test(text)) throw new Error("Describe a rectangle or a triangle, or draw this shape on the map.");
  return { sides, unit: /^(ft|feet|foot)$/i.test(match[2]) ? "ft" : "m", place: place.trim().replace(/[.!?]$/, "") };
}

export function outlineFor(description: PlotDescription, center: LngLat) {
  const [a, b, c] = description.sides.map(v => v * (description.unit === "ft" ? 0.3048 : 1));
  if (description.sides.some(v => !Number.isFinite(v) || v <= 0)) throw new Error("Each side needs a positive length.");
  let points = [{ x: 0, y: 0 }, { x: a, y: 0 }, { x: a, y: b }, { x: 0, y: b }];
  if (c !== undefined) {
    if (a + b <= c || a + c <= b || b + c <= a) throw new Error("These sides cannot form a triangle. The two shorter sides together must exceed the longest.");
    const x = (a * a + c * c - b * b) / (2 * a);
    points = [points[0], points[1], { x, y: Math.sqrt(c * c - x * x) }];
  }
  const cx = points.reduce((sum, p) => sum + p.x, 0) / points.length;
  const cy = points.reduce((sum, p) => sum + p.y, 0) / points.length;
  const local = points.map(p => ({ x: p.x - cx, y: p.y - cy }));
  const projection = createLocalProjection(center);
  // Terra Draw checks coordinate precision when importing an editable polygon.
  const ring = ringToLngLat(local, projection).map(([lng, lat]): LngLat => [Number(lng.toFixed(9)), Number(lat.toFixed(9))]);
  const error = validatePlot(ring, ringToLocal(ring, projection)).issues.find(i => i.severity === "error");
  if (error) throw new Error(error.message);
  return ring;
}

interface LocalModel {
  availability(): Promise<string>;
  create(options: { signal: AbortSignal }): Promise<{
    prompt(text: string, options: { signal: AbortSignal }): Promise<string>;
    destroy(): void;
  }>;
}

export async function readPlotDescription(text: string, signal: AbortSignal) {
  const direct = parsePlotDescription(text);
  if (direct) return direct;
  const model = (globalThis as typeof globalThis & { LanguageModel?: LocalModel }).LanguageModel;
  if (!model || await model.availability() !== "available") throw new Error(formatHint);
  const session = await model.create({ signal });
  try {
    const normalized = await session.prompt(
      'Extract explicit plot dimensions, their unit and a named location from the request. Reply only as "W x D ft near PLACE" or "triangle A x B x C m near PLACE", using ft or m as appropriate. Preserve the location. If ambiguous, missing units, or the shape is unsupported, reply INCOMPLETE. Never invent details. Request: ' + JSON.stringify(text),
      { signal },
    );
    const parsed = parsePlotDescription(normalized.trim());
    if (!parsed) throw new Error(formatHint);
    return parsed;
  } finally {
    session.destroy();
  }
}
