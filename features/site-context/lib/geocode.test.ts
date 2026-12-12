import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { parsePlotDescription } from "@/features/plot/lib/plot-description";
import { searchPlace } from "./geocode";

it("resolves the Bengaluru example using the bundled station file alone", async () => {
  const file = readFileSync("public/data/blr-metro-stations.geojson", "utf8");
  const fetchFile = vi.fn(async (url: string) => {
    expect(url).toBe("/data/blr-metro-stations.geojson");
    return new Response(file);
  });
  vi.stubGlobal("fetch", fetchFile);
  try {
    const description = parsePlotDescription("Make a 40 × 60 ft plot near Jayanagar Metro Station.")!;
    expect(await searchPlace(description.place, undefined, "bengaluru")).toEqual([
      { label: "Jayanagar Station · Green Line, Bengaluru", center: [77.580104, 12.929674] },
    ]);
    expect(fetchFile).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});
