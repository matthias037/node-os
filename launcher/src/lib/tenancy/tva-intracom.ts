/**
 * Numéro de TVA intracommunautaire français.
 *
 * ── Pourquoi le contrôler, alors qu'ERPNext l'accepte tel quel ──────────────
 *
 * ERPNext stocke `tax_id` comme du texte libre. Or ce numéro n'est pas un
 * champ d'information : c'est une clé dont trois choses dépendent chez nous.
 *
 *   • Le nom réglementaire du FEC est `<SIREN>FEC<AAAAMMJJ>.txt`, et le SIREN
 *     se lit dans ce numéro. Un numéro faux donne un fichier mal nommé, remis
 *     à l'administration.
 *   • Factur-X impose BT-31, le numéro du vendeur. Une facture électronique
 *     sans lui, ou avec un numéro invalide, est rejetée par les portails.
 *   • Il figure sur chaque facture papier, où il engage l'entreprise.
 *
 * Une saisie fautive ne se voit nulle part avant l'un de ces trois moments —
 * tous tardifs, tous coûteux.
 *
 * ── La clé se vérifie vraiment ──────────────────────────────────────────────
 *
 * Le numéro français s'écrit `FR` + une clé à deux caractères + les neuf
 * chiffres du SIREN. Quand la clé est numérique, elle vaut
 * `(12 + 3 × (SIREN mod 97)) mod 97` : une inversion de chiffres se détecte
 * donc, ce qu'un simple contrôle de longueur laisserait passer.
 *
 * ⚠️  Les clés alphabétiques (anciens numéros, entreprises étrangères
 *     immatriculées en France) ne suivent PAS cette formule. On vérifie alors
 *     la forme seulement, plutôt que de rejeter un numéro valide.
 */

export interface ControleTva {
  /** Numéro normalisé : majuscules, sans espaces ni points. */
  normalise: string;
  /** Les neuf chiffres du SIREN, si extractibles. */
  siren: string | null;
  /** Message d'erreur, ou `null` si le numéro est acceptable. */
  erreur: string | null;
}

/** Retire tout ce qui n'est ni lettre ni chiffre, et met en majuscules. */
export function normaliserTva(valeur: string): string {
  return valeur.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
}

export function controlerTvaFrancaise(valeur: string): ControleTva {
  const normalise = normaliserTva(valeur);

  // Champ vide : ce n'est pas une erreur de saisie. L'écran signale l'absence
  // ailleurs, avec ses conséquences ; refuser l'enregistrement empêcherait de
  // corriger le reste de la fiche.
  if (!normalise) return { normalise: "", siren: null, erreur: null };

  if (!normalise.startsWith("FR")) {
    // Numéro étranger : hors de notre compétence. On le laisse passer plutôt
    // que d'imposer un format français à une société qui n'en relève pas.
    return { normalise, siren: null, erreur: null };
  }

  if (normalise.length !== 13) {
    return {
      normalise,
      siren: null,
      erreur: `Un numéro français compte 13 caractères : FR, une clé de 2, puis les 9 chiffres du SIREN. Celui-ci en compte ${normalise.length}.`,
    };
  }

  const cle = normalise.slice(2, 4);
  const siren = normalise.slice(4);

  if (!/^\d{9}$/.test(siren)) {
    return {
      normalise,
      siren: null,
      erreur: "Les 9 derniers caractères doivent être le SIREN, en chiffres.",
    };
  }

  if (/^\d{2}$/.test(cle)) {
    // Un SIREN vaut au plus 999 999 999 : très en deçà de `MAX_SAFE_INTEGER`,
    // le calcul est donc exact en arithmétique flottante.
    const attendue = (12 + 3 * (Number(siren) % 97)) % 97;
    if (Number(cle) !== attendue) {
      return {
        normalise,
        siren,
        erreur: `La clé de contrôle ne correspond pas au SIREN ${siren} (attendue : ${String(attendue).padStart(2, "0")}). Vérifiez votre saisie.`,
      };
    }
  }

  return { normalise, siren, erreur: null };
}
