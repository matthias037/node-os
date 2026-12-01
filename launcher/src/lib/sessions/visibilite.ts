import "server-only";

/**
 * Qui peut lire, modifier et supprimer une session — écrit une seule fois.
 *
 * ── Pourquoi ici, et pas dans une politique RLS ─────────────────────────────
 *
 * Le cloisonnement par ENTREPRISE est en RLS, et il doit y rester : c'est la
 * frontière opposable, celle qui protège un client d'un autre. Le filtre par
 * UTILISATEUR est d'une autre nature, et trois raisons l'excluent de la RLS :
 *
 *   1. `withTenant` ne pose que `app.current_tenant_id`. Une politique par
 *      utilisateur exigerait un second réglage de session — donc de changer la
 *      signature de la fonction que TOUTES les requêtes du launcher traversent.
 *      Un changement transversal pour un besoin local.
 *
 *   2. Il faudrait un troisième réglage portant « je suis Dirigeant », posé par
 *      le code applicatif. Si un chemin le pose mal, la politique s'OUVRE au
 *      lieu de se fermer. On déplacerait le risque sans le réduire.
 *
 *   3. La politique existante est `FOR ALL`. Une politique par utilisateur
 *      casserait le verrou de traitement, l'enregistrement de la transcription
 *      et du rapport, et le rôle `nodeos_worker`, qui n'a aucune notion
 *      d'utilisateur.
 *
 * Le prix de ce choix : le filtre doit être appliqué à CHAQUE requête. C'est
 * pourquoi il est écrit ici, en fragments réutilisables, et pourquoi le dépôt
 * n'expose plus aucune fonction qui interroge la table sans en prendre un.
 *
 * ⚠️  C'est une frontière de DONNÉES, contrairement au masquage d'écrans par le
 *     Dirigeant, qui n'est que de la cohérence. Une erreur ici expose l'entretien
 *     annuel d'un salarié à ses collègues.
 */

/** Ce qu'il faut savoir de l'appelant pour décider. */
export interface AccesSessions {
  userId: string;
  isManager: boolean;
}

/**
 * Le COFFRE : une session privée qu'une personne a enregistrée SUR ELLE-MÊME.
 *
 * C'est le seul cas où le Dirigeant ne lit pas. Un salarié qui enregistre son
 * propre entretien annuel détient une pièce qui peut lui servir de preuve dans
 * un contentieux prud'homal ; donner à l'employeur un accès silencieux à la
 * preuve de son adversaire ne se défend pas.
 *
 * Partout ailleurs — une réunion privée, l'entretien d'un salarié enregistré
 * par son manager — le Dirigeant lit : il est responsable de traitement, et ce
 * sont les documents de son entreprise.
 */
const COFFRE = `(s.visibilite = 'privee' AND s.sujet_user_id IS NOT NULL AND s.sujet_user_id = s.user_id)`;

/**
 * Fragment SQL de LECTURE, à coller dans un `WHERE`.
 *
 * @param n Numéro du paramètre positionnel qui portera l'identifiant.
 */
export function peutLire(acces: AccesSessions, n: number): string {
  if (acces.isManager) {
    // Le Dirigeant lit tout, SAUF le coffre.
    return `(NOT ${COFFRE} OR s.user_id = $${n})`;
  }
  // Un salarié : ce qui est partagé, ce qu'il a enregistré, ce qui parle de lui.
  return `(s.visibilite = 'entreprise' OR s.user_id = $${n} OR s.sujet_user_id = $${n})`;
}

/**
 * Fragment SQL d'ÉCRITURE — plus strict que la lecture.
 *
 * ⚠️  Le réflexe est de garder la lecture et de croire le travail fait. Sept
 *     fonctions du dépôt font leur propre `WHERE id = $1` : sans ce second
 *     prédicat, un salarié pouvait écraser l'audio d'une session privée, en
 *     renommer les intervenants ou en relancer l'analyse — donc débiter les
 *     crédits communs sur un document qu'il n'a pas le droit de lire.
 *
 * Lire une session partagée ne donne pas le droit de la modifier : seul son
 * auteur le peut, et le Dirigeant hors coffre.
 */
export function peutEcrire(acces: AccesSessions, n: number): string {
  return acces.isManager
    ? `(s.user_id = $${n} OR NOT ${COFFRE})`
    : `(s.user_id = $${n})`;
}

/**
 * Fragment SQL de SUPPRESSION.
 *
 * Le Dirigeant supprime TOUT, coffre compris : il est responsable de traitement
 * et doit pouvoir purger sur demande d'un salarié ou de la CNIL. Supprimer
 * n'est pas lire — il détruit sans avoir accès au contenu.
 *
 * ⚠️  LE FRAGMENT DOIT RÉFÉRENCER `$n`, MÊME QUAND LA RÉPONSE EST « TOUT ».
 *
 *     Il rendait `TRUE`. L'appelant, lui, passe toujours l'identifiant — c'est
 *     le contrat de ces fonctions. PostgreSQL compte les paramètres dans le
 *     TEXTE de la requête et refuse le lien quand il en reçoit un de plus :
 *
 *       ERROR: bind message supplies 2 parameters, but prepared statement
 *              requires 1
 *
 *     Vérifié en direct contre la base de production. La suppression échouait
 *     donc AVANT de rien tenter, pour les Dirigeants exclusivement — c'est-à-
 *     dire pour les seuls à qui elle est ouverte sans restriction. Les tests de
 *     type ne voient rien : la requête est une chaîne, et l'erreur est côté
 *     serveur.
 *
 *     `$n::text IS NOT NULL` est toujours vrai pour un identifiant d'appelant,
 *     et garde le paramètre référencé. Ne pas « simplifier » en `TRUE`.
 *
 * ⚠️  LE TRANSTYPAGE `::text` EST OBLIGATOIRE. Sans lui, `$n IS NOT NULL` ne
 *     donne à PostgreSQL aucun indice sur le type attendu, et la préparation
 *     échoue à son tour :
 *
 *       ERROR: could not determine data type of parameter $2
 *
 *     Vérifié en direct, après avoir cru la première correction suffisante.
 *     `::text` plutôt que `::uuid` : il ne peut jamais lever, quelle que soit
 *     la valeur reçue.
 */
export function peutSupprimer(acces: AccesSessions, n: number): string {
  return acces.isManager ? `($${n}::text IS NOT NULL)` : `(s.user_id = $${n})`;
}

/**
 * Visibilité à appliquer à une session qu'on crée.
 *
 * Le Dirigeant fixe un défaut PAR TYPE et peut l'imposer ; le créateur choisit
 * dans ces bornes. Quand le réglage est imposé, le choix du créateur est ignoré
 * — et l'écran le lui montre plutôt que de le laisser croire qu'il décide.
 */
export function visibiliteRetenue(params: {
  souhaitee: "privee" | "entreprise" | null;
  defautDuType: "privee" | "entreprise";
  imposee: boolean;
}): "privee" | "entreprise" {
  if (params.imposee || !params.souhaitee) return params.defautDuType;
  return params.souhaitee;
}
