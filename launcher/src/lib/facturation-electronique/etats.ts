/**
 * Le cycle de vie d'une facture électronique, dit en français.
 *
 * ── Ce n'est PAS une machine à états ────────────────────────────────────────
 *
 * La plateforme le dit elle-même : une facture ACCUMULE des événements, et leur
 * présence signifie que quelque chose s'est produit, pas que la facture est
 * « dans » cet état. On garde donc toute la frise, et l'on en tire un état de
 * SYNTHÈSE pour la liste : le plus grave s'il y en a un, sinon le plus avancé.
 *
 * Deux familles de codes :
 *   • `api:*` — propres à la plateforme (dépôt, contrôle, transmission) ;
 *   • `fr:*`  — les statuts officiels de la réforme (norme XP Z12-012).
 */

export type TonEtat = "neutre" | "encours" | "succes" | "alerte" | "echec";

interface DescriptionEtat {
  libelle: string;
  ton: TonEtat;
  /** Rang d'avancement : sert à choisir l'état de synthèse. */
  rang: number;
}

const ETATS: Record<string, DescriptionEtat> = {
  // Écrit AVANT l'appel à la plateforme : tant qu'elle n'a pas répondu, on ne
  // sait pas si la facture est partie, et cette ligne empêche un second envoi.
  "api:envoi_en_cours": { libelle: "Envoi en cours", ton: "encours", rang: 5 },
  // La plateforme a REFUSÉ le dépôt : rien n'est parti, on peut réessayer.
  "api:echec": { libelle: "Envoi non abouti", ton: "echec", rang: 100 },
  "api:uploaded": { libelle: "Déposée", ton: "encours", rang: 10 },
  "api:validated": { libelle: "Contrôlée par la plateforme", ton: "encours", rang: 20 },
  "api:sent": { libelle: "Transmise", ton: "encours", rang: 30 },
  "api:received": { libelle: "Reçue", ton: "encours", rang: 40 },
  "api:acknowledged": { libelle: "Accusée de réception", ton: "encours", rang: 45 },
  "api:accepted": { libelle: "Acceptée", ton: "succes", rang: 60 },
  "api:invalid": { libelle: "Refusée par le contrôle de la plateforme", ton: "echec", rang: 100 },
  "api:rejected": { libelle: "Rejetée", ton: "echec", rang: 100 },
  "fr:200": { libelle: "Déposée", ton: "encours", rang: 10 },
  "fr:201": { libelle: "Émise par la plateforme", ton: "encours", rang: 30 },
  "fr:202": { libelle: "Reçue par la plateforme du client", ton: "encours", rang: 40 },
  "fr:203": { libelle: "Mise à disposition du client", ton: "encours", rang: 50 },
  "fr:204": { libelle: "Prise en charge par le client", ton: "encours", rang: 55 },
  "fr:205": { libelle: "Approuvée", ton: "succes", rang: 60 },
  "fr:206": { libelle: "Approuvée en partie", ton: "alerte", rang: 60 },
  "fr:207": { libelle: "En litige", ton: "alerte", rang: 90 },
  "fr:208": { libelle: "Suspendue", ton: "alerte", rang: 90 },
  "fr:209": { libelle: "Complétée", ton: "encours", rang: 58 },
  "fr:210": { libelle: "Refusée par le client", ton: "echec", rang: 100 },
  "fr:211": { libelle: "Paiement transmis", ton: "succes", rang: 70 },
  "fr:212": { libelle: "Encaissée", ton: "succes", rang: 80 },
  "fr:213": { libelle: "Rejetée par la plateforme du client", ton: "echec", rang: 100 },
};

export interface EvenementFacture {
  id: number;
  code: string;
  /** Le texte de la plateforme, gardé pour les codes que nous ne connaissons pas. */
  texte?: string | null;
  le: string;
}

export function decrireEtat(code: string, texteDeLaPlateforme?: string | null): DescriptionEtat {
  return (
    ETATS[code] ?? {
      libelle: (texteDeLaPlateforme ?? "").trim() || code,
      ton: "neutre",
      rang: 0,
    }
  );
}

/**
 * L'état à montrer dans une liste : un refus ou un litige l'emporte sur tout —
 * c'est ce qui demande une action — sinon l'événement le plus avancé.
 */
export function etatDeSynthese(evenements: readonly EvenementFacture[]): string {
  // Une frise vide, c'est une facture déposée dont les événements ne sont pas
  // encore relevés — jamais un envoi en cours, qui n'a pas de frise du tout.
  let meilleur: { code: string; rang: number } | null = null;
  for (const e of evenements) {
    const rang = decrireEtat(e.code).rang;
    if (!meilleur || rang >= meilleur.rang) meilleur = { code: e.code, rang };
  }
  return meilleur?.code ?? "api:uploaded";
}

/**
 * Ajoute des événements à une frise, sans doublon, dans l'ordre de leur arrivée.
 *
 * Un identifiant NÉGATIF marque un événement posé par nous, en attendant que la
 * plateforme le confirme — « Encaissée », signalé à l'instant. Quand le vrai
 * arrive, le nôtre s'efface : la frise ne dit pas deux fois la même chose.
 */
export function fusionnerEvenements(
  frise: readonly EvenementFacture[],
  nouveaux: readonly EvenementFacture[],
): EvenementFacture[] {
  const vus = new Set(frise.map((e) => e.id));
  const tous = [...frise, ...nouveaux.filter((e) => !vus.has(e.id))];
  const confirmes = new Set(tous.filter((e) => e.id > 0).map((e) => e.code));
  return (
    tous
      .filter((e) => e.id > 0 || !confirmes.has(e.code))
      // Les confirmés dans l'ordre de la plateforme, les provisoires APRÈS eux :
      // un événement local vient d'être posé, il est par nature le plus récent.
      // (Relevé en production le 17/09/2026 : trié par valeur absolue, le
      // provisoire « Encaissée » s'affichait avant « Téléversée ».)
      .sort((x, y) => {
        if (x.id > 0 && y.id > 0) return x.id - y.id;
        if (x.id > 0) return -1;
        if (y.id > 0) return 1;
        return x.le.localeCompare(y.le) || y.id - x.id;
      })
  );
}

/** Vrai si la frise porte déjà cet événement, confirmé ou en attente. */
export function porteEvenement(frise: readonly EvenementFacture[], code: string): boolean {
  return frise.some((e) => e.code === code);
}

/** Une facture dont le sort est scellé : plus rien à lui signaler. */
export function estClose(frise: readonly EvenementFacture[]): boolean {
  return frise.some((e) => ["fr:210", "fr:213", "api:invalid", "api:rejected"].includes(e.code));
}
