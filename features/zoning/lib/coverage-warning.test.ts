import { expect, it } from "vitest";
import { coverageWarning } from "./coverage-warning";

it("accounts for the missing share of a partly mapped park plot", () => {
  const warning = coverageWarning({ status: "mixed", parts: [{ zone: "G-PARK", areaM2: 114, share: 0.57 }], unmappedM2: 86 }, 200, "bengaluru");
  expect(warning?.detail).toContain("G-PARK 57% · 43% unmapped (86 m²)");
  expect(warning?.title).toContain("no zoning data");
});

it("keeps a pending lookup and a supported area free of coverage warnings", () => {
  expect(coverageWarning({ status: "pending", parts: [], unmappedM2: 0 }, 200, "bengaluru")).toBeNull();
  expect(coverageWarning({ status: "inside", parts: [{ zone: "R-MAIN", areaM2: 200, share: 1 }], unmappedM2: 0 }, 200, "bengaluru")).toBeNull();
});
