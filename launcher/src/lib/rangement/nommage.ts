import { natureParId, type NatureId } from "@/lib/rangement/natures";

/**
 * Le nom et l'emplacement d'un document rangé.
 *
 *   Factures / 2026 / ACC-SINV-2026-00012 - Dupont Charpente.pdf
 *
 * ── Pourquoi le numéro d'abord ──────────────────────────────────────────────
 *
 * Un dossier trié par nom suit alors l'ordre des numéros — donc, pour des
 * factures, l'ordre chronologique que la loi leur impose. Le nom du client
 * vient ensuite : c'est lui qu'on cherche à l'œil.
 *
 * ── Ce qu'un nom de fichier ne peut pas contenir ────────────────────────────
 *
 * OneDrive refuse `" * : < > ? / \ |`, les noms qui finissent par un point ou
 * une espace, et quelques noms réservés de Windows. Google Drive accepte tout,
 * mais le fichier finira un jour sur un poste Windows : la règle la plus
 * stricte vaut pour les deux.
 *
 * ⚠️  Le nom du client vient d'une FICHE, donc de ce qu'un tiers a pu écrire
 *     dans un formulaire ou un e-mail. Rien de ce qu'il contient ne doit
 *     pouvoir changer de dossier (`/`, `..`) ni se faire passer pour un autre
 *     type de fichier : l'extension est posée ICI, après nettoyage.
 */

// Tout ce qui n'est pas imprimable, puis ce que Windows et OneDrive refusent.
const INTERDITS = /[\u0000-\u001f\u007f"*:<>?/\\|]/g;
const RESERVES = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** Un morceau de nom, nettoyé : une seule ligne, sans caractère interdit, sans point ni espace aux bords. */
export function morceauPropre(texte: string, max: number): string {
  const net = texte
    .normalize("NFC")
    .replace(INTERDITS, " ")
    .replace(/\s+/g, " ")
    .trim()
    // Un nom ne commence ni ne finit par un point : « .. » remonterait d'un
    // dossier, et OneDrive refuse le point final.
    .replace(/^[.\s]+|[.\s]+$/g, "");
  const coupe = [...net].slice(0, max).join("").replace(/[.\s]+$/g, "");
  return RESERVES.test(coupe) ? `${coupe}_` : coupe;
}

export interface DocumentNomme {
  /** Le numéro du document chez Frappe (« ACC-SINV-2026-00012 »). */
  nom: string;
  /** Le client. */
  tiers: string | null;
  /** La date du document, AAAA-MM-JJ. */
  date: string | null;
}

/** « ACC-SINV-2026-00012 - Dupont Charpente.pdf » — ou le numéro seul, faute de client. */
export function nomDeFichier(d: DocumentNomme): string {
  const numero = morceauPropre(d.nom, 120) || "document";
  const tiers = d.tiers ? morceauPropre(d.tiers, 80) : "";
  return `${tiers ? `${numero} - ${tiers}` : numero}.pdf`;
}

/**
 * L'année du sous-dossier : celle de la date du document.
 *
 * ⚠️  Jamais l'année en cours en repli silencieux pour une date illisible :
 *     une facture de 2025 rangée en 2026 est un document qu'on ne retrouve pas.
 *     Sans date lisible, le document va dans « Sans date ».
 */
export function anneeDuDocument(date: string | null): string {
  const lue = /^(\d{4})-\d{2}-\d{2}/.exec(date ?? "")?.[1];
  return lue && Number(lue) >= 2000 && Number(lue) <= 2100 ? lue : "Sans date";
}

/** Les dossiers à traverser depuis la racine : « Factures », puis « 2026 ». */
export function cheminDeRangement(nature: NatureId, d: DocumentNomme): [string, string] {
  return [natureParId(nature)?.dossier ?? "Documents", anneeDuDocument(d.date)];
}
