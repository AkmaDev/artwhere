import { parseJsonLdEvents, type WebEvent } from "../../lib/jsonld-events";
import { categoriesFromText, zoneOf, type WebSource } from "../../lib/web-event-rules";
import { fmtHourRange, isHttpUrl, normText } from "../normalize";
import type { CityConfig, Connector, NormalizedEvent } from "../types";

// Sites qui publient leurs événements en données structurées (JSON-LD schema.org).
// Ajouter un site ou un pays : ajouter une ligne ici, aucun code spécifique.
const SOURCES: WebSource[] = [
  {
    id: "azan",
    country: "BJ",
    lists: ["https://azan.live/events?page=1", "https://azan.live/events", "https://azan.live/"],
    link: /\/events\/[a-z0-9-]+/g,
    defaultZone: "cotonou-bj",
    zones: { "parakou-bj": /\bparakou\b/ },
    foreign: /\b(abidjan|lome|lagos|dakar|ouagadougou|accra|niamey|paris)\b/,
  },
];

const UA = "Artwhere/0.1 (https://artwhere.vercel.app; collecte d'evenements)";
const MAX_PAGES = 60;
const PAUSE_MS = 500;
const DEFAULT_HOURS = 4; // Sans heure de fin publiée : sert seulement à retirer l'événement une fois passé.

async function get(url: string): Promise<string | null> {
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
  return res?.ok ? res.text() : null;
}

function toNormalized(s: WebSource, city: CityConfig, e: WebEvent, url: string): NormalizedEvent | "no-category" {
  const categories = categoriesFromText(normText(`${e.name} ${e.description ?? ""}`));
  if (!categories.length) return "no-category";
  const endAt = e.endDate && e.endDate > e.startDate ? e.endDate : new Date(new Date(e.startDate).getTime() + DEFAULT_HOURS * 3600e3).toISOString();
  const prices = !e.currency || e.currency === city.currency ? e.prices : [];
  // « Cotonou » seul n'est pas un lieu : la ville n'est pas présentée comme un nom de salle.
  const venueName = e.locationName && normText(e.locationName) !== normText(city.name) ? e.locationName : null;
  const address = [e.street, e.locality].filter((x, i, a) => x && a.indexOf(x) === i && x !== venueName).join(", ");
  return {
    source: s.id,
    kind: "event",
    sourceId: url,
    sourceUrl: url,
    raw: { ...e, description: null },
    title: e.name,
    description: null, // Le texte reste celui de la source, consultable sur sa page.
    imageUrl: isHttpUrl(e.image) ? e.image : null,
    categories,
    occurrences: [[e.startDate, endAt]],
    startAt: e.startDate,
    endAt,
    allDay: false,
    hoursText: fmtHourRange(e.startDate, e.startDate, city.timezone),
    durationText: null,
    venueName,
    address: address || null,
    lat: e.lat,
    lng: e.lng,
    city: city.slug,
    country: city.country,
    priceMin: prices.length ? Math.min(...prices) : null,
    priceMax: prices.length ? Math.max(...prices) : null,
    status: e.cancelled ? "cancelled" : e.soldOut ? "full" : "available",
    ticketUrl: url,
    officialUrl: url,
    lang: "fr",
  };
}

function connector(s: WebSource): Connector {
  return {
    id: s.id,
    async fetch(city, log) {
      if (city.country !== s.country) return null;
      const pages = await Promise.all(s.lists.map(get));
      const found = pages.flatMap((p) => (p ? [...p.matchAll(s.link)].map((m) => m[0]) : []));
      const paths = [...new Set(found)].slice(0, MAX_PAGES);
      if (!paths.length) {
        log(`${s.id} : aucune fiche trouvée`);
        return null; // Rien n'est retiré si les listes n'ont pas pu être lues.
      }
      const origin = new URL(s.lists[0]).origin;
      const out: NormalizedEvent[] = [];
      const skipped = { nodata: 0, past: 0, otherZone: 0, noCategory: 0 };
      for (const path of paths) {
        await new Promise((r) => setTimeout(r, PAUSE_MS));
        const url = origin + path;
        const html = await get(url);
        const e = html ? parseJsonLdEvents(html)[0] : undefined;
        if (!e) {
          skipped.nodata++;
          continue;
        }
        if (new Date(e.endDate ?? e.startDate).getTime() + DEFAULT_HOURS * 3600e3 < Date.now()) {
          skipped.past++;
          continue;
        }
        if (zoneOf(normText(`${e.name} ${e.locationName ?? ""} ${e.locality ?? ""}`), s) !== city.slug) {
          skipped.otherZone++;
          continue;
        }
        const n = toNormalized(s, city, e, url);
        if (n === "no-category") {
          skipped.noCategory++;
          log(`écarté, sans catégorie reconnue : ${e.name}`);
          continue;
        }
        out.push(n);
      }
      log(`${paths.length} fiches lues, ${out.length} retenues, écartées : ${JSON.stringify(skipped)}`);
      return out;
    },
  };
}

export const WEB_CONNECTORS: Connector[] = SOURCES.map(connector);
