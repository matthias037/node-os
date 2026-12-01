"use client";

import { useState } from "react";
import {
  Building2,
  Clock,
  FileText,
  Plus,
  Printer,
  Wallet,
} from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/erp/button";
import { Section, SectionLabel } from "@/components/erp/section";
import { StatRow, StatTile } from "@/components/erp/stat-tile";
import { StatusPill } from "@/components/erp/status-pill";
import { DataTable, type Column } from "@/components/erp/data-table";
import { ActionsGroupees } from "@/components/erp/actions-groupees";
import { GraphiqueBarres, GraphiqueLigne } from "@/components/admin/graphiques";
import { BandeauEnDirectVue, CartesTempsPasse, TempsParEntreprise } from "@/components/admin/en-direct";
import { CarteVisiteurs } from "@/components/admin/visiteurs";
import type { SeriesExploitation } from "@/lib/admin/series";
import { RechargesVenduesCarte } from "@/components/admin/recharges-vendues";
import { VueDeCarte } from "@/components/crm/carte-pistes";
import { ETATS_SUR_CARTE, type PisteDeCarte } from "@/lib/crm/carte";
import type { PositionDAdresse } from "@/lib/crm/position";
import { COULEURS_PISTE } from "@/config/crm-champs";
import type { RechargesVendues } from "@/lib/admin/recharges";
import { ProfilForm } from "@/components/settings/profil";
import { EntrepriseForm } from "@/components/settings/entreprise-form";
import { FacturationElectroniquePanneau } from "@/components/settings/facturation-electronique";
import { libelleJour, listeJours } from "@/lib/admin/jours";
import { Field, Input, Select } from "@/components/erp/field";
import {
  FormActions,
  FormFull,
  FormGrid,
  OptionalFields,
} from "@/components/erp/form-card";
import { LineItems, formaterEuros, type LineItem } from "@/components/erp/line-items";
import { SkeletonStats, SkeletonTable } from "@/components/erp/skeleton";
import { KanbanErp } from "@/components/erp/kanban-view";
import { SidebarErp } from "@/components/erp/sidebar";
import { RESSOURCES_CRM } from "@/config/crm";
import { RESSOURCES_ERP } from "@/config/erp";
import type { DocumentFrappe } from "@/lib/erp/api";
import { CoursePlayer } from "@/components/ia/cours/course-player";
import { CarteCours, EtapeParcours } from "@/components/ia/cours/catalogue";
import { ALL_COURSES, PARCOURS_IA } from "@/config/courses";
import { TemoinAgent } from "@/components/admin/temoin-agent";
import { TemoinCompteRendu } from "@/components/admin/temoin-compte-rendu";
import { TemoinBoiteMicrosoft } from "@/components/admin/temoin-boite-microsoft";
import { TemoinMail } from "@/components/admin/temoin-mail";
import { TemoinConnecteurs } from "@/components/admin/temoin-connecteurs";
import { TemoinRelectureDesContacts } from "@/components/admin/temoin-contacts";
import { TemoinDossier } from "@/components/admin/temoin-dossier";
import { TemoinMarches } from "@/components/admin/temoin-marches";
import { TemoinMesure } from "@/components/admin/temoin-mesure";
import { TemoinRegistre } from "@/components/admin/temoin-registre";
import { TemoinVisite } from "@/components/visite/temoin-visite";
import { TemoinAccompagnement } from "@/components/accompagnement/temoin-accompagnement";

/** La ressource « Affaires » du CRM, telle que le registre la déclare. */
const AFFAIRES = RESSOURCES_CRM.find((r) => r.slug === "affaires")!;
/** Et « Factures de vente » de l'ERP, pour la barre des gestes groupés. */
const FACTURES_VENTE = RESSOURCES_ERP.find((r) => r.slug === "factures-vente")!;

/** Quatre affaires inventées, réparties sur trois colonnes. */
const AFFAIRES_FICTIVES: DocumentFrappe[] = [
  { name: "CRM-DEAL-0001", organization: "Menuiserie Lefort", next_step: "Rappeler après le salon", expected_deal_value: 6400, expected_closure_date: "2026-09-30", status: "Qualification" },
  { name: "CRM-DEAL-0002", organization: "Garage Central", next_step: "Visite de l'atelier", expected_deal_value: 2900, expected_closure_date: "2026-10-15", status: "Qualification" },
  { name: "CRM-DEAL-0003", organization: "Atelier du Pont", next_step: "Devis envoyé, relancer jeudi", expected_deal_value: 12500, expected_closure_date: "2026-09-24", status: "Proposal/Quotation" },
  { name: "CRM-DEAL-0004", organization: "Cabinet Vasseur", next_step: "Remise à discuter", expected_deal_value: 8940, expected_closure_date: "2026-09-18", status: "Negotiation" },
];

/**
 * Page témoin de la charte NØDE OS.
 *
 * ── À quoi elle sert, et à quoi elle ne sert pas ────────────────────────────
 *
 * Elle sert à JUGER l'apparence avant d'investir dans la plomberie. Aucune
 * donnée n'est réelle, aucun appel n'est fait à Frappe : si l'écran ne
 * convainc pas ici, il ne convaincra pas branché.
 *
 * Elle ne sert pas de bibliothèque de composants exhaustive. On y montre un
 * écran PLAUSIBLE — « Factures de vente » — parce qu'une planche de composants
 * isolés ne dit jamais si l'ensemble tient debout.
 *
 * ⚠️  Réservée au super-administrateur (voir la garde dans la page serveur).
 *     Ce n'est pas un écran client.
 */

interface Facture {
  name: string;
  client: string;
  date: string;
  echeance: string;
  montant: number;
  statut: string;
}

const FACTURES_FICTIVES: Facture[] = [
  { name: "FV-2026-0184", client: "Menuiserie Delaunay", date: "2026-08-04", echeance: "2026-09-03", montant: 4820, statut: "Unpaid" },
  { name: "FV-2026-0183", client: "Garage Poirier & Fils", date: "2026-08-02", echeance: "2026-09-01", montant: 1290.5, statut: "Paid" },
  { name: "FV-2026-0182", client: "Boulangerie Le Fournil", date: "2026-07-28", echeance: "2026-08-27", montant: 640, statut: "Paid" },
  { name: "FV-2026-0181", client: "Atelier Verdier", date: "2026-06-30", echeance: "2026-07-30", montant: 12400, statut: "Overdue" },
  { name: "FV-2026-0180", client: "SCI Les Tilleuls", date: "2026-06-24", echeance: "2026-07-24", montant: 3150, statut: "Partly Paid" },
  { name: "FV-2026-0179", client: "Menuiserie Delaunay", date: "2026-06-18", echeance: "2026-07-18", montant: 890, statut: "Draft" },
];

const COLONNES: Column<Facture>[] = [
  {
    key: "name",
    header: "N°",
    nowrap: true,
    value: (f) => f.name,
    cell: (f) => <span className="font-medium text-ink">{f.name}</span>,
  },
  { key: "client", header: "Client", value: (f) => f.client },
  {
    key: "date",
    header: "Date",
    secondary: true,
    value: (f) => f.date,
    cell: (f) => <span className="text-ink-muted">{formaterDate(f.date)}</span>,
  },
  {
    key: "echeance",
    header: "Échéance",
    secondary: true,
    value: (f) => f.echeance,
    cell: (f) => <span className="text-ink-muted">{formaterDate(f.echeance)}</span>,
  },
  {
    key: "statut",
    header: "État",
    value: (f) => f.statut,
    cell: (f) => <StatusPill status={f.statut} />,
  },
  {
    key: "montant",
    header: "Montant",
    align: "right",
    value: (f) => f.montant,
    cell: (f) => (
      <span className="font-medium text-ink">{formaterEuros(f.montant)}</span>
    ),
  },
];

/**
 * Les mêmes factures, dans la forme que Frappe rend : c'est ce que la barre des
 * gestes groupés lit (`docstatus` décide de ce qui se supprime ou s'annule).
 * Aucun appel n'aboutit ici — le bilan montre alors comment un refus se dit.
 */
const FACTURES_FRAPPE: DocumentFrappe[] = FACTURES_FICTIVES.map((f) => ({
  name: f.name,
  docstatus: f.statut === "Draft" ? 0 : 1,
  customer: f.client,
  posting_date: f.date,
  due_date: f.echeance,
  grand_total: f.montant,
  outstanding_amount: f.statut === "Paid" ? 0 : f.montant,
  status: f.statut,
}));

/**
 * 458 pistes inventées — le nombre qui a révélé le défaut : la liste s'arrêtait
 * à cent, et la recherche ne cherchait que dans ces cent-là. Elles servent à
 * juger les pages, le décompte de la recherche et « Cocher les 458 ».
 */
interface PisteFictive {
  name: string;
  societe: string;
  ville: string;
  statut: string;
}

const METIERS = ["Menuiserie", "Charpente", "Plomberie", "Couverture", "Maçonnerie", "Électricité", "Peinture", "Serrurerie"];
const PATRONYMES = ["Lemoine", "Hébert", "Marie", "Duval", "Leroy", "Vasseur", "Anne", "Lecomte", "Girard", "Poirier", "Tessier"];
const VILLES = ["Bayeux", "Caen", "Saint-Lô", "Vire", "Falaise", "Lisieux", "Carentan"];
const STATUTS_PISTE = ["New", "New", "New", "Contacted", "Nurture", "Qualified"];

const PISTES_FICTIVES: PisteFictive[] = Array.from({ length: 458 }, (_, i) => ({
  name: `CRM-LEAD-2026-${String(458 - i).padStart(5, "0")}`,
  societe: `${METIERS[i % METIERS.length]} ${PATRONYMES[(i * 7) % PATRONYMES.length]}`,
  ville: VILLES[(i * 3) % VILLES.length],
  statut: STATUTS_PISTE[(i * 5) % STATUTS_PISTE.length],
}));

const COLONNES_PISTES: Column<PisteFictive>[] = [
  { key: "societe", header: "Société", nowrap: true, value: (p) => p.societe, cell: (p) => <span className="font-medium text-ink">{p.societe}</span> },
  { key: "ville", header: "Ville", value: (p) => p.ville },
  { key: "statut", header: "État", value: (p) => p.statut, cell: (p) => <StatusPill status={p.statut} /> },
  { key: "name", header: "Référence", secondary: true, value: (p) => p.name, cell: (p) => <span className="text-ink-muted">{p.name}</span> },
];

/**
 * Trente jours d'audience inventés, pour juger les graphiques de
 * l'exploitation : un creux le week-end, un pic un mardi, le jour en cours
 * dessiné en clair.
 */
const JOURS_FICTIFS = listeJours(30, "2026-09-16");
const AUDIENCE_FICTIVE = JOURS_FICTIFS.map((jour, i) => {
  const d = new Date(`${jour}T00:00:00Z`).getUTCDay();
  const base = d === 0 || d === 6 ? 6 : 18;
  const visites = i === 22 ? 61 : base + ((i * 7) % 9);
  return { cle: jour, libelle: libelleJour(jour), valeur: visites, secondaire: visites * 3 + (i % 4), partiel: i === 29 };
});
/**
 * Trente jours de temps passé inventés (migration 101) : du travail en
 * semaine, presque rien le week-end, et des totaux par entreprise.
 */
const TEMPS_FICTIF: SeriesExploitation = {
  jours: 30,
  aujourdhui: JOURS_FICTIFS[29],
  inscriptions: [],
  revenu: [],
  coutIa: [],
  ecrans: [],
  tickets: [],
  temps: JOURS_FICTIFS.map((jour, i) => {
    const d = new Date(`${jour}T00:00:00Z`).getUTCDay();
    const ouvre = d !== 0 && d !== 6;
    return { jour, valeur: ouvre ? 240 + ((i * 53) % 180) : (i % 3) * 15, secondaire: ouvre ? 4 + (i % 4) : i % 2 };
  }),
  tempsDisponible: true,
  tempsParEntreprise: [
    { entreprise: "Menuiserie Delaunay", minutes: 3_870, joursActifs: 21, personnesMax: 4 },
    { entreprise: "Atelier Verdier", minutes: 1_745, joursActifs: 17, personnesMax: 3 },
    { entreprise: "Carrosserie du Bessin", minutes: 410, joursActifs: 6, personnesMax: 1 },
  ],
};

const REVENU_FICTIF = JOURS_FICTIFS.map((jour, i) => ({
  cle: jour,
  libelle: libelleJour(jour),
  valeur: 1180 + Math.floor(i / 6) * 120 + (i > 20 ? 240 : 0),
}));

/**
 * Cent trente pistes inventées, pour juger la carte du CRM telle que l'écran la
 * montre : cent vingt semées autour de Bayeux et de Caen — une sur dix posée
 * « au centre de sa commune », donc exactement au même point que ses voisines —
 * et dix sans ville, que la carte ne peut pas placer et doit compter.
 */
const PISTES_DE_CARTE: PisteDeCarte[] = Array.from({ length: 130 }, (_, i) => ({
  name: `CRM-LEAD-2026-${String(i + 1).padStart(5, "0")}`,
  lead_name: `${["Claire", "Hugo", "Inès", "Paul", "Léa", "Marc"][i % 6]} ${PATRONYMES[(i * 7) % PATRONYMES.length]}`,
  organization: `${METIERS[i % METIERS.length]} ${PATRONYMES[(i * 3) % PATRONYMES.length]}`,
  status: ETATS_SUR_CARTE[(i * 5) % ETATS_SUR_CARTE.length].valeur,
  nodeos_couleur: i % 4 === 0 ? COULEURS_PISTE[(i / 4) % COULEURS_PISTE.length].valeur : "",
  nodeos_adresse: i >= 120 ? "" : `${1 + (i % 40)} rue des Artisans`,
  nodeos_code_postal: i >= 120 ? "" : i % 3 === 0 ? "14000" : "14400",
  nodeos_ville: i >= 120 ? "" : i % 3 === 0 ? "Caen" : "Bayeux",
}));

const POSITIONS_DE_CARTE = new Map<string, PositionDAdresse>(
  PISTES_DE_CARTE.slice(0, 120).map((piste, i) => {
    const centre = i % 3 === 0 ? { lat: 49.1829, lon: -0.3707 } : { lat: 49.2765, lon: -0.7024 };
    // Une spirale régulière : pas de hasard, la planche se relit à l'identique.
    const commune = i % 10 === 0;
    const rayon = commune ? 0 : 0.004 + (i % 17) * 0.006;
    const angle = i * 2.399963;
    if (i === 77) return [piste.name, { etat: "introuvable" }];
    return [
      piste.name,
      {
        etat: "trouvee",
        lat: centre.lat + rayon * Math.sin(angle) * 0.65,
        lon: centre.lon + rayon * Math.cos(angle),
        precision: commune ? "commune" : "adresse",
      },
    ];
  }),
);

/**
 * Trois recharges inventées, pour juger la carte de l'exploitation : une
 * récente, une dont le montant est repris du catalogue (achat d'avant le
 * 12/10/2026), une plus ancienne que trente jours.
 */
const RECHARGES_FICTIVES: RechargesVendues = {
  nature: "mesuré",
  trenteJours: { nombre: 2, htCents: 4500 },
  total: { nombre: 3, htCents: 12500 },
  horsEuro: 0,
  dernieres: [
    { le: "2026-10-12T08:14:00Z", entreprise: "Menuiserie Delaunay", pack: "Pack Croissance", credits: 4000, htCents: 3500, reconstitue: false },
    { le: "2026-10-11T10:46:00Z", entreprise: "Atelier Verdier", pack: "Pack Découverte", credits: 1000, htCents: 1000, reconstitue: true },
    { le: "2026-08-30T15:02:00Z", entreprise: "Garage Poirier & Fils", pack: "Pack Pro Business", credits: 10000, htCents: 8000, reconstitue: false },
  ],
};

function formaterDate(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

export function DesignShowcase() {
  const [vide, setVide] = useState(false);
  const [chargement, setChargement] = useState(false);
  const [lignes, setLignes] = useState<LineItem[]>([
    { id: "l1", description: "Pose de menuiseries — chantier Bel-Air", quantite: 12, prix: 340 },
    { id: "l2", description: "Déplacement forfaitaire", quantite: 1, prix: 90 },
  ]);
  const [client, setClient] = useState("");
  const [erreurClient, setErreurClient] = useState<string | undefined>();
  const [choisis, setChoisis] = useState<Set<string>>(() => new Set());
  const [pistesChoisies, setPistesChoisies] = useState<Set<string>>(() => new Set());

  const factures = vide ? [] : FACTURES_FICTIVES;
  const impayes = FACTURES_FICTIVES.filter((f) =>
    ["Unpaid", "Overdue", "Partly Paid"].includes(f.statut),
  );

  return (
    <div className="mx-auto max-w-[1400px] space-y-8 font-sans">
      {/* ── Bandeau de la page témoin ──────────────────────────────────── */}
      <div className="animate-rise rounded-2xl border border-dashed border-line-strong bg-accent-soft px-5 py-3">
        <p className="text-[13px] text-ink">
          <span className="font-semibold">Page témoin — charte NØDE OS.</span>{" "}
          Données fictives, aucun appel à Frappe. Sert à valider l&apos;apparence
          avant de brancher les écrans réels.
        </p>
      </div>

      {/* ── L'écran plausible ──────────────────────────────────────────── */}
      <PageHeader
        title="Factures de vente"
        description="Vos factures clients, leur état d'encaissement et leurs échéances."
        action={
          <Button variant="primary" icon={Plus}>
            Nouvelle facture
          </Button>
        }
      />

      {chargement ? (
        <SkeletonStats />
      ) : (
        <StatRow>
          <StatTile
            label="Encaissé ce mois"
            value={formaterEuros(1930.5)}
            hint="2 factures réglées"
            icon={Wallet}
            tone="ok"
          />
          <StatTile
            label="À encaisser"
            value={formaterEuros(impayes.reduce((s, f) => s + f.montant, 0))}
            hint={`${impayes.length} factures`}
            icon={Clock}
            tone="warn"
          />
          <StatTile
            label="En retard"
            value={formaterEuros(12400)}
            hint="Atelier Verdier — 37 jours"
            icon={FileText}
            tone="danger"
          />
          <StatTile
            label="Clients actifs"
            value="5"
            hint="Sur les 90 derniers jours"
            icon={Building2}
          />
        </StatRow>
      )}

      <Section
        title="Toutes les factures"
        description="Cliquez une ligne pour l'ouvrir ; cochez-en plusieurs pour agir d'un coup."
        action={
          <Button variant="secondary" icon={Printer}>
            Exporter
          </Button>
        }
        delay={1}
        flush
      >
        {chargement ? null : (
          <ActionsGroupees
            ressource={FACTURES_VENTE}
            documents={FACTURES_FRAPPE}
            choisis={choisis}
            droits={{ ecrire: true, supprimer: true, valider: true, annuler: true }}
            onChoisis={setChoisis}
            onTermine={() => undefined}
          />
        )}
        {chargement ? (
          <SkeletonTable rows={6} />
        ) : (
          <DataTable
            columns={COLONNES}
            rows={factures}
            selection={{ choisis, onChange: setChoisis }}
            searchPlaceholder="Rechercher un client, un numéro…"
            onRowClick={() => {}}
            empty={{
              icon: FileText,
              title: "Aucune facture pour le moment",
              description:
                "Créez votre première facture de vente : elle apparaîtra ici avec son état d'encaissement et son échéance.",
              action: (
                <Button variant="primary" icon={Plus}>
                  Créer une facture
                </Button>
              ),
            }}
          />
        )}
      </Section>

      {/* ── Une liste longue : les pages ───────────────────────────────── */}
      <Section
        title={`${PISTES_FICTIVES.length} documents`}
        description="Une liste longue se lit par pages de cent. La recherche parcourt les 458 ; une page entièrement cochée propose d'étendre aux autres."
        delay={1}
        flush
      >
        <DataTable
          columns={COLONNES_PISTES}
          rows={PISTES_FICTIVES}
          selection={{ choisis: pistesChoisies, onChange: setPistesChoisies }}
          searchPlaceholder="Rechercher dans les pistes…"
          onRowClick={() => {}}
          empty={{
            icon: Building2,
            title: "Aucune piste",
            description: "Les pistes apparaîtront ici.",
          }}
        />
      </Section>

      {/* ── La carte du CRM, telle que l'écran la montre ───────────────── */}
      <div className="space-y-6">
        <VueDeCarte
          pistes={PISTES_DE_CARTE}
          positions={POSITIONS_DE_CARTE}
          placement={null}
          avis={null}
          tronquee={false}
          onActualiser={() => {}}
        />
      </div>

      {/* ── Les recharges vendues, telles que l'exploitation les lit ───── */}
      <div className="grid gap-4 lg:grid-cols-2">
        <RechargesVenduesCarte recharges={RECHARGES_FICTIVES} icone={<Wallet className="size-4" />} />
        <div className="space-y-4">
          <RechargesVenduesCarte recharges={RECHARGES_FICTIVES} icone={<Wallet className="size-4" />} resume />
          <RechargesVenduesCarte
            recharges={{ nature: "mesuré", trenteJours: { nombre: 0, htCents: 0 }, total: { nombre: 0, htCents: 0 }, horsEuro: 0, dernieres: [] }}
            icone={<Wallet className="size-4" />}
            resume
          />
        </div>
      </div>

      {/* ── Les graphiques de l'exploitation ───────────────────────────── */}
      <Section
        title="Graphiques d'exploitation"
        description="Une barre par jour, la valeur exacte au survol, le jour en cours en clair ; la courbe pour une tendance."
        delay={2}
      >
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <SectionLabel>Visites par jour</SectionLabel>
            <div className="mt-3">
              <GraphiqueBarres points={AUDIENCE_FICTIVE} libelleValeur="visites" libelleSecondaire="pages vues" hauteur={160} />
            </div>
          </div>
          <div>
            <SectionLabel>Revenu mensuel récurrent</SectionLabel>
            <div className="mt-3">
              <GraphiqueLigne points={REVENU_FICTIF} format={(v) => formaterEuros(v)} libelleValeur="par mois" hauteur={160} />
            </div>
          </div>
        </div>
      </Section>

      {/* ── En direct et temps passé (29/10/2026) ─────────────────────────── */}
      <Section
        title="En direct et temps passé"
        description="Des totaux, sans nom : personnes en ligne, minutes actives par jour, et les entreprises qui s'en servent le plus."
        delay={2}
      >
        <div className="grid gap-4">
          <BandeauEnDirectVue
            d={{ personnes: 3, entreprises: 2, comptesCad5min: 1, pagesSite5min: 7, visitesSite60min: 12, depuis: Date.parse("2026-10-29T08:12:00Z") }}
            note="Relu toutes les 15 s · compté en mémoire depuis le 29 oct. à 09:12"
          />
          <CarteVisiteurs
            jours={30}
            visiteurs={{
              visiteurs: 412,
              visites: 606,
              nouveaux: 338,
              nouveauxRevenus: 41,
              anciensRevenus: 74,
              parRang: { premiere: 338, deuxieme: 129, troisACinq: 98, sixEtPlus: 41 },
              parJour: [],
              depuis: "2026-08-18",
            }}
          />
          <CartesTempsPasse series={TEMPS_FICTIF} />
          <TempsParEntreprise series={TEMPS_FICTIF} />
        </div>
      </Section>

      {/* ── Mon profil ─────────────────────────────────────────────────── */}
      <Section
        title="Mon profil"
        description="La page qui remplace le profil du Desk de Frappe : le nom, le mot de passe, la session. Ici, aucun enregistrement n'aboutit — pas de session."
        delay={2}
      >
        <ProfilForm
          initial={{
            fullName: "Camille Delaunay",
            email: "camille@menuiserie-delaunay.example",
            role: "Dirigeant",
            entreprise: "Menuiserie Delaunay",
            forfait: "Pro Business",
            membreDepuis: "2026-08-04T09:12:00.000Z",
            photoVersion: null,
          }}
        />
      </Section>

      {/* ── Paramètres de l'entreprise ─────────────────────────────────── */}
      <Section
        title="Paramètres de l'entreprise"
        description="Avec les trois réglages de la facturation électronique : le SIREN se vérifie par sa clé, à la frappe, et doit être celui que porte le numéro de TVA. Ici, aucun enregistrement n'aboutit — pas de session."
        delay={2}
      >
        <EntrepriseForm
          retourLibelle="Paramètres"
          initial={{
            nom: "Menuiserie Delaunay",
            raisonSociale: "Menuiserie Delaunay",
            abreviation: "MD",
            devise: "EUR",
            pays: "France",
            numeroTva: "FR40303265045",
            siren: "303 265 054",
            regimeTva: "Réel normal mensuel",
            natureActivite: "Mixte",
            facturationPrete: true,
            dateCreation: "2014-03-17",
            telephone: "02 31 00 00 00",
            email: "contact@menuiserie-delaunay.example",
            siteWeb: "https://menuiserie-delaunay.example",
            exercice: { nom: "2026", debut: "2026-01-01", fin: "2026-12-31" },
          }}
        />
      </Section>

      {/* ── Facturation électronique ───────────────────────────────────── */}
      <Section
        title="Facturation électronique"
        description="L'écran du Dirigeant, relié au bac à sable : le bandeau d'essai, une facture encaissée, une refusée, une reçue devenue brouillon d'achat et une autre qui attend qu'on lève sa cause. Ici, aucun geste n'aboutit — pas de session."
        delay={2}
      >
        <FacturationElectroniquePanneau
          configuree
          proprietaire={false}
          retour={null}
          reglages={{ siren: "303265045", regimeTva: "Réel normal mensuel", natureActivite: "", disponibles: true }}
          connexion={{
            mode: "autorisation",
            entrepriseId: 2,
            entrepriseNom: "Burger Queen",
            entrepriseNumero: "000000002",
            environnement: "sandbox",
            connecteLe: "2026-09-17T14:02:00.000Z",
            derniereSynchro: "2026-09-17T15:40:00.000Z",
            erreur: null,
            rompue: false,
          }}
          emises={[
            {
              id: "e1", sens: "emise", environnement: "sandbox", idPlateforme: 622056,
              numero: "ACC-SINV-2026-00003-ESSAI-MFO2K1", tiers: "Atelier Lemoine", totalTTC: 1863.79, devise: "EUR",
              dateFacture: "2026-09-16", doctype: "Sales Invoice", document: "ACC-SINV-2026-00003", etat: "fr:212",
              evenements: [
                { id: 1, code: "api:uploaded", le: "2026-09-16T09:00:00.000Z" },
                { id: 2, code: "fr:202", le: "2026-09-16T09:01:00.000Z" },
                { id: 3, code: "fr:212", le: "2026-09-17T08:30:00.000Z" },
              ],
              erreur: null, creeLe: "2026-09-16T09:00:00.000Z",
            },
            {
              id: "e2", sens: "emise", environnement: "sandbox", idPlateforme: 622071,
              numero: "ACC-SINV-2026-00004-ESSAI-MFO2P7", tiers: "SARL Hervieu & Fils", totalTTC: 420, devise: "EUR",
              dateFacture: "2026-09-17", doctype: "Sales Invoice", document: "ACC-SINV-2026-00004", etat: "fr:210",
              evenements: [
                { id: 4, code: "api:uploaded", le: "2026-09-17T10:00:00.000Z" },
                { id: 5, code: "fr:210", texte: "Refusée", le: "2026-09-17T11:12:00.000Z" },
              ],
              erreur: null, creeLe: "2026-09-17T10:00:00.000Z",
            },
          ]}
          recues={[
            {
              id: "r1", sens: "recue", environnement: "sandbox", idPlateforme: 622090,
              numero: "F-2026-0918", tiers: "Tricatel", totalTTC: 1440, devise: "EUR",
              dateFacture: "2026-09-17", doctype: "Purchase Invoice", document: "ACC-PINV-2026-00007", etat: "api:received",
              evenements: [], erreur: null, creeLe: "2026-09-17T15:16:00.000Z",
            },
            {
              id: "r2", sens: "recue", environnement: "sandbox", idPlateforme: 622094,
              numero: "AV-2026-0031", tiers: "Tricatel", totalTTC: 120, devise: "EUR",
              dateFacture: "2026-09-17", doctype: "Purchase Invoice", document: null, etat: "api:received",
              evenements: [],
              erreur: "C'est un avoir : il se saisit depuis la facture d'achat qu'il corrige.",
              creeLe: "2026-09-17T15:31:00.000Z",
            },
          ]}
        />
      </Section>

      {/* ── Le formulaire épuré ────────────────────────────────────────── */}
      <Section
        title="Nouvelle facture de vente"
        description="13 champs obligatoires sur les 144 qu'expose ERPNext. Le reste garde ses valeurs par défaut."
        delay={2}
      >
        <div className="space-y-5">
          <FormGrid>
            <Field
              label="Client"
              required
              error={erreurClient}
              hint="Le client facturé. Ses conditions de paiement s'appliqueront automatiquement."
            >
              {({ id, invalid }) => (
                <Input
                  id={id}
                  invalid={invalid}
                  value={client}
                  onChange={(e) => {
                    setClient(e.target.value);
                    setErreurClient(undefined);
                  }}
                  placeholder="Menuiserie Delaunay"
                />
              )}
            </Field>

            <Field label="Date de facturation" required>
              {({ id, invalid }) => (
                <Input id={id} invalid={invalid} type="date" defaultValue="2026-08-06" />
              )}
            </Field>

            <Field
              label="Échéance"
              required
              hint="Calculée depuis les conditions du client, modifiable."
            >
              {({ id, invalid }) => (
                <Input id={id} invalid={invalid} type="date" defaultValue="2026-09-05" />
              )}
            </Field>

            <Field label="Société émettrice" required>
              {({ id, invalid }) => (
                <Select id={id} invalid={invalid} defaultValue="nodeos">
                  <option value="nodeos">Ma société</option>
                </Select>
              )}
            </Field>
          </FormGrid>

          <div className="space-y-3">
            <SectionLabel>Lignes de la facture</SectionLabel>
            <LineItems items={lignes} onChange={setLignes} />
          </div>

          <OptionalFields label="Options (remise, référence client, notes)">
            <FormGrid>
              <Field label="Référence client" hint="Votre numéro de commande chez le client.">
                {({ id, invalid }) => (
                  <Input id={id} invalid={invalid} placeholder="BC-2026-118" />
                )}
              </Field>

              <Field label="Remise globale (%)">
                {({ id, invalid }) => (
                  <Input id={id} invalid={invalid} type="number" min={0} max={100} placeholder="0" />
                )}
              </Field>

              <FormFull>
                <Field label="Notes" hint="Apparaîtront en bas de la facture imprimée.">
                  {({ id, invalid }) => (
                    <textarea
                      id={id}
                      rows={3}
                      placeholder="Merci de votre confiance."
                      className={`w-full rounded-lg border bg-surface px-3 py-2 text-[13px] text-ink transition-colors placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent/20 ${
                        invalid ? "border-[var(--color-danger)]" : "border-line focus:border-accent"
                      }`}
                    />
                  )}
                </Field>
              </FormFull>
            </FormGrid>
          </OptionalFields>

          <FormActions>
            <Button variant="ghost">Annuler</Button>
            <Button variant="secondary">Enregistrer en brouillon</Button>
            <Button
              variant="primary"
              onClick={() => {
                if (!client.trim()) {
                  setErreurClient("Indiquez le client à facturer.");
                }
              }}
            >
              Valider la facture
            </Button>
          </FormActions>
        </div>
      </Section>

      {/* ── Référence de la charte ─────────────────────────────────────── */}
      <Section
        title="Référence"
        description="Les décisions figées. Toute nouvelle page s'y conforme."
        delay={3}
      >
        <div className="space-y-6">
          <div className="space-y-3">
            <SectionLabel>Couleurs</SectionLabel>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {[
                ["Canvas", "var(--color-canvas)", "#f5f6f8"],
                ["Surface", "var(--color-surface)", "#ffffff"],
                ["Surface 2", "var(--color-surface-2)", "#f2f4f7"],
                ["Ligne", "var(--color-line)", "#e7eaef"],
                ["Encre", "var(--color-ink)", "#101828"],
                ["Accent", "var(--color-accent)", "#e11d48"],
              ].map(([nom, jeton, hex]) => (
                <div key={nom} className="space-y-1.5">
                  <div
                    className="h-12 rounded-xl border border-line"
                    style={{ background: jeton }}
                  />
                  <p className="text-xs font-medium text-ink">{nom}</p>
                  <p className="font-mono text-[11px] text-ink-faint">{hex}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <SectionLabel>États</SectionLabel>
            <div className="flex flex-wrap gap-2">
              {["Draft", "Submitted", "Unpaid", "Partly Paid", "Overdue", "Paid", "Cancelled", "In Process"].map(
                (s) => (
                  <StatusPill key={s} status={s} />
                ),
              )}
            </div>
          </div>

          <div className="space-y-3">
            <SectionLabel>Actions</SectionLabel>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" icon={Plus}>
                Action principale
              </Button>
              <Button variant="secondary">Action secondaire</Button>
              <Button variant="ghost">Action discrète</Button>
              <Button variant="danger">Supprimer</Button>
              <Button variant="secondary" disabled>
                Indisponible
              </Button>
            </div>
            <p className="text-xs text-ink-muted">
              Une seule action principale par écran — l&apos;accent perd tout
              sens dès qu&apos;il se répète.
            </p>
          </div>

          <div className="space-y-3">
            <SectionLabel>Vérifications</SectionLabel>
            <div className="flex flex-wrap gap-2">
              <Button
                variant={vide ? "primary" : "secondary"}
                onClick={() => setVide((v) => !v)}
              >
                {vide ? "Rétablir les données" : "Voir l'état vide"}
              </Button>
              <Button
                variant={chargement ? "primary" : "secondary"}
                onClick={() => setChargement((v) => !v)}
              >
                {chargement ? "Arrêter le chargement" : "Voir le chargement"}
              </Button>
            </div>
            <p className="text-xs text-ink-muted">
              L&apos;état vide est le premier écran d&apos;un nouveau client, et
              le chargement le plus fréquent. Les deux se jugent ici, pas en
              production.
            </p>
          </div>
        </div>
      </Section>

      {/* ── Sur téléphone ──────────────────────────────────────────────────
          Le banc d'essai des gestes tactiles : la barre supérieure et le
          tiroir d'un logiciel, la barre de raccourcis du bas, et le tableau
          avec son bouton « Déplacer » — le glisser-déposer n'existe pas au
          doigt. Données fictives, aucun appel : déplacer une carte ici échoue
          et la carte revient, ce qui est justement le comportement à juger. */}
      <Section
        title="Sur téléphone et tablette"
        description="Réduisez la fenêtre sous 1024 px : la colonne devient un tiroir, la barre du bas apparaît, et chaque carte du tableau porte son bouton de déplacement."
        flush
      >
        <div className="border-b border-line">
          <SidebarErp />
        </div>
        <KanbanErp ressource={AFFAIRES} documents={AFFAIRES_FICTIVES} onChange={() => {}} />
      </Section>

      {/* ── Formations : le catalogue et le lecteur ────────────────────── */}
      <Section
        title="Formations — catalogue"
        description="Une carte par logiciel, une étape numérotée par cours du parcours IA. Progression fictive."
      >
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2">
            {ALL_COURSES.filter((c) => c.track === "logiciel").slice(0, 4).map((entry, i) => (
              <CarteCours
                key={entry.id}
                entry={entry}
                avancement={i === 0 ? { etat: "validee", pourcent: 100 } : i === 1 ? { etat: "en_cours", pourcent: 45 } : { etat: "a_commencer", pourcent: 0 }}
              />
            ))}
          </div>
          <ol className="relative space-y-3 pl-9 sm:pl-11">
            <span aria-hidden className="absolute bottom-6 left-[15px] top-6 w-px bg-line-strong sm:left-[19px]" />
            {ALL_COURSES.filter((c) => c.track === "ia").slice(0, 3).map((entry, i) => (
              <EtapeParcours
                key={entry.id}
                entry={entry}
                numero={i + 1}
                avancement={i === 0 ? { etat: "validee", pourcent: 100 } : i === 1 ? { etat: "en_cours", pourcent: 60 } : { etat: "a_commencer", pourcent: 0 }}
              />
            ))}
          </ol>
        </div>
      </Section>

      {/* ── L'assistant : le fil d'un travail, la carte d'accord, la veille ── */}
      <Section
        title="Assistant — le fil d'un travail"
        description="Les étapes, la carte d'accord pour un lot de gestes, le coût affiché sous la réponse, et les constats de la veille. À gauche l'habillage des assistants, à droite celui de l'Atelier. Données fictives : les boutons ne font rien partir."
      >
        <div className="grid gap-6 lg:grid-cols-2">
          <div id="temoin-agent-panneau" className="max-w-md rounded-2xl border border-line bg-surface p-4">
            <TemoinAgent ton="panneau" />
          </div>
          <div id="temoin-agent-atelier" className="rounded-2xl border border-zinc-200 bg-[#f6f8fc] p-4">
            <TemoinAgent ton="atelier" />
          </div>
        </div>
      </Section>

      {/* ── Sessions IA : le compte-rendu d'une réunion ───────────────────── */}
      <Section
        title="Sessions IA — compte-rendu d'une réunion"
        description="La fiche d'une séance, sur une réunion inventée : les suites à donner de chaque nature, un sujet et sa synthèse, les citations et l'instant où les écouter. L'enregistrement est un silence fabriqué ici ; rien n'est lu ni écrit."
        flush
      >
        <div id="temoin-compte-rendu" className="p-5">
          <TemoinCompteRendu />
        </div>
      </Section>

      {/* ── Connecteurs : l'agenda, les salons, les automatisations ────────── */}
      <Section
        title="Connecteurs — l'agenda, les salons, les automatisations"
        description="L'écran des connecteurs sur des données inventées : des tuiles qui disent l'état de chaque branchement, et un panneau à la fois. Le même écran du Dirigeant figure quatre fois, ouvert sur chacun de ses panneaux ; puis un salarié, et ce que l'écran dit quand cela casse. Les boutons appellent les vraies routes, qui refusent ici faute de session."
        flush
      >
        <div id="temoin-connecteurs" className="bg-canvas p-5">
          <TemoinConnecteurs />
        </div>
      </Section>

      {/* ── Connecteurs : relire son carnet de contacts ────────────────────── */}
      <Section
        title="Connecteurs — relire son carnet de contacts"
        description="Le choix des contacts, sur un carnet inventé comme en ont les gens : des clients, un fournisseur, sa mère et son médecin. Rien n'est coché d'avance. L'ajout est simulé : on y voit une réussite, un doublon et un refus."
        flush
      >
        <div id="temoin-contacts" className="bg-canvas p-5">
          <TemoinRelectureDesContacts />
        </div>
      </Section>

      {/* ── CRM : les marchés publics ──────────────────────────────────────── */}
      <Section
        title="CRM — les marchés publics"
        description="L'écran des appels d'offres, sur six annonces inventées : la liste triée d'après le métier, les trois gestes (suivre, résumer, écarter), le réglage du tri, et les cas où il n'y a rien à montrer. Rien n'est lu au BOAMP ni écrit."
        flush
      >
        <div id="temoin-marches" className="bg-canvas p-5">
          <TemoinMarches />
        </div>
      </Section>

      {/* ── CRM : le dossier d'un marché public ────────────────────────────── */}
      <Section
        title="CRM — le dossier d'un marché public"
        description="Ce qu'on voit en ouvrant une annonce : l'avis en entier, rangé — pièces, critères, lots, règles, dates, acheteur — et les étapes de la réponse. Deux avis inventés, lus par le vrai code ; les gestes n'écrivent nulle part."
        flush
      >
        <div id="temoin-dossier" className="bg-canvas p-5">
          <TemoinDossier />
        </div>
      </Section>

      {/* ── CRM : « Compléter » depuis le registre des entreprises ─────────── */}
      <Section
        title="CRM — « Compléter » une piste depuis le registre"
        description="Le bandeau d'une fiche de piste ou d'entreprise : ce que le registre de l'État en dit, et ce qu'on en recopie. Entreprises inventées ; rien n'est demandé au registre ni écrit."
        flush
      >
        <div id="temoin-registre" className="bg-canvas p-5">
          <TemoinRegistre />
        </div>
      </Section>

      {/* ── Visite guidée : l'accueil, puis un geste ───────────────────────── */}
      <Section
        title="Visite guidée — le tour de l'accueil, puis un geste"
        description="Ce qu'un nouveau venu voit à sa première connexion : l'écran se floute, sauf ce qu'on lui montre. La visite et le moteur sont les vrais ; seul l'accueil est un décor."
        flush
      >
        <div id="temoin-visite" className="bg-canvas p-5">
          <TemoinVisite />
        </div>
      </Section>

      {/* ── L'accompagnement de la mise en route ──────────────────────────── */}
      <Section
        title="Accompagnement — la mise en route, une étape à la fois"
        description="La fenêtre qui se pose en bas à droite chez un Dirigeant qui arrive : le vrai parcours d'un espace Starter, des constats inventés. Sommaire, pause, « C'est fait », « Passer » : les boutons agissent sur place, rien n'est enregistré."
        flush
      >
        <div id="temoin-accompagnement" className="bg-canvas p-5">
          <TemoinAccompagnement />
        </div>
      </Section>

      {/* ── Exploitation : le parcours d'inscription ───────────────────────── */}
      <Section
        title="Exploitation — le parcours d'inscription"
        description="Ce que l'espace d'exploitation dit de l'inscription, sur un mois inventé : combien ouvrent la page, combien essaient, où chaque chemin perd du monde, ce qui a été refusé, et d'où l'on vient."
        flush
      >
        <div id="temoin-mesure" className="bg-canvas p-5">
          <TemoinMesure />
        </div>
      </Section>

      {/* ── Messagerie : relier sa boîte Microsoft 365 ─────────────────────── */}
      <Section
        title="Messagerie — relier sa boîte Microsoft 365"
        description="Le bloc des réglages de la messagerie, sur trois états inventés : avant de relier, boîte reliée dans un espace qui éprouve l'envoi, et liaison que Microsoft ne reconnaît plus. Rien n'est lu ni écrit."
        flush
      >
        <div id="temoin-boite-microsoft" className="bg-canvas p-5">
          <TemoinBoiteMicrosoft />
        </div>
      </Section>

      {/* ── NØDE Mail : les trois colonnes ─────────────────────────────────── */}
      <Section
        title="NØDE Mail — boîtes, liste, lecture"
        description="L'écran de la messagerie, sur des boîtes et des messages inventés : un message ouvert, puis une liste sans message choisi. Rien n'est lu ni écrit."
        flush
      >
        <div id="temoin-mail" className="bg-canvas p-5">
          <TemoinMail />
        </div>
      </Section>

      <Section title="Formations — lecteur" description="Le lecteur de cours, sur le premier cours du parcours IA. L'enregistrement de la progression échoue ici en silence : aucune session." flush>
        <div id="banc-formation" className="p-5">
          <CoursePlayer course={PARCOURS_IA[0]} initialStep={1} initialScore={null} />
        </div>
      </Section>
    </div>
  );
}
