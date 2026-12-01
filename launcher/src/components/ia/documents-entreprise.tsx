"use client";

import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  AlertCircle,
  ChevronRight,
  Download,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Info,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  Pencil,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";

import { Button } from "@/components/erp/button";
import { errorMessage, toApiError } from "@/lib/api-errors";
import { FORMATS_DEPOSABLES, TAILLE_MAX } from "@/lib/documents-entreprise/regles";
import { cheminDe, descendants, type Dossier } from "@/lib/documents-entreprise/dossiers";
import type { DocumentAffiche, DossierAffiche, EtatDesDocuments } from "@/lib/documents-entreprise/service";

/**
 * L'explorateur des Documents d'entreprise (21/10/2026, demande de Matthias :
 * « une vraie interface pour ranger ces documents »).
 *
 * ── Comme un explorateur de fichiers ────────────────────────────────────────
 *
 *   • l'ARBRE des dossiers à gauche, le CONTENU du dossier ouvert à droite
 *     (au téléphone : le chemin seul, l'arbre se replie) ;
 *   • on GLISSE un document — ou plusieurs, sélectionnés — sur un dossier de
 *     l'arbre ou du contenu pour l'y ranger ; un dossier sur un autre pour
 *     l'y déplacer ; des fichiers du bureau sur le contenu pour les ajouter
 *     au dossier ouvert ;
 *   • une SÉLECTION multiple (cases) : déplacer ou retirer d'un coup ;
 *   • un PANNEAU de détail par document : ce qui a été lu, qui l'a déposé,
 *     « écrit par un tiers », télécharger, ranger, retirer.
 *
 * Tout geste qui écrit est au Dirigeant, contrôlé côté serveur
 * (`lib/documents-entreprise/service.ts`) ; l'écran ne fait que ne pas les
 * proposer aux autres. Ce qu'une personne ne voit pas n'arrive jamais ici.
 */

/** Une lecture en cours se relit toutes les quatre secondes. */
const RELECTURE_MS = 4000;
/** Le type de ce qu'on glisse DEPUIS l'écran (un document, un dossier). */
const GLISSE = "application/x-nodeos-documents";

const nombre = (n: number) => n.toLocaleString("fr-FR");

function taille(octets: number): string {
  if (octets < 1024 * 1024) return `${nombre(Math.max(1, Math.round(octets / 1024)))} Ko`;
  return `${(octets / (1024 * 1024)).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Mo`;
}

const NATURES: Record<DocumentAffiche["nature"], { libelle: string; Icone: typeof FileText; teinte: string }> = {
  pdf: { libelle: "PDF", Icone: FileText, teinte: "bg-[#c0362c]/10 text-[#c0362c]" },
  word: { libelle: "Word", Icone: FileText, teinte: "bg-[#2c6bd1]/10 text-[#2c6bd1]" },
  tableur: { libelle: "Excel", Icone: FileSpreadsheet, teinte: "bg-[#16896a]/10 text-[#16896a]" },
  csv: { libelle: "CSV", Icone: FileSpreadsheet, teinte: "bg-[#16896a]/10 text-[#16896a]" },
  texte: { libelle: "Texte", Icone: FileText, teinte: "bg-[#475467]/10 text-[#475467]" },
  image: { libelle: "Image", Icone: FileImage, teinte: "bg-[#7a52cc]/10 text-[#7a52cc]" },
};

function Etat({ d }: { d: DocumentAffiche }) {
  if (d.etat === "en_lecture") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-ink-muted">
        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
        En lecture
      </span>
    );
  }
  if (d.etat === "illisible") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-danger)]">
        <AlertCircle className="size-3" aria-hidden="true" />
        Illisible
      </span>
    );
  }
  return <span className="rounded-full bg-lime-50 px-2 py-0.5 text-[11px] font-medium text-green-700">Lu par l&apos;IA</span>;
}

/** Ce qui a été lu, en quelques mots. */
function ceQuiAEteLu(d: DocumentAffiche): string | null {
  if (d.etat !== "lu") return null;
  if (d.nature === "pdf" && d.pages) return `${nombre(d.pages)} page${d.pages > 1 ? "s" : ""}`;
  return `${nombre(d.caracteres)} caractères`;
}

/** Ce qu'on glisse : des documents, ou un dossier. */
type Glisse = { documents: string[] } | { dossier: string };

export function DocumentsEntreprise({ initial }: { initial: EtatDesDocuments }) {
  const [etat, setEtat] = useState(initial);
  const [filtre, setFiltre] = useState("");
  const [envois, setEnvois] = useState<string[]>([]);
  const [erreurs, setErreurs] = useState<string[]>([]);
  const [occupe, setOccupe] = useState(false);
  const [ici, setIci] = useState<string | null>(null);
  const [ouverts, setOuverts] = useState<Set<string>>(new Set());
  const [vue, setVue] = useState<"grille" | "liste">("grille");
  const [choisis, setChoisis] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<string | null>(null);
  const [nouveau, setNouveau] = useState<string | null>(null);
  const [renomme, setRenomme] = useState<{ id: string; nom: string } | null>(null);
  const [acces, setAcces] = useState<{ id: string; restreint: boolean; personnes: string[] } | null>(null);
  const [survol, setSurvol] = useState<string | null>(null);
  const champ = useRef<HTMLInputElement>(null);

  const dirigeant = etat.peutDeposer;
  const dossiers = useMemo(() => etat.dossiers ?? [], [etat.dossiers]);
  const pourRegles: Dossier[] = useMemo(() => dossiers.map((d) => ({ ...d, acces: d.acces ?? [] })), [dossiers]);
  const parId = useMemo(() => new Map(dossiers.map((d) => [d.id, d])), [dossiers]);
  // Un dossier retiré ou fermé entre-temps : retour à la racine.
  const dossierOuvert = ici && parId.has(ici) ? ici : null;

  const relire = async () => {
    const r = await fetch("/api/ia/documents", { cache: "no-store" });
    if (r.ok) setEtat((await r.json()) as EtatDesDocuments);
  };

  // Tant qu'un document est en lecture, la liste se relit d'elle-même.
  const enLecture = etat.documents.some((d) => d.etat === "en_lecture");
  useEffect(() => {
    if (!enLecture) return;
    const minuterie = setInterval(() => void relire(), RELECTURE_MS);
    return () => clearInterval(minuterie);
  }, [enLecture]);

  // ── Les appels qui écrivent ────────────────────────────────────────────────

  /** Un appel, puis la liste relue ; l'erreur, dite. */
  const agir = async (url: string, init: RequestInit): Promise<boolean> => {
    try {
      const r = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
      if (!r.ok) throw await toApiError(r);
      return true;
    } catch (err) {
      setErreurs((e) => [...e, errorMessage(err)]);
      return false;
    }
  };

  const enSerie = async (gestes: Array<() => Promise<boolean>>) => {
    setErreurs([]);
    setOccupe(true);
    // Un à un : un refus nomme SON élément sans arrêter les autres.
    for (const g of gestes) await g();
    await relire();
    setOccupe(false);
  };

  const deposer = (fichiers: File[]) => deposerDans(fichiers, dossierOuvert);

  const rangerDocuments = (ids: readonly string[], dossierId: string | null) =>
    enSerie(
      ids.map((id) => () => agir(`/api/ia/documents/${id}`, { method: "PATCH", body: JSON.stringify({ dossierId }) })),
    ).then(() => setChoisis(new Set()));

  const deplacerDossier = (id: string, parentId: string | null) =>
    enSerie([() => agir(`/api/ia/documents/dossiers/${id}`, { method: "PATCH", body: JSON.stringify({ parentId }) })]);

  const retirerDocuments = async (ids: readonly string[]) => {
    const noms = ids.map((id) => etat.documents.find((d) => d.id === id)?.nom).filter(Boolean);
    const quoi = noms.length === 1 ? `« ${noms[0]} »` : `ces ${noms.length} documents`;
    if (!window.confirm(`Retirer ${quoi} ? Les assistants ne les liront plus, et les originaux seront effacés.`)) return;
    await enSerie(ids.map((id) => () => agir(`/api/ia/documents/${id}`, { method: "DELETE" })));
    setChoisis(new Set());
    setDetail(null);
  };

  const marquerTiers = (d: DocumentAffiche, tiers: boolean) =>
    enSerie([() => agir(`/api/ia/documents/${d.id}`, { method: "PATCH", body: JSON.stringify({ tiers }) })]);

  const creerDossier = async () => {
    const nom = nouveau?.trim();
    setNouveau(null);
    if (!nom) return;
    await enSerie([() => agir("/api/ia/documents/dossiers", { method: "POST", body: JSON.stringify({ nom, parentId: dossierOuvert }) })]);
    if (dossierOuvert) setOuverts((o) => new Set(o).add(dossierOuvert));
  };

  const renommer = async () => {
    if (!renomme) return;
    const { id, nom } = renomme;
    setRenomme(null);
    await enSerie([() => agir(`/api/ia/documents/dossiers/${id}`, { method: "PATCH", body: JSON.stringify({ nom }) })]);
  };

  const supprimerDossier = async (d: DossierAffiche) => {
    if (!window.confirm(`Supprimer le dossier « ${d.nom} » ? Il doit être vide.`)) return;
    await enSerie([() => agir(`/api/ia/documents/dossiers/${d.id}`, { method: "DELETE" })]);
    if (dossierOuvert === d.id) setIci(d.parentId);
  };

  const enregistrerAcces = async () => {
    if (!acces) return;
    const { id, restreint, personnes } = acces;
    setAcces(null);
    await enSerie([() => agir(`/api/ia/documents/dossiers/${id}`, { method: "PATCH", body: JSON.stringify({ restreint, acces: personnes }) })]);
  };

  // ── Le glisser-déposer ─────────────────────────────────────────────────────

  const glisserDocument = (e: DragEvent, id: string) => {
    if (!dirigeant) return;
    const ids = choisis.has(id) ? [...choisis] : [id];
    e.dataTransfer.setData(GLISSE, JSON.stringify({ documents: ids } satisfies Glisse));
    e.dataTransfer.effectAllowed = "move";
  };

  const glisserDossier = (e: DragEvent, id: string) => {
    if (!dirigeant) return;
    e.dataTransfer.setData(GLISSE, JSON.stringify({ dossier: id } satisfies Glisse));
    e.dataTransfer.effectAllowed = "move";
  };

  /** Les gestionnaires d'une cible : un dossier (`id`), ou la racine (`null`). */
  const cible = (id: string | null) => ({
    onDragOver: (e: DragEvent) => {
      if (!dirigeant) return;
      const types = Array.from(e.dataTransfer.types);
      if (!types.includes(GLISSE) && !types.includes("Files")) return;
      e.preventDefault();
      e.stopPropagation();
      setSurvol(id ?? "racine");
    },
    onDragLeave: () => setSurvol((s) => (s === (id ?? "racine") ? null : s)),
    onDrop: (e: DragEvent) => {
      if (!dirigeant) return;
      e.preventDefault();
      e.stopPropagation();
      setSurvol(null);
      if (e.dataTransfer.files.length > 0) {
        // Des fichiers du bureau sur un dossier : ils y entrent.
        setIci(id);
        void deposerDans(Array.from(e.dataTransfer.files), id);
        return;
      }
      const brut = e.dataTransfer.getData(GLISSE);
      if (!brut) return;
      const g = JSON.parse(brut) as Glisse;
      if ("documents" in g) void rangerDocuments(g.documents, id);
      else if (g.dossier !== id && !(id && descendants(pourRegles, g.dossier).has(id))) void deplacerDossier(g.dossier, id);
    },
  });

  /** Déposer dans un dossier précis (le glisser-déposer change le dossier ouvert en même temps). */
  const deposerDans = async (fichiers: File[], dossierId: string | null) => {
    if (!dirigeant) return;
    setErreurs([]);
    const refus: string[] = [];
    for (const f of fichiers) {
      if (f.size > TAILLE_MAX) {
        refus.push(`« ${f.name} » dépasse 20 Mo.`);
        continue;
      }
      setEnvois((e) => [...e, f.name]);
      try {
        const corps = new FormData();
        corps.append("fichier", f);
        if (dossierId) corps.append("dossier", dossierId);
        const r = await fetch("/api/ia/documents", { method: "POST", body: corps });
        if (!r.ok) throw await toApiError(r);
      } catch (err) {
        refus.push(errorMessage(err));
      } finally {
        setEnvois((e) => e.filter((n) => n !== f.name));
      }
    }
    await relire();
    setErreurs(refus);
  };

  // ── Ce qui se montre ───────────────────────────────────────────────────────

  const chemin = cheminDe(pourRegles, dossierOuvert);
  const cheminTexte = (id: string | null) => cheminDe(pourRegles, id).map((d) => d.nom).join(" / ");
  const enfants = (parent: string | null) => dossiers.filter((d) => d.parentId === parent);
  const contenu = (id: string) => {
    const dedans = descendants(pourRegles, id);
    return etat.documents.filter((d) => d.dossierId && dedans.has(d.dossierId)).length;
  };
  const recherche = filtre.trim().toLowerCase();
  const docsIci = recherche
    ? etat.documents.filter((d) => d.nom.toLowerCase().includes(recherche))
    : etat.documents.filter((d) => (d.dossierId ?? null) === dossierOuvert);
  const dossiersIci = recherche ? dossiers.filter((d) => d.nom.toLowerCase().includes(recherche)) : enfants(dossierOuvert);
  const options = [
    { id: null as string | null, libelle: "Tous les documents" },
    ...dossiers.map((d) => ({ id: d.id as string | null, libelle: cheminTexte(d.id) })).sort((a, b) => a.libelle.localeCompare(b.libelle)),
  ];
  const docDetail = detail ? etat.documents.find((d) => d.id === detail) ?? null : null;
  const { quota } = etat;
  const ouvrir = (id: string | null) => {
    setIci(id);
    setFiltre("");
    setChoisis(new Set());
    if (id) setOuverts((o) => new Set([...o, ...cheminDe(pourRegles, id).map((d) => d.id)]));
  };
  const basculer = (id: string) =>
    setChoisis((c) => {
      const n = new Set(c);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  /** Une ligne de l'arbre, et ses sous-dossiers s'il est déplié. */
  const Noeud = ({ d, niveau }: { d: DossierAffiche; niveau: number }) => {
    const sous = enfants(d.id);
    const deplie = ouverts.has(d.id);
    const actif = dossierOuvert === d.id;
    return (
      <li>
        <div
          {...cible(d.id)}
          draggable={dirigeant}
          onDragStart={(e) => glisserDossier(e, d.id)}
          className={`group flex items-center gap-1 rounded-lg pr-2 text-[13px] transition-colors ${
            survol === d.id ? "bg-accent-soft ring-1 ring-[var(--color-accent)]" : actif ? "bg-surface-2 font-medium text-ink" : "text-ink-muted hover:bg-surface-2 hover:text-ink"
          }`}
          style={{ paddingLeft: `${4 + niveau * 14}px` }}
        >
          <button
            type="button"
            onClick={() => setOuverts((o) => (deplie ? new Set([...o].filter((x) => x !== d.id)) : new Set(o).add(d.id)))}
            className={`grid size-5 shrink-0 place-items-center rounded ${sous.length ? "" : "invisible"}`}
            aria-label={deplie ? `Replier ${d.nom}` : `Déplier ${d.nom}`}
          >
            <ChevronRight className={`size-3.5 transition-transform ${deplie ? "rotate-90" : ""}`} />
          </button>
          <button type="button" onClick={() => ouvrir(d.id)} className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-left">
            {actif ? <FolderOpen className="size-4 shrink-0 text-[#d97a12]" /> : <Folder className="size-4 shrink-0 text-[#d97a12]" />}
            <span className="truncate">{d.nom}</span>
            {d.restreint ? <Lock className="size-3 shrink-0 text-ink-faint" aria-label="Réservé" /> : null}
          </button>
        </div>
        {deplie && sous.length ? (
          <ul>
            {sous.map((s) => (
              <Noeud key={s.id} d={s} niveau={niveau + 1} />
            ))}
          </ul>
        ) : null}
      </li>
    );
  };

  const courant = dossierOuvert ? parId.get(dossierOuvert) ?? null : null;

  return (
    <div className="space-y-4">
      {/* ── La barre d'outils ─────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2">
        {dirigeant ? (
          <>
            <input
              ref={champ}
              type="file"
              multiple
              className="hidden"
              accept=".pdf,.docx,.xlsx,.csv,.tsv,.txt,.md,.png,.jpg,.jpeg,.webp"
              onChange={(e) => {
                const f = Array.from(e.target.files ?? []);
                e.target.value = "";
                void deposer(f);
              }}
            />
            <Button variant="primary" icon={Upload} onClick={() => champ.current?.click()} disabled={envois.length > 0}>
              Ajouter des fichiers
            </Button>
            <Button variant="secondary" icon={FolderPlus} onClick={() => setNouveau("")}>
              Nouveau dossier
            </Button>
          </>
        ) : null}
        <label className="ml-auto flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-surface px-3 py-1.5 sm:max-w-xs">
          <Search className="size-3.5 shrink-0 text-ink-faint" aria-hidden="true" />
          <input
            value={filtre}
            onChange={(e) => setFiltre(e.target.value)}
            placeholder="Chercher dans tous les dossiers"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none"
          />
          {filtre ? (
            <button type="button" onClick={() => setFiltre("")} aria-label="Effacer la recherche">
              <X className="size-3.5 text-ink-faint" />
            </button>
          ) : null}
        </label>
        <div className="flex rounded-xl border border-line bg-surface p-0.5" role="group" aria-label="Affichage">
          {(["grille", "liste"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setVue(v)}
              aria-pressed={vue === v}
              className={`grid size-8 place-items-center rounded-lg ${vue === v ? "bg-surface-2 text-ink" : "text-ink-faint hover:text-ink"}`}
              aria-label={v === "grille" ? "En vignettes" : "En liste"}
            >
              {v === "grille" ? <LayoutGrid className="size-4" /> : <List className="size-4" />}
            </button>
          ))}
        </div>
      </div>

      {envois.length > 0 || occupe ? (
        <p role="status" className="flex items-center gap-2 text-[13px] text-ink-muted">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {envois.length ? `Envoi de ${envois.map((n) => `« ${n} »`).join(", ")}…` : "Rangement…"}
        </p>
      ) : null}
      {erreurs.length > 0 ? (
        <ul role="alert" className="space-y-1 rounded-xl border border-[var(--color-danger)]/30 bg-[var(--color-danger-soft)] px-4 py-3 text-[13px] text-[var(--color-danger)]">
          {erreurs.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[250px_minmax(0,1fr)]">
        {/* ── L'arbre ────────────────────────────────────────────────────── */}
        <aside className="hidden self-start rounded-2xl border border-line bg-surface p-2 lg:block">
          <div
            {...cible(null)}
            className={`rounded-lg ${survol === "racine" ? "bg-accent-soft ring-1 ring-[var(--color-accent)]" : ""}`}
          >
            <button
              type="button"
              onClick={() => ouvrir(null)}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] ${dossierOuvert === null && !recherche ? "bg-surface-2 font-medium text-ink" : "text-ink-muted hover:bg-surface-2 hover:text-ink"}`}
            >
              <FileText className="size-4 shrink-0 text-ink-faint" />
              Tous les documents
            </button>
          </div>
          <ul className="mt-1">
            {enfants(null).map((d) => (
              <Noeud key={d.id} d={d} niveau={0} />
            ))}
          </ul>
          <p className="mt-3 border-t border-line px-2 pt-2 text-[11px] leading-relaxed text-ink-faint">
            {nombre(quota.documents)} / {nombre(quota.documentsMax)} documents · {nombre(quota.pagesDuMois)} / {nombre(quota.pagesMax)} pages lues ce
            mois-ci
            {dirigeant ? <><br />Glissez un document sur un dossier pour l&apos;y ranger.</> : null}
          </p>
        </aside>

        {/* ── Le contenu ─────────────────────────────────────────────────── */}
        <section
          {...cible(dossierOuvert)}
          className={`relative min-h-[420px] rounded-2xl border bg-surface p-4 transition-colors ${
            survol === (dossierOuvert ?? "racine") ? "border-[var(--color-accent)] bg-accent-soft/40" : "border-line"
          }`}
        >
          {/* Le chemin, et ce qu'on peut faire de ce dossier. */}
          <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
            <nav aria-label="Chemin" className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5 text-[14px]">
              <button type="button" onClick={() => ouvrir(null)} className={`rounded-lg px-1.5 py-0.5 ${courant ? "text-ink-muted hover:bg-surface-2" : "font-medium text-ink"}`}>
                Tous les documents
              </button>
              {chemin.map((d, i) => (
                <span key={d.id} className="flex items-center gap-0.5">
                  <ChevronRight className="size-3.5 text-ink-faint" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => ouvrir(d.id)}
                    className={`rounded-lg px-1.5 py-0.5 ${i === chemin.length - 1 ? "font-medium text-ink" : "text-ink-muted hover:bg-surface-2"}`}
                  >
                    {d.nom}
                  </button>
                </span>
              ))}
              {recherche ? <span className="ml-2 text-[12px] text-ink-faint">· recherche « {filtre.trim()} »</span> : null}
            </nav>
            {dirigeant && courant && !recherche ? (
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => setRenomme({ id: courant.id, nom: courant.nom })} className="flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] text-ink-muted hover:bg-surface-2 hover:text-ink">
                  <Pencil className="size-3.5" /> Renommer
                </button>
                <button
                  type="button"
                  onClick={() => setAcces({ id: courant.id, restreint: courant.restreint, personnes: [...(courant.acces ?? [])] })}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] text-ink-muted hover:bg-surface-2 hover:text-ink"
                >
                  <Users className="size-3.5" /> {courant.restreint ? "Réservé" : "Accès"}
                </button>
                <button type="button" onClick={() => void supprimerDossier(courant)} className="flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] text-ink-muted hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)]">
                  <Trash2 className="size-3.5" /> Supprimer
                </button>
              </div>
            ) : null}
          </div>

          {/* La sélection. */}
          {choisis.size > 0 ? (
            <div className="sticky top-2 z-10 mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 shadow-[0_8px_24px_-16px_rgba(16,24,40,0.35)]">
              <span className="text-[13px] font-medium text-ink">
                {nombre(choisis.size)} sélectionné{choisis.size > 1 ? "s" : ""}
              </span>
              {dirigeant ? (
                <>
                  <label className="flex items-center gap-1.5 text-[12px] text-ink-muted">
                    <FolderInput className="size-3.5" />
                    <select
                      value=""
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v) void rangerDocuments([...choisis], v === "racine" ? null : v);
                      }}
                      className="max-w-56 rounded-lg border border-line bg-surface px-2 py-1 text-[12px] text-ink"
                    >
                      <option value="">Déplacer vers…</option>
                      {options.map((o) => (
                        <option key={o.id ?? "racine"} value={o.id ?? "racine"}>
                          {o.libelle}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="button" onClick={() => void retirerDocuments([...choisis])} className="flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)]">
                    <Trash2 className="size-3.5" /> Retirer
                  </button>
                </>
              ) : null}
              <button type="button" onClick={() => setChoisis(new Set())} className="ml-auto text-[12px] text-ink-faint hover:text-ink">
                Tout désélectionner
              </button>
            </div>
          ) : null}

          {nouveau !== null || renomme ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void (renomme ? renommer() : creerDossier());
              }}
              className="mt-3 flex flex-wrap items-center gap-2"
            >
              <Folder className="size-4 text-[#d97a12]" aria-hidden="true" />
              <input
                autoFocus
                value={renomme ? renomme.nom : nouveau ?? ""}
                onChange={(e) => (renomme ? setRenomme({ ...renomme, nom: e.target.value }) : setNouveau(e.target.value))}
                placeholder="Nom du dossier"
                maxLength={80}
                className="w-64 rounded-xl border border-line bg-surface px-3 py-1.5 text-[13px] text-ink outline-none focus:border-line-strong"
              />
              <Button variant="primary" type="submit">
                {renomme ? "Renommer" : "Créer"}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setNouveau(null);
                  setRenomme(null);
                }}
              >
                Annuler
              </Button>
            </form>
          ) : null}

          {/* Les dossiers d'ici. */}
          {dossiersIci.length > 0 ? (
            <ul className={`mt-4 grid gap-2 ${vue === "grille" ? "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" : ""}`}>
              {dossiersIci.map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    {...cible(d.id)}
                    draggable={dirigeant}
                    onDragStart={(e) => glisserDossier(e, d.id)}
                    onClick={() => ouvrir(d.id)}
                    className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors ${
                      survol === d.id ? "border-[var(--color-accent)] bg-accent-soft" : "border-line hover:border-line-strong hover:bg-surface-2/50"
                    }`}
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#d97a12]/12 text-[#d97a12]">
                      <Folder className="size-5" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 truncate text-[13.5px] font-medium text-ink">
                        {d.nom}
                        {d.restreint ? <Lock className="size-3 shrink-0 text-ink-faint" aria-label="Réservé" /> : null}
                      </span>
                      <span className="block truncate text-[11.5px] text-ink-faint">
                        {recherche && d.parentId ? `dans ${cheminTexte(d.parentId)} · ` : ""}
                        {nombre(contenu(d.id))} document{contenu(d.id) > 1 ? "s" : ""}
                        {d.restreint ? ((d.acces ?? []).length ? ` · ${nombre((d.acces ?? []).length)} pers.` : " · Dirigeant") : ""}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {/* Les documents d'ici. */}
          {docsIci.length > 0 ? (
            vue === "grille" ? (
              <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                {docsIci.map((d) => {
                  const n = NATURES[d.nature];
                  const coche = choisis.has(d.id);
                  return (
                    <li
                      key={d.id}
                      draggable={dirigeant}
                      onDragStart={(e) => glisserDocument(e, d.id)}
                      className={`group relative rounded-xl border p-3 transition-colors ${coche ? "border-[var(--color-accent)] bg-accent-soft/50" : "border-line hover:border-line-strong"}`}
                    >
                      <input
                        type="checkbox"
                        checked={coche}
                        onChange={() => basculer(d.id)}
                        aria-label={`Sélectionner ${d.nom}`}
                        className={`absolute left-2 top-2 size-4 accent-[var(--color-accent)] ${coche ? "" : "opacity-0 group-hover:opacity-100 focus:opacity-100"}`}
                      />
                      <button type="button" onClick={() => setDetail(d.id)} className="block w-full text-left">
                        <span className={`mx-auto grid size-12 place-items-center rounded-xl ${n.teinte}`}>
                          <n.Icone className="size-6" aria-hidden="true" />
                        </span>
                        <span className="mt-2 line-clamp-2 text-center text-[12.5px] font-medium leading-snug text-ink">{d.nom}</span>
                        <span className="mt-1 block text-center text-[11px] text-ink-faint">
                          {n.libelle} · {taille(d.octets)}
                        </span>
                        <span className="mt-1.5 flex justify-center">
                          <Etat d={d} />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <ul className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line">
                {docsIci.map((d) => {
                  const n = NATURES[d.nature];
                  const coche = choisis.has(d.id);
                  return (
                    <li
                      key={d.id}
                      draggable={dirigeant}
                      onDragStart={(e) => glisserDocument(e, d.id)}
                      className={`flex items-center gap-3 px-3 py-2 ${coche ? "bg-accent-soft/50" : "hover:bg-surface-2/50"}`}
                    >
                      <input type="checkbox" checked={coche} onChange={() => basculer(d.id)} aria-label={`Sélectionner ${d.nom}`} className="size-4 accent-[var(--color-accent)]" />
                      <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${n.teinte}`}>
                        <n.Icone className="size-4" aria-hidden="true" />
                      </span>
                      <button type="button" onClick={() => setDetail(d.id)} className="min-w-0 flex-1 text-left">
                        <span className="block truncate text-[13px] font-medium text-ink">{d.nom}</span>
                        <span className="block truncate text-[11.5px] text-ink-faint">
                          {[recherche && d.dossierId ? `dans ${cheminTexte(d.dossierId)}` : null, n.libelle, taille(d.octets), new Date(d.deposeLe).toLocaleDateString("fr-FR")]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </button>
                      <Etat d={d} />
                      <a href={`/api/ia/documents/${d.id}/original`} className="grid size-8 place-items-center rounded-lg text-ink-muted hover:bg-surface-2 hover:text-ink" aria-label={`Télécharger ${d.nom}`}>
                        <Download className="size-4" />
                      </a>
                    </li>
                  );
                })}
              </ul>
            )
          ) : null}

          {dossiersIci.length === 0 && docsIci.length === 0 ? (
            <div className="mt-10 flex flex-col items-center gap-2 text-center">
              <span className="grid size-14 place-items-center rounded-2xl bg-surface-2 text-ink-faint">
                {recherche ? <Search className="size-6" /> : <Upload className="size-6" />}
              </span>
              <p className="text-[14px] font-medium text-ink">{recherche ? "Rien ne porte ce nom" : courant ? "Ce dossier est vide" : "Aucun document pour l'instant"}</p>
              <p className="max-w-sm text-[13px] text-ink-muted">
                {recherche
                  ? "La recherche porte sur les noms des documents et des dossiers que vous voyez."
                  : dirigeant
                    ? "Glissez vos fichiers ici, ou utilisez « Ajouter des fichiers ». Commencez par vos conditions générales, votre grille tarifaire, vos procédures."
                    : "Le Dirigeant de votre entreprise peut en déposer."}
              </p>
              {!recherche && dirigeant ? <p className="text-[11px] text-ink-faint">{FORMATS_DEPOSABLES} — 20 Mo au plus.</p> : null}
            </div>
          ) : null}

          {survol === (dossierOuvert ?? "racine") ? (
            <div className="pointer-events-none absolute inset-2 grid place-items-center rounded-xl border-2 border-dashed border-[var(--color-accent)]">
              <span className="rounded-full bg-surface px-4 py-2 text-[13px] font-medium text-ink shadow">
                Déposer dans « {courant?.nom ?? "Tous les documents"} »
              </span>
            </div>
          ) : null}
        </section>
      </div>

      <p className="flex items-start gap-2 text-[12px] leading-relaxed text-ink-faint">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        Un document sert aux assistants des membres qui voient son dossier, et ils le citent. Un dossier réservé n&apos;est vu que des personnes
        choisies par le Dirigeant. Un PDF ou une image est lu par le service de lecture de Mistral AI ; le texte est masqué de ses données
        personnelles avant chaque envoi au modèle.
      </p>

      {/* ── Le détail d'un document ───────────────────────────────────────── */}
      {docDetail ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-ink/20" onClick={() => setDetail(null)}>
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={docDetail.nom}
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-sm flex-col gap-4 overflow-y-auto border-l border-line bg-surface p-5 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${NATURES[docDetail.nature].teinte}`}>
                {(() => {
                  const I = NATURES[docDetail.nature].Icone;
                  return <I className="size-5" aria-hidden="true" />;
                })()}
              </span>
              <h2 className="min-w-0 flex-1 break-words text-[15px] font-medium text-ink">{docDetail.nom}</h2>
              <button type="button" onClick={() => setDetail(null)} className="grid size-8 place-items-center rounded-lg text-ink-muted hover:bg-surface-2" aria-label="Fermer">
                <X className="size-4" />
              </button>
            </div>
            <Etat d={docDetail} />
            {docDetail.motif ? (
              <p className={`text-[12.5px] ${docDetail.etat === "illisible" ? "text-[var(--color-danger)]" : "text-ink-muted"}`}>{docDetail.motif}</p>
            ) : null}
            <dl className="space-y-2 text-[13px]">
              {[
                ["Dossier", cheminTexte(docDetail.dossierId) || "Tous les documents"],
                ["Format", `${NATURES[docDetail.nature].libelle} · ${taille(docDetail.octets)}`],
                ["Lu par l'IA", ceQuiAEteLu(docDetail) ?? "—"],
                ["Déposé", `le ${new Date(docDetail.deposeLe).toLocaleDateString("fr-FR")}${docDetail.deposePar ? ` par ${docDetail.deposePar}` : ""}`],
              ].map(([k, v]) => (
                <div key={k} className="flex gap-3">
                  <dt className="w-24 shrink-0 text-ink-faint">{k}</dt>
                  <dd className="min-w-0 flex-1 text-ink">{v}</dd>
                </div>
              ))}
            </dl>
            {dirigeant ? (
              <>
                <label className="flex items-start gap-2 rounded-xl border border-line p-3 text-[12.5px] text-ink-muted">
                  <input type="checkbox" checked={docDetail.tiers} onChange={(e) => void marquerTiers(docDetail, e.target.checked)} className="mt-0.5 size-3.5 accent-[var(--color-accent)]" />
                  <span>
                    <span className="block font-medium text-ink">Écrit par un tiers</span>
                    Catalogue fournisseur, offre reçue… : l&apos;assistant demandera votre accord avant d&apos;écrire quoi que ce soit après l&apos;avoir lu.
                  </span>
                </label>
                <label className="space-y-1 text-[12.5px] text-ink-muted">
                  <span className="block">Ranger dans</span>
                  <select
                    value={docDetail.dossierId ?? ""}
                    onChange={(e) => void rangerDocuments([docDetail.id], e.target.value || null)}
                    className="w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-[13px] text-ink"
                  >
                    {options.map((o) => (
                      <option key={o.id ?? "racine"} value={o.id ?? ""}>
                        {o.libelle}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : docDetail.tiers ? (
              <p className="text-[12.5px] text-ink-faint">Écrit par un tiers.</p>
            ) : null}
            <div className="mt-auto flex gap-2">
              <a
                href={`/api/ia/documents/${docDetail.id}/original`}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-line px-3 py-2 text-[13px] font-medium text-ink hover:bg-surface-2"
              >
                <Download className="size-4" /> Télécharger
              </a>
              {dirigeant ? (
                <button
                  type="button"
                  onClick={() => void retirerDocuments([docDetail.id])}
                  className="inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-[13px] font-medium text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)]"
                >
                  <Trash2 className="size-4" /> Retirer
                </button>
              ) : null}
            </div>
          </aside>
        </div>
      ) : null}

      {/* ── Qui voit un dossier ───────────────────────────────────────────── */}
      {acces ? (
        <div role="dialog" aria-modal="true" aria-label="Qui voit ce dossier" className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30 p-3 sm:items-center">
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-medium text-ink">Qui voit « {parId.get(acces.id)?.nom} » ?</h2>
                <p className="mt-1 text-[12.5px] text-ink-muted">Ses sous-dossiers suivent la même règle. Vous, Dirigeant, voyez toujours tout.</p>
              </div>
              <button type="button" onClick={() => setAcces(null)} className="grid size-8 place-items-center rounded-lg text-ink-muted hover:bg-surface-2" aria-label="Fermer">
                <X className="size-4" />
              </button>
            </div>
            <div className="mt-4 space-y-2">
              {[
                { v: false, t: "Tous les membres", s: "Comme les autres documents." },
                { v: true, t: "Seulement certaines personnes", s: "Les autres ne voient ni le dossier, ni ce qu'il contient." },
              ].map((o) => (
                <label key={String(o.v)} className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 ${acces.restreint === o.v ? "border-[var(--color-accent)] bg-accent-soft" : "border-line"}`}>
                  <input type="radio" name="acces" checked={acces.restreint === o.v} onChange={() => setAcces({ ...acces, restreint: o.v })} className="mt-1 accent-[var(--color-accent)]" />
                  <span>
                    <span className="block text-[13.5px] font-medium text-ink">{o.t}</span>
                    <span className="block text-[12px] text-ink-muted">{o.s}</span>
                  </span>
                </label>
              ))}
            </div>
            {acces.restreint ? (
              <ul className="mt-3 max-h-56 space-y-1 overflow-y-auto rounded-xl border border-line p-2">
                {(etat.membres ?? []).map((m) => (
                  <li key={m.id}>
                    <label className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] text-ink hover:bg-surface-2">
                      <input
                        type="checkbox"
                        disabled={m.dirigeant}
                        checked={m.dirigeant || acces.personnes.includes(m.id)}
                        onChange={(e) =>
                          setAcces({
                            ...acces,
                            personnes: e.target.checked ? [...acces.personnes, m.id] : acces.personnes.filter((x) => x !== m.id),
                          })
                        }
                        className="accent-[var(--color-accent)]"
                      />
                      {m.nom}
                      {m.dirigeant ? <span className="text-[11px] text-ink-faint">· Dirigeant, toujours</span> : null}
                    </label>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setAcces(null)}>
                Annuler
              </Button>
              <Button variant="primary" onClick={() => void enregistrerAcces()}>
                Enregistrer
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
