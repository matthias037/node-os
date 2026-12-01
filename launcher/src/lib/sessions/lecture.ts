import { MODELES_SESSION, type ChampRapport, type TypeSession } from "@/config/sessions";

/**
 * Ce que l'ÉCRAN fait d'un compte-rendu enregistré — sans rien demander à
 * personne.
 *
 * PUR, et sans dépendance serveur : la fiche est un composant du navigateur.
 * Rien ici ne réécrit le rapport en base ; tout se calcule à l'affichage, sur
 * ce que l'analyse a rendu et ce que la personne a saisi depuis.
 */

/** Un intervenant de la séance : l'identifiant du transcripteur, et le nom qu'on lui a donné. */
export interface LocuteurNomme {
  id: string;
  nom?: string | null;
}

/**
 * Le nom sous lequel un intervenant se LIT.
 *
 * « speaker_2 » est l'identifiant que rend le transcripteur : c'est ce que le
 * compte-rendu porte tant que personne n'a nommé les voix, et personne ne relit
 * un compte-rendu écrit comme cela. Nommé, il prend son nom ; sinon il devient
 * « Intervenant 2 » — le même numéro, pour que le formulaire des participants,
 * la transcription et le compte-rendu parlent de la même personne.
 */
export function nomDuLocuteur(id: string, locuteurs: readonly LocuteurNomme[] = []): string {
  const nom = locuteurs.find((l) => l.id === id)?.nom?.trim();
  if (nom) return nom;
  const numero = /^speaker[_\s-]?(\d+)$/i.exec(id.trim());
  return numero ? `Intervenant ${Number(numero[1])}` : id;
}

const echapper = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Un texte du compte-rendu, avec les intervenants sous leur nom.
 *
 * ── Pourquoi à l'affichage, et pas par une nouvelle analyse ─────────────────
 *
 * L'analyse part toute seule dès l'envoi de l'enregistrement : le premier
 * compte-rendu est donc TOUJOURS écrit en « speaker_1 », puisque personne n'a
 * encore pu nommer qui que ce soit. L'écran disait « la prochaine analyse
 * emploiera ces noms » — il fallait payer deux crédits de plus pour lire
 * « Karim » à la place de « speaker_1 », alors que l'identifiant est le même
 * avant et après. Le nom se pose ici, tout de suite, et ne coûte rien.
 *
 * ⚠️  Seuls les IDENTIFIANTS sont remplacés — jamais un nom par un autre. Un
 *     compte-rendu analysé avec « Karim » garde « Karim » si la personne
 *     corrige ensuite en « Karim B. » : rien dans le texte ne dit où finit un
 *     nom, et le deviner renommerait un autre Karim.
 */
export function nommer(texte: string, locuteurs: readonly LocuteurNomme[] = []): string {
  if (!texte || !/speaker/i.test(texte)) return texte;
  let sortie = texte;
  // Les plus longs d'abord : « speaker_12 » ne doit pas être lu « speaker_1 » puis « 2 ».
  for (const l of [...locuteurs].sort((a, b) => b.id.length - a.id.length)) {
    if (!l.id) continue;
    sortie = sortie.replace(new RegExp(`(?<![\\p{L}\\d_])${echapper(l.id)}(?![\\p{L}\\d_])`, "giu"), nomDuLocuteur(l.id, locuteurs));
  }
  // Ce qu'il reste : le même intervenant écrit autrement par le modèle
  // (« Speaker 2 » pour « speaker_2 »), ou un identifiant que la séance ne
  // connaît pas. Le NUMÉRO désigne la personne, pas la façon de l'écrire.
  return sortie.replace(/(?<![\p{L}\d_])speaker[_\s-]?(\d+)(?![\p{L}\d_])/giu, (_, n: string) => {
    const connu = locuteurs.find((l) => Number(/^speaker[_\s-]?(\d+)$/i.exec(l.id.trim())?.[1] ?? Number.NaN) === Number(n));
    return connu ? nomDuLocuteur(connu.id, locuteurs) : `Intervenant ${Number(n)}`;
  });
}

/** Le compte-rendu entier, intervenants nommés. Rend un NOUVEL objet : l'original n'est pas touché. */
export function rapportNomme<T>(rapport: T, locuteurs: readonly LocuteurNomme[] = []): T {
  const passer = (v: unknown): unknown => {
    if (typeof v === "string") return nommer(v, locuteurs);
    if (Array.isArray(v)) return v.map(passer);
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, passer(x)]));
    }
    return v;
  };
  return passer(rapport) as T;
}

/**
 * Sous quelle FORME ce champ se montre, pour ce rapport-ci.
 *
 * Les comptes-rendus d'avant le 05/10/2026 portent leurs sujets en simple liste
 * de titres ; le registre les déclare désormais en blocs (un titre, une
 * synthèse). L'écran lit le registre : sans ce regard sur la donnée, un ancien
 * compte-rendu afficherait une colonne de tirets à la place de ses sujets.
 */
export function formeDuChamp(champ: ChampRapport, valeur: unknown): ChampRapport["forme"] {
  if (champ.forme === "blocs" && Array.isArray(valeur) && valeur.length > 0 && valeur.every((v) => typeof v === "string")) {
    return "liste";
  }
  return champ.forme;
}

/** Ce qu'une colonne affiche pour cette valeur : « tache » se lit « Tâche ». */
export function valeurLisible(colonne: { libelles?: Record<string, string>; defaut?: string }, valeur: unknown): string {
  const brut = typeof valeur === "string" ? valeur.trim() : "";
  // Un compte-rendu d'avant la colonne n'a pas de valeur : il vaut son défaut.
  const v = brut || colonne.defaut || "";
  return colonne.libelles?.[v] ?? v;
}

/** `754000` → « 12:34 » ; au-delà d'une heure, « 1:02:34 ». */
export function instantLisible(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

// ═══════════════════════════════════════════════════════════════════════════
// Le compte-rendu, en texte — pour l'envoyer
// ═══════════════════════════════════════════════════════════════════════════

/** Ce qui tient dans l'adresse qui ouvre la messagerie, avec de la marge. */
export const COURRIEL_MAX = 3_000;

const SUITE = "(…) La suite figure dans le compte-rendu complet.";

/**
 * Le compte-rendu en texte brut, prêt à partir par e-mail.
 *
 * ── Ce qui y figure, et ce qui n'y figure pas ───────────────────────────────
 *
 * Ce qu'on envoie aux participants est ce qui les ENGAGE : l'essentiel, les
 * décisions, qui fait quoi pour quand, ce qui reste ouvert. Les champs marqués
 * `horsCourriel` au registre — les sociétés évoquées et leur besoin, les points
 * de vigilance — sont des notes pour soi : un client présent à la réunion n'a
 * pas à recevoir ce qu'on a relevé de lui.
 *
 * ── Ce texte est écrit par le CODE ──────────────────────────────────────────
 *
 * Aucun modèle n'est rappelé : ce sont les lignes du compte-rendu, déjà
 * vérifiées, mises bout à bout. Le message ne peut donc rien dire que la page ne
 * dise.
 *
 * ⚠️  BORNÉ. Le brouillon voyage dans l'adresse qui ouvre la messagerie, et une
 *     adresse a une longueur limite : au-delà, le texte serait coupé au milieu
 *     d'un mot, sans un signe. La coupe se fait donc ICI, à une fin de ligne,
 *     et elle se dit.
 */
export function texteDuCompteRendu(params: {
  type: TypeSession;
  rapport: Record<string, unknown> | null;
  titre: string;
  /** La date de la séance, déjà mise en forme (« 5 octobre 2026 »). */
  date?: string | null;
  /** Qui signe : la personne qui ouvre le brouillon. */
  signataire?: string | null;
  limite?: number;
}): string {
  const modele = MODELES_SESSION[params.type];
  const rapport = params.rapport;
  if (!modele || !rapport) return "";

  const lignes: string[] = [];
  for (const champ of modele.champs) {
    if (champ.horsCourriel) continue;
    const corps = lignesDuChamp(champ, rapport[champ.cle]);
    if (corps.length === 0) continue;
    lignes.push("", champ.libelle.toLocaleUpperCase("fr-FR"), ...corps);
  }
  if (lignes.length === 0) return "";

  const tete = ["Bonjour,", "", `Voici le compte-rendu de « ${params.titre.trim()} »${params.date ? ` du ${params.date}` : ""}.`];
  const pied = ["", "Cordialement,", ...(params.signataire?.trim() ? [params.signataire.trim()] : [])];

  const limite = params.limite ?? COURRIEL_MAX;
  const fixe = [...tete, ...pied].join("\n").length + 1;
  const retenues: string[] = [];
  let taille = fixe;
  let coupe = false;
  for (const ligne of lignes) {
    // La place de la mention de coupe est réservée d'avance : elle doit tenir.
    if (taille + ligne.length + 1 > limite - SUITE.length - 2) {
      coupe = true;
      break;
    }
    retenues.push(ligne);
    taille += ligne.length + 1;
  }
  // Un intertitre resté seul en fin de texte n'annonce plus rien.
  while (retenues.length && (retenues.at(-1) === "" || estIntertitre(retenues.at(-1) ?? "", modele.champs))) retenues.pop();

  return [...tete, ...retenues, ...(coupe ? ["", SUITE] : []), ...pied].join("\n");
}

function estIntertitre(ligne: string, champs: readonly ChampRapport[]): boolean {
  return champs.some((c) => c.libelle.toLocaleUpperCase("fr-FR") === ligne);
}

/** Les lignes d'un champ : un paragraphe, des tirets, ou un tiret par bloc avec ses précisions. */
function lignesDuChamp(champ: ChampRapport, valeur: unknown): string[] {
  const forme = formeDuChamp(champ, valeur);
  if (forme === "texte") {
    const texte = typeof valeur === "string" ? valeur.trim() : "";
    return texte ? [texte] : [];
  }
  if (forme === "liste") {
    return (Array.isArray(valeur) ? valeur : [])
      .filter((v): v is string => typeof v === "string" && v.trim() !== "")
      .map((v) => `– ${v.trim()}`);
  }
  const colonnes = (champ.colonnes ?? []).filter((c) => !c.masquee);
  const [principale, ...autres] = colonnes;
  if (!principale) return [];
  return (Array.isArray(valeur) ? valeur : [])
    .filter((b): b is Record<string, unknown> => Boolean(b) && typeof b === "object")
    .flatMap((b) => {
      const intitule = String(b[principale.cle] ?? "").trim();
      if (!intitule) return [];
      const precisions = autres
        // Le classement d'une action (« Tâche », « Relance ») range l'écran ;
        // dans un message, il n'apprend rien à celui qui le reçoit.
        .filter((c) => !c.libelles)
        .map((c) => [c.libelle, String(b[c.cle] ?? "").trim()] as const)
        .filter(([, v]) => v !== "")
        .map(([libelle, v]) => `${libelle} : ${v}`);
      return [`– ${intitule}${precisions.length ? ` (${precisions.join(" ; ")})` : ""}`];
    });
}
