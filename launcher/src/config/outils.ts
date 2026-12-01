/**
 * Les outils gratuits : `/outils` (20/10/2026).
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CETTE SECTION EXISTE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Demande de l'éditeur, 20/10/2026, après l'étude « Faire connaître NØDE OS » :
 * des outils qu'un dirigeant trouve en cherchant, utilise sans compte, et qui
 * lui font découvrir le logiciel. Obat et Digitiz se placent ainsi sur
 * « modèle de devis » ; aucun concurrent observé ne propose de vérificateur
 * des mentions de la facture électronique.
 *
 * ── Les règles des guides s'appliquent ──────────────────────────────────────
 *
 *   • aucune règle de droit écrite de mémoire : chaque module (`lib/outils/`)
 *     cite ses textes en tête ;
 *   • un outil ORIENTE, il ne certifie rien : aucune promesse de conformité,
 *     aucun taux « garanti » (testé) ;
 *   • jamais « agréé » ni « certifié » pour NØDE OS ;
 *   • aucune donnée saisie ne quitte le navigateur : les deux outils
 *     interactifs calculent sur place, sans appel au serveur.
 */

export interface Question {
  q: string;
  r: string;
}

export interface Outil {
  slug: string;
  /** Balise `title`. */
  titre: string;
  h1: string;
  /** Balise `meta description`, 160 caractères au plus (testé). */
  description: string;
  /** Une phrase, sur la tuile de `/outils` et sous le H1. */
  chapeau: string;
  /** Un mot pour la tuile. */
  badge: string;
  questions: Question[];
  maj: string;
}

export const OUTILS: Outil[] = [
  {
    slug: "verifier-facture",
    titre: "Vérifier sa facture : les mentions obligatoires et les 4 nouvelles de 2027",
    h1: "Votre facture est-elle prête pour 2027 ?",
    description:
      "Cochez ce qui figure sur vos factures : l'outil liste les mentions qui manquent, dont les quatre que la facture électronique ajoute. Gratuit, sans compte.",
    chapeau:
      "Cochez ce qui figure sur vos factures aujourd'hui : l'outil vous dit ce qui manque, et ce qui deviendra obligatoire avec la facture électronique.",
    badge: "Facture électronique",
    questions: [
      {
        q: "Quelles sont les nouvelles mentions obligatoires sur une facture ?",
        r: "Quatre mentions s'ajoutent avec la réforme de la facture électronique : le SIREN du client, la catégorie de l'opération (livraison de biens, prestation de services ou les deux), l'adresse de livraison quand elle diffère de l'adresse de facturation, et l'option pour le paiement de la TVA d'après les débits pour les prestataires qui l'ont choisie.",
      },
      {
        q: "À partir de quand ces mentions sont-elles obligatoires ?",
        r: "Au 1er septembre 2026 pour les grandes entreprises et les entreprises de taille intermédiaire, au 1er septembre 2027 pour les PME et les micro-entreprises (décret n° 2022-1299, calendrier aligné par le décret n° 2024-266).",
      },
      {
        q: "Que risque-t-on si une mention manque ?",
        r: "Une amende de 15 € par mention manquante ou inexacte, plafonnée au quart du montant de la facture (article 1737 du CGI). Avec la facture électronique, une facture incomplète peut aussi être rejetée par la plateforme, ce qui retarde le paiement.",
      },
      {
        q: "Cet outil garantit-il que ma facture est conforme ?",
        r: "Non. Il compare ce que vous cochez à la liste des mentions qui s'appliquent à votre situation. Il ne lit pas votre facture, et ne remplace pas l'avis de votre expert-comptable pour un cas particulier.",
      },
    ],
    maj: "2026-10-20",
  },
  {
    slug: "tva-travaux",
    titre: "TVA des travaux : 5,5 %, 10 % ou 20 % ? Le calculateur pour le bâtiment",
    h1: "Quel taux de TVA pour vos travaux ?",
    description:
      "Trois questions pour trouver le taux de TVA d'un chantier (5,5, 10 ou 20 %), la mention à porter sur le devis, et le calcul HT/TTC. Gratuit, sans compte.",
    chapeau:
      "Trois questions sur le chantier : le taux s'affiche, avec la mention à porter sur le devis et le calcul du TTC.",
    badge: "Bâtiment",
    questions: [
      {
        q: "Quand appliquer la TVA à 10 % sur des travaux ?",
        r: "Pour des travaux d'amélioration, de transformation, d'aménagement ou d'entretien dans un logement achevé depuis plus de deux ans (article 279-0 bis du CGI), à condition qu'ils n'augmentent pas la surface de plancher de plus de 10 % et ne remettent pas le bâtiment à l'état neuf.",
      },
      {
        q: "Quand appliquer la TVA à 5,5 % ?",
        r: "Pour des travaux d'amélioration de la qualité énergétique d'un logement achevé depuis plus de deux ans, et les travaux qui leur sont indissociablement liés (article 278-0 bis A du CGI). Les matériaux et équipements doivent respecter des caractéristiques techniques fixées par la loi.",
      },
      {
        q: "L'attestation de TVA réduite est-elle encore obligatoire ?",
        r: "Non. Depuis le 16 février 2025, les formulaires 1300-SD et 1301-SD sont supprimés : le client certifie sur le devis ou la facture que le logement a plus de deux ans et que les travaux ne sont pas exclus du taux réduit. Aucune formule n'est imposée.",
      },
      {
        q: "Le calculateur tranche-t-il les cas limites ?",
        r: "Non. Il oriente à partir de trois réponses. La remise à l'état neuf et la liste des équipements éligibles à 5,5 % obéissent à des seuils techniques : pour ces cas, demandez l'avis de votre expert-comptable.",
      },
    ],
    maj: "2026-10-20",
  },
  {
    slug: "modele-devis-batiment",
    titre: "Modèle de devis bâtiment gratuit (Excel), prêt pour la facture électronique 2027",
    h1: "Modèle de devis bâtiment à télécharger",
    description:
      "Un modèle de devis Excel pour le bâtiment : lignes à 5,5, 10 ou 20 %, totaux par taux calculés, mention de TVA réduite à jour. Gratuit, sans inscription.",
    chapeau:
      "Un fichier Excel prêt à remplir : les totaux par taux de TVA se calculent seuls, et les mentions sont à jour.",
    badge: "Excel",
    questions: [
      {
        q: "Que doit contenir un devis de travaux ?",
        r: "L'identité et l'adresse des deux parties, la date, la durée de validité, le détail des travaux avec quantités et prix unitaires hors taxes, le taux et le montant de TVA, le total TTC, les conditions de paiement, et, pour un taux réduit, la mention que le client certifie. Le modèle les reprend.",
      },
      {
        q: "Le modèle calcule-t-il la TVA quand il y a plusieurs taux ?",
        r: "Oui. Chaque ligne a son taux (5,5, 10 ou 20 %), et le modèle donne le montant de TVA par taux, puis le total TTC, comme une facture doit le faire.",
      },
      {
        q: "Faut-il créer un compte pour télécharger le modèle ?",
        r: "Non. Le fichier se télécharge directement, sans inscription ni adresse e-mail.",
      },
    ],
    maj: "2026-10-20",
  },
];

export function outilParSlug(slug: string): Outil | undefined {
  return OUTILS.find((o) => o.slug === slug);
}
