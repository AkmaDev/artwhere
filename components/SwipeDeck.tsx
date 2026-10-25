"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import type { EventItem } from "@/lib/types";
import { InviteContent } from "./profile/ProfileInvite";
import { SwipeCard, type SwipeDir, type SwipeHandle } from "./SwipeCard";

interface Props {
  /** Premières cartes de lib/taste.ts › orderDeck (la 1re est affichée, la 2e devine la suite). */
  cards: EventItem[];
  state: "loading" | "error" | "ready";
  /** Carte d'invitation au profil à la place de la carte du dessus. */
  invite: boolean;
  /** Indication « glisse à droite / à gauche », une seule fois. */
  hint: boolean;
  /** Fiche ou autre écran par-dessus : clavier en pause. */
  paused: boolean;
  onSwipe: (e: EventItem, dir: SwipeDir) => void;
  onOpen: (e: EventItem) => void;
  onRetry: () => void;
  onWiden: () => void;
  onSeeList: () => void;
  onInviteLater: () => void;
  onInviteStart: () => void;
  /** « ↺ » : ramène la carte précédente (historique de la session). */
  canUndo: boolean;
  onUndo: () => void;
  /** Côté d'où revient la carte ramenée par « ↺ » (null pour une carte normale). */
  enterFrom: SwipeDir | null;
}

// Vue Cartes d'Explorer (porte d'entrée de l'appli) : flux continu, l'ordre suit les goûts.
export function SwipeDeck({ cards, state, invite, hint, paused, onSwipe, onOpen, onRetry, onWiden, onSeeList, onInviteLater, onInviteStart, canUndo, onUndo, enterFrom }: Props) {
  const t = useTranslations("qm");
  const top = useRef<SwipeHandle>(null);
  const cur = cards[0];
  const active = state === "ready" && !!cur && !invite;
  const nextImg = cards[1]?.imageUrl;

  // Précharge la photo de la carte suivante : elle s'affiche tout de suite après le geste.
  useEffect(() => {
    if (!nextImg) return;
    const img = new Image();
    img.referrerPolicy = "no-referrer"; // comme EventImage (certains sites refusent les liens directs)
    img.src = nextImg;
  }, [nextImg]);

  useEffect(() => {
    if (paused || state !== "ready") return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.target instanceof HTMLElement && ev.target.closest("input, textarea")) return;
      if (active && ev.key === "ArrowLeft") top.current?.fly("pass");
      else if (active && ev.key === "ArrowRight") top.current?.fly("keep");
      else if (canUndo && ev.key === "Backspace") onUndo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paused, state, active, canUndo, onUndo]);

  const undoButton = (
    <button
      type="button"
      aria-label={t("undo")}
      title={t("undo")}
      disabled={!canUndo}
      onClick={onUndo}
      className="h-12 w-12 cursor-pointer rounded-full border-[1.5px] border-border-2 bg-white text-[20px] leading-none text-ink disabled:cursor-default disabled:opacity-35"
    >
      ↺
    </button>
  );

  const message = (title: string, text: string | null, actions: React.ReactNode) => (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
      <h2 className="m-0 text-[22px] leading-[1.2] font-semibold tracking-[-.02em]">{title}</h2>
      {text && <p className="m-0 max-w-[300px] text-[15px] leading-[1.45] text-muted">{text}</p>}
      <div className="mt-1 flex flex-wrap justify-center gap-2.5">{actions}</div>
    </div>
  );
  const secondary = "h-11 cursor-pointer rounded-[10px] border border-ink bg-white px-[18px] text-[14px] leading-none font-semibold";

  if (state === "loading") {
    return (
      <div className="relative mx-4 mt-3 mb-[110px] flex-1">
        <div aria-hidden className="absolute inset-0 animate-pulse rounded-[14px] bg-sand" />
        <span className="sr-only">{t("loading")}</span>
      </div>
    );
  }
  if (state === "error") {
    return message(t("errorTitle"), null, (
      <button type="button" onClick={onRetry} className={secondary}>
        {t("retry")}
      </button>
    ));
  }
  if (!cur && !invite) {
    return message(t("allSeenTitle"), t("allSeenText"), (
      <>
        <button type="button" onClick={onWiden} className={secondary}>
          {t("widen")}
        </button>
        <button type="button" onClick={onSeeList} className={secondary}>
          {t("seeList")}
        </button>
        {canUndo && (
          <button type="button" onClick={onUndo} className={`${secondary} border-border-2`}>
            ↺ {t("undoLast")}
          </button>
        )}
      </>
    ));
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative mx-4 mt-3 min-h-0 flex-1">
        {(invite ? cur : cards[1]) && (
          <div aria-hidden className="absolute inset-0 translate-y-[10px] scale-[.96] rounded-[14px] border border-border bg-sand" />
        )}
        {invite ? (
          <div className="absolute inset-0 flex flex-col justify-center gap-3.5 overflow-y-auto rounded-[14px] border border-border bg-white p-5 shadow-[0_8px_28px_rgba(0,0,0,.18)] motion-safe:animate-[qm-rise_200ms_ease-out]">
            <InviteContent variant="invite" onLater={onInviteLater} onStart={onInviteStart} />
          </div>
        ) : (
          cur && (
            <SwipeCard
              key={cur.id}
              ref={top}
              e={cur}
              onDecide={(dir) => onSwipe(cur, dir)}
              onTap={() => onOpen(cur)}
              enterFrom={enterFrom}
            />
          )
        )}
      </div>
      <div className="flex flex-none flex-col items-center gap-2 pt-3.5 pb-4">
        {hint && active && <span className="text-[13px] leading-tight text-muted">{t("hint")}</span>}
        <div className="flex items-center justify-center gap-5">
          {undoButton}
          <button
            type="button"
            aria-label={t("pass")}
            onClick={() => top.current?.fly("pass")}
            className={`h-16 w-16 cursor-pointer rounded-full border-[1.5px] border-border-2 bg-white text-[24px] leading-none text-ink ${active ? "" : "invisible"}`}
          >
            ×
          </button>
          <button
            type="button"
            aria-label={t("keep")}
            onClick={() => top.current?.fly("keep")}
            className={`h-16 w-16 cursor-pointer rounded-full border-0 bg-ink text-[26px] leading-none text-heart-light ${active ? "" : "invisible"}`}
          >
            ♥
          </button>
          {/* Équilibre le bouton ↺ pour garder × et ♥ centrés. */}
          <span aria-hidden className="h-12 w-12" />
        </div>
      </div>
    </div>
  );
}
