"""Digitise BDA RMP-2015 Proposed Land Use map sheets into zone polygons.

The PDFs carry the zoning as raster strips under vector roads, labels and a
legend. This script
  1. drops every vector drawing and text run (redaction) and renders the
     raster alone at 144 dpi (0.88 m a pixel at 1:5 000);
  2. georeferences each sheet from its printed UTM 43N grid: the crosshair
     positions are read from the PDF vectors (a 1 km lattice, residuals
     ≤0.1 pt) and the labels were read off the sheet (GRID below);
  3. classifies pixels by the map's own palette (PALETTE below), masks the
     legend, table and logo images, cleans speckle and thin base-map lines;
  4. polygonises each zone, simplifies to ~1 m and writes EPSG:4326 GeoJSON.

The geometry is checked against OpenStreetMap road centrelines (see
--check-osm). It is a machine trace: verify any plot against the BDA sheet.

Run (needs pymupdf numpy opencv-python-headless shapely pyproj):
  python scripts/data/digitise-rmp2015.py --out public/data/blr-rmp2015-zones.geojson
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import pathlib

import cv2
import fitz
import numpy as np
from pyproj import Transformer
from shapely.geometry import Polygon, mapping
from shapely.ops import transform as shp_transform
from shapely.validation import make_valid

ROOT = pathlib.Path(__file__).resolve().parents[2]
MAPS = ROOT / "data/regulations/banglore/research/gis/rmp2015-proposed-land-use-maps"
DPI = 144
UTM = Transformer.from_crs(32643, 4326, always_xy=True)

# Sheet → (pdf, page, PD, x of a labelled easting line (pt), its easting,
#          pt per km in x, y of a labelled northing line (pt), its northing, pt per km in y)
GRID = {
    "2.10 Jayanagar map (a)": ("Bengaluru-BDA-RMP-2015-PLU_PD_210-Jayanagar.pdf", 0, "2.10", 803.8, 780000, 566.607, 869.43, 1433000, 566.624),
    "2.10 Jayanagar map (b)": ("Bengaluru-BDA-RMP-2015-PLU_PD_210-Jayanagar.pdf", 1, "2.10", 1118.29, 781000, 566.607, 487.51, 1430000, 566.624),
    "2.11 Banashankari map (a)": ("Bengaluru-BDA-RMP-2015-PLU_PD_211-Banashankari.pdf", 0, "2.11", 911.92, 776000, 566.125, 868.47, 1433000, 566.140),
    "2.11 Banashankari map (b)": ("Bengaluru-BDA-RMP-2015-PLU_PD_211-Banashankari.pdf", 1, "2.11", 826.31, 776000, 566.150, 1079.67, 1429000, 566.180),
    "2.09 Shanti Nagar map (a)": ("Bengaluru-BDA-RMP-2015-PLU_PD_209-Shanti_Nagar.pdf", 0, "2.09", 746.47, 781000, 567.120, 761.31, 1434000, 567.106),
    "2.09 Shanti Nagar map (b)": ("Bengaluru-BDA-RMP-2015-PLU_PD_209-Shanti_Nagar.pdf", 1, "2.09", 565.64, 782000, 567.330, 432.12, 1431000, 567.275),
    "2.07–2.08 Koramangala map (a)": ("Bengaluru-BDA-RMP-2015-PLU_PD_207-208-Unclassified-Koramangala.pdf", 0, "2.07-2.08", 840.18, 784000, 565.180, 1123.2, 1434000, 565.162),
    "2.07–2.08 Koramangala map (b)": ("Bengaluru-BDA-RMP-2015-PLU_PD_207-208-Unclassified-Koramangala.pdf", 1, "2.07-2.08", 1006.34, 787000, 565.492, 1132.59, 1434000, 565.477),
}

# zone code (engine) → (GIS code, legend label, palette colours as rendered: fill, building tone, outline)
PALETTE: dict[str, tuple[str, str, list[tuple[int, int, int]]]] = {
    "R-MAIN": ("R-MAIN", "Residential (Main)", [(255, 255, 153), (255, 255, 204), (206, 206, 155), (250, 255, 150), (252, 255, 202)]),
    "R-MIX": ("R-MIX", "Residential (Mixed)", [(255, 224, 38), (255, 239, 146), (206, 190, 97)]),
    "C-BUSINESS": ("C-BIZ", "Commercial (Business)", [(153, 204, 255), (204, 229, 255), (155, 180, 206)]),
    "C-AXES": ("C-AXES", "Commercial Axes", [(0, 224, 255), (127, 239, 255), (78, 190, 206)]),
    "I-GEN": ("I-GEN", "Industrial", [(163, 102, 179), (209, 178, 217), (160, 129, 168)]),
    "I-HITECH": ("I-HITECH", "High Tech", [(191, 166, 255), (223, 210, 255), (174, 161, 206)]),
    "PSP": ("PSP", "Public / Semi-public", [(224, 0, 0), (239, 127, 127), (190, 78, 78)]),
    "G-PARK": ("G-PARK", "Parks and green spaces", [(163, 240, 36), (209, 247, 145), (160, 198, 96)]),
    "G-LAKE": ("G-LAKE", "Lake / tank", [(224, 255, 255), (204, 255, 255)]),
    "T-TRANS": ("T-TRANS", "Traffic and transportation", [(127, 127, 127), (191, 191, 191)]),
    "U-UTIL": ("U-UTIL", "Public utilities", [(217, 166, 166), (236, 210, 210), (187, 161, 161)]),
    "UNCLASSIFIED": ("UNCLASSIFIED", "Unclassified use", [(217, 217, 217), (236, 236, 236)]),
}
# Grey classes share tones with thin base-map lines: open them harder.
OPEN_PX = {"UNCLASSIFIED": 7, "T-TRANS": 5}
MIN_AREA_M2 = 40.0
CLOSE_PX = 5
ABSORB_PX = 4
MIN_HOLE_M2 = 150.0
SIMPLIFY_M = 0.9


def raster_page(pdf: pathlib.Path, page: int) -> tuple[np.ndarray, list[fitz.Rect], fitz.Rect]:
    doc = fitz.open(pdf)
    for i in reversed(range(len(doc))):
        if i != page:
            doc.delete_page(i)
    p = doc[0]
    p.add_redact_annot(p.rect)
    p.apply_redactions(images=fitz.PDF_REDACT_IMAGE_NONE, graphics=fitz.PDF_REDACT_LINE_ART_REMOVE_IF_TOUCHED, text=fitz.PDF_REDACT_TEXT_REMOVE)
    pix = p.get_pixmap(dpi=DPI, alpha=False)
    img = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, 3).copy()
    strips: list[fitz.Rect] = []
    other: list[fitz.Rect] = []
    for info in p.get_image_info():
        r = fitz.Rect(info["bbox"])
        (strips if info["width"] > 2000 and info["height"] < 200 else other).append(r)
    frame = strips[0]
    for r in strips[1:]:
        frame |= r
    return img, other, frame


def classify(img: np.ndarray) -> np.ndarray:
    key = (img[..., 0].astype(np.int32) << 16) | (img[..., 1].astype(np.int32) << 8) | img[..., 2]
    lab = np.zeros(img.shape[:2], np.uint8)
    for i, (code, (_, _, cols)) in enumerate(PALETTE.items(), start=1):
        m = np.isin(key, [(r << 16) | (g << 8) | b for r, g, b in cols])
        if code in OPEN_PX:
            k = OPEN_PX[code]
            m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, np.ones((k, k), np.uint8)).astype(bool)
        lab[m & (lab == 0)] = i
    return lab


def clean(lab: np.ndarray, img: np.ndarray) -> np.ndarray:
    """Absorb outlines and anti-aliasing into the surrounding zone; keep roads (white) and drains open."""
    n = len(PALETTE) + 1
    rgb = img.astype(np.int16)
    white = (rgb.min(axis=2) >= 245)
    water = (rgb[..., 2] >= 245) & (rgb[..., 0] <= 235) & (rgb[..., 1] >= 225) & (rgb[..., 0] < rgb[..., 2] - 10)
    absorb = (lab == 0) & ~white & ~water
    lab = lab.copy()
    for _ in range(ABSORB_PX):
        if not absorb.any():
            break
        votes = np.stack([cv2.boxFilter((lab == i).astype(np.float32), -1, (3, 3), normalize=False) for i in range(1, n)])
        best = votes.argmax(0).astype(np.uint8) + 1
        take = absorb & (votes.max(0) > 0)
        lab[take] = best[take]
        absorb &= ~take
    votes = np.stack([cv2.boxFilter((lab == i).astype(np.float32), -1, (3, 3), normalize=False) for i in range(n)])
    best = votes.argmax(0).astype(np.uint8)
    strong = votes.max(0) >= 5
    out = lab.copy()
    out[strong] = best[strong]
    # Parcel lines (1–4 px, white or grey) split each zone into plot-sized
    # pieces: close each class across gaps up to CLOSE_PX wide, never over
    # another class. Roads (≥6 m ≈ 7 px) stay open.
    k = np.ones((CLOSE_PX, CLOSE_PX), np.uint8)
    for i in range(1, n):
        grown = cv2.morphologyEx((out == i).astype(np.uint8), cv2.MORPH_CLOSE, k).astype(bool)
        out[grown & (out == 0)] = i
    return out


def polygons(mask: np.ndarray) -> list[Polygon]:
    contours, hier = cv2.findContours(mask.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    if hier is None:
        return []
    out = []
    hier = hier[0]
    for i, c in enumerate(contours):
        if hier[i][3] != -1 or len(c) < 3:
            continue
        holes = []
        j = hier[i][2]
        while j != -1:
            if len(contours[j]) >= 3:
                holes.append(contours[j][:, 0, :].astype(float) + 0.5)
            j = hier[j][0]
        poly = Polygon(c[:, 0, :].astype(float) + 0.5, holes)
        if not poly.is_valid:
            poly = make_valid(poly)
        out.extend(g for g in getattr(poly, "geoms", [poly]) if g.geom_type == "Polygon")
    return out


def digitise(name: str, spec: tuple) -> list[dict]:
    pdf, page, pd, xr, er, sx, yr, nr, sy = spec
    img, other, frame = raster_page(MAPS / pdf, page)
    k = DPI / 72
    mask = np.zeros(img.shape[:2], bool)
    x0, y0, x1, y1 = (int(round(v * k)) for v in (frame.x0, frame.y0, frame.x1, frame.y1))
    mask[y0:y1, x0:x1] = True
    for r in other:  # legend, table, logo, signatures, key map
        mask[int(r.y0 * k) : int(np.ceil(r.y1 * k)), int(r.x0 * k) : int(np.ceil(r.x1 * k))] = False
    lab = clean(classify(img), img)
    lab[~mask] = 0

    def to_ll(x, y, z=None):
        px = (np.asarray(x)) / k
        py = (np.asarray(y)) / k
        e = er + (px - xr) / sx * 1000
        n = nr - (py - yr) / sy * 1000
        return UTM.transform(e, n)

    m_per_px = 1000 / (sx * k)
    feats = []
    for i, (code, (gis, label, _)) in enumerate(PALETTE.items(), start=1):
        for poly in polygons(lab == i):
            if poly.area * m_per_px**2 < MIN_AREA_M2:
                continue
            poly = Polygon(poly.exterior, [h for h in poly.interiors if Polygon(h).area * m_per_px**2 >= MIN_HOLE_M2])
            poly = poly.simplify(SIMPLIFY_M / m_per_px, preserve_topology=True)
            if poly.is_empty:
                continue
            ll = shp_transform(to_ll, poly)
            feats.append({"type": "Feature", "properties": {"zone": code, "gisCode": gis, "label": label, "pd": pd, "sheet": name, "areaM2": round(poly.area * m_per_px**2)}, "geometry": ll})
    return feats


def round_geom(g, nd=6):
    m = mapping(g)

    def r(c):
        return [round(c[0], nd), round(c[1], nd)]

    if m["type"] == "Polygon":
        return {"type": "Polygon", "coordinates": [[r(c) for c in ring] for ring in m["coordinates"]]}
    return {"type": "MultiPolygon", "coordinates": [[[r(c) for c in ring] for ring in poly] for poly in m["coordinates"]]}


def write_coverage(kept: list[dict], path: str) -> None:
    """Outline of the traced area per planning district: zones merged, streets between them filled (±40 m), small specks dropped."""
    from shapely.ops import unary_union

    to_utm = Transformer.from_crs(4326, 32643, always_xy=True)
    feats = []
    for pd in sorted({f["properties"]["pd"] for f in kept}):
        parts = [shp_transform(lambda x, y, z=None: to_utm.transform(x, y), f["geometry"]) for f in kept if f["properties"]["pd"] == pd]
        area = unary_union(parts).buffer(40, join_style=2).buffer(-40, join_style=2)
        polys = [Polygon(g.exterior) for g in getattr(area, "geoms", [area]) if g.geom_type == "Polygon" and g.area > 20_000]
        shape_ = unary_union(polys).simplify(4)
        name = next(n for n in GRID if GRID[n][2] == pd).split(" map")[0]
        feats.append({"type": "Feature", "properties": {"pd": pd, "name": f"PD {name}"}, "geometry": round_geom(shp_transform(lambda x, y, z=None: UTM.transform(x, y), shape_))})
    pathlib.Path(path).write_text(json.dumps({"type": "FeatureCollection", "name": "blr-rmp2015-coverage", "features": feats}, separators=(",", ":")))
    print(f"wrote coverage outline ({len(feats)} districts) to {path}")


# Place names on the sheets are set upright in regular Helvetica; roads are italic, localities and road widths bold.
PLACE_FONT = "Helvetica"
NON_RESIDENTIAL = {"C-BUSINESS", "I-GEN", "I-HITECH", "PSP", "G-PARK", "G-LAKE", "T-TRANS", "U-UTIL", "UNCLASSIFIED"}
OSM_QUERY = """[out:json][timeout:120];
(
  nwr["name"]["amenity"~"^(school|college|university|kindergarten|hospital|clinic|place_of_worship|police|fire_station|post_office|library|bus_station|community_centre|marketplace|townhall|courthouse|theatre|cinema)$"]({bbox});
  nwr["name"]["leisure"~"^(park|playground|stadium|sports_centre|garden)$"]({bbox});
  nwr["name"]["natural"="water"]({bbox});
  nwr["name"]["landuse"~"^(cemetery|religious|military)$"]({bbox});
  nwr["name"]["office"="government"]({bbox});
);
out center tags;"""


def sheet_places(name: str, spec: tuple) -> list[dict]:
    pdf, page, pd, xr, er, sx, yr, nr, sy = spec
    p = fitz.open(MAPS / pdf)[page]
    out = []
    for b in p.get_text("dict")["blocks"]:
        group: list[tuple[str, fitz.Rect]] = []
        for line in b.get("lines", []):
            spans = [s for s in line["spans"] if s["text"].strip()]
            if not spans or not all(s["font"] == PLACE_FONT and 5 < s["size"] < 10 for s in spans) or abs(line["dir"][1]) > 0.05:
                continue
            group.append((" ".join(" ".join(s["text"].split()) for s in spans), fitz.Rect(line["bbox"])))
        if not group:
            continue
        # A label set on two lines comes as one block: join lines that sit directly under each other.
        merged = [list(group[0])]
        for text, r in group[1:]:
            last = merged[-1]
            if 0 <= r.y0 - last[1].y1 < 4 and abs((r.x0 + r.x1) / 2 - (last[1].x0 + last[1].x1) / 2) < 40:
                last[0] = f"{last[0]} {text}"
                last[1] = last[1] | r
            else:
                merged.append([text, r])
        for text, r in merged:
            if not any(c.isalpha() for c in text):
                continue
            cx, cy = (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2
            e = er + (cx - xr) / sx * 1000
            n = nr - (cy - yr) / sy * 1000
            out.append({"name": text, "utm": (e, n), "source": "BDA", "sheet": name, "pd": pd})
    return out


def osm_places(osm_path: str | None, places_path: str, bbox_ll: tuple[float, float, float, float]) -> list[dict]:
    if not osm_path:
        return []
    if osm_path == "fetch":
        import urllib.parse
        import urllib.request

        s, w, n, e = bbox_ll
        q = OSM_QUERY.replace("{bbox}", f"{s:.5f},{w:.5f},{n:.5f},{e:.5f}")
        req = urllib.request.Request("https://overpass-api.de/api/interpreter", data=urllib.parse.urlencode({"data": q}).encode(), headers={"User-Agent": "plot-feasibility-data-script"})
        raw = urllib.request.urlopen(req, timeout=180).read()
        osm_path = str(pathlib.Path(places_path).with_suffix(".osm.json"))
        pathlib.Path(osm_path).write_bytes(raw)
        print(f"saved Overpass snapshot to {osm_path}")
    to_utm = Transformer.from_crs(4326, 32643, always_xy=True)
    out = []
    for el in json.loads(pathlib.Path(osm_path).read_text())["elements"]:
        c = el.get("center") or ({"lon": el["lon"], "lat": el["lat"]} if "lon" in el else None)
        name = el.get("tags", {}).get("name:en") or el.get("tags", {}).get("name")
        if c and name:
            out.append({"name": " ".join(name.split()), "utm": to_utm.transform(c["lon"], c["lat"]), "source": "OSM", "osm": f"{el['type']}/{el['id']}"})
    return out


def write_places(kept: list[dict], path: str, osm_path: str | None) -> None:
    """Named places from the sheets (and OSM where a non-residential zone has none); tags each zone polygon with its names."""
    from shapely.geometry import Point
    from shapely.strtree import STRtree

    to_utm = Transformer.from_crs(4326, 32643, always_xy=True)
    polys = [shp_transform(lambda x, y, z=None: to_utm.transform(x, y), f["geometry"]) for f in kept]
    tree = STRtree(polys)

    def zone_of(e: float, n: float) -> int | None:
        pt = Point(e, n)
        hits = [i for i in tree.query(pt) if polys[i].contains(pt)]
        if hits and kept[hits[0]]["properties"]["zone"] in NON_RESIDENTIAL:
            return hits[0]
        # Sheet labels are often set just beside a small public block, on the street or the homes next to it:
        # attach to a public site, park, depot or utility within 60 m (business and industry only when the label is inside).
        public = {"PSP", "G-PARK", "G-LAKE", "T-TRANS", "U-UTIL"}
        near = [i for i in tree.query(pt.buffer(60)) if kept[i]["properties"]["zone"] in public and polys[i].distance(pt) <= 60]
        if near:
            return min(near, key=lambda i: polys[i].distance(pt))
        if hits:
            return hits[0]
        nearest = tree.nearest(pt)  # label set on a road just outside its block
        return int(nearest) if nearest is not None and polys[int(nearest)].distance(pt) <= 15 else None

    places: list[dict] = []
    for name, spec in GRID.items():
        for pl in sheet_places(name, spec):
            # sheets (a)/(b) overlap: drop a repeat of the same name within 60 m
            if any(q["name"].lower() == pl["name"].lower() and np.hypot(q["utm"][0] - pl["utm"][0], q["utm"][1] - pl["utm"][1]) < 60 for q in places):
                continue
            places.append(pl)
    bda_named = {zone_of(*pl["utm"]) for pl in places}
    lons, lats = zip(*[c for f in kept for c in f["geometry"].exterior.coords])
    for pl in osm_places(osm_path, path, (min(lats), min(lons), max(lats), max(lons))):
        i = zone_of(*pl["utm"])
        if i is None or i in bda_named or kept[i]["properties"]["zone"] not in NON_RESIDENTIAL:
            continue
        if any(q["name"].lower() == pl["name"].lower() and np.hypot(q["utm"][0] - pl["utm"][0], q["utm"][1] - pl["utm"][1]) < 150 for q in places):
            continue
        places.append(pl)
    feats = []
    names_by_zone: dict[int, list[str]] = {}
    for pl in places:
        i = zone_of(*pl["utm"])
        if i is None:
            continue
        names_by_zone.setdefault(i, []).append(pl["name"])
        lon, lat = UTM.transform(*pl["utm"])
        props = {"name": pl["name"], "source": "BDA RMP-2015 sheet" if pl["source"] == "BDA" else "OpenStreetMap", "zone": kept[i]["properties"]["zone"]}
        if pl["source"] == "OSM":
            props["osm"] = pl["osm"]
        else:
            props["sheet"] = pl["sheet"]
        feats.append({"type": "Feature", "properties": props, "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]}})
    # Only non-residential blocks take a place name; a homes block keeps its zone label (its names stay as map points).
    for i, names in names_by_zone.items():
        if kept[i]["properties"]["zone"] in NON_RESIDENTIAL:
            kept[i]["properties"]["places"] = " · ".join(dict.fromkeys(names))
    pathlib.Path(path).write_text(json.dumps({"type": "FeatureCollection", "name": "blr-rmp2015-places", "features": feats}, separators=(",", ":")))
    n_bda = sum(f["properties"]["source"] != "OpenStreetMap" for f in feats)
    print(f"wrote {len(feats)} places ({n_bda} from the BDA sheets, {len(feats) - n_bda} from OSM) to {path}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--only", nargs="*", help="sheet names (default: all)")
    ap.add_argument("--coverage", help="also write the mapped-area outline (one feature per planning district)")
    ap.add_argument("--places", help="also write named places (BDA sheet labels, OSM fallback) and tag zones with them")
    ap.add_argument("--osm", help="OSM fallback names: a saved Overpass JSON (or 'fetch' to query Overpass and save next to --places)")
    args = ap.parse_args()
    from shapely.ops import unary_union
    from shapely.prepared import prep

    # Sheets (a)/(b) of a district overlap at their seam and neighbouring districts
    # can both colour a border strip: the first sheet listed wins, later sheets are
    # cut so a point never falls in two features.
    kept: list[dict] = []
    covered = None
    for name, spec in GRID.items():
        if args.only and name not in args.only:
            continue
        feats = digitise(name, spec)
        cov = prep(covered) if covered is not None else None
        n = 0
        for f in feats:
            g = f["geometry"]
            if cov is not None and cov.intersects(g):
                g = g.difference(covered)
                g = g if g.is_valid else make_valid(g)
            for p in getattr(g, "geoms", [g]):
                if p.geom_type != "Polygon" or p.is_empty or p.area * (111_320**2) * 0.974 < MIN_AREA_M2:
                    continue
                kept.append({**f, "geometry": p})
                n += 1
        sheet_union = unary_union([f["geometry"] for f in feats]).buffer(0)
        covered = sheet_union if covered is None else unary_union([covered, sheet_union])
        print(f"{name}: {len(feats)} traced, {n} kept")
    if args.places:
        write_places(kept, args.places, args.osm)
    out = {
        "type": "FeatureCollection",
        "name": "blr-rmp2015-zones",
        "metadata": {
            "source": "BDA Revised Master Plan 2015, Proposed Land Use Map sheets (1:5 000, UTM 43N), " + ", ".join(sorted({v[0] for v in GRID.values()})),
            "method": "Machine trace: raster rendered without vector overlays, georeferenced on the printed 1 km UTM grid, classified by legend palette, polygonised. Not human-verified.",
            "generated": dt.date.today().isoformat(),
            # Plot matching ignores an unmapped strip this wide along the plot edge (traced boundaries are approximate).
            "edgeToleranceM": 0.5,
            "generator": "scripts/data/digitise-rmp2015.py",
            "sha256": {v[0]: hashlib.sha256((MAPS / v[0]).read_bytes()).hexdigest() for v in GRID.values()},
        },
        "features": [{**f, "geometry": round_geom(f["geometry"])} for f in kept],
    }
    pathlib.Path(args.out).write_text(json.dumps(out, separators=(",", ":")))
    if args.coverage:
        write_coverage(kept, args.coverage)
    print(f"wrote {len(kept)} features to {args.out}")


if __name__ == "__main__":
    main()
