"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";

import { Button } from "@/components/erp/button";
import {
  CLASSE_FOCUS_DEDANS,
  CLASSE_LIEN_BOUTON,
  CaseRonde,
  CocheAnimee,
  Message,
  Pastille,
  Repli,
  TuileDegrade,
  type Retour,
} from "@/components/ia/connecteurs-kit";
import { POLES, RESSOURCES_ERP, type PoleId } from "@/config/erp";
import { METIERS, type MetierId } from "@/config/metiers";
import { toApiError, errorMessage } from "@/lib/api-errors";
import { ECRANS_MINIMUM, ecransAffiches, ecransDeLErp, ecransDuMetier, type ReglageDeMetier } from "@/lib/metier/composition";
import { ressourcePourLeMetier } from "@/lib/metier/mots";
import type { PropositionDeMetier } from "@/lib/metier/naf";

/**
 * « Votre métier » — ce que l'ERP affiche, selon ce que fait l'entreprise.
 *
 * ── L'écran, en deux gestes ─────────────────────────────────────────────────
 *
 *   1. toucher la TUILE de son métier : les écrans se cochent et se décochent
 *      d'eux-mêmes, on voit aussitôt ce que l'ERP proposera ;
 *   2. ajuster si besoin, écran par écran, puis enregistrer.
 *
 * Peu de texte, et le reste sous « Bon à savoir » : voir la demande du
 * 07/10/2026 sur les connecteurs, dont cet écran reprend les pièces.
 *
 * ── Ce qui est proposé n'est jamais choisi à sa place ───────────────────────
 *
 * Le métier lu au registre des entreprises porte une pastille « Proposé ».
 * Aucune tuile n'est sélectionnée d'office : tant que le Dirigeant n'a rien
 * enregistré, son ERP affiche tout.
 *
 * ── Les données viennent du rendu SERVEUR ───────────────────────────────────
 *
 * Comme les autres cartes des réglages : pas de chargement au montage.
 */

const ORDRE_POLES: PoleId[] = ["comptabilite", "logistique", "production"];

function memesEcrans(a: ReadonlySet<string>, b: readonly string[]): boolean {
  return a.size === b.length && b.every((e) => a.has(e));
}

export function MetierDeLEntreprise({ initial, proposition }: { initial: ReglageDeMetier | null; proposition: PropositionDeMetier | null }) {
  const router = useRouter();
  const [enregistre, setEnregistre] = useState<ReglageDeMetier | null>(initial);
  const [metier, setMetier] = useState<MetierId | null>(initial?.metier ?? null);
  const [coches, setCoches] = useState<Set<string>>(() => new Set(ecransAffiches(initial)));
  const [occupe, setOccupe] = useState(false);
  const [retour, setRetour] = useState<Retour | undefined>();
  const [reussi, setReussi] = useState(false);

  const ecrans = useMemo(
    () =>
      RESSOURCES_ERP.map((r) => {
        const dansSesMots = ressourcePourLeMetier(r, metier);
        return { cle: `erp/${r.slug}`, pole: r.pole as PoleId, libelle: dansSesMots.libelle, icone: r.icone };
      }),
    [metier],
  );

  const total = ecransDeLErp().length;
  const inchange = metier !== null && enregistre !== null && metier === enregistre.metier && memesEcrans(coches, ecransAffiches(enregistre));
  const pret = metier !== null && !inchange && coches.size >= ECRANS_MINIMUM && !occupe;

  function choisir(id: MetierId) {
    setMetier(id);
    // Revenir sur le métier enregistré retrouve ce qu'on y avait coché ; tout
    // autre métier repart de ce qu'il prévoit.
    setCoches(new Set(enregistre?.metier === id ? ecransAffiches(enregistre) : ecransDuMetier(id)));
    setRetour(undefined);
    setReussi(false);
  }

  function basculer(cle: string) {
    if (metier === null) return;
    setCoches((avant) => {
      const apres = new Set(avant);
      if (apres.has(cle)) apres.delete(cle);
      else apres.add(cle);
      return apres;
    });
    setRetour(undefined);
    setReussi(false);
  }

  async function enregistrer() {
    if (metier === null) return;
    setOccupe(true);
    setRetour(undefined);
    try {
      const reponse = await fetch("/api/settings/metier", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ metier, ecrans: [...coches] }),
      });
      if (!reponse.ok) throw await toApiError(reponse);
      const { reglage } = (await reponse.json()) as { reglage: ReglageDeMetier };
      setEnregistre(reglage);
      setCoches(new Set(ecransAffiches(reglage)));
      setReussi(true);
      // Les menus sont rendus par le serveur : ils suivront dès la prochaine page.
      router.refresh();
    } catch (err) {
      setRetour({ ton: "erreur", texte: errorMessage(err) });
    } finally {
      setOccupe(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div className="space-y-4">
        <Link href="/settings" className="inline-flex items-center gap-1.5 text-sm text-ink-muted transition-colors hover:text-ink">
          <ArrowLeft className="size-4" />
          Paramètres
        </Link>
        <div className="space-y-1.5">
          <h2 className="text-2xl font-semibold tracking-tight text-ink">Votre métier</h2>
          <p className="text-sm text-ink-muted">Dites ce que fait votre entreprise : l&apos;ERP n&apos;affiche que ce qui vous sert.</p>
        </div>
      </div>

      {/* ── 1. Le métier ───────────────────────────────────────────────────── */}
      <section className="space-y-3">
        <div role="radiogroup" aria-label="Le métier de votre entreprise" data-visite="metier-tuiles" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {METIERS.map((m, rang) => {
            const choisi = metier === m.id;
            const propose = proposition?.metier === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={choisi}
                onClick={() => choisir(m.id)}
                style={{ animationDelay: `${rang * 40}ms` }}
                className={`animate-rise group flex items-start gap-3 rounded-2xl border p-4 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] ${
                  choisi ? "border-[var(--color-accent)]/50 bg-accent-soft/60 shadow-2xs" : "border-line bg-surface hover:border-line-strong hover:bg-surface-2"
                }`}
              >
                <TuileDegrade degrade={m.degrade} icone={m.icone} />
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="flex items-start justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">{m.libelle}</span>
                    <CaseRonde etat={choisi ? "coche" : "vide"} />
                  </span>
                  <span className="block text-xs leading-relaxed text-ink-muted">{m.exemples}</span>
                  {propose ? (
                    <span className="block pt-1">
                      <Pastille ton="info">Proposé pour vous</Pastille>
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
        {proposition ? (
          <p className="text-xs text-ink-muted">
            Proposé d&apos;après votre activité au registre des entreprises : {proposition.naf}
            {proposition.activite ? ` — ${proposition.activite}` : ""}.
          </p>
        ) : null}
      </section>

      {/* ── 2. Ce que l'ERP affiche ────────────────────────────────────────── */}
      <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-ink">Ce que votre ERP affiche</h3>
          <p className="text-xs tabular-nums text-ink-muted">
            {coches.size} écran{coches.size > 1 ? "s" : ""} sur {total}
          </p>
        </div>

        {metier === null ? <p className="text-sm text-ink-muted">Aujourd&apos;hui, tout. Touchez un métier pour voir ce qui change.</p> : null}

        <div key={metier ?? "aucun"} className="animate-fade grid gap-5 sm:grid-cols-3">
          {ORDRE_POLES.map((pole) => (
            <div key={pole} className="space-y-1.5">
              {/* Les noms de l'ERP, pas ceux du métier : cette liste montre TOUT ce
                  que l'ERP sait afficher, écrans décochés compris. */}
              <h4 className="px-1 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{POLES[pole].libelle}</h4>
              {ecrans
                .filter((e) => e.pole === pole)
                .map((e) => {
                  const coche = coches.has(e.cle);
                  return (
                    <label
                      key={e.cle}
                      className={`group flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors duration-150 ${CLASSE_FOCUS_DEDANS} ${
                        metier === null ? "cursor-default" : "cursor-pointer hover:bg-surface-2"
                      }`}
                    >
                      <input type="checkbox" className="sr-only" checked={coche} disabled={metier === null} onChange={() => basculer(e.cle)} />
                      <CaseRonde etat={coche ? "coche" : "vide"} />
                      <e.icone className={`size-4 shrink-0 ${coche ? "text-ink-muted" : "text-ink-faint"}`} />
                      <span className={`min-w-0 truncate text-[13px] ${coche ? "text-ink" : "text-ink-faint"}`}>{e.libelle}</span>
                    </label>
                  );
                })}
            </div>
          ))}
        </div>

        {metier !== null && coches.size < ECRANS_MINIMUM ? <p className="text-sm text-[var(--color-danger)]">Gardez au moins un écran.</p> : null}

        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <Button variant="primary" visite="metier-enregistrer" disabled={!pret} onClick={() => void enregistrer()}>
            {occupe ? "Enregistrement…" : `Enregistrer — ${coches.size} écran${coches.size > 1 ? "s" : ""}`}
          </Button>
          {inchange && !reussi ? <span className="text-xs text-ink-muted">C&apos;est votre réglage actuel.</span> : null}
        </div>

        <Message retour={retour} />

        {reussi ? (
          <div role="status" className="animate-rise flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
            <CocheAnimee />
            <p className="min-w-0 flex-1 text-sm font-medium text-ink">C&apos;est réglé : votre ERP suit votre métier.</p>
            {/* Le menu de l'ERP est rendu par le serveur à chaque visite
                (`force-dynamic`), et `router.refresh()` vient de vider ce que
                le navigateur gardait : il s'ouvrira avec le nouveau réglage. */}
            <Link href="/erp" className={CLASSE_LIEN_BOUTON}>
              Ouvrir l&apos;ERP
              <ArrowRight className="size-4" />
            </Link>
          </div>
        ) : null}
      </section>

      <Repli titre="Bon à savoir">
        <ul className="space-y-1.5 text-[13px] leading-relaxed text-ink-muted">
          <li>Rien n&apos;est supprimé : un écran décoché quitte le menu, ses documents restent là et se rouvrent par leurs liens.</li>
          <li>Ce réglage vaut pour toute l&apos;entreprise. Pour un salarié en particulier, voyez « Accès aux écrans » dans les Paramètres.</li>
          <li>Le tableau de bord de l&apos;ERP et l&apos;assistant suivent votre métier.</li>
          <li>Un métier vous est proposé d&apos;après le SIREN saisi dans les Paramètres de l&apos;entreprise.</li>
        </ul>
      </Repli>
    </div>
  );
}
