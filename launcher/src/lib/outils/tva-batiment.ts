/**
 * Le taux de TVA des travaux dans le bâtiment — pour l'outil gratuit
 * `/outils/tva-travaux`.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * D'OÙ VIENNENT CES RÈGLES (relevé du 20/10/2026)
 * ════════════════════════════════════════════════════════════════════════════
 *
 *   • 10 % : travaux d'amélioration, de transformation, d'aménagement et
 *     d'entretien de locaux à usage d'habitation achevés depuis plus de deux
 *     ans (art. 279-0 bis du CGI) ;
 *   • 5,5 % : travaux d'amélioration de la qualité énergétique de ces mêmes
 *     locaux, et les travaux qui leur sont indissociablement liés
 *     (art. 278-0 bis A du CGI) ;
 *   • 20 % : tout le reste — construction neuve, agrandissement de plus de
 *     10 % de la surface, remise à l'état neuf, locaux qui ne sont pas des
 *     logements, logements de moins de deux ans, achat de matériel sans pose ;
 *   • l'attestation (formulaires 1300-SD et 1301-SD) est SUPPRIMÉE depuis le
 *     16 février 2025 (loi de finances pour 2025) : le client certifie sur le
 *     devis ou la facture. Aucune formule n'est imposée — celle que l'outil
 *     propose est une proposition, et l'écran le dit.
 *
 * ⚠️  L'outil ORIENTE, il ne tranche pas un cas limite. Les seuils de la
 *     remise à l'état neuf et la liste des équipements éligibles à 5,5 % sont
 *     techniques : l'écran renvoie vers l'expert-comptable pour ces cas.
 */

export type Local = "logement" | "autre";
export type Age = "plus-de-2-ans" | "moins-de-2-ans";
export type Nature = "energie" | "renovation" | "neuf" | "fourniture";

export interface Chantier {
  local: Local;
  age: Age;
  nature: Nature;
}

export type Taux = 5.5 | 10 | 20;

export interface Verdict {
  taux: Taux;
  /** Pourquoi ce taux, en une phrase. */
  raison: string;
  /** L'article du CGI qui fonde le taux. */
  article: string;
  /** Les conditions à remplir pour que le taux tienne. */
  conditions: string[];
  /** La mention que le client certifie sur le devis ou la facture (taux réduit seulement). */
  mention: string | null;
}

const MENTION_COMMUNE =
  "Le client certifie que les travaux portent sur des locaux à usage d'habitation achevés depuis plus de deux ans et qu'ils ne consistent pas en des travaux exclus du taux réduit";

export const MENTION_10 = `${MENTION_COMMUNE} (article 279-0 bis du CGI).`;
export const MENTION_5_5 = `${MENTION_COMMUNE}, et qu'ils améliorent la qualité énergétique du logement (article 278-0 bis A du CGI).`;

export function tauxDesTravaux(c: Chantier): Verdict {
  if (c.local === "autre") {
    return {
      taux: 20,
      raison: "Les taux réduits ne valent que pour des locaux à usage d'habitation.",
      article: "Taux normal (art. 278 du CGI)",
      conditions: ["Bureaux, commerces, ateliers et entrepôts relèvent du taux normal."],
      mention: null,
    };
  }
  if (c.age === "moins-de-2-ans") {
    return {
      taux: 20,
      raison: "Le logement doit être achevé depuis plus de deux ans.",
      article: "Taux normal (art. 278 du CGI)",
      conditions: ["Les deux ans se comptent à partir de l'achèvement de la construction."],
      mention: null,
    };
  }
  if (c.nature === "neuf") {
    return {
      taux: 20,
      raison: "Construire, agrandir ou remettre à l'état neuf n'entre pas dans les taux réduits.",
      article: "Taux normal (art. 278 du CGI)",
      conditions: [
        "Un agrandissement qui augmente la surface de plancher de plus de 10 % est au taux normal.",
        "Une rénovation qui remet le bâtiment à l'état neuf aussi : le seuil est technique, à vérifier avec votre expert-comptable.",
      ],
      mention: null,
    };
  }
  if (c.nature === "fourniture") {
    return {
      taux: 20,
      raison: "Le taux réduit vaut pour des travaux : le matériel vendu sans pose est au taux normal.",
      article: "Taux normal (art. 278 du CGI)",
      conditions: ["Le même matériel, fourni ET posé par l'entreprise, peut relever d'un taux réduit."],
      mention: null,
    };
  }
  if (c.nature === "energie") {
    return {
      taux: 5.5,
      raison: "Travaux d'amélioration de la qualité énergétique d'un logement de plus de deux ans.",
      article: "Art. 278-0 bis A du CGI",
      conditions: [
        "Les matériaux et équipements doivent respecter les caractéristiques techniques fixées par la loi (isolation, chauffage, régulation…).",
        "Les travaux indissociablement liés à ces travaux suivent le même taux.",
        "Le client certifie sur le devis ou la facture : l'attestation papier n'existe plus depuis le 16 février 2025.",
      ],
      mention: MENTION_5_5,
    };
  }
  return {
    taux: 10,
    raison: "Amélioration, transformation, aménagement ou entretien d'un logement de plus de deux ans.",
    article: "Art. 279-0 bis du CGI",
    conditions: [
      "La surface de plancher n'augmente pas de plus de 10 %.",
      "Le gros électroménager et le mobilier restent au taux normal.",
      "Le client certifie sur le devis ou la facture : l'attestation papier n'existe plus depuis le 16 février 2025.",
    ],
    mention: MENTION_10,
  };
}

/** Arrondi au centime, comme sur une facture. */
function centimes(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface Montants {
  ht: number;
  tva: number;
  ttc: number;
}

export function depuisHt(ht: number, taux: Taux): Montants {
  const tva = centimes((ht * taux) / 100);
  return { ht: centimes(ht), tva, ttc: centimes(ht + tva) };
}

export function depuisTtc(ttc: number, taux: Taux): Montants {
  const ht = centimes(ttc / (1 + taux / 100));
  return { ht, tva: centimes(ttc - ht), ttc: centimes(ttc) };
}
