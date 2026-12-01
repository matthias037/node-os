"use client";

import { VueDuParcours } from "@/components/admin/mesure-produit";
import type { MesureProduit } from "@/lib/admin/mesure";

/**
 * Le parcours d'inscription de l'espace d'exploitation, sur des chiffres
 * INVENTÉS.
 *
 * L'écran réel lit toutes les entreprises par le rôle d'exploitation : il ne
 * montre rien sur un poste de développement, où aucune base n'est branchée.
 * Cette scène permet d'en juger la lecture — les trois chiffres, les deux
 * chemins, les refus, les provenances — sans une seule donnée réelle.
 *
 * Les chiffres racontent un mois plausible pour un site qui démarre : peu de
 * monde, un chemin par e-mail qui bloque au code, un lien diffusé chez un
 * partenaire qui amène les deux seules inscriptions.
 */
const EXEMPLE: MesureProduit["funnel"] = {
  fenetreJours: 30,
  visiteurs: 64,
  essais: 21,
  aboutis: 9,
  tauxConversionPct: 14,
  tauxDesEssaisPct: 43,
  parEmail: {
    engages: 12,
    marches: [
      { libelle: "Code envoyé", atteint: 10 },
      { libelle: "Code validé", atteint: 5 },
    ],
    aboutis: 4,
  },
  parFournisseur: {
    engages: 9,
    marches: [{ libelle: "Revenus du fournisseur", atteint: 7 }],
    aboutis: 5,
  },
  refus: [
    { etape: "code", motif: "code_faux", libelle: "Code incorrect", n: 6 },
    { etape: "adresse", motif: "adresse_deja_utilisee", libelle: "Adresse déjà rattachée à un espace", n: 2 },
    { etape: "fournisseur", motif: "annule", libelle: "Annulé sur l'écran du fournisseur", n: 2 },
    { etape: "espace", motif: "mot_de_passe_faible", libelle: "Mot de passe trop faible", n: 1 },
  ],
  sources: [
    { source: "direct", libelle: "Accès direct", visites: 58, ouvertures: 31, inscriptions: 3 },
    { source: "google", libelle: "Google", visites: 41, ouvertures: 14, inscriptions: 2 },
    { source: "linkedin", libelle: "LinkedIn", visites: 23, ouvertures: 9, inscriptions: 1 },
    { source: "c:capeb-71", libelle: "Lien « capeb-71 »", visites: 12, ouvertures: 8, inscriptions: 3 },
    { source: "annuaire-artisans.fr", libelle: "annuaire-artisans.fr", visites: 4, ouvertures: 2, inscriptions: 0 },
  ],
  avantFiabilite: true,
  fiableDepuis: "2026-10-12",
  etapes: [],
  parPlan: [],
};

export function TemoinMesure() {
  return (
    <div className="space-y-6">
      <VueDuParcours funnel={EXEMPLE} />
    </div>
  );
}
