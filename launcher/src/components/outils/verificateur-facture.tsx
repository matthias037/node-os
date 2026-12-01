"use client";

import { useMemo, useState } from "react";
import { Check, Sparkles, AlertTriangle, PartyPopper } from "lucide-react";
import { MENTIONS, bilan, mentionsApplicables, type Categorie, type Situation, type Taille } from "@/lib/outils/mentions-facture";

/**
 * Le vérificateur des mentions d'une facture. Tout se calcule dans le
 * navigateur : rien de ce qui est coché ne part au serveur.
 */

const SITUATION_INITIALE: Situation = {
  franchise: false,
  categorie: "services",
  livraisonAilleurs: false,
  optionDebits: false,
  bonDeCommande: false,
  taille: "pme",
};

function Choix<T extends string>({
  valeur,
  options,
  onChange,
}: {
  valeur: T;
  options: { v: T; l: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          onClick={() => onChange(o.v)}
          className={`rounded-full border px-3.5 py-1.5 text-[13.5px] transition-all ${
            valeur === o.v
              ? "border-accent bg-accent text-white shadow-sm"
              : "border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink"
          }`}
        >
          {o.l}
        </button>
      ))}
    </div>
  );
}

function OuiNon({ valeur, onChange }: { valeur: boolean; onChange: (v: boolean) => void }) {
  return (
    <Choix
      valeur={valeur ? "oui" : "non"}
      options={[
        { v: "oui", l: "Oui" },
        { v: "non", l: "Non" },
      ]}
      onChange={(v) => onChange(v === "oui")}
    />
  );
}

function dateLisible(iso: string) {
  return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

export function VerificateurFacture() {
  const [s, setS] = useState<Situation>(SITUATION_INITIALE);
  const [presentes, setPresentes] = useState<Set<string>>(new Set());
  const maj = (p: Partial<Situation>) => setS((x) => ({ ...x, ...p }));

  const applicables = useMemo(() => mentionsApplicables(s), [s]);
  const resultat = useMemo(() => bilan(s, presentes), [s, presentes]);
  const anciennes = applicables.filter((m) => !m.nouvelle);
  const nouvelles = applicables.filter((m) => m.nouvelle);
  const faites = applicables.length - resultat.manquantes.length;
  const part = applicables.length ? Math.round((faites / applicables.length) * 100) : 0;

  const basculer = (id: string) =>
    setPresentes((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  // Une fonction de rendu et non un composant : défini ici, un composant
  // serait un type NEUF à chaque rendu, et React remonterait chaque carte au
  // moindre clic (le focus clavier se perdait).
  const carte = (id: string) => {
    const m = MENTIONS.find((x) => x.id === id)!;
    const ok = presentes.has(id);
    return (
      <button
        key={id}
        type="button"
        aria-pressed={ok}
        onClick={() => basculer(id)}
        className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-all ${
          ok ? "border-emerald-300 bg-emerald-50/70" : "border-line bg-surface hover:border-line-strong"
        }`}
      >
        <span
          className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
            ok ? "border-emerald-500 bg-emerald-500 text-white" : "border-line-strong bg-surface"
          }`}
        >
          {ok ? <Check className="size-3.5" /> : null}
        </span>
        <span>
          <span className="block text-[14.5px] font-medium text-ink">{m.libelle}</span>
          <span className="mt-0.5 block text-[13px] leading-snug text-ink-muted">{m.aide}</span>
        </span>
      </button>
    );
  };

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_300px]">
      <div className="space-y-8">
        {/* ── 1. La situation ─────────────────────────────────────────── */}
        <section className="rounded-2xl border border-line bg-surface p-5">
          <h2 className="text-[16px] font-semibold text-ink">1. Votre situation</h2>
          <div className="mt-4 grid gap-5 sm:grid-cols-2">
            <div>
              <p className="mb-2 text-[13px] text-ink-muted">Vous vendez</p>
              <Choix<Categorie>
                valeur={s.categorie}
                options={[
                  { v: "services", l: "Des services" },
                  { v: "biens", l: "Des biens" },
                  { v: "mixte", l: "Les deux" },
                ]}
                onChange={(v) => maj({ categorie: v })}
              />
            </div>
            <div>
              <p className="mb-2 text-[13px] text-ink-muted">Votre entreprise</p>
              <Choix<Taille>
                valeur={s.taille}
                options={[
                  { v: "pme", l: "PME ou micro" },
                  { v: "eti", l: "ETI ou grande" },
                ]}
                onChange={(v) => maj({ taille: v })}
              />
            </div>
            <div>
              <p className="mb-2 text-[13px] text-ink-muted">En franchise de TVA (art. 293 B) ?</p>
              <OuiNon valeur={s.franchise} onChange={(v) => maj({ franchise: v })} />
            </div>
            <div>
              <p className="mb-2 text-[13px] text-ink-muted">Le client vous envoie un bon de commande ?</p>
              <OuiNon valeur={s.bonDeCommande} onChange={(v) => maj({ bonDeCommande: v })} />
            </div>
            {s.categorie !== "services" ? (
              <div>
                <p className="mb-2 text-[13px] text-ink-muted">Livré ailleurs qu&apos;à l&apos;adresse de facturation ?</p>
                <OuiNon valeur={s.livraisonAilleurs} onChange={(v) => maj({ livraisonAilleurs: v })} />
              </div>
            ) : null}
            {s.categorie !== "biens" && !s.franchise ? (
              <div>
                <p className="mb-2 text-[13px] text-ink-muted">Option pour la TVA sur les débits ?</p>
                <OuiNon valeur={s.optionDebits} onChange={(v) => maj({ optionDebits: v })} />
              </div>
            ) : null}
          </div>
        </section>

        {/* ── 2. Ce qui figure sur vos factures ───────────────────────── */}
        <section>
          <h2 className="text-[16px] font-semibold text-ink">2. Cochez ce qui figure déjà sur vos factures</h2>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {anciennes.map((m) => carte(m.id))}
          </div>

          <div className="mt-6 flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-rose-500 to-orange-400 px-3 py-1 text-[12px] font-semibold text-white">
              <Sparkles className="size-3.5" />
              Facture électronique
            </span>
            <span className="text-[13px] text-ink-muted">
              {`Obligatoires pour vous à partir du ${dateLisible(resultat.dateNouvelles)}`}
            </span>
          </div>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {nouvelles.map((m) => carte(m.id))}
          </div>
        </section>
      </div>

      {/* ── 3. Le bilan, qui suit le défilement ─────────────────────────── */}
      <aside className="lg:sticky lg:top-6 lg:self-start">
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
          <p className="text-[13px] text-ink-muted">Mentions présentes</p>
          <p className="mt-1 text-[2.25rem] font-semibold tracking-tight text-ink">
            {faites}
            <span className="text-[1.25rem] text-ink-faint"> / {applicables.length}</span>
          </p>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-line">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                part === 100 ? "bg-emerald-500" : part >= 60 ? "bg-amber-400" : "bg-rose-500"
              }`}
              style={{ width: `${part}%` }}
            />
          </div>

          {resultat.manquantes.length === 0 ? (
            <div className="mt-5 flex items-start gap-2.5 rounded-xl bg-emerald-50 p-3.5 text-[13.5px] text-emerald-900">
              <PartyPopper className="mt-0.5 size-4 shrink-0" />
              Rien ne manque parmi ce que vous avez coché.
            </div>
          ) : (
            <>
              <div className="mt-5 flex items-start gap-2.5 rounded-xl bg-rose-50 p-3.5 text-[13.5px] text-rose-900">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>
                  {`${resultat.manquantes.length} mention${resultat.manquantes.length > 1 ? "s" : ""} à ajouter${
                    resultat.manquantesNouvelles.length > 0
                      ? `, dont ${resultat.manquantesNouvelles.length} de la facture électronique`
                      : ""
                  }.`}
                </span>
              </div>
              <p className="mt-3 text-[12.5px] leading-relaxed text-ink-muted">
                {`Jusqu'à ${resultat.amendeParFacture} € d'amende par facture (15 € par mention, plafonné au quart du montant — art. 1737 du CGI).`}
              </p>
            </>
          )}
          <p className="mt-4 border-t border-line pt-3 text-[11.5px] leading-relaxed text-ink-faint">
            L&apos;outil compare ce que vous cochez aux mentions qui s&apos;appliquent à votre situation : il
            ne lit pas votre facture et ne certifie rien. Rien n&apos;est envoyé.
          </p>
        </div>
      </aside>
    </div>
  );
}
