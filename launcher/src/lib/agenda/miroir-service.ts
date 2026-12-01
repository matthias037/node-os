import "server-only";

import { randomBytes } from "node:crypto";

import { sourcesOuvertes } from "@/config/connecteurs";
import { AGENDAS, type AgendaComplet } from "@/lib/agenda/fournisseurs-agenda";
import { lecteurDesEnregistres } from "@/lib/agenda/enregistres-depot";
import { lireAgenda, type Lire } from "@/lib/agenda/lecture";
import { lecteurDuPlanning } from "@/lib/planning/depot";
import { CalendrierAbsent, executerMiroir, phraseDuBilan, viderMiroir, type BilanMiroir } from "@/lib/agenda/miroir";
import {
  arreterMiroir,
  depotDuMiroir,
  miroirsARelever,
  noterPasse,
  personneDuMiroir,
  prendreLaPasse,
} from "@/lib/agenda/miroir-depot";
import { LiaisonInutilisable, jetonValide } from "@/lib/comptes-relies/depot";
import { ErreurDeFournisseur, RefusDeJeton, type Renouvellement } from "@/lib/comptes-relies/erreurs";
import { NOM_DU_CALENDRIER, RACCORDS, type Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { horodatageFrappe } from "@/lib/pointage/horloge";
import { ecransRetiresPour } from "@/lib/tenancy/acces-pages";
import { resolveTenantTarget } from "@/lib/tenancy/frappe-target";
import { tenantUrl } from "@/lib/tenancy/site-name";

/**
 * La passe du miroir d'agenda, branchée sur la vraie base, le vrai Frappe et le
 * vrai fournisseur (Outlook, Google Agenda). La logique est dans
 * `lib/agenda/miroir.ts`, qui ne connaît aucun des trois.
 */

/**
 * Le nombre d'appels au fournisseur qu'une passe s'autorise pour UNE personne.
 *
 * Une passe ordinaire en fait un : « l'agenda existe-t-il encore ? ». Celle-ci
 * borne la première, et celle qui suit un import de trois cents relances.
 */
const BUDGET = 120;

export type IssueDePasse =
  /** La passe a tourné jusqu'au bout. */
  | { issue: "faite"; bilan: BilanMiroir }
  /** Rien à faire pour cette personne : miroir coupé, espace fermé, autre passe en cours. */
  | { issue: "ignoree" }
  /** La personne doit agir (relier de nouveau, faire approuver, rallumer). Ce n'est pas une panne. */
  | { issue: "a_la_personne" }
  /** Le fournisseur ou le réseau, momentanément. */
  | { issue: "passagere" }
  /** C'est chez NOUS que cela casse : Frappe injoignable, application refusée, requête mal formée. */
  | { issue: "defaut" };

export interface MoyensDePasse {
  /** L'agenda de la personne chez le fournisseur, pour ce jeton. */
  distant: (jeton: string) => AgendaComplet;
  /** La lecture des fiches de l'entreprise, par son compte de service. */
  lecteur: (tenantId: string) => Promise<Lire>;
  /** Le renouvellement du jeton — remplacé dans les essais, qui ne joignent jamais le fournisseur. */
  renouvellement?: Renouvellement;
  maintenant: Date;
}

/** Les vrais moyens : le vrai fournisseur, le vrai Frappe. Exporté pour l'essai contre une vraie base, qui en remplace deux sur trois. */
export const moyensReels = (fournisseur: Fournisseur): MoyensDePasse => ({
  distant: AGENDAS[fournisseur].distant,
  lecteur: async (tenantId) => {
    const cible = await resolveTenantTarget(tenantId);
    return (doctype, params) => listDocsOnTarget(cible, doctype, params);
  },
  maintenant: new Date(),
});

/**
 * Une passe du miroir pour UNE personne, chez UN fournisseur.
 *
 * ── Qui lit quoi ────────────────────────────────────────────────────────────
 *
 * Les échéances sont lues par le compte de service de l'entreprise, filtrées
 * sur la personne — exactement comme l'abonnement d'agenda (`lireAgenda`), avec
 * les mêmes règles : le forfait, le rôle, les écrans que le Dirigeant a retirés.
 * Une source cochée hier et fermée aujourd'hui disparaît de l'agenda à cette
 * passe-ci.
 *
 * ── Une panne n'efface rien ────────────────────────────────────────────────
 *
 * ⚠️  Si Frappe ne répond pas, la passe s'arrête AVANT de toucher à l'agenda.
 *     Lire « aucune échéance » d'un Frappe en panne et l'appliquer viderait le
 *     calendrier de la personne.
 */
export async function passeDuMiroir(
  tenantId: string,
  userId: string,
  fournisseur: Fournisseur,
  moyens: MoyensDePasse = moyensReels(fournisseur),
): Promise<IssueDePasse> {
  const agenda = AGENDAS[fournisseur];
  if (!(await agenda.ouvert(tenantId))) return { issue: "ignoree" };
  const p = await personneDuMiroir(tenantId, userId, fournisseur);
  if (!p || !p.actif) return { issue: "ignoree" };
  if (!(await prendreLaPasse(tenantId, p.compteId))) return { issue: "ignoree" };

  const nom = RACCORDS[fournisseur].nom;
  const noter = (succes: boolean, detail: string, aJour?: number) => noterPasse(tenantId, p.compteId, { succes, detail, aJour });
  const arreter = async (motif: string): Promise<IssueDePasse> => {
    await arreterMiroir(tenantId, p.compteId, motif);
    await noter(false, motif);
    return { issue: "a_la_personne" };
  };

  try {
    const { jeton, portees } = await jetonValide(tenantId, userId, fournisseur, moyens.maintenant, { renouvellement: moyens.renouvellement });
    if (!agenda.agendaAccorde(portees)) return await arreter(agenda.motifs.accord);

    const retires = await ecransRetiresPour({ tenantId, userId, isManager: p.estDirigeant });
    const ouvertes = new Set(
      sourcesOuvertes({ plan: p.plan, estDirigeant: p.estDirigeant, ecransRetires: retires }).map((s) => s.cle),
    );

    const aujourdhui = horodatageFrappe(moyens.maintenant).slice(0, 10);
    const contexte = { domaine: p.site, lienDe: (chemin: string) => tenantUrl(p.site, chemin) };
    const { elements, ecartees } = await lireAgenda({
      lire: await moyens.lecteur(tenantId),
      courriel: p.courriel,
      sources: p.sources.filter((s) => ouvertes.has(s)),
      contexte,
      aujourdhui,
      enregistres: lecteurDesEnregistres(tenantId, userId, contexte),
      planning: lecteurDuPlanning(tenantId, contexte),
    });
    if (ecartees.length > 0) {
      console.error(`[agenda-miroir] ${p.site} : source(s) refusée(s) par Frappe — ${ecartees.join(", ")}`);
    }

    const bilan = await executerMiroir({
      distant: moyens.distant(jeton),
      depot: depotDuMiroir(tenantId, p.compteId),
      nom: NOM_DU_CALENDRIER,
      calendrier: p.calendrier,
      elements,
      budget: BUDGET,
      transaction: () => randomBytes(16).toString("hex"),
      aujourdhui,
    });
    await noter(true, phraseDuBilan(bilan), bilan.aJour);
    return { issue: "faite", bilan };
  } catch (err) {
    if (err instanceof LiaisonInutilisable) {
      await noter(false, err.message);
      return { issue: "a_la_personne" };
    }
    if (err instanceof CalendrierAbsent) return await arreter(agenda.motifs.calendrier);
    if (err instanceof ErreurDeFournisseur) {
      if (err.nature === "boite") return await arreter(agenda.motifs.boite);
      if (err.nature === "droit") return await arreter(agenda.motifs.accord);
      if (err.nature === "trop" || err.nature === "panne" || err.nature === "jeton") {
        // « jeton » ici : le fournisseur vient de refuser un jeton que nous
        // tenions pour valide. Le prochain renouvellement dira si la liaison est
        // rompue ; d'ici là, rien n'indique que la personne ait quoi que ce soit
        // à faire.
        await noter(false, `${nom} n'a pas répondu comme attendu : un nouvel essai aura lieu dans quelques minutes.`);
        return { issue: "passagere" };
      }
      // Requête refusée dans sa forme, service non activé pour notre application,
      // conflit inattendu : c'est notre code ou notre réglage.
      console.error(`[agenda-miroir] ${p.site} : requête refusée par ${nom} (${err.statut} ${err.code})`);
      await noter(false, `${nom} a refusé une écriture de NØDE OS : nous regardons pourquoi.`);
      return { issue: "defaut" };
    }
    if (err instanceof RefusDeJeton) {
      if (err.nature === "passager") {
        await noter(false, `${nom} est momentanément indisponible : un nouvel essai aura lieu dans quelques minutes.`);
        return { issue: "passagere" };
      }
      // Notre application est refusée : secret expiré, identifiants absents.
      console.error(`[agenda-miroir] l'application NØDE OS est refusée par ${nom} (${err.code} ${err.numeros.join(",")})`);
      await noter(false, `La liaison de NØDE OS avec ${nom} est momentanément interrompue de notre côté : nous la rétablissons.`);
      return { issue: "defaut" };
    }
    console.error(`[agenda-miroir] ${p.site} : passe interrompue`, err);
    await noter(false, "NØDE OS n'a pas pu lire vos échéances : un nouvel essai aura lieu dans quelques minutes.");
    return { issue: "defaut" };
  }
}

/**
 * Retire de l'agenda ce que le miroir y a écrit — quand la personne l'arrête,
 * ou délie son compte. Au mieux : si le fournisseur refuse, on le dit et on
 * s'arrête.
 *
 * ── L'agenda lui-même ───────────────────────────────────────────────────────
 *
 * Chez Microsoft il reste : la personne a pu y ajouter les siens, et nous
 * saurons le retrouver par son nom. Chez Google nous ne le pouvons pas : laissé
 * là, il resterait pour toujours, et une nouvelle liaison en créerait un second.
 * Il est donc supprimé — mais SEULEMENT s'il est vide une fois nos échéances
 * retirées. Un agenda où la personne a écrit n'est jamais supprimé.
 *
 * @returns `true` si tout a été retiré.
 */
export async function retirerLesEcheances(
  tenantId: string,
  userId: string,
  fournisseur: Fournisseur,
  moyens: MoyensDePasse = moyensReels(fournisseur),
): Promise<boolean> {
  const p = await personneDuMiroir(tenantId, userId, fournisseur);
  if (!p) return true;
  try {
    const { jeton } = await jetonValide(tenantId, userId, fournisseur, moyens.maintenant, { renouvellement: moyens.renouvellement });
    const distant = moyens.distant(jeton);
    const depot = depotDuMiroir(tenantId, p.compteId);
    const restants = await viderMiroir({ distant, depot, calendrier: p.calendrier, budget: 400 });
    if (restants === 0 && p.calendrier && distant.estVide && (await distant.estVide(p.calendrier))) {
      await distant.supprimerCalendrier(p.calendrier);
      await depot.poserCalendrier(null);
    }
    return restants === 0;
  } catch (err) {
    console.error(`[agenda-miroir] ${p.site} : échéances non retirées de l'agenda`, err instanceof Error ? err.name : err);
    return false;
  }
}

// ── La passe de fond ────────────────────────────────────────────────────────

export interface BilanGlobal {
  miroirs: number;
  /** Écritures faites chez les fournisseurs (ajouts, corrections, retraits). */
  ecritures: number;
  /** Personnes qui doivent agir : liaison rompue, calendrier supprimé. Pas une panne. */
  aLaPersonne: number;
  passageres: number;
  /** Ce qui casse chez NOUS — c'est sur ce nombre que l'ordonnanceur alerte. */
  erreurs: number;
  /** Fin de la passe, ISO. */
  fin: string;
}

let passeGlobale: Promise<BilanGlobal> | null = null;
let dernier: BilanGlobal | null = null;

/** Le bilan de la DERNIÈRE passe : la route répond avant de travailler, un 200 ne dit rien de ce qu'elle a réussi. */
export function dernierBilanGlobal(): BilanGlobal | null {
  return dernier;
}

/** La passe de l'ordonnanceur : tous les miroirs en service, l'un après l'autre. `null` si une passe tourne déjà. */
export function lancerPasseGlobale(): Promise<BilanGlobal> | null {
  if (passeGlobale) return null;
  passeGlobale = (async (): Promise<BilanGlobal> => {
    const aRelever = await miroirsARelever();
    const total: BilanGlobal = { miroirs: aRelever.length, ecritures: 0, aLaPersonne: 0, passageres: 0, erreurs: 0, fin: "" };
    for (const { tenantId, userId, fournisseur } of aRelever) {
      try {
        const r = await passeDuMiroir(tenantId, userId, fournisseur);
        if (r.issue === "faite") total.ecritures += r.bilan.crees + r.bilan.modifies + r.bilan.supprimes;
        else if (r.issue === "a_la_personne") total.aLaPersonne++;
        else if (r.issue === "passagere") total.passageres++;
        else if (r.issue === "defaut") total.erreurs++;
      } catch (err) {
        // Une personne en défaut ne doit pas priver les suivantes de leur agenda.
        total.erreurs++;
        console.error(`[agenda-miroir] entreprise ${tenantId} : passe interrompue`, err);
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
