/**
 * Les paramètres, rangés par thème (19/10/2026).
 *
 * Demande de l'éditeur : « savoir exactement où trouver les choses par thème,
 * pas juste avoir une grande page où il faut scroller ». La page unique
 * empilait le compte, l'équipe, la consommation, les accès, l'entreprise, la
 * messagerie, le pointage et la suppression de l'espace : on ne trouvait une
 * chose qu'en la cherchant des yeux.
 *
 * Ce module est la SEULE liste : le sommaire (`/settings`) et le menu latéral
 * de chaque page de réglage la lisent, ils ne peuvent donc pas se contredire.
 *
 * ── Le moins possible à lire (19/10/2026, second temps) ─────────────────────
 *
 * « Il y a beaucoup d'information, il faut simplifier le plus possible » :
 * quatre thèmes au lieu de sept, un titre par tuile et rien d'autre. Les
 * règles de tri n'ont plus de tuile — elles se règlent depuis la messagerie,
 * dont la colonne des boîtes y mène.
 *
 * ── Ce qu'il ne fait pas ────────────────────────────────────────────────────
 *
 * Il ne protège rien. Une entrée « dirigeant » n'est pas montrée à un salarié
 * parce qu'elle le mènerait à un refus ; le refus réel vient de chaque page et
 * de chaque route (`requireManager()`, `notFound()`).
 *
 * Module PUR : aucun accès réseau ni base, utilisable côté client, et testé.
 */

export type IconeParametre =
  | "profil"
  | "bureau"
  | "equipe"
  | "acces"
  | "consommation"
  | "pointage"
  | "abonnement"
  | "entreprise"
  | "metier"
  | "facture"
  | "mail"
  | "seances"
  | "suppression"
  | "support";

export interface EntreeParametre {
  href: string;
  titre: string;
  icone: IconeParametre;
  /** La couleur de la tuile — un aplat depuis le 21/10/2026 —, écrite en entier pour Tailwind. */
  degrade: string;
  /** Réservée au Dirigeant (un salarié y rencontrerait un refus). */
  dirigeant?: boolean;
  /** Dépend de l'ERP : montrée, mais marquée, quand le forfait ne l'a pas. */
  erp?: boolean;
  /** Dépend de Sessions IA : la page n'existe pas sans elle. */
  sessions?: boolean;
  /** Une page hors de la coquille (`<a>` et non `Link`). */
  externe?: boolean;
  /** Masquée DANS l'application de bureau, qui proposerait d'installer ce qui l'est déjà. */
  horsApplication?: boolean;
}

export interface ThemeParametres {
  id: string;
  titre: string;
  entrees: EntreeParametre[];
}

export const THEMES_PARAMETRES: readonly ThemeParametres[] = [
  {
    id: "compte",
    titre: "Mon compte",
    entrees: [
      {
        href: "/settings/profil",
        titre: "Mon profil",
        icone: "profil",
        degrade: "bg-[#2c6bd1]",
      },
      {
        href: "/settings/messagerie",
        titre: "Boîtes mail",
        icone: "mail",
        degrade: "bg-[#d9483f]",
      },
      {
        href: "/telecharger",
        titre: "Application de bureau",
        icone: "bureau",
        degrade: "bg-[#475467]",
        externe: true,
        horsApplication: true,
      },
      {
        href: "/settings/support",
        titre: "Support",
        icone: "support",
        degrade: "bg-[#16896a]",
      },
    ],
  },
  {
    id: "equipe",
    titre: "Équipe",
    entrees: [
      {
        href: "/settings/equipe",
        titre: "Membres et rôles",
        icone: "equipe",
        degrade: "bg-[#5b4bc4]",
      },
      {
        href: "/settings/acces",
        titre: "Accès aux écrans",
        icone: "acces",
        degrade: "bg-[#9b3fb5]",
        dirigeant: true,
      },
      {
        href: "/settings/consommation",
        titre: "Consommation",
        icone: "consommation",
        degrade: "bg-[#d97a12]",
        dirigeant: true,
      },
      {
        href: "/settings/pointage",
        titre: "Pointage",
        icone: "pointage",
        degrade: "bg-[#0f8a7e]",
        dirigeant: true,
      },
    ],
  },
  {
    id: "abonnement",
    titre: "Abonnement",
    entrees: [
      {
        href: "/settings/billing",
        titre: "Abonnement et crédits",
        icone: "abonnement",
        degrade: "bg-[#c83a64]",
      },
    ],
  },
  {
    id: "entreprise",
    titre: "Entreprise",
    entrees: [
      {
        href: "/settings/entreprise",
        titre: "Votre entreprise",
        icone: "entreprise",
        degrade: "bg-[#2f4fb0]",
        dirigeant: true,
        erp: true,
      },
      {
        href: "/settings/metier",
        titre: "Votre métier",
        icone: "metier",
        degrade: "bg-[#4d8a1f]",
        dirigeant: true,
        erp: true,
      },
      {
        href: "/settings/facturation-electronique",
        titre: "Facturation électronique",
        icone: "facture",
        degrade: "bg-[#0e7490]",
        dirigeant: true,
        erp: true,
      },
      {
        href: "/settings/sessions",
        titre: "Confidentialité des séances",
        icone: "seances",
        degrade: "bg-[#127a7a]",
        dirigeant: true,
        sessions: true,
      },
      {
        href: "/settings/espace",
        titre: "Supprimer l'espace",
        icone: "suppression",
        degrade: "bg-[#c0362c]",
        dirigeant: true,
      },
    ],
  },
];

export interface ContexteParametres {
  dirigeant: boolean;
  /** Le forfait ouvre-t-il Sessions IA ? */
  sessions: boolean;
  /** La page est-elle lue DANS l'application de bureau ? */
  dansApplication: boolean;
}

/** Les thèmes que CETTE personne a à voir ; un thème vide disparaît. */
export function themesPour(ctx: ContexteParametres): ThemeParametres[] {
  return THEMES_PARAMETRES.map((t) => ({
    ...t,
    entrees: t.entrees.filter(
      (e) =>
        (!e.dirigeant || ctx.dirigeant) &&
        (!e.sessions || ctx.sessions) &&
        (!e.horsApplication || !ctx.dansApplication),
    ),
  })).filter((t) => t.entrees.length > 0);
}

/**
 * L'entrée qui correspond à une adresse : la plus longue qui la préfixe, pour
 * que « /settings/messagerie/tri » reste sous « Boîtes mail », et qu'une page
 * voisine au nom plus court ne l'emporte pas.
 */
export function entreeActive(chemin: string, themes: readonly ThemeParametres[]): string | null {
  let meilleure: string | null = null;
  for (const t of themes) {
    for (const e of t.entrees) {
      if (e.externe) continue;
      if ((chemin === e.href || chemin.startsWith(`${e.href}/`)) && (!meilleure || e.href.length > meilleure.length)) {
        meilleure = e.href;
      }
    }
  }
  return meilleure;
}
