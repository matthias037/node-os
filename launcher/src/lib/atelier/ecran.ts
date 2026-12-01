import { ressourceParSlug } from "@/config/ressources";

/**
 * De l'adresse d'un écran à ce que l'assistant doit en savoir.
 *
 * ── Pourquoi le SERVEUR résout l'adresse ───────────────────────────────────
 *
 * Le panneau envoie l'adresse de l'écran — « /crm/pistes/CRM-LEAD-2026-00012 ».
 * Il n'envoie ni type de document ni libellé : ceux-là partiraient dans la
 * consigne donnée au modèle, et un champ de consigne écrit par le navigateur
 * est une porte d'injection — n'importe quel texte s'y glisserait comme une
 * instruction.
 *
 * Ici, l'adresse est rapprochée du REGISTRE des écrans. Ce qui en sort est
 * composé de valeurs que nous avons écrites (le type de document, son libellé)
 * et d'un identifiant de fiche borné et dépouillé de tout ce qui n'a rien à
 * faire dans un nom de document.
 *
 * ⚠️  PUR : aucune lecture. Savoir si la fiche existe, ou si la personne a le
 *     droit de la lire, reste l'affaire de l'outil qui la lira avec sa clé.
 */

export interface EcranResolu {
  /** L'adresse telle qu'elle a été reçue et contrôlée, requête comprise. */
  adresse: string;
  chemin: string;
  /** La fiche ouverte, s'il y en a une. */
  fiche?: { doctype: string; nom: string; libelle: string };
  /** L'écran de liste, sinon. */
  ecran?: string;
}

/** Les segments qui suivent un écran sans désigner une fiche. */
const PAS_UNE_FICHE = new Set(["nouveau", "nouvelle", "modifier", "tableau", "kanban", "calendrier"]);

/**
 * Un identifiant de fiche, tel qu'il peut figurer dans une consigne.
 *
 * Frappe nomme ses documents avec des lettres, des chiffres, des tirets, des
 * points, des espaces et quelques signes (« ACC-SINV-2026-00012 », « Dupont
 * SARL », « jean@exemple.fr »). Tout le reste — retour à la ligne, guillemet,
 * accolade — n'a rien à y faire, et c'est par là qu'une adresse forgée
 * écrirait dans la consigne.
 */
function nomDeFicheSur(brut: string): string | null {
  let nom: string;
  try {
    nom = decodeURIComponent(brut);
  } catch {
    return null;
  }
  nom = nom.trim();
  if (!nom || nom.length > 140) return null;
  if (!/^[\p{L}\p{N} .,_@&'’()+/#-]+$/u.test(nom)) return null;
  return nom;
}

export function ecranDepuisChemin(valeur: unknown): EcranResolu | undefined {
  if (typeof valeur !== "string") return undefined;
  const brut = valeur.trim();
  if (!brut.startsWith("/") || brut.startsWith("//") || brut.length > 600) return undefined;

  const [chemin, requete = ""] = brut.split("?");
  const segments = chemin.split("/").filter(Boolean);
  const [base, slug, troisieme] = segments;
  if (!base) return undefined;

  // La messagerie ouvre un message par `?message=<id>`, pas par un segment.
  if (base === "mail") {
    const id = new URLSearchParams(requete).get("message");
    const nom = id ? nomDeFicheSur(id) : null;
    return nom
      ? { adresse: brut, chemin, fiche: { doctype: "Communication", nom, libelle: "le message ouvert" } }
      : { adresse: brut, chemin, ecran: "Messagerie" };
  }

  // Une session s'ouvre par son identifiant, qui n'est pas un slug de registre.
  if (base === "sessions") {
    const nom = slug ? nomDeFicheSur(slug) : null;
    return nom && !PAS_UNE_FICHE.has(nom)
      ? { adresse: brut, chemin, fiche: { doctype: "Session IA", nom, libelle: "la session ouverte" } }
      : { adresse: brut, chemin, ecran: "Sessions IA" };
  }

  if (!slug) return { adresse: brut, chemin };
  const ressource = ressourceParSlug(slug);
  if (!ressource || ressource.base !== base) return { adresse: brut, chemin };

  if (troisieme && !PAS_UNE_FICHE.has(troisieme)) {
    const nom = nomDeFicheSur(troisieme);
    if (nom) {
      return {
        adresse: brut,
        chemin,
        fiche: { doctype: ressource.doctype, nom, libelle: `${ressource.libelleSingulier} « ${nom} »` },
      };
    }
  }
  return { adresse: brut, chemin, ecran: ressource.libelle };
}
