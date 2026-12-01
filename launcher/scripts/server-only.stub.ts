/**
 * Remplaçant de `server-only` pour les scripts hors Next.
 *
 * `server-only` n'est pas un paquet installé : Next l'alias en interne, et son
 * seul rôle est de faire ÉCHOUER la construction si un module qui manipule des
 * secrets se retrouve dans le paquet du navigateur. Hors de Next, l'import ne
 * se résout donc pas du tout.
 *
 * Ce fichier vide rétablit la résolution pour `scripts/`, sans rien changer à
 * la garde côté application : elle continue de s'appliquer partout ailleurs.
 */
export {};
