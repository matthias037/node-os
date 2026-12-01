import "server-only";

import { callLlm, LlmEgressError, PiiLeakBlockedError } from "@/lib/llm/egress";
import { PiiShield } from "@/lib/privacy/pii";
import type { ModeleSession } from "@/config/sessions";
import { consigneDAnalyse, dialogueLisible, messageDeSeance, voixSansNom } from "@/lib/sessions/consigne";
import { extraireJson, normaliser } from "@/lib/sessions/rapport";
import type { SegmentTranscrit } from "@/lib/sessions/mistral-audio";

/**
 * Analyse d'une transcription : compte-rendu, synthèse d'entretien ou rapport
 * d'audit selon le type de session.
 *
 * ── Ici, le bouclier PII reprend ses droits ─────────────────────────────────
 *
 * La transcription est du TEXTE : noms, e-mails, téléphones et IBAN prononcés
 * pendant la réunion sont masqués avant l'envoi, puis restitués sur la réponse.
 * C'est exactement ce que fait déjà le reste du produit, et il n'y avait aucune
 * raison d'y déroger — contrairement à la transcription elle-même, où le son
 * ne peut pas être masqué.
 *
 * ── Pourquoi le niveau « fort » ─────────────────────────────────────────────
 *
 * Un compte-rendu se relit pendant des mois et sert de trace d'une décision.
 * L'écart de coût entre deux paliers est de quelques centimes par réunion —
 * contre un à deux euros de transcription facturés à la minute ; l'écart de
 * qualité sur « distinguer une décision actée d'une discussion » est
 * considérable. C'est le mauvais endroit où économiser.
 *
 * ── Ce qui est où ───────────────────────────────────────────────────────────
 *
 *   `consigne.ts`  ce qui est envoyé au modèle : la consigne, le squelette, le
 *                  dialogue ;
 *   `rapport.ts`   ce qu'on fait de sa réponse : la forme, et la vérification
 *                  de chaque citation, coordonnée, montant et brouillon ;
 *   ici            l'appel lui-même, son bouclier et ses échecs.
 */

/**
 * ⚠️  PLUS DE MODÈLE FIGÉ ICI. Une analyse de réunion lit une transcription
 *     entière et rend un schéma : c'est le travail le plus exigeant du produit.
 *     Il était pourtant confié à `mistral-small`, qui plafonne à 20 000 jetons
 *     par minute sur ce compte — une transcription d'une heure le sature à elle
 *     seule. Le niveau laisse le régulateur prendre le meilleur disponible.
 */
const NIVEAU_ANALYSE = "fort" as const;

/**
 * Le modèle à essayer D'ABORD, s'il y en a un — sinon celui que le niveau donne.
 *
 * ── Pourquoi il est vide, et ce qui le remplira ─────────────────────────────
 *
 * Le niveau « fort » est servi par Mistral Large 3. Mistral Medium 3.5 suit
 * mieux une consigne longue (banc des agents, 04/10/2026) et il est trois à
 * quatre fois plus cher : de l'ordre d'un centime et demi contre cinq centimes
 * pour une heure de réunion — sur une séance facturée autour d'un euro. Le
 * choix se fait sur une MESURE (`./ops/banc-sessions.sh`, les deux modèles sur
 * la même séance), pas de tête : c'est de tête que l'ordre des modèles d'un
 * niveau a été posé à l'envers une fois.
 *
 * Une préférence, jamais une contrainte : indisponible, le régulateur passe au
 * suivant du niveau.
 */
const MODELE_PREFERE: string | undefined = undefined;

/**
 * Au-delà, on tronque : une transcription de plusieurs heures dépasse la
 * fenêtre du modèle, et un refus sec après dix minutes d'attente serait la
 * pire des réponses. On coupe en signalant la coupure dans le rapport.
 */
const CARACTERES_MAX = 120_000;

export class AnalyseError extends Error {
  readonly reessayable: boolean;
  constructor(message: string, reessayable = false) {
    super(message);
    this.name = "AnalyseError";
    this.reessayable = reessayable;
  }
}

export interface ResultatAnalyse {
  rapport: Record<string, unknown>;
  tronquee: boolean;
  /** Le modèle qui a RÉELLEMENT répondu — celui que la bascule a retenu. */
  modele: string;
  promptTokens: number;
  completionTokens: number;
}

export async function analyser(params: {
  modele: ModeleSession;
  transcription: string;
  segments: SegmentTranscrit[];
  nomsLocuteurs?: Record<string, string>;
  titre: string;
  /** Date de la séance, pour dater les échéances relatives. */
  dateSeance?: Date | null;
  /** Pour le banc d'essai : mesurer un modèle précis sur la même séance. */
  modelePrefere?: string;
  tenantId: string;
  userId: string | null;
}): Promise<ResultatAnalyse> {
  const dialogue = dialogueLisible(
    params.segments,
    params.transcription,
    params.nomsLocuteurs ?? {},
  );

  const tronquee = dialogue.length > CARACTERES_MAX;
  const corps = tronquee ? dialogue.slice(0, CARACTERES_MAX) : dialogue;

  const systeme = consigneDAnalyse(params.modele, voixSansNom(params.segments, params.nomsLocuteurs ?? {}));
  const utilisateur = messageDeSeance({
    titre: params.titre,
    dateSeance: params.dateSeance,
    dialogue: corps,
    tronquee,
  });

  // Un bouclier PAR ANALYSE, jamais partagé : deux entreprises obtiendraient
  // sinon les mêmes jetons pour des valeurs différentes.
  const shield = new PiiShield();

  let resultat;
  try {
    resultat = await callLlm({
      niveau: NIVEAU_ANALYSE,
      model: params.modelePrefere ?? MODELE_PREFERE,
      messages: [
        { role: "system", content: systeme },
        { role: "user", content: utilisateur },
      ],
      temperature: 0.2,
      // ⚠️  240 s, et non les 60 s par défaut du point de sortie. La route
      //     s'accorde 300 s : une réunion longue échouait donc en « service
      //     indisponible » APRÈS que la transcription avait été débitée. Le
      //     client payait la transcription et n'avait pas son compte-rendu.
      timeoutMs: 240_000,
      // La sortie est un schéma : on l'exige du fournisseur plutôt que de
      // l'espérer. `extraireJson` reste, pour le jour où il l'ignore.
      json: true,
      shield,
      feature: "sessions",
      tenantId: params.tenantId,
      userId: params.userId,
    });
  } catch (err) {
    if (err instanceof PiiLeakBlockedError) {
      // Le bouclier a détecté une donnée personnelle qu'il n'a pas su masquer.
      // On refuse l'envoi plutôt que de la laisser passer.
      throw new AnalyseError(
        "Analyse interrompue : une donnée personnelle n'a pas pu être protégée " +
          "avant l'envoi. Signalez-nous cette session.",
        false,
      );
    }
    if (err instanceof LlmEgressError) {
      throw new AnalyseError(
        "Le service d'analyse est momentanément indisponible.",
        true,
      );
    }
    throw err;
  }

  // Démasquage : c'est ICI que les données personnelles réapparaissent, et
  // nulle part avant.
  const brut = shield.unmask(resultat.maskedContent);
  const rapport = extraireJson(brut);
  if (!rapport) {
    throw new AnalyseError(
      "L'analyse n'a pas produit de rapport exploitable. Relancez-la.",
      true,
    );
  }

  const normalise = normaliser(rapport, params.modele, dialogue, params.segments, params.nomsLocuteurs ?? {});
  // Dit AVEC le rapport : la route le rendait dans sa réponse, que l'écran ne
  // lisait pas — une séance de trois heures affichait un compte-rendu de ses
  // deux premières sans un mot.
  if (tronquee) normalise.analyse_partielle = true;

  return {
    rapport: normalise,
    tronquee,
    modele: resultat.model,
    promptTokens: resultat.promptTokens,
    completionTokens: resultat.completionTokens,
  };
}
