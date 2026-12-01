import type { ReactNode } from "react";
import { TriangleAlert } from "lucide-react";

/**
 * Typographie des pages légales.
 *
 * Un texte juridique se lit mal : phrases longues, énumérations, renvois. Le
 * seul remède est la hiérarchie — des titres qui permettent de sauter, et des
 * paragraphes assez courts pour qu'on trouve où reprendre.
 */

export function TitrePage({
  titre,
  chapeau,
}: {
  titre: string;
  chapeau?: string;
}) {
  return (
    <div className="mb-8">
      <h1 className="text-2xl font-bold tracking-tight text-ink">{titre}</h1>
      {chapeau ? <p className="mt-2 text-[15px] text-ink-muted">{chapeau}</p> : null}
    </div>
  );
}

export function Section({
  titre,
  id,
  children,
}: {
  titre: string;
  /** Ancre, pour qu'une autre page renvoie à cet article (`/conditions-generales#affiliation`). */
  id?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="mb-8 scroll-mt-20">
      <h2 className="mb-2 text-base font-semibold text-ink">{titre}</h2>
      <div className="space-y-3 text-[14px] leading-relaxed text-ink-muted">
        {children}
      </div>
    </section>
  );
}

export function Liste({ items }: { items: ReactNode[] }) {
  return (
    <ul className="ml-4 list-disc space-y-1.5 marker:text-ink-faint">
      {items.map((it, i) => (
        <li key={i}>{it}</li>
      ))}
    </ul>
  );
}

/** Paire « intitulé : valeur », pour les mentions d'état civil. */
export function Fiche({ lignes }: { lignes: Array<[string, string]> }) {
  const visibles = lignes.filter(([, v]) => v.trim() !== "");
  if (visibles.length === 0) return null;
  return (
    <dl className="divide-y divide-line rounded-xl border border-line bg-surface">
      {visibles.map(([k, v]) => (
        <div key={k} className="flex flex-wrap gap-x-4 gap-y-0.5 px-4 py-2.5">
          <dt className="w-52 shrink-0 text-[13px] font-medium text-ink">{k}</dt>
          <dd className="text-[13px] text-ink-muted">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Avertissement d'incomplétude.
 *
 * ⚠️  Il vaut mieux dire « cette information manque » que d'imprimer un
 *     exemple. Une mention légale fausse engage l'éditeur ; une mention absente,
 *     signalée, se corrige.
 */
export function AvertissementIncomplet({
  manquants,
}: {
  manquants: Array<{ libelle: string; variable: string }>;
}) {
  if (manquants.length === 0) return null;
  return (
    <div className="mb-8 flex items-start gap-3 rounded-xl border border-[var(--color-warn)]/40 bg-[var(--color-warn)]/10 px-4 py-3">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
      <div className="text-[13px] text-ink">
        <p className="font-semibold">Mentions incomplètes</p>
        <p className="mt-1">
          {manquants.length} information(s) obligatoire(s) ne sont pas encore
          renseignées. Elles doivent l&apos;être avant toute mise à disposition du
          service au public : {manquants.map((m) => m.libelle).join(", ")}.
        </p>
        <p className="mt-1.5 text-[12px] text-ink-muted">
          À définir dans le fichier <code className="font-mono">.env</code> :{" "}
          {manquants.map((m) => m.variable).join(", ")}.
        </p>
      </div>
    </div>
  );
}
