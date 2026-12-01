"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronLeft,
  Cog,
  Hammer,
  Plus,
  Power,
  Timer,
  Trash2,
  Wrench,
} from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Section } from "@/components/erp/section";
import { StatRow, StatTile } from "@/components/erp/stat-tile";
import { SkeletonStats, SkeletonTable } from "@/components/erp/skeleton";
import { Button } from "@/components/erp/button";
import { inputClasses } from "@/components/erp/field";
import { CLASSE_LIEN_BOUTON } from "@/components/ia/connecteurs-kit";
import { CHAMP_MAINTENANCE } from "@/config/erp-champs";
import { utilisateurConnecte, verifierPermission, type DocumentFrappe } from "@/lib/erp/api";
import { chargerAtelier, changerCarnet, heuresDepuis, type DonneesAtelier } from "@/lib/erp/gpao-api";
import { posteDepuisDocument } from "@/lib/erp/gpao";
import { nombreLisible } from "@/lib/erp/fabrication";
import {
  CAUSES_DE_PANNE,
  TACHES_TYPES,
  declarerPanne,
  echeances,
  etatDeMachine,
  indicateurs,
  lireCarnet,
  nouvelId,
  panneEnCours,
  remettreEnService,
  tacheFaite,
  type CarnetDeMaintenance,
  type Echeance,
  type EtatDeMachine,
  type TacheDeMaintenance,
} from "@/lib/erp/maintenance";

/**
 * La maintenance des machines (17/10/2026) — « la maintenance industrielle
 * avec les machines » (Matthias).
 *
 * Vue d'ensemble en tuiles : une par machine, son état en un mot coloré, ce
 * qui est dû. Puis UN panneau à la fois : la machine choisie, ses entretiens
 * (« Fait »), sa panne (« Déclarer », « Remettre en service »), ses chiffres
 * sur 30 jours, son journal. Une panne déclarée ARRÊTE la machine pour le
 * planning (`status: Problem`) ; un entretien dû y prend ses heures.
 */

interface Machine {
  doc: DocumentFrappe;
  nom: string;
  heuresParJour: number;
  carnet: CarnetDeMaintenance;
  echeances: Echeance[];
  etat: EtatDeMachine;
  heuresDepuis: Map<string, number>;
}

const ETATS: Record<EtatDeMachine, { libelle: string; pastille: string; carte: string; icone: typeof Cog }> = {
  "en-panne": {
    libelle: "En panne",
    pastille: "bg-[var(--color-danger)] text-white",
    carte: "border-[var(--color-danger)]/50 bg-[var(--color-danger-soft)]",
    icone: AlertTriangle,
  },
  "en-maintenance": { libelle: "En maintenance", pastille: "bg-violet-500 text-white", carte: "border-violet-500/40 bg-violet-500/5", icone: Wrench },
  arretee: { libelle: "Arrêtée", pastille: "bg-slate-500 text-white", carte: "border-line bg-surface-2", icone: Power },
  "a-entretenir": { libelle: "Entretien dû", pastille: "bg-[var(--color-warn)] text-white", carte: "border-amber-500/40 bg-amber-500/5", icone: CalendarClock },
  "en-service": { libelle: "En service", pastille: "bg-[var(--color-ok)] text-white", carte: "border-line bg-surface", icone: CheckCircle2 },
};

const TEINTE_ECHEANCE = {
  "en-retard": "text-[var(--color-danger)]",
  bientot: "text-[var(--color-warn)]",
  "a-jour": "text-ink-muted",
} as const;

function aujourdhuiIci(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dateHeure(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

function duree(h: number | null): string {
  if (h === null) return "—";
  if (h < 1) return `${Math.round(h * 60)} min`;
  return `${nombreLisible(Math.round(h * 10) / 10)} h`;
}

export function MaintenanceMachines() {
  const parametres = useSearchParams();
  const [donnees, setDonnees] = useState<DonneesAtelier | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [choisie, setChoisie] = useState<string | null>(parametres.get("poste"));
  const [version, setVersion] = useState(0);
  const [peut, setPeut] = useState(false);
  const aujourdhui = useMemo(() => aujourdhuiIci(), []);

  useEffect(() => {
    let annule = false;
    chargerAtelier()
      .then((d) => !annule && (setDonnees(d), setErreur(null)))
      .catch((e: unknown) => !annule && setErreur(e instanceof Error ? e.message : "Lecture impossible."));
    return () => {
      annule = true;
    };
  }, [version]);

  useEffect(() => {
    void verifierPermission("Workstation", "write").then(setPeut).catch(() => setPeut(false));
  }, []);

  const machines: Machine[] = useMemo(() => {
    if (!donnees) return [];
    return donnees.postes
      .map((doc) => posteDepuisDocument(doc))
      .filter((p) => !p.sousTraite)
      .map((p) => {
        const doc = donnees.postes.find((d) => d.name === p.nom)!;
        const carnet = lireCarnet(doc[CHAMP_MAINTENANCE]);
        const depuis = new Map(carnet.taches.map((t) => [t.id, heuresDepuis(donnees.marche, p.nom, t.derniereFois)]));
        const ech = echeances(carnet.taches, depuis, aujourdhui);
        return { doc, nom: p.nom, heuresParJour: p.heuresParJour, carnet, echeances: ech, etat: etatDeMachine(String(doc.status ?? ""), carnet, ech), heuresDepuis: depuis };
      });
  }, [donnees, aujourdhui]);

  const relire = useCallback(() => setVersion((v) => v + 1), []);
  const machine = machines.find((m) => m.nom === choisie) ?? null;
  const enPanne = machines.filter((m) => m.etat === "en-panne").length;
  const dues = machines.reduce((s, m) => s + m.echeances.filter((e) => e.etat === "en-retard").length, 0);
  const bientot = machines.reduce((s, m) => s + m.echeances.filter((e) => e.etat === "bientot").length, 0);
  const maintenant = new Date();
  const dispo = machines.map((m) => indicateurs(m.carnet, m.heuresParJour, maintenant).disponibilite).filter((d): d is number => d !== null);
  const dispoMoyenne = dispo.length > 0 ? dispo.reduce((s, d) => s + d, 0) / dispo.length : null;

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader
        title="Maintenance des machines"
        description="L'état de chaque machine, l'entretien à faire, les pannes et ce qu'elles coûtent en heures."
        action={
          <span className="flex flex-wrap gap-2">
            <Link href="/erp/atelier" className={CLASSE_LIEN_BOUTON}>
              Pilotage
            </Link>
            <Link href="/erp/atelier-3d" className={CLASSE_LIEN_BOUTON}>
              Atelier 3D
            </Link>
          </span>
        }
      />

      {erreur ? (
        <Section>
          <EmptyState icon={AlertTriangle} title="Lecture impossible" description={erreur} />
        </Section>
      ) : !donnees ? (
        <>
          <SkeletonStats />
          <Section flush>
            <SkeletonTable rows={5} />
          </Section>
        </>
      ) : !donnees.maison ? (
        <Section>
          <EmptyState
            icon={Wrench}
            title="Le carnet de maintenance n'est pas encore prêt"
            description="Votre ERP n'a pas pu recevoir le champ qui garde le carnet de chaque machine. Rechargez la page dans un instant ; si le message reste, écrivez au support."
          />
        </Section>
      ) : machines.length === 0 ? (
        <Section>
          <EmptyState
            icon={Cog}
            title="Aucune machine"
            description="Décrivez vos machines comme postes de travail : leur carnet de maintenance apparaîtra ici."
            action={
              <Link href="/erp/postes-travail/nouveau" className={CLASSE_LIEN_BOUTON}>
                Nouveau poste
              </Link>
            }
          />
        </Section>
      ) : (
        <>
          {/* Une machine ouverte a ses propres chiffres : ceux de l'atelier s'effacent (jamais plus de quatre tuiles). */}
          {machine ? null : (
          <StatRow>
            <StatTile label="En panne" value={String(enPanne)} hint={enPanne > 0 ? machines.filter((m) => m.etat === "en-panne").map((m) => m.nom).join(", ") : "aucune machine"} icon={AlertTriangle} tone={enPanne > 0 ? "danger" : "ok"} />
            <StatTile label="Entretiens dus" value={String(dues)} hint={bientot > 0 ? `et ${bientot} cette semaine` : "rien d'autre cette semaine"} icon={CalendarClock} tone={dues > 0 ? "warn" : "ok"} />
            <StatTile label="Disponibilité" value={dispoMoyenne === null ? "—" : `${nombreLisible(Math.round(dispoMoyenne * 1000) / 10)} %`} hint="moyenne des machines, 30 jours" icon={Activity} tone={dispoMoyenne !== null && dispoMoyenne < 0.9 ? "warn" : "neutral"} />
            <StatTile label="Machines" value={String(machines.length)} hint="suivies" icon={Cog} />
          </StatRow>
          )}

          {machine ? (
            <FicheMachine key={machine.nom} machine={machine} peut={peut} onRetour={() => setChoisie(null)} onChange={relire} />
          ) : (
            <Section title="Vos machines" description="Touchez une machine pour son carnet." delay={1}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {machines.map((m, i) => (
                  <TuileMachine key={m.nom} machine={m} indice={i} onChoisir={() => setChoisie(m.nom)} />
                ))}
              </div>
            </Section>
          )}
        </>
      )}
    </div>
  );
}

function TuileMachine({ machine, indice, onChoisir }: { machine: Machine; indice: number; onChoisir: () => void }) {
  const e = ETATS[machine.etat];
  const Icone = e.icone;
  const prochaine = machine.echeances[0];
  const i = indicateurs(machine.carnet, machine.heuresParJour, new Date());
  const panne = panneEnCours(machine.carnet);
  return (
    <button
      type="button"
      onClick={onChoisir}
      className={`animate-rise rounded-2xl border p-4 text-left transition-transform hover:-translate-y-0.5 ${e.carte}`}
      style={{ animationDelay: `${indice * 40}ms` }}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white">
            <Cog className={`size-5 ${machine.etat === "en-service" ? "animate-[spin_6s_linear_infinite]" : ""}`} />
          </span>
          <span className="truncate text-[14px] font-semibold text-ink">{machine.nom}</span>
        </span>
        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${e.pastille}`}>
          <Icone className="size-3" /> {e.libelle}
        </span>
      </div>
      <p className="mt-3 text-[12px] text-ink-muted">
        {panne
          ? `${panne.cause || "Panne"} · depuis ${dateHeure(panne.debut)}`
          : prochaine
            ? (
                <>
                  {prochaine.tache.libelle} : <span className={TEINTE_ECHEANCE[prochaine.etat]}>{prochaine.phrase}</span>
                </>
              )
            : "Aucun entretien prévu — ajoutez-en dans son carnet."}
      </p>
      <div className="mt-3 flex items-center gap-2">
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
          <span
            className={`block h-full ${i.disponibilite !== null && i.disponibilite < 0.9 ? "bg-[var(--color-warn)]" : "bg-[var(--color-ok)]"}`}
            style={{ width: `${(i.disponibilite ?? 1) * 100}%` }}
          />
        </span>
        <span className="text-[11px] tabular-nums text-ink-muted">{i.disponibilite === null ? "—" : `${Math.round(i.disponibilite * 100)} % dispo`}</span>
      </div>
    </button>
  );
}

function FicheMachine({ machine, peut, onRetour, onChange }: { machine: Machine; peut: boolean; onRetour: () => void; onChange: () => void }) {
  const [message, setMessage] = useState<{ ton: "ok" | "erreur"; texte: string } | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [panneOuverte, setPanneOuverte] = useState(false);
  const [cause, setCause] = useState<string>(CAUSES_DE_PANNE[0]);
  const [remarque, setRemarque] = useState("");
  const [ajout, setAjout] = useState(false);
  const panne = panneEnCours(machine.carnet);
  const i = indicateurs(machine.carnet, machine.heuresParJour, new Date());
  const e = ETATS[machine.etat];

  const agir = async (libelle: string, changer: (c: CarnetDeMaintenance, par: string) => CarnetDeMaintenance, statut?: "Production" | "Problem" | "Maintenance") => {
    setEnCours(true);
    setMessage(null);
    try {
      const par = await utilisateurConnecte().catch(() => "");
      await changerCarnet(machine.nom, (c) => changer(c, par), statut);
      setMessage({ ton: "ok", texte: libelle });
      onChange();
    } catch (err) {
      setMessage({ ton: "erreur", texte: err instanceof Error ? err.message : "Enregistrement refusé." });
    } finally {
      setEnCours(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" icon={ChevronLeft} onClick={onRetour}>
          Toutes les machines
        </Button>
        <h2 className="text-xl font-semibold tracking-tight text-ink">{machine.nom}</h2>
        <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${e.pastille}`}>{e.libelle}</span>
        <span className="ml-auto flex flex-wrap gap-2">
          {peut && !panne ? (
            <Button variant="danger" icon={AlertTriangle} onClick={() => setPanneOuverte((v) => !v)} disabled={enCours}>
              Déclarer une panne
            </Button>
          ) : null}
          {peut && panne ? (
            <Button
              variant="primary"
              icon={Power}
              disabled={enCours}
              onClick={() => void agir(`${machine.nom} est remise en service.`, (c) => remettreEnService(c, remarque.trim(), new Date()), "Production")}
            >
              Remettre en service
            </Button>
          ) : null}
        </span>
      </div>

      {message ? (
        <p role="status" className={`rounded-lg px-3 py-2 text-[13px] ${message.ton === "ok" ? "bg-emerald-500/10 text-[var(--color-ok)]" : "bg-[var(--color-danger-soft)] text-[var(--color-danger)]"}`}>
          {message.texte}
        </p>
      ) : null}

      {panneOuverte && !panne ? (
        <Section title="Déclarer une panne" description="La machine passe en panne : le planning ne lui donne plus d'heures aujourd'hui, et le temps d'arrêt se compte jusqu'à sa remise en service.">
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {CAUSES_DE_PANNE.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCause(c)}
                  className={`rounded-xl border px-3 py-2 text-[13px] transition-colors ${cause === c ? "border-[var(--color-danger)] bg-[var(--color-danger-soft)] font-medium text-[var(--color-danger)]" : "border-line text-ink-muted hover:bg-surface-2"}`}
                >
                  {c}
                </button>
              ))}
            </div>
            <textarea value={remarque} onChange={(ev) => setRemarque(ev.target.value)} rows={2} placeholder="Ce qui s'est passé (facultatif)" className={inputClasses(false)} />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setPanneOuverte(false)} disabled={enCours}>
                Annuler
              </Button>
              <Button
                variant="danger"
                icon={AlertTriangle}
                disabled={enCours}
                onClick={() =>
                  void agir(
                    `Panne déclarée sur ${machine.nom}.`,
                    (c, par) => declarerPanne(c, cause, remarque.trim(), par, new Date()),
                    "Problem",
                  ).then(() => {
                    setPanneOuverte(false);
                    setRemarque("");
                  })
                }
              >
                {enCours ? "Enregistrement…" : "Déclarer la panne"}
              </Button>
            </div>
          </div>
        </Section>
      ) : null}

      {panne ? (
        <Section delay={1}>
          <div className="flex flex-wrap items-start gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-[var(--color-danger)] text-white">
              <Hammer className="size-5" />
            </span>
            <div className="min-w-0 flex-1 text-[13px]">
              <p className="font-semibold text-ink">
                {panne.cause || "Panne"} · depuis {dateHeure(panne.debut)}
              </p>
              {panne.remarque ? <p className="text-ink-muted">{panne.remarque}</p> : null}
              <textarea value={remarque} onChange={(ev) => setRemarque(ev.target.value)} rows={2} placeholder="Ce qui a été réparé (facultatif, noté à la remise en service)" className={`${inputClasses(false)} mt-2`} />
            </div>
          </div>
        </Section>
      ) : null}

      <StatRow>
        <StatTile label="Disponibilité" value={i.disponibilite === null ? "—" : `${nombreLisible(Math.round(i.disponibilite * 1000) / 10)} %`} hint="30 derniers jours" icon={Activity} tone={i.disponibilite !== null && i.disponibilite < 0.9 ? "warn" : "ok"} />
        <StatTile label="Pannes" value={String(i.pannes)} hint={`${duree(i.heuresDePanne)} d'arrêt`} icon={AlertTriangle} tone={i.pannes > 0 ? "warn" : "neutral"} />
        <StatTile label="Réparation moyenne" value={duree(i.mttr)} hint="MTTR" icon={Timer} />
        <StatTile label="Entre deux pannes" value={duree(i.mtbf)} hint="MTBF, en heures ouvertes" icon={Activity} />
      </StatRow>

      <Section
        title="Entretiens"
        description="Tous les N jours, ou toutes les N heures pointées sur la machine. Un entretien dû prend sa durée au planning."
        delay={2}
        action={
          peut && !ajout ? (
            <Button icon={Plus} onClick={() => setAjout(true)}>
              Ajouter
            </Button>
          ) : undefined
        }
      >
        {ajout ? (
          <AjoutDeTache
            existantes={machine.carnet.taches}
            onAnnuler={() => setAjout(false)}
            onAjouter={(t) =>
              void agir(`« ${t.map((x) => x.libelle).join(", ")} » ajouté au carnet.`, (c) => ({ ...c, taches: [...c.taches, ...t] })).then(() => setAjout(false))
            }
          />
        ) : null}
        {machine.echeances.length === 0 && !ajout ? (
          <p className="text-[13px] text-ink-muted">Aucun entretien dans le carnet. « Ajouter » propose les entretiens courants d&apos;une machine d&apos;usinage.</p>
        ) : (
          <ul className="divide-y divide-line">
            {machine.echeances.map((ech) => (
              <li key={ech.tache.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <span className={`size-2.5 shrink-0 rounded-full ${ech.etat === "en-retard" ? "bg-[var(--color-danger)]" : ech.etat === "bientot" ? "bg-[var(--color-warn)]" : "bg-[var(--color-ok)]"}`} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium text-ink">{ech.tache.libelle}</span>
                  <span className="block text-[12px] text-ink-muted">
                    {[ech.tache.jours ? `tous les ${ech.tache.jours} j` : null, ech.tache.heures ? `toutes les ${ech.tache.heures} h de marche` : null, ech.tache.dureeMinutes ? `${ech.tache.dureeMinutes} min d'arrêt` : null]
                      .filter(Boolean)
                      .join(" · ")}
                    {ech.tache.heures ? ` · ${nombreLisible(Math.round((machine.heuresDepuis.get(ech.tache.id) ?? 0) * 10) / 10)} h pointées depuis` : ""}
                  </span>
                </span>
                <span className={`text-[12px] font-medium ${TEINTE_ECHEANCE[ech.etat]}`}>{ech.phrase}</span>
                {peut ? (
                  <span className="flex gap-1.5">
                    <Button
                      icon={Check}
                      disabled={enCours}
                      onClick={() => void agir(`« ${ech.tache.libelle} » noté comme fait aujourd'hui.`, (c, par) => tacheFaite(c, ech.tache.id, ech.tache.dureeMinutes, "", par, new Date()))}
                    >
                      Fait
                    </Button>
                    <button
                      type="button"
                      aria-label={`Retirer ${ech.tache.libelle}`}
                      title="Retirer du carnet"
                      disabled={enCours}
                      onClick={() => void agir(`« ${ech.tache.libelle} » retiré du carnet.`, (c) => ({ ...c, taches: c.taches.filter((t) => t.id !== ech.tache.id) }))}
                      className="rounded-xl p-2 text-ink-faint transition-colors hover:bg-surface-hover hover:text-[var(--color-danger)] disabled:opacity-50"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[12px] text-ink-faint">
          Heures de marche = temps pointé sur les fiches de travail de la machine. Une machine qui tourne seule pendant la pause n&apos;y est pas comptée.
        </p>
      </Section>

      <Section title="Journal" description="Pannes et entretiens, du plus récent au plus ancien." delay={3}>
        {machine.carnet.journal.length === 0 ? (
          <p className="text-[13px] text-ink-muted">Rien encore.</p>
        ) : (
          <ol className="relative space-y-3 border-l border-line pl-4">
            {[...machine.carnet.journal].reverse().slice(0, 40).map((ev) => (
              <li key={ev.id} className="relative text-[13px]">
                <span className={`absolute -left-[21px] top-1 size-2.5 rounded-full ${ev.type === "panne" ? "bg-[var(--color-danger)]" : "bg-violet-500"}`} />
                <span className="font-medium text-ink">{ev.type === "panne" ? `Panne · ${ev.cause}` : `Entretien · ${ev.cause}`}</span>
                <span className="block text-[12px] text-ink-muted">
                  {dateHeure(ev.debut)}
                  {ev.fin ? ` → ${dateHeure(ev.fin)}` : " · en cours"}
                  {ev.par ? ` · ${ev.par}` : ""}
                </span>
                {ev.remarque ? <span className="block text-[12px] text-ink-muted">{ev.remarque}</span> : null}
              </li>
            ))}
          </ol>
        )}
      </Section>
    </div>
  );
}

function AjoutDeTache({
  existantes,
  onAnnuler,
  onAjouter,
}: {
  existantes: TacheDeMaintenance[];
  onAnnuler: () => void;
  onAjouter: (t: TacheDeMaintenance[]) => void;
}) {
  const libres = TACHES_TYPES.filter((t) => !existantes.some((e) => e.libelle === t.libelle));
  const [libelle, setLibelle] = useState("");
  const [periode, setPeriode] = useState("30");
  const [unite, setUnite] = useState<"jours" | "heures">("jours");
  const [minutes, setMinutes] = useState("30");
  const valide = libelle.trim() && Number(periode) > 0;
  return (
    <div className="mb-4 space-y-3 rounded-xl border border-line p-3">
      {libres.length > 0 ? (
        <div>
          <p className="mb-2 text-[12px] font-medium text-ink-muted">Les entretiens courants, d&apos;un geste :</p>
          <div className="flex flex-wrap gap-2">
            {libres.map((t) => (
              <button
                key={t.libelle}
                type="button"
                onClick={() => onAjouter([{ ...t, id: nouvelId(), derniereFois: null }])}
                className="rounded-xl border border-line px-3 py-2 text-left text-[12px] transition-colors hover:border-accent hover:bg-accent/5"
              >
                <span className="block font-medium text-ink">{t.libelle}</span>
                <span className="text-ink-muted">{t.jours ? `tous les ${t.jours} j` : `toutes les ${t.heures} h`}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto_auto]">
        <input value={libelle} onChange={(e) => setLibelle(e.target.value)} placeholder="Ou un autre : « Changer les filtres »" className={inputClasses(false)} />
        <span className="flex items-center gap-1.5 text-[12px] text-ink-muted">
          tous les
          <input inputMode="numeric" value={periode} onChange={(e) => setPeriode(e.target.value)} className={`${inputClasses(false)} !w-16 text-right`} />
          <select value={unite} onChange={(e) => setUnite(e.target.value as "jours" | "heures")} className={`${inputClasses(false)} !w-auto`}>
            <option value="jours">jours</option>
            <option value="heures">h de marche</option>
          </select>
        </span>
        <span className="flex items-center gap-1.5 text-[12px] text-ink-muted">
          <input inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} className={`${inputClasses(false)} !w-16 text-right`} />
          min d&apos;arrêt
        </span>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onAnnuler}>
          Fermer
        </Button>
        <Button
          variant="primary"
          icon={Plus}
          disabled={!valide}
          onClick={() =>
            onAjouter([
              {
                id: nouvelId(),
                libelle: libelle.trim().slice(0, 140),
                jours: unite === "jours" ? Math.round(Number(periode)) : null,
                heures: unite === "heures" ? Math.round(Number(periode)) : null,
                dureeMinutes: Math.max(0, Math.round(Number(minutes) || 0)),
                derniereFois: null,
              },
            ])
          }
        >
          Ajouter cet entretien
        </Button>
      </div>
    </div>
  );
}
