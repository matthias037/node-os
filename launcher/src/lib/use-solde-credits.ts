"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CreditsPayload } from "@/lib/credits";
import { CREDITS_CHANGED_EVENT } from "@/lib/api-errors";

/**
 * Le solde de crédits IA, tenu à jour — pour tous les compteurs de l'écran.
 *
 * ── Pourquoi un crochet commun ─────────────────────────────────────────────
 *
 * Les deux compteurs (le bloc des barres latérales et le compteur des logiciels
 * métier) lisaient `/api/credits` UNE fois, au montage. Le second n'écoutait
 * rien : une question à l'assistant du CRM laissait « 9 470 crédits » affichés
 * alors que le solde avait baissé (relevé le 30/09/2026).
 *
 * Trois sources, dans l'ordre de fraîcheur :
 *   1. un NOUVEAU SOLDE annoncé par un appel (`notifyCreditsChanged`) — appliqué
 *      tel quel, sans requête ;
 *   2. une DEMANDE DE RELECTURE (`rafraichirCredits`) quand l'appel ne connaît
 *      pas le solde final — on relit ;
 *   3. le RETOUR sur l'onglet : le pool est partagé par toute l'entreprise, un
 *      collègue a pu consommer entre-temps. Relecture au plus toutes les 15 s.
 *
 * Pas d'interrogation en boucle : un onglet ouvert toute la journée ne doit
 * pas interroger le serveur toutes les minutes pour rien.
 */
const INTERVALLE_MIN_MS = 15_000;

export function useSoldeCredits(): CreditsPayload | null {
  const [solde, setSolde] = useState<CreditsPayload | null>(null);
  const derniereLecture = useRef(0);

  const relire = useCallback((force = false) => {
    const maintenant = Date.now();
    if (!force && maintenant - derniereLecture.current < INTERVALLE_MIN_MS) return;
    derniereLecture.current = maintenant;
    fetch("/api/credits", { credentials: "include", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Partial<CreditsPayload> | null) => {
        if (!d || typeof d.balance !== "number") return;
        setSolde((avant) => ({
          balance: d.balance as number,
          included: typeof d.included === "number" ? d.included : avant?.included ?? 0,
          currency: d.currency ?? avant?.currency ?? "credits",
          planName: d.planName ?? avant?.planName ?? "",
          renewsOn: d.renewsOn ?? avant?.renewsOn ?? "",
        }));
      })
      .catch(() => {
        // Silence volontaire : un compteur absent vaut mieux qu'un compteur faux.
      });
  }, []);

  useEffect(() => {
    relire(true);

    function surChangement(evenement: Event) {
      const balance = (evenement as CustomEvent<{ balance?: number }>).detail?.balance;
      if (typeof balance === "number" && Number.isFinite(balance)) {
        derniereLecture.current = Date.now();
        setSolde((avant) => (avant ? { ...avant, balance } : avant));
      } else {
        relire(true);
      }
    }
    function surRetour() {
      if (document.visibilityState === "visible") relire();
    }

    window.addEventListener(CREDITS_CHANGED_EVENT, surChangement);
    document.addEventListener("visibilitychange", surRetour);
    window.addEventListener("focus", surRetour);
    return () => {
      window.removeEventListener(CREDITS_CHANGED_EVENT, surChangement);
      document.removeEventListener("visibilitychange", surRetour);
      window.removeEventListener("focus", surRetour);
    };
  }, [relire]);

  return solde;
}
