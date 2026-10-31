import type { CategoryId } from "./categories";

// Règles de la collecte web : catégorie et zone d'un événement, à partir de ce que la page publie.

const CATEGORY_WORDS: [CategoryId, RegExp][] = [
  ["festival", /\b(festival|fest|carnaval)\b/],
  ["theatre", /\b(theatre|comedie|comedy|humour|stand up|slam|spectacle)\b/],
  ["danse", /\b(danse|dance|ballet)\b/],
  ["cinema", /\b(cinema|film|projection|screening)\b/],
  ["expo", /\b(exposition|expo|galerie|vernissage|art week)\b/],
  ["atelier", /\b(atelier|masterclass|workshop)\b/],
  ["concert", /\b(concert|live|showcase|soiree|night|nuit|halloween|dj|gala|musique|music|tour)\b/],
];

/** Catégories reconnues dans un texte déjà normalisé (normText) ; vide = on écarte, on n'invente pas. */
export function categoriesFromText(normalized: string): CategoryId[] {
  return CATEGORY_WORDS.filter(([, re]) => re.test(normalized)).map(([c]) => c);
}

export interface WebSource {
  /** Identifiant de la source, aussi utilisé pour retirer ce qui a disparu. */
  id: string;
  country: string;
  /** Pages listant les événements : plusieurs, car une page seule peut revenir incomplète. */
  lists: string[];
  /** Chemin des fiches dans ces pages (regex globale). */
  link: RegExp;
  /** Zone par défaut de la source. */
  defaultZone: string;
  /** Autres zones du pays, reconnues par mot dans le lieu ou le titre. */
  zones: Record<string, RegExp>;
  /** Villes hors du pays : l'événement est écarté. */
  foreign: RegExp;
}

/** Zone d'un événement selon son texte normalisé ; null s'il a lieu hors du pays. */
export function zoneOf(normalized: string, s: Pick<WebSource, "defaultZone" | "zones" | "foreign">): string | null {
  if (s.foreign.test(normalized)) return null;
  for (const [zone, re] of Object.entries(s.zones)) if (re.test(normalized)) return zone;
  return s.defaultZone;
}
