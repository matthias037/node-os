import { FileCheck2, FileSpreadsheet, Percent, type LucideIcon } from "lucide-react";

/** L'icône de chaque outil gratuit, partout la même. */
export const ICONES_OUTILS: Record<string, LucideIcon> = {
  "verifier-facture": FileCheck2,
  "tva-travaux": Percent,
  "modele-devis-batiment": FileSpreadsheet,
};
