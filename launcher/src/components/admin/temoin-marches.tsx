"use client";

import { useState } from "react";

import type { AnnonceAffichee, EtatDeCarte } from "@/components/crm/marches/annonce-carte";
import { VueDesMarches, type BougeAffiche, type DonneesDesMarches, type Phase, type Vue } from "@/components/crm/marches/marches-publics";
import { VueDeQuiGagne, type DonneesDesGagnants } from "@/components/crm/marches/qui-gagne";
import { lireAnnonce, urlDeLAvis } from "@/lib/marches/annonce";
import { classement, lireResultat } from "@/lib/marches/attribution";
import type { FaitsDuMarche, FicheDeMarche, Pertinence } from "@/lib/marches/fiche-type";
import { PROFIL_VIDE, type ProfilMarches } from "@/lib/marches/profil";
import type { ResumeDAvis } from "@/lib/marches/resume-type";
import { appliquerLesSuites, type Suite } from "@/lib/marches/suites";
import { noter, resumer } from "@/lib/marches/tri";

/**
 * Les marchés publics du CRM, sur la planche : l'écran RÉEL (`VueDesMarches`),
 * nourri d'annonces inventées et de gestes qui n'écrivent nulle part.
 *
 * Tout est fictif — acheteurs, objets, résumé. La forme, elle, est celle du
 * portail : chaque annonce passe par `lireAnnonce` et `noter`, comme en vrai.
 */

const MENUISIER: ProfilMarches = { descripteurs: [222, 363, 414, 57], departements: ["14", "27", "50", "61", "76"], types: [], siege: "14" };
const AUJOURDHUI = new Date("2026-10-12T10:00:00+02:00");

const LIGNES = [
  { idweb: "26-90001", objet: "Remplacement des menuiseries extérieures de l'école des Trois Vallons", nomacheteur: "Commune de Saint-Exemple-sur-Mer", dateparution: "2026-10-09", datelimitereponse: "2026-11-06T12:00:00+01:00", code_departement: ["14"], descripteur_code: ["222"], type_marche: ["TRAVAUX"], famille_libelle: "Marchés <90 k€ (MAPA)", etat: "INITIAL" },
  { idweb: "26-90002", objet: "Réfection de la charpente et de la couverture de la halle aux grains - relance du lot 2 - suite à déclaration sans suite", nomacheteur: "Communauté de communes du Val Fictif", dateparution: "2026-10-10", datelimitereponse: "2026-10-30T16:00:00+01:00", code_departement: ["14"], descripteur_code: ["57", "74", "372"], type_marche: ["TRAVAUX"], famille_libelle: "Marchés entre 90 k€ et seuils européens", etat: "INITIAL" },
  { idweb: "26-90003", objet: "Fourniture et pose de stores et de volets roulants dans les bâtiments communaux", nomacheteur: "Ville de Port-Inventé", dateparution: "2026-10-07", datelimitereponse: "2026-10-16T12:00:00+02:00", code_departement: ["50"], descripteur_code: ["414", "222"], type_marche: ["TRAVAUX"], famille_libelle: "Marchés <90 k€ (MAPA)", etat: "RECTIFICATIF" },
  { idweb: "26-90004", objet: "Réhabilitation de l'ancienne mairie en maison des associations — 9 lots", nomacheteur: "Commune de Bourg-Témoin", dateparution: "2026-10-05", datelimitereponse: "2026-11-19T12:00:00+01:00", code_departement: ["61"], descripteur_code: ["144", "222", "270", "308", "264", "105", "63"], type_marche: ["TRAVAUX"], famille_libelle: "Marchés entre 90 k€ et seuils européens", etat: "INITIAL" },
  { idweb: "26-90005", objet: "Remplacement des vitrages de la piscine intercommunale", nomacheteur: "Syndicat intercommunal de la Baie Imaginaire", dateparution: "2026-10-11", datelimitereponse: "2026-10-14T17:00:00+02:00", code_departement: ["76"], descripteur_code: ["363"], type_marche: ["TRAVAUX"], famille_libelle: "Marchés <90 k€ (MAPA)", etat: "INITIAL" },
  { idweb: "26-90006", objet: "Construction d'un groupe scolaire de douze classes — lot menuiseries intérieures bois", nomacheteur: "Département de l'Exemple", dateparution: "2026-10-02", datelimitereponse: "2026-12-04T12:00:00+01:00", code_departement: ["27", "76"], descripteur_code: ["222", "63"], type_marche: ["TRAVAUX"], famille_libelle: "Marchés européens", etat: "INITIAL" },
] as const;

const ANNONCES: AnnonceAffichee[] = LIGNES.map((l) => lireAnnonce(l))
  .filter((a) => a !== null)
  .map((a) => ({ ...noter(a, MENUISIER, AUJOURDHUI), suivi: null }));

// ── La veille : des rectificatifs inventés, appliqués par le VRAI code (`appliquerLesSuites`) ──
const suite = (s: Pick<Suite, "id" | "genre" | "parution" | "cibles"> & Partial<Suite>): Suite => ({ echeance: null, instant: null, republie: false, url: urlDeLAvis(s.id), ...s });
const SUITES: Record<string, Suite[]> = {
  // Une date limite repoussée de deux semaines, dite sans ambiguïté.
  "26-90002": [suite({ id: "26-91100", genre: "rectificatif", parution: "2026-10-11", cibles: ["26-90002"], echeance: { jour: "2026-11-13", heure: "16:00" }, instant: "2026-11-13T16:00:00.000Z" })],
  // Un rectificatif dont la date ne se lit pas : la carte le signale, sans rien affirmer.
  "26-90004": [suite({ id: "26-91207", genre: "rectificatif", parution: "2026-10-09", cibles: ["26-90004"] })],
};
const ANNONCES_VEILLEES: AnnonceAffichee[] = LIGNES.map((l) => lireAnnonce(l))
  .filter((a) => a !== null)
  .map((a) => ({ ...noter(appliquerLesSuites(a, SUITES[a.id] ?? []), MENUISIER, AUJOURDHUI), suivi: null }));
const NOUVEAUX: ReadonlySet<string> = new Set(["26-90005", "26-90002"]);
const BOUGES: BougeAffiche[] = [
  { annonce: "26-88012", affaire: "CRM-DEAL-2026-00031", motif: "rectifie", le: "2026-10-12T06:10:00.000Z", objet: "Rénovation des menuiseries du collège des Embruns" },
  { annonce: "26-87440", affaire: "CRM-DEAL-2026-00027", motif: "annule", le: "2026-10-11T18:10:00.000Z", objet: "Aménagement de la salle des fêtes de Bourg-Témoin — lot 3" },
];

// ── « Qui gagne » : des résultats inventés, dans la forme des avis nationaux (le gabarit d'une plateforme) ──
const resultat = (id: string, objet: string, acheteur: string, date: string, blocs: [string, string, string, string][]) =>
  lireResultat({
    idweb: id,
    objet,
    nomacheteur: acheteur,
    dateparution: date,
    donnees: JSON.stringify({ FNSimple: { attribution: { attributionMarche: blocs.map(([offres, numero, titulaire, montant]) => `Nombre d'offres reçues : ${offres}\nDate d'attribution : 01/01/26\nMarché n° : ${numero}\n${titulaire}\nMontant Ht  : ${montant} Euros`).join("\n") } } }),
  })!;
const RESULTATS = [
  resultat("26-81204", "Remplacement des menuiseries du gymnase municipal", "Ville de Port-Inventé", "2026-09-22", [["4", "2026-031", "MENUISERIE DES DEUX MARÉES, 14000 Port-Inventé", "148 200,00"]]),
  resultat("26-77310", "Réhabilitation du groupe scolaire — lots 4 et 5", "Commune de Bourg-Témoin", "2026-07-08", [["3", "2026-12-04", "ATELIER BOIS TÉMOIN, 61000 Bourg-Témoin", "96 400,00"], ["2", "2026-12-05", "MENUISERIE DES DEUX MARÉES, 14000 Port-Inventé", "41 750,00"]]),
  resultat("26-60118", "Fourniture et pose de volets roulants", "Communauté de communes du Val Fictif", "2026-05-19", [["5", "2026-07", "Stores et Fermetures du Bocage SARL, 50000 Ville-Exemple", "28 900,00"]]),
  resultat("26-41876", "Aménagement de la médiathèque — menuiseries intérieures", "Département de l'Exemple", "2026-03-11", [["6", "2026-A-118", "ATELIER BOIS TÉMOIN, 61000 Bourg-Témoin", "212 000,00"]]),
  resultat("25-131400", "Remplacement de portes coupe-feu dans les collèges", "Département de l'Exemple", "2025-12-02", [["2", "2025-B-077", "Menuiserie des Deux Marées, 14000 Port-Inventé", "67 300,00"]]),
  resultat("25-118233", "Entretien des menuiseries des bâtiments communaux", "Commune de Saint-Exemple-sur-Mer", "2025-10-20", [["1", "2025-19", "SARL Charpentes de l'Orne, 61000 Bourg-Témoin", "18 600,00"]]),
];
const GAGNANTS: DonneesDesGagnants = { profil: MENUISIER, depuis: "2024-10-12", total: 118, lus: 60, ...classement(RESULTATS), nommes: 39, muets: 21, resultats: RESULTATS };

const RESUME: ResumeDAvis = {
  enBref: "La commune fait remplacer les fenêtres et les portes extérieures de son école primaire. Les travaux se font pendant les vacances scolaires.",
  lots: [],
  criteres: ["Prix : 60 %", "Valeur technique (mémoire, références, planning) : 40 %"],
  aRemettre: ["Mémoire technique", "Trois références de moins de cinq ans", "Qualification Qualibat 3511 ou équivalent", "Visite du site obligatoire, sur rendez-vous"],
  dates: ["Visites : du 13 au 24 octobre 2026", "Remise des offres : 6 novembre 2026 à 12 h", "Début des travaux : 21 décembre 2026"],
  montant: "",
  duree: "Six semaines",
  aSurveiller: ["La visite est obligatoire : sans attestation, l'offre est écartée.", "Travaux en site occupé hors vacances scolaires : interdits."],
};

// ── L'assistant : des fiches et des avis inventés, dans la forme de ceux que le vrai modèle rend ──
const faits = (f: Partial<FaitsDuMarche>): FaitsDuMarche => ({ montant: "", duree: "", lots: 0, jugement: { valeur: "", precision: "" }, visite: false, ...f });
const FICHES: Record<string, { fiche: FicheDeMarche | null; pertinence: Pertinence | null }> = {
  "26-90001": {
    fiche: { titre: "Fenêtres et portes neuves pour une école", enClair: "La commune de Saint-Exemple-sur-Mer fait remplacer les menuiseries extérieures de l'école des Trois Vallons.", pourQui: "Pour un menuisier poseur", faits: faits({ duree: "2 mois", jugement: { valeur: "60 %", precision: "Prix, puis Valeur technique 40 %" } }) },
    pertinence: { avis: "oui", raison: "Fabrication et pose de menuiseries extérieures, votre métier" },
  },
  "26-90002": {
    fiche: { titre: "Charpente et couverture d'une halle à refaire", enClair: "La communauté de communes du Val Fictif fait refaire la charpente et la couverture de la halle aux grains.", pourQui: "Pour un charpentier couvreur", faits: faits({ montant: "240 000 € estimés", duree: "5 mois", visite: true }) },
    pertinence: { avis: "non", raison: "Charpente et couverture, que vous ne faites pas" },
  },
  "26-90003": {
    fiche: { titre: "Stores et volets roulants pour les bâtiments communaux", enClair: "La ville de Port-Inventé achète et fait poser des stores et des volets roulants dans ses bâtiments.", pourQui: "Pour un poseur de stores et de fermetures", faits: faits({ montant: "60 000 € au plus", duree: "12 mois" }) },
    pertinence: { avis: "peut-etre", raison: "Pose de fermetures, voisine de la menuiserie" },
  },
  "26-90004": {
    fiche: { titre: "Ancienne mairie transformée en maison des associations", enClair: "La commune de Bourg-Témoin fait réhabiliter son ancienne mairie pour en faire une maison des associations.", pourQui: "Pour des entreprises du bâtiment, corps d'état séparés", faits: faits({ montant: "355 000 € estimés", lots: 3, jugement: { valeur: "Selon le lot", precision: "Les critères changent d'un lot à l'autre" } }) },
    pertinence: { avis: "peut-etre", raison: "Un lot de menuiseries extérieures parmi trois" },
  },
  // Refusée deux fois : les faits lus de l'avis restent, sans explication.
  "26-90005": { fiche: { titre: "", enClair: "", pourQui: "", faits: faits({ duree: "3 semaines" }) }, pertinence: null },
  // Pas encore écrite.
  "26-90006": { fiche: null, pertinence: null },
};
const avecLAssistant = (annonces: AnnonceAffichee[], ecrites: boolean): AnnonceAffichee[] => annonces.map((a) => ({ ...a, fiche: ecrites ? (FICHES[a.id]?.fiche ?? null) : null, pertinence: ecrites ? (FICHES[a.id]?.pertinence ?? null) : null }));

const donnees = (suite: Partial<DonneesDesMarches>): DonneesDesMarches => ({
  vue: "pour-vous",
  profil: MENUISIER,
  regle: false,
  deduit: { metiersDApres: "naf", departementDuSiege: "14" },
  aRegler: false,
  dirigeant: true,
  annonces: ANNONCES,
  resume: resumer(ANNONCES),
  total: ANNONCES.length,
  tronque: false,
  lueLe: AUJOURDHUI.getTime(),
  compte: { suivies: 0, ecartees: 0 },
  ...suite,
});

const CAS = [
  { cle: "assistant", libelle: "Avec l'assistant" },
  { cle: "assistant-ecrit", libelle: "L'assistant écrit" },
  { cle: "liste", libelle: "La liste" },
  { cle: "veille", libelle: "Du nouveau, des dates rectifiées" },
  { cle: "veille-muette", libelle: "Rectificatifs illisibles" },
  { cle: "salarie", libelle: "Vue d'un salarié" },
  { cle: "a-regler", libelle: "Métier inconnu" },
  { cle: "vide", libelle: "Aucun marché" },
  { cle: "panne", libelle: "Le BOAMP ne répond pas" },
  { cle: "chargement", libelle: "Chargement" },
] as const;
type Cas = (typeof CAS)[number]["cle"];

export function TemoinMarches() {
  const [cas, setCas] = useState<Cas>("assistant");
  const [metier, setMetier] = useState("");
  const [vue, setVue] = useState<Vue>("pour-vous");
  const [reglage, setReglage] = useState(false);
  const [profil, setProfil] = useState<ProfilMarches>(MENUISIER);
  const [regle, setRegle] = useState(false);
  const [cartes, setCartes] = useState<Record<string, EtatDeCarte>>({});
  const [suivis, setSuivis] = useState<Record<string, string>>({});
  const [ecartes, setEcartes] = useState<string[]>([]);

  const surCarte = (id: string, suite: EtatDeCarte) => setCartes((c) => ({ ...c, [id]: { ...c[id], ...suite } }));
  const apres = (ms: number, f: () => void) => window.setTimeout(f, ms);

  const veille = cas === "veille" || cas === "veille-muette";
  const toutes = (cas === "veille" ? ANNONCES_VEILLEES : ANNONCES).map((a) => ({ ...a, suivi: suivis[a.id] ? { etat: "suivie" as const, affaire: suivis[a.id] } : ecartes.includes(a.id) ? { etat: "ecartee" as const, affaire: null } : null }));
  const visibles = vue === "suivies" ? toutes.filter((a) => a.suivi?.etat === "suivie") : vue === "ecartees" ? toutes.filter((a) => ecartes.includes(a.id)) : toutes.filter((a) => !ecartes.includes(a.id) || cartes[a.id]?.ecartee);
  const compte = { suivies: Object.keys(suivis).length, ecartees: ecartes.length };

  const etat: Phase =
    cas === "chargement"
      ? { phase: "chargement" }
      : cas === "panne"
        ? { phase: "panne", sature: false }
        : {
            phase: "pret",
            d:
              cas === "a-regler"
                ? donnees({ profil: PROFIL_VIDE, deduit: { metiersDApres: null, departementDuSiege: null }, aRegler: true, annonces: [], resume: { total: 0, cetteSemaine: 0 }, total: 0 })
                : cas === "vide"
                  ? donnees({ annonces: [], resume: { total: 0, cetteSemaine: 0 }, total: 0, profil, regle })
                  : donnees({
                      vue,
                      profil,
                      regle,
                      deduit: regle ? null : { metiersDApres: "naf", departementDuSiege: "14" },
                      dirigeant: cas !== "salarie",
                      annonces: visibles,
                      resume: resumer(visibles),
                      total: visibles.length,
                      compte,
                      ...(veille ? { veille: true, suitesLues: cas === "veille" } : {}),
                      // L'assistant : les fiches écrites, ou la liste telle qu'elle est pendant qu'il les écrit.
                      ...(cas === "assistant" || cas === "assistant-ecrit" ? { annonces: avecLAssistant(visibles, cas === "assistant"), assistant: { manquants: cas === "assistant" ? 0 : visibles.length, metier } } : {}),
                    }),
          };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-1.5">
        {CAS.map((c) => (
          <button
            key={c.cle}
            type="button"
            onClick={() => {
              setCas(c.cle);
              setReglage(false);
            }}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${cas === c.cle ? "bg-ink text-white" : "border border-line bg-surface text-ink-muted hover:text-ink"}`}
          >
            {c.libelle}
          </button>
        ))}
      </div>
      <VueDesMarches
        etat={etat}
        vue={vue}
        cartes={cartes}
        reglage={reglage}
        gagnants={<VueDeQuiGagne etat={{ phase: "pret", d: GAGNANTS }} surRecharger={() => undefined} />}
        nouveaux={cas === "veille" ? NOUVEAUX : undefined}
        bouges={cas === "veille" ? BOUGES : undefined}
        surVue={setVue}
        surRecharger={() => setCas("liste")}
        surReglage={setReglage}
        surEnregistre={async (p) => {
          setProfil(p);
          setRegle(true);
          setReglage(false);
          setCas("liste");
          return null;
        }}
        surRetourAuDeduit={async () => {
          setProfil(MENUISIER);
          setRegle(false);
          setReglage(false);
        }}
        surMetier={async (phrase) => {
          setMetier(phrase);
          return null;
        }}
        surSuivre={(a) => {
          surCarte(a.id, { occupe: "suivre", refus: undefined });
          apres(900, () => {
            setSuivis((s) => ({ ...s, [a.id]: "CRM-DEAL-2026-00042" }));
            surCarte(a.id, { occupe: undefined });
          });
        }}
        surResumer={(a) => {
          surCarte(a.id, { occupe: "resumer", refus: undefined });
          apres(1400, () => surCarte(a.id, { occupe: undefined, resume: RESUME }));
        }}
        surEcarter={(a) => {
          setEcartes((e) => [...e, a.id]);
          surCarte(a.id, { ecartee: true });
        }}
        surRetablir={(a) => {
          setEcartes((e) => e.filter((x) => x !== a.id));
          surCarte(a.id, { ecartee: false });
        }}
      />
    </div>
  );
}
