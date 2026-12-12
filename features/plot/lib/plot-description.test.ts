import { expect, it, vi } from "vitest";
import { measurePlot } from "./measure";
import { outlineFor, parsePlotDescription, readPlotDescription } from "./plot-description";

it("places a closed 40 by 60 foot rectangle at the requested center", () => {
  const d = parsePlotDescription("Make a plot near Jayanagar measuring 40 by 60 feet")!;
  expect(d.place).toBe("Jayanagar");
  const ring = outlineFor(d, [77.63, 12.93]);
  expect(ring[0]).toEqual(ring.at(-1));
  expect(measurePlot(ring).areaM2).toBeCloseTo(2400 * 0.3048 ** 2, 1);
});
it("constructs a triangle only when requested and geometrically possible", () => {
  const d = parsePlotDescription("triangle 30 × 40 × 50 m near Ekkamai")!;
  expect(measurePlot(outlineFor(d, [100.58, 13.73])).areaM2).toBeCloseTo(600);
  expect(() => outlineFor({ ...d, sides: [1, 2, 8] }, [0, 0])).toThrow(/triangle/);
  expect(() => parsePlotDescription("20 x 30 x 10 m near Ekkamai")).toThrow(/triangle/);
  expect(parsePlotDescription("40 x 60 near Jayanagar")).toBeNull();
});
it("normalizes free-form language with the available model and releases the session", async () => {
  const destroy = vi.fn();
  vi.stubGlobal("LanguageModel", { availability: async () => "available", create: async () => ({ prompt: async () => "40 x 60 ft near Jayanagar", destroy }) });
  try {
    expect(await readPlotDescription("Forty feet wide and sixty deep by Jayanagar", new AbortController().signal)).toEqual({ sides: [40, 60], unit: "ft", place: "Jayanagar" });
    expect(destroy).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});
