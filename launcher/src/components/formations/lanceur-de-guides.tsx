"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import type { Visite } from "@/config/visites";
import { MoteurDeVisite } from "@/components/visite/visite-guidee";
import { guideAJouer, type DemandeDeGuide } from "@/lib/formations/guides";

export type { DemandeDeGuide };

/**
 * Jouer un guide À LA DEMANDE : une visite guidée lancée depuis les
 * Formations, ou le « Montrez-moi » d'un exercice.
 *
 * Demande du 19/10/2026 : « que les visites guidées et l'accompagnement soient
 * directement accessibles depuis l'onglet Formations ». Monté une fois, à la
 * racine, comme l'accompagnement : le guide traverse les écrans (la liste, puis
 * le formulaire) et ne peut pas vivre dans la page qui l'a demandé.
 *
 * ── Hors du réglage des visites ─────────────────────────────────────────────
 *
 * `VISITES_GUIDEES_ESPACES` décide des visites qui se PROPOSENT d'elles-mêmes.
 * Ici, rien ne se propose : la personne a cliqué « Lancer ». Comme les guides de
 * l'accompagnement, ce lanceur n'en dépend pas.
 *
 * ── Le retour ───────────────────────────────────────────────────────────────
 *
 * Lancé d'un exercice, le guide ramène à l'étape de la formation quand il se
 * ferme : la personne n'a plus qu'à cliquer « Vérifier ».
 */

const EVENEMENT = "nodeos:guide";

export function lancerGuide(demande: DemandeDeGuide): void {
  window.dispatchEvent(new CustomEvent<DemandeDeGuide>(EVENEMENT, { detail: demande }));
}

export function LanceurDeGuides() {
  const router = useRouter();
  const [enCours, setEnCours] = useState<{ visite: Visite; retour?: string; numero: number } | null>(null);

  useEffect(() => {
    let numero = 0;
    const surDemande = (e: Event) => {
      const demande = (e as CustomEvent<DemandeDeGuide>).detail;
      const visite = demande ? guideAJouer(demande) : null;
      if (!visite) return;
      numero += 1;
      setEnCours({ visite, retour: demande.retour, numero });
    };
    window.addEventListener(EVENEMENT, surDemande);
    return () => window.removeEventListener(EVENEMENT, surDemande);
  }, []);

  if (!enCours) return null;
  return (
    <MoteurDeVisite
      key={enCours.numero}
      visite={enCours.visite}
      directe
      surIssue={() => undefined}
      surFermeture={() => {
        const retour = enCours.retour;
        setEnCours(null);
        if (retour) router.push(retour);
      }}
    />
  );
}
