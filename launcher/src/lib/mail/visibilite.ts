import "server-only";

/**
 * Qui relève quelle boîte — écrit une seule fois, comme pour les sessions.
 *
 * ── Pourquoi ce fichier ressemble à `lib/sessions/visibilite.ts` ────────────
 *
 * Même raison, et le même prix : le cloisonnement par ENTREPRISE est en RLS et
 * doit y rester ; le filtre par UTILISATEUR est applicatif, donc il doit être
 * recollé à CHAQUE requête. Le regrouper ici est ce qui permet de vérifier
 * qu'aucune requête ne l'oublie — il suffit de chercher qui n'importe pas ce
 * module.
 *
 * ── Et pourquoi la règle, elle, est DIFFÉRENTE ──────────────────────────────
 *
 * Pour les sessions, le Dirigeant lit tout sauf le coffre. Ici, il ne lit
 * aucune boîte personnelle dont il n'est pas propriétaire.
 *
 * Un compte-rendu de réunion est un document de gestion, produit exprès, dont
 * chacun sait qu'il sera lu. Une boîte mail est un flux continu qui charrie
 * aussi de la correspondance personnelle — et la jurisprudence française
 * (Cass. soc., 2 oct. 2001, Nikon) protège les messages identifiés comme tels.
 * Un accès patronal silencieux à une boîte entière ne se défend pas.
 *
 * ⚠️  CE N'EST PAS UNE FRONTIÈRE OPPOSABLE, et il faut le dire là où le code
 *     se lit. Le Dirigeant porte `System Manager` sur son site Frappe : il peut
 *     interroger n'importe quelle `Communication` par l'API. Ce module décide
 *     de ce que NØDE MAIL affiche, pas de ce que le site autorise.
 *
 *     C'est la même nature que le masquage d'écrans : de la cohérence, pas de
 *     la sécurité. La différence avec `lib/sessions/visibilite.ts`, qui protège
 *     de vraies données en base, est réelle — d'où cet avertissement, pour que
 *     personne ne recopie l'un en croyant obtenir l'autre.
 */

/** Ce qu'il faut savoir de l'appelant pour décider. */
export interface AccesMail {
  userId: string;
  isManager: boolean;
}

/**
 * Fragment SQL de LECTURE d'une boîte, à coller dans un `WHERE`.
 *
 * L'alias `b` désigne `mail_boites`. La sous-requête sur les membres est
 * volontairement corrélée plutôt qu'une jointure : une jointure sur une table
 * de membres multiplierait les lignes de boîtes, et un `DISTINCT` posé après
 * coup finirait par masquer l'erreur au lieu de l'empêcher.
 *
 * @param n Numéro du paramètre positionnel qui portera l'identifiant.
 */
export function peutRelever(acces: AccesMail, n: number): string {
  return `(
    b.proprietaire = $${n}
    OR EXISTS (SELECT 1 FROM mail_boite_membres m
                WHERE m.boite_id = b.id AND m.user_id = $${n})
  )`;
}

/**
 * Fragment SQL des boîtes depuis lesquelles on peut ÉCRIRE.
 *
 * ⚠️  Plus strict que la lecture, et pas par symétrie décorative : envoyer
 *     depuis `compta@` engage l'entreprise sous une adresse qui n'est celle de
 *     personne. Un stagiaire qui doit dépouiller la boîte n'a pas à pouvoir y
 *     répondre au nom de la société.
 *
 * Le propriétaire d'une boîte personnelle envoie toujours depuis la sienne :
 * lui refuser reviendrait à déclarer une adresse d'où son titulaire ne peut
 * pas écrire.
 */
export function peutEnvoyerDepuis(acces: AccesMail, n: number): string {
  return `(
    b.sortant
    AND (
      b.proprietaire = $${n}
      OR EXISTS (SELECT 1 FROM mail_boite_membres m
                  WHERE m.boite_id = b.id AND m.user_id = $${n} AND m.peut_envoyer)
    )
  )`;
}

/**
 * Fragment SQL d'ADMINISTRATION : déclarer, modifier, supprimer une boîte.
 *
 * Le Dirigeant administre tout, y compris les boîtes personnelles de ses
 * salariés — il paie les adresses, et un départ doit pouvoir se solder par la
 * suppression de la boîte. Administrer n'est pas lire : supprimer une boîte ne
 * donne pas accès à son contenu, exactement comme il supprime une session du
 * coffre sans pouvoir l'écouter.
 *
 * Un salarié n'administre que sa propre boîte personnelle : il change son mot
 * de passe d'application quand son fournisseur le lui impose, sans ticket.
 *
 * ⚠️  `$n::text IS NOT NULL` et non `TRUE`, et les deux moitiés comptent.
 *
 *     Sans la RÉFÉRENCE au paramètre : les appelants le passent toujours,
 *     PostgreSQL les compte dans le texte de la requête, et refuse le lien —
 *     « bind message supplies 2 parameters, but prepared statement requires 1 ».
 *     Ce `TRUE` avait cassé la suppression des séances pour les seuls
 *     Dirigeants (cf. `lib/sessions/visibilite.ts`).
 *
 *     Sans le TRANSTYPAGE : PostgreSQL n'a plus aucun indice sur le type
 *     attendu et refuse de préparer — « could not determine data type of
 *     parameter $2 ». Les deux erreurs ont été constatées en direct, la seconde
 *     après avoir cru la première corrigée.
 */
export function peutAdministrer(acces: AccesMail, n: number): string {
  return acces.isManager
    ? `($${n}::text IS NOT NULL)`
    : `(b.portee = 'personnelle' AND b.proprietaire = $${n})`;
}
