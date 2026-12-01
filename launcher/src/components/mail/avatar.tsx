import { initiales, teinteDe } from "@/lib/mail/pastille";

/**
 * La pastille d'un correspondant : ses initiales, à sa couleur
 * (`lib/mail/pastille.ts`, où la règle est éprouvée).
 */
const TAILLES = {
  rail: "size-5 text-[9px]",
  liste: "size-8 text-[11px]",
  lecture: "size-10 text-[13px]",
} as const;

export function Avatar({
  nom,
  adresse,
  taille = "liste",
}: {
  nom: string | null | undefined;
  adresse: string;
  taille?: keyof typeof TAILLES;
}) {
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-full font-semibold tracking-wide ${TAILLES[taille]} ${teinteDe(adresse || nom || "")}`}
    >
      {initiales(nom, adresse)}
    </span>
  );
}
