import "server-only";

import { withTenant } from "@/lib/db/tenant";
import { createDocOnTarget, listDocsOnTarget, getDocOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { cibleDeLUtilisateur } from "@/lib/atelier/cible-utilisateur";
import { codeValide } from "@/lib/pointage/sceau";
import { horodatageFrappe, instantFrappe, heureCourte } from "@/lib/pointage/horloge";
import { avancerSynchro } from "@/lib/pointage/horaires";
import {
  reconnaitreBorne,
  salarieDuCode,
  noterEchec,
  noterReussite,
  lireReglages,
} from "@/lib/pointage/depot";
import {
  pointerProduction,
  type DemandeProduction,
  type ResultatProduction,
} from "@/lib/pointage/production";

/**
 * Enregistrer un pointage.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * AVEC QUELS DROITS, ET POURQUOI PAS LE COMPTE DE SERVICE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * La borne n'a pas de session : personne n'est connecté sur le PC de l'entrée.
 * Il faut pourtant écrire dans Frappe.
 *
 * ⚠️  PAS LE COMPTE DE SERVICE, qui porte `System Manager`. Un jeton de borne
 *     recopié sur un papier ouvrirait alors, en pratique, un accès d'écriture
 *     illimité au site du client. C'est la faute que tout le module Autopilot
 *     existe pour empêcher.
 *
 * On écrit donc avec la CLÉ DE LA PERSONNE QUI A INSTALLÉ LA BORNE — la même
 * mécanique que les automatisations. Conséquences voulues :
 *
 *   • la borne n'a jamais plus de droits que le Dirigeant qui l'a posée ;
 *   • son compte désactivé, la borne cesse de fonctionner, sans une ligne de
 *     code de plus.
 *
 * ── Ce que la borne NE fait pas ────────────────────────────────────────────
 *
 * ⚠️  Elle ne lit RIEN d'autre que les pointages du jour de la personne qui
 *     vient de saisir son code, et seulement pour savoir s'il s'agit d'une
 *     arrivée ou d'un départ. Pas la liste du personnel, pas les horaires, pas
 *     les congés. Un poste sans surveillance ne doit rien pouvoir raconter.
 *
 * ── Deux registres, un seul geste ──────────────────────────────────────────
 *
 * `mode` choisit ce qu'on écrit : la PRÉSENCE (`Employee Checkin`, l'assiduité)
 * ou la PRODUCTION (`Timesheet`, le temps passé). Voir `production.ts` pour la
 * raison de ne pas confondre les deux.
 *
 * ── ⚠️  LA PRODUCTION DEMANDE DEUX NUMÉROS ────────────────────────────────
 *
 * La présence tient en un geste : le code suffit, on alterne entrée et sortie.
 * La production, non — il faut savoir SUR QUOI. L'opérateur tape donc son code
 * puis le numéro de sa production, et le même geste ouvre ou referme selon
 * l'état. Pour refermer, la borne demande ensuite les pièces.
 *
 * ⚠️  AUCUNE LISTE D'AFFAIRES N'EST JAMAIS RENDUE. Le numéro est rapproché côté
 *     serveur ; la borne n'apprend que le libellé de CELLE qu'on lui a nommée.
 *     Un poste sans surveillance ne doit pas réciter les chantiers en cours.
 */

export type ModePointage = "presence" | "production";

export type ResultatPointage =
  | {
      ok: true;
      nom: string;
      mode: "presence";
      sens: "arrivee" | "depart";
      heure: string;
      deja: boolean;
    }
  | { ok: true; nom: string; mode: "production"; production: ResultatProduction }
  | { ok: false; motif: string };

/** Deux minutes : le temps qu'il faut pour appuyer deux fois par hésitation. */
const FENETRE_DOUBLON_MS = 2 * 60_000;

export interface DemandePointage {
  mode?: ModePointage;
  production?: DemandeProduction;
}

export async function pointer(
  jeton: string,
  code: string,
  demande: DemandePointage = {},
): Promise<ResultatPointage> {
  const mode: ModePointage = demande.mode ?? "presence";
  // ⚠️  MÊME MESSAGE POUR TOUS LES REFUS D'IDENTIFICATION. Distinguer « borne
  //     inconnue » de « code inconnu » dirait à qui essaie s'il tient au moins
  //     un jeton valide — et transformerait la borne en oracle.
  const refus = { ok: false as const, motif: "Code non reconnu." };

  if (!codeValide(code)) return refus;

  const borne = await reconnaitreBorne(jeton);
  if (!borne) return refus;

  if (borne.bloqueeJusqua && borne.bloqueeJusqua.getTime() > Date.now()) {
    return {
      ok: false,
      motif: "Trop d'essais. Cette borne est suspendue quelques minutes.",
    };
  }

  const salarie = await salarieDuCode(borne.tenantId, code);
  if (!salarie) {
    await noterEchec(borne.tenantId, borne.borneId);
    return refus;
  }

  // À partir d'ici, l'identification a réussi : le compteur d'échecs repart.
  await noterReussite(borne.tenantId, borne.borneId);

  const installateur = await withTenant(borne.tenantId, async (tx) => {
    const { rows } = await tx.query<{ email: string }>(
      "SELECT email FROM users WHERE id = $1",
      [borne.installeePar],
    );
    return rows[0]?.email ?? null;
  });
  if (!installateur) {
    return { ok: false, motif: "Cette borne n'est plus rattachée à un compte. Prévenez votre dirigeant." };
  }

  let cible;
  try {
    cible = await cibleDeLUtilisateur(borne.tenantId, borne.installeePar, installateur);
  } catch {
    return { ok: false, motif: "Cette borne ne peut plus enregistrer. Prévenez votre dirigeant." };
  }

  // ── ⚠️  LE SALARIÉ EXISTE-T-IL ENCORE, ET EST-IL ACTIF ? ─────────────────
  //
  //     Trouvé par l'essai de mise en service, et c'est le genre de défaut qui
  //     ne se voit jamais : FRAPPE N'A PAS VALIDÉ LE LIEN. Un pointage vers
  //     « HR-EMP-ESSAI », salarié qui n'a jamais existé, a été CRÉÉ sans la
  //     moindre erreur — vérifié en production, puis supprimé.
  //
  //     Notre table de codes garde le nom Frappe du salarié. Rien ne la
  //     synchronise : une fiche supprimée, renommée, ou un code qu'on a oublié
  //     de retirer, et la borne enregistrerait chaque jour l'assiduité d'un
  //     fantôme — que personne ne remarquerait avant la paie.
  //
  // ⚠️  ON EXIGE AUSSI « Active ». Un code seul ne doit pas suffire : quelqu'un
  //     qui a quitté l'entreprise et dont le code n'a pas été retiré ne doit
  //     plus pouvoir pointer. C'est la seule barrière qui ne dépend pas d'un
  //     geste administratif qu'on peut oublier.
  let fiche: { name: string; employee_name?: string; status?: string } | null = null;
  try {
    fiche = await getDocOnTarget(cible, "Employee", salarie.employe, [
      "name",
      "employee_name",
      "status",
    ]);
  } catch {
    return { ok: false, motif: "Le pointage n'a pas pu être enregistré. Réessayez." };
  }
  if (!fiche) {
    return { ok: false, motif: "Ce code ne correspond plus à un salarié. Prévenez votre dirigeant." };
  }
  if (fiche.status && fiche.status !== "Active") {
    return { ok: false, motif: "Ce compte n'est plus actif. Prévenez votre dirigeant." };
  }

  // Le nom affiché vient de la fiche, pas de notre copie : un salarié qui s'est
  // marié doit lire son nom d'aujourd'hui sur la borne.
  const nomAffiche = fiche.employee_name?.trim() || salarie.employeNom;

  if (mode === "production") {
    // ⚠️  LE RÉGLAGE EST VÉRIFIÉ ICI, PAS SEULEMENT DANS L'ÉCRAN. La borne est
    //     un client comme un autre : cacher le bouton n'empêche personne de
    //     poster « mode: production ». Une entreprise qui n'a pas ouvert ce
    //     registre ne doit pas voir des feuilles de temps apparaître.
    const reglages = await lireReglages(borne.tenantId);
    if (!reglages.productionActive) {
      return { ok: false, motif: "Le pointage de production n'est pas activé." };
    }
    const dp = demande.production;
    if (!dp) return { ok: false, motif: "Numéro de production manquant." };

    try {
      const production = await pointerProduction(
        {
          cible,
          tenantId: borne.tenantId,
          employe: salarie.employe,
          employeNom: nomAffiche,
          borneNom: borne.nom,
          maintenant: horodatageFrappe(),
        },
        dp,
      );
      return { ok: true, nom: nomAffiche, mode, production };
    } catch (err) {
      console.error("[pointage] production", err);
      return { ok: false, motif: "Le pointage n'a pas pu être enregistré. Réessayez." };
    }
  }

  // ── Arrivée ou départ ? ───────────────────────────────────────────────────
  //
  // On lit les pointages DU JOUR de cette personne : un nombre pair veut dire
  // qu'elle est dehors, donc elle arrive. C'est la règle « entrées et sorties
  // alternées » d'ERPNext, décidée ici pour que la borne n'ait qu'UN bouton.
  const debutJour = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());

  let duJour: Array<{ name: string; time: string; log_type?: string }> = [];
  try {
    duJour = await listDocsOnTarget(cible, "Employee Checkin", {
      fields: ["name", "time", "log_type"],
      filters: { employee: salarie.employe, time: [">=", `${debutJour} 00:00:00`] },
      orderBy: "time desc",
      limit: 50,
    });
  } catch {
    return { ok: false, motif: "Le pointage n'a pas pu être enregistré. Réessayez." };
  }

  // ⚠️  DOUBLON : deux appuis rapprochés ne font qu'un pointage. Sans cela, une
  //     hésitation devant la borne crée une sortie immédiate après l'arrivée, et
  //     l'assiduité du jour tombe à zéro minute.
  //     ⚠️  `instantFrappe`, et surtout PAS `new Date(...)` : voir horloge.ts.
  //         Lu en UTC, un horodatage de site plaçait chaque pointage deux heures
  //         dans le futur, et TOUS les suivants devenaient des « doublons ».
  const dernier = duJour[0];
  if (dernier && Date.now() - instantFrappe(dernier.time) < FENETRE_DOUBLON_MS) {
    return {
      ok: true,
      nom: nomAffiche,
      mode: "presence",
      sens: dernier.log_type === "OUT" ? "depart" : "arrivee",
      heure: heureCourte(dernier.time),
      deja: true,
    };
  }

  const sens: "arrivee" | "depart" = duJour.length % 2 === 0 ? "arrivee" : "depart";
  const maintenant = horodatageFrappe();

  try {
    await createDocOnTarget(cible, "Employee Checkin", {
      employee: salarie.employe,
      log_type: sens === "arrivee" ? "IN" : "OUT",
      time: maintenant,
      // Trace de l'appareil : indispensable le jour où quelqu'un conteste un
      // pointage. `device_id` est le champ qu'ERPNext prévoit pour cela.
      device_id: `NODEOS-${borne.nom}`.slice(0, 140),
    });
  } catch {
    return { ok: false, motif: "Le pointage n'a pas pu être enregistré. Réessayez." };
  }

  // ⚠️  APRÈS l'écriture, et dans un try à part : le pointage est déjà acquis.
  //     Si l'horaire n'existe pas encore — une entreprise qui pointe sans avoir
  //     activé l'assiduité — cet appel échoue, et ce n'est pas une raison pour
  //     annoncer un échec au salarié qui vient de badger.
  try {
    await avancerSynchro(cible, maintenant);
  } catch {
    /* pas d'horaire posé, ou pas le droit : l'assiduité se rattrapera au bouton */
  }

  return {
    ok: true,
    nom: nomAffiche,
    mode: "presence",
    sens,
    heure: heureCourte(maintenant),
    deja: false,
  };
}


/**
 * Ce que la borne a besoin de savoir pour s'afficher.
 *
 * ⚠️  ELLE NE RÉVÈLE RIEN QUE LE JETON NE DONNE DÉJÀ. Le nom de l'entreprise et
 *     celui de la borne servent à ce que l'écran d'accueil ne soit pas anonyme —
 *     et à ce qu'on voie du premier coup d'œil qu'une borne a été configurée sur
 *     le mauvais site. Aucune donnée de personne ne passe par ici : ni la liste
 *     du personnel, ni les pointages, ni même le nombre de salariés.
 *
 * ⚠️  Le refus est MUET, comme celui du pointage : `null`, sans distinguer un
 *     jeton inconnu d'une borne désactivée.
 */
export interface ConfigurationBorne {
  entreprise: string;
  borne: string;
  longueurCode: number;
  production: boolean;
}

export async function configurationBorne(jeton: string): Promise<ConfigurationBorne | null> {
  const borne = await reconnaitreBorne(jeton);
  if (!borne) return null;

  const [reglages, entreprise] = await Promise.all([
    lireReglages(borne.tenantId),
    withTenant(borne.tenantId, async (tx) => {
      const { rows } = await tx.query<{ name: string }>("SELECT name FROM tenants WHERE id = $1", [
        borne.tenantId,
      ]);
      return rows[0]?.name ?? "";
    }),
  ]);

  return {
    entreprise,
    borne: borne.nom,
    longueurCode: reglages.longueurCode,
    production: reglages.productionActive,
  };
}
