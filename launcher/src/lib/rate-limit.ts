import { NextResponse } from "next/server";
import { withoutTenant } from "@/lib/db/tenant";

/**
 * Limitation de débit par fenêtre fixe, persistée en base.
 *
 * ── Pourquoi en base et pas en mémoire ───────────────────────────────────────
 *
 * Un compteur en RAM repart à zéro à chaque redéploiement — donc à chaque
 * `docker compose up -d --build` — et ne compte que pour l'instance qui l'héberge.
 * Un attaquant patient ou une montée en charge à deux conteneurs le neutralisent.
 * `rate_limits` est une table globale (sans RLS) : le compteur survit et vaut
 * pour toutes les instances.
 *
 * ── Fenêtre fixe, et pourquoi c'est suffisant ici ────────────────────────────
 *
 * Une fenêtre fixe autorise au pire ~2× la limite à la charnière de deux
 * fenêtres. Pour l'usage visé — freiner le brute-force et l'abus de crédits, pas
 * lisser un trafic à la milliseconde — c'est acceptable, et cela tient en un
 * seul UPSERT là où une fenêtre glissante demanderait de conserver chaque appel.
 */

export interface RateLimitRule {
  /** Nombre d'appels autorisés par fenêtre. */
  limit: number;
  /** Durée de la fenêtre, en secondes. */
  windowSeconds: number;
}

export const RATE_LIMITS = {
  /** Connexion : freine le brute-force sans gêner un utilisateur qui se trompe. */
  login: { limit: 10, windowSeconds: 300 },
  /** Inscription : empêche la création massive de tenants Freemium. */
  register: { limit: 5, windowSeconds: 3600 },
  /** Appels IA : plafonne la consommation de crédits, par tenant. */
  ai: { limit: 60, windowSeconds: 60 },
  /** Deep research : coûteux (25 crédits, plusieurs minutes). */
  aiHeavy: { limit: 10, windowSeconds: 3600 },
  /** Invitations : évite d'épuiser les sièges par accident ou par script. */
  invite: { limit: 30, windowSeconds: 3600 },
  /**
   * Inscription à la lettre d'information, par adresse IP.
   *
   * ⚠️  Sans plafond, ce formulaire public est une machine à expédier : un
   *     script y verse des adresses volées, qui reçoivent ensuite nos lettres et
   *     nous signalent comme indésirable. La réputation perdue n'est pas celle
   *     de la lettre — c'est celle du DOMAINE, donc celle des invitations et des
   *     réinitialisations de mot de passe de tous nos clients, qui partent de la
   *     même adresse.
   *
   *     Serré volontairement : personne n'a de raison légitime d'inscrire cinq
   *     adresses en une heure depuis la même connexion.
   */
  newsletter: { limit: 5, windowSeconds: 3600 },
  /**
   * Demande de démo du site public (16/10/2026) : chaque demande crée une
   * piste dans le CRM de l'éditeur et envoie DEUX e-mails, dont un à
   * l'adresse saisie. Même raison que la lettre d'information : sans bride,
   * le formulaire expédie pour qui veut, depuis notre domaine.
   */
  demo: { limit: 5, windowSeconds: 3600 },
  /**
   * Candidature d'affilié (19/10/2026) : deux e-mails, dont un à l'adresse
   * saisie — même raison que la démo.
   */
  affiliation: { limit: 5, windowSeconds: 3600 },
  /**
   * Formulaire de contact de node-tech.eu (22/10/2026), repris de contact.php :
   * cinq envois par heure et par visiteur, comptés après la validation.
   */
  contact_agence: { limit: 5, windowSeconds: 3600 },
  /**
   * Ouverture du portail de facturation.
   *
   * Chaque appel crée une session chez Stripe. Généreux à dessein : un client
   * qui veut résilier ne doit JAMAIS se heurter à un plafond — ce serait
   * exactement le comportement que le portail existe pour éviter.
   */
  portal: { limit: 20, windowSeconds: 600 },
  /**
   * Achat de recharges de crédits.
   *
   * Seau DÉDIÉ, et non celui des invitations : les partager ferait qu'un
   * dirigeant qui invite son équipe épuiserait son droit d'acheter, et
   * réciproquement.
   *
   * 10 par heure est large pour un achat humain, et ferme la porte à
   * l'ouverture en boucle de sessions de paiement.
   */
  purchase: { limit: 10, windowSeconds: 3600 },
  /**
   * Envoi d'une facture par la plateforme agréée.
   *
   * Chaque dépôt est FACTURÉ à l'éditeur et, en production, réellement transmis
   * au client et à l'administration : un script qui boucle sur le bouton coûte
   * de l'argent et dépose de vraies pièces comptables. Par entreprise.
   *
   * 60 par heure laisse largement place à une série de relances de fin de mois
   * envoyées à la main, et ferme la porte à la boucle.
   */
  facturationEnvoi: { limit: 60, windowSeconds: 3600 },
  /**
   * Relève manuelle (« Synchroniser maintenant »).
   *
   * La passe tourne seule toutes les cinq minutes : le bouton n'est là que pour
   * ne pas attendre. Le brider évite qu'un clic répété n'occupe la plateforme
   * et la file de travail pour rien.
   */
  facturationSynchro: { limit: 20, windowSeconds: 600 },
  /**
   * Ranger des messages dans un onglet, retirer une règle de tri.
   *
   * Chaque geste peut déclencher, DERRIÈRE la réponse, jusqu'à deux cents
   * écritures chez Frappe par expéditeur (le reclassement de ses autres
   * messages). Le serveur Frappe est partagé par toutes les entreprises : un
   * salarié qui boucle sur le bouton ralentirait les clients des autres. Par
   * personne — vingt gestes par minute, c'est déjà plus qu'une main ne fait.
   */
  mailTri: { limit: 20, windowSeconds: 60 },
  /**
   * Relever ses boîtes à la demande (« Actualiser » dans NØDE Mail).
   *
   * ⚠️  L'appel le plus cher du module : il ouvre une vraie connexion IMAP chez
   *     l'hébergeur du client et occupe un ouvrier web de Frappe pendant
   *     quelques secondes. Et au-delà de CINQ échecs consécutifs, Frappe met la
   *     boîte entrante hors service — une page qui bouclerait sur cette route
   *     pendant une panne de l'hébergeur couperait donc la messagerie de la
   *     personne, sans que personne ne l'ait voulu.
   *
   *     Douze par tranche de cinq minutes : une main qui clique ne s'en aperçoit
   *     pas, une boucle s'y arrête tout de suite.
   */
  mailReleve: { limit: 12, windowSeconds: 300 },
  /**
   * Demande de réinitialisation de mot de passe.
   *
   * Route NON authentifiée qui déclenche un envoi d'e-mail : deux raisons de la
   * brider. Par IP, contre le balayage d'adresses ; et par adresse, pour qu'un
   * envoi en boucle n'inonde pas la boîte d'une personne dont on connaîtrait
   * l'adresse — un harcèlement bon marché, et une adresse expéditrice vite
   * classée en indésirable.
   *
   * 5 par heure : trois fois plus qu'il n'en faut à quelqu'un qui n'a pas reçu
   * le premier message, et sans intérêt pour un script.
   */
  passwordForgot: { limit: 5, windowSeconds: 3600 },
  /**
   * Consommation d'un lien de réinitialisation.
   *
   * Le jeton fait 256 bits : on ne le devine pas. Ce seau protège d'autre
   * chose — un client qui martèlerait la route avec des jetons au hasard
   * chargerait la base d'autant de requêtes.
   */
  passwordReset: { limit: 20, windowSeconds: 600 },
  /**
   * Code de vérification d'adresse, à l'inscription.
   *
   * Envoi ET vérification partagent ce seau : un script qui alterne les deux
   * consommerait sinon deux quotas au lieu d'un. 10 par heure laisse la place à
   * deux renvois et quelques fautes de frappe, et ferme la porte au reste.
   */
  emailCode: { limit: 10, windowSeconds: 3600 },
  /**
   * Télémétrie du tunnel d'inscription.
   *
   * Un visiteur légitime émet une dizaine d'appels sur son parcours. Cette
   * bride ne protège pas des données : elle empêche un script de gonfler les
   * chiffres sur lesquels on décidera quoi corriger.
   */
  telemetrie: { limit: 60, windowSeconds: 3600 },
  /**
   * Comptage de fréquentation des pages publiques.
   *
   * Plus large que `telemetrie`, et délibérément : ici, atteindre la bride ne
   * protège rien, elle SOUS-COMPTE. Or beaucoup de visiteurs partagent une même
   * adresse — un bureau derrière un routeur, un opérateur mobile. Les brider à
   * soixante fausserait le seul chiffre que ce compteur existe pour donner.
   *
   * Le risque inverse est faible : l'écriture est un simple incrément, et la
   * liste fermée des chemins interdit de faire grossir la table à volonté.
   */
  audience: { limit: 600, windowSeconds: 3600 },
  /** Webhook Stripe : garde-fou contre un rejeu massif. */
  webhook: { limit: 300, windowSeconds: 60 },
  /**
   * Lecture d'un lien d'agenda, par personne.
   *
   * Un agenda relit de lui-même : toutes les cinq minutes au plus pour une
   * application d'Apple, quelques fois par jour pour Google. Un téléphone, un
   * ordinateur et un agenda en ligne ensemble restent sous cinquante lectures
   * par heure. Au-delà, ce n'est plus un agenda — et chaque lecture coûte trois
   * requêtes au Frappe que tous les clients se partagent.
   */
  agenda: { limit: 120, windowSeconds: 3600 },
  /**
   * Réglage des connecteurs, par personne.
   *
   * Chaque enregistrement et chaque essai ENVOIE un message chez un tiers
   * (Slack, Discord, l'outil du client). Sans frein, le bouton « Envoyer un
   * essai » ferait de nous un moyen d'inonder un salon.
   */
  connecteurs: { limit: 30, windowSeconds: 600 },
  /**
   * Lecture des rendez-vous de la personne, à l'ouverture de son accueil.
   *
   * Chaque lecture est un appel chez Google ou chez Microsoft, compté sur le
   * quota de NOTRE application — celui dont dépendent les agendas de tous les
   * clients. Trente par minute, c'est un accueil rechargé toutes les deux
   * secondes : personne ne fait cela à la main.
   *
   * ⚠️  La route qui s'en sert ne répond JAMAIS 429 : elle est appelée à chaque
   *     ouverture de l'accueil, et vingt réponses 429 en cinq minutes font
   *     bannir l'adresse par le pare-feu du serveur — toute l'entreprise, si
   *     elle sort par la même. Au-delà de la borne, elle répond « patientez ».
   */
  rendezvous: { limit: 30, windowSeconds: 60 },
  /**
   * Rendez-vous enregistrés dans NØDE OS (ajout, retrait), par personne.
   *
   * Chaque geste relance le miroir de son agenda chez Google ou Microsoft. Un
   * clic par rendez-vous : soixante en dix minutes, personne n'en fait autant
   * à la main.
   */
  rendezVousEcriture: { limit: 60, windowSeconds: 600 },
  // Le planning d'équipe : un Dirigeant qui glisse des créneaux à la souris en pose
  // beaucoup en peu de temps ; au-delà, c'est une boucle.
  planningEcriture: { limit: 300, windowSeconds: 600 },
  /**
   * Parcours de son stockage par la personne, sur l'écran où elle coche les
   * dossiers ouverts à son assistant.
   *
   * Chaque dossier déplié est un appel chez Google ou chez Microsoft, compté
   * sur le quota de NOTRE application.
   *
   * ⚠️  La route qui s'en sert ne répond JAMAIS 429, pour la même raison que
   *     celle des rendez-vous : déplier vingt dossiers d'affilée ne doit pas
   *     faire bannir l'adresse de toute une entreprise. Au-delà, « patientez ».
   */
  dossiersParcours: { limit: 60, windowSeconds: 60 },
  /**
   * Fichiers que l'assistant lit dans les dossiers d'une personne, par jour.
   *
   * Chaque lecture télécharge un fichier chez nous et en envoie le texte au
   * modèle. Quatre-vingts par jour, c'est un usage soutenu ; au-delà, c'est une
   * boucle. Le refus est dit par l'outil, dans la conversation — jamais un 429.
   */
  dossiersLecture: { limit: 80, windowSeconds: 86400 },
  /**
   * Tranches de PDF envoyées au service de lecture, par personne et par jour.
   *
   * La seule lecture qui se paie À L'UNITÉ : six pages au plus par tranche,
   * chacune facturée (`lib/dossiers/lecture.ts`). C'est NOTRE facture, et
   * aucun crédit ne la borne : ce frein-ci le fait.
   */
  dossiersPdf: { limit: 20, windowSeconds: 86400 },
  /**
   * PDF et images joints à une question de la conversation IA, par personne
   * et par jour.
   *
   * Même raison que `dossiersPdf` : chacun passe par le service de lecture,
   * qui se paie à la page (six au plus par PDF), et le prix de la question ne
   * bouge pas. Un fichier texte, Word ou Excel ne compte pas : il est lu ici,
   * sans rien payer.
   */
  conversationLecture: { limit: 30, windowSeconds: 86400 },
  /**
   * Documents d'entreprise déposés, par personne et par jour.
   *
   * Le quota mensuel de pages borne ce que coûte la lecture ; ce frein-ci
   * borne un dépôt en boucle par script — chaque dépôt écrit un original
   * jusqu'à 20 Mo sur le volume.
   */
  documentsDepot: { limit: 200, windowSeconds: 86400 },
  /**
   * Signatures refusées sur l'adresse de réception de WhatsApp, par adresse IP.
   *
   * ⚠️  Ce frein ne compte QUE les appels dont la signature ne vaut pas, et la
   *     route ne répond JAMAIS 429 — à personne. Meta envoie par rafales, depuis
   *     peu d'adresses ; si notre secret d'application était mal saisi, chacun
   *     de ses appels serait « faux », le frein se remplirait, et une réponse
   *     429 ferait bannir ses adresses par le pare-feu pour des heures. Le
   *     secret corrigé, nous ne recevrions toujours aucun « STOP ».
   *
   *     Au-delà de la limite, l'adresse reçoit donc un 403, AVANT que son corps
   *     soit lu (`rateLimitExceeded`) : c'est notre processeur qu'on protège,
   *     pas le pare-feu qu'on déclenche.
   */
  whatsappSignature: { limit: 20, windowSeconds: 300 },
  /**
   * Codes d'invitation essayés par un même téléphone.
   *
   * C'est ce qui borne la recherche d'un code au hasard : dix essais par heure,
   * contre mille milliards de codes possibles qui ne valent qu'un quart d'heure.
   */
  whatsappCode: { limit: 10, windowSeconds: 3600 },
  /**
   * Réponses faites à un même téléphone, hors accueil.
   *
   * Le numéro de NØDE OS est public : n'importe qui peut lui écrire cent fois.
   * Répondre cent fois « personne ne lit ce numéro » n'aiderait personne.
   */
  whatsappReponse: { limit: 5, windowSeconds: 86400 },
  /** Les mêmes réponses, tous téléphones confondus : ce que coûterait, au pire, une journée d'importuns. */
  whatsappReponses: { limit: 300, windowSeconds: 86400 },
  /**
   * Appels qui interrogent le service de géocodage de l'IGN, par entreprise.
   *
   * Un appel y envoie au plus vingt-quatre adresses NOUVELLES ; ce qui est
   * déjà connu ne compte pas. Situer cinq cents pistes la première fois en
   * demande une vingtaine ; ensuite, quelques-uns par jour. Le service public
   * admet cinquante requêtes par seconde et par adresse IP — la nôtre est
   * partagée par tous nos clients : rester très en dessous est une politesse
   * autant qu'une prudence.
   *
   * ⚠️  Jamais de 429 sur cette bride : la route rend « reportée » (voir
   *     `/api/crm/positions`).
   */
  geocodage: { limit: 120, windowSeconds: 600 },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitName = keyof typeof RATE_LIMITS;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Secondes avant réouverture de la fenêtre. */
  retryAfter: number;
}

/**
 * Adresse de l'appelant, telle que vue derrière Caddy.
 *
 * ⚠️  `X-Forwarded-For` est falsifiable par le client. Ici, Caddy réécrit
 *     l'en-tête et il est le seul point d'entrée public : la valeur de gauche est
 *     donc celle qu'il a observée. Si un jour un autre proxy est placé devant,
 *     ce calcul devra être revu — sinon le rate limit se contourne en forgeant
 *     l'en-tête.
 */
export function callerIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * Consomme un jeton. Renvoie `allowed: false` quand la limite est atteinte.
 *
 * En cas d'indisponibilité de la base, on LAISSE PASSER : un rate limiter cassé
 * ne doit pas fermer le service. Le compromis est assumé et tracé — c'est
 * l'inverse du choix fait pour l'authentification, où l'échec doit bloquer.
 */
export async function consumeRateLimit(
  name: RateLimitName,
  identifier: string,
): Promise<RateLimitResult> {
  const rule = RATE_LIMITS[name];
  const bucket = `${name}:${identifier}`;

  try {
    return await withoutTenant(async (tx) => {
      // La fenêtre est calculée par PostgreSQL (`to_timestamp(floor(...))`) et non
      // par Node : les instances partagent ainsi exactement les mêmes bornes,
      // sans dépendre de l'horloge de chaque conteneur.
      const { rows } = await tx.query<{ hits: number; window_start: Date }>(
        `INSERT INTO rate_limits (bucket, window_start, hits)
         VALUES (
           $1,
           to_timestamp(floor(extract(epoch FROM now()) / $2) * $2),
           1
         )
         ON CONFLICT (bucket, window_start)
           DO UPDATE SET hits = rate_limits.hits + 1
         RETURNING hits, window_start`,
        [bucket, rule.windowSeconds],
      );

      const { hits, window_start } = rows[0];
      const windowEnd = window_start.getTime() + rule.windowSeconds * 1000;
      const retryAfter = Math.max(1, Math.ceil((windowEnd - Date.now()) / 1000));

      return {
        allowed: hits <= rule.limit,
        remaining: Math.max(0, rule.limit - hits),
        retryAfter,
      };
    });
  } catch (err) {
    console.error(`[rate-limit] échec sur ${bucket}, appel laissé passer`, err);
    return { allowed: true, remaining: rule.limit, retryAfter: 0 };
  }
}

/**
 * La limite est-elle DÉJÀ dépassée ? — lu sans rien consommer.
 *
 * Pour les routes qui ne doivent répondre 429 à personne, et qui veulent
 * pourtant cesser d'écouter une adresse qui abuse : elles regardent ici avant
 * de travailler, et consomment (`consumeRateLimit`) seulement sur ce qu'elles
 * tiennent pour un abus. Voir `app/api/whatsapp/webhook`.
 *
 * Comme `consumeRateLimit`, une base indisponible laisse passer.
 */
export async function rateLimitExceeded(name: RateLimitName, identifier: string): Promise<boolean> {
  const rule = RATE_LIMITS[name];
  try {
    return await withoutTenant(async (tx) => {
      const { rows } = await tx.query<{ hits: number }>(
        `SELECT hits FROM rate_limits
          WHERE bucket = $1 AND window_start = to_timestamp(floor(extract(epoch FROM now()) / $2) * $2)`,
        [`${name}:${identifier}`, rule.windowSeconds],
      );
      return (rows[0]?.hits ?? 0) >= rule.limit;
    });
  } catch (err) {
    console.error(`[rate-limit] lecture impossible sur ${name}:${identifier}, appel laissé passer`, err);
    return false;
  }
}

/** Réponse 429 normalisée, avec `Retry-After`. */
export function tooManyRequests(result: RateLimitResult): NextResponse {
  return NextResponse.json(
    {
      error: "rate_limited",
      message: `Trop de requêtes. Réessayez dans ${result.retryAfter} seconde(s).`,
    },
    { status: 429, headers: { "Retry-After": String(result.retryAfter) } },
  );
}

/**
 * Garde prête à l'emploi : consomme un jeton et renvoie la réponse 429 s'il faut.
 *
 *   const limited = await enforceRateLimit("ai", session.tenantId);
 *   if (limited) return limited;
 */
export async function enforceRateLimit(
  name: RateLimitName,
  identifier: string,
): Promise<NextResponse | null> {
  const result = await consumeRateLimit(name, identifier);
  return result.allowed ? null : tooManyRequests(result);
}

/**
 * Purge les fenêtres expirées. Appelée opportunément par le worker de fond :
 * sans cela la table croît indéfiniment.
 */
export async function pruneRateLimits(): Promise<number> {
  const longestWindow = Math.max(
    ...Object.values(RATE_LIMITS).map((r) => r.windowSeconds),
  );
  return withoutTenant(async (tx) => {
    const { rowCount } = await tx.query(
      "DELETE FROM rate_limits WHERE window_start < now() - ($1 || ' seconds')::interval",
      [longestWindow * 2],
    );
    return rowCount;
  });
}
