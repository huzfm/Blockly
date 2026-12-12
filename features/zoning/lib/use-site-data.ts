"use client";

import { useEffect, useState } from "react";
import { CITIES, type CityId } from "@/features/regulations/engine/city";
import { loadStations, type Station } from "@/features/site-context/lib/stations";
import { buildZoneIndex, type ZoneCollection, type ZoneIndex } from "./zone-index";

export interface SiteData {
  zones: ZoneCollection;
  zoneIndex: ZoneIndex;
  stations: Station[];
}

type State = { status: "loading" } | { status: "ready"; data: SiteData } | { status: "error"; error: string };

// Module-level cache: each city's zoning file is fetched and indexed once per page load.
const pending = new Map<CityId, Promise<SiteData>>();

async function load(city: CityId): Promise<SiteData> {
  const urls = CITIES[city].data;
  const [zRes, stations] = await Promise.all([fetch(urls.zoning), loadStations(city)]);
  if (!zRes.ok) throw new Error(`Zoning data failed to load (${zRes.status})`);
  const zones = (await zRes.json()) as ZoneCollection;
  return { zones, zoneIndex: buildZoneIndex(zones), stations };
}

export function useSiteData(city: CityId): State {
  const [state, setState] = useState<{ city: CityId; state: State }>({ city, state: { status: "loading" } });
  useEffect(() => {
    let alive = true;
    let p = pending.get(city);
    if (!p) {
      p = load(city);
      pending.set(city, p);
    }
    p.then(
      (data) => alive && setState({ city, state: { status: "ready", data } }),
      (err: Error) => {
        pending.delete(city); // allow a retry on next mount
        if (alive) setState({ city, state: { status: "error", error: err.message } });
      },
    );
    return () => {
      alive = false;
    };
  }, [city]);
  // Never hand out the previous city's data while the new one loads.
  return state.city === city ? state.state : { status: "loading" };
}
