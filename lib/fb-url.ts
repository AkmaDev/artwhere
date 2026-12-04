// Adresse d'une page Facebook (organisation) à partir d'un lien quelconque vers cette page ou l'une de ses publications.
// null pour ce qui n'est pas une page suivable (événement isolé, photo, groupe, connexion…).
const NOT_PAGES = new Set([
  "events", "photo.php", "photo", "photos", "groups", "reel", "reels", "watch", "share", "story.php", "hashtag",
  "login", "login.php", "permalink.php", "profile.php", "pages", "public", "marketplace", "gaming", "help", "policies", "media",
]);

export function fbPageUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (!/(^|\.)facebook\.com$/.test(u.hostname)) return null;
  const parts = u.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  if (!parts.length) return null;
  const enc = (s: string) => encodeURIComponent(s);
  if (parts[0] === "p" && parts[1]) return `https://www.facebook.com/p/${enc(parts[1])}/`;
  if (parts[0] === "people" && parts[1] && parts[2]) return `https://www.facebook.com/people/${enc(parts[1])}/${parts[2]}/`;
  if (NOT_PAGES.has(parts[0].toLowerCase())) return null;
  if (!/^[A-Za-z0-9.\-]+$/.test(parts[0])) return null;
  return `https://www.facebook.com/${parts[0]}`;
}
