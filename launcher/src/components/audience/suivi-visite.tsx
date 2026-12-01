"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

import { useConsentement } from "@/components/rgpd/consentement-provider";
import { CHEMINS_PUBLICS } from "@/lib/audience/chemins";
import { estInterne, estPilote, provenanceDeLOnglet } from "@/lib/audience/onglet";

/**
 * Compte l'affichage d'une page publique.
 *
 * ── Pourquoi il n'attend AUCUN consentement ─────────────────────────────────
 *
 * Le comptage relève de l'exemption prévue pour la mesure d'audience
 * strictement interne : rien n'identifie le visiteur, rien ne sort chez un
 * tiers, rien ne permet de le suivre ailleurs. C'est ce qui fait sa valeur —
 * il voit TOUS les visiteurs, y compris ceux qui refusent les cookies, que
 * Google ne comptera jamais.
 *
 * L'exemption dispense du consentement, pas du droit de s'y opposer : la
 * finalité « Mesure d'audience interne » reste désactivable dans les réglages,
 * et ce composant respecte ce choix.
 *
 * ── Ce qui part avec le comptage (11/10/2026) ───────────────────────────────
 *
 * D'où la visite ARRIVE : le nom du site d'origine, ou l'étiquette d'un lien
 * que nous avons diffusé (`?s=…`). Jamais la page d'origine, jamais une
 * recherche. Le serveur n'en garde qu'un compteur par jour et par provenance,
 * et seulement à la première page de la visite.
 *
 * ── Ce qui n'est PAS compté ─────────────────────────────────────────────────
 *
 * Nos propres visites : un navigateur qui a ouvert l'espace d'exploitation est
 * marqué « interne » (`lib/audience/onglet`) et ne compte plus. Sans cela, sur
 * un site qui reçoit quatre visites par jour, nos vérifications faisaient la
 * moitié du chiffre.
 *
 * ── Pourquoi un composant client ────────────────────────────────────────────
 *
 * Les gabarits serveur ne se réexécutent pas lors d'une navigation côté client :
 * posé là, le compteur n'aurait vu que la première page de chaque visite.
 * Même raisonnement que `SuiviEcran`.
 */
export function SuiviVisite() {
  const chemin = usePathname();
  // Le consentement est lu ici plutôt que reçu en propriété : ce composant vit
  // sous le fournisseur, et une propriété obligerait chaque appelant à savoir
  // quelle finalité le gouverne — donc à pouvoir se tromper.
  const { actif, pret } = useConsentement();

  useEffect(() => {
    if (!pret || !actif.mesureInterne) return;
    if (!chemin || !CHEMINS_PUBLICS.has(chemin)) return;
    // Ni nous, ni un navigateur piloté par un programme.
    if (estInterne() || estPilote()) return;

    // Établie à la PREMIÈRE page de l'onglet, relue ensuite : trois pages plus
    // loin, le « site d'origine » serait notre propre page.
    const provenance = provenanceDeLOnglet();

    // `keepalive` : la requête survit à la navigation qui la déclenche. Sans
    // lui, quitter rapidement une page annulerait sa mesure — et ce sont
    // justement les pages qu'on quitte vite qu'il faut repérer.
    void fetch("/api/telemetrie/visite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chemin, referent: provenance?.referent ?? "", campagne: provenance?.campagne ?? "" }),
      keepalive: true,
    }).catch(() => {
      // Silencieux : une mesure perdue ne doit jamais se voir à l'écran.
    });
  }, [chemin, actif.mesureInterne, pret]);

  return null;
}
