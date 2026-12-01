import "server-only";

import { CAPACITES, capaciteAccordee } from "@/config/microsoft365";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { deposerCarnet } from "@/lib/contacts/depot";
import { issueDeLecture, lireCarnetGoogle, lireCarnetOutlook, type CarnetLu } from "@/lib/contacts/lecture";
import { contactsAccordes } from "@/lib/google-agenda/oauth";
import { clientGraph } from "@/lib/microsoft365/graph";

/**
 * Au retour du fournisseur : lire le carnet UNE FOIS, et le déposer pour que la
 * personne le relise.
 *
 * ── Ce qui n'est PAS fait ici, et c'est le point ───────────────────────────
 *
 * Le jeton n'est ni enregistré, ni renouvelable : il a été demandé sans de quoi
 * le renouveler, il sert à cette lecture, puis il est abandonné. Rien dans
 * `comptes_relies` n'est touché — relire son carnet ne doit ni créer une
 * liaison, ni remplacer celle de l'agenda par un jeton qui ne sait que lire des
 * contacts.
 *
 * Rien n'entre dans le CRM non plus : le carnet attend, et la personne choisit.
 */

/**
 * Ce que l'écran dira. Une clé de sa table de phrases (`config/contacts-import.ts`),
 * jamais un texte de fournisseur.
 *
 *   • `vide` : le carnet est vide — ou ne contient personne qu'on puisse joindre ;
 *   • `contacts_refuses` : la personne n'a pas donné l'autorisation de lire ses contacts.
 */
export const ISSUES_D_IMPORT = ["pret", "vide", "contacts_refuses", "accord_requis", "pas_active", "sans_boite", "indisponible", "refuse"] as const;
export type IssueDImport = (typeof ISSUES_D_IMPORT)[number];

export interface MoyensDImport {
  lire: Record<Fournisseur, (jeton: string) => Promise<CarnetLu>>;
  deposer: typeof deposerCarnet;
}

const CONTACTS_MICROSOFT = CAPACITES.find((c) => c.id === "contacts")!;

const moyensReels: MoyensDImport = {
  lire: {
    google: (jeton) => lireCarnetGoogle(jeton),
    microsoft: (jeton) => lireCarnetOutlook(clientGraph(jeton)),
  },
  deposer: deposerCarnet,
};

/** L'autorisation de lire les contacts a-t-elle VRAIMENT été donnée ? Vérifié sur ce que le fournisseur a rendu. */
export function lectureAccordee(fournisseur: Fournisseur, portees: readonly string[]): boolean {
  return fournisseur === "google" ? contactsAccordes(portees) : capaciteAccordee(portees, CONTACTS_MICROSOFT);
}

export async function lireEtDeposerLeCarnet(
  o: { tenantId: string; userId: string; fournisseur: Fournisseur; jeton: string; portees: readonly string[]; compte: string },
  moyens: MoyensDImport = moyensReels,
): Promise<IssueDImport> {
  // Chez Google, la ligne se décoche sur l'écran de consentement : sans elle,
  // la lecture serait refusée — autant le dire tout de suite, et avec les bons mots.
  if (!lectureAccordee(o.fournisseur, o.portees)) return "contacts_refuses";

  let carnet: CarnetLu;
  try {
    carnet = await moyens.lire[o.fournisseur](o.jeton);
  } catch (err) {
    const issue = issueDeLecture(err);
    if (issue === "refuse" || issue === "pas_active") {
      // Ce qui casse chez NOUS se journalise ; jamais le jeton, jamais une adresse.
      const e = err as { nature?: unknown; statut?: unknown; code?: unknown };
      console.error(`[contacts] lecture ${o.fournisseur} refusée (${String(e?.nature ?? "?")} ${String(e?.statut ?? "?")} ${String(e?.code ?? "").slice(0, 60)})`);
    }
    return issue;
  }

  // Un carnet vide ne laisse rien derrière lui : il n'y aurait rien à relire.
  if (carnet.contacts.length === 0) return "vide";

  await moyens.deposer({
    tenantId: o.tenantId,
    userId: o.userId,
    fournisseur: o.fournisseur,
    compte: o.compte,
    contacts: carnet.contacts,
    tronque: carnet.tronque,
  });
  return "pret";
}
