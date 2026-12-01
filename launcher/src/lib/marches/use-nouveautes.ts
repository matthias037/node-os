"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Ce que la PASTILLE du menu du CRM sait : combien de marchés sont nouveaux
 * pour la personne, combien de marchés suivis ont bougé.
 *
 * ── Quand elle se relit ─────────────────────────────────────────────────────
 *
 *   • à l'ouverture du CRM ;
 *   • quand la liste des marchés vient d'être lue (`signalerMarchesVus`) : c'est
 *     cette lecture qui remet le compte à zéro, côté serveur ;
 *   • toutes les vingt minutes tant que l'onglet est sous les yeux, et au
 *     retour sur l'onglet si la dernière lecture est plus ancienne. Vingt
 *     minutes : c'est ce que dure la mémoire du serveur sur le BOAMP — relire
 *     plus souvent ne montrerait rien de plus.
 *
 * ⚠️  Un onglet caché ne demande rien : pas d'appel dans le dos de la personne.
 *
 * ⚠️  Une panne ne se montre pas. Si le compte ne se lit pas à l'ouverture, il
 *     n'y a pas de pastille (« je ne sais pas ») ; si une relecture de routine
 *     échoue, la dernière valeur connue reste. Après une lecture de la liste,
 *     en revanche, l'ancienne valeur est fausse à coup sûr : elle est retirée.
 */

/** Le signal « la liste vient d'être lue » : ce que la personne avait de nouveau est maintenant vu. */
export const MARCHES_VUS = "nodeos:marches-vus";

export function signalerMarchesVus(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(MARCHES_VUS));
}

export interface Nouveautes {
  nouveaux: number;
  bouges: number;
}

const PERIODE_MS = 20 * 60_000;
const entier = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0);

/** `actif` : décidé par le serveur (la veille est ouverte à cet espace, et l'écran n'a pas été retiré à la personne). */
export function useNouveautesDesMarches(actif: boolean): Nouveautes | null {
  const [connu, setConnu] = useState<Nouveautes | null>(null);
  const luLe = useRef(0);
  const tour = useRef(0);

  const lire = useCallback(async (garderSiPanne: boolean) => {
    const moi = (tour.current += 1);
    luLe.current = Date.now();
    let lu: Nouveautes | null = null;
    try {
      const reponse = await fetch("/api/crm/marches/nouveautes", { cache: "no-store" });
      if (reponse.ok) {
        const corps = ((await reponse.json().catch(() => null)) ?? {}) as Record<string, unknown>;
        lu = { nouveaux: entier(corps.nouveaux), bouges: entier(corps.bouges) };
      }
    } catch {
      lu = null;
    }
    // Deux lectures se croisent (ouverture, puis signal de la liste) : seule la dernière partie compte.
    if (moi !== tour.current) return;
    if (lu) setConnu(lu);
    else if (!garderSiPanne) setConnu(null);
  }, []);

  useEffect(() => {
    if (!actif) return;
    // L'état n'est posé qu'APRÈS la réponse du serveur (une lecture, pas un calcul) : c'est le cas que la règle admet.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void lire(false);
    const surVus = () => void lire(false);
    const deRoutine = () => {
      // Cinq secondes de marge : une horloge de vingt minutes ne sonne pas à la milliseconde.
      if (document.visibilityState === "visible" && Date.now() - luLe.current >= PERIODE_MS - 5_000) void lire(true);
    };
    const horloge = window.setInterval(deRoutine, PERIODE_MS);
    window.addEventListener(MARCHES_VUS, surVus);
    document.addEventListener("visibilitychange", deRoutine);
    return () => {
      window.clearInterval(horloge);
      window.removeEventListener(MARCHES_VUS, surVus);
      document.removeEventListener("visibilitychange", deRoutine);
    };
  }, [actif, lire]);

  return actif ? connu : null;
}
