import { createHmac } from "node:crypto";

import { EN_TETES_WEBHOOK, evenementParId, type EvenementId, type GenreDeSalon } from "@/config/connecteurs";

/**
 * Ce qui part : le message d'un salon, les données d'une automatisation.
 *
 * ── Deux destinataires, deux contenus ───────────────────────────────────────
 *
 *   • un SALON (Slack, Discord, Google Chat) est lu par toute une équipe, sur
 *     l'écran d'un tiers. Il reçoit une phrase : de quoi il s'agit, pour qui,
 *     combien, et le lien vers la fiche. Jamais une adresse e-mail, jamais un
 *     téléphone — ce qu'il faut pour réagir, pas la fiche. Un téléphone
 *     prévenu par WHATSAPP reçoit la même phrase, et rien de plus ;
 *   • une AUTOMATISATION (Zapier, Make, n8n) est une machine que le Dirigeant a
 *     branchée pour qu'elle fasse quelque chose de la fiche. Elle reçoit les
 *     champs utiles de la fiche, signés.
 *
 * ── Ce qu'un nom de client ne doit pas pouvoir faire ────────────────────────
 *
 * ⚠️  Le texte vient des fiches, donc de saisies libres. Un client nommé
 *     « @everyone » ou « <!channel> » réveillerait tout un salon à chaque
 *     facture. Chaque format neutralise donc ce que SON service interprète :
 *     Slack lit `<…>` et `&`, Discord lit le Markdown et les mentions (coupées
 *     par `allowed_mentions`), Google Chat lit `<…>`.
 *
 * ⚠️  PUR : des lignes lues chez Frappe en entrée, un corps de requête en
 *     sortie. L'heure d'envoi est un paramètre.
 */

/** Une fiche, telle que Frappe la rend. */
export type Fiche = { name: string } & Record<string, unknown>;

export interface ContexteMessage {
  /** Le nom de l'entreprise. */
  espace: string;
  /** Construit l'adresse d'un écran de l'espace. */
  lienDe: (chemin: string) => string;
}

/** Ce qu'il y a à dire d'une fiche, avant toute mise en forme. */
export interface Fait {
  evenement: EvenementId;
  /** Le sujet : la personne ou l'entreprise concernée. */
  qui: string;
  /** Ce qui précise : un montant, une échéance, un numéro. */
  precisions: string[];
  lien: string;
  /** Les champs de la fiche, pour une automatisation. */
  donnees: Record<string, unknown>;
}

const SIGNES: Record<EvenementId, string> = {
  piste_creee: "🆕",
  affaire_creee: "📂",
  affaire_gagnee: "🎉",
  commande_validee: "✅",
  facture_emise: "🧾",
  paiement_recu: "💶",
};

const texte = (v: unknown): string => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());

const nombre = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : Number(v);
  return v !== null && v !== "" && v !== undefined && Number.isFinite(n) ? n : null;
};

/** « 12 400,00 € » — à la française, quel que soit le format réglé chez Frappe. */
export function montant(valeur: unknown, devise: unknown): string | null {
  const n = nombre(valeur);
  if (n === null || n === 0) return null;
  const code = /^[A-Z]{3}$/.test(texte(devise)) ? texte(devise) : "EUR";
  try {
    return new Intl.NumberFormat("fr-FR", { style: "currency", currency: code }).format(n);
  } catch {
    return `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} ${code}`;
  }
}

/** « 2026-11-05 » → « 05/11/2026 ». */
export function jourFr(valeur: unknown): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(texte(valeur));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
}

const ECRANS: Record<EvenementId, string> = {
  piste_creee: "/crm/pistes",
  affaire_creee: "/crm/affaires",
  affaire_gagnee: "/crm/affaires",
  commande_validee: "/erp/commandes",
  facture_emise: "/erp/factures-vente",
  paiement_recu: "/erp/paiements",
};

/** Les champs à demander à Frappe pour pouvoir décrire une fiche. */
export const CHAMPS: Record<EvenementId, readonly string[]> = {
  piste_creee: ["name", "lead_name", "first_name", "last_name", "organization", "email", "mobile_no", "source", "status", "lead_owner"],
  affaire_creee: ["name", "organization", "lead_name", "deal_value", "expected_deal_value", "currency", "status", "deal_owner", "expected_closure_date", "closed_date"],
  affaire_gagnee: ["name", "organization", "lead_name", "deal_value", "expected_deal_value", "currency", "status", "deal_owner", "expected_closure_date", "closed_date"],
  commande_validee: ["name", "customer", "customer_name", "transaction_date", "delivery_date", "grand_total", "net_total", "currency", "status"],
  facture_emise: ["name", "customer", "customer_name", "posting_date", "due_date", "grand_total", "net_total", "outstanding_amount", "currency", "status"],
  paiement_recu: ["name", "party", "party_name", "posting_date", "paid_amount", "received_amount", "paid_to_account_currency", "mode_of_payment", "reference_no"],
};

const sansVide = (o: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ""));

/** Ce qu'il y a à dire d'une fiche. */
export function decrire(evenement: EvenementId, f: Fiche, c: ContexteMessage): Fait {
  const lien = c.lienDe(`${ECRANS[evenement]}/${encodeURIComponent(f.name)}`);

  switch (evenement) {
    case "piste_creee": {
      const nom =
        texte(f.lead_name) || [texte(f.first_name), texte(f.last_name)].filter(Boolean).join(" ") || texte(f.organization);
      const societe = texte(f.organization);
      return {
        evenement,
        qui: nom || f.name,
        precisions: [societe && societe !== nom ? societe : "", texte(f.source) ? `source : ${texte(f.source)}` : ""].filter(Boolean),
        lien,
        donnees: sansVide({
          identifiant: f.name,
          nom,
          societe,
          email: texte(f.email),
          telephone: texte(f.mobile_no),
          source: texte(f.source),
          statut: texte(f.status),
          responsable: texte(f.lead_owner),
        }),
      };
    }

    case "affaire_creee":
    case "affaire_gagnee": {
      const societe = texte(f.organization) || texte(f.lead_name);
      // Le montant signé s'il existe, sinon le montant espéré : une affaire
      // gagnée sans montant signé reste annoncée avec ce qui avait été estimé.
      const valeur = nombre(f.deal_value) || nombre(f.expected_deal_value);
      return {
        evenement,
        qui: societe || f.name,
        precisions: [montant(valeur, f.currency) ?? ""].filter(Boolean),
        lien,
        donnees: sansVide({
          identifiant: f.name,
          societe,
          montant: valeur,
          devise: texte(f.currency) || "EUR",
          statut: texte(f.status),
          responsable: texte(f.deal_owner),
          cloture_prevue: texte(f.expected_closure_date),
          cloture: texte(f.closed_date),
        }),
      };
    }

    case "commande_validee":
    case "facture_emise": {
      const client = texte(f.customer_name) || texte(f.customer);
      const ttc = montant(f.grand_total, f.currency);
      const echeance = evenement === "facture_emise" ? jourFr(f.due_date) : null;
      return {
        evenement,
        qui: client || f.name,
        precisions: [ttc ? `${ttc} TTC` : "", echeance ? `échéance le ${echeance}` : "", `n° ${f.name}`].filter(Boolean),
        lien,
        donnees: sansVide({
          identifiant: f.name,
          client,
          date: texte(evenement === "facture_emise" ? f.posting_date : f.transaction_date),
          echeance: texte(f.due_date),
          livraison_prevue: texte(f.delivery_date),
          total_ht: nombre(f.net_total),
          total_ttc: nombre(f.grand_total),
          reste_du: evenement === "facture_emise" ? nombre(f.outstanding_amount) : null,
          devise: texte(f.currency) || "EUR",
          statut: texte(f.status),
        }),
      };
    }

    case "paiement_recu": {
      const client = texte(f.party_name) || texte(f.party);
      // Ce qui est ARRIVÉ sur le compte, dans la devise de ce compte : c'est le
      // montant que le Dirigeant retrouvera sur son relevé.
      const recu = nombre(f.received_amount) || nombre(f.paid_amount);
      const somme = montant(recu, f.paid_to_account_currency);
      return {
        evenement,
        qui: client || f.name,
        precisions: [somme ?? "", texte(f.mode_of_payment), `n° ${f.name}`].filter(Boolean),
        lien,
        donnees: sansVide({
          identifiant: f.name,
          client,
          date: texte(f.posting_date),
          montant: recu,
          devise: texte(f.paid_to_account_currency) || "EUR",
          mode: texte(f.mode_of_payment),
          reference: texte(f.reference_no),
        }),
      };
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Les salons
// ─────────────────────────────────────────────────────────────────────────────

/** Au-delà, les fiches d'un même événement partent en UN message groupé. */
export const SEUIL_GROUPE = 3;

/** Slack lit `&`, `<` et `>` : ce sont les trois seuls caractères à échapper, et il faut les trois. */
const pourSlack = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Discord lit le Markdown : chaque signe qui ouvre une mise en forme ou un lien
 * est précédé d'une barre oblique inverse, que Discord n'affiche pas.
 */
const pourDiscord = (t: string) => t.replace(/[\\*_~`|>[\]()]/g, "\\$&");

/**
 * Google Chat lit `<…>` pour les liens et les mentions (`<users/all>` prévient
 * tout l'espace) : sans chevrons, plus rien n'est interprété. On les remplace
 * par leurs jumeaux typographiques plutôt que de les supprimer.
 */
const pourChat = (t: string) => t.replace(/</g, "‹").replace(/>/g, "›");

interface Ecriture {
  propre: (t: string) => string;
  gras: (t: string) => string;
  lien: (adresse: string, libelle: string) => string;
}

/**
 * Teams affiche une « carte » dont le texte lit un Markdown réduit : `**gras**`
 * et `[libellé](adresse)`. Les crochets d'un nom de client y poseraient un lien
 * à notre place : ils deviennent des parenthèses. Une mention, elle, exige une
 * déclaration à part dans la carte — un « @tous » écrit en clair ne prévient
 * personne.
 */
const pourTeams = (t: string) => t.replace(/\[/g, "(").replace(/\]/g, ")");

const ECRITURES: Record<GenreDeSalon, Ecriture> = {
  teams: { propre: pourTeams, gras: (t) => `**${t}**`, lien: (a, l) => `[${l}](${a})` },
  slack: { propre: pourSlack, gras: (t) => `*${t}*`, lien: (a, l) => `<${a}|${l}>` },
  // Les chevrons autour de l'adresse disent à Discord de ne pas afficher d'aperçu
  // de la page — qui serait l'écran de connexion de NØDE OS.
  discord: { propre: pourDiscord, gras: (t) => `**${t}**`, lien: (a, l) => `[${l}](<${a}>)` },
  google_chat: { propre: pourChat, gras: (t) => `*${t}*`, lien: (a, l) => `<${a}|${l}>` },
};

/** Le texte d'un message : une fiche, ou plusieurs du même événement. */
export function texteDuSalon(
  genre: GenreDeSalon,
  evenement: EvenementId,
  faits: readonly Fait[],
  c: ContexteMessage,
): string {
  const e = ECRITURES[genre];
  const definition = evenementParId(evenement);
  const signe = SIGNES[evenement];

  if (faits.length > SEUIL_GROUPE) {
    const nommes = faits.slice(0, SEUIL_GROUPE).map((f) => e.propre(f.qui));
    const reste = faits.length - nommes.length;
    return (
      `${signe} ${e.gras(`${faits.length} ${definition?.pluriel ?? "événements"}`)} — ${nommes.join(", ")} ` +
      `et ${reste} autre${reste > 1 ? "s" : ""}\n${e.lien(c.lienDe(ECRANS[evenement]), "Voir dans NØDE OS")}`
    );
  }

  return faits
    .map((f) => {
      const suite = [e.gras(e.propre(f.qui)), ...f.precisions.map(e.propre)].join(" · ");
      return `${signe} ${definition?.libelle ?? "Événement"} — ${suite}\n${e.lien(f.lien, "Ouvrir dans NØDE OS")}`;
    })
    .join("\n\n");
}

/** Discord coupe à 2 000 caractères ; Slack et Google Chat bien au-delà. On reste sous la plus basse. */
const LONGUEUR_MAX = 1900;

/** Le corps de la requête, dans le format du service. */
export function corpsDuSalon(genre: GenreDeSalon, message: string): string {
  const court = message.length > LONGUEUR_MAX ? `${message.slice(0, LONGUEUR_MAX - 1)}…` : message;
  if (genre === "discord") {
    // ⚠️  `allowed_mentions` vide : aucune mention n'est honorée, même si un nom
    //     de client contient « @everyone ». L'échappement seul ne suffit pas —
    //     Discord reconnaît la mention avant de lire le Markdown.
    return JSON.stringify({ content: court, allowed_mentions: { parse: [] } });
  }
  if (genre === "teams") {
    // ── L'enveloppe exacte, et pourquoi pas `{"text": …}` ───────────────────
    //
    // ⚠️  Un flux Teams ACCEPTE (202) un simple `{"text": …}` — l'ancien format
    //     des connecteurs — puis le jette en silence : rien n'arrive dans le
    //     canal, et rien ne nous le dit. Il lui faut une « carte adaptative »
    //     dans cette enveloppe-ci, mot pour mot.
    //
    //     Une ligne du message = un bloc de texte : dans une carte, un simple
    //     retour à la ligne ne se voit pas. Et une ligne vide — ce qui sépare
    //     deux fiches — devient un filet au-dessus du bloc suivant : sans lui,
    //     trois fiches se liraient comme une seule.
    //
    //     Rien d'autre que des blocs de texte, et la version 1.2 : c'est ce que
    //     toutes les versions de Teams savent afficher. Une carte qu'un client
    //     Teams ne comprend pas n'est pas affichée « en moins bien » — elle ne
    //     l'est pas du tout.
    const blocs: Array<{ type: "TextBlock"; text: string; wrap: true; separator?: true; spacing?: "Medium" }> = [];
    for (const [rang, paragraphe] of court.split(/\n\s*\n/).entries()) {
      const lignes = paragraphe.split("\n").filter((ligne) => ligne.trim() !== "");
      lignes.forEach((ligne, i) => {
        blocs.push({
          type: "TextBlock",
          text: ligne,
          wrap: true,
          ...(rang > 0 && i === 0 ? { separator: true as const, spacing: "Medium" as const } : {}),
        });
      });
    }
    return JSON.stringify({
      type: "message",
      attachments: [
        {
          contentType: "application/vnd.microsoft.card.adaptive",
          contentUrl: null,
          content: {
            $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
            type: "AdaptiveCard",
            version: "1.2",
            body: blocs,
          },
        },
      ],
    });
  }
  return JSON.stringify({ text: court });
}

/** Le message d'essai d'un salon : il dit ce qui arrivera ensuite. */
export function essaiDuSalon(
  genre: GenreDeSalon,
  evenements: readonly EvenementId[],
  c: ContexteMessage,
): string {
  const e = ECRITURES[genre];
  // Le mot de chaque maison : Teams range ses conversations dans des « canaux ».
  const lieu = genre === "teams" ? "canal" : "salon";
  const suivis = evenements.map((id) => evenementParId(id)?.libelle.toLowerCase()).filter(Boolean);
  const suite =
    suivis.length > 0
      ? `Vous recevrez ici : ${suivis.join(", ")}.`
      : `Aucun événement n'est encore choisi : ce ${lieu} ne recevra rien tant que vous n'en cochez pas.`;
  return `✅ ${e.gras(`NØDE OS est relié à ce ${lieu}`)} — ${e.propre(c.espace)}\n${suite}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// WhatsApp
// ─────────────────────────────────────────────────────────────────────────────

/**
 * WhatsApp lit quatre signes de mise en forme (`*gras*`, `_italique_`,
 * `~barré~`, l'accent grave du code) et rend CLIQUABLE tout ce qui ressemble à
 * une adresse.
 *
 * ⚠️  C'est le second point qui compte. Le message part du numéro de NØDE OS :
 *     une piste nommée « Votre compte est suspendu, voir exemple.fr/payer »,
 *     déposée par un formulaire public, arriverait sur le téléphone du Dirigeant
 *     avec un lien à toucher, sous notre nom. Le seul lien d'un message doit
 *     être le nôtre. Le protocole est donc retiré, et le point qui sépare deux
 *     lettres devient son jumeau typographique (U+2024) : « exemple․fr » se lit
 *     pareil et ne s'ouvre pas. (À revoir sur un vrai téléphone : c'est écrit
 *     d'après ce que WhatsApp reconnaît comme une adresse, pas constaté.)
 *
 * Meta refuse aussi, dans un paramètre de modèle, les retours à la ligne, les
 * tabulations et les suites d'espaces : tout blanc devient une espace, une seule.
 */
const pourWhatsApp = (t: string) =>
  t
    .replace(/[*_~`]/g, "")
    .replace(/\s+/g, " ")
    .replace(/\b[a-z][a-z0-9+.-]{1,15}:\/\//gi, "")
    .replace(/(?<=[\p{L}\p{N}])\.(?=[\p{L}\p{N}])/gu, "\u2024")
    .trim();

/** Ce qu'un message WhatsApp annonce — les trois valeurs que reçoit le modèle déclaré chez Meta. */
export interface AnnonceWhatsApp {
  /** Le nom de l'entreprise. */
  espace: string;
  /** Ce qui s'est produit, en une ligne. */
  resume: string;
  /** Le seul lien du message : le nôtre. */
  lien: string;
}

/**
 * Le corps d'un message ne dépasse pas 1 024 caractères, texte fixe compris :
 * chaque valeur a sa part. 60 + 500 + 300, et moins de cent caractères de texte
 * fixe — un test le recompte (`tests/whatsapp-equipe.test.mts`), parce que la
 * première répartition dépassait de vingt-trois caractères.
 */
const ESPACE_MAX = 60;
const RESUME_MAX = 500;
const LIEN_MAX = 300;

const borner = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);

const espacePourWhatsApp = (c: ContexteMessage) => borner(pourWhatsApp(c.espace), ESPACE_MAX) || "votre entreprise";

/**
 * L'annonce d'un événement : une fiche, ou plusieurs du même événement.
 *
 * ── Un message, quoi qu'il arrive ───────────────────────────────────────────
 *
 * Un salon reçoit jusqu'à trois fiches détaillées. Un téléphone, lui, reçoit UN
 * message par événement et par passe : Meta facture chaque message, et le
 * modèle n'a qu'un lien. Une fiche est donc dite en entier, avec son lien ;
 * plusieurs sont comptées, les trois premières nommées, avec le lien de la
 * liste.
 */
export function annonceWhatsApp(evenement: EvenementId, faits: readonly Fait[], c: ContexteMessage): AnnonceWhatsApp {
  const definition = evenementParId(evenement);
  const signe = SIGNES[evenement];
  const liste = c.lienDe(ECRANS[evenement]);
  const espace = espacePourWhatsApp(c);

  if (faits.length === 1) {
    const f = faits[0];
    const suite = [f.qui, ...f.precisions].map(pourWhatsApp).filter(Boolean).join(" · ");
    const titre = `${signe} ${definition?.libelle ?? "Événement"}`;
    return {
      espace,
      resume: borner(suite ? `${titre} — ${suite}` : titre, RESUME_MAX),
      // Un lien trop long pour le modèle : on renvoie à la liste plutôt que de le couper.
      lien: f.lien.length <= LIEN_MAX ? f.lien : liste,
    };
  }

  const nommes = faits
    .slice(0, SEUIL_GROUPE)
    .map((f) => pourWhatsApp(f.qui))
    .filter(Boolean);
  const reste = faits.length - nommes.length;
  const titre = `${signe} ${faits.length} ${definition?.pluriel ?? "événements"}`;
  const suite = `${nommes.join(", ")}${reste > 0 && nommes.length > 0 ? ` et ${reste} autre${reste > 1 ? "s" : ""}` : ""}`;
  return { espace, resume: borner(suite ? `${titre} — ${suite}` : titre, RESUME_MAX), lien: liste };
}

/** L'essai d'un canal WhatsApp : il dit ce qui arrivera ensuite, et part par le même modèle qu'une vraie annonce. */
export function essaiWhatsApp(evenements: readonly EvenementId[], c: ContexteMessage): AnnonceWhatsApp {
  const suivis = evenements.map((id) => evenementParId(id)?.libelle.toLowerCase()).filter(Boolean);
  return {
    espace: espacePourWhatsApp(c),
    resume:
      suivis.length > 0
        ? `✅ ceci est un essai. Vous recevrez ici : ${suivis.join(", ")}.`
        : "✅ ceci est un essai. Aucun événement n'est encore choisi.",
    lien: c.lienDe("/ia/connecteurs"),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Les automatisations
// ─────────────────────────────────────────────────────────────────────────────

export interface ChargeWebhook {
  corps: string;
  enTetes: Record<string, string>;
}

/**
 * Les données d'un événement, et la signature qui les accompagne.
 *
 * ── La signature ────────────────────────────────────────────────────────────
 *
 * `X-NodeOS-Signature: sha256=<empreinte>` est le HMAC-SHA256 du corps EXACT,
 * calculé avec la clé du canal. Qui reçoit peut refaire le calcul et savoir que
 * le message vient de nous et n'a pas été modifié en route. La forme est celle
 * de GitHub, que Zapier, Make et n8n savent tous vérifier.
 *
 * @param o.essai Vrai pour le message d'essai : le destinataire peut l'écarter.
 */
export function chargeDuWebhook(
  fait: Fait,
  c: ContexteMessage,
  o: { cle: string; maintenant: Date; essai?: boolean; identifiant?: string },
): ChargeWebhook {
  const corps = JSON.stringify({
    evenement: fait.evenement,
    libelle: evenementParId(fait.evenement)?.libelle ?? fait.evenement,
    espace: c.espace,
    envoye_le: o.maintenant.toISOString(),
    essai: Boolean(o.essai),
    document: fait.donnees,
    lien: fait.lien,
  });
  return {
    corps,
    enTetes: {
      [EN_TETES_WEBHOOK.evenement]: fait.evenement,
      [EN_TETES_WEBHOOK.signature]: `sha256=${createHmac("sha256", o.cle).update(corps).digest("hex")}`,
      [EN_TETES_WEBHOOK.identifiant]: o.essai ? "essai" : (o.identifiant ?? ""),
    },
  };
}

/**
 * Une fiche d'exemple, pour l'essai d'une automatisation.
 *
 * Zapier, Make et n8n apprennent la forme des données sur le PREMIER message
 * reçu : un essai vide les laisserait sans aucun champ à relier. L'exemple a
 * donc exactement les champs d'un vrai, avec des valeurs qui ne peuvent pas
 * être prises pour celles d'un client.
 */
export function ficheDExemple(evenement: EvenementId): Fiche {
  switch (evenement) {
    case "piste_creee":
      return {
        name: "CRM-LEAD-EXEMPLE",
        lead_name: "Camille Exemple",
        organization: "Exemple SARL",
        email: "camille@exemple.fr",
        mobile_no: "+33 6 00 00 00 00",
        source: "Site web",
        status: "New",
        lead_owner: "vous@exemple.fr",
      };
    case "affaire_creee":
    case "affaire_gagnee":
      return {
        name: "CRM-DEAL-EXEMPLE",
        organization: "Exemple SARL",
        deal_value: 12400,
        currency: "EUR",
        status: evenement === "affaire_gagnee" ? "Won" : "Qualification",
        deal_owner: "vous@exemple.fr",
        expected_closure_date: "2026-01-31",
        closed_date: evenement === "affaire_gagnee" ? "2026-01-15" : "",
      };
    case "commande_validee":
      return {
        name: "SAL-ORD-EXEMPLE",
        customer_name: "Exemple SARL",
        transaction_date: "2026-01-15",
        delivery_date: "2026-01-31",
        net_total: 2850,
        grand_total: 3420,
        currency: "EUR",
        status: "To Deliver and Bill",
      };
    case "facture_emise":
      return {
        name: "ACC-SINV-EXEMPLE",
        customer_name: "Exemple SARL",
        posting_date: "2026-01-15",
        due_date: "2026-02-14",
        net_total: 2850,
        grand_total: 3420,
        outstanding_amount: 3420,
        currency: "EUR",
        status: "Unpaid",
      };
    case "paiement_recu":
      return {
        name: "ACC-PAY-EXEMPLE",
        party_name: "Exemple SARL",
        posting_date: "2026-01-15",
        paid_amount: 3420,
        received_amount: 3420,
        paid_to_account_currency: "EUR",
        mode_of_payment: "Virement",
        reference_no: "VIR-EXEMPLE",
      };
  }
}
