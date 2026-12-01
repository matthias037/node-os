"use client";

import { useMemo, useState } from "react";
import { Copy, Check, Home, Building2, Leaf, Hammer, HardHat, Package } from "lucide-react";
import { depuisHt, depuisTtc, tauxDesTravaux, type Age, type Local, type Nature } from "@/lib/outils/tva-batiment";

/**
 * Le calculateur de TVA des travaux. Tout se calcule dans le navigateur.
 */

type Option<T> = { v: T; l: string; icone: typeof Home };

function Tuiles<T extends string>({
  valeur,
  options,
  onChange,
}: {
  valeur: T;
  options: Option<T>[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      {options.map((o) => {
        const actif = valeur === o.v;
        const Icone = o.icone;
        return (
          <button
            key={o.v}
            type="button"
            onClick={() => onChange(o.v)}
            className={`flex items-center gap-3 rounded-xl border p-3.5 text-left text-[14px] transition-all ${
              actif
                ? "border-accent bg-accent/5 text-ink shadow-sm"
                : "border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink"
            }`}
          >
            <span
              className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${
                actif ? "bg-accent text-white" : "bg-canvas text-ink-muted"
              }`}
            >
              <Icone className="size-4.5" />
            </span>
            {o.l}
          </button>
        );
      })}
    </div>
  );
}

const COULEUR: Record<number, string> = {
  5.5: "from-emerald-500 to-teal-400",
  10: "from-sky-500 to-indigo-500",
  20: "from-slate-600 to-slate-800",
};

function euros(n: number) {
  return n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
}

export function CalculateurTva() {
  const [local, setLocal] = useState<Local>("logement");
  const [age, setAge] = useState<Age>("plus-de-2-ans");
  const [nature, setNature] = useState<Nature>("renovation");
  const [montant, setMontant] = useState("1000");
  const [sens, setSens] = useState<"ht" | "ttc">("ht");
  const [copie, setCopie] = useState(false);

  const verdict = useMemo(() => tauxDesTravaux({ local, age, nature }), [local, age, nature]);
  const valeur = Number(montant.replace(",", ".").replace(/\s/g, ""));
  const calcul = Number.isFinite(valeur) && valeur >= 0
    ? sens === "ht"
      ? depuisHt(valeur, verdict.taux)
      : depuisTtc(valeur, verdict.taux)
    : null;

  const copier = async () => {
    if (!verdict.mention) return;
    try {
      await navigator.clipboard.writeText(verdict.mention);
      setCopie(true);
      setTimeout(() => setCopie(false), 1800);
    } catch {
      /* presse-papiers indisponible (contexte non sécurisé) : le texte reste lisible */
    }
  };

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
      <div className="space-y-6">
        <section>
          <h2 className="mb-3 text-[16px] font-semibold text-ink">1. Le local</h2>
          <Tuiles<Local>
            valeur={local}
            options={[
              { v: "logement", l: "Un logement (maison, appartement)", icone: Home },
              { v: "autre", l: "Bureau, commerce, atelier…", icone: Building2 },
            ]}
            onChange={setLocal}
          />
        </section>

        {local === "logement" ? (
          <section>
            <h2 className="mb-3 text-[16px] font-semibold text-ink">2. Le logement est achevé depuis…</h2>
            <Tuiles<Age>
              valeur={age}
              options={[
                { v: "plus-de-2-ans", l: "Plus de 2 ans", icone: Home },
                { v: "moins-de-2-ans", l: "Moins de 2 ans", icone: HardHat },
              ]}
              onChange={setAge}
            />
          </section>
        ) : null}

        {local === "logement" && age === "plus-de-2-ans" ? (
          <section>
            <h2 className="mb-3 text-[16px] font-semibold text-ink">3. Les travaux</h2>
            <Tuiles<Nature>
              valeur={nature}
              options={[
                { v: "renovation", l: "Rénovation, entretien, aménagement", icone: Hammer },
                { v: "energie", l: "Isolation, chauffage performant (énergie)", icone: Leaf },
                { v: "neuf", l: "Construction, agrandissement, remise à neuf", icone: HardHat },
                { v: "fourniture", l: "Matériel vendu sans pose", icone: Package },
              ]}
              onChange={setNature}
            />
          </section>
        ) : null}

        {verdict.mention ? (
          <section className="rounded-2xl border border-line bg-surface p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[15px] font-semibold text-ink">La mention à porter sur le devis</h2>
              <button
                type="button"
                onClick={copier}
                className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-[12.5px] text-ink-muted transition-colors hover:text-ink"
              >
                {copie ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                {copie ? "Copiée" : "Copier"}
              </button>
            </div>
            <p className="mt-3 rounded-xl bg-canvas p-3.5 text-[14px] leading-relaxed text-ink">« {verdict.mention} »</p>
            <p className="mt-2 text-[12px] text-ink-faint">
              Le client la certifie en signant. Aucune formule n&apos;est imposée : celle-ci est une proposition.
            </p>
          </section>
        ) : null}
      </div>

      <aside className="lg:sticky lg:top-6 lg:self-start">
        <div className={`rounded-2xl bg-gradient-to-br ${COULEUR[verdict.taux]} p-5 text-white shadow-lg transition-colors`}>
          <p className="text-[13px] text-white/80">Taux de TVA</p>
          <p key={verdict.taux} className="mt-1 animate-fade text-[3.25rem] font-semibold leading-none tracking-tight">
            {String(verdict.taux).replace(".", ",")} %
          </p>
          <p className="mt-3 text-[14px] leading-snug">{verdict.raison}</p>
          <p className="mt-2 text-[12px] text-white/70">{verdict.article}</p>
        </div>

        <div className="mt-4 rounded-2xl border border-line bg-surface p-5">
          <div className="flex gap-2">
            {(["ht", "ttc"] as const).map((x) => (
              <button
                key={x}
                type="button"
                onClick={() => setSens(x)}
                className={`rounded-full px-3 py-1 text-[12.5px] transition-colors ${
                  sens === x ? "bg-ink text-white" : "bg-canvas text-ink-muted hover:text-ink"
                }`}
              >
                {x === "ht" ? "Je connais le HT" : "Je connais le TTC"}
              </button>
            ))}
          </div>
          <label className="mt-3 block text-[12.5px] text-ink-muted" htmlFor="montant-tva">
            {sens === "ht" ? "Montant hors taxes" : "Montant TTC"}
          </label>
          <input
            id="montant-tva"
            inputMode="decimal"
            value={montant}
            onChange={(e) => setMontant(e.target.value)}
            className="mt-1 w-full rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-[16px] text-ink outline-none focus:border-accent"
          />
          {calcul ? (
            <dl className="mt-4 space-y-1.5 text-[14px]">
              <div className="flex justify-between text-ink-muted">
                <dt>Hors taxes</dt>
                <dd>{euros(calcul.ht)}</dd>
              </div>
              <div className="flex justify-between text-ink-muted">
                <dt>{`TVA ${String(verdict.taux).replace(".", ",")} %`}</dt>
                <dd>{euros(calcul.tva)}</dd>
              </div>
              <div className="flex justify-between border-t border-line pt-1.5 font-semibold text-ink">
                <dt>TTC</dt>
                <dd>{euros(calcul.ttc)}</dd>
              </div>
            </dl>
          ) : (
            <p className="mt-3 text-[13px] text-rose-600">Saisissez un montant en chiffres.</p>
          )}
        </div>

        <ul className="mt-4 space-y-2">
          {verdict.conditions.map((c) => (
            <li key={c} className="rounded-xl bg-surface px-3.5 py-2.5 text-[13px] leading-snug text-ink-muted ring-1 ring-line">
              {c}
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
