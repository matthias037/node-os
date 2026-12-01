import "server-only";

import { callLlm, LlmEgressError, PiiLeakBlockedError } from "@/lib/llm/egress";
import { PiiShield } from "@/lib/privacy/pii";
import { extraireJson } from "@/lib/marketseek/json";
import { ETAPES_MAX, audienceParCle } from "@/config/growth";
import { normaliserEtapes, SequenceInvalideError } from "@/lib/growth/validation";
import type { Audience, Etape } from "@/lib/growth/types";

/**
 * Les messages d'une séquence, rédigés par le modèle à partir d'un brief.
 *
 * ── Ce que le modèle écrit, et ce qu'il n'écrit pas ─────────────────────────
 *
 * Il propose un texte ; la personne le relit, le corrige et l'active. Rien ne
 * part qu'elle n'ait vu. Il ne signe pas (la signature de la boîte est
 * ajoutée à l'envoi), n'écrit pas de pied de désinscription (ajouté aussi),
 * et n'invente ni chiffre, ni remise, ni délai : un message commercial qui
 * promet « -20 % cette semaine » sans que l'entreprise l'ait décidé est un
 * problème juridique, pas une aide.
 */

export class RedactionError extends Error {
  constructor(message: string, readonly transitoire: boolean) {
    super(message);
    this.name = "RedactionError";
  }
}

export async function redigerEtapes(params: {
  tenantId: string;
  userId: string;
  entreprise: string;
  nom: string;
  objectif: string;
  audience: Audience;
  nbEtapes: number;
  ton: "sobre" | "chaleureux" | "direct";
}): Promise<Etape[]> {
  const definition = audienceParCle(params.audience.type);
  if (!definition) throw new SequenceInvalideError("Audience inconnue.");
  const nb = Math.min(ETAPES_MAX, Math.max(1, Math.round(params.nbEtapes)));
  const champs = definition.champs.map((c) => `{{${c.cle}}} (${c.libelle})`).join(", ");

  const systeme = [
    "Tu rédiges les messages d'une séquence d'e-mails commerciaux pour une PME française, envoyés depuis sa propre messagerie à des relations professionnelles existantes.",
    "",
    "Règles absolues :",
    "- français, vouvoiement, phrases courtes ; chaque message fait 60 à 120 mots, jamais plus ;",
    `- ton ${params.ton} ; jamais de pression, jamais de fausse urgence, jamais de majuscules d'insistance ;`,
    "- tu n'inventes AUCUN chiffre, AUCUNE remise, AUCUN délai, AUCUNE référence client : tu n'écris que ce que le brief dit ;",
    `- tu personnalises UNIQUEMENT avec ces champs, écrits exactement ainsi : ${champs} ; aucun autre champ entre accolades ;`,
    "- le premier message ouvre le sujet ; les suivants font suite brièvement (« je me permets de revenir vers vous ») et apportent chacun un angle différent, sans répéter le précédent ;",
    "- chaque message se termine par une question simple qui appelle une réponse ;",
    "- PAS de signature, PAS de formule de politesse finale longue, PAS de mention de désinscription : elles sont ajoutées automatiquement ;",
    "- objet : 4 à 9 mots, sobre, sans point d'exclamation ;",
    `- exactement ${nb} message(s), le premier avec delaiJours 0, les suivants espacés de 3 à 7 jours.`,
    "",
    "Réponds UNIQUEMENT par un objet JSON de la forme :",
    '{"etapes":[{"delaiJours":0,"objet":"…","corps":"Bonjour {{prenom}},\\n\\n…"}]}',
  ].join("\n");

  const utilisateur = [
    `Entreprise qui écrit : ${params.entreprise}`,
    `Nom de la séquence : ${params.nom}`,
    `Audience : ${definition.titre} — ${definition.description}`,
    `Ce que l'entreprise veut obtenir : ${params.objectif || "(non précisé : reprendre contact)"}`,
  ].join("\n");

  const shield = new PiiShield();
  let resultat;
  try {
    resultat = await callLlm({
      niveau: "moyen",
      messages: [
        { role: "system", content: systeme },
        { role: "user", content: utilisateur },
      ],
      temperature: 0.4,
      timeoutMs: 60_000,
      json: true,
      shield,
      feature: "growth",
      tenantId: params.tenantId,
      userId: params.userId,
    });
  } catch (err) {
    if (err instanceof PiiLeakBlockedError) {
      throw new RedactionError("Une donnée personnelle du brief n'a pas pu être protégée : reformulez-le.", false);
    }
    if (err instanceof LlmEgressError) {
      throw new RedactionError("Le service de rédaction est momentanément indisponible.", true);
    }
    throw err;
  }

  const brut = extraireJson<{ etapes?: unknown }>(shield.unmask(resultat.maskedContent));
  if (!brut || !Array.isArray(brut.etapes)) {
    throw new RedactionError("Le modèle n'a pas rendu de messages exploitables. Réessayez.", true);
  }
  try {
    return normaliserEtapes(brut.etapes.slice(0, nb), params.audience);
  } catch (err) {
    if (err instanceof SequenceInvalideError) {
      throw new RedactionError(`Les messages proposés ne conviennent pas (${err.message}). Réessayez.`, true);
    }
    throw err;
  }
}
