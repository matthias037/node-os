"use client";

import { useId } from "react";
import { AlertCircle } from "lucide-react";

/**
 * Champ de formulaire.
 *
 * ── Ce que ce composant impose ──────────────────────────────────────────────
 *
 * 1. Un libellé MÉTIER, pas le nom technique d'ERPNext. « Client », pas
 *    « Party ». « Échéance », pas « Due Date ». Le composant ne peut pas
 *    l'imposer seul, mais il n'offre aucun moyen d'afficher un nom brut.
 *
 * 2. L'aide sous le libellé, pas dans une bulle. Une infobulle au survol
 *    n'existe pas sur mobile et se rate à la souris.
 *
 * 3. L'erreur SOUS le champ, avec une icône. Un simple liseré rouge est
 *    invisible pour un daltonien et ne dit pas ce qui ne va pas.
 *
 * `required` n'est pas décoratif : dans nos écrans, un champ affiché sans
 * astérisque est un champ que le client peut ignorer sans conséquence.
 */
export function Field({
  label,
  hint,
  error,
  required = false,
  visite,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  /** Le nom sous lequel une visite guidée désigne ce champ (`data-visite`). */
  visite?: string;
  children: (props: { id: string; invalid: boolean }) => React.ReactNode;
}) {
  const id = useId();

  return (
    <div className="space-y-1.5" data-visite={visite}>
      <label htmlFor={id} className="block text-[13px] font-medium text-ink">
        {label}
        {required ? <span className="ml-0.5 text-accent">*</span> : null}
      </label>

      {hint ? <p className="text-xs text-ink-muted">{hint}</p> : null}

      {children({ id, invalid: Boolean(error) })}

      {error ? (
        <p className="flex items-center gap-1 text-xs text-[var(--color-danger)]">
          <AlertCircle className="size-3.5 shrink-0" />
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Habillage commun aux saisies.
 *
 * Exporté à part pour que `<input>`, `<select>` et `<textarea>` partagent
 * exactement la même hauteur et le même liseré de focus — trois composants
 * distincts finiraient par diverger d'un pixel.
 */
export function inputClasses(invalid: boolean): string {
  return [
    "w-full rounded-lg border bg-surface px-3 py-2 text-[13px] text-ink",
    "placeholder:text-ink-faint",
    "transition-colors duration-150",
    "focus:outline-none focus:ring-2 focus:ring-accent/20",
    invalid
      ? "border-[var(--color-danger)] focus:border-[var(--color-danger)]"
      : "border-line focus:border-accent",
  ].join(" ");
}

/** Saisie texte / nombre / date. */
export function Input({
  id,
  invalid,
  ...props
}: { id: string; invalid: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  return <input id={id} className={inputClasses(invalid)} {...props} />;
}

/** Liste déroulante. */
export function Select({
  id,
  invalid,
  children,
  ...props
}: { id: string; invalid: boolean } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select id={id} className={inputClasses(invalid)} {...props}>
      {children}
    </select>
  );
}
