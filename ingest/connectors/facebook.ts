import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { CATEGORY_IDS } from "../../lib/categories";
import { categoriesFromText } from "../../lib/web-event-rules";
import { apifyAllowed, apifyDue, apifyMarkRead, runActor } from "../apify";
import { db } from "../env";
import { fmtHourRange, isHttpUrl, normText } from "../normalize";
import type { CityConfig, Connector, NormalizedEvent } from "../types";

// Publications des pages Facebook d'acteurs culturels (table fb_pages, remplie par la découverte).
// Beaucoup n'utilisent pas la rubrique « Événements » : elles annoncent dans leurs publications.
// Haiku extrait les annonces ; anti-invention : la phrase citée doit figurer mot pour mot dans la publication,
// et la date doit y être écrite. Accord de M. Codjo (04/12/2026) : collecte via Apify malgré les conditions de Facebook.
const ACTOR = "apify/facebook-posts-scraper";
const MODEL = "claude-haiku-5-5";
const SIX_MONTHS = 183 * 86400e3;
const DEFAULT_HOURS = 3;

export interface FbPost {
  text?: string | null;
  url?: string | null;
  time?: string | null;
  pageName?: string | null;
  facebookUrl?: string | null;
}

const Item = z.object({
  title: z.string(),
  start: z.string().describe("Début en ISO 8601 avec le fuseau du lieu (2026-12-12T19:00:00+01:00), ou date seule YYYY-MM-DD si l'heure n'est pas écrite"),
  end: z.string().describe("Fin ISO 8601 ou YYYY-MM-DD, ou vide"),
  venue: z.string(),
  address: z.string(),
  city: z.string(),
  category: z.enum(CATEGORY_IDS),
  price: z.number().nullable().describe("Prix d'entrée le plus bas écrit, 0 si gratuit écrit, null sinon"),
  link: z.string().describe("Lien de billetterie ou d'inscription écrit dans la publication, ou vide"),
  citation: z.string().describe("La phrase de la publication qui donne la date, recopiée mot pour mot"),
});
const Extract = z.object({ events: z.array(Item) });
export type FbItem = z.infer<typeof Item>;

const SYSTEM = `Tu lis une publication Facebook d'un acteur culturel et tu en extrais les sorties culturelles annoncées : concert, exposition, spectacle, théâtre, danse, cinéma, festival, visite, atelier.
Règles :
- Uniquement ce qui est écrit. Si la date n'est pas écrite, n'extrais pas l'événement.
- Si l'année n'est pas écrite, déduis-la de la date de publication (l'événement suit la publication).
- Les bilans d'événements passés, remerciements, portraits, publicités et ventes ne sont pas à extraire.
- Une même annonce répétée ne donne qu'un événement. Laisse vide tout champ absent.
- citation : recopie exactement la phrase ou la ligne qui contient la date.`;

const squash = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
export function quoteInPost(quote: string, post: string): boolean {
  const q = squash(quote);
  return q.length >= 6 && squash(post).includes(q);
}

function when(s: string): { iso: string; dateOnly: boolean } | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return { iso: `${s}T00:00:00.000Z`, dateOnly: true };
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) && !Number.isNaN(new Date(s).getTime())) return { iso: new Date(s).toISOString(), dateOnly: false };
  return null;
}

/** Une annonce extraite -> événement artwhere, ou la raison de l'écart. */
export function fbItemToEvent(it: FbItem, post: FbPost, pageName: string, city: CityConfig, now = Date.now()): NormalizedEvent | string {
  const text = post.text ?? "";
  if (!quoteInPost(it.citation, text)) return "citation absente de la publication";
  const w = when(it.start);
  if (!w) return "pas de date écrite";
  if (it.city && normText(it.city) !== normText(city.name) && !normText(city.name).includes(normText(it.city))) return "autre ville";
  const end = it.end ? when(it.end) : null;
  const startAt = w.iso;
  const endAt = end && end.iso > w.iso
    ? end.dateOnly ? end.iso.slice(0, 10) + "T23:59:59.000Z" : end.iso
    : w.dateOnly ? w.iso.slice(0, 10) + "T23:59:59.000Z" : new Date(new Date(w.iso).getTime() + DEFAULT_HOURS * 3600e3).toISOString();
  if (new Date(endAt).getTime() < now) return "passé";
  const fromText = categoriesFromText(normText(`${it.title} ${it.citation}`));
  const link = isHttpUrl(it.link) ? it.link : null;
  const id = `${post.url}#${normText(it.title).slice(0, 40)}`;
  return {
    source: "facebook",
    kind: "event",
    sourceId: id,
    sourceUrl: post.url ?? null,
    raw: { item: it, post: post.url, page: pageName },
    title: it.title.trim(),
    description: null,
    imageUrl: null,
    categories: fromText.length ? fromText : [it.category],
    occurrences: [[startAt, endAt]],
    startAt,
    endAt,
    allDay: w.dateOnly,
    hoursText: w.dateOnly ? null : fmtHourRange(startAt, startAt, city.timezone),
    durationText: null,
    venueName: it.venue || pageName,
    address: it.address || null,
    lat: null,
    lng: null,
    city: city.slug,
    country: city.country,
    priceMin: it.price,
    priceMax: it.price,
    status: "available",
    ticketUrl: link,
    officialUrl: link ?? post.url ?? null,
    lang: "fr",
  };
}

interface PageRow {
  id: string;
  url: string;
  name: string;
  derniere_lecture: string | null;
}

/** Lecture incrémentale (seulement les nouvelles publications) : ce connecteur ne retire jamais rien. */
export const facebook: Connector & { incremental: true } = {
  id: "facebook",
  incremental: true,
  async fetch(city, log) {
    const sb = db();
    const { data, error } = await sb.from("fb_pages").select("id, url, name, derniere_lecture").eq("city", city.slug).eq("statut", "active");
    if (error) throw error;
    const pages = (data ?? []) as PageRow[];
    if (!pages.length) return null;
    if (!(await apifyAllowed(log))) return null;
    if (!(await apifyDue(sb, "facebook", city.slug))) return null;
    const since = pages.map((p) => p.derniere_lecture ?? new Date(Date.now() - 14 * 86400e3).toISOString()).sort()[0];
    const run = await runActor<FbPost>(ACTOR, { startUrls: pages.map((p) => ({ url: p.url })), resultsLimit: 15, onlyPostsNewerThan: since.slice(0, 10) }, 0.5);
    log(`${run.items.length} publications sur ${pages.length} pages (${run.costUsd?.toFixed(3) ?? "?"} $)`);
    const byName = new Map(pages.map((p) => [p.url.replace(/\/$/, "").split("/").pop()!.toLowerCase(), p]));
    const lastPost = new Map<string, string>();
    const client = new Anthropic();
    const out: NormalizedEvent[] = [];
    const skipped: Record<string, number> = {};
    for (const post of run.items) {
      const page = byName.get((post.pageName ?? "").toLowerCase()) ?? pages.find((p) => post.facebookUrl?.startsWith(p.url.replace(/\/$/, "")));
      if (page && post.time && post.time > (lastPost.get(page.id) ?? "")) lastPost.set(page.id, post.time);
      if (!post.url || !post.text || post.text.length < 40) continue;
      if (page?.derniere_lecture && post.time && post.time < page.derniere_lecture) continue;
      const msg = await client.messages.parse({
        model: MODEL,
        max_tokens: 3000,
        cache_control: { type: "ephemeral" },
        output_config: { effort: "low", format: zodOutputFormat(Extract) },
        system: SYSTEM,
        messages: [{ role: "user", content: `Page : ${page?.name ?? post.pageName}\nVille : ${city.name}\nPubliée le : ${post.time}\n\n${post.text.slice(0, 5000).toWellFormed()}` }],
      });
      for (const it of msg.stop_reason === "refusal" ? [] : (msg.parsed_output?.events ?? [])) {
        const n = fbItemToEvent(it, post, page?.name ?? post.pageName ?? "Facebook", city);
        if (typeof n === "string") skipped[n] = (skipped[n] ?? 0) + 1;
        else out.push(n);
      }
    }
    const now = new Date().toISOString();
    for (const p of pages) {
      const t = lastPost.get(p.id);
      const inactive = t && Date.now() - new Date(t).getTime() > SIX_MONTHS;
      await sb.from("fb_pages").update({ derniere_lecture: now, ...(t ? { derniere_publication: t } : {}), ...(inactive ? { statut: "inactive", raison: `Aucune publication depuis le ${t!.slice(0, 10)}` } : {}) }).eq("id", p.id);
    }
    await apifyMarkRead(sb, "facebook", city.slug);
    log(`${out.length} annonces retenues, écartées : ${JSON.stringify(skipped)}`);
    return out;
  },
};
