import "server-only";

import { boitesExpeditrices, boiteExpeditrice } from "@/lib/mail/depot";
import { expedier } from "@/lib/mail/envoi";
import { markdownEnTexte } from "@/lib/mail/texte";
import { sansFormules } from "@/lib/mail/formules";
import { controleDuMessage, defautDuMessage, MESSAGERIES_PUBLIQUES } from "@/lib/atelier/message";
import { choisirLaBoite } from "@/lib/atelier/expediteur";
import { citations } from "@/lib/atelier/fil";
import { usageDeLAdresse } from "@/lib/web/page";
import { siteDeLHote } from "@/lib/web/sites";
import { filDeConversation } from "@/lib/atelier/depot";
import { adresseDuContact, corpsAvecMention, destinatairesDuWeb, type LigneDuFil } from "@/lib/atelier/provenance";
import { desinscrits } from "@/lib/growth/depot";
import { lienDeDesinscription } from "@/lib/growth/jeton";
import type { DetailGeste } from "@/lib/atelier/fil";
import {
  enregistrerOutil,
  OutilRefuseError,
  type CeQuiEstLu,
  type ContexteOutil,
  type Outil,
  type ResultatOutil,
} from "@/lib/atelier/registre";

/**
 * Envoyer un e-mail — le seul outil de l'atelier qui SORT de l'entreprise.
 *
 * ── Toujours sensible, sans exception de forme ────────────────────────────
 *
 * Il n'existe pas d'envoi « anodin ». Un message part chez quelqu'un, s'affiche
 * dans les messages envoyés de l'entreprise, et ne se rattrape pas. Sa portée
 * est donc constante — contrairement à celle des documents, qui dépend du type.
 *
 * ── Quelle boîte, et pourquoi pas celle de la plateforme ──────────────────
 *
 * ⚠️  Le produit a DEUX chaînes d'envoi, et les confondre ici serait une faute
 *     visible par le destinataire. La chaîne de la PLATEFORME
 *     (`support@node-tech.eu`) sert aux messages de NØDE OS à ses clients — c'est
 *     elle qu'utilise le résumé planifié d'Autopilot.
 *
 *     Ici, c'est l'inverse : un message écrit par l'agent au nom d'un salarié,
 *     pour un client ou un collègue. Il doit donc partir de la BOÎTE DE
 *     L'ENTREPRISE, apparaître dans ses messages envoyés, et porter sa signature.
 *     L'envoyer depuis la plateforme ferait arriver chez un client un courrier
 *     signé d'un fournisseur de logiciel dont il n'a jamais entendu parler.
 *
 * Sans boîte raccordée, l'outil REFUSE en le disant. Un repli silencieux sur la
 * plateforme serait exactement la confusion décrite au-dessus.
 *
 * ── ⚠️  PLUSIEURS BOÎTES : ON DEMANDE, ON NE DEVINE PAS ───────────────────
 *
 * L'outil choisissait tout seul — la boîte de la personne, sinon la première de
 * la liste. C'était commode et faux : une entreprise a souvent `contact@`,
 * `compta@` et l'adresse du dirigeant, et une relance de facture partie de
 * l'accueil fait arriver la réponse au mauvais endroit, sans qu'aucune erreur
 * ne le signale.
 *
 * Quand plusieurs adresses sont possibles et qu'aucune n'est nommée, l'outil
 * REFUSE en les listant. Le modèle lit ce refus et pose la question ; la
 * personne répond ; le modèle réessaie avec `expediteur`.
 *
 * ⚠️  ET LE MODÈLE NE PEUT TOUJOURS PAS INVENTER D'ADRESSE. `expediteur` est
 *     rapproché de la liste des boîtes AUTORISÉES, relue à l'exécution avec les
 *     droits de la personne. Une valeur inconnue est refusée, jamais approchée :
 *     accepter « la plus proche » laisserait un modèle écrire au nom d'un
 *     collègue par une faute de frappe bien choisie.
 *
 * ── La boîte est choisie AVANT la carte (05/10/2026) ──────────────────────
 *
 * Ce choix se faisait à l'envoi, donc après l'accord : la personne approuvait
 * une carte « depuis » une adresse inventée, ou sans adresse du tout, et
 * l'apprenait par un échec. `preparer` le fait désormais avant — la règle est
 * dans `expediteur.ts` — et la carte montre toujours la boîte RÉELLE. L'envoi
 * refait le même choix, sans indulgence : c'est lui qui fait foi.
 */

/**
 * Les boîtes depuis lesquelles cette personne peut écrire.
 *
 * ⚠️  `isManager: false`, même pour un Dirigeant : écrire depuis la boîte
 *     personnelle d'un collègue n'est pas un droit de direction.
 */
async function boitesDEnvoi(ctx: Pick<ContexteOutil, "tenantId" | "userId">) {
  return (await boitesExpeditrices(ctx.tenantId, { userId: ctx.userId, isManager: false })).filter((b) => b.sortant);
}

/**
 * La demande, avec la boîte d'où elle partira — établie avant la carte.
 *
 * Commune à l'envoi et à l'envoi groupé : le lot pose la question UNE fois, au
 * lieu de la reposer à chacun de ses vingt messages.
 */
async function avecLaBoite(
  p: Record<string, unknown>,
  ctx: ContexteOutil,
  lu: CeQuiEstLu,
): Promise<Record<string, unknown>> {
  let boites;
  try {
    boites = await boitesDEnvoi(ctx);
  } catch (err) {
    // La liste ne se lit pas : le geste suit son cours, et l'envoi tranchera.
    console.error("[atelier] boîtes d'envoi illisibles avant la carte", err);
    return p;
  }
  const choix = choisirLaBoite(p.expediteur, boites, { connue: lu.connu });
  if ("refus" in choix) throw new OutilRefuseError(choix.refus, { definitif: choix.definitif });
  return { ...p, expediteur: choix.boite.adresse };
}

/**
 * Ce que la carte d'accord montre d'un envoi, pour un fil donné.
 *
 * ⚠️  LE CORPS DU MESSAGE EST MONTRÉ. La carte n'affichait que l'aperçu — objet
 *     et destinataire — et la personne approuvait un texte qu'elle n'avait pas
 *     lu (relevé le 30/09/2026). Ce qui part est ce qui est affiché ici : le
 *     même passage par `markdownEnTexte` qu'à l'envoi.
 *
 * ⚠️  ET D'OÙ VIENT L'ADRESSE, quand elle vient du web. Une adresse relevée sur
 *     une page publique n'est pas celle d'un client : la personne doit voir la
 *     page, et le message porte la mention due à un inconnu — la même, ici et à
 *     l'envoi (`corpsAvecMention`).
 *
 * Séparé de l'outil pour être calculable sans base : le banc d'essai le rejoue
 * sur son propre fil.
 */
export function detailsDeLEnvoi(
  p: Record<string, unknown>,
  fil: readonly LigneDuFil[],
  o: { lien?: (adresse: string) => string | null; opposes?: ReadonlySet<string> } = {},
): DetailGeste[] {
  const doc = p.document as { type_document?: string; identifiant?: string; joindre_pdf?: boolean } | undefined;
  const duWeb = destinatairesDuWeb(p.destinataires, fil);
  const opposes = duWeb.filter((d) => o.opposes?.has(d.adresse));
  return [
    { libelle: "À", valeur: String(p.destinataires ?? "") },
    ...duWeb.map((d) => ({ libelle: "Adresse lue sur", valeur: d.page })),
    // Dit AVANT l'accord : l'envoi sera refusé, autant ne pas le découvrir après.
    ...opposes.map((d) => ({
      libelle: "Opposition",
      valeur: `${d.adresse} a demandé à ne plus recevoir de messages de votre entreprise : cet envoi sera refusé.`,
    })),
    ...(p.expediteur ? [{ libelle: "Depuis", valeur: String(p.expediteur) }] : []),
    { libelle: "Objet", valeur: String(p.objet ?? "") },
    { libelle: "Message", valeur: corpsAvecMention(markdownEnTexte(String(p.message ?? "")), duWeb, lienPour(duWeb, o.lien)) },
    ...(doc?.type_document && doc?.identifiant
      ? [
          {
            libelle: doc.joindre_pdf ? "Pièce jointe" : "Rattaché à",
            valeur: doc.joindre_pdf ? `${doc.identifiant} (PDF)` : doc.identifiant,
          },
        ]
      : []),
  ];
}

/**
 * Le lien d'opposition d'un message adressé à UNE adresse relevée sur le web.
 *
 * Un message, un destinataire, un lien : à plusieurs, chacun verrait le lien de
 * l'autre — la mention garde alors la réponse pour seul recours.
 */
function lienPour(duWeb: readonly { adresse: string }[], lien?: (adresse: string) => string | null): string | null {
  return duWeb.length === 1 && lien ? lien(duWeb[0].adresse) : null;
}

/** Le lien signé — ou rien, si la clé de signature manque : le message part quand même, avec l'autre mention. */
function lienDOpposition(tenantId: string): (adresse: string) => string | null {
  return (adresse) => {
    try {
      return lienDeDesinscription(tenantId, adresse);
    } catch {
      return null;
    }
  };
}

const ENVOYER: Outil = {
  nom: "envoyer_email",
  titre: "Envoyer un e-mail",
  exige: "mail",
  description:
    "Envoie un e-mail depuis la messagerie de l'entreprise. C'est L'OUTIL À APPELER quand la personne " +
    "demande d'ENVOYER, de RELANCER par e-mail ou d'ÉCRIRE À quelqu'un : une carte lui montre le " +
    "message et lui demande son accord avant le départ — n'utilise pas « preparer_message » à la " +
    "place. Rédiger un message complet et signé : il part tel quel.",
  parametres: {
    type: "object",
    properties: {
      destinataires: {
        type: "string",
        description: "Adresses séparées par des virgules.",
      },
      objet: { type: "string" },
      message: {
        type: "string",
        description:
          "Le corps du message, en TEXTE BRUT : ni HTML, ni markdown (pas de **, de #, ni de " +
          "puces). Des phrases, des retours à la ligne, une formule de politesse, une signature.",
      },
      expediteur: {
        type: "string",
        description:
          "Adresse d'envoi, à choisir parmi celles de l'entreprise. À demander à " +
          "l'utilisateur quand il y en a plusieurs ; ne jamais l'inventer.",
      },

      document: {
        type: "object",
        description:
          "Document à rattacher, et dont joindre le PDF. Ex. {\"type_document\":\"Quotation\",\"identifiant\":\"DEV-0001\"}.",
        properties: {
          type_document: { type: "string" },
          identifiant: { type: "string" },
          joindre_pdf: { type: "boolean" },
        },
      },
    },
    required: ["destinataires", "objet", "message"],
  },
  portee: () => "sensible",
  controler: (p, lu) =>
    controleDuMessage(defautDuMessage(p, {
      destinataireExige: true,
      connu: lu.connu,
      duWeb: lu.duWeb,
      reservee: lu.reservee,
      presentation: lu.presentation,
      nombreConnu: lu.nombreConnu,
      echangeConnu: lu.echangeConnu,
    })),
  // ⚠️  L'EXPÉDITEUR FIGURE DANS L'APERÇU. C'est l'écran de validation qui
  //     engage la personne : lui montrer le destinataire sans lui montrer
  //     depuis quelle adresse part le message lui ferait approuver la moitié de
  //     ce qu'elle croit approuver.
  apercu: (p) =>
    `Envoyer « ${String(p.objet ?? "").slice(0, 70)} » à ${String(p.destinataires ?? "")}` +
    (p.expediteur ? ` depuis ${String(p.expediteur)}` : ""),
  preparer: avecLaBoite,
  // Retouchables à la main sur la carte ; le destinataire et la boîte, non.
  modifiables: [
    { champ: "objet", libelle: "Objet", longueurMax: 300 },
    { champ: "message", libelle: "Message", multiligne: true, longueurMax: 20_000 },
  ],
  // Le fil est relu en base ; s'il ne se lit pas, la carte s'affiche quand même,
  // sans la source — et l'envoi, lui, refusera de partir (voir `executer`).
  details: async (p, lecture) =>
    detailsDeLEnvoi(p, await filDeConversation(lecture.tenantId, lecture.conversationId).catch(() => []), {
      lien: lienDOpposition(lecture.tenantId),
      opposes: await desinscrits(lecture.tenantId).catch(() => new Set<string>()),
    }),

  async executer(p, ctx): Promise<ResultatOutil> {
    // ⚠️  Les boîtes autorisées sont relues À L'EXÉCUTION, avec les droits de la
    //     personne. Le modèle peut NOMMER une adresse, il ne peut pas en
    //     inventer : ce qu'il propose est rapproché de cette liste.
    const acces = { userId: ctx.userId, isManager: false };
    // ⚠️  SANS `connue` : à l'envoi, une adresse qui n'est pas une boîte de la
    //     personne est refusée, quelle qu'en soit l'origine. L'indulgence de la
    //     préparation (`avecLaBoite`) ne vaut que pour ce qui n'est pas encore
    //     montré — après, la carte a affiché une adresse, et c'est celle-là.
    const choix = choisirLaBoite(p.expediteur, await boitesDEnvoi(ctx));
    if ("refus" in choix) throw new OutilRefuseError(choix.refus, { definitif: choix.definitif });
    const choisie = choix.boite;

    const boite = await boiteExpeditrice(ctx.tenantId, acces, choisie.id);
    if (!boite) {
      throw new OutilRefuseError("La boîte d'envoi est devenue indisponible.");
    }

    const doc = p.document as
      | { type_document?: string; identifiant?: string; joindre_pdf?: boolean }
      | undefined;

    // ⚠️  Relu dans le FIL au moment de l'envoi, et non repris de la carte :
    //     ce qui part est recalculé sur ce que la conversation a réellement lu.
    //     Si le fil ne se lit pas, on n'envoie pas : mieux vaut un échec dit
    //     qu'un message à un inconnu sans la mention qui lui est due.
    const duWeb = destinatairesDuWeb(p.destinataires, await filDeConversation(ctx.tenantId, ctx.conversationId));

    // ── Celui qui a dit non ne reçoit plus rien ──────────────────────────────
    //
    // ⚠️  La liste des oppositions est celle des séquences : quelqu'un qui a
    //     cliqué « ne plus recevoir de messages » ne doit pas être retrouvé sur
    //     le web trois mois plus tard et démarché de nouveau. Seulement pour une
    //     adresse du WEB : un client désinscrit des séquences reçoit encore ses
    //     relances de facture. Si la liste ne se lit pas, on n'envoie pas.
    if (duWeb.length > 0) {
      const opposes = await desinscrits(ctx.tenantId);
      const oppose = duWeb.find((d) => opposes.has(d.adresse));
      if (oppose) {
        throw new OutilRefuseError(
          `${oppose.adresse} a demandé à ne plus recevoir de messages de votre entreprise : le message n'est PAS ` +
            "parti, et ne lui sera pas renvoyé.",
        );
      }
    }

    const r = await expedier(ctx.tenantId, boite, {
      destinataires: String(p.destinataires ?? ""),
      objet: String(p.objet ?? ""),
      // ⚠️  Le corps part en texte brut : un « **Bonjour** » arriverait avec ses
      //     astérisques chez le client. La consigne l'interdit au modèle ; ici
      //     on le garantit, quoi qu'il ait écrit.
      message: corpsAvecMention(markdownEnTexte(String(p.message ?? "")), duWeb, lienPour(duWeb, lienDOpposition(ctx.tenantId))),
      document:
        doc?.type_document && doc?.identifiant
          ? {
              doctype: doc.type_document,
              nom: doc.identifiant,
              joindrePdf: Boolean(doc.joindre_pdf),
            }
          : null,
    });

    // ── Ce que la file d'envoi dit du message ────────────────────────────────
    //
    // ⚠️  L'outil annonçait « Message envoyé » QUEL QUE SOIT `r.etat`. Or
    //     `expedier` vérifie la file : un site dont l'envoi est coupé répond 200
    //     sans rien expédier, et la ligne reste « en attente ». Dire « envoyé »
    //     dans ce cas, c'est la faute qu'un agent ne doit jamais commettre.
    if (r.etat === "echec") {
      throw new OutilRefuseError(
        `Le message n'est PAS parti : ${r.detail ?? "la messagerie a refusé l'envoi"}.`,
      );
    }
    const constat =
      r.etat === "envoye"
        ? "parti, vérifié dans la file d'envoi"
        : r.etat === "programme"
          ? "programmé, pas encore parti"
          : r.etat === "en_attente"
            ? "remis à la file d'envoi, pas encore parti"
            : "remis à la messagerie, départ non confirmé";

    return {
      donnee: {
        etat: r.etat,
        constat,
        communication: r.communication,
        expediteur: boite.adresse,
        pieces_jointes: r.piecesJointes,
      },
      resume: `Message pour ${String(p.destinataires)} depuis ${boite.adresse} — ${constat}.`,
    };
  },
};

// ═══════════════════════════════════════════════════════════════════════════
// Écrire à plusieurs contacts : un appel, un message par destinataire
// ═══════════════════════════════════════════════════════════════════════════

const CONTACTS_MAX = 20;

// Le texte commun, débarrassé de la formule d'appel et de la signature : la
// fonction vit dans `lib/mail/formules`, où les comptes-rendus de réunion la
// reprennent pour leurs brouillons. Réexportée ici pour qui l'importait déjà.
export { sansFormules };

/**
 * Le message d'UN contact : la formule d'appel, sa phrase à lui, le texte
 * commun, et la signature — celle de la personne, écrite par le code.
 *
 * ⚠️  LA SIGNATURE N'EST PAS LAISSÉE AU MODÈLE. Il signait « Marie Durand et
 *     Jean Martin, fondateurs » — Jean Martin n'existe pas — ou ajoutait une
 *     adresse de contact de son cru. Le prénom, le nom et l'entreprise sont
 *     ceux du compte : il n'y a rien à rédiger.
 */
export function messagePourUnContact(
  o: { accroche?: string; texte: string },
  qui: { nomComplet: string; tenantNom: string },
): string {
  const accroche = sansFormules(String(o.accroche ?? ""));
  return [
    "Bonjour,",
    ...(accroche ? [accroche] : []),
    sansFormules(o.texte),
    `Cordialement,\n${qui.nomComplet}\n${qui.tenantNom}`,
  ].join("\n\n");
}

const ECRIRE_AUX_CONTACTS: Outil = {
  nom: "ecrire_aux_contacts",
  titre: "Écrire à plusieurs contacts",
  exige: "mail",
  origines: ["atelier", "crm", "growth"],
  description:
    "LE BON OUTIL pour écrire à PLUSIEURS destinataires à la fois — des contacts trouvés sur le web, " +
    "plusieurs pistes, plusieurs clients. UN SEUL appel : tu donnes l'objet, le texte commun, et la liste " +
    "des contacts avec, pour chacun, son nom (ou son adresse) et une phrase d'accroche qui ne parle que de lui. Chacun reçoit SON " +
    "message ; la personne les voit réunis sur une carte et coche ceux qu'elle veut envoyer. " +
    "N'écris ni « Bonjour » ni signature : ils sont ajoutés pour toi.",
  parametres: {
    type: "object",
    properties: {
      contacts: {
        type: "array",
        description: "Un élément par destinataire. Vingt au plus.",
        items: {
          type: "object",
          properties: {
            nom: {
              type: "string",
              description:
                "Pour un contact trouvé par « trouver_des_contacts » : son NOM, tel que la recherche l'a rendu. " +
                "Son adresse est alors reprise de la recherche — tu n'as pas à la recopier.",
            },
            adresse: {
              type: "string",
              description:
                "Pour tout autre destinataire (une piste, un client) : SON adresse e-mail, recopiée telle qu'elle " +
                "a été lue. Une seule par contact ; jamais une adresse marquée « RÉSERVÉE » à un service.",
            },
            accroche: {
              type: "string",
              description:
                "UNE phrase qui ne parle que de lui, tirée de ce que tu as LU sur sa page ou sa fiche — différente " +
                "pour chaque contact. Ne cite entre guillemets que ce qui y est écrit mot pour mot. " +
                "Ex. « Votre rubrique consacrée aux artisans du Bessin nous a donné envie de vous écrire. »",
            },
          },
        },
      },
      objet: { type: "string", description: "L'objet du message, le même pour tous." },
      texte: {
        type: "string",
        description:
          "Le texte commun à tous, en TEXTE BRUT : trois à six phrases — ce que la personne a dit vouloir " +
          "présenter, avec SES mots et rien de plus, puis la suite qu'elle propose. SANS « Bonjour », SANS " +
          "signature, sans texte à trous, sans chiffre qu'elle n'a pas donné.",
      },
      expediteur: { type: "string", description: "Adresse d'envoi, quand l'entreprise en a plusieurs." },
    },
    required: ["contacts", "objet", "texte"],
  },
  portee: () => "sensible",
  apercu: (p) => {
    const n = Array.isArray(p.contacts) ? p.contacts.length : 0;
    return `Écrire à ${n} contact${n > 1 ? "s" : ""} : « ${String(p.objet ?? "").slice(0, 60)} »`;
  },

  // La boîte se choisit UNE fois, pour tout le lot — avant d'en faire des gestes.
  preparer: avecLaBoite,

  eclater(p, ctx, lu) {
    const bruts = Array.isArray(p.contacts) ? (p.contacts as unknown[]) : [];
    const vus = new Set<string>();
    // ── L'adresse d'un contact du web est celle qui a été LUE ───────────────
    //
    // Le modèle nomme le contact, ou recopie son adresse — et la recopie de
    // travers une fois sur deux sur les petits modèles (« contact@ » pour
    // « redaction@ »). L'adresse est donc retrouvée dans le résultat de la
    // recherche, par le nom ou par le site : voir `adresseDuContact`.
    const duWeb = lu.contactsDuWeb?.() ?? [];
    let contacts = bruts.flatMap((c) => {
      const o = (c && typeof c === "object" ? c : { adresse: c }) as { adresse?: unknown; nom?: unknown; accroche?: unknown };
      const adresse = adresseDuContact(
        { adresse: String(o.adresse ?? ""), nom: String(o.nom ?? "") },
        duWeb,
        lu.connu,
        MESSAGERIES_PUBLIQUES,
      );
      if (!adresse.includes("@") || vus.has(adresse)) return [];
      vus.add(adresse);
      return [{ adresse, accroche: String(o.accroche ?? "").trim() }];
    });
    if (contacts.length === 0) {
      throw new OutilRefuseError(
        "Aucun contact avec une adresse e-mail : donne la liste « contacts », avec pour chacun son « nom » (un " +
          "contact trouvé sur le web) ou son « adresse ». Un contact dont le site ne publie pas d'adresse ne " +
          "reçoit pas de message : dis-le à la personne.",
      );
    }

    // ── À un inconnu, on n'écrit pas deux fois ──────────────────────────────
    //
    // Un journal publie « rédaction@ » et « accueil@ » : le modèle qui passe les
    // deux lui envoie deux fois la même présentation. Parmi les adresses relevées
    // sur le web, une seule par maison — la porte d'entrée (`usageDeLAdresse`),
    // sinon la première donnée. Les adresses que l'entreprise connaît déjà ne
    // sont pas touchées : trois interlocuteurs d'un même client sont trois
    // personnes à qui elle a choisi d'écrire.
    const maisonDe = (adresse: string) => {
      const domaine = adresse.split("@")[1] ?? "";
      return lu.duWeb?.(adresse) && !MESSAGERIES_PUBLIQUES.has(domaine) ? siteDeLHote(domaine) : null;
    };
    const rang = (adresse: string) => {
      const usage = usageDeLAdresse(adresse);
      return (lu.reservee?.(adresse) || usage === "specialisee" ? 2 : usage === "nominative" ? 1 : 0);
    };
    const retenue = new Map<string, string>();
    for (const c of contacts) {
      const maison = maisonDe(c.adresse);
      if (!maison) continue;
      const deja = retenue.get(maison);
      if (!deja || rang(c.adresse) < rang(deja)) retenue.set(maison, c.adresse);
    }
    contacts = contacts.filter((c) => {
      const maison = maisonDe(c.adresse);
      return !maison || retenue.get(maison) === c.adresse;
    });

    if (contacts.length > CONTACTS_MAX) {
      throw new OutilRefuseError(`${contacts.length} contacts d'un coup : ${CONTACTS_MAX} au plus par appel.`);
    }
    if (!sansFormules(String(p.texte ?? ""))) {
      throw new OutilRefuseError("Le texte commun est vide : rédige ce que l'entreprise propose, en trois à six phrases.");
    }

    // ── Une accroche qui ne parle que de lui ────────────────────────────────
    //
    // « Personnalisé » a un sens vérifiable : la phrase n'est pas la même pour
    // tous, et ce qu'elle CITE entre guillemets — une rubrique, un titre — a été
    // lu. Une rubrique inventée est la première chose que le destinataire voit.
    const accroches = contacts.map((c) => sansFormules(c.accroche)).filter(Boolean);
    if (contacts.length > 1 && accroches.length > 1 && new Set(accroches.map((a) => a.toLowerCase())).size === 1) {
      throw new OutilRefuseError(
        "La même phrase d'accroche pour tous les contacts n'en est pas une : écris pour CHACUN une phrase tirée " +
          "de ce que tu as lu sur SA page (sa ville, sa rubrique, son activité) — ou laisse l'accroche vide.",
      );
    }
    for (const c of contacts) {
      const inconnue = citations(c.accroche).find((cite) => !lu.connu(cite));
      if (inconnue) {
        throw new OutilRefuseError(
          `L'accroche pour ${c.adresse} cite « ${inconnue} », que tu n'as lu nulle part : ne cite entre guillemets ` +
            "que ce qui est écrit sur sa page. Reformule sans cette citation, ou laisse l'accroche vide.",
        );
      }
    }

    return contacts.map((c) => ({
      outil: "envoyer_email",
      params: {
        destinataires: c.adresse,
        objet: String(p.objet ?? ""),
        message: messagePourUnContact({ accroche: c.accroche, texte: String(p.texte ?? "") }, ctx),
        ...(p.expediteur ? { expediteur: p.expediteur } : {}),
      },
    }));
  },

  // Jamais exécuté : la boucle le remplace par ses gestes avant toute chose.
  async executer(): Promise<ResultatOutil> {
    throw new OutilRefuseError("Cet outil prépare des envois : il ne s'exécute pas lui-même.");
  },
};

enregistrerOutil(ENVOYER);
enregistrerOutil(ECRIRE_AUX_CONTACTS);
