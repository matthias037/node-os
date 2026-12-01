import type { ImportanceErp } from "@/config/erp";
import { niveauDImportance, teinteDImportance } from "@/lib/erp/projets";

/**
 * L'importance d'un document, en couleur (16/10/2026).
 *
 * Le POINT se pose devant un nom — en liste, au tableau, sur la fiche — et se
 * voit au téléphone, où la colonne « Priorité » est masquée. L'ÉTIQUETTE dit le
 * mot dans la couleur, pour la colonne. Une importance absente garde la place
 * du point : les noms d'une colonne restent alignés.
 */
export function PointImportance({ valeur, importance }: { valeur: unknown; importance: ImportanceErp }) {
  const niveau = niveauDImportance(valeur, importance);
  return (
    <span
      role={niveau ? "img" : undefined}
      aria-label={niveau ? `Importance : ${niveau.libelle}` : undefined}
      aria-hidden={niveau ? undefined : true}
      title={niveau ? `Importance ${niveau.libelle.toLowerCase()}` : undefined}
      className="size-2.5 shrink-0 rounded-full"
      style={niveau ? { backgroundColor: teinteDImportance(niveau) } : undefined}
    />
  );
}

export function EtiquetteImportance({ valeur, importance }: { valeur: unknown; importance: ImportanceErp }) {
  const niveau = niveauDImportance(valeur, importance);
  if (!niveau) return <span className="text-ink-faint">—</span>;
  const teinte = teinteDImportance(niveau);
  return (
    <span
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold"
      // La teinte à 12 % en fond, pleine pour le mot : lisible en clair comme en sombre.
      style={{ backgroundColor: `${teinte}1f`, color: teinte }}
    >
      <span className="size-1.5 rounded-full" style={{ backgroundColor: teinte }} />
      {niveau.libelle}
    </span>
  );
}
