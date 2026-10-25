import { CATEGORY_IDS, isCategoryId } from "./categories";
import { isBlocked } from "./format";
import type { EventItem } from "./types";
import { getUrgency } from "./urgency";

// Goûts appris (cartes et favoris) : un score par catégorie, gardé sur l'appareil.
// N'est envoyé au serveur qu'avec le consentement du profil anonyme (scores agrégés seulement).
export type TasteScores = Record<string, number>;
export type SwipeKind = "keep" | "pass" | "fav";

export const TASTE_MIN = -10;
export const TASTE_MAX = 20;
/** Cartes vues mémorisées : au-delà, les plus anciennes peuvent revenir. */
export const SEEN_MAX = 1000;
/** Bonus d'affinité pour une discipline choisie à l'accueil. */
const PREF_BONUS = 3;
/** Une carte sur DISCOVERY_EVERY est une découverte (catégorie à faible affinité). */
const DISCOVERY_EVERY = 5;
/** Jamais plus de MAX_STREAK cartes d'affilée de la même catégorie. */
const MAX_STREAK = 2;
const DELTA: Record<SwipeKind, number> = { keep: 2, pass: -1, fav: 1 };

export function recordSwipe(scores: TasteScores, categories: readonly string[], kind: SwipeKind): TasteScores {
  const next = { ...scores };
  for (const c of categories) next[c] = Math.min(TASTE_MAX, Math.max(TASTE_MIN, (next[c] ?? 0) + DELTA[kind]));
  return next;
}

export function addSeen(seen: string[], id: string): string[] {
  return [...seen.filter((x) => x !== id), id].slice(-SEEN_MAX);
}

export function affinity(e: Pick<EventItem, "categories">, scores: TasteScores, prefCats: readonly string[]): number {
  if (!e.categories.length) return 0;
  return Math.max(...e.categories.map((c) => (scores[c] ?? 0) + (prefCats.includes(c) ? PREF_BONUS : 0)));
}

/**
 * Ordre des cartes : exclut favoris, déjà vus et événements complets / clôturés / annulés ;
 * goûts d'abord (affinité, puis urgence, puis date), 1 découverte sur 5, pas plus de 2 cartes
 * d'affilée de la même catégorie, sans image en dernier. `limit` borne le calcul (seules les
 * premières cartes sont affichées).
 */
export function orderDeck(
  events: EventItem[],
  opts: { favIds: Set<string>; seen: Set<string>; scores: TasteScores; prefCats: readonly string[]; now?: Date; limit?: number },
): EventItem[] {
  const pool = events.filter((e) => e.kind === "event" && !isBlocked(e.status) && !opts.favIds.has(e.id) && !opts.seen.has(e.id));
  const aff = new Map(pool.map((e) => [e.id, affinity(e, opts.scores, opts.prefCats)]));
  const urgent = new Set(pool.filter((e) => getUrgency(e, opts.now)).map((e) => e.id));
  const rank = (a: EventItem, b: EventItem) =>
    aff.get(b.id)! - aff.get(a.id)! || Number(urgent.has(b.id)) - Number(urgent.has(a.id)) || a.nextAt.localeCompare(b.nextAt);
  const withImg = pool.filter((e) => e.imageUrl).sort(rank);
  const noImg = pool.filter((e) => !e.imageUrl).sort(rank);
  // Découvertes : affinité nulle ou négative ; dans l'ordre urgence puis date.
  const disc = withImg.filter((e) => aff.get(e.id)! <= 0).sort((a, b) => Number(urgent.has(b.id)) - Number(urgent.has(a.id)) || a.nextAt.localeCompare(b.nextAt));
  const main = withImg.filter((e) => aff.get(e.id)! > 0);

  const limit = opts.limit ?? pool.length;
  const out: EventItem[] = [];
  const used = new Set<string>();
  const cat = (e: EventItem) => e.categories[0] ?? "";
  const streakCat = () => {
    const last = out.slice(-MAX_STREAK);
    return last.length === MAX_STREAK && last.every((e) => cat(e) === cat(last[0])) ? cat(last[0]) : null;
  };
  const take = (list: EventItem[]): boolean => {
    const avoid = streakCat();
    let pick: EventItem | undefined;
    for (const e of list) {
      if (used.has(e.id)) continue;
      if (avoid === null || cat(e) !== avoid) {
        pick = e;
        break;
      }
      pick ??= e;
    }
    if (!pick) return false;
    used.add(pick.id);
    out.push(pick);
    return true;
  };
  while (out.length < limit) {
    const discoverySlot = (out.length + 1) % DISCOVERY_EVERY === 0;
    const ok = discoverySlot ? take(disc) || take(main) : take(main) || take(disc);
    if (!ok && !take(noImg)) break;
  }
  return out;
}

/** Ordre des rangées de la vue Liste : score de goût, puis nombre d'événements. */
export function rankRows<T extends { cat: string; events: unknown[] }>(rows: T[], scores: TasteScores): T[] {
  return [...rows].sort((a, b) => (scores[b.cat] ?? 0) - (scores[a.cat] ?? 0) || b.events.length - a.events.length);
}

/** Validation côté serveur des scores reçus avec le profil. */
export function isTasteScores(v: unknown): v is TasteScores {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const entries = Object.entries(v);
  return (
    entries.length <= CATEGORY_IDS.length &&
    entries.every(([k, n]) => isCategoryId(k) && typeof n === "number" && Number.isInteger(n) && n >= TASTE_MIN && n <= TASTE_MAX)
  );
}
