import { evenementsOuverts, type EvenementId, type GenreCanal, type GenreParAdresse } from "@/config/connecteurs";
import type { PlanId } from "@/config/plans";
import { EnvoiImpossible, type ReponseEnvoi } from "@/lib/connecteurs/envoi";
import {
  annonceWhatsApp,
  chargeDuWebhook,
  corpsDuSalon,
  decrire,
  essaiDuSalon,
  essaiWhatsApp,
  ficheDExemple,
  texteDuSalon,
  type AnnonceWhatsApp,
  type ContexteMessage,
  type Fait,
} from "@/lib/connecteurs/messages";
import { amorcer, detecter, lireFiches, type Lire, type Reperage } from "@/lib/connecteurs/releve";
import { aCouper, juger, jugerImpossible, prochainEssai, type Verdict } from "@/lib/connecteurs/verdict";
import { jugerLimite, type VerdictWhatsApp } from "@/lib/connecteurs/whatsapp/verdict";

/**
 * Une passe : repérer ce qui s'est produit, puis l'envoyer.
 *
 * ── Deux temps, et pourquoi ils sont séparés ────────────────────────────────
 *
 *   1. REPÉRER — pour chaque événement suivi, lire chez Frappe ce qui est
 *      survenu depuis le curseur, et l'inscrire : une ligne par occurrence, un
 *      envoi à faire par canal abonné ;
 *   2. ENVOYER — prendre ce qui attend, relire les fiches, composer, écrire.
 *
 * Un envoi raté reste « à faire » sans rien savoir de la relève qui l'a créé :
 * le second temps ne dépend que de ce qui est inscrit. Une panne de Slack ne
 * fait donc ni perdre l'événement, ni relire Frappe.
 *
 * ── Ce qui n'est écrit nulle part ───────────────────────────────────────────
 *
 * Le texte du message. Il est composé ici, envoyé, et oublié : une nouvelle
 * tentative relit la fiche. Rien de ce que dit un message ne reste en base.
 *
 * ⚠️  Ce module ne connaît ni PostgreSQL ni le réseau : il reçoit de quoi lire
 *     Frappe, de quoi écrire, et de quoi tenir ses comptes. C'est ce qui permet
 *     de rejouer une passe entière dans un test, panne comprise.
 */

/** Un canal prêt à l'envoi. */
export interface CanalDePasse {
  id: string;
  genre: GenreCanal;
  adresse: string;
  cle: string | null;
  evenements: readonly EvenementId[];
}

export interface EnvoiAFaire {
  occurrenceId: string;
  canalId: string;
  evenement: string;
  document: string;
  tentatives: number;
}

/** Les comptes de la passe, pour une entreprise. */
export interface Registre {
  espace(): Promise<{ plan: PlanId; nom: string; site: string } | null>;
  canaux(): Promise<CanalDePasse[]>;
  curseurs(): Promise<Map<string, { curseur: string; actifDepuis: string; releveLe: Date }>>;
  poserCurseur(evenement: string, curseur: string, actifDepuis: string): Promise<void>;
  oublierCurseurs(suivis: readonly string[]): Promise<void>;
  enregistrer(evenement: string, reperages: readonly Reperage[], canalIds: readonly string[]): Promise<number>;
  enAttente(limite: number): Promise<EnvoiAFaire[]>;
  conclure(canalId: string, occurrenceIds: readonly string[], etat: "envoye" | "abandonne", detail: string): Promise<void>;
  reporter(canalId: string, occurrenceIds: readonly string[], secondes: number, detail: string): Promise<void>;
  noter(
    canalId: string,
    succes: boolean,
    detail: string,
  ): Promise<{ echecsDeSuite: number; dernierSuccesLe: Date | null; creeLe: Date } | null>;
  couper(canalId: string, motif: string): Promise<void>;
  /**
   * Dit sur l'écran ce qui vient d'arriver à un canal, SANS le compter contre
   * lui : un envoi WhatsApp que notre compte chez Meta a refusé n'est pas la
   * faute du téléphone visé (`depot.ts`, `signalerCanal`).
   */
  signaler(canalId: string, detail: string): Promise<void>;
}

export type Poster = (adresse: string, corps: string, enTetes?: Record<string, string>) => Promise<ReponseEnvoi>;

/**
 * De quoi écrire sur un téléphone, par WhatsApp.
 *
 * Tout ce qui tient à NOTRE compte chez Meta est derrière cette fonction
 * (`whatsapp/service.ts`) : l'ouverture à l'espace, le plafond du mois, l'appel,
 * le journal. La passe, elle, compose l'annonce et tient ses comptes.
 */
export type EnvoyerWhatsApp = (
  canal: Pick<CanalDePasse, "id" | "adresse">,
  annonce: AnnonceWhatsApp,
  nature: "evenement" | "essai",
) => Promise<VerdictWhatsApp>;

export interface Moyens {
  registre: Registre;
  lire: Lire;
  poster: Poster;
  lienDe: (site: string, chemin: string) => string;
  /** Absent : aucun message ne part par WhatsApp, et ce qui attendait est abandonné. */
  whatsapp?: EnvoyerWhatsApp;
}

export interface BilanPasse {
  /** Occurrences nouvelles inscrites à cette passe. */
  reperes: number;
  /** Envois partis. */
  envoyes: number;
  /** Envois refusés ou impossibles. */
  echecs: number;
  /** Canaux coupés d'office. */
  coupes: number;
  /** Événements dont la relève a échoué (Frappe injoignable, lecture refusée). */
  erreurs: number;
}

/** Au-delà d'un jour sans relève, on repart de l'instant présent : pas d'arriéré déversé d'un coup. */
const RELEVE_PERIMEE_MS = 24 * 3600 * 1000;
/** Lots enchaînés par événement dans une passe : une reprise de données se vide en quelques tours. */
const TOURS = 4;
/** Envois examinés par passe et par entreprise. */
const ENVOIS_PAR_PASSE = 300;
/** Messages envoyés à UNE automatisation par passe : au-delà, la suite attend deux minutes. */
const ENVOIS_PAR_CANAL = 40;

/** Écrit, et rend un verdict quoi qu'il arrive. */
async function ecrire(poster: Poster, genre: GenreParAdresse, adresse: string, corps: string, enTetes?: Record<string, string>): Promise<Verdict> {
  try {
    return juger(genre, await poster(adresse, corps, enTetes));
  } catch (err) {
    if (err instanceof EnvoiImpossible) return jugerImpossible(err.motif);
    return jugerImpossible("injoignable");
  }
}

/**
 * Le message d'essai — celui qui part à la création d'un canal et au bouton
 * « Envoyer un essai ».
 *
 * Pour une automatisation, c'est un exemple complet de l'événement suivi : son
 * outil apprend la forme des données sur ce premier message.
 */
export async function essayer(
  poster: Poster,
  // ⚠️  Pas un canal WhatsApp : il n'a pas d'adresse où écrire (`essayerWhatsApp`).
  canal: Pick<CanalDePasse, "adresse" | "cle" | "evenements"> & { genre: GenreParAdresse },
  contexte: ContexteMessage,
  maintenant: Date,
): Promise<Verdict> {
  if (canal.genre === "webhook") {
    const evenement = canal.evenements[0] ?? "affaire_gagnee";
    const charge = chargeDuWebhook(decrire(evenement, ficheDExemple(evenement), contexte), contexte, {
      cle: canal.cle ?? "",
      maintenant,
      essai: true,
    });
    return ecrire(poster, canal.genre, canal.adresse, charge.corps, charge.enTetes);
  }
  return ecrire(poster, canal.genre, canal.adresse, corpsDuSalon(canal.genre, essaiDuSalon(canal.genre, canal.evenements, contexte)));
}

/**
 * Le message d'essai d'un canal WhatsApp.
 *
 * Il part par le MÊME modèle qu'une vraie annonce : c'est le modèle, le jeton
 * et le numéro qu'il éprouve. Meta le facture donc comme elle, et il compte
 * dans le plafond du mois.
 */
export function essayerWhatsApp(
  envoyer: EnvoyerWhatsApp,
  canal: Pick<CanalDePasse, "id" | "adresse" | "evenements">,
  contexte: ContexteMessage,
): Promise<VerdictWhatsApp> {
  return envoyer(canal, essaiWhatsApp(canal.evenements, contexte), "essai");
}

/** La passe d'une entreprise. */
export async function executerPasse(m: Moyens, maintenant: Date): Promise<BilanPasse> {
  const bilan: BilanPasse = { reperes: 0, envoyes: 0, echecs: 0, coupes: 0, erreurs: 0 };
  const { registre } = m;

  const espace = await registre.espace();
  if (!espace) return bilan;

  const canaux = await registre.canaux();
  if (canaux.length === 0) {
    await registre.oublierCurseurs([]);
    return bilan;
  }

  // Un événement n'est suivi que si un canal en service le demande ET que le
  // forfait de l'entreprise l'ouvre encore : après un retour au Freemium, les
  // doctypes de gestion n'existent plus, et les lire échouerait à chaque passe.
  const ouverts = new Set<string>(evenementsOuverts(espace.plan).map((e) => e.id));
  const suivis = [...new Set(canaux.flatMap((c) => c.evenements))].filter((e) => ouverts.has(e));
  await registre.oublierCurseurs(suivis);

  // ── 1. Repérer ────────────────────────────────────────────────────────────
  const curseurs = await registre.curseurs();

  for (const evenement of suivis) {
    const connu = curseurs.get(evenement);
    if (!connu || maintenant.getTime() - connu.releveLe.getTime() > RELEVE_PERIMEE_MS) {
      // La surveillance commence (ou recommence) sur l'état PRÉSENT de Frappe :
      // rien de ce qui existe déjà n'est annoncé. C'est ce qui évite qu'un canal
      // neuf reçoive l'historique. Le point de départ est lu chez Frappe, jamais
      // déduit de notre horloge — voir `releve.ts`.
      try {
        const amorce = await amorcer(evenement, m.lire);
        await registre.enregistrer(evenement, amorce.connues, []);
        await registre.poserCurseur(evenement, amorce.etat.curseur, amorce.etat.actifDepuis);
      } catch (err) {
        // Pas de curseur posé : l'amorçage sera retenté à la passe suivante.
        bilan.erreurs++;
        console.error(`[connecteurs] ${espace.site} : amorçage de « ${evenement} » interrompu`, err);
      }
      continue;
    }

    const abonnes = canaux.filter((c) => c.evenements.includes(evenement)).map((c) => c.id);
    let curseur = connu.curseur;
    try {
      for (let tour = 0; tour < TOURS; tour++) {
        const d = await detecter(evenement, m.lire, { curseur, actifDepuis: connu.actifDepuis });
        bilan.reperes += await registre.enregistrer(evenement, d.reperages, abonnes);
        curseur = d.curseur;
        if (!d.encore) break;
      }
      await registre.poserCurseur(evenement, curseur, connu.actifDepuis);
    } catch (err) {
      // Le curseur n'avance pas : la relève suivante reprendra au même endroit.
      bilan.erreurs++;
      console.error(`[connecteurs] ${espace.site} : relève de « ${evenement} » interrompue`, err);
    }
  }

  // ── 2. Envoyer ────────────────────────────────────────────────────────────
  const contexte: ContexteMessage = { espace: espace.nom, lienDe: (chemin) => m.lienDe(espace.site, chemin) };
  const parCanal = new Map(canaux.map((c) => [c.id, c]));
  const attente = await registre.enAttente(ENVOIS_PAR_PASSE);

  // Regroupés par canal puis par événement, dans l'ordre d'arrivée.
  const groupes = new Map<string, EnvoiAFaire[]>();
  for (const e of attente) {
    const cle = `${e.canalId}\u0000${e.evenement}`;
    groupes.set(cle, [...(groupes.get(cle) ?? []), e]);
  }

  const coupes = new Set<string>();
  /** Envois déjà faits vers chaque automatisation, cette passe. */
  const partis = new Map<string, number>();

  /** Tient les comptes d'un envoi, et coupe le canal s'il ne répondra plus. */
  const conclure = async (canal: CanalDePasse, envois: readonly EnvoiAFaire[], verdict: Verdict): Promise<void> => {
    const ids = envois.map((e) => e.occurrenceId);
    const sante = await registre.noter(canal.id, verdict.succes, verdict.detail);

    if (verdict.succes) {
      bilan.envoyes += envois.length;
      await registre.conclure(canal.id, ids, "envoye", verdict.detail);
      return;
    }

    bilan.echecs += envois.length;
    const horsService = sante !== null && aCouper({ ...sante, maintenant });
    if (verdict.definitif || horsService) {
      const motif = verdict.definitif
        ? verdict.detail
        : `Plus aucune réponse depuis trois jours. Dernière tentative : ${verdict.detail}`;
      await registre.couper(canal.id, motif);
      coupes.add(canal.id);
      bilan.coupes++;
      return;
    }

    const tentatives = Math.max(...envois.map((e) => e.tentatives)) + 1;
    const delai = prochainEssai(canal.genre, tentatives, verdict.attendreS);
    if (delai === null) await registre.conclure(canal.id, ids, "abandonne", verdict.detail);
    else await registre.reporter(canal.id, ids, delai, verdict.detail);
  };

  /**
   * Le refus de notre compte chez Meta, s'il s'en est produit un à cette passe.
   *
   * Un jeton expiré ou un modèle suspendu vaut pour TOUS les téléphones : une
   * fois constaté, on ne redemande pas la même chose à Meta pour chaque canal.
   */
  let panneWhatsApp: VerdictWhatsApp | null = null;

  /**
   * Les comptes d'un envoi par WhatsApp.
   *
   * ⚠️  Un refus ne se compte contre le canal que s'il tient à CE téléphone.
   *     Tous les canaux partent d'un seul numéro, le nôtre : compter contre eux
   *     une panne de notre compte les couperait tous au bout de trois jours —
   *     et un canal WhatsApp coupé d'office ne se rallume que si la personne
   *     s'inscrit de nouveau (`whatsapp/verdict.ts`).
   */
  const conclureWhatsApp = async (canal: CanalDePasse, envois: readonly EnvoiAFaire[], verdict: VerdictWhatsApp): Promise<void> => {
    if (verdict.succes || verdict.origine === "destinataire") return conclure(canal, envois, verdict);

    const ids = envois.map((e) => e.occurrenceId);
    bilan.echecs += envois.length;
    // Dit sur l'écran — taire un message qui n'est pas parti serait mentir.
    await registre.signaler(canal.id, verdict.detail);

    // Le plafond du mois, ou la fonction fermée : réessayer dans dix minutes
    // n'y changera rien.
    if (verdict.origine === "limite") {
      await registre.conclure(canal.id, ids, "abandonne", verdict.detail);
      return;
    }

    if (!panneWhatsApp) {
      // UNE erreur de chez nous par passe, quel que soit le nombre de canaux :
      // c'est sur ce compte que l'ordonnanceur alerte.
      panneWhatsApp = verdict;
      bilan.erreurs++;
      console.error(`[connecteurs] ${espace.site} : envoi par WhatsApp refusé de notre côté — ${verdict.cause ?? verdict.detail}`);
    }
    const tentatives = Math.max(...envois.map((e) => e.tentatives)) + 1;
    const delai = prochainEssai(canal.genre, tentatives, verdict.attendreS);
    if (delai === null) await registre.conclure(canal.id, ids, "abandonne", verdict.detail);
    else await registre.reporter(canal.id, ids, delai, verdict.detail);
  };

  for (const envois of groupes.values()) {
    const canal = parCanal.get(envois[0].canalId);
    const evenement = envois[0].evenement as EvenementId;
    // Canal coupé pendant cette passe : ce qui l'attendait vient d'être abandonné.
    if (!canal || coupes.has(canal.id)) continue;
    // ⚠️  L'événement n'est plus au forfait (retour au Freemium, par exemple) :
    //     ce qui attendait est ABANDONNÉ, pas laissé en attente. Sinon, ces
    //     envois dormiraient en base et partiraient d'un coup le jour où le
    //     forfait remonte — des nouvelles vieilles de plusieurs mois.
    if (!ouverts.has(evenement)) {
      await registre.conclure(canal.id, envois.map((e) => e.occurrenceId), "abandonne", "Le forfait ne comprend plus cet événement.");
      continue;
    }

    let faits: Map<string, Fait>;
    try {
      const fiches = await lireFiches(evenement, m.lire, [...new Set(envois.map((e) => e.document))]);
      faits = new Map(fiches.map((f) => [f.name, decrire(evenement, f, contexte)]));
    } catch (err) {
      // Frappe ne répond pas : ce n'est pas un échec du canal. Les envois
      // restent à faire, sans tentative comptée.
      bilan.erreurs++;
      console.error(`[connecteurs] ${espace.site} : fiches de « ${evenement} » illisibles`, err);
      continue;
    }

    // Une fiche supprimée depuis n'a plus rien à annoncer.
    const disparus = envois.filter((e) => !faits.has(e.document));
    if (disparus.length > 0) {
      await registre.conclure(canal.id, disparus.map((e) => e.occurrenceId), "abandonne", "La fiche n'existe plus.");
    }
    const presents = envois.filter((e) => faits.has(e.document));
    if (presents.length === 0) continue;

    if (canal.genre === "whatsapp") {
      // Un téléphone reçoit UN message par événement et par passe : une fiche
      // dite en entier, ou plusieurs comptées. Meta facture chaque message.
      const annonce = annonceWhatsApp(
        evenement,
        presents.map((e) => faits.get(e.document)!),
        contexte,
      );
      const verdict: VerdictWhatsApp =
        panneWhatsApp ??
        (m.whatsapp
          ? await m.whatsapp(canal, annonce, "evenement")
          : jugerLimite("WhatsApp n'est pas branché sur ce serveur : rien n'est parti."));
      await conclureWhatsApp(canal, presents, verdict);
      continue;
    }

    if (canal.genre === "webhook") {
      // Une automatisation reçoit UNE fiche par message : c'est ce que ses
      // scénarios attendent. On s'arrête au premier refus — la suite attendra la
      // passe suivante plutôt que de marteler un service qui ne répond pas.
      for (const envoi of presents) {
        const deja = partis.get(canal.id) ?? 0;
        if (deja >= ENVOIS_PAR_CANAL) break;
        partis.set(canal.id, deja + 1);

        const charge = chargeDuWebhook(faits.get(envoi.document)!, contexte, {
          cle: canal.cle ?? "",
          maintenant,
          identifiant: envoi.occurrenceId,
        });
        const verdict = await ecrire(m.poster, canal.genre, canal.adresse, charge.corps, charge.enTetes);
        await conclure(canal, [envoi], verdict);
        if (!verdict.succes) break;
      }
      continue;
    }

    // Un salon reçoit UN message par événement et par passe : jusqu'à trois
    // fiches détaillées, au-delà un décompte. Trois cents pistes importées font
    // une ligne dans le salon, pas trois cents.
    const message = texteDuSalon(
      canal.genre,
      evenement,
      presents.map((e) => faits.get(e.document)!),
      contexte,
    );
    const verdict = await ecrire(m.poster, canal.genre, canal.adresse, corpsDuSalon(canal.genre, message));
    await conclure(canal, presents, verdict);
  }

  return bilan;
}
