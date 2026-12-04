import { zonedDateTime } from "../../lib/dates";
import { categoriesFromText } from "../../lib/web-event-rules";
import { apifyAllowed, apifyDue, apifyMarkRead, runActor } from "../apify";
import { db } from "../env";
import { fmtHourRange, isHttpUrl, normText } from "../normalize";
import type { CityConfig, Connector, NormalizedEvent } from "../types";

// Eventbrite via Apify (parseforge/eventbrite-scraper), une fois par jour et par zone.
// Accord de M. Codjo (04/12/2026) : collecte malgré les conditions d'Eventbrite, via les serveurs d'Apify.
const ACTOR = "parseforge/eventbrite-scraper";
const CATEGORIES = ["music", "performing-and-visual-arts", "film-and-media"];
const MAX_PER_CATEGORY = 40;
const DEFAULT_HOURS = 3;

export interface EventbriteItem {
  title?: string | null;
  url?: string | null;
  summary?: string | null;
  imageUrl?: string | null;
  startDateTime?: string | null;
  endDateTime?: string | null;
  timezone?: string | null;
  isOnline?: boolean | null;
  isSoldOut?: boolean | null;
  status?: string | null;
  category?: string | null;
  subcategory?: string | null;
  format?: string | null;
  venue?: { name?: string | null; streetAddress?: string | null; city?: string | null; postalCode?: string | null; latitude?: string | number | null; longitude?: string | number | null } | null;
  pricing?: { isFree?: boolean | null; currency?: string | null; minPrice?: number | null; maxPrice?: number | null } | null;
}

/** Ville Eventbrite (« benin--cotonou ») d'une zone artwhere. */
export function eventbriteCity(city: Pick<CityConfig, "name" | "country">): string {
  const slug = (s: string) => normText(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const country = new Intl.DisplayNames(["en"], { type: "region" }).of(city.country) ?? city.country;
  return `${slug(country)}--${slug(city.name.replace(/\s*\(.*\)$/, ""))}`;
}

const num = (v: unknown) => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Number(v));

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Un résultat Eventbrite -> événement artwhere, ou la raison de l'écart. */
export function eventbriteToEvent(e: EventbriteItem, city: CityConfig, now = Date.now()): NormalizedEvent | string {
  if (!e.title || !e.url || !e.startDateTime || !/T\d{2}:\d{2}/.test(e.startDateTime)) return "pas de date et heure";
  if (e.isOnline) return "en ligne";
  const v = e.venue ?? {};
  const lat = num(v.latitude);
  const lng = num(v.longitude);
  const inZone = lat !== null && lng !== null ? km({ lat, lng }, city) <= city.radiusKm * 1.5 : normText(v.city ?? "") === normText(city.name);
  if (!inZone) return "hors zone";
  const categories = categoriesFromText(normText([e.title, e.summary, e.category, e.subcategory, e.format].filter(Boolean).join(" ")));
  if (!categories.length) return "sans catégorie reconnue";
  const tz = e.timezone || city.timezone;
  const startAt = zonedDateTime(e.startDateTime, tz);
  const end = e.endDateTime && /T\d{2}:\d{2}/.test(e.endDateTime) ? zonedDateTime(e.endDateTime, tz) : null;
  const endAt = end && end > startAt ? end : new Date(new Date(startAt).getTime() + DEFAULT_HOURS * 3600e3).toISOString();
  if (new Date(endAt).getTime() < now) return "passé";
  const currency = e.pricing?.currency ?? null;
  const prices = e.pricing?.isFree ? [0] : !currency || currency === city.currency ? [e.pricing?.minPrice, e.pricing?.maxPrice].filter((p): p is number => typeof p === "number") : [];
  const url = e.url.split("?")[0];
  return {
    source: "eventbrite",
    kind: "event",
    sourceId: url,
    sourceUrl: url,
    raw: { ...e, summary: null },
    title: e.title.trim(),
    description: null,
    imageUrl: isHttpUrl(e.imageUrl) ? e.imageUrl : null,
    categories,
    occurrences: [[startAt, endAt]],
    startAt,
    endAt,
    allDay: false,
    hoursText: fmtHourRange(startAt, startAt, city.timezone),
    durationText: null,
    venueName: v.name ?? null,
    address: [v.streetAddress, [v.postalCode, v.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null,
    lat,
    lng,
    city: city.slug,
    country: city.country,
    priceMin: prices.length ? Math.min(...prices) : null,
    priceMax: prices.length ? Math.max(...prices) : null,
    status: e.status === "canceled" || e.status === "cancelled" ? "cancelled" : e.isSoldOut ? "full" : "available",
    ticketUrl: url,
    officialUrl: url,
    lang: "fr",
  };
}

export const eventbrite: Connector = {
  id: "eventbrite",
  async fetch(city, log) {
    if (!(await apifyAllowed(log))) return null;
    const sb = db();
    if (!(await apifyDue(sb, "eventbrite", city.slug))) return null; // Déjà lu aujourd'hui : rien n'est retiré.
    const where = eventbriteCity(city);
    const out = new Map<string, NormalizedEvent>();
    const skipped: Record<string, number> = {};
    for (const category of CATEGORIES) {
      const run = await runActor<EventbriteItem>(ACTOR, { city: where, category, date: "next-month", maxItems: MAX_PER_CATEGORY }, 0.3);
      for (const item of run.items) {
        const n = eventbriteToEvent(item, city);
        if (typeof n === "string") skipped[n] = (skipped[n] ?? 0) + 1;
        else out.set(n.sourceId, n);
      }
      log(`${where}/${category} : ${run.items.length} lus (${run.costUsd?.toFixed(3) ?? "?"} $)`);
    }
    await apifyMarkRead(sb, "eventbrite", city.slug);
    log(`${out.size} retenus, écartés : ${JSON.stringify(skipped)}`);
    return [...out.values()];
  },
};
