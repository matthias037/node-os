"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  Camera,
  Car,
  Check,
  ChevronLeft,
  ClipboardCheck,
  Clock,
  FilePlus2,
  FileSignature,
  Gauge,
  KeyRound,
  Loader2,
  Plus,
  Receipt,
  Search,
  Settings2,
  ShieldCheck,
  Truck,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Section } from "@/components/erp/section";
import { SkeletonStats, SkeletonTable } from "@/components/erp/skeleton";
import { Button } from "@/components/erp/button";
import { Field, Input, inputClasses } from "@/components/erp/field";
import { formaterEuros } from "@/components/erp/line-items";
import { StatusPill } from "@/components/erp/status-pill";
import { StatRow, StatTile } from "@/components/erp/stat-tile";
import { etatDe } from "@/lib/erp/etats";
import { CLASSE_LIEN_BOUTON, TuileDegrade } from "@/components/ia/connecteurs-kit";
import { EditeurDeChiffrage, lireNombre } from "@/components/erp/carrosserie/chiffrage";
import { BarreDesEtapes, Frise, Identite, ListeDuParc, Onglets, PastilleEtape, Segments } from "@/components/erp/carrosserie/vue";
import {
  CONTROLES_AVANT_LIVRAISON,
  ENERGIES,
  GENRES,
  GENRES_A_HEURES,
  HOMOLOGATIONS,
  INFOS_ETAPE,
  LIBELLES_GENRE,
  LIBELLES_HOMOLOGATION,
  LIBELLES_NATURE,
  NATURES,
  TERMINEES,
  changerEtape,
  chargeUtile,
  chiffrer,
  controlesRestants,
  correspond,
  dossierVide,
  enRetard,
  etapeSuivante,
  formeDImmatriculation,
  joursSurParc,
  lireTaux,
  nomDuVehicule,
  normaliserImmatriculation,
  numeroDeSerieSuivant,
  prochainGeste,
  repartition,
  resumeDuParc,
  titreDuDossier,
  vinValide,
  type DossierCarrosserie,
  type Etape,
  type Genre,
  type Homologation,
  type NatureDeDossier,
  type Taux,
} from "@/lib/erp/carrosserie";
import { DOCUMENTS_DE_CARROSSERIE, documentsDeLaNature, type DocumentDeCarrosserie } from "@/lib/erp/carrosserie-documents";
import type { DossierLu, EtatDuDevis, Parc } from "@/lib/erp/carrosserie-api";
import type { DocumentJoint } from "@/lib/erp/documents-api";
import type { CategorieDocument } from "@/lib/erp/documents";

/**
 * Les dossiers de réparation d'une carrosserie (17/10/2026).
 *
 * « fait un erp qui est compatible pour les carrosserie met tout les outils
 * indispensable » (Matthias).
 *
 * L'écran entier suit la règle de la maison : des tuiles colorées, UN panneau
 * à la fois, le détail replié.
 *
 *   LE PARC      une tuile par étape (combien de véhicules), puis une carte
 *                par dossier : la plaque, le véhicule, le client, ce qui reste
 *                à faire, les jours à l'atelier, un retard en rouge ;
 *   UN DOSSIER   la plaque en grand, les cinq étapes, et cinq onglets en
 *                tuiles — Véhicule, Chiffrage, Assurance, Photos & documents,
 *                Restitution — un seul ouvert.
 *
 * Ce composant ne parle pas au réseau : il reçoit ses `actions`. L'écran de
 * l'ERP lui passe celles d'ERPNext (`carrosserie-connecte.tsx`), la page
 * d'essai des actions en mémoire, avec des données inventées.
 */

export interface ActionsCarrosserie {
  charger(): Promise<Parc>;
  chargerTaux(): Promise<{ taux: Taux; societe: string; entreprise: string }>;
  peutReglerTaux(): Promise<boolean>;
  enregistrerTaux(societe: string, taux: Taux): Promise<Taux>;
  ouvrir(client: string, nomClient: string, d: DossierCarrosserie): Promise<DossierLu>;
  enregistrer(lu: DossierLu, d: DossierCarrosserie): Promise<DossierLu | { conflit: true }>;
  devis(lu: DossierLu, d: DossierCarrosserie, taux: Taux, aujourdhui: string): Promise<string>;
  etatDevis(nom: string): Promise<EtatDuDevis | null>;
  /** L'état d'une commande ou d'un ordre de fabrication cité par un dossier de fabrication. */
  etatDocument(doctype: "Sales Order" | "Work Order", nom: string): Promise<EtatDuDevis | null>;
  facture(lu: DossierLu, d: DossierCarrosserie, taux: Taux): Promise<string>;
  creerDocument(id: DocumentDeCarrosserie, lu: DossierLu, d: DossierCarrosserie, taux: Taux, entreprise: string, aujourdhui: string): Promise<string>;
  photos(lu: DossierLu): Promise<DocumentJoint[]>;
  joindre(lu: DossierLu, fichier: File, categorie: CategorieDocument): Promise<void>;
  /** Le champ qui choisit le client : la recherche d'ERPNext, ou une saisie libre en essai. */
  champClient(props: { valeur: string; onChange: (code: string, nom: string) => void; id: string }): ReactNode;
  /** Le champ qui rattache une commande ou un ordre de fabrication existant. */
  champLien(props: { doctype: "Sales Order" | "Work Order"; valeur: string; onChange: (nom: string) => void; id: string }): ReactNode;
  /** Les autres documents du dossier (le panneau commun de l'ERP). */
  documents?(lu: DossierLu): ReactNode;
}

export function aujourdhuiIci(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function jour(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).format(new Date(`${iso}T12:00:00`)) : "—";
}

function message(e: unknown, defaut: string): string {
  return e instanceof Error && e.message ? e.message : defaut;
}

type Filtre = "parc" | Etape | "tous";
type Vue = { quoi: "parc" } | { quoi: "nouveau" } | { quoi: "dossier"; nom: string } | { quoi: "taux" };

/**
 * `fabrication` : le métier construit sur châssis (carrosserie industrielle) —
 * l'écran propose alors les deux natures de dossier. Un dossier de fabrication
 * déjà ouvert les fait apparaître aussi : un métier ne ferme rien.
 */
export function EcranCarrosserie({ actions, fabrication = false }: { actions: ActionsCarrosserie; fabrication?: boolean }) {
  const [parc, setParc] = useState<Parc | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [reglage, setReglage] = useState<{ taux: Taux; societe: string; entreprise: string } | null>(null);
  const [peutRegler, setPeutRegler] = useState(false);
  const [vue, setVue] = useState<Vue>({ quoi: "parc" });
  const [filtre, setFiltre] = useState<Filtre>("parc");
  const [nature, setNature] = useState<NatureDeDossier>(fabrication ? "fabrication" : "reparation");
  const [recherche, setRecherche] = useState("");
  const [version, setVersion] = useState(0);
  const aujourdhui = useMemo(() => aujourdhuiIci(), []);

  useEffect(() => {
    let annule = false;
    actions
      .charger()
      .then((p) => !annule && (setParc(p), setErreur(null)))
      .catch((e: unknown) => !annule && setErreur(message(e, "Lecture impossible.")));
    return () => {
      annule = true;
    };
  }, [actions, version]);

  useEffect(() => {
    // Illisibles, les taux ne bloquent rien : ceux de départ, et l'écran le dit.
    void actions
      .chargerTaux()
      .then(setReglage)
      .catch(() => setReglage({ taux: lireTaux(null), societe: "", entreprise: "" }));
    void actions.peutReglerTaux().then(setPeutRegler).catch(() => setPeutRegler(false));
  }, [actions]);

  const relire = useCallback(() => setVersion((v) => v + 1), []);

  // Un autre panneau s'ouvre : on le lit depuis son haut, pas depuis l'endroit
  // où la liste était défilée.
  const cleDeVue = vue.quoi === "dossier" ? `dossier/${vue.nom}` : vue.quoi;
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [cleDeVue]);
  const remplacer = useCallback((lu: DossierLu) => {
    setParc((p) => (p ? { ...p, dossiers: [lu, ...p.dossiers.filter((d) => d.nom !== lu.nom)] } : p));
  }, []);

  const dossiers = useMemo(() => parc?.dossiers ?? [], [parc]);
  const avecFabrication = fabrication || dossiers.some((d) => d.dossier.nature === "fabrication");
  // Sans fabrication proposée, tout est réparation — quel que soit le choix gardé.
  const natureVue: NatureDeDossier = avecFabrication ? nature : "reparation";
  const deLaNature = useMemo(() => dossiers.filter((d) => d.dossier.nature === natureVue), [dossiers, natureVue]);
  const resume = useMemo(() => resumeDuParc(deLaNature.map((d) => d.dossier), aujourdhui), [deLaNature, aujourdhui]);
  const parNature = useMemo(() => {
    const compte = { reparation: 0, fabrication: 0 };
    for (const d of dossiers) if (!TERMINEES.includes(d.dossier.etape)) compte[d.dossier.nature] += 1;
    return compte;
  }, [dossiers]);
  const affiches = deLaNature.filter(
    (d) =>
      (filtre === "tous" || (filtre === "parc" ? !TERMINEES.includes(d.dossier.etape) : d.dossier.etape === filtre)) &&
      correspond(recherche, d.dossier, d.nomClient),
  );

  const taux = reglage?.taux ?? null;
  const ouvert = vue.quoi === "dossier" ? dossiers.find((d) => d.nom === vue.nom) ?? null : null;

  if (vue.quoi === "dossier" && ouvert && taux) {
    return (
      <PanneauDossier
        key={ouvert.nom}
        lu={ouvert}
        taux={taux}
        entreprise={reglage?.entreprise ?? ""}
        historique={dossiers.filter((d) => d.nom !== ouvert.nom && memeVehicule(d.dossier, ouvert.dossier))}
        actions={actions}
        aujourdhui={aujourdhui}
        onRetour={() => setVue({ quoi: "parc" })}
        onOuvrir={(nom) => setVue({ quoi: "dossier", nom })}
        onEnregistre={remplacer}
        onConflit={() => {
          // Le dossier relu remplace celui de l'écran : on repart du parc.
          setVue({ quoi: "parc" });
          relire();
        }}
      />
    );
  }

  if (vue.quoi === "nouveau") {
    return (
      <NouveauDossier
        nature={natureVue}
        avecFabrication={avecFabrication}
        actions={actions}
        dossiers={dossiers}
        aujourdhui={aujourdhui}
        onRetour={() => setVue({ quoi: "parc" })}
        onOuvert={(lu) => {
          remplacer(lu);
          setVue({ quoi: "dossier", nom: lu.nom });
        }}
      />
    );
  }

  if (vue.quoi === "taux" && reglage) {
    return (
      <ReglageDesTaux
        reglage={reglage}
        peutRegler={peutRegler}
        actions={actions}
        onRetour={() => setVue({ quoi: "parc" })}
        onEnregistre={(t) => {
          setReglage({ ...reglage, taux: t });
          setVue({ quoi: "parc" });
        }}
      />
    );
  }

  const enCours = deLaNature.filter((d) => !TERMINEES.includes(d.dossier.etape)).length;

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <header className="animate-rise flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 space-y-3">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-ink">{avecFabrication ? "Dossiers véhicules" : "Dossiers de réparation"}</h2>
            <p className="mt-1 text-[13px] text-ink-muted">
              {avecFabrication ? "Fabrications sur châssis et réparations, de la commande à la facture." : "Les véhicules à l'atelier, du chiffrage à la restitution."}
            </p>
          </div>
          {avecFabrication ? (
            <Segments
              libelle="Nature des dossiers"
              valeur={natureVue}
              onChange={(n) => {
                setNature(n);
                setFiltre("parc");
              }}
              choix={[
                { id: "fabrication", libelle: "Fabrications", nombre: parNature.fabrication, icone: Truck },
                { id: "reparation", libelle: "Réparations", nombre: parNature.reparation, icone: Wrench },
              ]}
            />
          ) : null}
        </div>
        <span className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setVue({ quoi: "taux" })}
            disabled={!reglage}
            data-visite="carrosserie-taux"
            className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-medium text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
          >
            <Settings2 className="size-4" />
            Taux de l&apos;atelier
            {taux && !taux.regles ? <span className="size-1.5 rounded-full bg-[var(--color-warn)]" aria-label="à régler" /> : null}
          </button>
          {parc?.maison ? (
            <Button variant="primary" icon={Plus} onClick={() => setVue({ quoi: "nouveau" })} visite="carrosserie-nouveau">
              Nouveau dossier
            </Button>
          ) : null}
        </span>
      </header>

      {/* Les taux de départ : une ligne, pas un pavé. */}
      {taux && !taux.regles ? (
        <button
          type="button"
          onClick={() => setVue({ quoi: "taux" })}
          className="animate-rise flex w-full items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-2.5 text-left text-[13px] transition-colors hover:bg-amber-500/10"
        >
          <Calculator className="size-4 shrink-0 text-[var(--color-warn)]" />
          <span className="min-w-0 flex-1 truncate text-ink">
            <strong className="font-semibold">Taux de départ</strong>
            <span className="text-ink-muted"> — {taux.heures.t1} €/h en tôlerie, {taux.heures.peinture} €/h en peinture. {peutRegler ? "Mettez les vôtres." : "Le dirigeant les règle."}</span>
          </span>
          <ArrowRight className="size-4 shrink-0 text-[var(--color-warn)]" />
        </button>
      ) : null}

      {erreur ? (
        <Section>
          <EmptyState icon={AlertTriangle} title="Lecture impossible" description={erreur} action={<Button onClick={relire}>Réessayer</Button>} />
        </Section>
      ) : !parc ? (
        <>
          <SkeletonStats />
          <Section flush>
            <SkeletonTable rows={4} />
          </Section>
        </>
      ) : !parc.maison ? (
        <Section>
          <EmptyState
            icon={Car}
            title="Les dossiers ne sont pas encore prêts"
            description="Votre ERP n'a pas pu recevoir les champs qui gardent les dossiers de réparation. Rechargez la page dans un instant ; si le message reste, écrivez au support."
            action={<Button onClick={relire}>Recharger</Button>}
          />
        </Section>
      ) : (
        <>
          <BarreDesEtapes nature={natureVue} compte={resume.parEtape} enCours={enCours} enRetard={resume.enRetard} filtre={filtre} onFiltre={setFiltre} />

          <Section flush>
            <div className="flex flex-col gap-3 border-b border-line px-4 py-3 sm:flex-row sm:items-center">
              <label className="relative block min-w-0 flex-1 sm:max-w-md">
                <Search className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-ink-faint" />
                <input
                  type="search"
                  value={recherche}
                  onChange={(e) => setRecherche(e.target.value)}
                  placeholder={natureVue === "fabrication" ? "Client, carrosserie, n° de série, VIN, commande…" : "Plaque, client, marque, n° de sinistre…"}
                  aria-label="Chercher un dossier"
                  className={`${inputClasses(false)} pl-9`}
                />
              </label>
              <span className="flex items-center gap-3 text-[12px] text-ink-muted sm:ml-auto">
                <span className="tabular-nums">
                  {affiches.length} dossier{affiches.length > 1 ? "s" : ""}
                </span>
                <button type="button" onClick={() => setFiltre(filtre === "tous" ? "parc" : "tous")} className="font-medium text-accent hover:underline">
                  {filtre === "tous" ? "En cours seulement" : `Tout l'historique (${deLaNature.length})`}
                </button>
              </span>
            </div>

            {affiches.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={natureVue === "fabrication" ? Truck : Car}
                  title={deLaNature.length === 0 ? "Aucun dossier" : "Rien ici"}
                  description={
                    deLaNature.length === 0
                      ? natureVue === "fabrication"
                        ? "Ouvrez le dossier de la première carrosserie commandée : le client, ce qu'il faut construire, le châssis attendu."
                        : "Ouvrez le dossier du premier véhicule qui arrive : sa plaque, son client, ses dégâts."
                      : recherche
                        ? "Aucun dossier ne correspond à cette recherche."
                        : "Aucun véhicule à cette étape."
                  }
                  action={
                    deLaNature.length === 0 ? (
                      <Button variant="primary" icon={Plus} onClick={() => setVue({ quoi: "nouveau" })}>
                        Nouveau dossier
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <ListeDuParc dossiers={affiches} aujourdhui={aujourdhui} onOuvrir={(nom) => setVue({ quoi: "dossier", nom })} />
            )}
            {parc.tronque ? <p className="border-t border-line px-4 py-3 text-[12px] text-ink-muted">Les 500 dossiers les plus récents sont affichés ; cherchez par plaque pour les plus anciens.</p> : null}
          </Section>
        </>
      )}
    </div>
  );
}


/** Deux dossiers du même véhicule : même plaque, ou même n° de série du châssis. */
function memeVehicule(a: DossierCarrosserie, b: DossierCarrosserie): boolean {
  if (a.vehicule.immatriculation && a.vehicule.immatriculation === b.vehicule.immatriculation) return true;
  return a.vehicule.vin.length >= 8 && a.vehicule.vin === b.vehicule.vin;
}

// ════════════════════════════════════════════════════════════════════════════
// NOUVEAU DOSSIER
// ════════════════════════════════════════════════════════════════════════════

function NouveauDossier({
  nature: natureDeDepart,
  avecFabrication,
  actions,
  dossiers,
  aujourdhui,
  onRetour,
  onOuvert,
}: {
  nature: NatureDeDossier;
  avecFabrication: boolean;
  actions: ActionsCarrosserie;
  dossiers: DossierLu[];
  aujourdhui: string;
  onRetour: () => void;
  onOuvert: (lu: DossierLu) => void;
}) {
  const [d, setD] = useState<DossierCarrosserie>(() => dossierVide(aujourdhui, natureDeDepart));
  const [client, setClient] = useState<{ code: string; nom: string }>({ code: "", nom: "" });
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [tente, setTente] = useState(false);
  const fab = d.nature === "fabrication";
  const v = d.vehicule;
  const f = d.fabrication;

  // Le véhicule est déjà venu : on reprend sa fiche et son client, d'un geste.
  const deja = !fab && (v.immatriculation.length >= 4 || v.vin.length >= 8) ? dossiers.find((x) => memeVehicule(x.dossier, d)) : undefined;
  const forme = v.immatriculation ? formeDImmatriculation(v.immatriculation) : null;

  const changerNature = (n: NatureDeDossier) => {
    if (n === d.nature) return;
    const neuf = dossierVide(d.recuLe || aujourdhui, n);
    setD({ ...neuf, vehicule: { ...d.vehicule, genre: neuf.vehicule.genre } });
  };

  // Une réparation se reconnaît à sa plaque — ou, pour une machine sans plaque, à son n° de série.
  const identifie = fab ? f.designation.trim() !== "" : v.immatriculation !== "" || v.vin !== "";

  const ouvrir = async () => {
    setTente(true);
    if (!client.code || !identifie) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const pret = fab ? { ...d, fabrication: { ...f, numeroSerie: f.numeroSerie || numeroDeSerieSuivant(dossiers.map((x) => x.dossier.fabrication.numeroSerie), aujourdhui.slice(0, 4)) } } : d;
      onOuvert(await actions.ouvrir(client.code, client.nom || client.code, pret));
    } catch (e) {
      setErreur(message(e, "Le dossier n'a pas pu être ouvert."));
      setEnvoi(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <BoutonRetour onClick={onRetour}>Tous les dossiers</BoutonRetour>
      <PageHeader
        title="Nouveau dossier"
        description={fab ? "La carrosserie commandée : le client, ce qu'il faut construire, le châssis attendu." : "Le véhicule qui arrive : sa plaque, son client. Le reste se complète ensuite."}
      />

      {avecFabrication ? (
        <Segments
          libelle="Nature du dossier"
          valeur={d.nature}
          onChange={changerNature}
          choix={[
            { id: "fabrication", libelle: "Fabrication sur châssis", icone: Truck },
            { id: "reparation", libelle: "Réparation", icone: Wrench },
          ]}
        />
      ) : null}

      <Section>
        {fab ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Ce qu'il faut construire" required error={tente && !f.designation.trim() ? "Nommez la carrosserie." : undefined}>
                {({ id, invalid }) => (
                  <Input
                    id={id}
                    invalid={invalid}
                    value={f.designation}
                    placeholder="Benne TP 3 côtés acier 14 m³"
                    onChange={(e) => setD({ ...d, fabrication: { ...f, designation: e.target.value.slice(0, 140) } })}
                  />
                )}
              </Field>
              <Field label="Client" required error={tente && !client.code ? "Choisissez ou créez le client." : undefined}>
                {({ id }) => actions.champClient({ id, valeur: client.code, onChange: (code, nom) => setClient({ code, nom }) })}
              </Field>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <ChampTexte libelle="Châssis : marque" valeur={v.marque} onChange={(x) => setD({ ...d, vehicule: { ...v, marque: x } })} placeholder="Renault Trucks" />
              <ChampTexte libelle="Châssis : modèle" valeur={v.modele} onChange={(x) => setD({ ...d, vehicule: { ...v, modele: x } })} placeholder="C 320 P 6x4" />
              <ChampKg libelle="PTAC" valeur={v.ptac} onChange={(x) => setD({ ...d, vehicule: { ...v, ptac: x } })} />
              <label className="block space-y-1.5">
                <span className="block text-[13px] font-medium text-ink">Châssis fourni par</span>
                <select
                  value={f.chassisFourniPar}
                  onChange={(e) => setD({ ...d, fabrication: { ...f, chassisFourniPar: e.target.value === "atelier" ? "atelier" : "client" } })}
                  className={inputClasses(false)}
                >
                  <option value="client">Le client</option>
                  <option value="atelier">L&apos;atelier (acheté)</option>
                </select>
              </label>
              <ChampDate libelle="Châssis attendu le" valeur={f.chassisAttenduLe} onChange={(x) => setD({ ...d, fabrication: { ...f, chassisAttenduLe: x } })} />
              <ChampDate libelle="Livraison promise" valeur={d.restitutionPrevue} onChange={(x) => setD({ ...d, restitutionPrevue: x })} />
            </div>
            <p className="mt-4 text-[12px] text-ink-muted">Un n° de série de carrosserie est proposé à l&apos;ouverture ; il se change sur le dossier.</p>
          </>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2" data-visite="carrosserie-vehicule">
              <Field
                label="Immatriculation"
                required={v.genre !== "agricole" && v.genre !== "engin"}
                error={tente && !identifie ? "La plaque — ou le n° de série d'une machine sans plaque — identifie le dossier." : undefined}
                hint={forme === null && v.immatriculation ? "Forme inhabituelle : vérifiez (plaque étrangère acceptée)." : undefined}
              >
                {({ id, invalid }) => (
                  <Input
                    id={id}
                    invalid={invalid}
                    value={v.immatriculation}
                    autoCapitalize="characters"
                    placeholder="AB-123-CD"
                    onChange={(e) => setD({ ...d, vehicule: { ...v, immatriculation: normaliserImmatriculation(e.target.value) } })}
                  />
                )}
              </Field>
              <Field label="Client" required error={tente && !client.code ? "Choisissez ou créez le client." : undefined}>
                {({ id }) => actions.champClient({ id, valeur: client.code, onChange: (code, nom) => setClient({ code, nom }) })}
              </Field>
            </div>

            {deja ? (
              <button
                type="button"
                onClick={() => {
                  setD({ ...d, vehicule: { ...deja.dossier.vehicule, kilometrage: d.vehicule.kilometrage, heures: d.vehicule.heures } });
                  setClient({ code: deja.client, nom: deja.nomClient });
                }}
                className="mt-4 flex w-full items-center gap-3 rounded-xl border border-sky-500/40 bg-sky-500/5 p-3 text-left text-[13px] hover:bg-sky-500/10"
              >
                <Car className="size-4 shrink-0 text-sky-600" />
                <span className="min-w-0 flex-1">
                  <strong className="text-ink">Ce véhicule est déjà venu</strong>
                  <span className="block text-ink-muted">
                    {nomDuVehicule(deja.dossier.vehicule)} — {deja.nomClient}. Reprendre sa fiche et son client ?
                  </span>
                </span>
                <span className="shrink-0 font-medium text-accent">Reprendre</span>
              </button>
            ) : null}

            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <ChampGenre valeur={v.genre} onChange={(genre) => setD({ ...d, vehicule: { ...v, genre } })} />
              <ChampTexte libelle="Marque" valeur={v.marque} onChange={(x) => setD({ ...d, vehicule: { ...v, marque: x } })} placeholder={v.genre === "agricole" ? "John Deere" : "Peugeot"} />
              <ChampTexte libelle="Modèle" valeur={v.modele} onChange={(x) => setD({ ...d, vehicule: { ...v, modele: x } })} placeholder={v.genre === "agricole" ? "6155R" : "208"} />
              {GENRES_A_HEURES.includes(v.genre) ? (
                <>
                  <ChampTexte libelle="N° de série" valeur={v.vin} onChange={(x) => setD({ ...d, vehicule: { ...v, vin: x.toUpperCase().replace(/\s/g, "").slice(0, 17) } })} />
                  <ChampHeures libelle="Compteur d'heures" valeur={v.heures} onChange={(x) => setD({ ...d, vehicule: { ...v, heures: x } })} />
                </>
              ) : (
                <ChampKm libelle="Kilométrage" valeur={v.kilometrage} onChange={(x) => setD({ ...d, vehicule: { ...v, kilometrage: x } })} />
              )}
              <ChampDate libelle="Arrivé le" valeur={d.recuLe} onChange={(x) => setD({ ...d, recuLe: x, historique: [{ etape: "reception", le: x || aujourdhui }] })} />
              <ChampDate libelle="Restitution prévue" valeur={d.restitutionPrevue} onChange={(x) => setD({ ...d, restitutionPrevue: x })} />
            </div>

            <Interrupteur
              className="mt-5"
              actif={d.assurance.priseEnCharge}
              onChange={(x) => setD({ ...d, assurance: { ...d.assurance, priseEnCharge: x } })}
              libelle="Pris en charge par une assurance"
              aide="Il y aura une expertise, une franchise et, souvent, une cession de créance."
            />
          </>
        )}

        {erreur ? <p className="mt-4 text-[13px] text-[var(--color-danger)]">{erreur}</p> : null}
        <div className="mt-5 flex justify-end border-t border-line pt-4">
          <Button variant="primary" icon={envoi ? Loader2 : Check} disabled={envoi} onClick={() => void ouvrir()} visite="carrosserie-ouvrir">
            Ouvrir le dossier
          </Button>
        </div>
      </Section>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// UN DOSSIER
// ════════════════════════════════════════════════════════════════════════════

type Onglet = "vehicule" | "chiffrage" | "assurance" | "photos" | "restitution" | "fabrication" | "controle";

type DefOnglet = { id: Onglet; libelle: string; icone: LucideIcon; degrade: string };

const ONGLETS_REPARATION: readonly DefOnglet[] = [
  { id: "vehicule", libelle: "Véhicule", icone: Car, degrade: "bg-gradient-to-br from-sky-500 to-blue-600" },
  { id: "chiffrage", libelle: "Chiffrage", icone: Calculator, degrade: "bg-gradient-to-br from-red-500 to-rose-700" },
  { id: "assurance", libelle: "Assurance", icone: ShieldCheck, degrade: "bg-gradient-to-br from-amber-400 to-orange-500" },
  { id: "photos", libelle: "Photos & documents", icone: Camera, degrade: "bg-gradient-to-br from-violet-500 to-purple-600" },
  { id: "restitution", libelle: "Restitution", icone: KeyRound, degrade: "bg-gradient-to-br from-emerald-400 to-teal-600" },
];

/** Une fabrication sur châssis : pas de chiffrage par chocs ni d'assurance, mais un contrôle et une pesée. */
const ONGLETS_FABRICATION: readonly DefOnglet[] = [
  { id: "vehicule", libelle: "Châssis", icone: Truck, degrade: "bg-gradient-to-br from-sky-500 to-blue-600" },
  { id: "fabrication", libelle: "Fabrication", icone: Wrench, degrade: "bg-gradient-to-br from-orange-500 to-slate-700" },
  { id: "controle", libelle: "Contrôle & pesée", icone: ClipboardCheck, degrade: "bg-gradient-to-br from-amber-400 to-orange-500" },
  { id: "photos", libelle: "Photos & documents", icone: Camera, degrade: "bg-gradient-to-br from-violet-500 to-purple-600" },
  { id: "restitution", libelle: "Livraison", icone: KeyRound, degrade: "bg-gradient-to-br from-emerald-400 to-teal-600" },
];

/** L'onglet qui sert à l'étape : on ouvre un dossier là où il en est. */
function ongletDeDepart(d: DossierCarrosserie): Onglet {
  // Le même ordre que `prochainGeste` : l'onglet ouvert est celui du geste annoncé.
  switch (d.etape) {
    case "reception":
      return d.chocs.length === 0 || !d.devis ? "chiffrage" : d.assurance.priseEnCharge ? "assurance" : "photos";
    case "expertise":
      return "assurance";
    case "reparation":
      return "photos";
    case "commande":
      return d.fabrication.commande ? "vehicule" : "fabrication";
    case "attente-chassis":
      return "vehicule";
    case "fabrication":
      return "fabrication";
    case "controle":
      return "controle";
    default:
      return "restitution";
  }
}

function PanneauDossier({
  lu,
  taux,
  entreprise,
  historique,
  actions,
  aujourdhui,
  onRetour,
  onOuvrir,
  onEnregistre,
  onConflit,
}: {
  lu: DossierLu;
  taux: Taux;
  entreprise: string;
  historique: DossierLu[];
  actions: ActionsCarrosserie;
  aujourdhui: string;
  onRetour: () => void;
  onOuvrir: (nom: string) => void;
  onEnregistre: (lu: DossierLu) => void;
  onConflit: () => void;
}) {
  const [courant, setCourant] = useState(lu);
  const [d, setD] = useState(lu.dossier);
  const [onglet, setOnglet] = useState<Onglet>(() => ongletDeDepart(lu.dossier));
  const [envoi, setEnvoi] = useState<string | null>(null);
  const [avis, setAvis] = useState<{ ton: "ok" | "erreur"; texte: string } | null>(null);
  // L'état du devis, rangé sous son nom : un autre devis (ou plus de devis) n'est pas celui-ci.
  const [devisLu, setDevisLu] = useState<{ pour: string; etat: EtatDuDevis | null } | null>(null);
  const modifie = JSON.stringify(d) !== JSON.stringify(courant.dossier);

  // Un succès s'efface seul ; une erreur reste jusqu'à ce qu'on la ferme.
  useEffect(() => {
    if (avis?.ton !== "ok") return;
    const t = window.setTimeout(() => setAvis(null), 6000);
    return () => window.clearTimeout(t);
  }, [avis]);
  const restitue = d.etape === "restitue";

  const nomDuDevis = courant.dossier.devis;
  const devis = nomDuDevis && devisLu?.pour === nomDuDevis ? devisLu.etat : null;
  useEffect(() => {
    if (!nomDuDevis) return;
    let annule = false;
    void actions
      .etatDevis(nomDuDevis)
      .then((etat) => !annule && setDevisLu({ pour: nomDuDevis, etat }))
      .catch(() => !annule && setDevisLu({ pour: nomDuDevis, etat: null }));
    return () => {
      annule = true;
    };
  }, [actions, nomDuDevis]);

  /** Enregistre `suivant` (ou le brouillon) ; rend le dossier enregistré, ou `null`. */
  const enregistrer = async (suivant: DossierCarrosserie = d, quoi = "Enregistrement"): Promise<DossierLu | null> => {
    setEnvoi(quoi);
    setAvis(null);
    try {
      const r = await actions.enregistrer(courant, suivant);
      if ("conflit" in r) {
        setAvis({ ton: "erreur", texte: "Quelqu'un vient de modifier ce dossier : il est rechargé. Refaites votre changement." });
        onConflit();
        return null;
      }
      setCourant(r);
      setD(r.dossier);
      onEnregistre(r);
      return r;
    } catch (e) {
      setAvis({ ton: "erreur", texte: message(e, "L'enregistrement a échoué.") });
      return null;
    } finally {
      setEnvoi(null);
    }
  };

  // Une carrosserie ne se livre qu'une fois le contrôle avant livraison complet :
  // le bouton n'apparaît pas, la ligne « Contrôle : n point(s) à cocher » dit pourquoi.
  const suivanteBrute = etapeSuivante(d.etape, d.assurance.priseEnCharge);
  const suivante = suivanteBrute === "livre" && controlesRestants(d.fabrication).length > 0 ? null : suivanteBrute;

  const avancer = async () => {
    if (!suivante) return;
    const r = await enregistrer(changerEtape(d, suivante, aujourdhui), "Étape");
    if (r) {
      setAvis({ ton: "ok", texte: `Dossier passé à « ${INFOS_ETAPE[suivante].libelle} ».` });
      setOnglet(ongletDeDepart(r.dossier));
    }
  };

  /** Une action qui part d'un dossier ENREGISTRÉ : on enregistre d'abord ce qui a changé. */
  const apresEnregistrement = async (quoi: string, faire: (lu: DossierLu, x: DossierCarrosserie) => Promise<void>) => {
    let lu: DossierLu | null = courant;
    if (modifie) lu = await enregistrer(d, quoi);
    if (!lu) return;
    setEnvoi(quoi);
    setAvis(null);
    try {
      await faire(lu, lu.dossier);
    } catch (e) {
      setAvis({ ton: "erreur", texte: message(e, `${quoi} : échec.`) });
    } finally {
      setEnvoi(null);
    }
  };

  const faireDevis = () =>
    apresEnregistrement("Devis", async (lu, x) => {
      const nom = await actions.devis(lu, x, taux, aujourdhui);
      const r = nom !== x.devis ? await enregistrer({ ...x, devis: nom }, "Devis") : lu;
      if (r) {
        setDevisLu({ pour: nom, etat: await actions.etatDevis(nom).catch(() => null) });
        setAvis({ ton: "ok", texte: x.devis === nom ? `Devis ${nom} mis à jour.` : `Devis ${nom} créé en brouillon : relisez-le, puis validez-le.` });
      }
    });

  const faireFacture = () =>
    apresEnregistrement("Facture", async (lu, x) => {
      const nom = await actions.facture(lu, x, taux);
      const r = await enregistrer({ ...x, facture: nom }, "Facture");
      if (r) setAvis({ ton: "ok", texte: `Facture ${nom} créée en brouillon : validez-la, puis encaissez.` });
    });

  const faireDocument = (id: DocumentDeCarrosserie) =>
    apresEnregistrement("Document", async (lu, x) => {
      const fichier = await actions.creerDocument(id, lu, x, taux, entreprise, aujourdhui);
      setAvis({ ton: "ok", texte: `« ${fichier} » créé et rangé avec le dossier.` });
    });

  const ch = useMemo(() => chiffrer(d.chocs, taux), [d.chocs, taux]);
  const rep = repartition(devis?.total || ch.totalTTC, d.assurance);
  const onglets = d.nature === "fabrication" ? ONGLETS_FABRICATION : ONGLETS_REPARATION;
  const commandeLue = useEtatDocument(actions, "Sales Order", d.nature === "fabrication" ? courant.dossier.fabrication.commande : "");
  const ordreLu = useEtatDocument(actions, "Work Order", d.nature === "fabrication" ? courant.dossier.fabrication.ordre : "");
  const cu = chargeUtile(d.vehicule.ptac, d.fabrication.tare);
  const jours = joursSurParc(d, aujourdhui);

  return (
    <div className="mx-auto max-w-[1100px] space-y-5">
      <BoutonRetour
        onClick={() => {
          if (modifie && !window.confirm("Des modifications ne sont pas enregistrées. Quitter quand même ?")) return;
          onRetour();
        }}
      >
        Tous les dossiers
      </BoutonRetour>

      {/* L'en-tête : qui, quoi, où il en est, et le geste suivant — dans un seul cadre. */}
      <section className="animate-rise overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:p-5">
          <div className="flex min-w-0 flex-1 flex-col items-start gap-2.5 sm:flex-row sm:gap-3.5">
            <Identite d={d} grande />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h2 className="text-lg leading-snug font-semibold tracking-tight break-words text-ink">{titreDuDossier(d)}</h2>
                <PastilleEtape etape={d.etape} />
              </div>
              <p className="mt-0.5 text-[13px] text-ink-muted">
                <span className="font-medium text-ink">{courant.nomClient || "Sans client"}</span>
                {" · "}
                {d.nature === "fabrication" ? "commandé" : "arrivé"} le {jour(d.recuLe)}
                {d.restitutionPrevue ? ` · promis le ${jour(d.restitutionPrevue)}` : ""}
              </p>
            </div>
          </div>
          <span className="flex shrink-0 flex-wrap gap-2">
            {modifie ? (
              <Button variant="primary" icon={envoi === "Enregistrement" ? Loader2 : Check} disabled={envoi !== null} onClick={() => void enregistrer()}>
                Enregistrer
              </Button>
            ) : suivante ? (
              <Button icon={envoi === "Étape" ? Loader2 : ArrowRight} disabled={envoi !== null} onClick={() => void avancer()}>
                Passer à : {INFOS_ETAPE[suivante].libelle}
              </Button>
            ) : null}
          </span>
        </div>
        <div className="border-t border-line bg-surface-2/40 px-3 py-4 sm:px-8">
          <Frise d={d} />
        </div>
        <div className="flex items-center gap-2.5 border-t border-line px-4 py-2.5 text-[13px] sm:px-5">
          <span className="shrink-0 rounded-md bg-accent/10 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-accent uppercase">À faire</span>
          <span className="min-w-0 truncate font-medium text-ink">{prochainGeste(d)}</span>
        </div>
      </section>

      {/* Quatre chiffres : ce qu'on vient chercher en ouvrant le dossier. */}
      <StatRow>
        {d.nature === "fabrication" ? (
          <>
            <StatTile
              label="Commande"
              icon={Receipt}
              value={commandeLue ? formaterEuros(commandeLue.total) : "—"}
              hint={commandeLue ? (etatDe(commandeLue.statut, "Sales Order")?.label ?? commandeLue.statut) : "À rattacher"}
            />
            <StatTile
              label="Fabrication"
              icon={Wrench}
              value={ordreLu ? (etatDe(ordreLu.statut, "Work Order")?.label ?? ordreLu.statut) : "—"}
              hint={ordreLu ? ordreLu.nom : "Ordre à rattacher"}
              tone={ordreLu?.statut === "Completed" ? "ok" : "neutral"}
            />
            <StatTile
              label="Contrôle"
              icon={ClipboardCheck}
              value={`${CONTROLES_AVANT_LIVRAISON.length - controlesRestants(d.fabrication).length} / ${CONTROLES_AVANT_LIVRAISON.length}`}
              hint={controlesRestants(d.fabrication).length === 0 ? "Tout est vérifié" : "Points vérifiés"}
              tone={controlesRestants(d.fabrication).length === 0 ? "ok" : "neutral"}
            />
            <StatTile
              label="Charge utile"
              icon={Truck}
              value={cu === null ? "—" : `${cu.toLocaleString("fr-FR")} kg`}
              hint={d.fabrication.tare === null ? "Après la pesée" : `Tare ${d.fabrication.tare.toLocaleString("fr-FR")} kg`}
              tone={cu !== null && cu <= 0 ? "danger" : "neutral"}
            />
          </>
        ) : (
          <>
            <StatTile label="Chiffrage TTC" icon={Calculator} value={formaterEuros(ch.totalTTC)} hint={ch.heures > 0 ? `${ch.heures.toLocaleString("fr-FR")} h de main-d'œuvre` : "Rien de chiffré"} />
            {d.assurance.priseEnCharge ? (
              <StatTile label="Part du client" icon={ShieldCheck} value={formaterEuros(rep.client)} hint={`Assureur : ${formaterEuros(rep.assureur)}`} />
            ) : (
              <StatTile label="Pièces HT" icon={Receipt} value={formaterEuros(ch.pieces)} hint="Sans assurance" />
            )}
            <StatTile
              label="Devis"
              icon={FileSignature}
              value={devis ? (devis.docstatus === 1 ? "Validé" : "Brouillon") : "—"}
              hint={devis ? devis.nom : "À créer depuis le chiffrage"}
              tone={devis?.docstatus === 1 ? "ok" : devis ? "warn" : "neutral"}
            />
            <StatTile
              label="À l'atelier"
              icon={Clock}
              value={jours === null ? "—" : `${jours} j`}
              hint={d.restitutionPrevue ? `Promis le ${jour(d.restitutionPrevue)}` : "Pas de date promise"}
              tone={enRetard(d, aujourdhui) ? "danger" : "neutral"}
            />
          </>
        )}
      </StatRow>

      {/* Le résultat d'un geste flotte en bas : le bouton est souvent loin de
          l'en-tête (« Créer le devis » est sous le chiffrage), un message posé
          en haut ne se verrait pas — une erreur encore moins. */}
      {avis ? (
        <div
          role={avis.ton === "erreur" ? "alert" : "status"}
          className={`animate-rise fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] z-40 mx-auto flex max-w-md items-start gap-3 rounded-xl border px-4 py-3 text-[13px] shadow-lg lg:bottom-6 ${
            avis.ton === "ok" ? "border-[var(--color-ok)]/30 bg-surface text-ink" : "border-[var(--color-danger)]/40 bg-[var(--color-danger-soft)] text-ink"
          }`}
        >
          {avis.ton === "ok" ? <Check className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" />}
          <span className="min-w-0 flex-1">{avis.texte}</span>
          <button type="button" onClick={() => setAvis(null)} aria-label="Fermer" className="shrink-0 text-ink-faint hover:text-ink">
            <X className="size-4" />
          </button>
        </div>
      ) : null}

      <Onglets
        valeur={onglet}
        onChange={setOnglet}
        onglets={onglets.map((o) => ({
          ...o,
          alerte:
            (o.id === "chiffrage" && d.chocs.length === 0) ||
            (o.id === "controle" && d.etape === "controle" && controlesRestants(d.fabrication).length > 0) ||
            (o.id === "fabrication" && (!d.fabrication.commande || !d.fabrication.ordre)),
        }))}
      />

      {onglet === "vehicule" ? (
        <OngletVehicule d={d} setD={setD} historique={historique} onOuvrir={onOuvrir} />
      ) : onglet === "fabrication" ? (
        <OngletFabrication d={d} setD={setD} actions={actions} />
      ) : onglet === "controle" ? (
        <OngletControle d={d} setD={setD} envoi={envoi} onDocument={faireDocument} />
      ) : onglet === "chiffrage" ? (
        <Section
          title="Chiffrage"
          description={`Choc par choc, au taux de l'atelier${taux.regles ? "" : " (taux de départ, à régler)"}. Le devis reprend ces lignes.`}
        >
          <div className="grid gap-5 xl:grid-cols-[1fr_18rem]">
            <EditeurDeChiffrage chocs={d.chocs} taux={taux} onChange={(chocs) => setD({ ...d, chocs })} lectureSeule={restitue || devis?.docstatus === 1} />
            <div className="space-y-3 xl:sticky xl:top-4 xl:self-start">
              <Totaux ch={ch} taux={taux} />
              {d.assurance.priseEnCharge ? <CarteRepartition assureur={rep.assureur} client={rep.client} explication={rep.explication} /> : null}
              {devis ? (
                <Link href={`/erp/devis/${encodeURIComponent(devis.nom)}`} className="flex items-center justify-between gap-2 rounded-xl border border-line p-3 text-[13px] hover:bg-surface-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <Receipt className="size-4 shrink-0 text-ink-muted" />
                    <span className="truncate font-medium text-ink">Devis {devis.nom}</span>
                  </span>
                  <StatusPill status={devis.statut} doctype="Quotation" />
                </Link>
              ) : null}
              {devis?.docstatus === 1 ? (
                <p className="text-[12px] text-ink-muted">Le devis est validé : le chiffrage ne se modifie plus. Annulez le devis depuis sa fiche pour le refaire.</p>
              ) : (
                <Button icon={envoi === "Devis" ? Loader2 : FilePlus2} disabled={envoi !== null || ch.totalHT <= 0 || restitue} onClick={() => void faireDevis()}>
                  {d.devis ? "Mettre à jour le devis" : "Créer le devis"}
                </Button>
              )}
            </div>
          </div>
        </Section>
      ) : onglet === "assurance" ? (
        <OngletAssurance d={d} setD={setD} rep={rep} envoi={envoi} onDocument={faireDocument} />
      ) : onglet === "photos" ? (
        <OngletPhotos lu={courant} actions={actions} envoi={envoi} d={d} onDocument={faireDocument} />
      ) : (
        <OngletRestitution d={d} setD={setD} envoi={envoi} devis={devis} actions={actions} onDocument={faireDocument} onFacture={() => void faireFacture()} />
      )}
    </div>
  );
}

function Totaux({ ch, taux }: { ch: ReturnType<typeof chiffrer>; taux: Taux }) {
  const ligne = (libelle: string, montant: number, precision?: string) => (
    <div className="flex items-baseline justify-between gap-2 text-[13px]">
      <span className="min-w-0 truncate text-ink-muted">
        {libelle}
        {precision ? <span className="text-ink-faint"> · {precision}</span> : null}
      </span>
      <span className="shrink-0 tabular-nums text-ink">{formaterEuros(montant)}</span>
    </div>
  );
  return (
    <div className="space-y-1.5 rounded-2xl border border-line bg-surface-2/50 p-4">
      {ligne("Pièces", ch.pieces)}
      {NATURES.filter((n) => ch.mainDOeuvre[n].heures > 0).map((n) => (
        <div key={n}>{ligne(LIBELLES_NATURE[n].libelle, ch.mainDOeuvre[n].montant, `${ch.mainDOeuvre[n].heures} h`)}</div>
      ))}
      {ch.ingredients.montant > 0 ? ligne("Ingrédients peinture", ch.ingredients.montant, `${ch.ingredients.heures} h × ${taux.ingredients} €`) : null}
      <div className="my-2 border-t border-line" />
      {ligne("Total HT", ch.totalHT)}
      {ligne(`TVA ${taux.tva} %`, ch.tva, "estimée")}
      <div className="flex items-baseline justify-between gap-2 pt-1">
        <span className="text-[13px] font-semibold text-ink">Total TTC</span>
        <span className="text-lg font-semibold tabular-nums text-ink">{formaterEuros(ch.totalTTC)}</span>
      </div>
    </div>
  );
}

function CarteRepartition({ assureur, client, explication }: { assureur: number; client: number; explication: string }) {
  return (
    <div className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Assureur</p>
          <p className="text-lg font-semibold tabular-nums text-ink">{formaterEuros(assureur)}</p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Client</p>
          <p className="text-lg font-semibold tabular-nums text-ink">{formaterEuros(client)}</p>
        </div>
      </div>
      <p className="mt-2 text-[12px] text-ink-muted">{explication} Estimation : le rapport de l&apos;expert fait foi.</p>
    </div>
  );
}

// ── Véhicule ────────────────────────────────────────────────────────────────

function OngletVehicule({
  d,
  setD,
  historique,
  onOuvrir,
}: {
  d: DossierCarrosserie;
  setD: (d: DossierCarrosserie) => void;
  historique: DossierLu[];
  onOuvrir: (nom: string) => void;
}) {
  const v = d.vehicule;
  const f = d.fabrication;
  const fab = d.nature === "fabrication";
  const machine = GENRES_A_HEURES.includes(v.genre);
  const pose = (x: Partial<typeof v>) => setD({ ...d, vehicule: { ...v, ...x } });
  const poseF = (x: Partial<typeof f>) => setD({ ...d, fabrication: { ...f, ...x } });
  return (
    <div className="space-y-5">
      {fab ? (
        <Section title="Arrivée du châssis" description="Quand le châssis arrive, la fabrication peut commencer. Un retard du constructeur se voit sur la carte du dossier.">
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block space-y-1.5">
              <span className="block text-[13px] font-medium text-ink">Fourni par</span>
              <select value={f.chassisFourniPar} onChange={(e) => poseF({ chassisFourniPar: e.target.value === "atelier" ? "atelier" : "client" })} className={inputClasses(false)}>
                <option value="client">Le client</option>
                <option value="atelier">L&apos;atelier (acheté)</option>
              </select>
            </label>
            <ChampDate libelle="Attendu le" valeur={f.chassisAttenduLe} onChange={(x) => poseF({ chassisAttenduLe: x })} />
            <ChampDate libelle="Arrivé le" valeur={f.chassisArriveLe} onChange={(x) => poseF({ chassisArriveLe: x })} />
          </div>
        </Section>
      ) : null}
      <Section
        title={fab ? "Châssis" : "Véhicule"}
        description={fab ? "Ce qu'on lit sur le certificat du constructeur : il nourrit la pesée et les certificats." : "Ce qu'on lit sur la carte grise. Le code peinture est sur l'étiquette constructeur."}
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {!fab ? <ChampGenre valeur={v.genre} onChange={(genre) => pose({ genre })} /> : null}
          <ChampTexte libelle="Immatriculation" valeur={v.immatriculation} onChange={(x) => pose({ immatriculation: normaliserImmatriculation(x) })} placeholder={fab ? "Après homologation" : undefined} />
          <ChampTexte
            libelle={machine ? "N° de série" : "N° de série (VIN)"}
            valeur={v.vin}
            onChange={(x) => pose({ vin: x.toUpperCase().replace(/\s/g, "").slice(0, 17) })}
            erreur={machine || vinValide(v.vin) ? undefined : "17 caractères, sans I, O ni Q."}
            placeholder={machine ? "Sur la plaque du constructeur" : "Case E de la carte grise"}
          />
          <ChampDate libelle="1re mise en circulation" valeur={v.miseEnCirculation} onChange={(x) => pose({ miseEnCirculation: x })} />
          <ChampTexte libelle="Marque" valeur={v.marque} onChange={(x) => pose({ marque: x })} />
          <ChampTexte libelle="Modèle" valeur={v.modele} onChange={(x) => pose({ modele: x })} />
          <label className="block space-y-1.5">
            <span className="block text-[13px] font-medium text-ink">Énergie</span>
            <select value={v.energie} onChange={(e) => pose({ energie: e.target.value })} className={inputClasses(false)}>
              <option value="">—</option>
              {ENERGIES.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <ChampTexte libelle="Couleur" valeur={v.couleur} onChange={(x) => pose({ couleur: x })} />
          <ChampTexte libelle="Code peinture" valeur={v.codePeinture} onChange={(x) => pose({ codePeinture: x.toUpperCase() })} />
          <ChampKm libelle={fab ? "Kilométrage" : "Kilométrage à l'arrivée"} valeur={v.kilometrage} onChange={(x) => pose({ kilometrage: x })} />
          {machine ? <ChampHeures libelle="Compteur d'heures à l'arrivée" valeur={v.heures} onChange={(x) => pose({ heures: x })} /> : null}
          {fab || v.genre === "pl" || v.genre === "vul" ? <ChampKg libelle="PTAC" valeur={v.ptac} onChange={(x) => pose({ ptac: x })} /> : null}
        </div>
        <label className="mt-4 block space-y-1.5">
          <span className="block text-[13px] font-medium text-ink">Observations</span>
          <textarea
            rows={3}
            value={d.notes}
            onChange={(e) => setD({ ...d, notes: e.target.value.slice(0, 4000) })}
            placeholder={fab ? "Prescriptions du constructeur, options demandées, contraintes de montage…" : "Rayures déjà présentes, objets laissés dans le véhicule, demande du client…"}
            className={inputClasses(false)}
          />
        </label>
      </Section>

      <Section title="Déjà venu" description="Les autres dossiers de ce véhicule." delay={1}>
        {historique.length === 0 ? (
          <p className="text-[13px] text-ink-muted">Premier passage à l&apos;atelier.</p>
        ) : (
          <ul className="divide-y divide-line">
            {historique.map((h) => (
              <li key={h.nom}>
                <button type="button" onClick={() => onOuvrir(h.nom)} className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-[13px] hover:text-accent">
                  <span className="min-w-0 truncate">
                    {jour(h.dossier.recuLe)} — {h.dossier.chocs.map((c) => c.zone).join(", ") || "sans chiffrage"}
                  </span>
                  <PastilleEtape etape={h.dossier.etape} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

// ── Assurance ───────────────────────────────────────────────────────────────

function OngletAssurance({
  d,
  setD,
  rep,
  envoi,
  onDocument,
}: {
  d: DossierCarrosserie;
  setD: (d: DossierCarrosserie) => void;
  rep: { assureur: number; client: number; explication: string };
  envoi: string | null;
  onDocument: (id: DocumentDeCarrosserie) => void;
}) {
  const a = d.assurance;
  const pose = (x: Partial<typeof a>) => setD({ ...d, assurance: { ...a, ...x } });
  return (
    <Section title="Assurance & expert" description="Qui paie, ce que l'expert a retenu, et la franchise du client.">
      <Interrupteur actif={a.priseEnCharge} onChange={(x) => pose({ priseEnCharge: x })} libelle="Pris en charge par une assurance" aide="Sans assurance, le client règle tout et l'expertise est sautée." />
      {a.priseEnCharge ? (
        <div className="mt-5 space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <ChampTexte libelle="Assureur" valeur={a.assureur} onChange={(x) => pose({ assureur: x })} placeholder="Nom de la compagnie" />
            <ChampTexte libelle="N° de contrat" valeur={a.contrat} onChange={(x) => pose({ contrat: x })} />
            <ChampTexte libelle="N° de sinistre" valeur={a.sinistre} onChange={(x) => pose({ sinistre: x })} />
            <ChampDate libelle="Date du sinistre" valeur={a.dateSinistre} onChange={(x) => pose({ dateSinistre: x })} />
            <ChampTexte libelle="Expert / cabinet" valeur={a.expert} onChange={(x) => pose({ expert: x })} />
            <ChampDate libelle="Passage de l'expert" valeur={a.dateExpertise} onChange={(x) => pose({ dateExpertise: x })} />
            <ChampEuros libelle="Franchise" aide="À la charge du client." valeur={a.franchise} onChange={(x) => pose({ franchise: x })} />
            <ChampEuros libelle="Montant accordé (TTC)" aide="Celui du rapport de l'expert." valeur={a.montantAccorde} onChange={(x) => pose({ montantAccorde: x, accordLe: x !== null && !a.accordLe ? aujourdhuiIci() : a.accordLe })} />
            <ChampDate libelle="Accord reçu le" valeur={a.accordLe} onChange={(x) => pose({ accordLe: x })} />
          </div>
          <Interrupteur
            actif={a.cession}
            onChange={(x) => pose({ cession: x })}
            libelle="Cession de créance"
            aide="Le client cède sa créance : l'assureur vous paie directement, le client ne règle que sa part."
          />
          <div className="grid gap-4 lg:grid-cols-2">
            <CarteRepartition assureur={rep.assureur} client={rep.client} explication={rep.explication} />
            {a.cession ? (
              <TuileDocument id="cession-creance" envoi={envoi} onDocument={onDocument} />
            ) : null}
          </div>
        </div>
      ) : null}
    </Section>
  );
}

// ── Photos & documents ──────────────────────────────────────────────────────

function OngletPhotos({
  lu,
  actions,
  envoi,
  d,
  onDocument,
}: {
  lu: DossierLu;
  actions: ActionsCarrosserie;
  envoi: string | null;
  d: DossierCarrosserie;
  onDocument: (id: DocumentDeCarrosserie) => void;
}) {
  const [photos, setPhotos] = useState<DocumentJoint[] | null>(null);
  const [version, setVersion] = useState(0);
  const [envoiPhoto, setEnvoiPhoto] = useState<CategorieDocument | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const avant = useRef<HTMLInputElement>(null);
  const apres = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let annule = false;
    void actions
      .photos(lu)
      .then((p) => !annule && setPhotos(p))
      .catch(() => !annule && setPhotos([]));
    return () => {
      annule = true;
    };
  }, [actions, lu, version]);

  const joindre = async (fichiers: FileList | null, categorie: CategorieDocument) => {
    if (!fichiers || fichiers.length === 0) return;
    setEnvoiPhoto(categorie);
    setErreur(null);
    try {
      for (const f of Array.from(fichiers)) await actions.joindre(lu, f, categorie);
    } catch (e) {
      setErreur(message(e, "La photo n'a pas pu être jointe."));
    } finally {
      setEnvoiPhoto(null);
      setVersion((v) => v + 1);
    }
  };

  const galerie = (categorie: string) => (photos ?? []).filter((p) => p.categorie === categorie);
  const bloc = (categorie: CategorieDocument, titre: string, entree: React.RefObject<HTMLInputElement | null>, degrade: string) => {
    const liste = galerie(categorie);
    return (
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => entree.current?.click()}
          disabled={envoiPhoto !== null}
          className="group flex w-full items-center gap-3 rounded-2xl border border-line bg-surface p-3.5 text-left transition-colors hover:border-line-strong hover:bg-surface-2 disabled:opacity-60"
        >
          <TuileDegrade degrade={degrade} icone={envoiPhoto === categorie ? Loader2 : Camera} />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-ink">{titre}</span>
            <span className="block text-[12px] text-ink-muted">{liste.length === 0 ? "Aucune photo — prenez-la au téléphone." : `${liste.length} photo${liste.length > 1 ? "s" : ""}`}</span>
          </span>
          <Plus className="size-4 shrink-0 text-accent" />
        </button>
        {/* `capture` ouvre l'appareil photo du téléphone ; l'ordinateur ouvre ses fichiers. */}
        <input ref={entree} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => void joindre(e.target.files, categorie).then(() => (e.target.value = ""))} />
        {liste.length > 0 ? (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {liste.map((p) => (
              <li key={p.nom}>
                <a href={p.url} target="_blank" rel="noreferrer" className="block aspect-square overflow-hidden rounded-xl border border-line bg-surface-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={p.fichier} loading="lazy" className="size-full object-cover" />
                </a>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <Section
        title="Photos"
        description={
          d.nature === "fabrication"
            ? "Le châssis à son arrivée, puis la carrosserie terminée : utiles au client, à l'homologation et en cas de litige."
            : "Avant de toucher au véhicule, puis une fois réparé : la meilleure preuve en cas de litige."
        }
      >
        {photos === null ? (
          <p className="flex items-center gap-2 text-[13px] text-ink-muted">
            <Loader2 className="size-4 animate-spin" /> Lecture des photos…
          </p>
        ) : (
          <div className="grid gap-5 lg:grid-cols-2">
            {bloc("photo-avant", d.nature === "fabrication" ? "Châssis à l'arrivée" : "Photos à l'arrivée", avant, "bg-gradient-to-br from-sky-500 to-blue-600")}
            {bloc("photo-apres", d.nature === "fabrication" ? "Carrosserie terminée" : "Photos après réparation", apres, "bg-gradient-to-br from-emerald-400 to-teal-600")}
          </div>
        )}
        {erreur ? <p className="mt-3 text-[13px] text-[var(--color-danger)]">{erreur}</p> : null}
      </Section>

      <Section title="Documents à signer" description="Créés en PDF depuis le dossier et rangés avec lui. Modèles types : faites-les relire avant le premier usage." delay={1}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {documentsDeLaNature(d.nature)
            .filter((x) => x.id !== "cession-creance" || d.assurance.priseEnCharge)
            .map((x) => (
              <TuileDocument key={x.id} id={x.id} envoi={envoi} onDocument={onDocument} />
            ))}
        </div>
      </Section>

      {actions.documents ? actions.documents(lu) : null}
    </div>
  );
}

function TuileDocument({ id, envoi, onDocument }: { id: DocumentDeCarrosserie; envoi: string | null; onDocument: (id: DocumentDeCarrosserie) => void }) {
  const meta = DOCUMENTS_DE_CARROSSERIE.find((x) => x.id === id)!;
  return (
    <button
      type="button"
      onClick={() => onDocument(id)}
      disabled={envoi !== null}
      className="group flex w-full items-start gap-3 rounded-2xl border border-line bg-surface p-3.5 text-left transition-colors hover:border-line-strong hover:bg-surface-2 disabled:opacity-60"
    >
      <TuileDegrade degrade="bg-gradient-to-br from-slate-500 to-slate-700" icone={envoi === "Document" ? Loader2 : FileSignature} taille="size-9" />
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold text-ink">{meta.libelle}</span>
        <span className="block text-[12px] text-ink-muted">{meta.description}</span>
      </span>
    </button>
  );
}

// ── Restitution ─────────────────────────────────────────────────────────────

/** L'état d'une commande ou d'un ordre cité par le dossier, relu à chaque changement de nom. */
function useEtatDocument(actions: ActionsCarrosserie, doctype: "Sales Order" | "Work Order", nom: string): EtatDuDevis | null {
  const [lu, setLu] = useState<{ pour: string; etat: EtatDuDevis | null } | null>(null);
  useEffect(() => {
    if (!nom) return;
    let annule = false;
    void actions
      .etatDocument(doctype, nom)
      .then((etat) => !annule && setLu({ pour: nom, etat }))
      .catch(() => !annule && setLu({ pour: nom, etat: null }));
    return () => {
      annule = true;
    };
  }, [actions, doctype, nom]);
  return nom && lu?.pour === nom ? lu.etat : null;
}

function OngletRestitution({
  d,
  setD,
  envoi,
  devis,
  actions,
  onDocument,
  onFacture,
}: {
  d: DossierCarrosserie;
  setD: (d: DossierCarrosserie) => void;
  envoi: string | null;
  devis: EtatDuDevis | null;
  actions: ActionsCarrosserie;
  onDocument: (id: DocumentDeCarrosserie) => void;
  onFacture: () => void;
}) {
  const fab = d.nature === "fabrication";
  const machine = GENRES_A_HEURES.includes(d.vehicule.genre);
  const r = d.restitution ?? { le: "", kilometrage: null, heures: null, reserves: "" };
  const pose = (x: Partial<typeof r>) => setD({ ...d, restitution: { ...r, ...x } });
  // La facture d'une fabrication part de la COMMANDE du client ; celle d'une réparation, du devis.
  const commande = useEtatDocument(actions, "Sales Order", fab ? d.fabrication.commande : "");
  const source = fab ? commande : devis;
  const restants = fab ? controlesRestants(d.fabrication) : [];
  return (
    <div className="space-y-5">
      <Section
        title={fab ? "Livraison" : "Restitution"}
        description={fab ? "La date promise, puis le jour où le client prend son véhicule carrossé." : "La date promise, le véhicule de prêt, puis le jour où le client repart."}
      >
        {fab && restants.length > 0 ? (
          <p className="mb-4 flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 text-[13px] text-ink">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
            Contrôle avant livraison incomplet : {restants.length} point{restants.length > 1 ? "s" : ""} à cocher dans « Contrôle & pesée ».
          </p>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <ChampDate libelle={fab ? "Livraison promise" : "Restitution prévue"} valeur={d.restitutionPrevue} onChange={(x) => setD({ ...d, restitutionPrevue: x })} />
          {!fab ? <ChampTexte libelle="Véhicule de prêt confié" valeur={d.vehiculeDePret} onChange={(x) => setD({ ...d, vehiculeDePret: x })} placeholder="Clio grise AB-123-CD" /> : null}
          <ChampDate libelle={fab ? "Livré le" : "Rendu le"} valeur={r.le} onChange={(x) => pose({ le: x })} />
          <ChampKm libelle="Kilométrage au départ" valeur={r.kilometrage} onChange={(x) => pose({ kilometrage: x })} />
          {machine ? <ChampHeures libelle="Compteur d'heures au départ" valeur={r.heures} onChange={(x) => pose({ heures: x })} /> : null}
        </div>
        <label className="mt-4 block space-y-1.5">
          <span className="block text-[13px] font-medium text-ink">Réserves du client</span>
          <textarea rows={3} value={r.reserves} onChange={(e) => pose({ reserves: e.target.value.slice(0, 2000) })} placeholder="Aucune — ou ce que le client signale en reprenant son véhicule." className={inputClasses(false)} />
        </label>
        <div className="mt-4">
          <TuileDocument id={fab ? "pv-livraison" : "pv-restitution"} envoi={envoi} onDocument={onDocument} />
        </div>
      </Section>

      <Section
        title="Facture"
        description={fab ? "Reprise de la commande validée du client, rattachée au dossier." : "Reprise du devis validé, rattachée au dossier, la part de l'assureur et du client en remarque."}
        delay={1}
      >
        {d.facture ? (
          <Link href={`/erp/factures-vente/${encodeURIComponent(d.facture)}`} className={CLASSE_LIEN_BOUTON}>
            <Receipt className="size-4" />
            Ouvrir la facture {d.facture}
          </Link>
        ) : !source ? (
          <p className="text-[13px] text-ink-muted">{fab ? "Rattachez d'abord la commande du client, dans « Fabrication »." : "Créez d'abord le devis depuis le chiffrage."}</p>
        ) : source.docstatus !== 1 ? (
          <p className="text-[13px] text-ink-muted">
            Validez d&apos;abord {fab ? "la" : "le"}{" "}
            <Link href={`/erp/${fab ? "commandes" : "devis"}/${encodeURIComponent(source.nom)}`} className="font-medium text-accent">
              {fab ? "commande" : "devis"} {source.nom}
            </Link>{" "}
            : la facture {fab ? "la" : "le"} reprend.
          </p>
        ) : (
          <Button icon={envoi === "Facture" ? Loader2 : Receipt} disabled={envoi !== null} onClick={onFacture}>
            Facturer le dossier
          </Button>
        )}
      </Section>
    </div>
  );
}

// ── Fabrication sur châssis ─────────────────────────────────────────────────

function LienDocument({ etat, chemin, libelle }: { etat: EtatDuDevis | null; chemin: string; libelle: string }) {
  if (!etat) return null;
  return (
    <Link href={`/erp/${chemin}/${encodeURIComponent(etat.nom)}`} className="flex items-center justify-between gap-2 rounded-xl border border-line p-3 text-[13px] hover:bg-surface-2">
      <span className="truncate font-medium text-ink">
        {libelle} {etat.nom}
      </span>
      <StatusPill status={etat.statut} />
    </Link>
  );
}

function OngletFabrication({ d, setD, actions }: { d: DossierCarrosserie; setD: (d: DossierCarrosserie) => void; actions: ActionsCarrosserie }) {
  const f = d.fabrication;
  const pose = (x: Partial<typeof f>) => setD({ ...d, fabrication: { ...f, ...x } });
  const commande = useEtatDocument(actions, "Sales Order", f.commande);
  const ordre = useEtatDocument(actions, "Work Order", f.ordre);
  return (
    <div className="space-y-5">
      <Section title="La carrosserie" description="Ce qui se construit, et le n° de série gravé sur la plaque du carrossier.">
        <div className="grid gap-4 sm:grid-cols-2">
          <ChampTexte libelle="Désignation" valeur={f.designation} onChange={(x) => pose({ designation: x })} placeholder="Benne TP 3 côtés acier 14 m³" />
          <ChampTexte libelle="N° de série de la carrosserie" valeur={f.numeroSerie} onChange={(x) => pose({ numeroSerie: x.toUpperCase().slice(0, 60) })} />
        </div>
      </Section>

      <Section
        title="Commande et ordre de fabrication"
        description="La commande du client (avec ses options et son acompte) et l'ordre qui la fabrique : la gamme, les postes, les temps pointés vivent dans l'atelier."
        delay={1}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Commande du client">{({ id }) => actions.champLien({ id, doctype: "Sales Order", valeur: f.commande, onChange: (commande) => pose({ commande }) })}</Field>
          <Field label="Ordre de fabrication">{({ id }) => actions.champLien({ id, doctype: "Work Order", valeur: f.ordre, onChange: (ordre) => pose({ ordre }) })}</Field>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <LienDocument etat={commande} chemin="commandes" libelle="Commande" />
          <LienDocument etat={ordre} chemin="ordres-fabrication" libelle="Ordre" />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {!f.commande ? (
            <Link href="/erp/commandes/nouveau" className={CLASSE_LIEN_BOUTON}>
              <Plus className="size-4" />
              Nouvelle commande
            </Link>
          ) : null}
          {!f.ordre ? (
            <Link href="/erp/ordres-fabrication/nouveau" className={CLASSE_LIEN_BOUTON}>
              <Plus className="size-4" />
              Nouvel ordre de fabrication
            </Link>
          ) : null}
          <Link href="/erp/atelier" className={CLASSE_LIEN_BOUTON}>
            <Gauge className="size-4" />
            Pilotage de l&apos;atelier
          </Link>
        </div>
      </Section>
    </div>
  );
}

function OngletControle({
  d,
  setD,
  envoi,
  onDocument,
}: {
  d: DossierCarrosserie;
  setD: (d: DossierCarrosserie) => void;
  envoi: string | null;
  onDocument: (id: DocumentDeCarrosserie) => void;
}) {
  const f = d.fabrication;
  const pose = (x: Partial<typeof f>) => setD({ ...d, fabrication: { ...f, ...x } });
  const cu = chargeUtile(d.vehicule.ptac, f.tare);
  const faits = CONTROLES_AVANT_LIVRAISON.filter((c) => f.controles[c.id] === true).length;
  return (
    <div className="space-y-5">
      <Section title="Contrôle avant livraison" description={`${faits} sur ${CONTROLES_AVANT_LIVRAISON.length} points vérifiés.`}>
        <ul className="grid gap-2 sm:grid-cols-2">
          {CONTROLES_AVANT_LIVRAISON.map((c) => {
            const ok = f.controles[c.id] === true;
            return (
              <li key={c.id}>
                <label
                  className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-[13px] transition-colors ${ok ? "border-emerald-500/40 bg-emerald-500/5" : "border-line bg-surface hover:bg-surface-2"}`}
                >
                  <input
                    type="checkbox"
                    checked={ok}
                    onChange={(e) => pose({ controles: { ...f.controles, [c.id]: e.target.checked } })}
                    className="size-4 shrink-0 accent-[var(--color-ok)]"
                  />
                  <span className={ok ? "text-ink" : "text-ink-muted"}>{c.libelle}</span>
                </label>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title="Pesée" description="La tare du véhicule carrossé, en ordre de marche : elle donne la charge utile, qui se grave sur la plaque de tare." delay={1}>
        <div className="grid gap-4 sm:grid-cols-3">
          <ChampKg libelle="PTAC du châssis" valeur={d.vehicule.ptac} onChange={(x) => setD({ ...d, vehicule: { ...d.vehicule, ptac: x } })} />
          <ChampKg libelle="Tare pesée" valeur={f.tare} onChange={(x) => pose({ tare: x })} />
          <ChampDate libelle="Pesé le" valeur={f.peseLe} onChange={(x) => pose({ peseLe: x })} />
        </div>
        <div className={`mt-4 rounded-2xl border p-4 ${cu !== null && cu <= 0 ? "border-[var(--color-danger)]/50 bg-[var(--color-danger-soft)]" : "border-line bg-surface-2/50"}`}>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Charge utile</p>
          <p className="text-2xl font-semibold tabular-nums text-ink">{cu === null ? "—" : `${cu.toLocaleString("fr-FR")} kg`}</p>
          {cu !== null && cu <= 0 ? <p className="mt-1 text-[12px] text-[var(--color-danger)]">La tare dépasse le PTAC : vérifiez la pesée.</p> : null}
        </div>
        <div className="mt-4">
          <TuileDocument id="pv-pesee" envoi={envoi} onDocument={onDocument} />
        </div>
      </Section>

      <Section title="Homologation" description="Réception par type (modèle déjà homologué) ou à titre isolé : la référence du procès-verbal se reporte sur le certificat." delay={2}>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block space-y-1.5">
            <span className="block text-[13px] font-medium text-ink">Mode</span>
            <select
              value={f.homologation}
              onChange={(e) => pose({ homologation: (HOMOLOGATIONS as readonly string[]).includes(e.target.value) ? (e.target.value as Homologation) : "" })}
              className={inputClasses(false)}
            >
              {HOMOLOGATIONS.map((h) => (
                <option key={h} value={h}>
                  {LIBELLES_HOMOLOGATION[h]}
                </option>
              ))}
            </select>
          </label>
          <ChampTexte libelle="Référence du PV" valeur={f.referenceHomologation} onChange={(x) => pose({ referenceHomologation: x.slice(0, 80) })} />
          <ChampDate libelle="Obtenue le" valeur={f.homologueLe} onChange={(x) => pose({ homologueLe: x })} />
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <TuileDocument id="certificat-carrossier" envoi={envoi} onDocument={onDocument} />
          <TuileDocument id="declaration-ce" envoi={envoi} onDocument={onDocument} />
        </div>
      </Section>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// LES TAUX DE L'ATELIER
// ════════════════════════════════════════════════════════════════════════════

function ReglageDesTaux({
  reglage,
  peutRegler,
  actions,
  onRetour,
  onEnregistre,
}: {
  reglage: { taux: Taux; societe: string; entreprise: string };
  peutRegler: boolean;
  actions: ActionsCarrosserie;
  onRetour: () => void;
  onEnregistre: (t: Taux) => void;
}) {
  const [t, setT] = useState<Taux>(reglage.taux);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const enregistrer = async () => {
    setEnvoi(true);
    setErreur(null);
    try {
      onEnregistre(await actions.enregistrerTaux(reglage.societe, t));
    } catch (e) {
      setErreur(message(e, "Les taux n'ont pas pu être enregistrés."));
      setEnvoi(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <BoutonRetour onClick={onRetour}>Tous les dossiers</BoutonRetour>
      <PageHeader title="Taux de l'atelier" description="Vos prix HT de l'heure, tels que vous les affichez à l'accueil. Ils chiffrent chaque dossier." />
      <Section>
        <fieldset disabled={!peutRegler} data-visite="carrosserie-taux-champs" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {NATURES.map((n) => (
            <ChampEuros
              key={n}
              libelle={`${LIBELLES_NATURE[n].libelle} (€ HT / h)`}
              aide={LIBELLES_NATURE[n].aide}
              valeur={t.heures[n]}
              onChange={(x) => setT({ ...t, heures: { ...t.heures, [n]: x ?? 0 } })}
            />
          ))}
          <ChampEuros libelle="Ingrédients peinture (€ HT / h)" aide="Par heure de peinture : vernis, apprêt, teinte." valeur={t.ingredients} onChange={(x) => setT({ ...t, ingredients: x ?? 0 })} />
          <ChampEuros libelle="TVA annoncée (%)" aide="Pour l'estimation affichée ; le devis applique votre TVA." valeur={t.tva} onChange={(x) => setT({ ...t, tva: Math.min(x ?? 0, 100) })} />
        </fieldset>
        {!peutRegler ? <p className="mt-4 text-[13px] text-ink-muted">Seul le dirigeant règle les taux de l&apos;atelier.</p> : null}
        {erreur ? <p className="mt-4 text-[13px] text-[var(--color-danger)]">{erreur}</p> : null}
        {peutRegler ? (
          <div className="mt-5 flex justify-end border-t border-line pt-4">
            <Button variant="primary" icon={envoi ? Loader2 : Check} disabled={envoi} onClick={() => void enregistrer()} visite="carrosserie-taux-enregistrer">
              Enregistrer les taux
            </Button>
          </div>
        ) : null}
      </Section>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// PETITS CHAMPS
// ════════════════════════════════════════════════════════════════════════════

function BoutonRetour({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 text-[13px] font-medium text-ink-muted hover:text-ink">
      <ChevronLeft className="size-4" />
      {children}
    </button>
  );
}

function ChampTexte({ libelle, valeur, onChange, placeholder, erreur }: { libelle: string; valeur: string; onChange: (v: string) => void; placeholder?: string; erreur?: string }) {
  return (
    <Field label={libelle} error={erreur}>
      {({ id, invalid }) => <Input id={id} invalid={invalid} value={valeur} placeholder={placeholder} onChange={(e) => onChange(e.target.value.slice(0, 140))} />}
    </Field>
  );
}

function ChampDate({ libelle, valeur, onChange }: { libelle: string; valeur: string; onChange: (v: string) => void }) {
  return <Field label={libelle}>{({ id, invalid }) => <Input id={id} invalid={invalid} type="date" value={valeur} onChange={(e) => onChange(e.target.value)} />}</Field>;
}

function ChampKm({ libelle, valeur, onChange }: { libelle: string; valeur: number | null; onChange: (v: number | null) => void }) {
  return (
    <Field label={libelle}>
      {({ id, invalid }) => (
        <Input
          id={id}
          invalid={invalid}
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          value={valeur ?? ""}
          placeholder="km"
          onChange={(e) => onChange(e.target.value === "" ? null : Math.round(lireNombre(e.target.value)))}
        />
      )}
    </Field>
  );
}

function ChampEntier({ libelle, valeur, onChange, unite }: { libelle: string; valeur: number | null; onChange: (v: number | null) => void; unite: string }) {
  return (
    <Field label={libelle}>
      {({ id, invalid }) => (
        <Input
          id={id}
          invalid={invalid}
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          value={valeur ?? ""}
          placeholder={unite}
          onChange={(e) => onChange(e.target.value === "" ? null : Math.round(lireNombre(e.target.value)))}
        />
      )}
    </Field>
  );
}

function ChampKg({ libelle, valeur, onChange }: { libelle: string; valeur: number | null; onChange: (v: number | null) => void }) {
  return <ChampEntier libelle={`${libelle} (kg)`} valeur={valeur} onChange={onChange} unite="kg" />;
}

function ChampHeures({ libelle, valeur, onChange }: { libelle: string; valeur: number | null; onChange: (v: number | null) => void }) {
  return <ChampEntier libelle={libelle} valeur={valeur} onChange={onChange} unite="h" />;
}

function ChampGenre({ valeur, onChange }: { valeur: Genre; onChange: (g: Genre) => void }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-[13px] font-medium text-ink">Genre</span>
      <select value={valeur} onChange={(e) => onChange((GENRES as readonly string[]).includes(e.target.value) ? (e.target.value as Genre) : "vl")} className={inputClasses(false)}>
        {GENRES.map((g) => (
          <option key={g} value={g}>
            {LIBELLES_GENRE[g]}
          </option>
        ))}
      </select>
    </label>
  );
}

function ChampEuros({ libelle, aide, valeur, onChange }: { libelle: string; aide?: string; valeur: number | null; onChange: (v: number | null) => void }) {
  return (
    <Field label={libelle} hint={aide}>
      {({ id, invalid }) => (
        <Input
          id={id}
          invalid={invalid}
          type="number"
          inputMode="decimal"
          min={0}
          step="0.01"
          value={valeur ?? ""}
          onChange={(e) => onChange(e.target.value === "" ? null : lireNombre(e.target.value))}
        />
      )}
    </Field>
  );
}

function Interrupteur({ actif, onChange, libelle, aide, className = "" }: { actif: boolean; onChange: (v: boolean) => void; libelle: string; aide?: string; className?: string }) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 ${className}`}>
      <input type="checkbox" role="switch" checked={actif} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span
        aria-hidden="true"
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 rounded-full transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--color-accent)] ${actif ? "bg-accent" : "bg-line-strong"}`}
      >
        <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-transform ${actif ? "translate-x-5" : "translate-x-0.5"}`} />
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold text-ink">{libelle}</span>
        {aide ? <span className="block text-[12px] text-ink-muted">{aide}</span> : null}
      </span>
    </label>
  );
}
