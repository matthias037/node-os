import "server-only";

import { callMethodOnTarget } from "@/lib/frappe-sync/frappe-writer";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";
import { AFFAIRE_EN_COURS, RELANCE_A_FAIRE } from "@/config/crm";
import { ecranRetire } from "@/lib/atelier/comme-l-ecran";
import type { Logiciel } from "@/lib/atelier/logiciels";
import type { Constat } from "@/lib/veille/types";

/**
 * La veille : ce qui demande l'attention de la personne, AUJOURD'HUI.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * DES CONSTATS, PAS DES SUGGESTIONS DE MODÈLE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Un assistant « proactif » se fabrique d'ordinaire en demandant à un modèle de
 * regarder les données et de dire ce qu'il en pense. Trois défauts, tous
 * rédhibitoires ici :
 *
 *   • cela COÛTE — un tour de modèle par personne et par jour, facturé à un
 *     client qui n'a rien demandé ;
 *   • cela VARIE — la même base rend « 4 factures en retard » un jour et « 3 »
 *     le lendemain, selon ce que le modèle a jugé digne d'être dit ;
 *   • cela S'INVENTE — un chiffre qu'un dirigeant lit chaque matin sans le
 *     vérifier ne peut pas venir d'un modèle.
 *
 * Chaque constat ci-dessous est donc une REQUÊTE : un compte exact, calculé par
 * la base, avec les droits de la personne. Zéro crédit, zéro variation. Le
 * modèle n'intervient qu'ensuite, et seulement si la personne clique
 * « Préparer » : là commence un travail, et là commence la facturation.
 *
 * ⚠️  LUS AVEC LA CLÉ DE LA PERSONNE. Un salarié qui ne voit pas les factures
 *     n'apprend pas, par un constat, combien sont en retard : la lecture est
 *     refusée, et le constat n'existe simplement pas pour lui.
 */

export type { Constat };

interface Lecture {
  cible: FrappeTarget;
  ecransRetires: readonly string[];
}

/** La date à Paris, décalée de `jours` : « 2026-10-01 ». */
export function jourDeParis(jours = 0, maintenant = new Date()): string {
  // ⚠️  EN HEURE MURALE, pas en UTC : à deux heures du matin à Paris, la date
  //     UTC est encore celle de la veille, et tous les seuils se décaleraient
  //     d'un jour une nuit sur deux.
  const iso = new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(maintenant);
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + jours);
  return d.toISOString().slice(0, 10);
}

function euros(n: number): string {
  return n.toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
}

function pluriel(n: number, un: string, plusieurs: string): string {
  return n > 1 ? plusieurs : un;
}

/** Un compte — et, sur demande, une somme — calculés par la base. `null` si la lecture est refusée. */
async function compter(
  l: Lecture,
  doctype: string,
  filtres: unknown,
  somme?: string,
): Promise<{ nombre: number; total: number } | null> {
  if (ecranRetire(doctype, l.ecransRetires)) return null;
  try {
    const lignes = await callMethodOnTarget<Record<string, unknown>[]>(l.cible, "frappe.client.get_list", {
      doctype,
      fields: ["count(name) as nombre", ...(somme ? [`sum(${somme}) as total`] : [])],
      filters: filtres,
      limit_page_length: 1,
    });
    const ligne = Array.isArray(lignes) ? lignes[0] : undefined;
    return { nombre: Number(ligne?.nombre ?? 0), total: Number(ligne?.total ?? 0) };
  } catch {
    // Pas le droit, ou logiciel non installé sur ce site : aucun constat.
    return null;
  }
}

type Detecteur = (l: Lecture) => Promise<Constat | null>;

const DETECTEURS: Record<Logiciel, Detecteur[]> = {
  crm: [
    async (l) => {
      const r = await compter(l, "CRM Lead", [
        ["status", "=", "New"],
        ["creation", "<", jourDeParis(-3)],
      ]);
      if (!r?.nombre) return null;
      return {
        cle: "crm.pistes_jamais_contactees",
        logiciel: "crm",
        titre: `${r.nombre} ${pluriel(r.nombre, "piste n'a jamais été contactée", "pistes n'ont jamais été contactées")}`,
        detail: "Créées il y a plus de trois jours, toujours à l'état « Nouvelle ».",
        action: "Préparer le premier contact",
        consigne:
          "Regarde les dix plus anciennes pistes à l'état « Nouvelle », et pour chacune prépare le premier " +
          "contact : un message si elle a une adresse e-mail, sinon une relance pour l'appeler. " +
          "Demande-moi tous les gestes en une fois.",
        lien: { href: "/crm/pistes", libelle: "Voir les pistes" },
      };
    },
    async (l) => {
      const r = await compter(l, "CRM Deal", [
        ["status", "in", AFFAIRE_EN_COURS],
        ["modified", "<", jourDeParis(-14)],
      ]);
      if (!r?.nombre) return null;
      return {
        cle: "crm.affaires_immobiles",
        logiciel: "crm",
        titre: `${r.nombre} ${pluriel(r.nombre, "affaire n'a pas bougé", "affaires n'ont pas bougé")} depuis 14 jours`,
        action: "Préparer les relances",
        consigne:
          "Fais le point sur les affaires en cours qui n'ont pas bougé depuis 14 jours : pour chacune, " +
          "rappelle le dernier échange, puis prépare une relance. Demande-moi tous les gestes en une fois.",
        lien: { href: "/crm/affaires", libelle: "Voir les affaires" },
      };
    },
    async (l) => {
      const r = await compter(l, "CRM Task", [
        ["status", "in", RELANCE_A_FAIRE],
        ["due_date", "<", jourDeParis(0)],
      ]);
      if (!r?.nombre) return null;
      return {
        cle: "crm.relances_en_retard",
        logiciel: "crm",
        titre: `${r.nombre} ${pluriel(r.nombre, "relance est en retard", "relances sont en retard")}`,
        action: "Voir par où commencer",
        consigne:
          "Liste mes relances en retard, de la plus ancienne à la plus récente, avec la fiche concernée, " +
          "et dis-moi par laquelle commencer.",
        lien: { href: "/crm/relances", libelle: "Voir les relances" },
      };
    },
  ],

  erp: [
    async (l) => {
      // ⚠️  PAS le statut « Overdue » : ERPNext le recalcule une fois par jour,
      //     et une facture échue ce matin porte encore « Unpaid ». Et
      //     `docstatus = 1` : une facture annulée garde son montant dû.
      //     Voir `autopilot/actions/factures-en-retard.ts`, où c'est mesuré.
      const r = await compter(
        l,
        "Sales Invoice",
        [
          ["docstatus", "=", 1],
          ["outstanding_amount", ">", 0],
          ["due_date", "<", jourDeParis(0)],
        ],
        "outstanding_amount",
      );
      if (!r?.nombre) return null;
      return {
        cle: "erp.factures_en_retard",
        logiciel: "erp",
        titre: `${r.nombre} ${pluriel(r.nombre, "facture est en retard", "factures sont en retard")} de paiement`,
        detail: `${euros(r.total)} restent dus.`,
        action: "Préparer les relances",
        consigne:
          "Prépare un message de relance pour chaque facture de vente en retard de paiement, adressé au " +
          "client concerné, avec la facture en pièce jointe. Demande-moi tous les envois en une fois.",
        lien: { href: "/erp/factures-vente", libelle: "Voir les factures" },
      };
    },
    async (l) => {
      const r = await compter(l, "Quotation", [
        ["docstatus", "=", 1],
        ["status", "=", "Open"],
        ["transaction_date", "<", jourDeParis(-7)],
      ]);
      if (!r?.nombre) return null;
      return {
        cle: "erp.devis_sans_reponse",
        logiciel: "erp",
        titre: `${r.nombre} devis ${pluriel(r.nombre, "attend", "attendent")} une réponse depuis plus de 7 jours`,
        action: "Préparer les relances",
        consigne:
          "Prépare un message de relance pour chaque devis envoyé il y a plus de 7 jours et resté sans " +
          "réponse. Demande-moi tous les envois en une fois.",
        lien: { href: "/erp/devis", libelle: "Voir les devis" },
      };
    },
    async (l) => {
      const r = await compter(l, "Quotation", [
        ["docstatus", "=", 1],
        ["status", "=", "Open"],
        ["valid_till", "between", [jourDeParis(0), jourDeParis(3)]],
      ]);
      if (!r?.nombre) return null;
      return {
        cle: "erp.devis_qui_expirent",
        logiciel: "erp",
        titre: `${r.nombre} devis ${pluriel(r.nombre, "expire", "expirent")} dans les trois jours`,
        action: "Voir lesquels",
        consigne:
          "Liste les devis ouverts dont la validité se termine dans les trois jours, avec leur client et " +
          "leur montant, et propose pour chacun de relancer ou de prolonger.",
        lien: { href: "/erp/devis", libelle: "Voir les devis" },
      };
    },
    async (l) => {
      const r = await compter(l, "Sales Invoice", [
        ["docstatus", "=", 0],
        ["creation", "<", jourDeParis(-3)],
      ]);
      if (!r?.nombre) return null;
      return {
        cle: "erp.factures_en_brouillon",
        logiciel: "erp",
        titre: `${r.nombre} ${pluriel(r.nombre, "facture est restée", "factures sont restées")} en brouillon`,
        detail: "Depuis plus de trois jours : elles ne sont ni émises ni encaissables.",
        action: "Voir lesquelles",
        consigne:
          "Liste les factures de vente restées en brouillon depuis plus de trois jours, avec leur client " +
          "et leur montant.",
        lien: { href: "/erp/factures-vente", libelle: "Voir les factures" },
      };
    },
  ],

  rh: [
    async (l) => {
      const r = await compter(l, "Leave Application", [
        ["docstatus", "=", 0],
        ["status", "=", "Open"],
      ]);
      if (!r?.nombre) return null;
      return {
        cle: "rh.conges_en_attente",
        logiciel: "rh",
        titre: `${r.nombre} ${pluriel(r.nombre, "demande de congé attend", "demandes de congé attendent")} une réponse`,
        action: "Voir les demandes",
        consigne:
          "Liste les demandes de congé en attente de réponse : qui, quelles dates, combien de jours, " +
          "et si d'autres personnes sont déjà absentes sur la même période.",
        lien: { href: "/rh/conges", libelle: "Voir les congés" },
      };
    },
    async (l) => {
      const r = await compter(l, "Expense Claim", [
        ["docstatus", "=", 0],
        ["approval_status", "=", "Draft"],
      ]);
      if (!r?.nombre) return null;
      return {
        cle: "rh.notes_de_frais_a_traiter",
        logiciel: "rh",
        titre: `${r.nombre} ${pluriel(r.nombre, "note de frais attend", "notes de frais attendent")} une décision`,
        action: "Voir les notes",
        consigne: "Liste les notes de frais en attente de décision, avec la personne, le montant et la date.",
        lien: { href: "/rh/notes-frais", libelle: "Voir les notes de frais" },
      };
    },
  ],

  gantt: [
    async (l) => {
      const r = await compter(l, "Task", [
        ["status", "in", ["Open", "Working", "Pending Review", "Overdue"]],
        ["exp_end_date", "<", jourDeParis(0)],
      ]);
      if (!r?.nombre) return null;
      return {
        cle: "gantt.taches_en_retard",
        logiciel: "gantt",
        titre: `${r.nombre} ${pluriel(r.nombre, "tâche est en retard", "tâches sont en retard")}`,
        action: "Faire le point",
        consigne:
          "Liste les tâches en retard, projet par projet, de la plus ancienne à la plus récente, " +
          "et dis-moi lesquelles bloquent le plus.",
        lien: { href: "/gantt/taches", libelle: "Voir les tâches" },
      };
    },
    async (l) => {
      const r = await compter(l, "Task", [
        ["status", "in", ["Open", "Working", "Pending Review"]],
        ["exp_end_date", "between", [jourDeParis(0), jourDeParis(7)]],
      ]);
      if (!r?.nombre) return null;
      return {
        cle: "gantt.taches_de_la_semaine",
        logiciel: "gantt",
        titre: `${r.nombre} ${pluriel(r.nombre, "tâche arrive", "tâches arrivent")} à échéance dans les sept jours`,
        action: "Voir la semaine",
        consigne: "Liste les tâches qui arrivent à échéance dans les sept jours, par date, avec leur projet.",
        lien: { href: "/gantt/taches", libelle: "Voir les tâches" },
      };
    },
  ],

  // Rien de calculable sans interprétation : « ce message attend-il une
  // réponse ? » est une question de lecture, pas de requête. Un constat deviné
  // serait exactement ce que ce module refuse.
  mail: [],
  sessions: [],
  growth: [],
};

/**
 * Les constats d'une personne, pour un logiciel ou pour tous ceux de son forfait.
 *
 * @param logiciels Les logiciels à regarder — déjà filtrés par le forfait.
 */
export async function constatsDe(
  cible: FrappeTarget,
  logiciels: readonly Logiciel[],
  ecransRetires: readonly string[],
): Promise<Constat[]> {
  const lecture: Lecture = { cible, ecransRetires };
  const resultats = await Promise.all(
    logiciels.flatMap((logiciel) => DETECTEURS[logiciel].map((d) => d(lecture).catch(() => null))),
  );
  return resultats.filter((c): c is Constat => c !== null);
}

/** Les clés de tous les constats possibles — pour les tests et la documentation. */
export function nombreDeDetecteurs(): Record<Logiciel, number> {
  return Object.fromEntries(
    (Object.keys(DETECTEURS) as Logiciel[]).map((l) => [l, DETECTEURS[l].length]),
  ) as Record<Logiciel, number>;
}
