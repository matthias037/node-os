import "server-only";

import { RACCORDS } from "@/lib/comptes-relies/fournisseurs";
import {
  RefusDeJeton,
  type DemandeDeRenouvellement,
  type IdentiteReliee,
  type Jetons,
} from "@/lib/comptes-relies/erreurs";
import { decoderJetonIdentite } from "@/lib/oauth/microsoft";

/**
 * Le dialogue avec Google pour relier le compte d'une personne : l'adresse où
 * l'envoyer, l'échange du code, le renouvellement du jeton, sa révocation.
 *
 * ── La plus petite autorisation qui existe ──────────────────────────────────
 *
 * `calendar.app.created` : « créer des agendas secondaires, et voir, créer,
 * modifier et supprimer les événements qui s'y trouvent ». Rien d'autre. Avec
 * elle, NØDE OS ne PEUT pas lire l'agenda principal de la personne, ni même la
 * liste de ses agendas — ce n'est pas une promesse de notre code, c'est Google
 * qui le refuse. (Chez Microsoft, la plus petite autorisation qui permette
 * d'écrire ouvre l'agenda entier.)
 *
 * ⚠️  Conséquence : Google ne nous laisse pas RETROUVER notre agenda par son
 *     nom. Son identifiant est donc ce que nous avons de plus précieux — perdu,
 *     il faudrait en créer un second.
 *
 * ── La même application que la connexion, une autre demande ─────────────────
 *
 * Comme chez Microsoft : l'inscription et l'adresse de retour sont celles de la
 * connexion par compte Google, et c'est le préfixe de l'état qui distingue les
 * deux parcours au retour (`lib/comptes-relies/fournisseurs.ts`).
 *
 * ⚠️  Aucun jeton, aucun secret ne doit apparaître dans un `console.*`.
 */

const AUTORISATION = "https://accounts.google.com/o/oauth2/v2/auth";
const JETON = "https://oauth2.googleapis.com/token";
const REVOCATION = "https://oauth2.googleapis.com/revoke";

export const CHEMIN_RETOUR = RACCORDS.google.cheminRetour;

/** L'autorisation de l'agenda, telle que Google l'écrit. */
export const PORTEE_AGENDA = "https://www.googleapis.com/auth/calendar.app.created";

/** Tout ce qui part dans la demande : de quoi savoir QUI se relie, et l'agenda. */
export const porteesDemandees = (): string[] => ["openid", "email", "profile", PORTEE_AGENDA];

/**
 * La personne a-t-elle accordé l'agenda ?
 *
 * ⚠️  À vérifier APRÈS chaque consentement : l'écran de Google laisse décocher
 *     une autorisation une par une. Une liaison peut donc aboutir sans celle
 *     qui nous sert — et tout échouerait ensuite, à la première écriture.
 */
export const agendaAccorde = (accordees: readonly string[]) => accordees.includes(PORTEE_AGENDA);

/**
 * Ranger des fichiers dans Google Drive — `drive.file` : « créer des fichiers,
 * et modifier ceux que l'application a créés ». Avec elle, NØDE OS ne voit QUE
 * ce qu'il a lui-même déposé : ni les autres dossiers, ni les autres fichiers.
 * Là encore, c'est Google qui le refuse, pas seulement notre code. C'est aussi
 * la seule autorisation de Drive que Google ne classe ni « sensible » ni
 * « restreinte » (relevé dans sa documentation le 07/10/2026).
 */
export const PORTEE_FICHIERS = "https://www.googleapis.com/auth/drive.file";
export const fichiersAccordes = (accordees: readonly string[]) => accordees.includes(PORTEE_FICHIERS);

/**
 * LIRE les rendez-vous de la personne — `calendar.events.readonly` : « voir les
 * événements de tous vos agendas ». C'est la plus petite autorisation qui
 * montre aussi les invitations reçues (`calendar.events.owned.readonly` ne
 * montrerait que les rendez-vous qu'elle a créés elle-même). Elle ne permet ni
 * d'en créer, ni d'en modifier, ni d'en supprimer.
 *
 * ⚠️  Google la classe « sensible » : tant que l'application n'est pas validée
 *     pour elle, son écran affiche un avertissement, et la fonction reste
 *     fermée aux clients (`GOOGLE_RENDEZVOUS_ESPACES`).
 */
export const PORTEE_RENDEZVOUS = "https://www.googleapis.com/auth/calendar.events.readonly";
export const rendezVousAccordes = (accordees: readonly string[]) => accordees.includes(PORTEE_RENDEZVOUS);

/**
 * LIRE les dossiers que la personne ouvre à son assistant — `drive.readonly` :
 * voir et télécharger tous les fichiers de son Google Drive, sans pouvoir en
 * créer, en modifier ni en supprimer un seul.
 *
 * ── Pourquoi une autorisation aussi large ───────────────────────────────────
 *
 * Google n'en propose pas de plus étroite pour lire un dossier ENTIER choisi
 * sur notre écran : `drive.file` n'ouvre que les fichiers que NØDE OS a créés,
 * ou que la personne lui désigne un par un dans la fenêtre de sélection de
 * Google. C'est donc notre code qui s'en tient aux dossiers cochés
 * (`lib/dossiers/enclos.ts`), et la personne le lit AVANT de partir.
 *
 * ⚠️  Google la classe « restreinte » (relevé dans sa documentation le
 *     10/10/2026) : validation de l'application, plus une évaluation de
 *     sécurité annuelle par un laboratoire agréé, avant de l'ouvrir à des
 *     clients. D'ici là, son écran affiche un avertissement, et la fonction
 *     reste fermée (`GOOGLE_DOSSIERS_ESPACES`). Voir `ops/LECTURE-DOSSIERS.md`.
 *
 * ⚠️  Elle change ce que voit le RANGEMENT quand un même compte porte les
 *     deux : `drive.file` seul ne montrait que nos dossiers, celle-ci les
 *     montre tous. Le rangement ne reprend donc que les dossiers que NØDE OS a
 *     créés (`lib/google-drive/drive.ts`, `isAppAuthorized`).
 */
export const PORTEE_DOSSIERS = "https://www.googleapis.com/auth/drive.readonly";
export const dossiersAccordes = (accordees: readonly string[]) => accordees.includes(PORTEE_DOSSIERS);

/** Les usages dont la liaison DURE : leur jeton se renouvelle, et se garde. */
export type UsageDurable = "agenda" | "fichiers" | "rendezvous" | "dossiers";
const PORTEE_DE: Record<UsageDurable, string> = {
  agenda: PORTEE_AGENDA,
  fichiers: PORTEE_FICHIERS,
  rendezvous: PORTEE_RENDEZVOUS,
  // En dernier : l'écran de Google énumère dans l'ordre de la demande, et ce qui existait garde sa place.
  dossiers: PORTEE_DOSSIERS,
};

/** L'usage d'une liaison, ramené à ceux qui durent chez Google — l'agenda par défaut, le premier qui ait existé. */
export const usageDurable = (usage: string | undefined): UsageDurable =>
  usage === "fichiers" || usage === "rendezvous" || usage === "dossiers" ? usage : "agenda";

/**
 * Ce qu'on demande en reliant un compte POUR UN USAGE : cet usage, et ce que
 * la personne avait déjà accordé pour un autre.
 *
 * ⚠️  Google remet un jeton qui ne couvre QUE ce qui vient d'être demandé
 *     (`include_granted_scopes=false`, et c'est voulu : rien de la connexion ne
 *     doit s'y glisser). Relier son Drive sans redemander l'agenda rendrait
 *     donc un jeton qui ne sait plus écrire dans l'agenda — et le miroir de la
 *     personne s'arrêterait à la passe suivante.
 */
export function porteesPour(usage: UsageDurable, dejaAccordees: readonly string[] = []): string[] {
  const autres = (Object.keys(PORTEE_DE) as UsageDurable[]).filter((u) => u !== usage && dejaAccordees.includes(PORTEE_DE[u]));
  // L'ordre est stable : l'écran de Google énumère dans l'ordre de la demande.
  const voulues = (Object.keys(PORTEE_DE) as UsageDurable[]).filter((u) => u === usage || autres.includes(u));
  return ["openid", "email", "profile", ...voulues.map((u) => PORTEE_DE[u])];
}

/** Le code du refus quand la personne a décoché, sur l'écran de Google, ce pour quoi elle venait. */
export const REFUS_PAR_USAGE: Record<UsageDurable, string> = {
  agenda: "agenda_refuse",
  fichiers: "fichiers_refuses",
  rendezvous: "rendezvous_refuses",
  dossiers: "dossiers_refuses",
};

/**
 * Lire le carnet de contacts, et rien d'autre : ni l'écrire, ni lire les
 * « autres contacts » que Google collecte de lui-même. Demandée pour UNE
 * lecture, sans de quoi la renouveler (`lib/contacts`).
 */
export const PORTEE_CONTACTS = "https://www.googleapis.com/auth/contacts.readonly";
export const porteesContacts = (): string[] => ["openid", "email", PORTEE_CONTACTS];
export const contactsAccordes = (accordees: readonly string[]) => accordees.includes(PORTEE_CONTACTS);

/** L'adresse où envoyer la personne pour qu'elle relie SON compte. */
export function adresseDAutorisation(o: {
  clientId: string;
  retour: string;
  etat: string;
  /** Le condensé du vérificateur PKCE. */
  defi: string;
  /** L'adresse de la personne dans NØDE OS : Google la propose, elle peut en choisir une autre. */
  indice?: string;
  /**
   * Une autorisation PONCTUELLE (lire un carnet une fois) : ces portées-ci, et
   * aucun jeton de renouvellement. Absent : une liaison durable.
   */
  ponctuelle?: { portees: readonly string[] };
  /** Ce que demande une liaison DURABLE (`porteesPour`). Absent : l'agenda seul, la première qui ait existé. */
  portees?: readonly string[];
}): string {
  const q = new URLSearchParams({
    client_id: o.clientId,
    response_type: "code",
    redirect_uri: o.retour,
    scope: (o.ponctuelle?.portees ?? o.portees ?? porteesDemandees()).join(" "),
    state: o.etat,
    code_challenge: o.defi,
    code_challenge_method: "S256",
    // « offline » : sans lui, Google ne rend pas de quoi renouveler le jeton, et
    // la liaison mourrait au bout d'une heure.
    // …sauf pour une autorisation ponctuelle : « online » ne rend AUCUN jeton de
    // renouvellement, et c'est exactement ce qu'on veut d'un accès qui ne doit
    // servir qu'une fois.
    access_type: o.ponctuelle ? "online" : "offline",
    // ⚠️  « consent » n'est pas de la politesse : Google ne rend le jeton de
    //     renouvellement QUE la première fois, sauf si le consentement est
    //     redemandé. Sans lui, relier une seconde fois le même compte
    //     aboutirait sans jeton de renouvellement. Et « select_account » pour
    //     que la personne choisisse, plutôt que le compte déjà ouvert.
    prompt: o.ponctuelle ? "select_account" : "consent select_account",
    // Seulement ce que NOUS demandons ici : pas les autorisations que ce compte
    // aurait déjà données à la connexion.
    include_granted_scopes: "false",
  });
  if (o.indice) q.set("login_hint", o.indice);
  return `${AUTORISATION}?${q.toString()}`;
}

/**
 * Range un refus du point de jeton de Google.
 *
 * Google ne numérote pas ses refus : le code suffit.
 *
 * ⚠️  `invalid_grant` est ici sans ambiguïté — « le jeton a expiré ou a été
 *     révoqué » : la personne a retiré l'accès depuis son compte Google, ou le
 *     jeton n'a pas servi depuis six mois.
 */
export function classerRefus(statut: number, corps: unknown): RefusDeJeton {
  const c = (typeof corps === "object" && corps !== null ? corps : {}) as { error?: unknown };
  const code = typeof c.error === "string" ? c.error : `http_${statut}`;

  // L'administrateur d'un Google Workspace a interdit l'application.
  if (code === "admin_policy_enforced" || code === "access_denied") return new RefusDeJeton("accord", code);
  if (code === "invalid_grant") return new RefusDeJeton("rompue", code);
  if (["invalid_client", "unauthorized_client", "invalid_request", "invalid_scope", "unsupported_grant_type"].includes(code)) {
    return new RefusDeJeton("application", code);
  }
  // Tout le reste — 5xx, 429, une réponse illisible — se réessaie.
  return new RefusDeJeton("passager", code);
}

/** L'appel au point de jeton, injecté dans les tests. */
export type AppelJeton = (adresse: string, champs: Record<string, string>) => Promise<{ statut: number; corps: unknown }>;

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
    dureeSecondes: Number.isFinite(duree) && duree > 0 ? Math.min(duree, 86_400) : 300,
    portees: typeof c.scope === "string" ? c.scope.split(/\s+/).filter(Boolean) : [],
    idToken: typeof c.id_token === "string" ? c.id_token : null,
  };
}

/**
 * Échange le code reçu au retour contre les jetons et l'identité du compte.
 *
 * L'identité est lue dans le jeton d'identité, sans vérifier sa signature : il
 * arrive par un appel serveur-à-serveur en TLS, authentifié par notre secret.
 */
export async function echangerCode(
  o: { clientId: string; clientSecret: string; code: string; retour: string; verificateur: string },
  appel: AppelJeton = appelReel,
  /**
   * `ponctuel` : l'accès ne sert qu'une fois. Il n'a ni à pouvoir se
   * renouveler, ni à couvrir l'agenda — c'est l'appelant qui vérifie ce pour
   * quoi il l'a demandé.
   */
  mode: "durable" | "ponctuel" = "durable",
  /** Pour quoi la liaison durable a été demandée : c'est CETTE autorisation qui doit avoir été laissée cochée. */
  usage: UsageDurable = "agenda",
): Promise<{ jetons: Jetons; identite: IdentiteReliee }> {
  const { statut, corps } = await appel(JETON, {
    client_id: o.clientId,
    client_secret: o.clientSecret,
    grant_type: "authorization_code",
    code: o.code,
    redirect_uri: o.retour,
    code_verifier: o.verificateur,
  });
  const { idToken, ...jetons } = lireJetons(statut, corps);

  // Sans de quoi renouveler, la liaison mourrait dans l'heure sans pouvoir renaître.
  if (mode === "durable") {
    if (!jetons.rafraichissement) throw new RefusDeJeton("application", "sans_renouvellement");
    // La personne a décoché, sur l'écran de Google, ce pour quoi elle venait :
    // rien ne servirait de relier.
    if (!jetons.portees.includes(PORTEE_DE[usage])) throw new RefusDeJeton("accord", REFUS_PAR_USAGE[usage]);
  }

  const lu = idToken ? decoderJetonIdentite(idToken) : null;
  const texte = (cle: string): string | null => {
    const v = lu?.[cle];
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  const identifiant = texte("sub");
  const compte = texte("email");
  if (!identifiant || !compte) throw new RefusDeJeton("application", "identite_illisible");
  return {
    jetons,
    // « hd » : le domaine d'un compte Google Workspace. Absent d'un compte personnel.
    identite: { compte: compte.toLowerCase(), nom: texte("name"), identifiant, annuaire: texte("hd")?.toLowerCase() ?? "" },
  };
}

/** Renouvelle le jeton d'accès. Google garde le même jeton de renouvellement d'une fois sur l'autre. */
export async function renouveler(o: DemandeDeRenouvellement, appel: AppelJeton = appelReel): Promise<Jetons> {
  const { statut, corps } = await appel(JETON, {
    client_id: o.clientId,
    client_secret: o.clientSecret,
    grant_type: "refresh_token",
    refresh_token: o.rafraichissement,
  });
  const { idToken: _inutile, ...jetons } = lireJetons(statut, corps);
  void _inutile;
  return jetons;
}

/**
 * Révoque la liaison chez Google — quand la personne délie son compte.
 *
 * Google, lui, le permet : révoquer le jeton de renouvellement retire NØDE OS
 * des applications du compte. Au mieux : un échec ici n'empêche pas de délier.
 */
export async function revoquer(rafraichissement: string, appel: AppelJeton = appelReel): Promise<boolean> {
  try {
    const { statut } = await appel(REVOCATION, { token: rafraichissement });
    return statut >= 200 && statut < 300;
  } catch {
    return false;
  }
}

/** Pourquoi le parcours est revenu sans code — dit dans nos mots. */
export function motifDuRetour(erreur: string): "annule" | "accord_requis" | "indisponible" | "refuse" {
  if (erreur === "access_denied") return "annule";
  if (erreur === "admin_policy_enforced") return "accord_requis";
  if (erreur === "server_error" || erreur === "temporarily_unavailable") return "indisponible";
  return "refuse";
}
