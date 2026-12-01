/**
 * Ce qu'une personne lit quand un outil échoue.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LE DÉFAUT CORRIGÉ
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le fil affichait le message d'exception tel quel :
 *
 *     Lire la liste des « Customer » — Frappe a répondu 417 —
 *     frappe.exceptions.DataError: Champ non autorisé dans la requête: email
 *
 * Trois choses y sont fausses pour un dirigeant de PME. Un code HTTP ne lui dit
 * rien. Un nom de classe Python non plus. Et surtout, cette ligne rouge décrit
 * un incident que l'agent a RÉPARÉ tout seul au tour suivant — il a lu la
 * structure du document, puis relancé sa requête — mais elle reste à l'écran
 * comme un échec définitif. Le travail a réussi ; la trace dit le contraire.
 *
 * ⚠️  CE MODULE NE TOUCHE QUE L'AFFICHAGE. Le message BRUT continue de partir au
 *     modèle (`outilResultat.erreur`, relu par `versMessages`), et c'est
 *     essentiel : « Champ non autorisé dans la requête: email » est exactement
 *     ce qui lui permet de se corriger. Adoucir ce qu'il reçoit le priverait de
 *     l'information et ferait échouer un travail qui aboutit aujourd'hui.
 *
 * Pur, sans dépendance : le même texte est produit côté serveur pendant le flux
 * et côté navigateur à la relecture d'une conversation.
 */

/** L'enveloppe posée par `frappe-writer` : « Frappe a répondu 417 — … ». */
// `[\s\S]` plutôt que le drapeau `s` : la cible de compilation du dépôt est
// antérieure à es2018, qui l'a introduit.
const ENVELOPPE_FRAPPE = /^Frappe a répondu (\d{3})(?:\s*—\s*([\s\S]*))?$/;

/** « frappe.exceptions.DataError: », « pymysql.err.OperationalError: »… */
const CLASSE_EXCEPTION = /^[a-z_][\w.]*\.(?:[A-Z]\w*Error|[A-Z]\w*Exception)\s*:\s*/;

/** Une trace Python complète : on ne garde que sa dernière ligne utile. */
const LIGNE_TRACE = /^\s*(?:File "|Traceback|\s{2,}at\s)/;

/**
 * Le détail débarrassé de sa plomberie.
 *
 * Rend une chaîne vide quand il ne reste rien de présentable — l'appelant
 * choisit alors une phrase générique plutôt que d'afficher un résidu.
 */
function detailNettoye(brut: string): string {
  const lignes = brut
    .split("\n")
    .filter((l) => l.trim() && !LIGNE_TRACE.test(l))
    .map((l) => l.trim());

  // La dernière ligne d'une trace Python porte le message ; sur un message
  // d'une seule ligne, c'est la même chose.
  let detail = lignes[lignes.length - 1] ?? "";
  detail = detail.replace(CLASSE_EXCEPTION, "").trim();

  // Frappe encadre parfois son message de balises HTML légères.
  detail = detail.replace(/<[^>]+>/g, "").trim();

  // Un résidu purement technique ne vaut pas mieux que rien.
  if (!detail || /^[\w.]+$/.test(detail)) return "";
  return detail;
}

/** Met une majuscule et un point final, sans toucher au reste. */
function phrase(texte: string): string {
  const t = texte.trim();
  if (!t) return t;
  const majuscule = t.charAt(0).toUpperCase() + t.slice(1);
  return /[.!?…]$/.test(majuscule) ? majuscule : `${majuscule}.`;
}

/**
 * Une requête que la BASE a refusée telle qu'elle était écrite.
 *
 * ── Pourquoi la distinguer d'une panne ─────────────────────────────────────
 *
 * Relevé le 14/10/2026 dans une vraie conversation : « les pistes sans adresse
 * e-mail » est parti avec un filtre que la base ne sait pas lire. Frappe a
 * répondu 500 — une erreur de SYNTAXE SQL, pas une panne —, l'écran a dit
 * « l'opération peut être relancée », et le modèle l'a relancée deux fois à
 * l'identique : trois tours facturés, la même erreur, rien rendu.
 *
 * Une erreur de syntaxe ou une colonne inconnue ne passe pas en réessayant :
 * il faut changer la requête. Le modèle le lit avec l'erreur (`boucle.ts`),
 * et l'écran ne promet plus qu'une relance suffira.
 */
export function requeteMalFormee(brut: string): boolean {
  return (
    /^Frappe a répondu 5\d\d\b/.test((brut ?? "").trim()) &&
    /ProgrammingError|SQL syntax|Unknown column|OperationalError:\s*\(1054/i.test(brut)
  );
}

/** Ce que le modèle lit sous une requête mal formée. */
export const CONSEIL_REQUETE_MAL_FORMEE =
  "CE N'EST PAS UNE PANNE : la base a refusé la requête telle qu'elle était écrite, et la relancer à " +
  "l'identique rendra la même erreur. Change-la — retire ou simplifie le filtre en cause (pour un champ " +
  'vide : ["is","not set"] ; rempli : ["is","set"]) — ou dis à la personne que cette recherche n\'a pas abouti.';

/**
 * Le motif d'échec, tel qu'il s'affiche dans le fil.
 *
 * Les messages qui ne viennent pas de Frappe (refus de portée, plafonds) sont
 * déjà écrits pour un humain : ils traversent inchangés.
 */
export function motifLisible(brut: string): string {
  const texte = (brut ?? "").trim();
  if (!texte) return "L'opération n'a pas abouti.";

  const enveloppe = ENVELOPPE_FRAPPE.exec(texte);
  if (!enveloppe) {
    // Déjà rédigé pour une personne — on ne le réécrit pas, on le ponctue.
    return phrase(texte);
  }

  const code = Number(enveloppe[1]);
  const detail = detailNettoye(enveloppe[2] ?? "");

  // ── Les cas où le code porte plus de sens que le détail ───────────────────
  //
  // Un 403 dit une chose simple et actionnable ; le texte de Frappe qui
  // l'accompagne est un rappel de règle interne qui n'aide personne.
  if (code === 403) {
    return "Vous n'avez pas accès à cette information.";
  }
  if (code === 404) {
    return detail ? phrase(detail) : "Ce document n'existe pas.";
  }
  if (code >= 500 && requeteMalFormee(texte)) {
    return "Cette recherche n'a pas pu être faite telle qu'elle était écrite.";
  }
  if (code >= 500) {
    return "Le service a renvoyé une erreur ; l'opération peut être relancée.";
  }
  if (code === 429) {
    return "Trop de demandes d'affilée ; l'opération peut être relancée.";
  }

  // 400, 409, 417… : le détail de Frappe est en français et dit ce qui cloche.
  return detail ? phrase(detail) : "L'opération a été refusée.";
}
