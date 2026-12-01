import "server-only";

import { getDocOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { derniersMessages, lireMessage, messagesDuDocument, type MessageResume } from "@/lib/mail/messages";
import { enTexte } from "@/lib/mail/texte";
import {
  aRenduQuelqueChose,
  enregistrerOutil,
  peutLire,
  OutilRefuseError,
  type ContexteOutil,
  type Outil,
  type ResultatOutil,
} from "@/lib/atelier/registre";
import { ecranRetire } from "@/lib/atelier/comme-l-ecran";

/**
 * Lire les messages — avec la visibilité de l'ÉCRAN de messagerie.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES OUTILS NE PASSENT PAS PAR « lire_document »
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Partout ailleurs, l'agent lit avec la clé de la personne et Frappe applique
 * ses droits. Pour les messages, cela ne tient pas :
 *
 *   • Frappe ne sait pas qui relève quelle boîte. Avec la clé d'un salarié, la
 *     liste des messages ne rend RIEN ; avec celle d'un Dirigeant, elle rend
 *     TOUT — y compris les boîtes personnelles, que le produit lui refuse ;
 *   • la règle vit chez nous, dans `mail_boites` : une personne voit les
 *     messages des boîtes qu'elle relève ou depuis lesquelles elle écrit.
 *
 * Ces outils appellent donc les MÊMES fonctions que l'écran (`lib/mail/
 * messages`), qui posent ce filtre. L'agent ne voit jamais un message que la
 * personne ne verrait pas dans sa messagerie.
 */

function acces(ctx: ContexteOutil) {
  return { userId: ctx.userId, isManager: ctx.dirigeant };
}

function exigerMessagerie(ctx: ContexteOutil): void {
  if (ctx.basesAutorisees.length > 0 && !ctx.basesAutorisees.includes("mail")) {
    throw new OutilRefuseError("La messagerie ne fait pas partie de votre forfait.");
  }
}

function resume(m: MessageResume) {
  return {
    identifiant: m.id,
    objet: m.objet,
    sens: m.recu ? "reçu" : "envoyé",
    de: m.expediteurNom ? `${m.expediteurNom} <${m.expediteur}>` : m.expediteur,
    ...(m.destinataires ? { a: m.destinataires } : {}),
    date: m.date,
    ...(m.piecesJointes ? { pieces_jointes: true } : {}),
    ...(m.lienDoctype && m.lienNom ? { rattache_a: { type_document: m.lienDoctype, identifiant: m.lienNom } } : {}),
  };
}

/** La date du jour à Paris, au format AAAA-MM-JJ. */
function jourDeParis(): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date());
}

/** `2026-02-30` a la forme d'une date et n'en est pas une. */
function jourReel(iso: string): boolean {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

/**
 * Le jour qu'une valeur désigne, ou `null` si ce n'en est pas un.
 *
 * Trois écritures : celle des filtres (« 2026-10-04 », avec ou sans heure
 * derrière), la française (« 04/10/2026 ») et les deux mots qu'un modèle passe
 * tels quels — « aujourd'hui », « hier ».
 */
export function jourDemande(valeur: unknown, aujourdhui: string): string | null {
  const v = String(valeur ?? "").trim().toLowerCase();
  if (!v) return null;
  if (/^(?:aujourd['’]?hui|ce jour|today)$/.test(v)) return aujourdhui;
  if (/^(?:hier|yesterday)$/.test(v)) {
    const d = new Date(`${aujourdhui}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[t\s].*)?$/.exec(v);
  if (iso) return jourReel(`${iso[1]}-${iso[2]}-${iso[3]}`) ? `${iso[1]}-${iso[2]}-${iso[3]}` : null;
  const fr = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  if (fr) {
    const jour = `${fr[3]}-${fr[2].padStart(2, "0")}-${fr[1].padStart(2, "0")}`;
    return jourReel(jour) ? jour : null;
  }
  return null;
}

/** Ce que l'outil a compris de la demande. */
export interface DemandeDeMessages {
  limite: number;
  vue: "reception" | "envoyes";
  recherche: string | null;
  /** Du jour… au jour, AAAA-MM-JJ, bornes incluses. */
  depuis: string | null;
  jusqua: string | null;
}

/**
 * Les paramètres de « lister_messages », ramenés à ce que la messagerie sait
 * faire — banc d'essai compris.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * ⚠️  UNE DATE DANS « recherche » EST UNE PÉRIODE, PAS UN MOT À CHERCHER
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Banc du 04/10/2026, « résume-moi les messages reçus aujourd'hui » : trois
 * modèles sur cinq — les trois plus capables — ont passé la date du jour dans
 * « recherche ». La recherche porte sur l'objet, l'expéditeur et le
 * destinataire : aucun message ne s'appelle « 2026-10-04 ». L'outil rendait une
 * liste vide, et l'assistant répondait « aucun message reçu aujourd'hui » devant
 * une boîte qui en contenait deux. Une absence affirmée à tort est le pire de ce
 * qu'un assistant peut dire d'une boîte aux lettres.
 *
 * L'outil a désormais un paramètre pour cela (« depuis », « jusqu_a ») — et une
 * date arrivée par « recherche » y est reconduite, quoi que le modèle ait choisi.
 */
export function demandeDeMessages(p: Record<string, unknown>, aujourdhui: string = jourDeParis()): DemandeDeMessages {
  let recherche = p.recherche ? String(p.recherche).trim() : "";
  let depuis = jourDemande(p.depuis, aujourdhui);
  let jusqua = jourDemande(p.jusqu_a, aujourdhui);

  const jourCherche = jourDemande(recherche, aujourdhui);
  if (jourCherche) {
    // « Les messages du 4 » : ce jour-là, du matin au soir — sauf si une
    // période plus précise a déjà été donnée.
    depuis ??= jourCherche;
    jusqua ??= jourCherche;
    recherche = "";
  }
  // Des bornes à l'envers ne rendraient jamais rien : on les remet dans l'ordre.
  if (depuis && jusqua && depuis > jusqua) [depuis, jusqua] = [jusqua, depuis];

  return {
    limite: Math.min(Math.max(Number(p.limite ?? 15) || 15, 1), 30),
    vue: p.vue === "envoyes" ? "envoyes" : "reception",
    recherche: recherche || null,
    depuis,
    jusqua,
  };
}

/** « du 04/10/2026 » ; « du 01/10/2026 au 04/10/2026 » ; « depuis le… », « jusqu'au… ». */
function periodeLisible(depuis: string | null, jusqua: string | null): string | null {
  const fr = (j: string) => `${j.slice(8, 10)}/${j.slice(5, 7)}/${j.slice(0, 4)}`;
  if (depuis && jusqua) return depuis === jusqua ? `du ${fr(depuis)}` : `du ${fr(depuis)} au ${fr(jusqua)}`;
  if (depuis) return `depuis le ${fr(depuis)}`;
  if (jusqua) return `jusqu'au ${fr(jusqua)}`;
  return null;
}

/**
 * Ce que rend une liste de messages — composé en UN endroit, banc d'essai compris.
 *
 * ⚠️  LA SUITE EST DITE DANS LE RÉSULTAT. À « résume-moi les messages reçus », le
 *     modèle rendait la liste des objets et demandait s'il fallait en lire un —
 *     cinq passages sur cinq au banc d'essai, alors que la consigne disait le
 *     contraire. Une règle au bout du contexte ne pèse pas ; la même phrase,
 *     posée à côté de la liste qu'il vient de recevoir, est lue.
 */
export function listeDeMessages(
  messages: Record<string, unknown>[],
  o: {
    limite?: number;
    fiche?: { type_document: string; identifiant: string };
    /** Ce qui a été cherché, et sur quelle période — dit dans le résultat. */
    recherche?: string | null;
    depuis?: string | null;
    jusqua?: string | null;
  } = {},
): ResultatOutil {
  const periode = periodeLisible(o.depuis ?? null, o.jusqua ?? null);
  return {
    donnee: {
      ...(o.fiche ? { fiche: o.fiche } : {}),
      // La période RETENUE est dite : le modèle sait ainsi que sa date a été
      // comprise comme une date, même s'il l'avait passée ailleurs.
      ...(periode ? { periode } : {}),
      nombre: messages.length,
      ...(o.limite && messages.length >= o.limite
        ? { tronque: `Limite de ${o.limite} atteinte : il peut y en avoir d'autres.` }
        : {}),
      messages,
      ...(messages.length > 0
        ? {
            conseil:
              "Ce ne sont que les objets et les expéditeurs. Si la personne veut savoir ce que DISENT ces " +
              "messages — les résumer, y répondre, y trouver une information —, appelle maintenant " +
              "« lire_message » pour chacun des messages utiles, tous dans ce même tour, sans lui en " +
              "demander la permission.",
          }
        : // ── Rien trouvé PAR UN MOT : ce n'est pas « rien reçu » ─────────────
          //
          // La recherche ne lit que l'objet, l'expéditeur et le destinataire.
          // Un mot absent de ces trois champs ne dit rien de ce que la boîte
          // contient — et le modèle, lui, conclut. La suite lui est dite ici.
          o.recherche
          ? {
              conseil:
                `Aucun message ne porte « ${o.recherche} » dans son objet, son expéditeur ou son destinataire — ` +
                "la recherche ne lit ni le texte des messages ni leur date. Avant de dire à la personne qu'il n'y a " +
                "pas de message, relance « lister_messages » SANS « recherche » (avec « depuis » pour une date), " +
                "puis lis ceux qui peuvent correspondre.",
            }
          : {}),
    },
    resume: o.fiche
      ? messages.length === 0
        ? "Aucun échange rattaché à cette fiche."
        : `${messages.length} échange${messages.length > 1 ? "s" : ""} rattaché${messages.length > 1 ? "s" : ""}.`
      : messages.length === 0
        ? `Aucun message ${o.recherche ? `ne porte « ${o.recherche} »` : "ne correspond"}${periode ? ` ${periode}` : ""}.`
        : `${messages.length} message${messages.length > 1 ? "s" : ""} lu${messages.length > 1 ? "s" : ""}${periode ? ` ${periode}` : ""}.`,
  };
}

/** L'objet et l'expéditeur d'un message sont déjà le texte d'un tiers — s'il y en a un. */
const siDesMessages = (_p: Record<string, unknown>, resultat: unknown) => aRenduQuelqueChose(resultat);

const LISTER: Outil = {
  nom: "lister_messages",
  titre: "Lire la messagerie",
  lecture: true,
  exterieur: siDesMessages,
  exige: "mail",
  // L'atelier et la messagerie d'abord ; le CRM aussi, où « qu'a-t-il répondu ? »
  // est la question de tous les jours ; les Projets, pour « regarde le dernier mail
  // et mets la réunion dans mon agenda » (23/10/2026).
  origines: ["atelier", "mail", "crm", "erp", "gantt"],
  description:
    "Liste les e-mails des boîtes que la personne relève : les derniers reçus, les envoyés, ceux d'un " +
    "jour ou d'une période, ou ceux qui correspondent à une recherche (objet, expéditeur, destinataire). " +
    "Ne rend que le résumé de chaque message ; « lire_message » en donne le texte.",
  parametres: {
    type: "object",
    properties: {
      recherche: {
        type: "string",
        description:
          "Facultatif : un mot de l'objet, un nom, une adresse. JAMAIS une date — pour un jour ou une période, « depuis » et « jusqu_a ».",
      },
      depuis: {
        type: "string",
        description: "Facultatif : AAAA-MM-JJ. Les messages à partir de ce jour. Pour « aujourd'hui », la date du jour.",
      },
      jusqu_a: { type: "string", description: "Facultatif : AAAA-MM-JJ, jour inclus." },
      vue: { type: "string", enum: ["reception", "envoyes"], description: "Par défaut : reception." },
      limite: { type: "integer", description: "Maximum 30. Par défaut 15." },
    },
  },
  portee: () => "reversible",
  apercu: (p) => {
    const d = demandeDeMessages(p);
    const periode = periodeLisible(d.depuis, d.jusqua);
    return d.recherche
      ? `Chercher « ${d.recherche} » dans la messagerie${periode ? `, ${periode}` : ""}`
      : `Lire les ${d.vue === "envoyes" ? "messages envoyés" : periode ? "messages reçus" : "derniers messages reçus"}${periode ? ` ${periode}` : ""}`;
  },

  async executer(p, ctx): Promise<ResultatOutil> {
    exigerMessagerie(ctx);
    const d = demandeDeMessages(p);
    const messages = await derniersMessages(ctx.tenantId, acces(ctx), d);
    return listeDeMessages(messages.map(resume), d);
  },
};

const LIRE: Outil = {
  nom: "lire_message",
  titre: "Lire un message",
  lecture: true,
  exterieur: true,
  exige: "mail",
  origines: ["atelier", "mail", "crm", "erp", "gantt"],
  description:
    "Lit un e-mail en entier : expéditeur, destinataires, objet et texte. " +
    "À appeler avant de résumer un message ou d'y répondre — jamais de mémoire.",
  parametres: {
    type: "object",
    properties: {
      identifiant: { type: "string", description: "L'identifiant du message, tel que rendu par « lister_messages »." },
    },
    required: ["identifiant"],
  },
  portee: () => "reversible",
  apercu: () => "Lire le message",
  lienApres: (p) => ({ href: `/mail?message=${encodeURIComponent(String(p.identifiant ?? ""))}`, libelle: "Ouvrir le message" }),

  async executer(p, ctx): Promise<ResultatOutil> {
    exigerMessagerie(ctx);
    const m = await lireMessage(ctx.tenantId, acces(ctx), String(p.identifiant ?? ""));
    if (!m) {
      // ⚠️  Le même mot pour « n'existe pas » et « n'est pas à vous » : les
      //     distinguer dirait qu'il y a quelque chose à voir dans une boîte que
      //     la personne ne relève pas.
      throw new OutilRefuseError("Ce message est introuvable dans les boîtes que vous relevez.");
    }
    return {
      donnee: {
        ...resume(m),
        ...(m.copie ? { copie: m.copie } : {}),
        texte: enTexte(m.contenuHtml, m.texteBrut),
      },
      resume: `« ${m.objet.slice(0, 60)} » lu.`,
    };
  },
};

const ECHANGES: Outil = {
  nom: "messages_de_la_fiche",
  titre: "Lire les échanges d'une fiche",
  lecture: true,
  exterieur: siDesMessages,
  exige: "mail",
  origines: ["atelier", "mail", "crm", "erp"],
  description:
    "Liste les e-mails échangés à propos d'une fiche — une piste, une affaire, un client, un devis, " +
    "une facture. Répond à « qu'a-t-il répondu ? » et « où en est-on avec ce client ? ».",
  parametres: {
    type: "object",
    properties: {
      type_document: { type: "string", description: "Ex. « CRM Lead », « Quotation »." },
      identifiant: { type: "string" },
    },
    required: ["type_document", "identifiant"],
  },
  portee: () => "reversible",
  apercu: (p) => `Lire les échanges de « ${String(p.identifiant ?? "")} »`,

  async executer(p, ctx): Promise<ResultatOutil> {
    exigerMessagerie(ctx);
    const doctype = String(p.type_document ?? "");
    const nom = String(p.identifiant ?? "");
    if (!peutLire(doctype) || ecranRetire(doctype, ctx.ecransRetires)) {
      throw new OutilRefuseError(`Les échanges d'un « ${doctype} » ne sont pas consultables.`);
    }
    // ⚠️  ICI le droit vient du DOCUMENT : qui peut ouvrir un devis peut voir la
    //     correspondance de ce devis, même passée par une boîte qu'il ne relève
    //     pas. La fiche est donc LUE AVEC LA CLÉ DE LA PERSONNE avant toute
    //     chose — c'est Frappe qui dit si elle y a droit. Sans cette lecture,
    //     n'importe quel identifiant ouvrirait la correspondance d'un tiers.
    const fiche = await getDocOnTarget<{ name: string }>(ctx.cible, doctype, nom, ["name"]);
    if (!fiche) throw new OutilRefuseError(`Aucun « ${doctype} » ne porte l'identifiant « ${nom} ».`);

    const messages = await messagesDuDocument(ctx.tenantId, doctype, nom, 20);
    return listeDeMessages(messages.map(resume), { fiche: { type_document: doctype, identifiant: nom } });
  },
};

enregistrerOutil(LISTER);
enregistrerOutil(LIRE);
enregistrerOutil(ECHANGES);
