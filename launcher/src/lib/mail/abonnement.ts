import "server-only";

import { envoyerEmail, mailPret, type MessageMail } from "@/lib/mail/mailer";
import { echapperHtml, enveloppeHtml, enveloppeTexte } from "@/lib/mail/gabarit";
import { planOf, type PlanId } from "@/config/plans";

/**
 * Les e-mails de cycle de vie d'un abonnement.
 *
 * ── Ce qu'ils ont en commun, et qui n'est pas décoratif ─────────────────────
 *
 * Chacun dit UNE chose et donne UN geste. Un e-mail de facturation qui laisse
 * son destinataire se demander ce qu'il doit faire est un e-mail raté : dans le
 * meilleur des cas il écrit au support, dans le pire il ne fait rien et découvre
 * la coupure.
 *
 * ── Pourquoi ils ne portent AUCUN montant ───────────────────────────────────
 *
 * ⚠️  Le montant réellement débité dépend du nombre de sièges actifs à l'instant
 *     du prélèvement, des proratas de Stripe, d'un éventuel avoir. Le recalculer
 *     de notre côté produirait tôt ou tard un chiffre qui contredit la facture —
 *     et c'est le genre de contradiction qui fait perdre la confiance d'un
 *     client sur un sujet où elle ne se rattrape pas.
 *
 *     Les messages renvoient donc au portail Stripe, qui porte la facture
 *     faisant foi. Le seul chiffre que nous affirmons est celui de notre propre
 *     grille : le forfait et son plafond de sièges.
 *
 * ── Et aucun ne lève ────────────────────────────────────────────────────────
 *
 * Un envoi manqué ne doit jamais faire échouer le traitement qui l'a déclenché.
 * Un webhook Stripe qui échouerait à cause d'un serveur SMTP indisponible serait
 * rejoué par Stripe, et le forfait appliqué deux fois. La règle est la même que
 * pour la réinitialisation de mot de passe : on journalise, sans le destinataire,
 * et on continue.
 */

/** Ce qu'il faut connaître du destinataire pour lui écrire. */
export interface DestinataireAbonnement {
  email: string;
  prenom: string;
  entreprise: string;
}

/** Adresse du portail de facturation, où tout se règle. */
function lienFacturation(): string {
  const base = (process.env.NODE_OS_PUBLIC_URL ?? "").replace(/\/+$/, "");
  return `${base}/settings/billing`;
}

function prenomDe(d: DestinataireAbonnement): string {
  return echapperHtml(d.prenom.split(" ")[0] ?? "");
}

/** Enveloppe commune : compose, expédie, ne lève jamais. */
async function expedier(message: MessageMail, quoi: string): Promise<boolean> {
  if (!mailPret()) return false;
  try {
    // Tout ce module part de la boîte de la FACTURATION, si elle existe.
    await envoyerEmail({ ...message, famille: "facturation" });
    return true;
  } catch (err) {
    // Sans le destinataire : les journaux de la plateforme sont lisibles par
    // l'exploitant de tous les tenants, et une adresse est une donnée
    // personnelle.
    console.error(`[mail] ${quoi} non expédié.`, err);
    return false;
  }
}

// ── 1. L'ABONNEMENT COMMENCE ───────────────────────────────────────────────

/**
 * Envoyé une seule fois, à la souscription — jamais au renouvellement.
 *
 * ⚠️  Le déclencheur est `checkout.session.completed`, PAS `invoice.paid`. Le
 *     premier paiement produit LES DEUX événements : accrocher ce message au
 *     second ferait souhaiter la bienvenue à chaque échéance mensuelle.
 */
export async function envoyerAbonnementActive(
  d: DestinataireAbonnement,
  plan: PlanId,
): Promise<boolean> {
  const def = planOf(plan);
  const entreprise = echapperHtml(d.entreprise);
  const prenom = prenomDe(d);
  const forfait = echapperHtml(def.labelFr);

  const contenu = {
    titre: `Votre forfait ${def.labelFr} est actif`,
    paragraphes: [
      prenom ? `Bonjour ${prenom},` : "Bonjour,",
      `L'abonnement de <strong style="color:#1c1917;">${entreprise}</strong> est en place. Vos logiciels sont ouverts, et vos crédits sont chargés.`,
    ],
    encadre: `${forfait} · ${def.monthlyCredits.toLocaleString("fr-FR")} crédits par mois · jusqu'à ${def.maxSeats} personnes`,
    bouton: { libelle: "Ouvrir mon espace", href: lienFacturation() },
    notes: [
      "Vos crédits se rechargent à chaque échéance. Ils ne se cumulent pas d'un mois sur l'autre.",
      "Votre facture, votre moyen de paiement et la résiliation se règlent depuis cette même page, sans nous écrire.",
    ],
    raison:
      "Vous recevez ce message parce qu'un abonnement vient d'être souscrit pour votre espace NØDE OS.",
  };

  return expedier(
    {
      destinataire: d.email,
      objet: `Votre forfait ${def.labelFr} est actif`,
      html: enveloppeHtml(contenu),
      texte: enveloppeTexte(contenu, [
        prenom ? `Bonjour ${d.prenom.split(" ")[0]},` : "Bonjour,",
        "",
        `L'abonnement de ${d.entreprise} est en place.`,
        `${def.labelFr} — ${def.monthlyCredits} crédits par mois, jusqu'à ${def.maxSeats} personnes.`,
      ]),
      avecLogo: true,
    },
    "abonnement activé",
  );
}

// ── 2. UN PAIEMENT EST PASSÉ ───────────────────────────────────────────────

/**
 * Confirmation de renouvellement.
 *
 * ⚠️  À n'envoyer QUE pour un renouvellement (`billing_reason` valant
 *     `subscription_cycle`). Sans ce filtre, le premier paiement déclencherait à
 *     la fois la bienvenue et ce message — deux e-mails en trente secondes pour
 *     un seul geste du client.
 */
export async function envoyerPaiementRecu(
  d: DestinataireAbonnement,
  plan: PlanId,
  prochaineEcheance: Date | null,
): Promise<boolean> {
  const def = planOf(plan);
  const prenom = prenomDe(d);
  const quand = prochaineEcheance
    ? new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" }).format(
        prochaineEcheance,
      )
    : null;

  const contenu = {
    titre: "Votre abonnement est renouvelé",
    paragraphes: [
      prenom ? `Bonjour ${prenom},` : "Bonjour,",
      `Le paiement de votre forfait <strong style="color:#1c1917;">${echapperHtml(def.labelFr)}</strong> a été accepté. Vos crédits sont rechargés à ${def.monthlyCredits.toLocaleString("fr-FR")}.`,
    ],
    bouton: { libelle: "Voir ma facture", href: lienFacturation() },
    notes: [
      quand ? `Prochaine échéance le ${quand}.` : "",
      "Le montant exact figure sur la facture, qui tient compte du nombre de personnes actives au moment du prélèvement.",
    ].filter(Boolean),
    raison:
      "Vous recevez ce message à chaque renouvellement de votre abonnement NØDE OS. C'est une confirmation, aucune action n'est attendue.",
  };

  return expedier(
    {
      destinataire: d.email,
      objet: "Votre abonnement NØDE OS est renouvelé",
      html: enveloppeHtml(contenu),
      texte: enveloppeTexte(contenu, [
        prenom ? `Bonjour ${d.prenom.split(" ")[0]},` : "Bonjour,",
        "",
        `Le paiement de votre forfait ${def.labelFr} a été accepté.`,
        quand ? `Prochaine échéance le ${quand}.` : "",
      ]),
      avecLogo: true,
    },
    "paiement reçu",
  );
}

// ── 3. UN PAIEMENT A ÉCHOUÉ ────────────────────────────────────────────────

/**
 * Premier message d'impayé : il annonce la date limite.
 *
 * ── Pourquoi la date, et pas « sous quelques jours » ────────────────────────
 *
 * ⚠️  Une échéance floue ne se traite pas. Un dirigeant qui lit « rapidement »
 *     remet à plus tard ; le même qui lit « avant le 5 septembre » l'inscrit.
 *     C'est aussi ce qui rend l'annulation défendable : on ne peut pas couper un
 *     service après avoir prévenu de façon imprécise.
 */
export async function envoyerPaiementEchoue(
  d: DestinataireAbonnement,
  echeance: Date,
): Promise<boolean> {
  const prenom = prenomDe(d);
  const quand = new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(echeance);

  const contenu = {
    titre: "Votre paiement n'est pas passé",
    paragraphes: [
      prenom ? `Bonjour ${prenom},` : "Bonjour,",
      `Le prélèvement de l'abonnement de <strong style="color:#1c1917;">${echapperHtml(d.entreprise)}</strong> a été refusé. Ce n'est pas rare — une carte expirée ou un plafond suffit.`,
      "Votre espace fonctionne normalement pour l'instant. Il vous reste à mettre à jour votre moyen de paiement.",
    ],
    encadre: `À régulariser avant le ${quand}`,
    bouton: { libelle: "Mettre à jour mon paiement", href: lienFacturation() },
    notes: [
      `Passé cette date, l'abonnement est résilié et les logiciels de votre forfait se referment. Rien n'est supprimé : vos données, vos documents et vos comptes restent en place, et un nouvel abonnement rouvre tout.`,
    ],
    raison:
      "Vous recevez ce message parce qu'un prélèvement a été refusé sur votre abonnement NØDE OS.",
  };

  return expedier(
    {
      destinataire: d.email,
      objet: "Action requise : votre paiement NØDE OS n'est pas passé",
      html: enveloppeHtml(contenu),
      texte: enveloppeTexte(contenu, [
        prenom ? `Bonjour ${d.prenom.split(" ")[0]},` : "Bonjour,",
        "",
        `Le prélèvement de l'abonnement de ${d.entreprise} a été refusé.`,
        `À régulariser avant le ${quand}, sans quoi l'abonnement sera résilié.`,
      ]),
      avecLogo: true,
    },
    "paiement échoué",
  );
}

// ── 4. LA RELANCE, À L'APPROCHE DE LA DATE ─────────────────────────────────

/**
 * Relance d'impayé — un ton qui change avec le nombre de jours restants.
 *
 * ⚠️  Le compte à rebours est en JOURS RESTANTS, jamais en jours écoulés. « Il
 *     vous reste un jour » se comprend sans calcul ; « troisième relance » ne
 *     dit rien à celui qui la reçoit.
 */
export async function envoyerRelanceImpaye(
  d: DestinataireAbonnement,
  echeance: Date,
  joursRestants: number,
): Promise<boolean> {
  const prenom = prenomDe(d);
  const quand = new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(echeance);

  const dernier = joursRestants <= 1;
  const reste = dernier
    ? "C'est le dernier jour"
    : `Il vous reste ${joursRestants} jours`;

  const contenu = {
    titre: dernier
      ? "Dernier jour pour régulariser"
      : `Il reste ${joursRestants} jours pour régulariser`,
    paragraphes: [
      prenom ? `Bonjour ${prenom},` : "Bonjour,",
      `Le paiement de l'abonnement de <strong style="color:#1c1917;">${echapperHtml(d.entreprise)}</strong> n'a toujours pas abouti. ${reste} pour mettre à jour votre moyen de paiement.`,
    ],
    encadre: `Résiliation automatique le ${quand}`,
    bouton: { libelle: "Régulariser maintenant", href: lienFacturation() },
    notes: [
      "Si vous ne souhaitez pas poursuivre, vous n'avez rien à faire : l'abonnement s'arrêtera de lui-même à cette date.",
      "Dans les deux cas, aucune donnée n'est supprimée.",
    ],
    raison:
      "Vous recevez ce message parce qu'un prélèvement reste en attente sur votre abonnement NØDE OS. Il cessera dès régularisation, ou à la résiliation.",
  };

  return expedier(
    {
      destinataire: d.email,
      objet: dernier
        ? "Dernier jour : votre abonnement NØDE OS sera résilié demain"
        : `Il reste ${joursRestants} jours pour régulariser votre abonnement NØDE OS`,
      html: enveloppeHtml(contenu),
      texte: enveloppeTexte(contenu, [
        prenom ? `Bonjour ${d.prenom.split(" ")[0]},` : "Bonjour,",
        "",
        `Le paiement de l'abonnement de ${d.entreprise} n'a pas abouti.`,
        `Résiliation automatique le ${quand}.`,
      ]),
      avecLogo: true,
    },
    "relance impayé",
  );
}

// ── 5. L'ABONNEMENT S'ARRÊTE ───────────────────────────────────────────────

/**
 * Envoyé à la résiliation, qu'elle vienne du client ou d'un impayé.
 *
 * ── Ce message ne cherche pas à retenir ─────────────────────────────────────
 *
 * Il dit ce qui change, ce qui ne change pas, et comment revenir. Un message de
 * résiliation qui plaide sa cause obtient l'effet inverse : le client se
 * souvient d'avoir dû insister pour partir.
 */
export async function envoyerAbonnementResilie(
  d: DestinataireAbonnement,
  cause: "demande" | "impaye",
  // Où l'espace est retombé (16/10/2026) : en Freemium pour une entreprise
  // inscrite avant la fin du gratuit, sans forfait pour les autres.
  cible: PlanId = "freemium",
): Promise<boolean> {
  const prenom = prenomDe(d);
  const freemium = planOf("freemium");
  const enPause = cible === "en_attente";

  const contenu = {
    titre: "Votre abonnement est terminé",
    paragraphes: [
      prenom ? `Bonjour ${prenom},` : "Bonjour,",
      cause === "impaye"
        ? `Faute de régularisation, l'abonnement de <strong style="color:#1c1917;">${echapperHtml(d.entreprise)}</strong> a pris fin. Aucun nouveau prélèvement ne sera effectué.`
        : `L'abonnement de <strong style="color:#1c1917;">${echapperHtml(d.entreprise)}</strong> a bien été résilié. Aucun nouveau prélèvement ne sera effectué.`,
      // ⚠️  Pas « par mois » : les crédits du Freemium ne se renouvellent pas.
      enPause
        ? "Votre espace est en pause : ses logiciels sont refermés jusqu'à ce que vous repreniez un abonnement."
        : `Votre espace continue de fonctionner en Freemium : ${freemium.monthlyCredits} crédits, jusqu'à ${freemium.maxSeats} personnes.`,
    ],
    bouton: { libelle: "Reprendre un abonnement", href: lienFacturation() },
    notes: [
      "Rien n'a été supprimé. Vos clients, vos documents et vos comptes restent en place — seuls les logiciels réservés aux forfaits payants sont refermés.",
      "Les comptes au-delà de deux personnes ont été désactivés, pas effacés : reprendre un abonnement les rouvre tels quels.",
    ],
    raison:
      "Vous recevez ce message parce que l'abonnement de votre espace NØDE OS vient de prendre fin.",
  };

  return expedier(
    {
      destinataire: d.email,
      objet: "Votre abonnement NØDE OS est terminé",
      html: enveloppeHtml(contenu),
      texte: enveloppeTexte(contenu, [
        prenom ? `Bonjour ${d.prenom.split(" ")[0]},` : "Bonjour,",
        "",
        `L'abonnement de ${d.entreprise} a pris fin. Aucun nouveau prélèvement ne sera effectué.`,
        enPause
          ? "Votre espace est en pause jusqu'à ce que vous repreniez un abonnement. Rien n'a été supprimé."
          : `Votre espace continue en Freemium. Rien n'a été supprimé.`,
      ]),
      avecLogo: true,
    },
    "abonnement résilié",
  );
}
