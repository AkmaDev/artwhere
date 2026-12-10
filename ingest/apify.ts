// Client Apify minimal (API REST, sans dépendance) : lance un « Actor », attend la fin, lit ses résultats.
// Chaque exécution a un plafond de dépense ; un plafond mensuel coupe toutes les sources Apify une fois atteint.
const API = "https://api.apify.com/v2";

function token(): string {
  const t = process.env.APIFY_TOKEN;
  if (!t) throw new Error("APIFY_TOKEN manquant");
  return t;
}

async function call(path: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(300_000),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`Apify ${res.status} sur ${path.split("?")[0]} : ${body.slice(0, 200)}`);
  return JSON.parse(body) as Record<string, unknown>;
}

export const hasApify = () => !!process.env.APIFY_TOKEN;

/** Dépense Apify du mois en cours et limite du compte (dollars). null si l'API ne les donne pas. */
export async function monthlyUsage(): Promise<{ used: number; accountMax: number | null } | null> {
  const r = (await call("/users/me/limits")).data as
    | { current?: { monthlyUsageUsd?: number }; limits?: { maxMonthlyUsageUsd?: number } }
    | undefined;
  if (typeof r?.current?.monthlyUsageUsd !== "number") return null;
  const accountMax = typeof r.limits?.maxMonthlyUsageUsd === "number" ? r.limits.maxMonthlyUsageUsd : null;
  return { used: r.current.monthlyUsageUsd, accountMax };
}

/** Le plafond mensuel est-il atteint ? Écrit la raison dans le journal. */
export async function overBudget(log: (m: string) => void): Promise<boolean> {
  const cap = Number(process.env.APIFY_MONTHLY_MAX_USD ?? 10);
  const usage = await monthlyUsage().catch((e) => {
    log(`apify : dépense du mois illisible (${(e as Error).message})`);
    return null;
  });
  if (usage === null) {
    log("apify : dépense du mois inconnue, collecte Apify sautée par prudence");
    return true;
  }
  // Plafond effectif : le plus bas entre le nôtre et la limite du compte Apify (5 $ en forfait gratuit),
  // avec 0,20 $ de marge : au-delà de sa limite, Apify refuse toute exécution (403).
  const max = Math.min(cap, usage.accountMax ?? cap);
  const over = usage.used >= max - 0.2;
  log(`apify : ${usage.used.toFixed(2)} $ dépensés ce mois, plafond ${max} $${over ? " : atteint, sources Apify sautées" : ""}`);
  return over;
}

export interface ActorRun<T> {
  items: T[];
  costUsd: number | null;
  status: string;
}

/** Lance un Actor (« user/name »), attend sa fin et renvoie ses résultats. */
export async function runActor<T = Record<string, unknown>>(actor: string, input: unknown, maxUsd: number): Promise<ActorRun<T>> {
  const id = actor.replace("/", "~");
  let run = (await call(`/acts/${id}/runs?waitForFinish=240&maxTotalChargeUsd=${maxUsd}`, { method: "POST", body: JSON.stringify(input) })).data as Record<string, unknown>;
  for (let i = 0; i < 10 && !["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"].includes(String(run.status)); i++) {
    run = (await call(`/actor-runs/${run.id}?waitForFinish=60`)).data as Record<string, unknown>;
  }
  const status = String(run.status);
  if (status !== "SUCCEEDED") throw new Error(`Apify ${actor} : exécution ${status}`);
  const res = await fetch(`${API}/datasets/${run.defaultDatasetId}/items?clean=true&format=json`, {
    headers: { Authorization: `Bearer ${token()}` },
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`Apify ${actor} : résultats illisibles (${res.status})`);
  const items = (await res.json()) as T[];
  const cost = typeof run.usageTotalUsd === "number" ? run.usageTotalUsd : null;
  return { items, costUsd: cost, status };
}

// La collecte artwhere tourne toutes les 3 heures ; les sources Apify, payantes, ne sont lues qu'une fois par jour et par zone.
type Sb = ReturnType<typeof import("./env").db>;
export const APIFY_EVERY_HOURS = 20;

export async function apifyDue(sb: Sb, source: string, city: string): Promise<boolean> {
  const { data, error } = await sb.from("apify_lectures").select("lu_le").eq("source", source).eq("city", city).maybeSingle();
  if (error) throw error;
  return !data || Date.now() - new Date(data.lu_le as string).getTime() > APIFY_EVERY_HOURS * 3600e3;
}

export async function apifyMarkRead(sb: Sb, source: string, city: string): Promise<void> {
  const { error } = await sb.from("apify_lectures").upsert({ source, city, lu_le: new Date().toISOString() }, { onConflict: "source,city" });
  if (error) throw error;
}

let budgetChecked: boolean | null = null;
/** Plafond mensuel vérifié une seule fois par passage. */
export async function apifyAllowed(log: (m: string) => void): Promise<boolean> {
  if (!hasApify()) {
    log("APIFY_TOKEN absent : source sautée");
    return false;
  }
  if (budgetChecked === null) budgetChecked = !(await overBudget(log));
  return budgetChecked;
}
