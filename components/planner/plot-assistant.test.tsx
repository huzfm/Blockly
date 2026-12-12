// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PlotAssistant } from "./plot-assistant";

vi.mock("@/features/planner/planner-context", () => ({ usePlanner: () => ({ data: { status: "loading" } }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("keeps the plot dimensions and recovers from an empty place search with a pasted pin", async () => {
  const fetchPlace = vi.fn(async () => new Response("[]"));
  vi.stubGlobal("fetch", fetchPlace);
  render(<PlotAssistant city="bengaluru" />);
  fireEvent.click(screen.getByText("Describe a plot"));
  const text = "40 x 60 ft near Missing Landmark";
  const description = screen.getByRole("textbox");
  fireEvent.change(description, { target: { value: text } });
  const submit = screen.getByRole("button", { name: "Preview outline" });
  fireEvent.click(submit);
  const pin = await screen.findByRole("textbox", { name: /Plot centre/ });
  expect(document.activeElement).toBe(pin);
  expect((description as HTMLTextAreaElement).value).toBe(text);
  fireEvent.change(pin, { target: { value: "13.719539, 100.585111" } });
  fireEvent.click(submit);
  expect((await screen.findByRole("alert")).textContent).toMatch(/outside the Bengaluru/);
  fireEvent.change(pin, { target: { value: "12.929674, 77.580104" } });
  fireEvent.click(submit);
  expect(await screen.findByText("Rectangle · 40 × 60 ft")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Add to map" })).toBeTruthy();
  expect(fetchPlace).toHaveBeenCalledTimes(1);
});

it("asks where to place a dimensions-only description", async () => {
  render(<PlotAssistant city="bangkok" />);
  fireEvent.click(screen.getByText("Describe a plot"));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "triangle 30 x 40 x 50 m" } });
  fireEvent.click(screen.getByRole("button", { name: "Preview outline" }));
  const pin = await screen.findByRole("textbox", { name: /Plot centre/ });
  fireEvent.change(pin, { target: { value: "13.719539, 100.585111" } });
  fireEvent.click(screen.getByRole("button", { name: "Preview outline" }));
  expect(await screen.findByText("Triangle · 30 × 40 × 50 m")).toBeTruthy();
});

it("uses the corrected Koramangala pin when a full description replaces a rejected pin", async () => {
  render(<PlotAssistant city="bengaluru" />);
  fireEvent.click(screen.getByText("Describe a plot"));
  const description = screen.getByRole("textbox");
  fireEvent.change(description, { target: { value: "40 x 60 ft" } });
  const submit = screen.getByRole("button", { name: "Preview outline" });
  fireEvent.click(submit);
  const pin = await screen.findByRole("textbox", { name: /Plot centre/ });
  fireEvent.change(pin, { target: { value: "13.719539, 100.585111" } });
  fireEvent.click(submit);
  expect(await screen.findByRole("alert")).toBeTruthy();
  fireEvent.change(description, { target: { value: "Make a 40 × 60 ft plot near 12.9354, 77.6312" } });
  expect((pin as HTMLInputElement).value).toBe("12.9354, 77.6312");
  fireEvent.click(submit);
  expect(await screen.findByRole("button", { name: "Add to map" })).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});
