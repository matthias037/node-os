import "server-only";

import { createHash } from "node:crypto";

import { espaceOuvert } from "@/lib/comptes-relies/ouverture";
import { callLlm, type LlmCallParams } from "@/lib/llm/egress";
import type { MessageComplet } from "@/lib/mail/messages";
import {
  CONSIGNE,
  VERSION_PROPOSITIONS,
  demandeAuModele,
  descriptionDe,
  extraireJson,
  fichierIcs,
  lienDeVisio,
  lienGoogleAgenda,
  lienOutlook,
  lireRendezVous,
  meriteUneLecture,
  normaliser,
  pasEncoreFini,
  quandEnClair,
  type RendezVousPropose,
} from "@/lib/mail/rendez-vous-propose";
import type { SaisieRendezVous } from "@/lib/agenda/enregistres";
import { enTexte } from "@/lib/mail/texte";
import { PiiShield } from "@/lib/privacy/pii";

/**
 * Les actions que l'IA propose sous un message reçu — aujourd'hui : « Ajouter
 * à l'agenda » quand le message fixe un rendez-vous.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * QUAND LE MODÈLE EST APPELÉ
 * ════════════════════════════════════════════════════════════════════════════
 *
 * À l'OUVERTURE d'un message reçu, jamais en tâche de fond sur toute la boîte :
 * on ne lit que ce que la personne lit. Et seulement si le texte porte un
 * indice de date ou d'heure (`meriteUneLecture`) — la plupart des e-mails n'en
 * ont pas, et ne coûtent rien.
 *
 * ── Ce que ça coûte, et à qui ──────────────────────────────────────────────
 *
 * Le niveau « faible » (classer, extraire). Mesuré le 15/10/2026 sur le vrai
 * modèle (`./ops/banc-propositions-mail.sh`) : 1 300 à 1 370 jetons envoyés,
 * 0,017 à 0,018 centime par message lu, réponse en 0,3 à 1 s. AUCUN
 * crédit n'est débité — personne n'a cliqué, comme pour l'assistant des
 * marchés (`lib/marches/fiche-ia.ts`) : le coût est le nôtre, imputé à
 * l'entreprise, visible dans la marge (`feature: "mail_propositions"`).
 *
 * ── Ce qui est gardé ────────────────────────────────────────────────────────
 *
 * La réponse relue, en MÉMOIRE du serveur, quelques heures : rouvrir le
 * message, ou l'écran qui se rafraîchit après une étoile, ne repaie pas la
 * lecture. Rien n'est écrit en base, rien dans les journaux — un redémarrage
 * oublie tout, et c'est voulu.
 *
 * ── Ce qui part chez le fournisseur ─────────────────────────────────────────
 *
 * L'objet, le texte et le NOM de l'expéditeur, passés par le bouclier : les
 * adresses et téléphones sont remplacés par des jetons avant l'envoi
 * (`lib/llm/egress.ts`). La réponse n'est PAS démasquée — un jeton revenu
 * dans un titre en est simplement ôté.
 *
 * ⚠️  Un échec ne se voit pas à l'écran, et c'est voulu : personne n'a rien
 *     demandé. Le message s'affiche tel quel, sans proposition.
 */

/**
 * Ouvert à cet espace ? Réglage `MAIL_PROPOSITIONS_ESPACES` — vide : personne ;
 * des identifiants : ces espaces ; `*` : tous. Fermé par défaut : le texte des
 * e-mails part chez notre prestataire d'IA sans qu'on clique, et la page de
 * confidentialité doit le dire avant que cela vaille pour un client.
 */
export const propositionsOuvertesA = (tenantId: string): boolean =>
  espaceOuvert(tenantId, process.env.MAIL_PROPOSITIONS_ESPACES);

const NIVEAU = "faible" as const;
// Une demande courte, une réponse de quelques lignes : quelques secondes. Le panneau n'attend pas — la proposition
// arrive après le message, ou n'arrive pas.
const DELAI_MS = 20_000;

/** Combien de temps une lecture est resservie. Un échec est réessayé plus tôt : c'était peut-être une saturation. */
const DUREE_MS = 6 * 3_600_000;
const DUREE_ECHEC_MS = 2 * 60_000;
const ENTREES_MAX = 500;
/** Au-delà, plus aucune lecture pour cette personne jusqu'au lendemain : de quoi lire toute une boîte, pas de quoi la vider. */
const LECTURES_PAR_JOUR = 300;

interface Lecture {
  expire: number;
  rendezVous: Promise<RendezVousPropose[]>;
}

const lectures = new Map<string, Lecture>();
const compteurs = new Map<string, { jour: string; n: number }>();

/** Le texte que lit le modèle, et sur lequel la relecture vérifie ses dates : l'objet, puis le corps. */
function sourceDe(message: MessageComplet): { texte: string; source: string } {
  const texte = enTexte(message.contenuHtml, message.texteBrut);
  return { texte, source: `${message.objet}\n${texte}` };
}

/**
 * Vaut-il la peine de lire ce message ? Décidé SANS le modèle : l'écran s'en
 * sert pour ne rien préparer du tout quand la réponse est non.
 */
export function lectureUtile(message: MessageComplet): boolean {
  return message.recu && meriteUneLecture(sourceDe(message).source);
}

/** Une lecture de plus pour cette personne aujourd'hui — ou `false` si elle a atteint la borne. */
function compter(userId: string, maintenant: number): boolean {
  const jour = new Date(maintenant).toISOString().slice(0, 10);
  const c = compteurs.get(userId);
  if (!c || c.jour !== jour) {
    compteurs.set(userId, { jour, n: 1 });
    return true;
  }
  if (c.n >= LECTURES_PAR_JOUR) return false;
  c.n += 1;
  return true;
}

/** Garder `lectures` sous sa borne : les plus anciennes entrées partent d'abord (une `Map` garde l'ordre d'insertion). */
function ranger(maintenant: number): void {
  for (const [cle, l] of lectures) if (l.expire <= maintenant) lectures.delete(cle);
  while (lectures.size > ENTREES_MAX) lectures.delete(lectures.keys().next().value as string);
}

/** L'appel au modèle, injecté pour être éprouvé sans fournisseur — `callLlm` en service. */
export type Appel = (params: LlmCallParams) => Promise<{ maskedContent: string }>;

async function lire(params: {
  tenantId: string;
  userId: string;
  message: MessageComplet;
  maintenant: number;
  appeler: Appel;
}): Promise<RendezVousPropose[]> {
  const { message } = params;
  const { texte, source } = sourceDe(message);
  const shield = new PiiShield();
  const resultat = await params.appeler({
    niveau: NIVEAU,
    messages: [
      { role: "system", content: CONSIGNE },
      {
        role: "user",
        content: demandeAuModele({
          date: message.date,
          expediteur: message.expediteurNom ?? "",
          objet: message.objet,
          texte,
        }),
      },
    ],
    temperature: 0,
    json: true,
    timeoutMs: DELAI_MS,
    shield,
    feature: "mail_propositions",
    tenantId: params.tenantId,
    userId: params.userId,
  });
  return lireRendezVous(
    extraireJson(resultat.maskedContent),
    { source, date: message.date, maintenant: params.maintenant },
    lienDeVisio(message.contenuHtml, message.texteBrut ?? ""),
  );
}

/**
 * Les rendez-vous que ce message fixe, à proposer — ou une liste vide.
 *
 * Ne lève jamais : un modèle saturé, un délai dépassé, une donnée qui n'a pas
 * pu être masquée donnent une liste vide, et le message s'affiche sans
 * proposition.
 *
 * ⚠️  `message` doit venir de `lireMessage`, qui a déjà vérifié le droit de
 *     l'appelant sur sa boîte. Rien n'est revérifié ici.
 */
export async function rendezVousDuMessage(params: {
  tenantId: string;
  userId: string;
  message: MessageComplet;
  maintenant?: number;
  appeler?: Appel;
}): Promise<RendezVousPropose[]> {
  const maintenant = params.maintenant ?? Date.now();
  const appeler = params.appeler ?? callLlm;
  if (!lectureUtile(params.message)) return [];

  // Le texte entre dans la clé : un message dont Frappe complète le corps après coup est relu.
  const empreinte = createHash("sha256").update(sourceDe(params.message).source).digest("hex").slice(0, 16);
  const cle = `${params.tenantId}:${params.message.id}:${VERSION_PROPOSITIONS}:${empreinte}`;

  let lecture = lectures.get(cle);
  if (!lecture || lecture.expire <= maintenant) {
    if (!compter(params.userId, maintenant)) return [];
    const nouvelle: Lecture = { expire: maintenant + DUREE_MS, rendezVous: Promise.resolve([]) };
    nouvelle.rendezVous = lire({ ...params, maintenant, appeler }).catch((erreur: unknown) => {
      nouvelle.expire = maintenant + DUREE_ECHEC_MS;
      // Le motif seulement : ni le texte, ni l'objet du message.
      console.warn(`[mail-propositions] lecture impossible : ${erreur instanceof Error ? erreur.name : "erreur"}`);
      return [];
    });
    lectures.set(cle, nouvelle);
    ranger(maintenant);
    lecture = nouvelle;
  }

  // Resservie plus tard dans la journée, une lecture peut porter un rendez-vous fini depuis.
  return (await lecture.rendezVous).filter((rdv) => pasEncoreFini(rdv, maintenant));
}

/** Ce que la carte d'un rendez-vous affiche, ce que son bouton enregistre, et ce que son menu ouvre ou télécharge. */
export interface CarteDeRendezVous {
  cle: string;
  /** Ce que « Ajouter à mon agenda » enregistre dans NØDE OS (`POST /api/agenda/rendez-vous`). */
  saisie: SaisieRendezVous;
  titre: string;
  quand: string;
  lieu: string;
  visio: string | null;
  liens: { google: string; outlook: string; "outlook-com": string };
  ics: string;
  nomFichier: string;
}

/** « Visite de chantier avec M. Leroy » → « visite-de-chantier-avec-m-leroy.ics ». */
function nomDeFichier(titre: string): string {
  const base = normaliser(titre).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/, "");
  return `${base || "rendez-vous"}.ics`;
}

/**
 * Les cartes à afficher sous l'en-tête du message : les rendez-vous qu'il fixe,
 * avec, pour chacun, l'événement prérempli de chaque agenda.
 */
export async function cartesDuMessage(params: {
  tenantId: string;
  userId: string;
  message: MessageComplet;
  maintenant?: number;
  appeler?: Appel;
}): Promise<CarteDeRendezVous[]> {
  const maintenant = params.maintenant ?? Date.now();
  const rendezVous = await rendezVousDuMessage({ ...params, maintenant });
  if (rendezVous.length === 0) return [];

  const { message } = params;
  const annee = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric" }).format(maintenant));
  const origine = { objet: message.objet, expediteur: message.expediteurNom || message.expediteur };
  return rendezVous.map((rdv) => {
    const description = descriptionDe(rdv, origine);
    // Le même message et le même rendez-vous donnent le même identifiant : rouvrir le fichier met l'événement à jour.
    const uid = createHash("sha256").update(`${message.id}|${rdv.jour}|${rdv.debut ?? ""}`).digest("hex").slice(0, 24);
    return {
      cle: `${rdv.jour}-${rdv.debut ?? "journee"}`,
      saisie: {
        titre: rdv.titre,
        jour: rdv.jour,
        dernierJour: rdv.dernierJour,
        debut: rdv.debut,
        fin: rdv.fin,
        lieu: rdv.lieu,
        visio: rdv.visio?.url ?? null,
        // D'où il vient, sans le lien de visio (gardé à part) : la note tient en une phrase.
        note: descriptionDe({ ...rdv, visio: null }, { ...origine, objet: origine.objet.slice(0, 150) }),
        origine: message.id,
      },
      titre: rdv.titre,
      quand: quandEnClair(rdv, annee),
      lieu: rdv.lieu,
      visio: rdv.visio?.service ?? null,
      liens: {
        google: lienGoogleAgenda(rdv, description),
        outlook: lienOutlook(rdv, description, "outlook.office.com"),
        "outlook-com": lienOutlook(rdv, description, "outlook.live.com"),
      },
      ics: fichierIcs(rdv, description, `mail-${uid}@node-os.fr`, maintenant),
      nomFichier: nomDeFichier(rdv.titre),
    };
  });
}
