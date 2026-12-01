import { NOUVEAUTES, type Nouveaute } from "@/config/nouveautes";

/**
 * La VRAIE version de chaque logiciel, tirée de ses mises à jour (26/10/2026).
 *
 * « mettre la vraie version des logiciels en fonction des mises à jour qu'ils
 * ont eues » (Matthias) : les tuiles du hub affichaient toutes « v1.0 », écrit
 * à la main et jamais bougé. La version se COMPTE désormais dans le fil des
 * Nouveautés (`config/nouveautes.ts`), qui ne reçoit que ce qui est en
 * production :
 *
 *   v1.0          la mise en service ;
 *   v1.N          N nouveautés publiées pour ce logiciel ;
 *   v1.N.P        P améliorations depuis la dernière nouveauté.
 *
 * Les « actualités » (tarifs, annonces) ne changent pas de version. Une entrée
 * sans logiciel non plus.
 *
 * ⚠️  Les identifiants du hub (`apps.config.ts`) et ceux des Nouveautés
 *     (`LOGICIELS` de la vitrine) diffèrent pour deux logiciels : le Gantt
 *     s'appelle « projets » dans les Nouveautés, et la borne de pointage fait
 *     partie des RH.
 */

const LOGICIELS_DE_L_APP: Record<string, readonly string[]> = {
  gantt: ["projets"],
  rh: ["rh", "pointage"],
};

export function logicielsDe(appId: string): readonly string[] {
  return LOGICIELS_DE_L_APP[appId] ?? [appId];
}

export interface VersionCalculee {
  /** « v1.4.2 », « v1.3 », « v1.0 ». */
  version: string;
  /** Jour de la dernière mise à jour comptée, « AAAA-MM-JJ », ou `null`. */
  depuis: string | null;
  nouveautes: number;
  ameliorations: number;
}

export function versionDe(appId: string, entrees: readonly Nouveaute[] = NOUVEAUTES): VersionCalculee {
  const ids = new Set(logicielsDe(appId));
  // Dans l'ordre de mise en ligne (le fil est rangé du plus récent au plus
  // ancien) ; à date égale, l'ordre du fichier, lu à l'envers.
  const siennes = entrees
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => e.logiciel && ids.has(e.logiciel) && (e.type === "nouveaute" || e.type === "amelioration"))
    .sort((a, b) => a.e.date.localeCompare(b.e.date) || b.i - a.i)
    .map(({ e }) => e);

  let mineur = 0;
  let correctif = 0;
  let nouveautes = 0;
  let ameliorations = 0;
  for (const e of siennes) {
    if (e.type === "nouveaute") {
      mineur += 1;
      correctif = 0;
      nouveautes += 1;
    } else {
      correctif += 1;
      ameliorations += 1;
    }
  }
  return {
    version: `v1.${mineur}${correctif > 0 ? `.${correctif}` : ""}`,
    depuis: siennes.length > 0 ? siennes[siennes.length - 1].date : null,
    nouveautes,
    ameliorations,
  };
}

/** « Mis à jour le 26 octobre 2026 · 4 nouveautés, 9 améliorations ». */
export function phraseDeVersion(v: VersionCalculee): string {
  if (!v.depuis) return "Première version";
  const jour = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${v.depuis}T12:00:00Z`),
  );
  const parts = [
    v.nouveautes ? `${v.nouveautes} ${v.nouveautes > 1 ? "nouveautés" : "nouveauté"}` : "",
    v.ameliorations ? `${v.ameliorations} ${v.ameliorations > 1 ? "améliorations" : "amélioration"}` : "",
  ].filter(Boolean);
  return `Mis à jour le ${jour}${parts.length ? ` · ${parts.join(", ")}` : ""}`;
}
