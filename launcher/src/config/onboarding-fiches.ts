/**
 * Fiches que l'assistant de paramétrage sait proposer.
 *
 * ── Pourquoi ce fichier existe séparément ───────────────────────────────────
 *
 * Les champs sont nécessaires des DEUX côtés : le serveur les injecte dans la
 * consigne du modèle, l'écran de relecture les affiche. Les laisser dans
 * `lib/onboarding/assistant.ts`, marqué `server-only`, faisait échouer la
 * compilation du composant client.
 *
 * ── Chaque fiche déclare OÙ elle va ─────────────────────────────────────────
 *
 * Un dirigeant qui dépose son fichier clients veut savoir ce qui va se passer.
 * « 42 fiches créées » ne lui dit rien ; « 42 clients dans votre CRM, où vous
 * les retrouverez pour suivre vos affaires » lui dit tout. La destination fait
 * donc partie du registre, au même titre que les champs — et elle est affichée
 * avant toute création, pas après.
 */

export type NatureFiche = "client" | "fournisseur" | "article" | "salarie";

/** Logiciel de destination, tel que le client le connaît dans sa barre. */
export type LogicielCible = "erp" | "rh";

export interface ChampFiche {
  cle: string;
  libelle: string;
}

export interface FicheProposee {
  nature: NatureFiche;
  champs: Record<string, string>;
  /** Ligne d'origine, pour que le client puisse vérifier. */
  source?: string;
}

export interface DefinitionFiche {
  /**
   * Fonctionnalité de forfait exigée pour que la fiche soit CRÉABLE.
   *
   * ⚠️  Toutes en exigent une payante, et ce n'est pas un choix commercial :
   *     `Customer`, `Supplier` et `Item` sont des documents ERPNext, `Employee`
   *     un document HRMS. Sur un espace Freemium, ces applications ne sont même
   *     pas INSTALLÉES — l'import n'échouerait pas, il n'aurait nulle part où
   *     écrire.
   */
  feature: "erp" | "rh";
  /** Au singulier, tel qu'on nomme une fiche isolée. */
  singulier: string;
  /** Au pluriel, pour les regroupements. */
  pluriel: string;
  logiciel: LogicielCible;
  /** Écran exact où la fiche apparaîtra, pour que le client puisse aller voir. */
  ecran: string;
  cheminEcran: string;
  /** À quoi elle servira, en une phrase, dans les mots du client. */
  usage: string;
  champs: ChampFiche[];
}

export const LOGICIELS: Record<
  LogicielCible,
  { nom: string; couleur: string; description: string }
> = {
  erp: {
    nom: "Gestion (ERP)",
    couleur: "bg-amber-50 text-amber-800 border-amber-200",
    description: "Devis, factures, achats et stock",
  },
  rh: {
    nom: "Ressources humaines",
    couleur: "bg-purple-50 text-purple-800 border-purple-200",
    description: "Salariés, congés et paie",
  },
};

export const DEFINITIONS: Record<NatureFiche, DefinitionFiche> = {
  client: {
    singulier: "Client",
    pluriel: "Clients",
    // `Customer` est un document ERPNext, pas du CRM Frappe. On annonce donc la
    // Gestion — la dire « CRM » serait plus flatteur et faux : sur un forfait
    // sans ERP, la fiche n'existerait nulle part.
    logiciel: "erp",
    feature: "erp",
    ecran: "Gestion › Clients",
    cheminEcran: "/erp/clients",
    usage:
      "Ils alimenteront vos devis et factures, et le CRM s'appuie dessus pour suivre vos affaires.",
    champs: [
      { cle: "nom", libelle: "Raison sociale ou nom du client" },
      { cle: "email", libelle: "E-mail" },
      { cle: "telephone", libelle: "Téléphone" },
      { cle: "ville", libelle: "Ville" },
      { cle: "siret", libelle: "SIRET ou n° de TVA" },
    ],
  },
  fournisseur: {
    singulier: "Fournisseur",
    pluriel: "Fournisseurs",
    logiciel: "erp",
    feature: "erp",
    ecran: "Gestion › Fournisseurs",
    cheminEcran: "/erp/fournisseurs",
    usage: "Ils alimenteront vos commandes d'achat et vos factures fournisseurs.",
    champs: [
      { cle: "nom", libelle: "Raison sociale du fournisseur" },
      { cle: "email", libelle: "E-mail" },
      { cle: "telephone", libelle: "Téléphone" },
      { cle: "ville", libelle: "Ville" },
    ],
  },
  article: {
    singulier: "Article",
    pluriel: "Articles",
    logiciel: "erp",
    feature: "erp",
    ecran: "Gestion › Articles",
    cheminEcran: "/erp/articles",
    usage:
      "Ils apparaîtront dans la liste déroulante de vos devis et factures, avec leur prix.",
    champs: [
      { cle: "nom", libelle: "Désignation de l'article" },
      { cle: "reference", libelle: "Référence interne" },
      { cle: "prix", libelle: "Prix de vente unitaire HT" },
      { cle: "unite", libelle: "Unité (pièce, heure, kg…)" },
    ],
  },
  salarie: {
    singulier: "Salarié",
    pluriel: "Salariés",
    logiciel: "rh",
    feature: "rh",
    ecran: "RH › Salariés",
    cheminEcran: "/rh/salaries",
    usage:
      "Ils pourront poser des congés, saisir leurs heures et figurer sur vos plannings.",
    champs: [
      { cle: "prenom", libelle: "Prénom" },
      { cle: "nom", libelle: "Nom" },
      { cle: "poste", libelle: "Intitulé du poste" },
      { cle: "email", libelle: "E-mail professionnel" },
    ],
  },
};

/** Vue par champ, forme historique conservée pour la consigne du modèle. */
export const CHAMPS_PAR_NATURE: Record<NatureFiche, ChampFiche[]> = Object.fromEntries(
  (Object.keys(DEFINITIONS) as NatureFiche[]).map((n) => [n, DEFINITIONS[n].champs]),
) as Record<NatureFiche, ChampFiche[]>;

/** Libellés au pluriel, pour les regroupements. */
export const LIBELLES_NATURE: Record<NatureFiche, string> = Object.fromEntries(
  (Object.keys(DEFINITIONS) as NatureFiche[]).map((n) => [n, DEFINITIONS[n].pluriel]),
) as Record<NatureFiche, string>;

export function champsDe(nature: NatureFiche): ChampFiche[] {
  return DEFINITIONS[nature]?.champs ?? [];
}

export function definitionDe(nature: NatureFiche): DefinitionFiche | undefined {
  return DEFINITIONS[nature];
}

/**
 * Regroupe des fiches par logiciel de destination.
 *
 * C'est la forme que l'écran de relecture attend : le client raisonne par
 * logiciel (« qu'est-ce qui arrive dans mon CRM ? »), pas par type de document.
 */
export function grouperParLogiciel(
  fiches: FicheProposee[],
): { logiciel: LogicielCible; natures: { nature: NatureFiche; nombre: number }[]; total: number }[] {
  const parLogiciel = new Map<LogicielCible, Map<NatureFiche, number>>();

  for (const f of fiches) {
    const def = DEFINITIONS[f.nature];
    if (!def) continue;
    const natures = parLogiciel.get(def.logiciel) ?? new Map<NatureFiche, number>();
    natures.set(f.nature, (natures.get(f.nature) ?? 0) + 1);
    parLogiciel.set(def.logiciel, natures);
  }

  return [...parLogiciel.entries()].map(([logiciel, natures]) => ({
    logiciel,
    natures: [...natures.entries()].map(([nature, nombre]) => ({ nature, nombre })),
    total: [...natures.values()].reduce((a, b) => a + b, 0),
  }));
}

/**
 * Fiches créables avec un forfait donné.
 *
 * Un forfait Freemium n'inclut ni ERP ni RH : AUCUNE fiche n'y est importable,
 * et les applications correspondantes ne sont pas même installées sur le site.
 * Le dire avant l'inscription vaut mieux qu'un import silencieusement vide.
 */
export function naturesImportables(
  aErp: boolean,
  aRh: boolean,
): NatureFiche[] {
  return (Object.keys(DEFINITIONS) as NatureFiche[]).filter((n) => {
    const f = DEFINITIONS[n].feature;
    return f === "erp" ? aErp : aRh;
  });
}
