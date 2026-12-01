"use client";

import { useState } from "react";

import { VueDuRegistre, type EtatDuRegistre } from "@/components/crm/registre-de-la-fiche";
import type { Candidat } from "@/lib/registre/candidat";
import type { Ajout, Cible } from "@/lib/registre/completer";

/**
 * « Compléter », sur la planche : l'écran RÉEL (`VueDuRegistre`), nourri
 * d'entreprises inventées. Les gestes n'écrivent nulle part.
 *
 * Tout est fictif : raisons sociales, personnes, adresses, chiffres.
 *
 * ⚠️  Les candidats sont écrits À LA MAIN, dans la forme que rend
 *     `lireCandidat` : la lire ici tirerait les nomenclatures du registre
 *     (60 Ko) dans le navigateur. La lecture, elle, est éprouvée par les essais
 *     (`tests/registre-completer.test.mts`).
 */

const candidat = (c: Partial<Candidat> & Pick<Candidat, "siren" | "nom" | "rue" | "codePostal" | "ville">): Candidat => ({
  siret: `${c.siren}00012`,
  forme: "Société à responsabilité limitée (sans autre indication)",
  naf: "43.32A",
  activite: "Travaux de menuiserie bois et PVC",
  adresse: `${c.rue} ${c.codePostal} ${c.ville}`,
  departement: c.codePostal.slice(0, 2),
  effectif: "",
  anneeDeLEffectif: "",
  creation: "",
  cessee: false,
  etablissements: 1,
  taille: "",
  sansSalarie: false,
  chiffre: null,
  dirigeants: [],
  ...c,
});

const MENUISERIE = candidat({
  siren: "900000001",
  nom: "MENUISERIE DU BOURG-TEMOIN",
  rue: "3 RUE DE L'EGLISE",
  codePostal: "14400",
  ville: "BOURG-TEMOIN",
  effectif: "6 à 9 salariés",
  anneeDeLEffectif: "2023",
  taille: "1-10",
  creation: "1998",
  etablissements: 2,
  chiffre: { annee: "2023", montant: 397597 },
  dirigeants: [
    { nom: "Camille LASSERRE", qualite: "Gérant" },
    { nom: "Alix LASSERRE", qualite: "Gérant" },
  ],
});

const HOMONYME = candidat({
  siren: "900000002",
  nom: "MENUISERIE DU BOURG",
  forme: "SAS, société par actions simplifiée",
  naf: "16.23Z",
  activite: "Fabrication de charpentes et d’autres menuiseries",
  rue: "ZA DES ESSAIS",
  codePostal: "50100",
  ville: "PORT-TEMOIN",
  effectif: "20 à 49 salariés",
  anneeDeLEffectif: "2023",
  taille: "11-50",
  creation: "2011",
  chiffre: { annee: "2024", montant: 2840000 },
  dirigeants: [{ nom: "Dominique MARCHETTI", qualite: "Président de SAS" }],
});

const CESSEE = candidat({
  siren: "900000003",
  nom: "MENUISERIE BOURG ET FILS",
  rue: "12 ROUTE DE L'ATELIER",
  codePostal: "61000",
  ville: "VAL-TEMOIN",
  sansSalarie: true,
  creation: "1987",
  cessee: true,
  etablissements: 0,
  dirigeants: [{ nom: "Eden ROUSSELIN", qualite: "Liquidateur" }],
});

/** Un artisan seul : ni salarié déclaré, ni comptes publiés. */
const ARTISAN = candidat({
  siren: "900000004",
  nom: "LASSERRE CAMILLE",
  forme: "Entrepreneur individuel",
  rue: "7 LOTISSEMENT DES ESSAIS",
  codePostal: "14400",
  ville: "BOURG-TEMOIN",
  sansSalarie: true,
  creation: "2019",
});

const AJOUTS: Record<string, Ajout> = {
  tout: { remplis: ["l'effectif", "le chiffre d'affaires", "l'adresse"], gardes: [], note: "creee", refusDesChamps: null },
  garde: { remplis: ["le chiffre d'affaires"], gardes: ["l'effectif", "l'adresse"], note: "mise-a-jour", refusDesChamps: null },
  refus: { remplis: ["l'effectif"], gardes: [], note: "creee", refusDesChamps: "Le champ « Prénom » est obligatoire." },
};

const CAS = [
  { cle: "repos", libelle: "Au repos" },
  { cle: "fiche", libelle: "Une entreprise trouvée" },
  { cle: "siren", libelle: "Retrouvée par son SIREN" },
  { cle: "choix", libelle: "Plusieurs homonymes" },
  { cle: "artisan", libelle: "Artisan seul" },
  { cle: "cessee", libelle: "Entreprise cessée" },
  { cle: "fait", libelle: "Ajoutée" },
  { cle: "garde", libelle: "Ajoutée, saisie gardée" },
  { cle: "refus", libelle: "Champs refusés" },
  { cle: "aucune", libelle: "Aucune entreprise" },
  { cle: "sans-nom", libelle: "Piste sans entreprise" },
  { cle: "entreprise", libelle: "Sur une entreprise" },
  { cle: "recherche", libelle: "Recherche" },
  { cle: "panne", libelle: "Le registre ne répond pas" },
] as const;

type Cas = (typeof CAS)[number]["cle"];

function etatDe(cas: Cas): EtatDuRegistre {
  const fiche = (candidat: Candidat, parSiren = false): EtatDuRegistre => ({ phase: "fiche", candidat, parSiren });
  switch (cas) {
    case "repos":
      return { phase: "repos" };
    case "fiche":
    case "entreprise":
      return fiche(MENUISERIE);
    case "siren":
      return fiche(MENUISERIE, true);
    case "choix":
      return { phase: "choix", candidats: [MENUISERIE, HOMONYME, CESSEE], cherche: true };
    case "artisan":
      return fiche(ARTISAN);
    case "cessee":
      return fiche(CESSEE);
    case "fait":
      return { phase: "fait", candidat: MENUISERIE, ajout: AJOUTS.tout };
    case "garde":
      return { phase: "fait", candidat: MENUISERIE, ajout: AJOUTS.garde };
    case "refus":
      return { phase: "fait", candidat: MENUISERIE, ajout: AJOUTS.refus };
    case "aucune":
      return { phase: "choix", candidats: [], cherche: true };
    case "sans-nom":
      return { phase: "choix", candidats: [], cherche: false };
    case "recherche":
      return { phase: "recherche" };
    case "panne":
      return { phase: "panne" };
  }
}

export function TemoinRegistre() {
  const [cas, setCas] = useState<Cas>("repos");
  const [etat, setEtat] = useState<EtatDuRegistre>(etatDe("repos"));
  const [termes, setTermes] = useState("Menuiserie du Bourg");
  const cible: Cible = cas === "entreprise" ? "entreprise" : "piste";
  const apres = (ms: number, f: () => void) => window.setTimeout(f, ms);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-1.5">
        {CAS.map((c) => (
          <button
            key={c.cle}
            type="button"
            onClick={() => {
              setCas(c.cle);
              setEtat(etatDe(c.cle));
              setTermes(c.cle === "sans-nom" ? "" : "Menuiserie du Bourg");
            }}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${cas === c.cle ? "bg-ink text-white" : "border border-line bg-surface text-ink-muted hover:text-ink"}`}
          >
            {c.libelle}
          </button>
        ))}
      </div>
      <div className="max-w-3xl">
        <VueDuRegistre
          cible={cible}
          etat={etat}
          termes={termes}
          ajouts={cas === "entreprise" ? ["l'effectif", "le chiffre d'affaires"] : cas === "siren" ? ["une note"] : ["l'effectif", "le chiffre d'affaires", "l'adresse", "une note"]}
          surCompleter={() => {
            setEtat({ phase: "recherche" });
            apres(900, () => setEtat(etatDe("choix")));
          }}
          surTermes={setTermes}
          surChercher={() => {
            setEtat({ phase: "recherche" });
            apres(900, () => setEtat(etatDe("choix")));
          }}
          surChoisir={(candidat) => setEtat({ phase: "fiche", candidat, parSiren: false })}
          surAutre={() => setEtat(etatDe("choix"))}
          surAjouter={() => {
            if (etat.phase !== "fiche") return;
            const { candidat } = etat;
            setEtat({ ...etat, envoi: true });
            apres(1000, () => setEtat({ phase: "fait", candidat, ajout: AJOUTS.tout }));
          }}
        />
      </div>
    </div>
  );
}
