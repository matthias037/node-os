import type { Logiciel } from "@/lib/atelier/logiciels";

/**
 * Un constat de la veille. Type PUR : lu par le serveur qui le calcule et par
 * l'écran qui le montre.
 */
export interface Constat {
  /** Stable d'un jour sur l'autre : sert de clé d'affichage. */
  cle: string;
  logiciel: Logiciel;
  /** « 4 factures sont en retard de paiement » */
  titre: string;
  /** Une précision chiffrée, quand il y en a une. */
  detail?: string;
  /** Le libellé du bouton qui lance le travail. */
  action: string;
  /** Ce que l'agent reçoit quand la personne clique — une consigne complète. */
  consigne: string;
  /** L'écran où l'on voit ce dont le constat parle. */
  lien: { href: string; libelle: string };
}
