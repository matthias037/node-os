import type { Annonce } from "@/lib/marches/annonce";
import type { Dossier } from "@/lib/marches/dossier";
import { cleDeLaRelance, type CleDEtape, type Etape } from "@/lib/marches/etapes";
import type { RelanceLue } from "@/lib/marches/tableau";

/**
 * L'accompagnement d'une réponse à un marché public : pour chaque étape, ce
 * qu'elle sert à faire et comment la faire — en trois lignes, pas en trois
 * pages.
 *
 * ── D'où ça vient ────────────────────────────────────────────────────────────
 *
 * Le propriétaire, le 16/10/2026 : « même moi je ne sais pas comment faire avec
 * les marchés publics ; il faut vraiment un accompagnement, mais pas trop
 * poussé — assez subtil pour comprendre et pouvoir suivre l'avancée ». Les
 * étapes existaient (`etapes.ts`), datées et cochables ; rien ne disait
 * COMMENT les franchir, ni ce que veulent dire DCE, RC ou DUME.
 *
 * ── Ce que l'écran en fait ──────────────────────────────────────────────────
 *
 * Seule l'étape en cours est dépliée : une phrase (pourquoi), trois gestes au
 * plus (comment), ce que l'avis de CE marché en dit, un lien. Les mots du
 * métier sont des pastilles qui se définissent d'une phrase quand on les
 * touche. Le reste se déplie à la demande.
 *
 * ⚠️  Ce sont des repères qui valent pour la plupart des marchés — jamais une
 *     règle : le règlement de la consultation de chaque marché fait foi, et
 *     l'écran le dit.
 *
 * ⚠️  PUR : rejoué par les essais.
 */

/** L'ordre de la réponse : c'est celui de l'écran. */
export const ORDRE_DES_ETAPES: readonly CleDEtape[] = ["dossier", "decision", "visite", "questions", "pieces", "offre", "depot", "resultat"];

/** Le nom court de chaque étape, sur l'écran — les titres des relances (`ACTIONS`), eux, ne changent jamais. */
export const NOMS_DES_ETAPES: Record<CleDEtape, string> = {
  dossier: "Récupérer le dossier",
  decision: "Décider d'y aller",
  visite: "Visiter le site",
  questions: "Poser ses questions",
  pieces: "Réunir la candidature",
  offre: "Écrire l'offre",
  depot: "Déposer l'offre",
  resultat: "Connaître le résultat",
};

/* ─────────────────────────────── Les mots ─────────────────────────────── */

export type CleDeTerme = "DCE" | "RC" | "CCTP" | "CCAP" | "MAPA" | "DUME" | "DC1" | "DC2" | "BPU" | "DPGF" | "AE" | "memoire" | "profil" | "groupement" | "attestation";

/** Une phrase par mot, sans jargon dans la définition. */
export const GLOSSAIRE: Record<CleDeTerme, { mot: string; sens: string }> = {
  DCE: { mot: "DCE", sens: "Le dossier de consultation des entreprises : tous les documents du marché, à télécharger." },
  RC: { mot: "RC", sens: "Le règlement de la consultation : les règles du jeu — quoi remettre, comment, avant quand, et comment l'offre est notée." },
  CCTP: { mot: "CCTP", sens: "Le cahier des clauses techniques : ce qu'il faut faire ou livrer, en détail." },
  CCAP: { mot: "CCAP", sens: "Le cahier des clauses administratives : les conditions du contrat — délais, paiement, pénalités." },
  MAPA: { mot: "MAPA", sens: "Un marché à procédure adaptée : sous les seuils européens, l'acheteur fixe des règles plus souples." },
  DUME: { mot: "DUME", sens: "Le document unique de marché européen : un formulaire en ligne qui peut remplacer le DC1 et le DC2." },
  DC1: { mot: "DC1", sens: "La lettre de candidature : qui répond, seul ou à plusieurs, et pour quels lots." },
  DC2: { mot: "DC2", sens: "La déclaration du candidat : chiffre d'affaires, effectif, moyens et références." },
  BPU: { mot: "BPU", sens: "Le bordereau des prix unitaires : un prix par unité — le mètre carré, l'heure, la pièce." },
  DPGF: { mot: "DPGF", sens: "La décomposition du prix global : le prix total, détaillé poste par poste." },
  AE: { mot: "Acte d'engagement", sens: "La pièce qui vous engage sur votre offre ; signée, elle devient le contrat." },
  memoire: { mot: "Mémoire technique", sens: "Le document où vous expliquez comment vous ferez : moyens, méthode, délais, références." },
  profil: { mot: "Profil acheteur", sens: "La plateforme en ligne où l'acheteur publie ses dossiers et reçoit les offres." },
  groupement: { mot: "Groupement", sens: "Plusieurs entreprises qui répondent ensemble ; l'une d'elles, le mandataire, parle pour toutes." },
  attestation: { mot: "Attestation de visite", sens: "Le papier remis à la visite du site ; il se joint à l'offre quand la visite est obligatoire." },
};

/* ─────────────────────────────── Les conseils ─────────────────────────────── */

export interface Conseil {
  /** Pourquoi l'étape compte, en une phrase. */
  pourquoi: string;
  /** Comment la faire : trois gestes au plus. */
  comment: string[];
  /** Ce que l'avis de CE marché en dit — quelques lignes, jamais tout. */
  faits: string[];
  lien: { libelle: string; href: string } | null;
  termes: CleDeTerme[];
}

export const GESTES_MAX = 3;
export const FAITS_MAX = 5;

/** Une adresse qu'on ouvre : http(s) seulement — elle vient d'un avis écrit par un tiers. */
const web = (v: string | null | undefined): string => (typeof v === "string" && /^https?:\/\/[^\s"<>]+$/i.test(v.trim()) ? v.trim() : "");
const premier = (...v: (string | null | undefined)[]): string => v.map(web).find(Boolean) ?? "";
const jourCourt = (jour: string): string => jour.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1");

/** « … et 3 autres » : la liste se coupe, et le dit. */
function quelques(lignes: readonly string[], max: number): string[] {
  if (lignes.length <= max) return [...lignes];
  const reste = lignes.length - (max - 1);
  return [...lignes.slice(0, max - 1), `… et ${reste} autres, dans l'avis`];
}

export function estAdapte(annonce: Pick<Annonce, "famille" | "procedure">): boolean {
  return /mapa|adapt/i.test(`${annonce.famille} ${annonce.procedure}`);
}

export function conseilDe(cle: CleDEtape, dossier: Dossier, annonce: Pick<Annonce, "url" | "famille" | "procedure" | "jourLimite" | "heureLimite">): Conseil {
  const ouTrouver = premier(dossier.liens.documents, dossier.liens.profil, annonce.url);
  const ouDeposer = premier(dossier.liens.depot, dossier.liens.documents, dossier.liens.profil, annonce.url);
  const adapte = estAdapte(annonce);
  const coupe = (c: Conseil): Conseil => ({ ...c, comment: c.comment.slice(0, GESTES_MAX), faits: c.faits.slice(0, FAITS_MAX) });

  switch (cle) {
    case "dossier":
      return coupe({
        pourquoi: "Tout ce qu'il faut pour répondre est dans le dossier de consultation, pas dans l'avis.",
        comment: [
          "Téléchargez-le sur la plateforme de l'acheteur : avec un compte (gratuit), vous serez prévenu s'il change.",
          "Commencez par le règlement de la consultation : il dit quoi remettre, comment, et avant quand.",
        ],
        faits: dossier.reference ? [`Référence de la consultation : ${dossier.reference}`] : [],
        lien: ouTrouver ? { libelle: "Ouvrir le dossier", href: ouTrouver } : null,
        termes: ["DCE", "RC", "profil"],
      });

    case "decision": {
      const lots = dossier.lots.length;
      return coupe({
        pourquoi: "Répondre prend du temps : mieux vaut décider tôt, et ne pas y aller à moitié.",
        comment: [
          "Trois questions : c'est bien notre métier ? on tient les délais ? le montant est à notre mesure ?",
          ...(lots > 1 ? ["Le marché est en lots : vous pouvez ne répondre qu'à ceux qui vous vont."] : []),
          "Trop gros pour vous seul ? On peut répondre à plusieurs, ou sous-traiter une partie.",
        ],
        faits: [
          dossier.montant ? `Montant : ${dossier.montant}` : "",
          dossier.duree ? `Durée : ${dossier.duree}` : "",
          lots > 1 ? `${lots} lots` : "",
          adapte ? "Procédure adaptée : des règles plus souples, souvent une négociation possible" : "",
        ].filter(Boolean),
        lien: null,
        termes: adapte ? ["MAPA", "groupement"] : ["groupement"],
      });
    }

    case "visite":
      return coupe({
        pourquoi: "Quand la visite est obligatoire, une offre sans elle peut être écartée.",
        comment: [
          "Inscrivez-vous comme le règlement le demande — souvent par écrit, sur la plateforme.",
          "Gardez l'attestation de visite : elle se joint à l'offre.",
          "Profitez-en pour voir ce qui changera votre prix : accès, état des lieux, contraintes.",
        ],
        faits: dossier.visite ? [dossier.visite] : [],
        lien: null,
        termes: ["attestation", "RC"],
      });

    case "questions":
      return coupe({
        pourquoi: "Un point flou se lève avant de chiffrer, pas après.",
        comment: [
          "Posez la question par écrit sur la plateforme : la réponse est publiée pour tous les candidats.",
          "Le règlement fixe jusqu'à quand on peut en poser — souvent quelques jours avant la date limite.",
          "Pas de question ? Cochez l'étape : ce n'est pas obligatoire.",
        ],
        faits: [],
        lien: ouTrouver ? { libelle: "Aller sur la plateforme", href: ouTrouver } : null,
        termes: ["profil", "RC"],
      });

    case "pieces": {
      const candidature = dossier.pieces.filter((p) => p.quand === "candidature").map((p) => p.libelle);
      return coupe({
        pourquoi: "La candidature montre que l'entreprise est en règle et capable de faire le travail.",
        comment: [
          "Le cœur : le DUME, ou les formulaires DC1 et DC2 — l'un ou l'autre, selon ce que l'acheteur accepte.",
          "Joignez ce que le règlement demande : chiffre d'affaires, assurance, quelques références récentes.",
          "Les attestations URSSAF et fiscale ne sont demandées que si vous êtes retenu : les avoir prêtes fait gagner du temps.",
        ],
        faits: candidature.length > 0 ? quelques(candidature, FAITS_MAX) : ["L'avis renvoie au règlement de la consultation pour la liste des pièces."],
        lien: null,
        termes: ["DUME", "DC1", "DC2"],
      });
    }

    case "offre": {
      const criteres = dossier.criteres.length > 0 ? dossier.criteres : (dossier.lots.find((l) => l.criteres.length > 0)?.criteres ?? []);
      return coupe({
        pourquoi: "C'est l'offre qui est notée : chaque critère ci-dessous rapporte des points.",
        comment: [
          "Le mémoire technique répond au cahier des charges point par point : vos moyens, votre méthode, vos délais.",
          "Le prix se donne dans le bordereau fourni, sans en changer la forme.",
          "L'acte d'engagement : le règlement dit s'il se signe au dépôt ou seulement si vous êtes retenu.",
        ],
        faits:
          criteres.length > 0
            ? quelques(
                criteres.map((c) => `${c.nom}${c.poids ? ` — ${c.poids}` : ""}`),
                FAITS_MAX,
              )
            : ["L'avis n'écrit pas les critères : ils sont dans le règlement de la consultation."],
        lien: null,
        termes: ["memoire", "CCTP", "BPU", "DPGF", "AE"],
      });
    }

    case "depot": {
      const jour = dossier.echeance?.jour ?? annonce.jourLimite;
      const heure = dossier.echeance?.heure ?? annonce.heureLimite;
      const enLigne = dossier.conditions.find((c) => /voie électronique/i.test(c));
      return coupe({
        pourquoi: "Une offre arrivée une minute trop tard n'est pas ouverte.",
        comment: [
          "Déposez la veille : le dernier jour, un envoi lent peut dépasser l'heure.",
          "Le dépôt se fait en ligne sur la plateforme de l'acheteur (obligatoire dès 40 000 € HT). Gardez l'accusé de réception.",
          "Un oubli ? Un nouveau dépôt avant l'heure limite remplace le précédent.",
        ],
        faits: [jour ? `Date limite : ${jourCourt(jour)}${heure ? ` à ${heure}` : " — l'heure est sur l'avis officiel"}` : "L'avis n'écrit pas de date limite : la vérifier sur l'avis officiel.", enLigne ?? ""].filter(Boolean),
        lien: ouDeposer ? { libelle: "Ouvrir la plateforme de dépôt", href: ouDeposer } : null,
        termes: ["profil"],
      });
    }

    case "resultat":
      return coupe({
        pourquoi: "Gagné ou perdu, la réponse apprend quelque chose pour la prochaine.",
        comment: [
          "Retenu : l'acheteur demande les attestations, puis vous envoie le marché signé — le travail commence à cette date.",
          "Non retenu : demandez par écrit les motifs et le nom de l'entreprise choisie. L'acheteur doit vous répondre.",
        ],
        faits: [],
        lien: null,
        termes: [],
      });
  }
}

/* ─────────────────────────────── Le parcours ─────────────────────────────── */

export interface PasDuParcours {
  cle: CleDEtape;
  /** Le jour prévu, « AAAA-MM-JJ » — vide quand la relance n'en a pas. */
  jour: string;
  etat: "faite" | "annulee" | "a_faire";
  /** La relance du CRM qui porte l'étape ; `null` tant que le marché n'est pas suivi. */
  relance: string | null;
  enRetard: boolean;
}

export interface Parcours {
  pas: PasDuParcours[];
  /** L'étape à faire maintenant : la première pas encore faite, dans l'ordre de la réponse. */
  courante: CleDEtape | null;
  faites: number;
  /** Les étapes qui comptent : une étape annulée n'est ni faite ni à faire. */
  total: number;
  /** Faux : le marché est suivi, mais ses relances ne portent aucune de nos étapes (suivi avant qu'elles existent). */
  lie: boolean;
}

const jourDe = (v: unknown): string => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : "");

/**
 * Le parcours d'une réponse. `relances` : celles de l'affaire quand le marché
 * est suivi, `null` sinon — le parcours est alors le PLAN, rien n'y est coché.
 */
export function parcoursDeLaReponse(etapes: readonly Etape[], relances: readonly RelanceLue[] | null, aujourdHui: string): Parcours {
  const duPlan = (): PasDuParcours[] => etapes.map((e) => ({ cle: e.cle, jour: e.echeance, etat: "a_faire", relance: null, enRetard: false }));

  let pas: PasDuParcours[];
  let lie = true;
  if (relances === null) {
    pas = duPlan();
  } else {
    const parCle = new Map<CleDEtape, RelanceLue>();
    for (const r of relances) {
      const cle = cleDeLaRelance(r.title);
      // Deux relances pour la même étape : la première lue (la plus tôt) la porte.
      if (cle && !parCle.has(cle)) parCle.set(cle, r);
    }
    if (parCle.size === 0) {
      pas = duPlan();
      lie = false;
    } else {
      pas = [...parCle.entries()].map(([cle, r]) => {
        const statut = String(r.status ?? "");
        const etat = statut === "Done" ? "faite" : statut === "Canceled" ? "annulee" : "a_faire";
        const jour = jourDe(r.due_date);
        return { cle, jour, etat, relance: typeof r.name === "string" ? r.name : null, enRetard: etat === "a_faire" && jour !== "" && jour < aujourdHui };
      });
    }
  }
  pas.sort((a, b) => ORDRE_DES_ETAPES.indexOf(a.cle) - ORDRE_DES_ETAPES.indexOf(b.cle));

  const comptees = pas.filter((p) => p.etat !== "annulee");
  return {
    pas,
    courante: relances !== null && lie ? (pas.find((p) => p.etat === "a_faire")?.cle ?? null) : null,
    faites: comptees.filter((p) => p.etat === "faite").length,
    total: comptees.length,
    lie,
  };
}
