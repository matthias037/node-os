import "server-only";

import { planAllows, type PlanId } from "@/config/plans";
import { COUT_MESSAGE, INSCRIPTIONS_PAR_PASSE, audienceParCle } from "@/config/growth";
import { frappeBaseUrl } from "@/lib/frappe-base-url";
import { enTetesDuCreateur } from "@/lib/autopilot/identite";
import { boiteDeLaTache, ExpediteurIntrouvableError } from "@/lib/autopilot/expediteur";
import { expedier } from "@/lib/mail/envoi";
import { debitCredits, InsufficientCreditsError, refundCredits } from "@/lib/credits/credits-service";
import { urlPublique } from "@/lib/site-url";
import { dansLaFenetre, dateEtapeSuivante, prochainCreneau } from "@/lib/growth/calendrier";
import { donneesExemple, piedDeMessage, rendre } from "@/lib/growth/fusion";
import { lienDeDesinscription } from "@/lib/growth/jeton";
import { lecteurDeCle, type Lecteur } from "@/lib/growth/frappe";
import { arretsDus, destinataires, repondants } from "@/lib/growth/audience";
import {
  arreterInscrit,
  changerStatut,
  contexteSequence,
  desinscrits,
  emailsInscrits,
  envoyesAujourdhui,
  inscrire,
  inscritsDus,
  inscritsEnCours,
  journaliser,
  lireSequence,
  noterEchecEnvoi,
  noterEnvoi,
  prendreVerrou,
  rendreVerrou,
  sequencesATraiter,
} from "@/lib/growth/depot";
import type { Destinataire, Sequence } from "@/lib/growth/types";

/**
 * Le moteur : une passe sur une séquence.
 *
 * ── Ce qu'une passe fait, dans l'ordre ──────────────────────────────────────
 *
 *   1. relit l'audience et INSCRIT les nouveaux — sauf les désinscrits ;
 *   2. applique les RÈGLES D'ARRÊT : réponses reçues, documents qui ont bougé ;
 *   3. ENVOIE les messages dus, dans la fenêtre horaire, sous le plafond du
 *      jour, un crédit chacun, depuis la boîte du client.
 *
 * Chaque geste est journalisé sur la séquence — une automatisation qui agit
 * sans rendre compte est le pire des défauts, parce qu'on ne le découvre qu'en
 * constatant l'absence.
 *
 * ── ⚠️  AVEC LES DROITS DU CRÉATEUR, JAMAIS PLUS ────────────────────────────
 *
 * Même règle qu'Autopilot, même mécanisme : sa clé d'API Frappe, posée à
 * l'activation, relue à chaque passe. Sans clé — compte désactivé —, la
 * séquence est mise en pause en le disant. Aucun repli sur le compte de
 * service.
 */

export interface BilanSequence {
  inscrits: number;
  arretes: number;
  envoyes: number;
  echecs: number;
  pause: string | null;
}

async function mettreEnPause(tenantId: string, id: string, motif: string): Promise<void> {
  await changerStatut(tenantId, id, "pause", motif, `Mise en pause : ${motif}`);
}

/** Une passe sur UNE séquence, sous verrou. */
export async function traiterSequence(tenantId: string, id: string): Promise<BilanSequence | null> {
  if (!(await prendreVerrou(tenantId, id))) return null;
  const bilan: BilanSequence = { inscrits: 0, arretes: 0, envoyes: 0, echecs: 0, pause: null };

  try {
    const s = await lireSequence(tenantId, id);
    const ctx = await contexteSequence(tenantId, id);
    if (!s || !ctx || s.statut !== "active") return bilan;

    if (!planAllows(ctx.plan as PlanId, "growth")) {
      bilan.pause = "Growth Engine n'est plus compris dans votre forfait.";
      await mettreEnPause(tenantId, id, bilan.pause);
      return bilan;
    }
    const definition = audienceParCle(s.audience.type);
    if (!definition || !planAllows(ctx.plan as PlanId, definition.base)) {
      bilan.pause = "Le logiciel dont cette audience lit les données n'est plus compris dans votre forfait.";
      await mettreEnPause(tenantId, id, bilan.pause);
      return bilan;
    }
    if (!ctx.createur || !ctx.email) {
      bilan.pause = "La personne qui a créé cette séquence n'a plus de compte. Recréez-la à votre nom.";
      await mettreEnPause(tenantId, id, bilan.pause);
      return bilan;
    }

    const entetes = await enTetesDuCreateur(tenantId, ctx.createur);
    if (!entetes) {
      bilan.pause = `Aucune clé d'exécution pour ${ctx.email} — son compte a peut-être été désactivé. Réactivez la séquence pour la réautoriser.`;
      await mettreEnPause(tenantId, id, bilan.pause);
      return bilan;
    }
    const lecteur = lecteurDeCle(frappeBaseUrl(), entetes);
    const maintenant = new Date();

    // ── 1. L'audience ─────────────────────────────────────────────────────
    try {
      const [candidats, deja, exclus] = await Promise.all([
        destinataires(lecteur, s.audience),
        emailsInscrits(tenantId, id),
        desinscrits(tenantId),
      ]);
      const premierCreneau = prochainCreneau(maintenant, s.regles);
      let n = 0;
      for (const d of candidats) {
        if (deja.has(d.email) || exclus.has(d.email)) continue;
        if (n >= INSCRIPTIONS_PAR_PASSE) break;
        if (await inscrire(tenantId, id, d, premierCreneau)) {
          n += 1;
        }
      }
      bilan.inscrits = n;
      if (n > 0) await journaliser(tenantId, id, `${n} nouveau(x) destinataire(s) inscrit(s).`);
    } catch (err) {
      const motif = err instanceof Error ? err.message : "cause inconnue";
      await journaliser(tenantId, id, `Lecture de l'audience impossible : ${motif}`);
    }

    // ── 2. Les règles d'arrêt ─────────────────────────────────────────────
    let boiteCompte: string | null = null;
    let boite: Awaited<ReturnType<typeof boiteDeLaTache>> | null = null;
    try {
      boite = await boiteDeLaTache(tenantId, ctx.createur, s.boite);
      boiteCompte = boite.compteFrappe;
    } catch (err) {
      if (err instanceof ExpediteurIntrouvableError) {
        bilan.pause = err.message;
        await mettreEnPause(tenantId, id, err.message);
        return bilan;
      }
      throw err;
    }

    // ── Une règle qu'on ne peut pas tenir ne doit pas passer pour tenue ────
    //
    // « S'arrêter quand le destinataire répond » se lit dans les messages
    // REÇUS par la boîte. Une boîte qui n'est pas relevée — en envoi seul, comme
    // l'est une boîte Microsoft 365 tant que son titulaire n'a pas mis la
    // réception en service, ou dès qu'elle s'est arrêtée d'office
    // (`lib/mail/releve-depot.ts` tient le drapeau) — ne les voit jamais : la
    // séquence continuerait de relancer quelqu'un qui a déjà répondu, dans
    // Outlook, sans que rien ne le signale. On s'arrête, et on dit quoi choisir.
    if (s.regles.arretSiReponse && !boite.entrant) {
      const motif = `La boîte ${boite.adresse} n'est pas relevée par NØDE OS : les réponses de vos destinataires n'y seraient pas vues, et la séquence continuerait de les relancer. Choisissez une boîte relevée, ou décochez « Arrêter dès qu'on répond » en sachant ce que cela implique.`;
      bilan.pause = motif;
      await mettreEnPause(tenantId, id, motif);
      return bilan;
    }

    const enCours = await inscritsEnCours(tenantId, id);
    if (enCours.length > 0) {
      try {
        const [arrets, reponses] = await Promise.all([
          arretsDus(lecteur, s.audience, enCours),
          s.regles.arretSiReponse ? repondants(lecteur, boiteCompte, enCours) : Promise.resolve(new Set<string>()),
        ]);
        for (const i of enCours) {
          if (reponses.has(i.id)) {
            await arreterInscrit(tenantId, i.id, "repondu", "A répondu : la séquence s'arrête.");
            bilan.arretes += 1;
          } else if (arrets.has(i.id)) {
            await arreterInscrit(tenantId, i.id, "arrete", `Arrêt : ${arrets.get(i.id)}.`);
            bilan.arretes += 1;
          }
        }
        if (bilan.arretes > 0) await journaliser(tenantId, id, `${bilan.arretes} destinataire(s) sorti(s) de la séquence.`);
      } catch (err) {
        const motif = err instanceof Error ? err.message : "cause inconnue";
        await journaliser(tenantId, id, `Règles d'arrêt non vérifiées cette fois : ${motif}`);
        // ⚠️  Sans vérification, on n'envoie PAS : écrire à quelqu'un qui a
        //     répondu hier est exactement ce que la règle existe pour éviter.
        return bilan;
      }
    }

    // ── 3. Les envois ─────────────────────────────────────────────────────
    if (!dansLaFenetre(maintenant, s.regles) || !boite) return bilan;

    const quota = s.regles.plafondJour - (await envoyesAujourdhui(tenantId, id));
    const dus = await inscritsDus(tenantId, id, maintenant, Math.min(quota, 50));

    for (const i of dus) {
      const etape = s.etapes[i.etape];
      if (!etape) {
        await arreterInscrit(tenantId, i.id, "termine", "Tous les messages ont été envoyés.");
        continue;
      }
      const ref = `growth:${i.id}:${i.etape}`;
      try {
        await debitCredits({
          tenantId,
          userId: ctx.createur,
          amount: COUT_MESSAGE,
          reason: "growth_message",
          feature: "growth",
          ref,
        });
      } catch (err) {
        if (err instanceof InsufficientCreditsError) {
          bilan.pause = "Crédits insuffisants : la séquence est mise en pause. Rechargez, puis réactivez-la.";
          await mettreEnPause(tenantId, id, bilan.pause);
          return bilan;
        }
        throw err;
      }

      try {
        const r = await expedier(tenantId, boite, {
          destinataires: i.email,
          objet: rendre(etape.objet, i.donnees),
          message:
            rendre(etape.corps, i.donnees) +
            "\n" +
            piedDeMessage({
              entreprise: ctx.tenantNom,
              adresse: boite.adresse,
              lien: lienDeDesinscription(tenantId, i.email),
            }),
        });
        const suivante = s.etapes[i.etape + 1];
        await noterEnvoi(tenantId, {
          sequenceId: id,
          inscrit: i,
          communication: r.communication ?? null,
          prochaineLe: suivante ? dateEtapeSuivante(maintenant, suivante.delaiJours, s.regles) : null,
          derniere: !suivante,
        });
        bilan.envoyes += 1;
      } catch (err) {
        const motif = err instanceof Error ? err.message : "cause inconnue";
        // Rien n'est parti : le crédit revient. Idempotent par référence.
        await refundCredits({ tenantId, userId: ctx.createur, ref, reason: "growth_echec_envoi" }).catch(() => {});
        const definitif = await noterEchecEnvoi(tenantId, i.id, motif);
        bilan.echecs += 1;
        if (definitif) await journaliser(tenantId, id, `Envoi abandonné pour ${i.email} : ${motif}`);
      }
    }

    if (bilan.envoyes > 0 || bilan.echecs > 0) {
      await journaliser(
        tenantId,
        id,
        `${bilan.envoyes} message(s) envoyé(s)${bilan.echecs ? `, ${bilan.echecs} échec(s)` : ""} depuis ${boite.adresse}.`,
      );
    }
    return bilan;
  } catch (err) {
    console.error(`[growth] passe impossible sur la séquence ${id}`, err);
    await journaliser(tenantId, id, `Passe interrompue : ${err instanceof Error ? err.message : "cause inconnue"}`).catch(() => {});
    return bilan;
  } finally {
    await rendreVerrou(tenantId, id).catch(() => {});
  }
}

export interface BilanPasse {
  sequences: number;
  inscrits: number;
  envoyes: number;
  echecs: number;
  pauses: number;
}

export async function passeGrowth(): Promise<BilanPasse> {
  const bilan: BilanPasse = { sequences: 0, inscrits: 0, envoyes: 0, echecs: 0, pauses: 0 };
  for (const { id, tenantId } of await sequencesATraiter(20)) {
    const b = await traiterSequence(tenantId, id);
    if (!b) continue;
    bilan.sequences += 1;
    bilan.inscrits += b.inscrits;
    bilan.envoyes += b.envoyes;
    bilan.echecs += b.echecs;
    if (b.pause) bilan.pauses += 1;
  }
  return bilan;
}

/** Une seule passe à la fois dans ce processus — voir MarketSeek. */
let passeActive: Promise<BilanPasse> | null = null;

export function lancerPasse(): Promise<BilanPasse> | null {
  if (passeActive) return null;
  passeActive = passeGrowth().finally(() => {
    passeActive = null;
  });
  return passeActive;
}

// ═══════════════════════════════════════════════════════════════════════════
// Ce que l'écran demande : l'aperçu de l'audience, le message de test
// ═══════════════════════════════════════════════════════════════════════════

export interface ApercuAudience {
  total: number;
  nouveaux: number;
  dejaInscrits: number;
  desinscrits: number;
  exemples: Destinataire[];
}

/** L'audience telle qu'elle est MAINTENANT, avec les droits de qui regarde. Ne s'inscrit personne. */
export async function apercuAudience(lecteur: Lecteur, s: Sequence): Promise<ApercuAudience> {
  const [candidats, deja, exclus] = await Promise.all([
    destinataires(lecteur, s.audience),
    emailsInscrits(s.tenantId, s.id),
    desinscrits(s.tenantId),
  ]);
  let dejaInscrits = 0;
  let nbDesinscrits = 0;
  const nouveaux: Destinataire[] = [];
  for (const d of candidats) {
    if (exclus.has(d.email)) nbDesinscrits += 1;
    else if (deja.has(d.email)) dejaInscrits += 1;
    else nouveaux.push(d);
  }
  return {
    total: candidats.length,
    nouveaux: nouveaux.length,
    dejaInscrits,
    desinscrits: nbDesinscrits,
    exemples: nouveaux.slice(0, 20),
  };
}

/** Le message tel qu'il partira, rendu avec des données d'exemple. */
export function apercuMessage(s: Sequence, etapeIndex: number, tenantNom: string, adresse: string) {
  const etape = s.etapes[etapeIndex];
  if (!etape) return null;
  const champs = (audienceParCle(s.audience.type)?.champs ?? []).map((c) => c.cle);
  const donnees = donneesExemple(champs);
  return {
    objet: rendre(etape.objet, donnees),
    corps:
      rendre(etape.corps, donnees) +
      "\n" +
      piedDeMessage({ entreprise: tenantNom, adresse, lien: `${urlPublique()}/growth/desinscription?j=…` }),
  };
}

/** Envoie le message d'une étape À LA PERSONNE CONNECTÉE, avec des données d'exemple. */
export async function envoyerTest(params: {
  tenantId: string;
  tenantNom: string;
  userId: string;
  email: string;
  sequence: Sequence;
  etapeIndex: number;
}): Promise<{ expediteur: string }> {
  const { sequence: s } = params;
  const etape = s.etapes[params.etapeIndex];
  if (!etape) throw new Error("Cette étape n'existe pas.");
  const boite = await boiteDeLaTache(params.tenantId, params.userId, s.boite);
  const champs = (audienceParCle(s.audience.type)?.champs ?? []).map((c) => c.cle);
  const donnees = donneesExemple(champs);
  await expedier(params.tenantId, boite, {
    destinataires: params.email,
    objet: `[Test] ${rendre(etape.objet, donnees)}`,
    message:
      rendre(etape.corps, donnees) +
      "\n" +
      piedDeMessage({
        entreprise: params.tenantNom,
        adresse: boite.adresse,
        lien: lienDeDesinscription(params.tenantId, params.email),
      }),
  });
  return { expediteur: boite.adresse };
}
