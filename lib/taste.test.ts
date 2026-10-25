import assert from "node:assert/strict";
import { test } from "node:test";
import { addSeen, isTasteScores, orderDeck, rankRows, recordSwipe, SEEN_MAX } from "./taste";
import type { EventItem } from "./types";

const NOW = new Date("2026-10-16T10:00:00Z");
let n = 0;
function ev(over: Partial<EventItem> = {}): EventItem {
  n++;
  return {
    id: `id${n}`,
    kind: "event",
    timezone: "Europe/Paris",
    currency: "EUR",
    title: `E${n}`,
    description: null,
    imageUrl: "https://x/img.jpg",
    categories: ["concert"],
    startAt: "2026-10-30T19:00:00Z",
    endAt: "2026-10-30T21:00:00Z",
    nextAt: `2026-10-30T19:${String(n % 60).padStart(2, "0")}:00Z`,
    allDay: false,
    hoursText: null,
    durationText: null,
    venueName: null,
    address: null,
    lat: null,
    lng: null,
    priceMin: null,
    priceMax: null,
    status: "available",
    ticketUrl: null,
    officialUrl: null,
    firstDetectedAt: "2026-10-01T00:00:00Z",
    lastCheckedAt: "2026-10-16T00:00:00Z",
    sources: [],
    distanceKm: null,
    ...over,
  };
}

test("Garder +2, Passer −1, favori +1, bornés entre −10 et +20", () => {
  let s = recordSwipe({}, ["concert", "danse"], "keep");
  assert.deepEqual(s, { concert: 2, danse: 2 });
  s = recordSwipe(s, ["concert"], "pass");
  s = recordSwipe(s, ["concert"], "fav");
  assert.equal(s.concert, 2);
  for (let i = 0; i < 20; i++) s = recordSwipe(s, ["expo"], "keep");
  assert.equal(s.expo, 20);
  for (let i = 0; i < 40; i++) s = recordSwipe(s, ["expo"], "pass");
  assert.equal(s.expo, -10);
});

test("déjà vus : les SEEN_MAX derniers, sans doublon", () => {
  let seen: string[] = [];
  for (let i = 0; i < SEEN_MAX + 10; i++) seen = addSeen(seen, `e${i}`);
  seen = addSeen(seen, `e${SEEN_MAX + 9}`);
  assert.equal(seen.length, SEEN_MAX);
  assert.equal(seen[0], "e10");
  assert.equal(seen.at(-1), `e${SEEN_MAX + 9}`);
});

const opts = (over = {}) => ({ favIds: new Set<string>(), seen: new Set<string>(), scores: {}, prefCats: [] as string[], now: NOW, ...over });

test("cartes : exclut favoris, vus, complets et lieux ; sans image en dernier", () => {
  const fav = ev();
  const seen = ev();
  const full = ev({ status: "full" });
  const place = ev({ kind: "place" });
  const noImg = ev({ imageUrl: null });
  const ok = ev();
  const deck = orderDeck([noImg, fav, seen, full, place, ok], opts({ favIds: new Set([fav.id]), seen: new Set([seen.id]) }));
  assert.deepEqual(deck.map((e) => e.id), [ok.id, noImg.id]);
});

test("cartes : goûts d'abord, une découverte en 5e position", () => {
  const liked = Array.from({ length: 6 }, (_, i) => ev({ categories: [i % 2 ? "concert" : "danse"] }));
  const other = ev({ categories: ["expo"] });
  const deck = orderDeck([other, ...liked], opts({ prefCats: ["concert", "danse"] }));
  assert.equal(deck.length, 7);
  assert.equal(deck[4].id, other.id);
  assert.ok(deck.slice(0, 4).every((e) => e.id !== other.id));
});

test("cartes : le score de goût passe devant la discipline choisie", () => {
  const danse = ev({ categories: ["danse"] });
  const concert = ev({ categories: ["concert"] });
  const deck = orderDeck([danse, concert], opts({ prefCats: ["danse"], scores: { concert: 6 } }));
  assert.equal(deck[0].id, concert.id);
});

test("cartes : jamais plus de 2 d'affilée de la même catégorie", () => {
  const concerts = Array.from({ length: 5 }, () => ev({ categories: ["concert"] }));
  const danse = ev({ categories: ["danse"] });
  const deck = orderDeck([...concerts, danse], opts({ prefCats: ["concert", "danse"], scores: { concert: 5 } }));
  assert.equal(deck[2].id, danse.id);
});

test("cartes : limit borne le calcul", () => {
  const all = Array.from({ length: 8 }, () => ev());
  assert.equal(orderDeck(all, opts({ limit: 2 })).length, 2);
});

test("rangées : score de goût puis nombre d'événements", () => {
  const rows = [
    { cat: "concert", events: [1, 2, 3] },
    { cat: "danse", events: [1] },
    { cat: "expo", events: [1, 2] },
  ];
  assert.deepEqual(rankRows(rows, { danse: 4 }).map((r) => r.cat), ["danse", "concert", "expo"]);
});

test("validation des scores reçus", () => {
  assert.equal(isTasteScores({ concert: 4, danse: -2 }), true);
  assert.equal(isTasteScores({ inconnu: 1 }), false);
  assert.equal(isTasteScores({ concert: 99 }), false);
  assert.equal(isTasteScores({ concert: 1.5 }), false);
  assert.equal(isTasteScores([]), false);
});
