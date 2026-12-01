import "server-only";

import { expedier } from "@/lib/mail/envoi";
import { boiteDeLaTache } from "@/lib/autopilot/expediteur";
import { cibleDeLUtilisateur } from "@/lib/atelier/cible-utilisateur";
import { planAllows } from "@/config/plans";
import { cheminsMasquesParConformite } from "@/config/ressources";
import { LOGICIELS, type Logiciel } from "@/lib/atelier/logiciels";
import { constatsDe, type Constat } from "@/lib/veille/constats";
import { ligneGrowth, relierAGrowth } from "@/lib/veille/growth";
import { sequencesDeMissions } from "@/lib/growth/depot";
import { missionDeObjectif, type MissionCle } from "@/config/growth-missions";
import { tenantUrl } from "@/lib/tenancy/site-name";
import {
  enregistrerAction,
  type ActionHandler,
  type ContexteExecution,
  type ResultatAction,
  type ApercuMessage,
} from "@/lib/autopilot/registre";

/**
 * « Dis-moi chaque matin ce qui demande mon attention. »
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LA VEILLE, PAR E-MAIL — ET SANS AUCUN MODÈLE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Les mêmes constats que ceux du panneau de l'assistant (`lib/veille/constats`),
 * envoyés à heure fixe. Ce sont des comptes faits par la base : la tâche ne
 * coûte AUCUN crédit, et son message dit la même chose deux matins de suite si
 * rien n'a changé.
 *
 * ── ⚠️  RIEN À SIGNALER = PAS DE MESSAGE ──────────────────────────────────
 *
 * La même règle que l'alerte sur les factures en retard, pour la même raison :
 * un message qui écrit « tout va bien » chaque matin apprend à son destinataire
 * à ne plus l'ouvrir. Le silence est l'information ; l'historique de la tâche
 * dit ce qui a été vérifié.
 *
 * ── Avec les droits de celui qui l'a créée ────────────────────────────────
 *
 * Les lectures passent par la clé du créateur. Programmer une tâche est un
 * geste de Dirigeant : le message porte donc ce que le Dirigeant peut voir —
 * et il choisit lui-même à qui il l'envoie.
 */

/** Les constats du jour, et le site du client — pour écrire des adresses complètes. */
async function lireConstats(ctx: ContexteExecution): Promise<{ constats: Constat[]; pris: Constat[]; site: string | null }> {
  const logiciels = (Object.keys(LOGICIELS) as Logiciel[]).filter((l) => planAllows(ctx.plan, LOGICIELS[l].feature));
  const cible = await cibleDeLUtilisateur(ctx.tenantId, ctx.createur.userId, ctx.createur.email);
  // Aucun écran n'est retiré à un Dirigeant, sauf ceux que le produit masque à tous.
  const tous = await constatsDe(cible, logiciels, cheminsMasquesParConformite());
  // Ce que Growth relance déjà ne se signale pas une seconde fois (voir `lib/veille/growth`).
  const growthOuvert = planAllows(ctx.plan, "growth");
  const missionsActives = new Set<MissionCle>();
  if (growthOuvert) {
    for (const sq of await sequencesDeMissions(ctx.tenantId)) {
      const m = missionDeObjectif(sq.objectif);
      if (m && sq.statut === "active") missionsActives.add(m);
    }
  }
  const { aFaire, prisEnCharge } = relierAGrowth(tous, { growthOuvert, missionsActives });
  return { constats: aFaire, pris: prisEnCharge, site: cible.site };
}

function objetDe(constats: Constat[]): string {
  return constats.length === 1
    ? `À regarder aujourd'hui : ${constats[0].titre.toLowerCase()}`
    : `${constats.length} points demandent votre attention aujourd'hui`;
}

/** Le message, en texte brut — il part tel quel dans une messagerie. */
function corpsDe(constats: Constat[], site: string | null, intro: string, pris: Constat[] = []): string {
  const lignes: string[] = [];
  if (intro) lignes.push(intro, "");
  lignes.push("Voici ce qui demande votre attention aujourd'hui :", "");

  let logiciel: string | null = null;
  for (const c of constats) {
    if (c.logiciel !== logiciel) {
      logiciel = c.logiciel;
      lignes.push(LOGICIELS[c.logiciel].nom.toUpperCase());
    }
    lignes.push(`• ${c.titre}${c.detail ? ` — ${c.detail}` : ""}`);
    // Une adresse complète : le message se lit hors du logiciel.
    if (site) lignes.push(`  ${tenantUrl(site, c.lien.href)}`);
  }

  const growth = ligneGrowth(pris);
  if (growth) lignes.push("", growth);

  lignes.push(
    "",
    "Ces constats sont calculés dans vos données, sans intelligence artificielle.",
    "Ouvrez l'assistant du logiciel concerné pour faire préparer les relances.",
  );
  return lignes.join("\n");
}

const ACTION: ActionHandler = {
  cle: "veille_quotidienne",
  libelle: "Recevoir ce qui demande mon attention",
  description:
    "Regarde vos factures en retard, vos devis sans réponse, vos pistes jamais contactées, vos " +
    "relances, congés et tâches en retard, et vous l'écrit. N'envoie rien quand il n'y a rien.",
  // Elle sert à qui a Autopilot ; chaque constat, lui, n'est calculé que pour
  // les logiciels du forfait.
  featureRequise: "autopilot",
  coutCredits: 0,
  gratuite: true,
  parametres: [
    {
      cle: "destinataires",
      libelle: "Qui prévenir",
      type: "destinataires",
      requis: true,
      aide: "Dix adresses au maximum, séparées par des virgules.",
    },
    {
      cle: "intro",
      libelle: "Mot d'introduction",
      type: "texte_long",
      requis: false,
      aide: "Vos propres mots, en tête du message. Les constats sont ajoutés en dessous.",
    },
    {
      cle: "boite",
      libelle: "Envoyer depuis",
      type: "boite_envoi",
      requis: false,
      aide: "La boîte de votre entreprise d'où partira le message. Obligatoire si vous en avez plusieurs.",
    },
  ],

  async executer(ctx: ContexteExecution): Promise<ResultatAction> {
    const destinataires = (ctx.parametres.destinataires as string[]) ?? [];
    if (destinataires.length === 0) {
      throw new Error("Aucun destinataire : la veille n'aurait été lue par personne.");
    }

    const lus = await lireConstats(ctx);
    if (lus.constats.length === 0) {
      ctx.journal(lus.pris.length ? `Rien à signaler hors Growth : ${lus.pris.map((c) => c.titre).join(" · ")}.` : "Rien à signaler aujourd'hui.");
      return {
        resume: lus.pris.length
          ? "Vérifié : Growth relance déjà ce qui demande votre attention. Aucun message envoyé."
          : "Vérifié : rien ne demande votre attention aujourd'hui. Aucun message envoyé.",
        creditsConsommes: 0,
      };
    }

    // Depuis la messagerie du client — voir `lib/autopilot/expediteur.ts`.
    const boite = await boiteDeLaTache(ctx.tenantId, ctx.createur.userId, ctx.parametres.boite as string | undefined);
    await expedier(ctx.tenantId, boite, {
      destinataires: destinataires.join(", "),
      objet: objetDe(lus.constats),
      message: corpsDe(lus.constats, lus.site, String(ctx.parametres.intro ?? "").trim(), lus.pris),
    });

    ctx.journal(lus.constats.map((c) => c.titre).join(" · "));
    return {
      resume:
        `${lus.constats.length} constat${lus.constats.length > 1 ? "s" : ""} envoyé${lus.constats.length > 1 ? "s" : ""} à ` +
        `${destinataires.join(", ")} depuis ${boite.adresse}.`,
      creditsConsommes: 0,
    };
  },

  /**
   * ⚠️  L'aperçu lit les VRAIS constats d'aujourd'hui, et compose le message par
   *     la même fonction que l'exécution : deux compositions divergeraient au
   *     premier correctif.
   */
  async apercu(ctx: ContexteExecution): Promise<ApercuMessage> {
    const boite = await boiteDeLaTache(ctx.tenantId, ctx.createur.userId, ctx.parametres.boite as string | undefined);
    const destinataires = (ctx.parametres.destinataires as string[]) ?? [];
    const lus = await lireConstats(ctx);

    if (lus.constats.length === 0) {
      return {
        expediteur: boite.adresse,
        destinataires,
        objet: "—",
        corps: "",
        reserve:
          "Rien ne demande votre attention aujourd'hui : rien ne partirait. " +
          "La veille n'envoie jamais de message vide.",
      };
    }
    return {
      expediteur: boite.adresse,
      destinataires,
      objet: objetDe(lus.constats),
      corps: corpsDe(lus.constats, lus.site, String(ctx.parametres.intro ?? "").trim(), lus.pris),
      reserve: "Aperçu sur les données d'aujourd'hui. Les constats seront ceux du jour de l'envoi.",
    };
  },
};

enregistrerAction(ACTION);

export default ACTION;
