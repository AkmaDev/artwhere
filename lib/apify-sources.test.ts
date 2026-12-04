import assert from "node:assert/strict";
import { test } from "node:test";
import { eventbriteCity, eventbriteToEvent } from "../ingest/connectors/eventbrite";
import { fbItemToEvent, quoteInPost, type FbItem } from "../ingest/connectors/facebook";
import type { CityConfig } from "../ingest/types";
import { fbPageUrl } from "./fb-url";

const COTONOU: CityConfig = { slug: "cotonou-bj", name: "Cotonou", country: "BJ", timezone: "Africa/Porto-Novo", currency: "XOF", lat: 6.3654, lng: 2.4183, radiusKm: 15 };
const NOW = Date.parse("2026-12-04T12:00:00Z");

test("ville Eventbrite d'une zone", () => {
  assert.equal(eventbriteCity(COTONOU), "benin--cotonou");
  assert.equal(eventbriteCity({ name: "Paris", country: "FR" }), "france--paris");
});

const EB = {
  title: "Concert live afrobeat",
  url: "https://www.eventbrite.com/e/concert-123?aff=x",
  startDateTime: "2026-12-12T20:00",
  timezone: "Africa/Porto-Novo",
  category: "Music",
  venue: { name: "Le Lieu", city: "Cotonou", latitude: "6.37", longitude: "2.42" },
  pricing: { isFree: false, currency: "XOF", minPrice: 5000, maxPrice: 10000 },
};

test("Eventbrite : concert à Cotonou -> événement de la zone, heure convertie, prix en XOF", () => {
  const n = eventbriteToEvent(EB, COTONOU, NOW);
  assert.ok(typeof n !== "string");
  assert.equal(n.startAt, "2026-12-12T19:00:00.000Z");
  assert.deepEqual(n.categories, ["concert"]);
  assert.equal(n.priceMin, 5000);
  assert.equal(n.sourceId, "https://www.eventbrite.com/e/concert-123");
});

test("Eventbrite : hors zone, en ligne, sans catégorie, passé -> écarté", () => {
  assert.equal(eventbriteToEvent({ ...EB, venue: { city: "Lagos", latitude: "6.52", longitude: "3.37" } }, COTONOU, NOW), "hors zone");
  assert.equal(eventbriteToEvent({ ...EB, isOnline: true }, COTONOU, NOW), "en ligne");
  assert.equal(eventbriteToEvent({ ...EB, title: "Réunion annuelle", category: "Business" }, COTONOU, NOW), "sans catégorie reconnue");
  assert.equal(eventbriteToEvent({ ...EB, startDateTime: "2026-11-01T20:00" }, COTONOU, NOW), "passé");
});

test("page Facebook à partir d'un lien", () => {
  assert.equal(fbPageUrl("https://www.facebook.com/fondationzinsou/posts/1/"), "https://www.facebook.com/fondationzinsou");
  assert.equal(fbPageUrl("https://www.facebook.com/events/123/"), null);
});

const POST = { text: "🎶 Grand concert de Noël\n📅 Samedi 19 décembre 2026 à 19h\n📍 Institut français de Cotonou\nEntrée : 2000 F", url: "https://www.facebook.com/ifcotonou/posts/abc", time: "2026-12-01T10:00:00Z" };
const IT: FbItem = {
  title: "Grand concert de Noël",
  start: "2026-12-19T19:00:00+01:00",
  end: "",
  venue: "Institut français de Cotonou",
  address: "",
  city: "Cotonou",
  category: "concert",
  price: 2000,
  link: "",
  citation: "Samedi 19 décembre 2026 à 19h",
};

test("Facebook : annonce datée et citée -> événement", () => {
  const n = fbItemToEvent(IT, POST, "Institut français", COTONOU, NOW);
  assert.ok(typeof n !== "string");
  assert.equal(n.startAt, "2026-12-19T18:00:00.000Z");
  assert.deepEqual(n.categories, ["concert"]);
  assert.equal(n.officialUrl, POST.url);
});

test("Facebook : citation inventée, date absente, autre ville -> écarté", () => {
  assert.equal(quoteInPost("Samedi 19 décembre 2026", POST.text), true);
  assert.equal(fbItemToEvent({ ...IT, citation: "Dimanche 20 décembre 2026" }, POST, "IF", COTONOU, NOW), "citation absente de la publication");
  assert.equal(fbItemToEvent({ ...IT, start: "" }, POST, "IF", COTONOU, NOW), "pas de date écrite");
  assert.equal(fbItemToEvent({ ...IT, city: "Porto-Novo" }, POST, "IF", COTONOU, NOW), "autre ville");
});
