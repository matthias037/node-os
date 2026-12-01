import { Compass, MapPinned, Rocket, Tag, type LucideIcon } from "lucide-react";

/**
 * Les questions prêtes de MarketSeek — ce que le module fait pour quelqu'un
 * qui n'a jamais lancé une étude de marché (26/10/2026).
 *
 * ── Ce que MarketSeek fait, et que les autres assistants ne font pas ────────
 *
 * Demande de l'éditeur, après Growth et Autopilot : « et pareil, améliore
 * MarketSeek ». La conversation répond en quelques secondes avec ce qu'elle
 * trouve ; MarketSeek prend sept minutes pour TRANCHER une décision : il lit
 * des dizaines de pages, cite et vérifie chaque chiffre, croise avec les
 * chiffres de l'entreprise, et finit par un verdict et trois actions.
 *
 * Le formulaire demandait un « sujet », un « périmètre » et « la décision à
 * éclairer » : trois notions d'analyste. Quatre questions de dirigeant les
 * remplacent, composées avec le métier réglé par l'entreprise ; la phrase
 * envoyée au moteur reste visible et modifiable. Le formulaire libre reste là.
 *
 * Module PUR : utilisé par l'écran et par les tests.
 */

export type QuestionCle = "prix" | "concurrents" | "lancer" | "zone";

export interface Question {
  cle: QuestionCle;
  titre: string;
  /** Une phrase : ce que l'étude rapportera. */
  promesse: string;
  icone: LucideIcon;
  degrade: string;
  /** Ce qu'il faut demander à la personne, en plus de son métier. */
  demande: { cle: "idee" | "zone"; libelle: string; exemple: string } | null;
  /** Lire les chiffres de l'entreprise (ventes, articles, affaires) : utile ici. */
  avecDonnees: boolean;
}

export const QUESTIONS: Question[] = [
  {
    cle: "prix",
    titre: "Mes prix sont-ils au bon niveau ?",
    promesse: "Compare vos prix à ceux pratiqués sur votre marché, sources à l'appui, et dit où vous êtes trop cher ou pas assez.",
    icone: Tag,
    degrade: "bg-gradient-to-br from-emerald-500 to-teal-600",
    demande: null,
    avecDonnees: true,
  },
  {
    cle: "concurrents",
    titre: "Qui sont mes concurrents près de chez moi ?",
    promesse: "Liste les entreprises qui font votre métier dans votre zone, leur offre, leurs prix, et ce qui vous distingue.",
    icone: MapPinned,
    degrade: "bg-gradient-to-br from-violet-500 to-indigo-600",
    demande: { cle: "zone", libelle: "Votre zone", exemple: "Bayeux et 30 km autour" },
    avecDonnees: false,
  },
  {
    cle: "lancer",
    titre: "Faut-il me lancer sur une nouvelle activité ?",
    promesse: "Mesure la demande, la concurrence et les prix d'une activité que vous envisagez, et répond oui, non, ou à quelles conditions.",
    icone: Rocket,
    degrade: "bg-gradient-to-br from-amber-500 to-orange-600",
    demande: { cle: "idee", libelle: "L'activité envisagée", exemple: "la pose de pergolas bioclimatiques" },
    avecDonnees: true,
  },
  {
    cle: "zone",
    titre: "Faut-il travailler dans une nouvelle zone ?",
    promesse: "Évalue la demande et la concurrence dans une ville ou une région où vous pensez vous développer, et conclut.",
    icone: Compass,
    degrade: "bg-gradient-to-br from-sky-500 to-blue-600",
    demande: { cle: "zone", libelle: "La zone envisagée", exemple: "Caen et son agglomération" },
    avecDonnees: true,
  },
];

export function questionParCle(cle: string): Question | undefined {
  return QUESTIONS.find((q) => q.cle === cle);
}

/** « Usinage & mécanique » → « usinage et mécanique » : un métier dit comme une activité. */
export function activiteDuMetier(libelle: string | null): string {
  if (!libelle) return "";
  return libelle.replace(/\s*&\s*/g, " et ").replace(/\s+/g, " ").trim().toLowerCase();
}

export interface Demande {
  sujet: string;
  perimetre: string;
  objectif: string;
}

/**
 * La demande envoyée au moteur, composée depuis la question. Chaque objectif
 * finit par la même exigence : un verdict, des actions, et l'aveu de ce qui
 * manque — c'est ce que la synthèse rendra en tête de l'étude.
 */
export function composer(q: Question, p: { activite: string; idee?: string; zone?: string }): Demande {
  const activite = p.activite.trim() || "mon activité";
  const zone = (p.zone ?? "").trim();
  const idee = (p.idee ?? "").trim();
  const fin =
    " Termine par un verdict clair en une phrase, puis trois actions concrètes à mener, et dis ce que les sources ne permettent pas de savoir.";
  switch (q.cle) {
    case "prix":
      return {
        sujet: `${activite} : prix pratiqués`,
        perimetre: zone,
        objectif: `Savoir si mes prix sont au niveau du marché pour ${activite} : comparer les prix pratiqués par les concurrents et les références publiques à mes ventes et à mes principaux articles, et dire où je suis trop cher ou pas assez.${fin}`,
      };
    case "concurrents":
      return {
        sujet: activite,
        perimetre: zone,
        objectif: `Identifier les entreprises concurrentes en ${activite}${zone ? ` dans la zone « ${zone} »` : ""} : qui elles sont, ce qu'elles proposent, à quels prix, comment elles se font connaître, et ce qui peut me distinguer d'elles.${fin}`,
      };
    case "lancer":
      return {
        sujet: idee || activite,
        perimetre: zone,
        objectif: `Décider s'il faut me lancer sur ${idee || "cette nouvelle activité"}, en complément de mon métier (${activite}) : la demande, son évolution, les concurrents, les prix, les investissements et les règles à respecter.${fin}`,
      };
    case "zone":
      return {
        sujet: activite,
        perimetre: zone,
        objectif: `Décider s'il faut développer mon activité (${activite})${zone ? ` dans la zone « ${zone} »` : " dans une nouvelle zone"} : la demande locale, les concurrents déjà présents, les prix pratiqués et les canaux pour trouver des clients.${fin}`,
      };
  }
}

/** La demande peut-elle partir ? Le moteur exige un sujet d'au moins trois lettres. */
export function demandeManquante(q: Question, p: { activite: string; idee?: string; zone?: string }): string | null {
  if (q.demande?.cle === "idee" && (p.idee ?? "").trim().length < 3) return `Précisez ${q.demande.libelle.toLowerCase()}.`;
  if (q.demande?.cle === "zone" && (p.zone ?? "").trim().length < 2) return `Précisez ${q.demande.libelle.toLowerCase()}.`;
  if (!q.demande && p.activite.trim().length < 3) return "Précisez votre métier.";
  if (q.demande?.cle === "zone" && p.activite.trim().length < 3) return "Précisez votre métier.";
  return null;
}
