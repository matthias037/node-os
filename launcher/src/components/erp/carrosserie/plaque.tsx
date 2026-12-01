/**
 * Une plaque d'immatriculation, comme sur le véhicule : bande bleue « F »,
 * caractères noirs sur fond blanc. C'est par elle qu'un carrossier reconnaît
 * un dossier, avant le nom du client.
 */
export function Plaque({ immatriculation, taille = "normale" }: { immatriculation: string; taille?: "normale" | "grande" }) {
  const grande = taille === "grande";
  return (
    <span
      className={`inline-flex shrink-0 items-stretch overflow-hidden rounded-md border-2 border-slate-800 bg-white font-mono font-bold tracking-wider text-slate-900 dark:border-slate-300 ${
        grande ? "text-lg sm:text-xl" : "text-[13px]"
      }`}
    >
      <span aria-hidden="true" className={`grid place-items-center bg-blue-700 font-sans text-white ${grande ? "w-6 text-[11px]" : "w-4 text-[9px]"}`}>
        F
      </span>
      <span className={grande ? "px-2.5 py-0.5" : "px-1.5 py-px"}>{immatriculation || "SANS PLAQUE"}</span>
    </span>
  );
}
