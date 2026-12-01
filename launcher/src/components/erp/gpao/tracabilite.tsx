"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowDownToLine, ArrowUpFromLine, Factory, Loader2, ScanSearch, Search } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Section } from "@/components/erp/section";
import { Button } from "@/components/erp/button";
import { inputClasses } from "@/components/erp/field";
import { nombreLisible } from "@/lib/erp/fabrication";
import { PIECES_DE_TRACABILITE } from "@/lib/erp/gpao";
import { tracer, type Trace } from "@/lib/erp/gpao-api";
import { lireDocument, type DocumentFrappe } from "@/lib/erp/api";
import { PanneauDocuments } from "@/components/erp/documents";

/**
 * La traçabilité — devant une réclamation : « ce lot, d'où vient-il, et chez
 * qui est-il parti ? »
 *
 * Un lot ou un numéro de série se cherche ; l'écran dit ses mouvements (entré
 * par une réception ou une fabrication, sorti vers un client ou une autre
 * fabrication), ce qui a servi à le faire, et ce qu'il a servi à faire. Chaque
 * lot cité se clique : on remonte ou on descend la chaîne un pas à la fois.
 *
 * La recherche vit dans l'adresse (`?lot=`) : un lot se partage par un lien,
 * et le bouton « précédent » du navigateur remonte d'un pas.
 */

function jourCourt(jour: string): string {
  if (!jour) return "—";
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${jour.slice(0, 10)}T00:00:00Z`));
}

export function Tracabilite() {
  const params = useSearchParams();
  const router = useRouter();
  const chemin = usePathname();
  const recherche = params.get("lot") ?? "";
  // La saisie suit l'adresse : un lot cliqué, ou « précédent », la remplace.
  const [saisie, setSaisie] = useState({ pour: recherche, texte: recherche });
  const texte = saisie.pour === recherche ? saisie.texte : recherche;
  const [trace, setTrace] = useState<{ pour: string; lue: Trace } | null>(null);
  const [erreur, setErreur] = useState<{ pour: string; texte: string } | null>(null);

  useEffect(() => {
    if (!recherche) return;
    let annule = false;
    tracer(recherche)
      .then((lue) => !annule && setTrace({ pour: recherche, lue }))
      .catch((e: unknown) => !annule && setErreur({ pour: recherche, texte: e instanceof Error ? e.message : "Lecture impossible." }));
    return () => {
      annule = true;
    };
  }, [recherche]);

  const ouvrir = (lot: string) => router.push(`${chemin}?lot=${encodeURIComponent(lot.trim())}`);
  const t = trace?.pour === recherche ? trace.lue : null;
  const e = erreur?.pour === recherche ? erreur.texte : null;

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <PageHeader title="Traçabilité" description="D'où vient un lot ou un numéro de série, ce qui a servi à le faire, et chez qui il est parti." />

      <Section>
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (texte.trim()) ouvrir(texte);
          }}
        >
          <label htmlFor="lot" className="sr-only">
            Lot ou numéro de série
          </label>
          <input id="lot" value={texte} onChange={(ev) => setSaisie({ pour: recherche, texte: ev.target.value })} placeholder="LOT-00012, SN-4471…" className={`${inputClasses(false)} flex-1`} autoComplete="off" />
          <Button type="submit" variant="primary" icon={Search}>
            Tracer
          </Button>
        </form>
      </Section>

      {!recherche ? (
        <Section delay={1}>
          <EmptyState
            icon={ScanSearch}
            title="Cherchez un lot"
            description="Le numéro est sur l'étiquette, le bon de livraison ou la fiche de l'ordre de fabrication. Pour qu'un article ait des lots, cochez « Suivi par lot » sur sa fiche."
          />
        </Section>
      ) : e ? (
        <Section delay={1}>
          <EmptyState icon={ScanSearch} title="Lecture impossible" description={e} />
        </Section>
      ) : !t ? (
        <Section delay={1}>
          <p className="flex items-center gap-2 text-[13px] text-ink-muted">
            <Loader2 className="size-4 animate-spin" /> Recherche des mouvements de {recherche}…
          </p>
        </Section>
      ) : t.genre === null ? (
        <Section delay={1}>
          <EmptyState
            icon={ScanSearch}
            title={`« ${t.recherche} » introuvable`}
            description="Aucun mouvement de stock validé ne porte ce lot ni ce numéro de série. Vérifiez l'orthographe : majuscules, tirets et zéros comptent."
          />
        </Section>
      ) : (
        <ResultatDeTrace trace={t} ouvrir={ouvrir} />
      )}
    </div>
  );
}

/** Les documents du LOT (certificat matière, PV, analyse) — si la personne lit les lots. */
function DocumentsDuLot({ lot }: { lot: string }) {
  const [doc, setDoc] = useState<{ pour: string; lu: DocumentFrappe | null } | null>(null);
  useEffect(() => {
    let annule = false;
    lireDocument("Batch", lot)
      .then((lu) => !annule && setDoc({ pour: lot, lu }))
      .catch(() => !annule && setDoc({ pour: lot, lu: null }));
    return () => {
      annule = true;
    };
  }, [lot]);
  const lu = doc?.pour === lot ? doc.lu : null;
  return lu ? <PanneauDocuments doctype="Batch" doc={lu} delay={4} /> : null;
}

function ResultatDeTrace({ trace, ouvrir }: { trace: Trace; ouvrir: (lot: string) => void }) {
  const entrees = trace.mouvements.filter((m) => m.entree);
  const sorties = trace.mouvements.filter((m) => !m.entree);
  const solde = trace.mouvements.reduce((s, m) => s + m.lots.reduce((x, l) => x + (m.entree ? l.quantite : -l.quantite), 0), 0);

  return (
    <>
      <Section delay={1}>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <span>
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{trace.genre === "lot" ? "Lot" : "Numéro de série"}</span>
            <span className="text-lg font-semibold text-ink">{trace.recherche}</span>
          </span>
          <span>
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Article</span>
            <Link href={`/erp/articles/${encodeURIComponent(trace.article)}`} className="text-[14px] font-medium text-ink hover:text-accent">
              {trace.article}
            </Link>
          </span>
          <span>
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Encore en stock</span>
            <span className="text-[14px] font-medium tabular-nums text-ink">{nombreLisible(Math.max(0, solde))}</span>
          </span>
        </div>
      </Section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Section title="D'où il vient" description="Ses entrées en stock." delay={2}>
          <Mouvements liste={entrees} entree />
          {trace.composants.length > 0 ? (
            <div className="mt-4 border-t border-line pt-4">
              <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-ink-faint">
                <ArrowUpFromLine className="size-3.5" /> Fabriqué avec
              </p>
              <LotsCliquables lots={trace.composants} ouvrir={ouvrir} />
            </div>
          ) : null}
        </Section>
        <Section title="Où il est allé" description="Ses sorties : clients, fabrications." delay={3}>
          <Mouvements liste={sorties} entree={false} />
          {trace.produits.length > 0 ? (
            <div className="mt-4 border-t border-line pt-4">
              <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-ink-faint">
                <ArrowDownToLine className="size-3.5" /> A servi à fabriquer
              </p>
              <LotsCliquables lots={trace.produits} ouvrir={ouvrir} />
            </div>
          ) : null}
        </Section>
      </div>
      {trace.genre === "lot" ? <DocumentsDuLot lot={trace.recherche} /> : null}
    </>
  );
}

function Mouvements({ liste, entree }: { liste: Trace["mouvements"]; entree: boolean }) {
  if (liste.length === 0) {
    return <p className="text-[13px] text-ink-muted">{entree ? "Aucune entrée connue." : "Rien n'est sorti : tout est encore en stock."}</p>;
  }
  return (
    <ul className="space-y-3">
      {liste.map((m) => {
        const piece = PIECES_DE_TRACABILITE[m.piece];
        const p = m.pieceLue;
        const quantite = m.lots.reduce((s, l) => s + l.quantite, 0);
        return (
          <li key={m.nom} className="rounded-xl border border-line px-3 py-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-[13px] font-medium text-ink">
                {p?.fabrication ? (entree ? "Fabriqué" : "Consommé en fabrication") : piece?.libelle ?? m.piece}
                <span className="ml-1.5 tabular-nums text-ink-muted">{nombreLisible(quantite)}</span>
              </span>
              <span className="text-[12px] text-ink-muted">{jourCourt(p?.date || m.date)}</span>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 text-[12px]">
              {piece ? (
                <Link href={`/erp/${piece.slug}/${encodeURIComponent(m.numero)}`} className="text-ink-muted hover:text-accent">
                  {m.numero}
                </Link>
              ) : (
                <span className="text-ink-muted">{m.numero}</span>
              )}
              {p?.tiers ? <span className="text-ink">{p.tiers}</span> : null}
              {p?.ordre ? (
                <Link href={`/erp/ordres-fabrication/${encodeURIComponent(p.ordre)}`} className="inline-flex items-center gap-1 text-ink hover:text-accent">
                  <Factory className="size-3" /> {p.ordre}
                </Link>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function LotsCliquables({ lots, ouvrir }: { lots: Trace["composants"]; ouvrir: (lot: string) => void }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {lots.map((l, i) => (
        <li key={`${l.lot}${l.serie}${i}`}>
          <button
            type="button"
            onClick={() => ouvrir(l.lot || l.serie)}
            className="rounded-lg border border-line px-2.5 py-1.5 text-left text-[12px] transition-colors hover:border-line-strong hover:bg-surface-2"
          >
            <span className="block font-medium text-ink">{l.lot || l.serie}</span>
            <span className="block text-ink-muted">
              {l.article} · {nombreLisible(l.quantite)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
