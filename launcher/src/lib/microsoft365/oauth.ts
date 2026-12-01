import "server-only";

import { RACCORDS } from "@/lib/comptes-relies/fournisseurs";
import {
  RefusDeJeton,
  type DemandeDeRenouvellement,
  type IdentiteReliee,
  type Jetons,
} from "@/lib/comptes-relies/erreurs";
import { TENANT_COMPTES_PERSONNELS, decoderJetonIdentite } from "@/lib/oauth/microsoft";

// Les refus et les jetons ont la même forme chez tous les fournisseurs : ils
// sont définis à part, et rendus ici pour qui ne parle qu'à Microsoft.
export { RefusDeJeton } from "@/lib/comptes-relies/erreurs";
export type { IdentiteReliee, Jetons, NatureDuRefus } from "@/lib/comptes-relies/erreurs";

/**
 * Le dialogue avec Microsoft pour relier le compte d'une personne : l'adresse
 * où l'envoyer, l'échange du code, le renouvellement du jeton, et ce que
 * veulent dire les refus.
 *
 * ── La même application que la connexion, une autre demande ─────────────────
 *
 * Pour les comptes professionnels, NØDE OS n'a qu'UNE inscription chez
 * Microsoft, celle de la connexion (`lib/oauth/microsoft.ts`). Elle sert ici
 * aussi, avec la même adresse de retour — la seule déclarée dans le portail
 * Entra, ce qui évite d'y toucher. Ce qui change est la DEMANDE : la connexion
 * ne demande que « qui êtes-vous » ; relier son compte demande d'y écrire, à
 * un autre moment, quand la personne sait pourquoi. (Les comptes personnels
 * ont la leur : voir plus bas.)
 *
 * ⚠️  Les deux parcours reviennent donc à la même adresse. C'est l'état
 *     (`state`) qui les distingue, et lui seul : voir `estUnEtatDeLiaison`.
 *
 * ── `organizations`, comme pour la connexion ────────────────────────────────
 *
 * Les comptes personnels (outlook.com, hotmail.fr) restent dehors : l'inscription
 * ne les admet pas, et l'élargir pour eux affaiblirait la connexion, qui
 * s'appuie sur le fait qu'un compte professionnel appartient à un annuaire
 * dont le domaine a été prouvé.
 *
 * ── Les comptes PERSONNELS : une autre application, une autre porte ─────────
 *
 * Une boîte outlook.com, hotmail ou live se relie quand même — pour la
 * messagerie, et pour elle seule : envoyer, et recevoir si la personne le
 * demande. Microsoft n'y accepte plus de mot de passe (IMAP et SMTP, depuis le
 * 16/09/2024) : cette liaison est la seule voie.
 *
 * Elle passe par une SECONDE inscription chez Microsoft, réservée aux comptes
 * personnels (`MICROSOFT_OUTLOOK_CLIENT_ID`), et par la porte `consumers`.
 * Celle de la connexion n'est pas touchée, et sa porte reste `organizations`.
 *
 * ⚠️  Ce qui interdit ces comptes à la CONNEXION ne vaut pas ici, et c'est
 *     voulu : relier une boîte n'ouvre aucune session. L'adresse qui compte est
 *     celle que Graph rend pour la boîte (`lib/mail/boite-microsoft.ts`), et
 *     c'est Microsoft qui n'envoie que depuis elle.
 *
 * Un jeton de compte personnel porte l'annuaire réservé à ces comptes
 * (`TENANT_COMPTES_PERSONNELS`). Gardé avec la liaison, c'est lui qui dit, à
 * chaque renouvellement, quelle application et quelle porte reprendre.
 *
 * ⚠️  Aucun jeton, aucun secret ne doit apparaître dans un `console.*`.
 */

const AUTORITE = "https://login.microsoftonline.com";

/** La porte des comptes professionnels — celle de la connexion. */
const PORTE_PROFESSIONNELLE = "organizations";
/** La porte des comptes personnels (outlook.com, hotmail, live). */
const PORTE_PERSONNELLE = "consumers";

const porte = (personnel: boolean | undefined) => (personnel ? PORTE_PERSONNELLE : PORTE_PROFESSIONNELLE);

/** Ce compte relié est-il un compte PERSONNEL (outlook.com, hotmail…) ? Lu sur l'annuaire gardé avec lui. */
export function estUnComptePersonnel(annuaire: string | null | undefined): boolean {
  return typeof annuaire === "string" && annuaire.trim().toLowerCase() === TENANT_COMPTES_PERSONNELS;
}

/**
 * Les identifiants de l'application des comptes PERSONNELS, ou `null` s'ils ne
 * sont pas posés — auquel cas rien ne les propose (`lib/mail/offre-microsoft.ts`).
 *
 * Les DEUX valeurs sont exigées, comme pour la connexion : un demi-secret ne
 * configure rien, et l'échec n'arriverait qu'après le consentement.
 */
export function identifiantsComptesPersonnels(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.MICROSOFT_OUTLOOK_CLIENT_ID?.trim();
  const clientSecret = process.env.MICROSOFT_OUTLOOK_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

/** La SEULE adresse de retour déclarée chez Microsoft — partagée avec la connexion. */
export const CHEMIN_RETOUR = RACCORDS.microsoft.cheminRetour;

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** L'adresse où envoyer la personne pour qu'elle relie SON compte. */
export function adresseDAutorisation(o: {
  clientId: string;
  retour: string;
  portees: readonly string[];
  etat: string;
  /** Le condensé du vérificateur PKCE. */
  defi: string;
  /** L'adresse de la personne dans NØDE OS : Microsoft la propose, elle peut en choisir une autre. */
  indice?: string;
  /** Un compte PERSONNEL (outlook.com) : la porte des comptes personnels, et elle seule. */
  personnel?: boolean;
}): string {
  const q = new URLSearchParams({
    client_id: o.clientId,
    response_type: "code",
    response_mode: "query",
    redirect_uri: o.retour,
    scope: o.portees.join(" "),
    state: o.etat,
    code_challenge: o.defi,
    code_challenge_method: "S256",
    // ⚠️  Toujours le choix du compte. Sans cela Microsoft prend en silence le
    //     compte déjà ouvert dans le navigateur — celui d'un collègue sur un
    //     poste partagé, ou le compte personnel de la personne — et c'est
    //     l'agenda de CE compte-là qui recevrait ses échéances.
    prompt: "select_account",
  });
  if (o.indice) q.set("login_hint", o.indice);
  return `${AUTORITE}/${porte(o.personnel)}/oauth2/v2.0/authorize?${q.toString()}`;
}

/**
 * L'adresse où envoyer l'ADMINISTRATEUR Microsoft 365 de l'entreprise, pour
 * qu'il approuve NØDE OS une fois pour toute son organisation.
 *
 * Elle demande exactement les mêmes autorisations que la liaison d'une
 * personne : ce que l'administrateur approuve est ce dont chacun se servira.
 */
export function adresseDApprobation(o: {
  clientId: string;
  retour: string;
  portees: readonly string[];
  etat: string;
}): string {
  const q = new URLSearchParams({
    client_id: o.clientId,
    redirect_uri: o.retour,
    scope: o.portees.join(" "),
    state: o.etat,
  });
  return `${AUTORITE}/organizations/v2.0/adminconsent?${q.toString()}`;
}

/** Les numéros qui disent « l'accord de l'organisation manque », quel que soit le code qui les porte. */
const ACCORD_MANQUANT = new Set([65001, 65004, 90094, 900941]);

/**
 * Range un refus du point de jeton.
 *
 * ⚠️  L'ordre compte. `invalid_grant` est le refus fourre-tout de Microsoft :
 *     il couvre le jeton révoqué (la personne doit relier) ET l'accord retiré
 *     (l'administrateur doit approuver). C'est le numéro AADSTS qui tranche, et
 *     il est regardé d'abord.
 */
export function classerRefus(statut: number, corps: unknown): RefusDeJeton {
  const c = (typeof corps === "object" && corps !== null ? corps : {}) as { error?: unknown; error_codes?: unknown };
  const code = typeof c.error === "string" ? c.error : `http_${statut}`;
  const numeros = Array.isArray(c.error_codes) ? c.error_codes.filter((n): n is number => typeof n === "number") : [];

  if (numeros.some((n) => ACCORD_MANQUANT.has(n)) || code === "consent_required") {
    return new RefusDeJeton("accord", code, numeros);
  }
  if (code === "invalid_client" || code === "unauthorized_client" || code === "invalid_scope" || code === "invalid_request") {
    return new RefusDeJeton("application", code, numeros);
  }
  if (code === "invalid_grant" || code === "interaction_required" || code === "login_required") {
    return new RefusDeJeton("rompue", code, numeros);
  }
  // Tout le reste — 5xx, « temporarily_unavailable », une réponse illisible —
  // se réessaie. Marquer une liaison rompue sur une panne obligerait toute une
  // entreprise à relier de nouveau pour un incident de dix minutes.
  return new RefusDeJeton("passager", code, numeros);
}

/** L'appel au point de jeton, injecté dans les tests. */
export type AppelJeton = (
  adresse: string,
  champs: Record<string, string>,
) => Promise<{ statut: number; corps: unknown }>;

const appelReel: AppelJeton = async (adresse, champs) => {
  let reponse: Response;
  try {
    reponse = await fetch(adresse, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(champs),
      cache: "no-store",
      // Un 307 rejouerait ce corps — secret de l'application et jeton de
      // renouvellement compris — à l'adresse que la réponse désigne.
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    // Réseau, délai : rien n'est su de la liaison.
    return { statut: 0, corps: { error: "reseau" } };
  }
  return { statut: reponse.status, corps: await reponse.json().catch(() => null) };
};

function lireJetons(statut: number, corps: unknown): Jetons & { idToken: string | null } {
  const c = (typeof corps === "object" && corps !== null ? corps : {}) as Record<string, unknown>;
  if (statut < 200 || statut >= 300 || typeof c.access_token !== "string" || !c.access_token) {
    throw classerRefus(statut, corps);
  }
  const duree = Number(c.expires_in);
  return {
    acces: c.access_token,
    rafraichissement: typeof c.refresh_token === "string" && c.refresh_token ? c.refresh_token : null,
    // Une durée absente ou farfelue : on suppose le jeton bref plutôt que de le croire éternel.
    dureeSecondes: Number.isFinite(duree) && duree > 0 ? Math.min(duree, 86_400) : 300,
    portees: typeof c.scope === "string" ? c.scope.split(/\s+/).filter(Boolean) : [],
    idToken: typeof c.id_token === "string" ? c.id_token : null,
  };
}

/**
 * Échange le code reçu au retour contre les jetons et l'identité du compte.
 *
 * L'identité est lue dans le jeton d'identité, sans vérifier sa signature : il
 * arrive par un appel serveur-à-serveur en TLS, authentifié par notre secret
 * (même raisonnement, et même limite, que `lib/oauth/microsoft.ts`).
 */
export async function echangerCode(
  o: {
    clientId: string;
    clientSecret: string;
    code: string;
    retour: string;
    verificateur: string;
    /** Un compte PERSONNEL : le code s'échange à la porte d'où il est parti, et l'annuaire doit être le leur. */
    personnel?: boolean;
  },
  appel: AppelJeton = appelReel,
  /**
   * `ponctuel` : l'accès ne sert qu'une fois (lire un carnet). Il n'a PAS à
   * pouvoir se renouveler — et l'on a justement demandé à Microsoft de ne rien
   * remettre qui le permette.
   */
  mode: "durable" | "ponctuel" = "durable",
): Promise<{ jetons: Jetons; identite: IdentiteReliee }> {
  const { statut, corps } = await appel(`${AUTORITE}/${porte(o.personnel)}/oauth2/v2.0/token`, {
    client_id: o.clientId,
    client_secret: o.clientSecret,
    grant_type: "authorization_code",
    code: o.code,
    redirect_uri: o.retour,
    code_verifier: o.verificateur,
  });
  const { idToken, ...jetons } = lireJetons(statut, corps);

  // Sans de quoi renouveler, la liaison mourrait dans l'heure sans pouvoir renaître.
  if (mode === "durable" && !jetons.rafraichissement) throw new RefusDeJeton("application", "sans_renouvellement");

  const lu = idToken ? decoderJetonIdentite(idToken) : null;
  const texte = (cle: string): string | null => {
    const v = lu?.[cle];
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  const annuaire = texte("tid");
  const identifiant = texte("oid");
  const compte = texte("preferred_username") ?? texte("email");
  if (!annuaire || !identifiant || !compte || !GUID.test(annuaire)) {
    throw new RefusDeJeton("application", "identite_illisible");
  }
  // Ceinture et bretelles, dans les deux sens : chaque porte écarte déjà
  // l'autre sorte de compte. Ce qui passerait quand même n'est pas relié — un
  // compte professionnel pris pour un compte personnel serait renouvelé à la
  // mauvaise porte, avec la mauvaise application.
  if (o.personnel && !estUnComptePersonnel(annuaire)) {
    throw new RefusDeJeton("rompue", "compte_professionnel");
  }
  if (!o.personnel && estUnComptePersonnel(annuaire)) {
    throw new RefusDeJeton("rompue", "compte_personnel");
  }
  return { jetons, identite: { compte: compte.toLowerCase(), nom: texte("name"), identifiant, annuaire: annuaire.toLowerCase() } };
}

/**
 * Renouvelle le jeton d'accès.
 *
 * ⚠️  Les autorisations sont REDEMANDÉES à chaque renouvellement, et il le
 *     faut : relevé le 06/10/2026 sur le vrai point de jeton, « offline_access »
 *     seul est refusé (`AADSTS70011` : il doit accompagner une ressource).
 *
 * ⚠️  L'annuaire entre dans l'ADRESSE de l'appel. Il vient de notre base, mais
 *     il y est arrivé depuis un jeton : il est revérifié ici, pour qu'aucune
 *     valeur ne puisse jamais y glisser un autre chemin.
 *
 * Un compte PERSONNEL se renouvelle à la porte des comptes personnels, celle
 * d'où il est venu — avec l'application qui les relie, que `registre.ts`
 * choisit sur le même annuaire.
 */
export async function renouveler(
  o: DemandeDeRenouvellement,
  appel: AppelJeton = appelReel,
): Promise<Jetons> {
  if (!GUID.test(o.annuaire)) throw new RefusDeJeton("rompue", "annuaire_illisible");
  const ou = estUnComptePersonnel(o.annuaire) ? PORTE_PERSONNELLE : o.annuaire.toLowerCase();
  const { statut, corps } = await appel(`${AUTORITE}/${ou}/oauth2/v2.0/token`, {
    client_id: o.clientId,
    client_secret: o.clientSecret,
    grant_type: "refresh_token",
    refresh_token: o.rafraichissement,
    scope: o.portees.join(" "),
  });
  const { idToken: _inutile, ...jetons } = lireJetons(statut, corps);
  void _inutile;
  return jetons;
}

/**
 * Pourquoi le parcours est revenu sans code — dit dans nos mots.
 *
 * Le navigateur revient avec `error=…` quand la personne annule, ou clique
 * « revenir à l'application » sur l'écran « Approbation requise ».
 */
export type MotifDeRetour = "annule" | "accord_requis" | "indisponible" | "refuse";

export function motifDuRetour(
  erreur: string,
  sousCode: string | null,
  description: string | null,
  /** Un compte PERSONNEL : il n'a pas d'administrateur. */
  personnel = false,
): MotifDeRetour {
  if (personnel) {
    // Personne d'autre que la personne ne consent pour un compte personnel :
    // un refus, c'est elle qui l'a dit — jamais « demandez à votre administrateur ».
    if (erreur === "access_denied" || erreur === "consent_required") return "annule";
    if (erreur === "server_error" || erreur === "temporarily_unavailable") return "indisponible";
    return "refuse";
  }
  const numero = /AADSTS(\d+)/.exec(description ?? "")?.[1];
  if (numero && ACCORD_MANQUANT.has(Number(numero))) return "accord_requis";
  if (erreur === "consent_required") return "accord_requis";
  if (erreur === "access_denied") {
    // « cancel » : la personne a refermé ou refusé elle-même. Sinon, c'est
    // l'organisation qui a dit non — presque toujours faute d'approbation.
    return sousCode === "cancel" ? "annule" : "accord_requis";
  }
  if (erreur === "server_error" || erreur === "temporarily_unavailable") return "indisponible";
  return "refuse";
}
