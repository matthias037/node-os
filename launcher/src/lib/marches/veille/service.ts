import "server-only";

import { createDocOnTarget, getDocOnTarget, listDocsOnTarget, updateDocOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { suitesDe } from "@/lib/marches/boamp";
import { veilleOuverteA } from "@/lib/marches/ouverture";
import { espacesQuiSuivent, noterLesSuites, suivisAVeiller } from "@/lib/marches/suivis";
import type { AffaireDuCrm, RelanceDuCrm } from "@/lib/marches/veille/affaire";
import { veillerSurLEspace, type Atelier, type BilanDeVeille } from "@/lib/marches/veille/passe";
import { resolveTenantTarget, type FrappeTarget } from "@/lib/tenancy/frappe-target";

/**
 * La veille des marchés suivis, branchée sur la vraie base, le vrai BOAMP et le
 * vrai Frappe. Toute la logique est dans `passe.ts` et `affaire.ts`, qui ne
 * connaissent aucun des trois.
 *
 * ── Qui écrit, et où ────────────────────────────────────────────────────────
 *
 * Le compte de SERVICE, dans le site de l'entreprise (`resolveTenantTarget`) :
 * une tâche de fond n'a ni navigateur ni session. C'est le chemin des tâches
 * de fond (`lib/frappe-sync/frappe-writer`), jamais celui des routes — qui,
 * sans requête d'un client, écrirait dans le site d'un autre.
 *
 * ⚠️  Il n'écrit que dans l'affaire que l'entreprise a elle-même rattachée au
 *     marché en le suivant, dans ses relances, et dans une note : trois types
 *     de documents, retrouvés par le NOM de cette affaire.
 */

const TITRE_MAX = 140;

/**
 * Ce que la veille lit et écrit dans le CRM d'UNE entreprise : son affaire, ses
 * relances, ses notes. Exporté pour l'essai contre un vrai Frappe
 * (`./ops/essai-marches-frappe.sh`), qui éprouve ces gestes-ci et non des doubles.
 */
export function gestesDuCrm(cible: FrappeTarget): Pick<Atelier, "affaire" | "relances" | "ecrireAffaire" | "ecrireRelance" | "noteExiste" | "creerNote"> {
  const deLAffaire = (affaire: string) => [
    ["reference_doctype", "=", "CRM Deal"],
    ["reference_docname", "=", affaire],
  ];
  return {
    affaire: (nom) => getDocOnTarget<AffaireDuCrm>(cible, "CRM Deal", nom),
    relances: (affaire) => listDocsOnTarget<RelanceDuCrm>(cible, "CRM Task", { fields: ["name", "title", "status", "due_date", "description"], filters: deLAffaire(affaire), limit: 50 }),
    ecrireAffaire: (nom, champs) => updateDocOnTarget(cible, "CRM Deal", nom, champs),
    ecrireRelance: (nom, champs) => updateDocOnTarget(cible, "CRM Task", nom, champs),
    // Le titre est coupé comme Frappe le garde (140 caractères) des DEUX côtés : cherché autrement qu'il est écrit, il ne serait jamais retrouvé, et la note se redoublerait.
    noteExiste: async (affaire, titre) => (await listDocsOnTarget<{ name: string }>(cible, "FCRM Note", { fields: ["name"], filters: [...deLAffaire(affaire), ["title", "=", titre.slice(0, TITRE_MAX)]], limit: 1 })).length > 0,
    creerNote: async (affaire, note) => {
      await createDocOnTarget(cible, "FCRM Note", { title: note.titre.slice(0, TITRE_MAX), content: note.contenu, reference_doctype: "CRM Deal", reference_docname: affaire });
    },
  };
}

/** La passe d'une entreprise, branchée sur sa base, son site et le BOAMP. */
export async function atelierDe(tenantId: string): Promise<Atelier> {
  return {
    ...gestesDuCrm(await resolveTenantTarget(tenantId)),
    suivis: () => suivisAVeiller(tenantId),
    suites: suitesDe,
    retenir: (annonce, n) => noterLesSuites(tenantId, annonce, n),
  };
}

export interface BilanGlobal extends BilanDeVeille {
  espaces: number;
  /** Fin de la passe, ISO. */
  fin: string;
}

let passeGlobale: Promise<BilanGlobal> | null = null;
let dernier: BilanGlobal | null = null;

/** Le bilan de la DERNIÈRE passe — ce sur quoi l'ordonnanceur alerte : la route répond avant de travailler. */
export function dernierBilanDeVeille(): BilanGlobal | null {
  return dernier;
}

/**
 * La passe de l'ordonnanceur : les entreprises à qui la veille est ouverte et
 * qui suivent au moins un marché, l'une après l'autre. `null` si une passe
 * tourne déjà.
 */
export function lancerLaVeille(maintenant: Date = new Date()): Promise<BilanGlobal> | null {
  if (passeGlobale) return null;
  passeGlobale = (async (): Promise<BilanGlobal> => {
    const espaces = (await espacesQuiSuivent()).filter(veilleOuverteA);
    const total: BilanGlobal = { espaces: espaces.length, suivis: 0, bouges: 0, recales: 0, erreurs: 0, fin: "" };
    for (const tenantId of espaces) {
      try {
        const b = await veillerSurLEspace(await atelierDe(tenantId), maintenant);
        total.suivis += b.suivis;
        total.bouges += b.bouges;
        total.recales += b.recales;
        total.erreurs += b.erreurs;
      } catch (err) {
        // Une entreprise en défaut (site injoignable, BOAMP muet à ce moment-là) ne prive pas les suivantes.
        total.erreurs += 1;
        console.error(`[marches-veille] entreprise ${tenantId} : passe interrompue`, err instanceof Error ? err.message : err);
      }
    }
    total.fin = new Date().toISOString();
    dernier = total;
    return total;
  })().finally(() => {
    passeGlobale = null;
  });
  return passeGlobale;
}
