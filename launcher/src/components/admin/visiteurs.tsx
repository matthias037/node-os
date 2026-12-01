"use client";

import { Users } from "lucide-react";
import type { Audience } from "@/lib/admin/audience";
import { nombre, pluriel } from "@/lib/admin/format";
import { libelleJour } from "@/lib/admin/jours";
import { Carte, Chiffre } from "@/components/admin/briques";

/**
 * Visiteurs différents et visiteurs qui reviennent, sur le site public — à
 * côté des visites, qu'ils ne remplacent pas (demande du 29/10/2026).
 *
 * Une visite = un navigateur, un jour. Un visiteur = un navigateur, quel que
 * soit le nombre de jours où il est venu. Voir `lib/audience/passages.ts`.
 */

const RANGS = [
  { cle: "premiere", libelle: "1re visite", teinte: "var(--color-accent, #d13a4b)" },
  { cle: "deuxieme", libelle: "2e", teinte: "color-mix(in srgb, var(--color-accent, #d13a4b) 70%, white)" },
  { cle: "troisACinq", libelle: "3e à 5e", teinte: "color-mix(in srgb, var(--color-accent, #d13a4b) 45%, white)" },
  { cle: "sixEtPlus", libelle: "6e et plus", teinte: "color-mix(in srgb, var(--color-accent, #d13a4b) 25%, white)" },
] as const;

export function CarteVisiteurs({ visiteurs, jours }: { visiteurs: Audience["visiteurs"]; jours: number }) {
  if (!visiteurs) {
    return (
      <Carte titre="Visiteurs différents" icone={<Users className="size-4" />}>
        <p className="text-[13px] text-ink-faint">Le comptage commence une fois la migration 102 passée sur le serveur.</p>
      </Carte>
    );
  }

  const v = visiteurs;
  const parVisiteur = v.visiteurs > 0 ? (v.visites / v.visiteurs).toLocaleString("fr-FR", { maximumFractionDigits: 1 }) : "—";
  const totalRangs = Math.max(1, v.visites);
  // Avant le premier jour mesuré, aucun navigateur ne portait le témoin : tous
  // ceux qui reviennent ensuite paraissent « nouveaux » une fois.
  const debutFenetre = new Date(Date.now() - (jours - 1) * 86_400_000).toISOString().slice(0, 10);
  const recent = v.depuis !== null && v.depuis > debutFenetre;

  return (
    <Carte titre="Visiteurs différents" icone={<Users className="size-4" />} nature="mesuré">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Chiffre valeur={nombre(v.visiteurs)} libelle={`visiteurs différents sur ${jours} jours`} accent />
        <Chiffre valeur={parVisiteur} libelle={`visite(s) par visiteur (${pluriel(v.visites, "visite")})`} />
        <div>
          <Chiffre valeur={nombre(v.nouveaux)} libelle="nouveaux visiteurs" />
          <p className="mt-1 text-[11px] text-ink-faint">
            {v.nouveaux > 0 ? `dont ${nombre(v.nouveauxRevenus)} revenus au moins une fois` : "aucun pour l'instant"}
          </p>
        </div>
        <Chiffre valeur={nombre(v.anciensRevenus)} libelle="déjà venus avant, et revenus" />
      </div>

      {v.visites > 0 ? (
        <div className="mt-5">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            À leur combientième visite
          </p>
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-surface-2" role="img" aria-label="Visites selon le rang du passage">
            {RANGS.map((r) => {
              const n = v.parRang[r.cle];
              return n > 0 ? (
                <span key={r.cle} style={{ width: `${(100 * n) / totalRangs}%`, background: r.teinte }} title={`${r.libelle} : ${n}`} />
              ) : null;
            })}
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-muted">
            {RANGS.map((r) => (
              <li key={r.cle} className="flex items-center gap-1.5">
                <span className="inline-block size-2.5 rounded-full" style={{ background: r.teinte }} aria-hidden />
                {r.libelle} : <span className="font-medium tabular-nums text-ink">{nombre(v.parRang[r.cle])}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="mt-4 text-[11px] text-ink-faint">
        Une visite = un navigateur un jour donné ; un visiteur = un navigateur, quel que soit le nombre de jours où il
        revient. Un même visiteur sur deux appareils compte deux fois.
        {recent && v.depuis ? ` Mesuré depuis le ${libelleJour(v.depuis, true)} : avant, tout le monde paraît nouveau.` : ""}
      </p>
    </Carte>
  );
}
