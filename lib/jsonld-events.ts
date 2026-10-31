// Lecture des données structurées schema.org `Event` publiées dans les pages web (JSON-LD).
// Standard du web : le même lecteur sert pour n'importe quel site qui les publie.

export interface WebEvent {
  name: string;
  /** Texte de la page, utilisé pour classer l'événement ; jamais recopié dans l'appli. */
  description: string | null;
  url: string | null;
  startDate: string;
  endDate: string | null;
  image: string | null;
  locationName: string | null;
  locality: string | null;
  street: string | null;
  lat: number | null;
  lng: number | null;
  cancelled: boolean;
  soldOut: boolean;
  prices: number[];
  currency: string | null;
}

type Json = Record<string, unknown>;

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null ? [] : [v]);
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

function isEventType(t: unknown): boolean {
  return list(t).some((x) => typeof x === "string" && /Event$/.test(x));
}

/** Date complète avec heure : une date seule ou illisible ne suffit pas à placer un événement. */
function fullDate(v: unknown): string | null {
  const s = text(v);
  if (!s || !/T\d{2}:\d{2}/.test(s) || Number.isNaN(new Date(s).getTime())) return null;
  return new Date(s).toISOString();
}

function toEvent(o: Json): WebEvent | null {
  const name = text(o.name);
  const startDate = fullDate(o.startDate);
  if (!name || !startDate) return null;
  const place = list(o.location).find(isObject);
  const address = isObject(place?.address) ? place.address : null;
  const geo = isObject(place?.geo) ? place.geo : null;
  const lat = Number(geo?.latitude);
  const lng = Number(geo?.longitude);
  const offers = list(o.offers).filter(isObject);
  const prices = offers.flatMap((f) => [f.price, f.lowPrice, f.highPrice]).map((p) => (p == null || p === "" ? NaN : Number(p))).filter(Number.isFinite);
  const image = list(o.image).map((i) => (isObject(i) ? i.url : i)).map(text).find(Boolean) ?? null;
  return {
    name,
    description: text(o.description),
    url: text(o.url),
    startDate,
    endDate: fullDate(o.endDate),
    image,
    locationName: text(place?.name),
    locality: text(address?.addressLocality),
    street: text(address?.streetAddress),
    lat: geo && Number.isFinite(lat) ? lat : null,
    lng: geo && Number.isFinite(lng) ? lng : null,
    cancelled: /EventCancelled$/.test(text(o.eventStatus) ?? ""),
    soldOut: offers.length > 0 && offers.every((f) => /SoldOut$/.test(text(f.availability) ?? "")),
    prices,
    currency: offers.map((f) => text(f.priceCurrency)).find(Boolean) ?? null,
  };
}

/** Tous les événements valides d'une page HTML (blocs JSON-LD, listes et `@graph` compris). */
export function parseJsonLdEvents(html: string): WebEvent[] {
  const out: WebEvent[] = [];
  for (const [, body] of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try {
      data = JSON.parse(body);
    } catch {
      continue;
    }
    const nodes = list(data).flatMap((d) => (isObject(d) && Array.isArray(d["@graph"]) ? d["@graph"] : [d]));
    for (const n of nodes) {
      if (!isObject(n) || !isEventType(n["@type"])) continue;
      const e = toEvent(n);
      if (e) out.push(e);
    }
  }
  return out;
}
