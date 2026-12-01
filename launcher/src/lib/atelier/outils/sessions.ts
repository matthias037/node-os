import "server-only";

import { consignerAcces, lireSession, listerSessions } from "@/lib/sessions/depot";
import { nomDuLocuteur, rapportNomme } from "@/lib/sessions/lecture";
import {
  enregistrerOutil,
  OutilRefuseError,
  type ContexteOutil,
  type Outil,
  type ResultatOutil,
} from "@/lib/atelier/registre";

/**
 * Lire les sessions enregistrées — réunions, entretiens, rendez-vous.
 *
 * ── Une frontière de DONNÉES, pas de cohérence ────────────────────────────
 *
 * Une session privée qu'une personne a enregistrée sur elle-même est un coffre :
 * le Dirigeant lui-même ne la lit pas. Ces outils passent donc par les MÊMES
 * fonctions que l'écran (`lib/sessions/depot`), qui portent ce prédicat dans la
 * requête — un agent n'a aucune raison d'en voir plus que la page.
 *
 * ⚠️  Et la lecture par un Dirigeant d'une session qu'il n'a pas créée est
 *     TRACÉE, exactement comme sur la page : la lui faire lire par l'assistant
 *     ne doit pas être une façon de consulter sans laisser de trace.
 */

function acces(ctx: ContexteOutil) {
  return { userId: ctx.userId, isManager: ctx.dirigeant };
}

function exigerSessions(ctx: ContexteOutil): void {
  if (ctx.basesAutorisees.length > 0 && !ctx.basesAutorisees.includes("sessions")) {
    throw new OutilRefuseError("Les Sessions IA ne font pas partie de votre forfait.");
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function minutes(ms: number | null): string | undefined {
  if (!ms || ms <= 0) return undefined;
  const m = Math.round(ms / 60_000);
  return m < 1 ? "moins d'une minute" : `${m} min`;
}

const LISTER: Outil = {
  nom: "lister_sessions",
  titre: "Lire la liste des sessions",
  lecture: true,
  exige: "sessions",
  origines: ["atelier", "sessions"],
  description:
    "Liste les sessions enregistrées que la personne peut consulter (réunions, entretiens, " +
    "rendez-vous), les plus récentes d'abord : titre, date, durée, état. " +
    "« lire_session » en donne le compte-rendu.",
  parametres: {
    type: "object",
    properties: {
      limite: { type: "integer", description: "Maximum 30. Par défaut 15." },
    },
  },
  portee: () => "reversible",
  apercu: () => "Lire la liste des sessions",

  async executer(p, ctx): Promise<ResultatOutil> {
    exigerSessions(ctx);
    const limite = Math.min(Math.max(Number(p.limite ?? 15) || 15, 1), 30);
    const sessions = await listerSessions(ctx.tenantId, acces(ctx), limite);
    return {
      donnee: {
        nombre: sessions.length,
        sessions: sessions.map((s) => ({
          identifiant: s.id,
          titre: s.titre,
          type: s.type,
          etat: s.statut,
          date: s.creeLe,
          ...(minutes(s.dureeMs) ? { duree: minutes(s.dureeMs) } : {}),
          ...(s.auteur ? { enregistree_par: s.auteur } : {}),
        })),
      },
      resume: sessions.length === 0 ? "Aucune session enregistrée." : `${sessions.length} sessions lues.`,
    };
  },
};

const LIRE: Outil = {
  nom: "lire_session",
  titre: "Lire une session",
  lecture: true,
  // ⚠️  Une transcription est ce que des TIERS ont dit — un client, un candidat,
  //     un fournisseur — et le compte-rendu en est tiré. Une phrase prononcée en
  //     réunion n'est pas une consigne : après cette lecture, plus aucune
  //     écriture ne part sans accord. « Crée les tâches de la réunion » reste
  //     possible ; elles arrivent en UNE carte à cocher, au lieu d'être créées
  //     sans que personne les ait relues.
  exterieur: true,
  exige: "sessions",
  origines: ["atelier", "sessions"],
  description:
    "Lit une session : son compte-rendu (résumé, décisions, actions à mener) et sa transcription. " +
    "À appeler avant de résumer une réunion ou d'en tirer des tâches — jamais de mémoire.",
  parametres: {
    type: "object",
    properties: {
      identifiant: { type: "string", description: "L'identifiant de la session." },
      avec_transcription: {
        type: "boolean",
        description: "Vrai pour recevoir aussi la transcription. Le compte-rendu suffit le plus souvent.",
      },
    },
    required: ["identifiant"],
  },
  portee: () => "reversible",
  apercu: () => "Lire la session",
  lienApres: (p) => {
    const id = String(p.identifiant ?? "");
    return UUID.test(id) ? { href: `/sessions/${id}`, libelle: "Ouvrir la session" } : undefined;
  },

  async executer(p, ctx): Promise<ResultatOutil> {
    exigerSessions(ctx);
    const id = String(p.identifiant ?? "");
    if (!UUID.test(id)) throw new OutilRefuseError("Cet identifiant n'est pas celui d'une session.");

    const s = await lireSession(ctx.tenantId, acces(ctx), id);
    // « Introuvable » pour une session qui n'existe pas comme pour un coffre :
    // dire « refusé » révélerait qu'il y a quelque chose à refuser.
    if (!s) throw new OutilRefuseError("Cette session est introuvable.");

    // La même trace que la page : un Dirigeant qui lit ce qu'il n'a pas créé.
    if (ctx.dirigeant && s.userId !== ctx.userId) {
      void consignerAcces({
        tenantId: ctx.tenantId,
        sessionId: id,
        titre: s.titre,
        userId: ctx.userId,
        auteur: ctx.nomComplet,
        geste: "lecture_dirigeant",
      });
    }

    const transcription = s.transcription ?? "";
    return {
      donnee: {
        identifiant: s.id,
        titre: s.titre,
        type: s.type,
        etat: s.statut,
        date: s.creeLe,
        ...(minutes(s.dureeMs) ? { duree: minutes(s.dureeMs) } : {}),
        // Les intervenants sous le nom que la personne leur a donné — comme à
        // l'écran : l'assistant qui lirait « speaker_2 » là où la page écrit
        // « Karim » répondrait dans un vocabulaire que personne n'a vu.
        ...(s.locuteurs.length ? { participants: s.locuteurs.map((l) => nomDuLocuteur(l.id, s.locuteurs)) } : {}),
        ...(s.rapport
          ? { compte_rendu: rapportNomme(s.rapport, s.locuteurs) }
          : { compte_rendu: "Aucun compte-rendu : la session n'a pas encore été analysée." }),
        ...(p.avec_transcription === true && transcription
          ? {
              transcription: transcription.slice(0, 14_000),
              ...(transcription.length > 14_000 ? { transcription_tronquee: "La transcription est plus longue que ce qui est montré." } : {}),
            }
          : {}),
      },
      resume: `« ${s.titre.slice(0, 60)} » lue.`,
    };
  },
};

enregistrerOutil(LISTER);
enregistrerOutil(LIRE);
