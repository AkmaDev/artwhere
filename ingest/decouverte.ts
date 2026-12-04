// Découverte hebdomadaire : des recherches Google (via Apify) trouvent les pages Facebook d'acteurs culturels
// de chaque zone hors de France (salles, centres culturels, galeries, festivals) ; Haiku juge leur pertinence ;
// les retenues entrent dans fb_pages, et la collecte quotidienne lit ensuite leurs publications.
// Usage : npm run decouverte [-- --dry-run]
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { fbPageUrl } from "../lib/fb-url";
import { apifyAllowed, runActor } from "./apify";
import { db } from "./env";

const DRY = process.argv.includes("--dry-run");
const log = (m: string) => console.log(`[decouverte] ${m}`);
const KEYWORDS = ["concert", "exposition", "festival", "théâtre spectacle", "centre culturel", "galerie d'art", "cinéma projection", "danse", "musée", "humour stand up"];
const PER_CITY = 4;

export function weeklyKeywords(now = new Date()): string[] {
  const week = Math.floor(now.getTime() / (7 * 86400e3));
  return Array.from({ length: PER_CITY }, (_, i) => KEYWORDS[(week * PER_CITY + i) % KEYWORDS.length]);
}

interface Organic {
  title?: string;
  websiteTitle?: string;
  url?: string;
  description?: string;
}
const Verdict = z.object({ pages: z.array(z.object({ i: z.number().int(), keep: z.boolean(), name: z.string(), why: z.string() })) });

async function main() {
  if (!(await apifyAllowed(log))) return;
  const sb = db();
  const { data: cities, error } = await sb.from("cities").select("slug, name, country").eq("active", true).neq("country", "FR");
  if (error) throw error;
  const { data: existing, error: e2 } = await sb.from("fb_pages").select("url");
  if (e2) throw e2;
  const norm = (u: string) => u.toLowerCase().replace(/\/$/, "");
  const known = new Set((existing ?? []).map((r) => norm(r.url as string)));
  const client = new Anthropic();
  const kws = weeklyKeywords();

  for (const city of (cities ?? []) as { slug: string; name: string; country: string }[]) {
    const queries = kws.map((k) => `site:facebook.com ${k} ${city.name}`);
    const run = await runActor<{ organicResults?: Organic[] }>(
      "apify/google-search-scraper",
      { queries: queries.join("\n"), maxPagesPerQuery: 1, countryCode: city.country.toLowerCase(), saveHtmlToKeyValueStore: false },
      0.5,
    );
    const found = new Map<string, { url: string; title: string; snippets: string[] }>();
    for (const r of run.items.flatMap((x) => x.organicResults ?? [])) {
      const page = r.url ? fbPageUrl(r.url) : null;
      if (!page || known.has(norm(page))) continue;
      const cur = found.get(page) ?? { url: page, title: (r.websiteTitle ?? r.title ?? "").replace(/^Facebook\s*·\s*/, ""), snippets: [] };
      if (r.description) cur.snippets.push(`${r.title ?? ""} — ${r.description}`.slice(0, 300));
      found.set(page, cur);
    }
    const fresh = [...found.values()];
    log(`${city.slug} : ${queries.length} recherches (${run.costUsd?.toFixed(3) ?? "?"} $), ${fresh.length} pages nouvelles`);
    if (!fresh.length) continue;
    const msg = await client.messages.parse({
      model: "claude-haiku-5-5",
      max_tokens: 4000,
      output_config: { effort: "low", format: zodOutputFormat(Verdict) },
      system: `Tu choisis des pages Facebook à suivre pour un agenda de sorties culturelles à ${city.name}. Garde une page si c'est un acteur culturel de ${city.name} qui annonce régulièrement des événements ouverts au public : salle de concert ou de spectacle, centre culturel, institut, galerie, musée, festival, cinéma, compagnie, collectif d'artistes, agenda culturel local. Écarte les particuliers, commerces sans programmation, médias généralistes, pages d'une autre ville. name : le nom de l'organisation. why : moins de 15 mots.`,
      messages: [{ role: "user", content: fresh.map((p, i) => `[${i}] ${p.title} | ${p.url}\n${p.snippets.slice(0, 2).join("\n")}`).join("\n\n") }],
    });
    const rows = (msg.parsed_output?.pages ?? [])
      .filter((v) => v.keep && fresh[v.i])
      .map((v) => {
        const p = fresh[v.i];
        known.add(norm(p.url));
        const slug = p.url.replace(/^https:\/\/www\.facebook\.com\//, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 50);
        return { id: `${city.slug}-${slug}`, url: p.url, name: v.name, city: city.slug, statut: "active", raison: `Trouvée par Google, jugée utile : ${v.why}`.slice(0, 500), ajoutee_par: "decouverte" };
      });
    for (const v of msg.parsed_output?.pages ?? []) log(`  ${v.keep ? "+" : "-"} ${fresh[v.i]?.url ?? "?"} (${v.why})`);
    if (DRY) log(`dry-run : ${rows.length} pages auraient été ajoutées`);
    else if (rows.length) {
      const { error: e3 } = await sb.from("fb_pages").upsert(rows, { onConflict: "url", ignoreDuplicates: true });
      if (e3) throw e3;
      log(`${rows.length} pages ajoutées pour ${city.slug}`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
