"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Ce que la PASTILLE des nouveaux messages sait : combien sont arrivés depuis
 * le dernier passage de la personne, et dans quelle boîte.
 *
 * Calqué sur `lib/marches/use-nouveautes.ts`, avec la même discipline — et UNE
 * différence, assumée plus bas.
 *
 * ── Quand il relit ──────────────────────────────────────────────────────────
 *
 *   • à l'ouverture de l'écran ;
 *   • au retour sur l'onglet, si la dernière lecture est vieille ;
 *   • toutes les minutes. La relève IMAP tourne toutes les deux minutes : plus
 *     souvent ne montrerait rien de plus.
 *
 * ── ⚠️  LA DIFFÉRENCE : `enFond` ────────────────────────────────────────────
 *
 * La pastille des marchés ne demande RIEN quand l'onglet est caché — « pas
 * d'appel dans le dos de la personne ». Ici, c'est l'inverse qui est demandé :
 * une notification de nouveau message n'a d'intérêt que lorsqu'on regarde
 * ailleurs. L'écran `/mail` passe donc `enFond: true` et continue de compter
 * onglet caché ; la tuile du launcher, elle, garde la discipline d'origine.
 *
 * Le coût est borné et connu : une requête en base plus un décompte par boîte,
 * au plus une fois par minute et par onglet de messagerie ouvert.
 *
 * ── Une panne ne se montre pas ──────────────────────────────────────────────
 *
 * Si la première lecture échoue, il n'y a pas de pastille (« je ne sais pas »).
 * Si une relecture de routine échoue, la dernière valeur connue reste : une
 * panne passagère ne doit pas faire clignoter la pastille.
 */

export interface NouveautesBoite {
  boiteId: string;
  adresse: string;
  libelle: string;
  nouveaux: number;
}

export interface NouveautesMail {
  total: number;
  boites: NouveautesBoite[];
}

const PERIODE_MS = 60_000;
const entier = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0;

function lu(corps: unknown): NouveautesMail | null {
  if (!corps || typeof corps !== "object") return null;
  const brut = corps as { total?: unknown; boites?: unknown };
  const boites = Array.isArray(brut.boites)
    ? brut.boites.flatMap((b) => {
        const l = (b ?? {}) as Record<string, unknown>;
        return typeof l.boiteId === "string"
          ? [
              {
                boiteId: l.boiteId,
                adresse: typeof l.adresse === "string" ? l.adresse : "",
                libelle: typeof l.libelle === "string" ? l.libelle : "",
                nouveaux: entier(l.nouveaux),
              },
            ]
          : [];
      })
    : [];
  return { total: entier(brut.total), boites };
}

export function useNouveautesDuMail(
  actif: boolean,
  options: { enFond?: boolean } = {},
): NouveautesMail | null {
  const enFond = options.enFond === true;
  const [connu, setConnu] = useState<NouveautesMail | null>(null);
  const luLe = useRef(0);
  const tour = useRef(0);

  const lire = useCallback(async (garderSiPanne: boolean) => {
    const moi = (tour.current += 1);
    luLe.current = Date.now();
    let valeur: NouveautesMail | null = null;
    try {
      const reponse = await fetch("/api/mail/nouveautes", { cache: "no-store" });
      // 503 = « je ne sais pas » : surtout pas un zéro.
      if (reponse.ok) valeur = lu(await reponse.json().catch(() => null));
    } catch {
      valeur = null;
    }
    // Deux lectures se croisent (ouverture, puis routine) : seule la dernière
    // partie compte.
    if (moi !== tour.current) return;
    if (valeur) setConnu(valeur);
    else if (!garderSiPanne) setConnu(null);
  }, []);

  useEffect(() => {
    if (!actif) return;
    // L'état n'est posé qu'APRÈS la réponse du serveur (une lecture, pas un
    // calcul) : c'est le cas que la règle admet.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void lire(false);

    const deRoutine = () => {
      if (!enFond && document.visibilityState !== "visible") return;
      // Deux secondes de marge : une horloge d'une minute ne sonne pas à la
      // milliseconde.
      if (Date.now() - luLe.current >= PERIODE_MS - 2_000) void lire(true);
    };
    const horloge = window.setInterval(deRoutine, PERIODE_MS);
    document.addEventListener("visibilitychange", deRoutine);
    return () => {
      window.clearInterval(horloge);
      document.removeEventListener("visibilitychange", deRoutine);
    };
  }, [actif, enFond, lire]);

  return actif ? connu : null;
}
