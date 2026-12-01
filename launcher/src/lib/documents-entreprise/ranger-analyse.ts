import "server-only";

import type { PlanId } from "@/config/plans";
import { analyseEnDocx, nomDuDocument, TYPE_DOCX } from "@/lib/autopilot/analyse-docx";
import { creerDossier, deposer, documentsOuverts, MOYENS_REELS } from "@/lib/documents-entreprise/service";

/**
 * Ranger un texte d'analyse en document Word dans les Documents d'entreprise,
 * dans un dossier nommé (créé la première fois) — partagé par l'atelier
 * d'Autopilot et par MarketSeek (26/10/2026).
 *
 * Toutes les règles du dépôt restent celles de `deposer` : Dirigeant seul,
 * fonction ouverte à l'espace, doublon refusé. Lève `RefusDeDocument`.
 */

interface Qui {
  tenantId: string;
  tenantName: string;
  userId: string;
  plan: PlanId;
  isManager: boolean;
}

const lecteur = (q: Qui) => ({ tenantId: q.tenantId, userId: q.userId, plan: q.plan, isManager: q.isManager });

/** La question « garder en document ? » a-t-elle lieu d'être pour cette personne ? */
export function rangementPossible(q: Qui): boolean {
  return q.isManager && documentsOuverts(lecteur(q), MOYENS_REELS);
}

export async function rangerEnDocument(
  q: Qui,
  p: { consigne: string; texte: string; dossier: string; date?: Date; genre?: string; auteur?: string },
): Promise<{ nom: string; dossier: string }> {
  const l = lecteur(q);
  const dossiers = await MOYENS_REELS.dossiers!.lister(q.tenantId);
  const existant = dossiers.find((d) => d.parentId === null && d.nom.toLowerCase() === p.dossier.toLowerCase());
  const dossierId = existant?.id ?? (await creerDossier(l, { nom: p.dossier, parentId: null }));
  const date = p.date ?? new Date();
  const octets = await analyseEnDocx({ consigne: p.consigne, texte: p.texte, entreprise: q.tenantName, date, genre: p.genre, auteur: p.auteur });
  const doc = await deposer(l, { nom: nomDuDocument(p.consigne, date, p.genre), type: TYPE_DOCX, octets, tiers: false, dossierId });
  return { nom: doc.nom, dossier: p.dossier };
}
