import type { APIContext } from 'astro';

export interface AdpVehicle {
  id: string;
  route: string;
  direction: string | number | null;
  lat: number;
  lng: number;
  bearing: number | null;
  speed_raw: number | null;
  gps_ts: number | null;
  trip_id: string | null;
}

type SourceKey = 'stcp.live' | 'stcp.pt';

interface DailyVehicleRecord {
  id: string;
  route: string;
  gps_ts: number | null;
  first_seen: number;
  last_seen: number;
}

interface CacheEntry {
  vehicles: AdpVehicle[];
  fetchedAt: number | null;
  error: string | null;
  failures: number;
  inFlight: Promise<void> | null;
  dailyDate: string;
  dailyMap: Map<string, DailyVehicleRecord>;
}

const MIN_INTERVAL_MS = 5_000;
const STALE_AFTER_S = 30;
const FETCH_TIMEOUT_MS = 10_000;
const USER_AGENT = 'autocarrosdebraga-adp/0.1 (+https://autocarrosdebraga.pt/adp)';

function num(x: unknown): number | null {
  if (x === null || x === undefined || x === '') return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
}

function adaptStcpLive(payload: unknown): AdpVehicle[] {
  if (!Array.isArray(payload)) {
    throw new Error('Resposta inesperada de stcp.live: esperava uma lista');
  }
  const out: AdpVehicle[] = [];
  for (const v of payload) {
    if (!v || typeof v !== 'object') continue;
    const item = v as Record<string, unknown>;
    const lat = num(item.lat);
    const lng = num(item.lng);
    if (lat === null || lng === null) continue;
    out.push({
      id: String(item.id ?? ''),
      route: String(item.routeShortName || item.routeId || ''),
      direction: (item.directionId as string | number | null) ?? null,
      lat,
      lng,
      bearing: num(item.bearing),
      speed_raw: num(item.speed),
      gps_ts: num(item.timestamp),
      trip_id: item.tripId != null ? String(item.tripId) : null,
    });
  }
  return out;
}

function adaptStcpPt(payload: unknown): AdpVehicle[] {
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as Record<string, unknown>).vehicles)) {
    throw new Error("Resposta inesperada de stcp.pt: falta o campo 'vehicles'");
  }
  const out: AdpVehicle[] = [];
  for (const v of (payload as { vehicles: unknown[] }).vehicles) {
    if (!v || typeof v !== 'object') continue;
    const item = v as Record<string, unknown>;
    const lat = num(item.latitude);
    const lng = num(item.longitude);
    if (lat === null || lng === null) continue;
    const vehicleId = item.vehicle_id != null ? String(item.vehicle_id) : '';
    out.push({
      id: vehicleId,
      route: String(item.route_id || ''),
      direction: (item.direction_id as string | number | null) ?? null,
      lat,
      lng,
      bearing: num(item.bearing),
      speed_raw: null,
      gps_ts: num(item.timestamp),
      trip_id: vehicleId || null,
    });
  }
  return out;
}

const SOURCES: Record<SourceKey, { url: string; adapt: (payload: unknown) => AdpVehicle[] }> = {
  'stcp.live': {
    url: 'https://stcp.live/api/vehicles',
    adapt: adaptStcpLive,
  },
  'stcp.pt': {
    url: 'https://stcp.pt/api/network/vehicles',
    adapt: adaptStcpPt,
  },
};

function getLisbonServiceDate(): string {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Lisbon' }));
  if (d.getHours() < 3) d.setDate(d.getDate() - 1);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const sourceCaches: Record<SourceKey, CacheEntry> = {
  'stcp.live': {
    vehicles: [], fetchedAt: null, error: null, failures: 0, inFlight: null,
    dailyDate: getLisbonServiceDate(), dailyMap: new Map(),
  },
  'stcp.pt': {
    vehicles: [], fetchedAt: null, error: null, failures: 0, inFlight: null,
    dailyDate: getLisbonServiceDate(), dailyMap: new Map(),
  },
};

async function refreshSource(source: SourceKey): Promise<void> {
  const entry = sourceCaches[source];
  if (entry.inFlight) {
    return entry.inFlight;
  }

  const { url, adapt } = SOURCES[source];
  entry.inFlight = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const payload = await res.json();
      const adapted = adapt(payload);
      entry.vehicles = adapted;
      entry.fetchedAt = Date.now();
      entry.error = null;
      entry.failures = 0;

      const serviceDate = getLisbonServiceDate();
      if (entry.dailyDate !== serviceDate) {
        entry.dailyDate = serviceDate;
        entry.dailyMap.clear();
      }
      const nowSec = entry.fetchedAt / 1000;
      for (const v of adapted) {
        if (!v.id) continue;
        const key = `${v.route || 'sem-linha'}::${v.id}`;
        const prev = entry.dailyMap.get(key);
        entry.dailyMap.set(key, {
          id: v.id,
          route: v.route || 'sem-linha',
          gps_ts: v.gps_ts,
          first_seen: prev?.first_seen ?? nowSec,
          last_seen: nowSec,
        });
      }
    } catch (err) {
      entry.failures += 1;
      entry.error = err instanceof Error ? err.message : String(err);
    } finally {
      clearTimeout(timer);
      entry.inFlight = null;
    }
  })();

  return entry.inFlight;
}

export async function GET({ url }: APIContext) {
  const sourceParam = url.searchParams.get('source');
  const source: SourceKey = sourceParam === 'stcp.pt' ? 'stcp.pt' : 'stcp.live';
  const entry = sourceCaches[source];

  const nowMs = Date.now();
  const isCacheFresh = entry.fetchedAt !== null && nowMs - entry.fetchedAt < MIN_INTERVAL_MS;

  if (!isCacheFresh) {
    await refreshSource(source);
  }

  const serverTime = Date.now() / 1000;
  const ageS = entry.fetchedAt === null ? null : Math.round((Date.now() - entry.fetchedAt) / 100) / 10;
  const stale = entry.fetchedAt === null || ageS === null || ageS > STALE_AFTER_S;

  const routeParams = url.searchParams.getAll('route');
  const wanted = new Set(
    routeParams.flatMap((val) => val.split(',')).filter(Boolean),
  );

  const vehicles = wanted.size > 0
    ? entry.vehicles.filter((v) => wanted.has(v.route))
    : entry.vehicles;

  const daily = Array.from(entry.dailyMap.values());

  return new Response(
    JSON.stringify({
      source,
      service_date: entry.dailyDate,
      server_time: serverTime,
      age_s: ageS,
      stale,
      error: entry.error,
      failures: entry.failures,
      count: vehicles.length,
      vehicles,
      daily,
    }),
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=5, stale-while-revalidate=25',
      },
    },
  );
}
