import * as THREE from "three";
import type { DesignGeometry } from "@/features/designs/types";
import { differencePolygons, insetPolygons, intersectPolygons, openPolygons, outsetPolygons, totalArea } from "@/lib/geo/polygons";
import type { Polygon2, Ring2, Vec2 } from "@/types/geo";
import { signedArea } from "@/lib/geo/ring";
import { extrudePolygons, outlineGeometry } from "./extrude";

export const DESIGN_COLOURS = {
  slab: 0xe7e2da,
  glass: 0x5f93b8,
  lobby: 0x3f6f8f,
  roof: 0xb8bcc2,
  ground: 0x8fbf7f,
  deck: 0x7fb069,
  ribbon: 0xf7f5f0,
  fail: 0xef4444,
  closest: 0xf59e0b,
  plaster: 0xf7dcae,
  accent: 0xa4512d,
  chajja: 0xd6cfc4,
  compound: 0xf0d3a4,
  terrace: 0xc9b9a6,
  trunk: 0x6b4f3a,
  canopy: 0x4f7d3a,
  solar: 0x1e3a5f,
  gate: 0x2b2f36,
  column: 0xd9d4cb,
  paving: 0x9ca3af,
  railing: 0x475569,
  tank: 0x1f2937,
} as const;

/** Slab edge (solid band at each floor's base) as a share of floor height, capped. */
const SLAB_SHARE = 0.18;
const SLAB_MAX_M = 0.6;
/** Mullion spacing on glazing (m). Purely visual. */
const MULLION_SPACING_M = 1.5;
/** Open ground is drawn as a thin landscaped layer, well below any floor. */
const GROUND_THICKNESS_M = 0.12;
/** Planted roof decks (courtyards, terraces) are drawn this thick on the roof below. */
const DECK_THICKNESS_M = 0.1;

/**
 * Facade treatments:
 * - curtain-wall: tall glazing with a thin slab edge (the tower, A);
 * - ribbon: deep white balcony bands wrapping each storey over recessed glass, the usual Bangkok
 *   low-rise condominium language (the courtyard block, B).
 * Both use only each floor's own polygon and height.
 */
export type FacadeStyle = "curtain-wall" | "ribbon" | "bengaluru";
const FACADE = {
  "curtain-wall": { share: SLAB_SHARE, maxM: SLAB_MAX_M },
  ribbon: { share: 0.34, maxM: 1.1 },
  bengaluru: { share: 0.08, maxM: 0.25 },
} as const;

/**
 * Bengaluru look (typical RCC-frame apartment or house): an open stilt parking floor on columns, plastered walls
 * with punched windows and a sunshade (chajja) line, a recessed balcony on the road face, a roof parapet, the
 * staircase headroom and an overhead water tank. The rules exclude the parapet (≤ 1.2 m) and rooftop structures
 * (≤ 4.5 m) from height (RMP 3.4-A), so these are the only parts drawn above the checked top floor.
 */
const COLUMN_M = 0.35;
const COLUMN_MAX_SPACING_M = 4.5;
const BALCONY_DEPTH_M = 1.2;
const RAILING_M = 1.0;
const PARAPET_M = 1.0;
const HEADROOM = { w: 2.8, d: 3.4, h: 2.7 };
/** Sunshade (chajja) over the windows: projection, thickness, and depth below the floor above (m). Allowed to project into setbacks. */
const CHAJJA = { out: 0.45, t: 0.07, below: 0.55 };
/** Corner pilasters (painted accent), proud of the wall face (m). Visual only. */
const PILASTER = { w: 0.45, out: 0.12 };
/** Trees in the open ground: trunk and canopy (m), at most this many, at least this far from walls. */
const TREE = { trunkR: 0.14, trunkH: 2.6, canopyR: 1.6, max: 5, clearM: 1.4, spacingM: 4.5 };
/** Rooftop solar water heater (very common on Bengaluru roofs): panel and tank (m). */
const SOLAR = { w: 2.0, d: 1.2, tilt: 0.45 };
/** A parked car under the stilt: body and cabin (m). */
const CAR = { l: 4.2, w: 1.8, bodyH: 0.75, cabinL: 2.2, cabinH: 0.6, gap: 0.7 };
const CAR_COLOURS = [0xf2f2f2, 0x9aa3ad, 0x8b1e1e, 0x1f3b63, 0x2a2a2a];
const DOOR_H = 2.2;
/** Compound wall along the plot edge and the gate opening on the road side (m). */
const COMPOUND = { h: 1.5, t: 0.2, gateW: 3.6 };
const TANK = { r: 0.75, h: 1.3 };
/** Window bay width along the wall (m). */
const BAY_M = 3;

function windowTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  // Painted wall (warm cream), one bay wide and one storey tall.
  ctx.fillStyle = "#f7dcae";
  ctx.fillRect(0, 0, 128, 128);
  // Weathering: faint mottling and rain streaks, fixed seed so every render matches.
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = `rgba(150,120,80,${0.03 + rnd() * 0.05})`;
    ctx.fillRect(rnd() * 128, rnd() * 128, 2 + rnd() * 6, 2 + rnd() * 6);
  }
  ctx.fillStyle = "rgba(120,100,80,0.07)";
  for (let i = 0; i < 6; i++) ctx.fillRect(rnd() * 128, 100, 2, 28);
  // Shadow of the sunshade (chajja) just above the window.
  ctx.fillStyle = "#d8b98a";
  ctx.fillRect(30, 18, 68, 6);
  // Window: white frame, dark glass, white MS security grill (vertical bars + a middle rail).
  ctx.fillStyle = "#fbf7ef";
  ctx.fillRect(36, 24, 56, 80);
  ctx.fillStyle = "#3a4856";
  ctx.fillRect(40, 28, 48, 72);
  ctx.fillStyle = "#e9edf0";
  for (let x = 47; x < 88; x += 9) ctx.fillRect(x, 28, 2, 72);
  ctx.fillRect(40, 63, 48, 2);
  // Sill.
  ctx.fillStyle = "#d6cfc4";
  ctx.fillRect(33, 104, 62, 4);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** MS balcony railing: thin balusters under a top rail, transparent between (one 0.6 m panel, full railing height). */
function railingTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = "#2f3640";
  ctx.fillRect(0, 0, 64, 6);
  ctx.fillRect(0, 58, 64, 6);
  for (let x = 2; x < 64; x += 11) ctx.fillRect(x, 0, 3, 64);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Balcony French door: wooden frame, glass, a drawn curtain (one 1.2 m leaf pair, door height). */
function doorTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#7a4a2a";
  ctx.fillRect(0, 0, 64, 128);
  ctx.fillStyle = "#3b4b5a";
  ctx.fillRect(5, 6, 25, 116);
  ctx.fillRect(34, 6, 25, 116);
  ctx.fillStyle = "rgba(236,220,190,0.85)";
  ctx.fillRect(5, 6, 10, 116);
  ctx.fillRect(49, 6, 10, 116);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
const len = (v: Vec2) => Math.hypot(v.x, v.y);

function pointInRing(p: Vec2, ring: Ring2): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Square columns along the outline: at every corner and at most COLUMN_MAX_SPACING_M apart, set just inside. */
function columnPolygons(polys: Polygon2[]): Polygon2[] {
  const inner = insetPolygons(polys, COLUMN_M / 2 + 0.1);
  const out: Polygon2[] = [];
  const h = COLUMN_M / 2;
  const square = (p: Vec2): Polygon2 => ({
    outer: [
      { x: p.x - h, y: p.y - h },
      { x: p.x + h, y: p.y - h },
      { x: p.x + h, y: p.y + h },
      { x: p.x - h, y: p.y + h },
    ],
    holes: [],
  });
  for (const p of inner) {
    const r = p.outer;
    for (let i = 0; i < r.length; i++) {
      const a = r[i];
      const b = r[(i + 1) % r.length];
      const n = Math.max(1, Math.ceil(len(sub(b, a)) / COLUMN_MAX_SPACING_M));
      for (let k = 0; k < n; k++) out.push(square({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }));
    }
  }
  return out;
}

/** The stair headroom's box: centred on the largest piece of the top floor kept 1.2 m in from its edge. */
function coreBox(top: Polygon2[]): { c: Vec2; piece: Polygon2; box: Polygon2; fitted: Polygon2[] } | null {
  const room = insetPolygons(top, 1.2);
  const piece = [...room].sort((a, b) => totalArea([b]) - totalArea([a]))[0];
  if (!piece || totalArea([piece]) < HEADROOM.w * HEADROOM.d * 2) return null;
  const xs = piece.outer.map((p) => p.x);
  const ys = piece.outer.map((p) => p.y);
  const c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  const box: Polygon2 = {
    outer: [
      { x: c.x - HEADROOM.w / 2, y: c.y - HEADROOM.d / 2 },
      { x: c.x + HEADROOM.w / 2, y: c.y - HEADROOM.d / 2 },
      { x: c.x + HEADROOM.w / 2, y: c.y + HEADROOM.d / 2 },
      { x: c.x - HEADROOM.w / 2, y: c.y + HEADROOM.d / 2 },
    ],
    holes: [],
  };
  const fitted = intersectPolygons([box], [piece]);
  return totalArea(fitted) >= HEADROOM.w * HEADROOM.d * 0.9 ? { c, piece, box, fitted } : null;
}

/** Square pilasters at each convex corner of the outline, set proud of the wall by PILASTER.out. */
function pilasterPolygons(polys: Polygon2[]): Polygon2[] {
  const out: Polygon2[] = [];
  const k = PILASTER.w;
  for (const p of outsetPolygons(polys, PILASTER.out)) {
    const r = p.outer;
    const orient = Math.sign(signedArea(r));
    for (let i = 0; i < r.length; i++) {
      const a = r[(i + r.length - 1) % r.length];
      const b = r[i];
      const c = r[(i + 1) % r.length];
      const la = len(sub(a, b));
      const lc = len(sub(c, b));
      if (la < k || lc < k) continue;
      const turn = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.sign(turn) !== orient) continue; // straight or concave corner
      const u1 = { x: (a.x - b.x) / la, y: (a.y - b.y) / la };
      const u2 = { x: (c.x - b.x) / lc, y: (c.y - b.y) / lc };
      out.push({ outer: [b, { x: b.x + u2.x * k, y: b.y + u2.y * k }, { x: b.x + (u1.x + u2.x) * k, y: b.y + (u1.y + u2.y) * k }, { x: b.x + u1.x * k, y: b.y + u1.y * k }], holes: [] });
    }
  }
  return out;
}

/** A recessed balcony strip along the middle half of the footprint edge nearest the road edge. */
function balconyStrip(polys: Polygon2[], road: [Vec2, Vec2] | null): { strip: Polygon2; rail: Polygon2; door: Polygon2 } | null {
  if (!road) return null;
  const mid = { x: (road[0].x + road[1].x) / 2, y: (road[0].y + road[1].y) / 2 };
  let best: { a: Vec2; b: Vec2; d: number } | null = null;
  for (const p of polys) {
    const r = p.outer;
    for (let i = 0; i < r.length; i++) {
      const a = r[i];
      const b = r[(i + 1) % r.length];
      if (len(sub(b, a)) < 4) continue;
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const d = len(sub(m, mid));
      if (!best || d < best.d) best = { a, b, d };
    }
  }
  if (!best) return null;
  const e = sub(best.b, best.a);
  const l = len(e);
  const u = { x: e.x / l, y: e.y / l };
  const at = (t: number, depth: number, n: Vec2): Vec2 => ({ x: best!.a.x + u.x * l * t + n.x * depth, y: best!.a.y + u.y * l * t + n.y * depth });
  // Inward normal: whichever side of the edge lies inside the footprint.
  let n = { x: -u.y, y: u.x };
  const probe = at(0.5, 0.3, n);
  if (!polys.some((p) => pointInRing(probe, p.outer))) n = { x: u.y, y: -u.x };
  const strip: Polygon2 = { outer: [at(0.25, 0, n), at(0.75, 0, n), at(0.75, BALCONY_DEPTH_M, n), at(0.25, BALCONY_DEPTH_M, n)], holes: [] };
  const rail: Polygon2 = { outer: [at(0.25, 0, n), at(0.75, 0, n), at(0.75, 0.08, n), at(0.25, 0.08, n)], holes: [] };
  const clipped = intersectPolygons([strip], polys);
  // Door panel standing just in front of the recess's back wall.
  const door: Polygon2 = { outer: [at(0.3, BALCONY_DEPTH_M - 0.04, n), at(0.7, BALCONY_DEPTH_M - 0.04, n), at(0.7, BALCONY_DEPTH_M - 0.01, n), at(0.3, BALCONY_DEPTH_M - 0.01, n)], holes: [] };
  return totalArea(clipped) > 1 ? { strip: clipped[0], rail, door } : null;
}


/**
 * Glazing texture: vertical mullions with a soft vertical sheen, so facades read
 * as curtain wall rather than flat colour. ExtrudeGeometry gives wall UVs in
 * metres, so one repeat per MULLION_SPACING_M puts a mullion every 1.5 m.
 */
function glassTexture(): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const g = ctx.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, "#c9d7e3");
  g.addColorStop(0.5, "#ffffff");
  g.addColorStop(1, "#dbe6ef");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = "#334155";
  ctx.fillRect(0, 0, 4, 64);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / MULLION_SPACING_M, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * Renders one generated building. Every part is cut from the checked floor
 * polygons and stays within each floor's height: a slab band at the base, a
 * glazed band above it (darker lobby glazing on the ground floor), and the top
 * floor's cap as the roof, outlined as a parapet line. Nothing is added above
 * the checked height. Open ground (plot minus the ground floor) is drawn as a
 * thin landscaped layer. Geometry is rebuilt only when the design changes, and
 * old buffers are disposed.
 */
export class DesignScene {
  readonly root = new THREE.Group();
  private floorObjects = new Map<number, THREE.Mesh[]>();
  private texture = glassTexture();
  private windows = windowTexture();
  private mats = {
    slab: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.slab, side: THREE.DoubleSide }),
    glass: new THREE.MeshPhongMaterial({
      color: DESIGN_COLOURS.glass,
      map: this.texture,
      specular: 0xdbeafe,
      shininess: 90,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
    }),
    lobby: new THREE.MeshPhongMaterial({
      color: DESIGN_COLOURS.lobby,
      map: this.texture,
      specular: 0xdbeafe,
      shininess: 60,
      side: THREE.DoubleSide,
    }),
    roof: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.roof, side: THREE.DoubleSide }),
    ground: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.ground, side: THREE.DoubleSide }),
    fail: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.fail, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
    closest: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.closest, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
    deck: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.deck, side: THREE.DoubleSide }),
    plaster: new THREE.MeshLambertMaterial({ color: 0xffffff, map: null as THREE.Texture | null, side: THREE.DoubleSide }),
    plainPlaster: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.plaster, side: THREE.DoubleSide }),
    column: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.column, side: THREE.DoubleSide }),
    paving: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.paving, side: THREE.DoubleSide }),
    railing: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.railing, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
    tank: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.tank }),
    accent: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.accent, side: THREE.DoubleSide }),
    chajja: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.chajja, side: THREE.DoubleSide }),
    compound: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.compound, side: THREE.DoubleSide }),
    gate: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.gate, side: THREE.DoubleSide }),
    terrace: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.terrace, side: THREE.DoubleSide }),
    rail: new THREE.MeshLambertMaterial({ map: railingTexture(), transparent: true, alphaTest: 0.4, side: THREE.DoubleSide }),
    door: new THREE.MeshLambertMaterial({ map: doorTexture(), side: THREE.DoubleSide }),
    driveway: new THREE.MeshLambertMaterial({ color: 0x6b7280, side: THREE.DoubleSide }),
    carGlass: new THREE.MeshPhongMaterial({ color: 0x1c2733, specular: 0x8899aa, shininess: 90 }),
    cars: CAR_COLOURS.map((c) => new THREE.MeshPhongMaterial({ color: c, specular: 0x666666, shininess: 50 })),
    trunk: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.trunk }),
    canopy: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.canopy, flatShading: true }),
    solar: new THREE.MeshPhongMaterial({ color: DESIGN_COLOURS.solar, specular: 0x9fb7d6, shininess: 80, side: THREE.DoubleSide }),
    ribbon: new THREE.MeshLambertMaterial({ color: DESIGN_COLOURS.ribbon, side: THREE.DoubleSide }),
    edge: new THREE.LineBasicMaterial({ color: 0x1f2937, transparent: true, opacity: 0.45 }),
    parapet: new THREE.LineBasicMaterial({ color: 0xf8fafc }),
  };

  setDesign(geometry: DesignGeometry | null, plot: Ring2 | null = null, facade: FacadeStyle = "curtain-wall", roadEdge: [Vec2, Vec2] | null = null) {
    const t0 = performance.now();
    if (facade === "bengaluru" && geometry) this.buildBengaluru(geometry, plot, roadEdge);
    else this.build(geometry, plot, facade === "bengaluru" ? "curtain-wall" : facade);
    performance.measure("viewer:setDesign", { start: t0, end: performance.now() });
  }

  private add(obj: THREE.Object3D) {
    obj.frustumCulled = false;
    this.root.add(obj);
  }

  private build(geometry: DesignGeometry | null, plot: Ring2 | null, facade: Exclude<FacadeStyle, "bengaluru">) {
    this.clear();
    if (!geometry || !geometry.floors.length) return;

    // Open ground around the building.
    if (plot) {
      const plotPoly: Polygon2[] = [{ outer: plot, holes: [] }];
      const open = differencePolygons(plotPoly, geometry.floors[0].footprints);
      const g = extrudePolygons(open, 0, GROUND_THICKNESS_M);
      if (g) this.add(new THREE.Mesh(g, this.mats.ground));
    }

    // Planted decks wherever a roof is open to the sky below a higher storey (courtyards, terraces, setbacks).
    // Slivers under 2 m wide (the sky-plane steps of a tower) are left as plain roof.
    geometry.floors.slice(0, -1).forEach((f, i) => {
      const exposed = openPolygons(differencePolygons(f.footprints, geometry.floors[i + 1].footprints), 1);
      const g = extrudePolygons(exposed, f.toM, f.toM + DECK_THICKNESS_M);
      if (!g) return;
      this.add(new THREE.Mesh(g, this.mats.deck));
    });
    const band = FACADE[facade];

    const last = geometry.floors.length - 1;
    geometry.floors.forEach((f, i) => {
      const h = f.toM - f.fromM;
      const slabTop = f.fromM + Math.min(band.maxM, h * band.share);
      const meshes: THREE.Mesh[] = [];
      const slab = extrudePolygons(f.footprints, f.fromM, slabTop);
      const glass = extrudePolygons(f.footprints, slabTop, f.toM);
      if (slab) meshes.push(new THREE.Mesh(slab, facade === "ribbon" && i > 0 ? this.mats.ribbon : this.mats.slab));
      // ExtrudeGeometry groups: 0 = caps, 1 = walls. The top floor's cap is the roof.
      if (glass) meshes.push(new THREE.Mesh(glass, [i === last ? this.mats.roof : this.mats.slab, i === 0 ? this.mats.lobby : this.mats.glass]));
      for (const m of meshes) {
        m.userData.floorIndex = f.index;
        m.userData.material = m.material;
        this.add(m);
      }
      // A line at each slab edge defines the storeys; corners come from the edges of the glazing.
      this.add(new THREE.LineSegments(outlineGeometry(f.footprints, f.fromM), this.mats.edge));
      if (glass) this.add(new THREE.LineSegments(new THREE.EdgesGeometry(glass, 30), this.mats.edge));
      if (i === last) this.add(new THREE.LineSegments(outlineGeometry(f.footprints, f.toM), this.mats.parapet));
      this.floorObjects.set(f.index, meshes);
    });
  }

  private clear() {
    for (const child of [...this.root.children]) {
      this.root.remove(child);
      (child as THREE.Mesh).geometry?.dispose();
    }
    this.floorObjects.clear();
  }

  private buildBengaluru(geometry: DesignGeometry, plot: Ring2 | null, roadEdge: [Vec2, Vec2] | null) {
    this.clear();
    if (!geometry.floors.length) return;
    const ground = geometry.floors[0].footprints;
    if (plot) {
      const plotPoly: Polygon2[] = [{ outer: plot, holes: [] }];
      const open = differencePolygons(plotPoly, ground);
      const g = extrudePolygons(open, 0, GROUND_THICKNESS_M);
      if (g) this.add(new THREE.Mesh(g, this.mats.paving));
      this.buildCompound(plotPoly, roadEdge);
      this.buildTrees(differencePolygons(insetPolygons(plotPoly, 0.9), outsetPolygons(ground, TREE.clearM)), roadEdge);
    }
    // One window row per storey: wall UVs are in metres (v = height), so repeat once per wall height.
    const typical = geometry.floors.find((f) => !f.stilt);
    if (this.windows && typical) {
      const wallH = typical.toM - typical.fromM - Math.min(FACADE.bengaluru.maxM, (typical.toM - typical.fromM) * FACADE.bengaluru.share);
      this.windows.repeat.set(1 / BAY_M, 1 / wallH);
      this.windows.needsUpdate = true;
      this.mats.plaster.map = this.windows;
      this.mats.plaster.needsUpdate = true;
    }
    const last = geometry.floors.length - 1;
    const core = coreBox(geometry.floors[last].footprints);
    geometry.floors.forEach((f, i) => {
      const meshes: THREE.Mesh[] = [];
      const push = (g: THREE.BufferGeometry | null, mat: THREE.Material | THREE.Material[]) => {
        if (g) meshes.push(new THREE.Mesh(g, mat));
      };
      if (f.stilt) {
        // Open parking floor: paving, columns, and the slab of the floor above as its ceiling.
        push(extrudePolygons(f.footprints, 0, 0.06), this.mats.paving);
        push(extrudePolygons(columnPolygons(f.footprints), 0.06, f.toM - 0.2), this.mats.column);
        push(extrudePolygons(f.footprints, f.toM - 0.2, f.toM), this.mats.plainPlaster);
        // The lift and stair core, enclosed at stilt level, under the stair headroom on the roof.
        const coreHere = core ? intersectPolygons([core.box], f.footprints) : [];
        if (totalArea(coreHere) > 4) push(extrudePolygons(coreHere, 0.06, f.toM - 0.2), this.mats.plainPlaster);
        this.buildCars(insetPolygons(f.footprints, 0.6), coreHere, roadEdge);
        if (plot && roadEdge) this.buildDriveway([{ outer: plot, holes: [] }], f.footprints, roadEdge);
      } else {
        const slabTop = f.fromM + Math.min(FACADE.bengaluru.maxM, (f.toM - f.fromM) * FACADE.bengaluru.share);
        // Floor slab edge in the accent colour: the painted band that marks each storey on local apartments.
        push(extrudePolygons(f.footprints, f.fromM, slabTop), this.mats.accent);
        const balcony = balconyStrip(f.footprints, roadEdge);
        const walls = balcony ? differencePolygons(f.footprints, [balcony.strip]) : f.footprints;
        // Caps: plain plaster (the roof on top); walls: plaster with punched windows.
        push(extrudePolygons(walls, slabTop, f.toM), [i === last ? this.mats.terrace : this.mats.plainPlaster, this.mats.plaster]);
        if (balcony) {
          // Caps: the handrail top; walls: see-through balusters.
          const rail = this.mats.rail.map;
          if (rail) rail.repeat.set(1 / 0.6, 1 / RAILING_M);
          push(extrudePolygons([balcony.rail], slabTop, slabTop + RAILING_M), [this.mats.railing, this.mats.rail]);
          const door = this.mats.door.map;
          if (door) door.repeat.set(1 / 1.2, 1 / DOOR_H);
          push(extrudePolygons([balcony.door], slabTop, slabTop + DOOR_H), [this.mats.accent, this.mats.door]);
        }
        // Sunshade ring over the windows (a permitted projection; not part of the checked floor area).
        const ring = differencePolygons(outsetPolygons(f.footprints, CHAJJA.out), f.footprints);
        const z = f.toM - CHAJJA.below;
        push(extrudePolygons(ring, z, z + CHAJJA.t), this.mats.chajja);
        push(extrudePolygons(pilasterPolygons(f.footprints), f.fromM, f.toM), this.mats.accent);
      }
      for (const m of meshes) {
        m.userData.floorIndex = f.index;
        m.userData.material = m.material;
        this.add(m);
      }
      this.add(new THREE.LineSegments(outlineGeometry(f.footprints, f.fromM), this.mats.edge));
      this.floorObjects.set(f.index, meshes);
    });

    // Roof: parapet and the staircase headroom with an overhead tank (height-exempt rooftop structures).
    const top = geometry.floors[last];
    if (top.stilt) return;
    const roofZ = top.toM;
    const parapet = differencePolygons(top.footprints, insetPolygons(top.footprints, 0.15));
    const pg = extrudePolygons(parapet, roofZ, roofZ + PARAPET_M - 0.1);
    if (pg) this.add(new THREE.Mesh(pg, this.mats.plainPlaster));
    const coping = extrudePolygons(parapet, roofZ + PARAPET_M - 0.1, roofZ + PARAPET_M);
    if (coping) this.add(new THREE.Mesh(coping, this.mats.accent));
    if (!core) return;
    const { c, piece, fitted } = core;
    const hg = extrudePolygons(fitted, roofZ, roofZ + HEADROOM.h);
    if (hg) this.add(new THREE.Mesh(hg, [this.mats.plainPlaster, this.mats.plaster]));
    const tank = new THREE.CylinderGeometry(TANK.r, TANK.r, TANK.h, 20);
    tank.rotateX(Math.PI / 2);
    tank.translate(c.x, c.y, roofZ + HEADROOM.h + TANK.h / 2);
    this.add(new THREE.Mesh(tank, this.mats.tank));
    // Solar water heater beside the headroom, if the roof has room for it.
    const spot = { x: c.x + HEADROOM.w / 2 + 0.6 + SOLAR.w / 2, y: c.y };
    const panelBox: Polygon2 = {
      outer: [
        { x: spot.x - SOLAR.w / 2, y: spot.y - SOLAR.d / 2 },
        { x: spot.x + SOLAR.w / 2, y: spot.y - SOLAR.d / 2 },
        { x: spot.x + SOLAR.w / 2, y: spot.y + SOLAR.d / 2 },
        { x: spot.x - SOLAR.w / 2, y: spot.y + SOLAR.d / 2 },
      ],
      holes: [],
    };
    if (totalArea(intersectPolygons([panelBox], [piece])) >= SOLAR.w * SOLAR.d * 0.99) {
      const panel = new THREE.BoxGeometry(SOLAR.w, SOLAR.d, 0.08);
      panel.rotateX(SOLAR.tilt);
      panel.translate(spot.x, spot.y, roofZ + 0.75);
      this.add(new THREE.Mesh(panel, this.mats.solar));
      const drum = new THREE.CylinderGeometry(0.25, 0.25, SOLAR.w, 14);
      drum.rotateZ(Math.PI / 2);
      drum.translate(spot.x, spot.y + SOLAR.d / 2, roofZ + 1.2);
      this.add(new THREE.Mesh(drum, this.mats.plainPlaster));
    }
  }

  /** Up to three cars parked nose-in under the stilt, square to the road, clear of the core and the columns. */
  private buildCars(area: Polygon2[], avoid: Polygon2[], roadEdge: [Vec2, Vec2] | null) {
    if (!area.length || !roadEdge) return;
    const e = sub(roadEdge[1], roadEdge[0]);
    const l = len(e);
    if (l < 1e-6) return;
    const u = { x: e.x / l, y: e.y / l };
    const n = { x: -u.y, y: u.x };
    const free = avoid.length ? differencePolygons(area, outsetPolygons(avoid, 0.4)) : area;
    const xs = area.flatMap((p) => p.outer.map((v) => v.x));
    const ys = area.flatMap((p) => p.outer.map((v) => v.y));
    const c0 = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    const span = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const rect = (p: Vec2, a: number, b: number): Polygon2 => ({
      outer: [
        { x: p.x - u.x * a - n.x * b, y: p.y - u.y * a - n.y * b },
        { x: p.x + u.x * a - n.x * b, y: p.y + u.y * a - n.y * b },
        { x: p.x + u.x * a + n.x * b, y: p.y + u.y * a + n.y * b },
        { x: p.x - u.x * a + n.x * b, y: p.y - u.y * a + n.y * b },
      ],
      holes: [],
    });
    const placed: Polygon2[] = [];
    const step = CAR.w + CAR.gap;
    for (let t = -span / 2; t <= span / 2 && placed.length < 3; t += 0.5) {
      for (let s = -span / 2; s <= span / 2 && placed.length < 3; s += step) {
        const p = { x: c0.x + n.x * t + u.x * s, y: c0.y + n.y * t + u.y * s };
        const footprint = rect(p, CAR.w / 2, CAR.l / 2);
        if (totalArea(intersectPolygons([footprint], free)) < CAR.w * CAR.l * 0.995) continue;
        if (placed.length && totalArea(intersectPolygons(outsetPolygons([footprint], CAR.gap / 2), placed)) > 0.01) continue;
        placed.push(footprint);
        const mat = this.mats.cars[(placed.length * 2) % this.mats.cars.length];
        const body = extrudePolygons([footprint], 0.2, 0.2 + CAR.bodyH);
        if (body) this.add(new THREE.Mesh(body, mat));
        const cabin = extrudePolygons([rect({ x: p.x - n.x * 0.2, y: p.y - n.y * 0.2 }, CAR.w / 2 - 0.1, CAR.cabinL / 2)], 0.2 + CAR.bodyH, 0.2 + CAR.bodyH + CAR.cabinH);
        if (cabin) this.add(new THREE.Mesh(cabin, [mat, this.mats.carGlass]));
      }
    }
  }

  /** Paved driveway from the gate to the building. */
  private buildDriveway(plotPoly: Polygon2[], ground: Polygon2[], roadEdge: [Vec2, Vec2]) {
    const [a, b] = roadEdge;
    const e = sub(b, a);
    const l = len(e);
    if (l < COMPOUND.gateW + 1) return;
    const u = { x: e.x / l, y: e.y / l };
    let n = { x: -u.y, y: u.x };
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (!plotPoly.some((p) => pointInRing({ x: m.x + n.x, y: m.y + n.y }, p.outer))) n = { x: u.y, y: -u.x };
    const hw = COMPOUND.gateW / 2;
    const depth = 25;
    const strip: Polygon2 = {
      outer: [
        { x: m.x - u.x * hw, y: m.y - u.y * hw },
        { x: m.x + u.x * hw, y: m.y + u.y * hw },
        { x: m.x + u.x * hw + n.x * depth, y: m.y + u.y * hw + n.y * depth },
        { x: m.x - u.x * hw + n.x * depth, y: m.y - u.y * hw + n.y * depth },
      ],
      holes: [],
    };
    const drive = differencePolygons(intersectPolygons([strip], plotPoly), ground);
    const g = extrudePolygons(drive, GROUND_THICKNESS_M, GROUND_THICKNESS_M + 0.02);
    if (g) this.add(new THREE.Mesh(g, this.mats.driveway));
  }

  /** A few trees in the open ground, spread out, kept clear of the walls and of the gate. */
  private buildTrees(area: Polygon2[], roadEdge: [Vec2, Vec2] | null) {
    if (!area.length) return;
    const xs = area.flatMap((p) => p.outer.map((v) => v.x));
    const ys = area.flatMap((p) => p.outer.map((v) => v.y));
    const gate = roadEdge ? { x: (roadEdge[0].x + roadEdge[1].x) / 2, y: (roadEdge[0].y + roadEdge[1].y) / 2 } : null;
    const cands: Vec2[] = [];
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += 1) {
      for (let y = Math.min(...ys); y <= Math.max(...ys); y += 1) {
        const p = { x, y };
        if (gate && len(sub(p, gate)) < 4) continue;
        if (area.some((a) => pointInRing(p, a.outer) && !a.holes.some((h) => pointInRing(p, h)))) cands.push(p);
      }
    }
    const picked: Vec2[] = [];
    while (picked.length < TREE.max && cands.length) {
      // Farthest-point choice: each new tree as far as possible from those already placed.
      let best: Vec2 | null = null;
      let bestD = -1;
      for (const p of cands) {
        const d = picked.length ? Math.min(...picked.map((q) => len(sub(p, q)))) : -len(sub(p, { x: xs[0], y: ys[0] }));
        if (d > bestD) {
          bestD = d;
          best = p;
        }
      }
      if (!best || (picked.length && bestD < TREE.spacingM)) break;
      picked.push(best);
    }
    picked.forEach((p, k) => {
      const s = 0.85 + ((k * 37) % 10) / 30;
      const trunk = new THREE.CylinderGeometry(TREE.trunkR * 0.8, TREE.trunkR, TREE.trunkH * s, 8);
      trunk.rotateX(Math.PI / 2);
      trunk.translate(p.x, p.y, (TREE.trunkH * s) / 2);
      this.add(new THREE.Mesh(trunk, this.mats.trunk));
      const crown = new THREE.IcosahedronGeometry(TREE.canopyR * s, 1);
      crown.scale(1, 1, 0.85);
      crown.translate(p.x, p.y, TREE.trunkH * s + TREE.canopyR * s * 0.6);
      this.add(new THREE.Mesh(crown, this.mats.canopy));
    });
  }

  /** Compound wall just inside the plot edge, with a steel gate in the middle of the road edge. */
  private buildCompound(plotPoly: Polygon2[], roadEdge: [Vec2, Vec2] | null) {
    let wall = differencePolygons(plotPoly, insetPolygons(plotPoly, COMPOUND.t));
    let gate: Polygon2[] = [];
    if (roadEdge) {
      const [a, b] = roadEdge;
      const e = sub(b, a);
      const l = len(e);
      if (l > COMPOUND.gateW + 1) {
        const u = { x: e.x / l, y: e.y / l };
        const n = { x: -u.y, y: u.x };
        const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const hw = COMPOUND.gateW / 2;
        const box = (d: number): Polygon2 => ({
          outer: [
            { x: m.x - u.x * hw - n.x * d, y: m.y - u.y * hw - n.y * d },
            { x: m.x + u.x * hw - n.x * d, y: m.y + u.y * hw - n.y * d },
            { x: m.x + u.x * hw + n.x * d, y: m.y + u.y * hw + n.y * d },
            { x: m.x - u.x * hw + n.x * d, y: m.y - u.y * hw + n.y * d },
          ],
          holes: [],
        });
        const opening = box(COMPOUND.t * 2 + 0.1);
        gate = intersectPolygons(wall, [opening]);
        wall = differencePolygons(wall, [opening]);
      }
    }
    const wg = extrudePolygons(wall, 0, COMPOUND.h);
    if (wg) this.add(new THREE.Mesh(wg, this.mats.compound));
    const cap = extrudePolygons(wall, COMPOUND.h, COMPOUND.h + 0.08);
    if (cap) this.add(new THREE.Mesh(cap, this.mats.accent));
    const gg = extrudePolygons(insetPolygons(gate, 0.05), 0.05, COMPOUND.h - 0.1);
    if (gg) this.add(new THREE.Mesh(gg, this.mats.gate));
  }

  setStyle(style: { visible: boolean; highlightFloors: number[]; tone: "fail" | "closest" }) {
    const hlMat = style.tone === "fail" ? this.mats.fail : this.mats.closest;
    this.root.visible = style.visible;
    const hl = new Set(style.highlightFloors);
    for (const [index, meshes] of this.floorObjects) {
      for (const m of meshes) {
        m.material = hl.has(index) ? hlMat : (m.userData.material as THREE.Material | THREE.Material[]);
      }
    }
  }

  dispose() {
    this.setDesign(null);
    this.texture?.dispose();
    this.windows?.dispose();
    for (const m of Object.values(this.mats)) for (const x of Array.isArray(m) ? m : [m]) x.dispose();
  }
}
