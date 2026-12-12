import { env } from '../config/env';
import { AppError } from '../lib/errors';

/**
 * Distância e tempo entre dois endereços/CEPs usando serviços gratuitos e sem chave:
 *  - CEP → BrasilAPI (coordenadas quando disponíveis)
 *  - endereço → Nominatim (OpenStreetMap)
 *  - rota → OSRM (demo público; sem SLA — para produção pesada, use instância própria via ROUTING_URL)
 * O Google Maps exige chave e cobrança, por isso não é usado.
 */
export interface Place { label: string; lat: number; lon: number }
export interface RouteResult { origin: Place; destination: Place; km: number; minutes: number }

const UA = 'PilotoHub/0.1 (calculo de rota)'; // identificação genérica exigida pelo Nominatim
const TIMEOUT = 9000;
const cache = new Map<string, { at: number; place: Place }>();
const TTL = 24 * 60 * 60 * 1000;

export const isCep = (s: string) => /^\d{5}-?\d{3}$/.test(s.trim());

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function nominatimSearch(q: string, limit: number): Promise<Place[]> {
  const url = `${env.GEOCODER_URL}/search?format=jsonv2&limit=${limit}&countrycodes=br&q=${encodeURIComponent(q)}`;
  const r = (await getJson(url)) as { lat: string; lon: string; display_name: string }[];
  return r.map((x) => ({ label: x.display_name, lat: Number(x.lat), lon: Number(x.lon) })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
}
const nominatim = async (q: string): Promise<Place | null> => (await nominatimSearch(q, 1))[0] ?? null;

/** Consulta na internet e devolve até 5 endereços possíveis para o motorista conferir e escolher. */
export async function lookupAddress(input: string): Promise<Place[]> {
  const q = input.trim();
  try {
    if (isCep(q)) return [await geocode(q)];
    const items = await nominatimSearch(q, 5);
    if (!items.length) throw new AppError(422, 'ADDRESS_NOT_FOUND', `Não encontrei “${q}”. Inclua rua, número e cidade, ou informe o CEP.`);
    return items;
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError(502, 'GEOCODER_UNAVAILABLE', 'Serviço de endereços indisponível no momento. Tente novamente ou informe km e tempo manualmente.');
  }
}

export async function geocode(input: string): Promise<Place> {
  const q = input.trim();
  const key = q.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.place;

  let place: Place | null = null;
  try {
    if (isCep(q)) {
      const cep = q.replace(/\D/g, '');
      const r = (await getJson(`${env.CEP_URL}/api/cep/v2/${cep}`)) as {
        street?: string; neighborhood?: string; city?: string; state?: string;
        location?: { coordinates?: { latitude?: string | number; longitude?: string | number } };
      };
      const label = [r.street, r.neighborhood, [r.city, r.state].filter(Boolean).join(' - ')].filter(Boolean).join(', ') + ` (CEP ${cep.slice(0, 5)}-${cep.slice(5)})`;
      const lat = Number(r.location?.coordinates?.latitude);
      const lon = Number(r.location?.coordinates?.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lon) && lat !== 0) place = { label, lat, lon };
      else place = await nominatim([r.street, r.neighborhood, r.city, r.state, 'Brasil'].filter(Boolean).join(', '));
      if (place) place.label = label;
    } else {
      place = await nominatim(q);
    }
  } catch {
    throw new AppError(502, 'GEOCODER_UNAVAILABLE', 'Serviço de endereços indisponível no momento. Tente novamente ou informe km e tempo manualmente.');
  }
  if (!place) throw new AppError(422, 'ADDRESS_NOT_FOUND', `Não encontrei o endereço/CEP “${q}”. Inclua rua, número e cidade.`);
  cache.set(key, { at: Date.now(), place });
  return place;
}

/** Rota de carro entre dois pontos já localizados (OSRM). */
export async function routeOsrm(origin: Place, destination: Place): Promise<RouteResult> {
  try {
    const url = `${env.ROUTING_URL}/route/v1/driving/${origin.lon},${origin.lat};${destination.lon},${destination.lat}?overview=false`;
    const r = (await getJson(url)) as { code: string; routes?: { distance: number; duration: number }[] };
    const best = r.routes?.[0];
    if (r.code !== 'Ok' || !best) throw new Error('sem rota');
    return { origin, destination, km: Math.round((best.distance / 1000) * 10) / 10, minutes: Math.max(1, Math.round(best.duration / 60)) };
  } catch {
    throw new AppError(502, 'ROUTING_UNAVAILABLE', 'Não consegui calcular a rota agora. Tente novamente ou informe km e tempo manualmente.');
  }
}

/** Origem e destino podem ser texto (endereço/CEP, localizado na hora) ou um ponto já conhecido (local salvo). */
export async function routeBetween(origin: string | Place, destination: string | Place): Promise<RouteResult> {
  const o = typeof origin === 'string' ? await geocode(origin) : origin;
  // Nominatim pede no máximo 1 requisição/segundo: só espera quando os dois precisam ser localizados na rede
  if (typeof origin === 'string' && typeof destination === 'string') await new Promise((r) => setTimeout(r, process.env.VITEST ? 0 : 1100));
  const d = typeof destination === 'string' ? await geocode(destination) : destination;
  return routeOsrm(o, d);
}
