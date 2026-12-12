# Bengaluru building regulations: research data and rule set

As of 2026-12-12. Scope: the Local Planning Area of Bengaluru and Greater Bengaluru (RMP-2015 zoning regulations as amended), the five GBA City Corporations' bye-laws, the Fire Force Act and AAI limits.

## Layout

| Path | Contents |
|---|---|
| `rules/far-coverage.json` | FAR and ground coverage by zone (R-MAIN, R-MIX, C-CENTRAL, C-BUSINESS, Mutation Corridor, I-GEN), road-width measurement, FAR exclusions, ring bonus, road-widening 2× FAR |
| `rules/setbacks.json` | Table 8 / Table 9 selection logic and values, measurement, structures allowed in setbacks, projections, distance between buildings, road-widening relaxation |
| `rules/height.json` | Height definition, stilt exclusion, plot ≤250 m² cap, R-MAIN road <9 m cap, airport rule, MLCP |
| `rules/high-rise-fire.json` | High-rise threshold chain, fire NOC chain, fire driveway, earthquake design, lifts |
| `rules/premium-far-tdr-tod.json` | Premium FAR Table 27 (2026), withdrawn impact-zone FAR and Chapter 10 TDR, metro 150 m FAR 4, TOD policy status |
| `rules/parking-basement.json` | Table 23 parking, parking location, basement limits and setbacks, car lifts, ramps |
| `rules/buffers-plots-use.json` | Nala and lake buffers, subdivision, amalgamation, apartments in R-MAIN, commercial uses in residential zones |
| `rules/bye-law-deviations.json` | GBA corporations' May 2026 bye-law amendments (condonable deviations; not design allowances) |
| `amendment-chain.json` | Chronological chain of every instrument with status |
| `conflicts.json` | Unresolved regulatory conflicts and the value the engine should use |
| `manual-review.json` | Items needing a human check |
| `sources.json` | Every source document: notification no., dates, status, jurisdiction, URL, local file, sha256 |
| `research/sources/` | 54 PDFs (53 documents plus an alternate scan of the Jan 2026 amendment) |
| `research/text/` | Extracted text (PDF text layer, or on-device OCR for scans) |
| `research/gis/` | GIS layers and map PDFs; see `research/gis/gis-manifest.json` |
| `research/manifest.json` | Full source manifest (superset of `sources.json`) |

Each rule records: `status`, `verification` (verified-text / verified-ocr / verified-visual / not-extracted), `params`, and `sources[]` with `doc` (id in `sources.json`), `instrument`, `clause`, `page` (PDF page of the stored file), `notified`, `effective` and a verbatim `quote`. Superseded versions are listed in `supersedes`. No value was taken from search snippets or summaries; values not found in an instrument are `null` or listed as gaps.

## 1. Downloaded documents (`research/sources`)

Zoning (RMP-2015) chain, all from the Karnataka Gazette (mirror: egazette.servantsofknowledge.in) or the bylaws-india registry (hash-checked):
- RMP-2015 Zoning Regulations, G.O. UDD 540 BEM AA SE 2004, 22.06.2007 (base)
- UDD 93 MNJ 2008, 02.03.2009 (metro FAR 4) · UDD 105 MNJ 2008, 20.03.2015 (uses) · UDD 112 MNJ 2015, 29.09.2018 (impact-zone PFAR, withdrawn) · UDD 255 MNJ 2018, 19.06.2019
- Premium FAR UDD 78 MNJ 2024(E): draft 04.01.2025, final 21.02.2025 (withdrawn), final 02.04.2025, draft 29.12.2025, final 05.02.2026, corrigendum 18.02.2026
- UDD 31 MNJ 2022(E): draft 12.06.2025, final 01.08.2025 · UDD 27 MNJ 2024(E) 16.07.2025 (buffers) · UDD 468 MNJ 2025(E): draft 01.09.2025, final 15.10.2025 (nala buffers)
- UDD 235 MNJ 2025(E): draft 11.11.2025, final 05.01.2026 (setbacks) · UDD 193 MNJ 2026(E), 21.04.2026 (TDR and impact-zone PFAR withdrawn)
- UDD 338 MNJ 2026(E): draft 04.06.2026, final 17.10.2026 · UDD 13 TTP 2024(E) draft 03.11.2026 (high-rise 24 m, proposed)
- Not applicable / proposed, kept for reference: UDD 559 BMR 2025 draft (uniform BMR ZR), UDD 17 TTP 2025 (outside BMR), RMP PD index map, BBMP Kannada compilation (not read)

Bye-laws: BMP Building Bye-laws 2003; drafts (01.04.2026) and finals (14.05.2026) for all five City Corporations; Model Building Bye-laws 2017 (model); BIS Standardized Development & Building Regulations 2023 (proposed).

Other: Greater Bengaluru Governance Act 2024; KPA (Amendment) Rules 2021 and draft 2024 (Premium FAR); High Court WA 1983/2025 judgment of 15.06.2026; Karnataka Fire Force Act 1964 (2023 India Code copy), Amendment Acts 2023 and 2025; KTCDA (Amendment) Bill 2025 and Act (18.02.2026); G.O. UDD 200 MNU 2025 (khata); AAI CCZM Bangalore, NOCAS guidelines, EGM08 datum list.

## 2. Extracted rules

Listed in the table above (58 rule entries, counting zone tables, across 8 files). Key verified values:
- Setbacks: Table 8 (2026, by plot area: ≤60 / 60–150 / 150–250 / 250–4000 / >4000 m²) for height ≤12 m excluding stilt; Table 9 (2025) 5–16 m all round for >12 m.
- FAR/coverage: Tables 10, 12, 13, 14, 15 (plot cap 10,000 m²), 16 (2026).
- Premium FAR (05.02.2026): up to 0.60× base FAR for roads ≥9 m with TDR; premium alone: nil (9–12 m), 0.40× (≥12 m); cap 60% of regular FAR.
- High-rise and fire NOC: 21 m (Oct 2026; Fire Force Act 2023). Proposed 24 m draft is recorded but not applied.
- Metro: FAR 4 within 150 m of station boundary, subject to BMRCL confirmation.
- Buffers: nala 15/10/5 m; lakes 0–30 m by tank area (KTCDA Act 2025).

## 3. GIS datasets (`research/gis`)

- `gba-wfs/` (official GBA GeoServer): GBA boundary, 5 corporations, 10 zones, 369 wards, metro stations (189) and lines (9), suburban rail stations (65) and lines (5).
- `bylaws-india/` (CC BY 4.0, attribution "Bylaw One", https://bylaws-india.vercel.app): RMP-2015 land-use zone polygons for PD 2.10 Jayanagar and PD 2.11 Banashankari (1,276 polygons), derived overlays, planning-district outline, document registry. **Do not use the zone polygons**: checked against the BDA sheets and OpenStreetMap they are displaced (the sheets' raster strips appear to have been stacked out of order), e.g. the Jayanagar 4th Block commercial area around the shopping complex comes out as Residential (Main). The app no longer uses them.
- `rmp2015-proposed-land-use-maps/`: 49 RMP-2015 Proposed Land Use map PDFs for all planning districts (OpenCity CDN). These are maps, not vector data.

### Zone layer used by the app (`public/data/blr-rmp2015-zones.geojson`)

Traced by `scripts/data/digitise-rmp2015.py` from eight BDA sheets: PD 2.07–2.08 Koramangala (a, b), 2.09 Shanti Nagar (a, b), 2.10 Jayanagar (a, b), 2.11 Banashankari (a, b). 2,142 polygons; properties `zone` (engine code), `gisCode`, `label`, `pd`, `sheet`, `areaM2`.

- Method: vector roads, labels and overlays are removed and the raster alone is rendered at 0.88 m/pixel; each sheet is georeferenced on its printed 1 km UTM 43N grid (crosshairs read from the PDF vectors, lattice residuals ≤0.1 pt ≈ 0.2 m); pixels are classed by the map's own palette; outlines and minor streets are absorbed into the surrounding zone (main roads stay as gaps); polygons are simplified to ~1 m.
- Checks: OpenStreetMap road centrelines fall on the sheets' roads within a few metres on all four districts. Traced areas against each sheet's printed "Proposed Land Use Analysis": most zones within 0–15 % (e.g. PD 2.10 public/semi-public 1.02, parks 1.03, commercial axes 1.03; PD 2.07–2.08 unclassified 1.00; PD 2.09 parks 1.08), slightly over because minor streets are counted in the zone. Known gaps: PD 2.09 Residential (Main) 0.69 vs Mixed 1.25; public utilities under-traced on two sheets (different tone); PD 2.11's table is an image and was not compared.
- Not traced: Mutation Corridors (drawn as dashed vector lines along roads, not areas), Commercial (Central) (none on these sheets), TPS/heritage/airport perimeters.
- Where sheets overlap the first one listed in the script wins.
- Status: machine trace, not human-verified. Boundaries can be a few metres out; always confirm a plot on the BDA sheet.
- `aai/CCZM_BANGALORE.pdf`: AAI Colour Coded Zoning Map (PDF).
- Available but not downloaded: GBA `roadhistory:plots` parcels (>1M; query by bounding box) and `roadhistory:centerline` (92,418 features, no width attribute).

## 4. Inaccessible documents (exact URLs)

- OpenCity PDF you supplied (Cloudflare 403, no archive copy): https://data.opencity.in/dataset/3ba2ed19-5d9a-4c1a-999c-f48f7574684d/resource/dc23b4ae-e020-4499-b18d-8e4ed2f86a24/download/35d71c70-13b7-457d-a123-5a84987f67a6.pdf
- July 2025 amendment "UDD 85 MNJ 2025" (Cloudflare 403; not found in the gazette archive): https://data.opencity.in/dataset/31a482fe-4ffd-4929-a61d-2fdcca90be91/resource/3f2685b8-5e27-44e5-9222-8f6dbff9445f/download/d7b00660-a3bc-49cf-b35a-3d70283ace0a.pdf
- OpenCity RMP-2015 KML/KMZ land-use files (Cloudflare): https://data.opencity.in/dataset/bda-revised-master-plan-2015
- BBMP RMP compilation (AccessDenied): https://data-opencity.sgp1.cdn.digitaloceanspaces.com/Documents/Recent/BBMP-RevisedMasterPlan2015.pdf
- RMP-2015 web map (Firebase quota exceeded): https://rmp-2015.web.app
- Karnataka Fire Force Act consolidated after 2023 (India Code upload server times out): https://upload.indiacode.nic.in
- Not found anywhere online: Karnataka TCP (Benefit of Development Right) Rules 2016; Karnataka Fire Force Rules; Bengaluru TOD policy (2022) gazette text; HAL/Yelahanka defence aerodrome height data; UDD 515 MNJ 2025(E) (GBA LPA declaration).
- NBC 2016 Part 4: BIS copyright; not stored.

The OpenCity files can probably be downloaded in a normal browser (they are behind a bot check). If you download them, drop them in `research/sources/` and they can be checked against these rules.

## 5. Unresolved conflicts

See `conflicts.json`: high-rise threshold (21 m now, 24 m proposed); Premium FAR "nil" on 9–12 m roads vs the court's summary; Premium FAR eligibility at exactly 9.0 m; BBMP 2003 bye-law tables vs RMP; coverage caps not applied to plots ≤4000 m²; fire tender load 18 t vs 45 t; conditions on metro FAR 4.

## 6. Needs manual verification

See `manual-review.json` (20 items), notably: Table 23 multi-dwelling parking; Premium FAR column 3; coverage Note 4; stilt 15 m basis; basement setbacks for plots >4000 m²; ring boundaries (no GIS); airport elevations (read per site from NOCAS); zone polygons only for PD 2.07–2.11, machine-traced.
