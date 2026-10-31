import assert from "node:assert/strict";
import { test } from "node:test";
import { normText } from "../ingest/normalize";
import { parseJsonLdEvents } from "./jsonld-events";
import { categoriesFromText, zoneOf } from "./web-event-rules";

const page = (o: unknown) => `<html><script type="application/ld+json">${JSON.stringify(o)}</script></html>`;
// Forme réelle d'une fiche azan.live.
const AZAN = {
  "@context": "https://schema.org",
  "@type": "Event",
  name: "Festival Minìyi",
  url: "https://azan.live/events/festival-miniyi-785208",
  eventStatus: "https://schema.org/EventScheduled",
  location: { "@type": "Place", name: "Cococodji, maison des jeunes ", address: { "@type": "PostalAddress", addressLocality: "Cococodji, maison des jeunes " } },
  image: ["https://x.supabase.co/cover.jpg"],
  startDate: "2026-12-19T17:00:00+00:00",
  offers: { "@type": "Offer", price: "3000", priceCurrency: "XOF", availability: "https://schema.org/InStock" },
};

test("fiche azan.live : champs lus", () => {
  const [e] = parseJsonLdEvents(page(AZAN));
  assert.equal(e.name, "Festival Minìyi");
  assert.equal(e.startDate, "2026-12-19T17:00:00.000Z");
  assert.equal(e.locationName, "Cococodji, maison des jeunes");
  assert.deepEqual(e.prices, [3000]);
  assert.equal(e.currency, "XOF");
  assert.equal(e.image, "https://x.supabase.co/cover.jpg");
  assert.equal(e.lat, null);
  assert.equal(e.soldOut, false);
});

test("écarté sans date et heure explicites, ou sans nom", () => {
  assert.equal(parseJsonLdEvents(page({ ...AZAN, startDate: undefined })).length, 0);
  assert.equal(parseJsonLdEvents(page({ ...AZAN, startDate: "2026-12-19" })).length, 0);
  assert.equal(parseJsonLdEvents(page({ ...AZAN, name: "" })).length, 0);
});

test("autres formes : @graph, sous-type, JSON cassé, autre type", () => {
  assert.equal(parseJsonLdEvents(page({ "@graph": [{ "@type": "Organization" }, { ...AZAN, "@type": "MusicEvent" }] })).length, 1);
  assert.equal(parseJsonLdEvents(`<script type="application/ld+json">{cassé</script>`).length, 0);
  assert.equal(parseJsonLdEvents(page({ "@type": "Organization", name: "X" })).length, 0);
});

test("statuts : annulé et complet", () => {
  const [c] = parseJsonLdEvents(page({ ...AZAN, eventStatus: "https://schema.org/EventCancelled" }));
  assert.equal(c.cancelled, true);
  const [f] = parseJsonLdEvents(page({ ...AZAN, offers: { price: "0", availability: "https://schema.org/SoldOut" } }));
  assert.equal(f.soldOut, true);
  assert.deepEqual(f.prices, [0]);
});

test("catégories : mots reconnus, sinon vide", () => {
  assert.deepEqual(categoriesFromText(normText("Festival Minìyi")), ["festival"]);
  assert.deepEqual(categoriesFromText(normText("Soirée Halloween")), ["concert"]);
  assert.deepEqual(categoriesFromText(normText("Cotonou Art Week 2026")), ["expo"]);
  assert.deepEqual(categoriesFromText(normText("Fit & Fun Workout")), []);
});

test("zone : défaut, autre zone du pays, hors du pays", () => {
  const s = { defaultZone: "cotonou-bj", zones: { "parakou-bj": /\bparakou\b/ }, foreign: /\b(abidjan|lome)\b/ };
  assert.equal(zoneOf(normText("Festival Cococodji, maison des jeunes"), s), "cotonou-bj");
  assert.equal(zoneOf(normText("Concert à Parakou"), s), "parakou-bj");
  assert.equal(zoneOf(normText("Engine Bag World Tour Abidjan"), s), null);
  assert.equal(zoneOf(normText("Soirée à Lomé"), s), null);
});
