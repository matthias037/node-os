import "server-only";

import { expedier } from "@/lib/mail/envoi";
import { boiteDeLaTache } from "@/lib/autopilot/expediteur";
import { listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { cibleDeLUtilisateur } from "@/lib/atelier/cible-utilisateur";
import {
  enregistrerAction,
  type ActionHandler,
  type ContexteExecution,
  type ResultatAction,
  type ApercuMessage,
} from "@/lib/autopilot/registre";

/**
 * « Préviens-moi des factures en retard ».
 *
 * ════════════════════════════════════════════════════════════════════════════
 * DÉTERMINISTE, ET PAS UN AGENT — C'EST LE POINT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * `executer_consigne` sait déjà faire tourner un agent sur une phrase libre.
 * On aurait donc pu écrire « liste les factures en retard » et s'arrêter là.
 *
 * ⚠️  Ce serait le mauvais outil. La question est PRÉCISE — un montant dû, une
 *     échéance dépassée — et la réponse porte des chiffres qu'un dirigeant va
 *     lire chaque semaine sans les vérifier. Une lecture directe donne toujours
 *     le même résultat pour les mêmes données ; un modèle peut arrondir,
 *     omettre une ligne, ou reformuler un total. Sur de l'argent dû, c'est
 *     inacceptable.
 *
 *     Elle ne coûte donc AUCUN jeton, et son résultat se contrôle à la ligne
 *     près. Tout ce qui peut être calculé ne doit pas être demandé.
 *
 * ── ⚠️  ON NE FILTRE PAS SUR LE STATUT « Overdue » ────────────────────────
 *
 * ERPNext le recalcule par une tâche planifiée quotidienne. Une facture échue ce
 * matin porte encore « Unpaid » jusqu'à son passage : filtrer dessus ferait
 * manquer les retards les plus récents — exactement ceux qu'on veut relancer —
 * et l'alerte paraîtrait fonctionner.
 *
 *     (Une facture DÉJÀ échue au moment de sa soumission reçoit bien « Overdue »
 *     tout de suite — c'est le cas qu'un essai rapide produit, et c'est
 *     précisément pour cela qu'un essai rapide ne prouve rien sur ce point.)
 *
 * On calcule donc à partir de ce qui est vrai à la lecture : un montant restant
 * dû, et une échéance passée depuis plus de N jours.
 *
 * ⚠️  `docstatus = 1` N'EST PAS UN DÉTAIL, ET C'EST PROUVÉ. Une facture d'essai
 *     de 1 250 €, échue puis ANNULÉE sur un vrai site, conserve
 *     `outstanding_amount = 1250` : ERPNext ne remet pas ce champ à zéro à
 *     l'annulation. Un filtre sur le seul montant dû aurait donc continué de
 *     réclamer 1 250 € — indéfiniment, sur un document qui n'engage plus
 *     personne. Seul `docstatus` distingue les deux.
 *
 *     Vérifié le 04/09/2026 : facture soumise → l'alerte signale 1 250 € ;
 *     la même annulée → « aucune facture en retard ».
 *
 * ── ⚠️  RIEN À SIGNALER = PAS DE MESSAGE ──────────────────────────────────
 *
 * Une alerte qui écrit « aucune facture en retard » tous les lundis apprend à
 * son destinataire à ne plus l'ouvrir. Le jour où elle porte enfin quelque
 * chose, elle est classée avec les autres. Le silence est l'information : rien
 * n'est envoyé, et l'historique de la tâche dit ce qui a été vérifié.
 */

interface FactureDue {
  name: string;
  customer: string;
  customer_name?: string;
  due_date: string;
  currency?: string;
  grand_total: number;
  outstanding_amount: number;
}

const ACTION: ActionHandler = {
  cle: "factures_en_retard",
  libelle: "Alerter sur les factures en retard",
  description:
    "Vérifie les factures de vente dont l'échéance est dépassée et qui restent " +
    "à payer, et prévient par e-mail. N'envoie rien quand il n'y a rien.",
  featureRequise: "erp",
  coutCredits: 1,
  parametres: [
    {
      cle: "jours",
      libelle: "Retard à partir de (jours)",
      type: "nombre",
      requis: true,
      aide: "30 jours est l'usage. L'échéance doit être dépassée d'au moins ce délai.",
      min: 1,
      max: 365,
    },
    {
      cle: "montant_minimum",
      libelle: "Ignorer en dessous de (€)",
      type: "nombre",
      requis: false,
      aide: "Laissé vide, toutes les factures dues sont signalées.",
      min: 0,
      max: 10_000_000,
    },
    {
      cle: "destinataires",
      libelle: "Qui prévenir",
      type: "destinataires",
      requis: true,
      aide: "Dix adresses au maximum, séparées par des virgules.",
    },
    {
      cle: "intro",
      libelle: "Mot d'introduction",
      type: "texte_long",
      requis: false,
      aide:
        "Vos propres mots, en tête du message. La liste des factures est ajoutée " +
        "en dessous — elle vient de vos données et ne se modifie pas ici.",
    },
    {
      cle: "boite",
      libelle: "Envoyer depuis",
      type: "boite_envoi",
      requis: false,
      aide: "La boîte de votre entreprise d'où partira le message. Obligatoire si vous en avez plusieurs.",
    },
  ],

  async executer(ctx: ContexteExecution): Promise<ResultatAction> {
    const jours = Number(ctx.parametres.jours ?? 30);
    const destinataires = (ctx.parametres.destinataires as string[]) ?? [];

    if (destinataires.length === 0) {
      throw new Error("Aucun destinataire : l'alerte n'aurait été lue par personne.");
    }

    const retenues = await lireImpayees(ctx);

    if (retenues.length === 0) {
      ctx.journal(`Aucune facture échue depuis plus de ${enJours(jours)}.`);
      return {
        resume:
          `Vérifié : aucune facture de vente en retard de plus de ${enJours(jours)}. ` +
          "Aucun message envoyé.",
      };
    }

    const total = retenues.reduce((s, f) => s + Number(f.outstanding_amount || 0), 0);
    const devise = retenues[0]?.currency ?? "EUR";
    const plusAncienne = retenues[0];

    // ⚠️  DEPUIS LA MESSAGERIE DU CLIENT, jamais depuis la nôtre. Une relance
    //     partie de `support@node-tech.eu` se répond à personne, n'apparaît pas
    //     dans les « Envoyés » de l'entreprise, et part en indésirable — voir
    //     `lib/autopilot/expediteur.ts`.
    const boite = await boiteDeLaTache(
      ctx.tenantId,
      ctx.createur.userId,
      ctx.parametres.boite as string | undefined,
    );

    await expedier(ctx.tenantId, boite, {
      destinataires: destinataires.join(", "),
      objet: objetDe(retenues.length, total, devise),
      message: texteBrut(retenues, total, devise, jours, ctx),
    });

    ctx.journal(
      `${retenues.length} facture(s) en retard, ${montant(total, devise)}. ` +
        `La plus ancienne : ${plusAncienne.name} (${plusAncienne.due_date}).`,
    );

    return {
      resume:
        `${retenues.length} facture${retenues.length > 1 ? "s" : ""} en retard ` +
        `(${montant(total, devise)}) signalée${retenues.length > 1 ? "s" : ""} à ` +
        destinataires.join(", ") +
        ` depuis ${boite.adresse}`,
    };
  },

  /**
   * ⚠️  L'APERÇU LIT LES VRAIES FACTURES, celles d'aujourd'hui. Composer un
   *     exemple avec des chiffres inventés ferait valider un message que
   *     personne n'a vraiment lu — et c'est justement ce que l'aperçu existe
   *     pour empêcher.
   *
   * ⚠️  Il n'écrit rien et n'envoie rien : une lecture, et la même composition
   *     que l'exécution. Deux compositions séparées divergeraient au premier
   *     correctif, et l'aperçu montrerait alors autre chose que ce qui part.
   */
  async apercu(ctx: ContexteExecution): Promise<ApercuMessage> {
    const jours = Number(ctx.parametres.jours ?? 30);
    const boite = await boiteDeLaTache(
      ctx.tenantId,
      ctx.createur.userId,
      ctx.parametres.boite as string | undefined,
    );
    const destinataires = (ctx.parametres.destinataires as string[]) ?? [];
    const retenues = await lireImpayees(ctx);

    if (retenues.length === 0) {
      return {
        expediteur: boite.adresse,
        destinataires,
        objet: "—",
        corps: "",
        reserve:
          `Aucune facture n'est en retard de plus de ${enJours(jours)} aujourd'hui : ` +
          "rien ne partirait. L'action n'envoie jamais de message vide.",
      };
    }

    const total = retenues.reduce((s, f) => s + Number(f.outstanding_amount || 0), 0);
    const devise = retenues[0]?.currency ?? "EUR";
    return {
      expediteur: boite.adresse,
      destinataires,
      objet: objetDe(retenues.length, total, devise),
      corps: texteBrut(retenues, total, devise, jours, ctx),
      reserve:
        "Aperçu sur les factures d'aujourd'hui. La liste sera celle du jour de " +
        "l'envoi ; seuls votre mot d'introduction et l'objet sont fixés.",
    };
  },
};

/**
 * Les factures échues, selon les réglages de la tâche.
 *
 * ⚠️  UNE SEULE LECTURE, PARTAGÉE par l'exécution et l'aperçu. En écrire deux
 *     ferait diverger ce qu'on montre de ce qui part — le pire défaut possible
 *     pour un écran dont le seul rôle est de dire la vérité sur un envoi.
 */
async function lireImpayees(ctx: ContexteExecution): Promise<FactureDue[]> {
  const jours = Number(ctx.parametres.jours ?? 30);
  const minimum = Number(ctx.parametres.montant_minimum ?? 0);

  // ⚠️  La date limite se calcule EN HEURE MURALE du client, pas en UTC. À deux
  //     heures du matin à Paris, la date UTC est encore celle de la veille : le
  //     seuil se décalerait d'un jour une nuit sur deux.
  const limite = dateLimite(jours);

  const cible = await cibleDeLUtilisateur(
    ctx.tenantId,
    ctx.createur.userId,
    ctx.createur.email,
  );

  const factures = await listDocsOnTarget<FactureDue>(cible, "Sales Invoice", {
    fields: [
      "name",
      "customer",
      "customer_name",
      "due_date",
      "currency",
      "grand_total",
      "outstanding_amount",
    ],
    filters: {
      docstatus: 1,
      outstanding_amount: [">", 0],
      due_date: ["<=", limite],
    },
    orderBy: "due_date asc",
    // Cent lignes : au-delà, ce n'est plus une alerte mais un état des créances,
    // et il se lit dans l'ERP.
    limit: 100,
  });

  return factures.filter((f) => Number(f.outstanding_amount) >= minimum);
}

function objetDe(nombre: number, total: number, devise: string): string {
  return (
    `${nombre} facture${nombre > 1 ? "s" : ""} en retard — ` +
    `${montant(total, devise)} à recouvrer`
  );
}

/**
 * La date au-delà de laquelle une échéance est « en retard », au format Frappe.
 *
 * Calculée en heure de Paris : voir l'appelant.
 */
function dateLimite(jours: number): string {
  const d = new Date(Date.now() - jours * 86_400_000);
  // `en-CA` rend « AAAA-MM-JJ », le format que Frappe attend, et le fuseau force
  // la date civile du client plutôt que celle du serveur.
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(d);
}

/**
 * « 1 jour », « 30 jours ».
 *
 * ⚠️  Détail, mais il est LU PAR LE CLIENT à chaque exécution, dans l'historique
 *     et dans le message. « de plus de 1 jours » est ce qui fait qu'un produit
 *     paraît inachevé, et cela se remarque d'autant plus sur une alerte qu'on
 *     reçoit chaque semaine.
 */
function enJours(n: number): string {
  return `${n} jour${n > 1 ? "s" : ""}`;
}

function montant(v: number, devise: string): string {
  try {
    return new Intl.NumberFormat("fr-FR", {
      style: "currency",
      currency: devise,
      maximumFractionDigits: 2,
    }).format(v);
  } catch {
    // Une devise inconnue d'`Intl` ne doit pas faire échouer une alerte : le
    // chiffre compte plus que son symbole.
    return `${v.toFixed(2)} ${devise}`;
  }
}

/** Depuis combien de jours cette échéance est passée. */
function retard(echeance: string): number {
  const d = new Date(`${echeance}T00:00:00`);
  if (Number.isNaN(d.getTime())) return 0;
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86_400_000));
}

function texteBrut(
  factures: FactureDue[],
  total: number,
  devise: string,
  jours: number,
  ctx: ContexteExecution,
): string {
  const lignes = factures.map(
    (f) =>
      `- ${f.customer_name || f.customer} · ${f.name} · échue le ${f.due_date} ` +
      `(${retard(f.due_date)} j) · ${montant(Number(f.outstanding_amount), devise)}`,
  );
  const intro = String(ctx.parametres.intro ?? "").trim();
  return [
    ...(intro ? [intro, ""] : []),
    `${factures.length} facture(s) de vente en retard de plus de ${enJours(jours)}.`,
    `Total restant dû : ${montant(total, devise)}`,
    "",
    ...lignes,
    "",
    // ⚠️  Plus de « — NØDE Autopilot » en pied : le message part maintenant de
    //     la boîte du client et porte SA signature, posée par `expedier()`. En
    //     ajouter une seconde ferait un courrier signé deux fois, par deux
    //     entités différentes.
    `Relevé automatique pour ${ctx.tenantNom}.`,
  ].join("\n");
}

/**
 * Le message.
 *
 * ⚠️  Trié du plus ancien au plus récent, et le retard est affiché EN JOURS.
 *     Une date d'échéance seule oblige le lecteur à compter ; le nombre de jours
 *     dit immédiatement lequel appeler en premier — c'est la seule décision que
 *     cette alerte doit rendre facile.
 */

enregistrerAction(ACTION);

export default ACTION;
