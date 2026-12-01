/**
 * Les familles d'envoi : de quelle boîte part chaque message automatique de la
 * PLATEFORME (12/10/2026).
 *
 * ── Pourquoi des familles ───────────────────────────────────────────────────
 *
 * Tout partait d'une seule boîte : l'invitation à rejoindre un espace, le reçu
 * d'une échéance, la relance d'un impayé, la lettre d'information. Or ces
 * messages n'ont ni le même lecteur, ni le même risque : une lettre
 * d'information signalée comme indésirable abîmait la réputation de l'adresse
 * d'où partent aussi les mots de passe oubliés.
 *
 * Trois familles, donc trois boîtes possibles :
 *
 *   • `notifications` — ce qui ouvre ou rend un accès : invitation, code de
 *     vérification, mot de passe oublié ;
 *   • `facturation` — la vie de l'abonnement : activation, reçu, paiement
 *     refusé, relances, résiliation ;
 *   • `nouveautes` — la lettre d'information.
 *
 * ── Rien n'est obligatoire ──────────────────────────────────────────────────
 *
 * Une famille sans boîte à elle part de la boîte par défaut (`MAIL_FROM`),
 * comme avant : une installation qui n'a qu'une adresse n'a rien à régler.
 *
 * ── Chaque boîte s'authentifie pour elle-même ───────────────────────────────
 *
 * ⚠️  Un serveur SMTP authentifié — Hostinger, OVH, Gmail — n'expédie QUE
 *     depuis la boîte qui s'est authentifiée. L'identifiant d'une famille est
 *     donc l'ADRESSE de son expéditeur, jamais `SMTP_USER` : envoyer « de la
 *     part de » la facturation en s'authentifiant comme le support est refusé
 *     au moment de l'envoi (« 550 sender rejected »), pas à la configuration.
 *
 * Ce module ne lit ni fichier ni réseau, et ne dépend de rien : les essais
 * l'éprouvent tel quel (`tests/mail-familles.test.mts`).
 */

export type FamilleDEnvoi = "notifications" | "facturation" | "nouveautes";

export interface DescriptionDeFamille {
  famille: FamilleDEnvoi;
  /** La variable qui porte son expéditeur : « Nom <adresse> » ou l'adresse seule. */
  variable: string;
  /** La variable de SON mot de passe ; absente, celui de la boîte par défaut sert. */
  motDePasse: string;
  libelle: string;
  /** Ce qui part de cette famille, pour l'écran de l'exploitant. */
  messages: string;
}

export const FAMILLES_D_ENVOI: readonly DescriptionDeFamille[] = [
  {
    famille: "notifications",
    variable: "MAIL_FROM_NOTIFICATIONS",
    motDePasse: "SMTP_PASSWORD_NOTIFICATIONS",
    libelle: "Notifications",
    messages: "invitation, code de vérification, mot de passe oublié",
  },
  {
    famille: "facturation",
    variable: "MAIL_FROM_FACTURATION",
    motDePasse: "SMTP_PASSWORD_FACTURATION",
    libelle: "Facturation",
    messages: "abonnement, reçus, paiements refusés, relances",
  },
  {
    famille: "nouveautes",
    variable: "MAIL_FROM_NOUVEAUTES",
    motDePasse: "SMTP_PASSWORD_NOUVEAUTES",
    libelle: "Nouveautés",
    messages: "lettre d'information",
  },
];

/** L'environnement tel que `process.env` le présente. */
export type Environnement = Record<string, string | undefined>;

const lire = (env: Environnement, nom: string): string => (env[nom] ?? "").trim();

/** Adresse nue d'un expéditeur, qui peut valoir « NØDE OS <a@b.fr> ». */
export function adresseNue(expediteur: string): string {
  const entreChevrons = expediteur.match(/<([^>]+)>/);
  return (entreChevrons ? entreChevrons[1] : expediteur).trim().toLowerCase();
}

/**
 * Une adresse qu'un serveur d'envoi peut accepter.
 *
 * Pas une validation de norme : le refus des fautes de frappe qui feraient
 * partir un message d'une adresse qui n'existe pas — une espace, deux
 * arobases, pas de domaine.
 */
export function adresseValide(adresse: string): boolean {
  return /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;.]+$/.test(adresse);
}

/** D'où part un message. */
export interface Expedition {
  /** L'en-tête `From`, nom compris, tel qu'il est écrit dans le réglage. */
  expediteur: string;
  /** L'adresse seule, en minuscules. */
  adresse: string;
  /** Vrai : la famille a SA boîte. Faux : elle part de la boîte par défaut. */
  propre: boolean;
}

function description(famille: FamilleDEnvoi | undefined): DescriptionDeFamille | undefined {
  return FAMILLES_D_ENVOI.find((f) => f.famille === famille);
}

/**
 * D'où part un message de cette famille — `null` si aucun expéditeur par
 * défaut n'est réglé (aucun envoi, comme avant).
 *
 * ⚠️  Un réglage de famille ILLISIBLE ne fait partir le message d'aucune
 *     adresse inventée : la famille retombe sur la boîte par défaut, et
 *     `etatDesFamilles` le signale au bilan de santé. Un message qui part de
 *     la boîte commune vaut mieux qu'un message refusé.
 */
export function expeditionDeLaFamille(env: Environnement, famille?: FamilleDEnvoi): Expedition | null {
  const defaut = lire(env, "MAIL_FROM");
  if (!defaut) return null;

  const d = description(famille);
  const propre = d ? lire(env, d.variable) : "";
  if (propre && adresseValide(adresseNue(propre))) {
    return { expediteur: avecLeNomParDefaut(propre, defaut), adresse: adresseNue(propre), propre: true };
  }
  return { expediteur: defaut, adresse: adresseNue(defaut), propre: false };
}

/**
 * Un réglage de famille peut ne porter que l'ADRESSE : il prend alors le nom
 * affiché de l'expéditeur par défaut. Sans cela, le destinataire lirait
 * « billing@… » là où les autres messages s'annoncent « NØDE OS » — le même
 * expéditeur sous deux noms, ce que les filtres n'aiment pas davantage que les
 * lecteurs.
 */
function avecLeNomParDefaut(propre: string, defaut: string): string {
  if (propre.includes("<")) return propre;
  const nom = defaut.includes("<") ? defaut.slice(0, defaut.indexOf("<")).trim() : "";
  return nom ? `${nom} <${adresseNue(propre)}>` : propre;
}

/**
 * Les identifiants SMTP d'une expédition.
 *
 * ── Trois cas ───────────────────────────────────────────────────────────────
 *
 *   • le serveur ne demande pas d'authentification (`SMTP_USER` vide : un
 *     relais local) — aucune famille ne s'authentifie ;
 *   • la famille part de la boîte par défaut — `SMTP_USER` et `SMTP_PASSWORD` ;
 *   • la famille a sa boîte — son ADRESSE pour identifiant, et son mot de
 *     passe s'il est réglé, sinon celui de la boîte par défaut (des boîtes
 *     d'un même hébergeur portent souvent le même).
 */
export function identifiantsSmtp(
  env: Environnement,
  expedition: Expedition,
  famille?: FamilleDEnvoi,
): { user?: string; pass?: string } {
  const utilisateur = lire(env, "SMTP_USER");
  if (!utilisateur) return {};

  const commun = lire(env, "SMTP_PASSWORD") || undefined;
  if (!expedition.propre) return { user: utilisateur, pass: commun };

  const d = description(famille);
  const sien = d ? lire(env, d.motDePasse) : "";
  return { user: expedition.adresse, pass: sien || commun };
}

/**
 * L'adresse où une réponse doit arriver (`MAIL_REPLY_TO`), ou `null`.
 *
 * Les boîtes d'envoi ne sont lues par personne : sans elle, la réponse d'un
 * client à un reçu ou à une invitation se perd dans une boîte que nul n'ouvre.
 * Illisible, elle est ignorée — on ne pose pas un en-tête faux.
 */
export function adresseDeReponse(env: Environnement): string | null {
  const reponse = lire(env, "MAIL_REPLY_TO");
  if (!reponse) return null;
  return adresseValide(adresseNue(reponse)) ? reponse : null;
}

/** L'état d'une famille, pour le bilan de santé et l'écran de l'exploitant. */
export interface EtatDeFamille {
  famille: FamilleDEnvoi;
  libelle: string;
  messages: string;
  /** L'adresse d'où elle part réellement. */
  adresse: string;
  propre: boolean;
  /** Un réglage présent mais inutilisable — dit, jamais tu. */
  probleme?: string;
}

/** Les trois familles, avec l'adresse d'où chacune part. Vide sans expéditeur par défaut. */
export function etatDesFamilles(env: Environnement): EtatDeFamille[] {
  return FAMILLES_D_ENVOI.flatMap((d) => {
    const expedition = expeditionDeLaFamille(env, d.famille);
    if (!expedition) return [];
    const regle = lire(env, d.variable);
    const illisible = regle !== "" && !expedition.propre;
    return [
      {
        famille: d.famille,
        libelle: d.libelle,
        messages: d.messages,
        adresse: expedition.adresse,
        propre: expedition.propre,
        ...(illisible
          ? { probleme: `${d.variable} ne porte pas une adresse lisible : la boîte par défaut sert à sa place` }
          : {}),
      },
    ];
  });
}

/**
 * Les boîtes DISTINCTES d'où la plateforme expédie : celle par défaut d'abord,
 * puis celle de chaque famille qui a la sienne. C'est la liste à éprouver une
 * par une — une boîte dont le mot de passe est refusé ne se voit sinon qu'au
 * premier message perdu de SA famille.
 */
export function boitesDEnvoi(env: Environnement): { adresse: string; famille?: FamilleDEnvoi }[] {
  const defaut = expeditionDeLaFamille(env);
  if (!defaut) return [];
  const boites: { adresse: string; famille?: FamilleDEnvoi }[] = [{ adresse: defaut.adresse }];
  for (const d of FAMILLES_D_ENVOI) {
    const expedition = expeditionDeLaFamille(env, d.famille);
    if (expedition?.propre && !boites.some((b) => b.adresse === expedition.adresse)) {
      boites.push({ adresse: expedition.adresse, famille: d.famille });
    }
  }
  return boites;
}
