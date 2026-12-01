"use client";

import { useState } from "react";
import { Building2, Search, Users } from "lucide-react";
import type { AdminOverview } from "@/lib/admin/overview";
import type { SeriesExploitation } from "@/lib/admin/series";
import { dateCourte, nombre, pluriel } from "@/lib/admin/format";
import { libelleJour } from "@/lib/admin/jours";
import {
  BoutonActualiser,
  Carte,
  Chiffre,
  ChoixFenetre,
  EnChargement,
  EnTetePage,
  Erreur,
  useLectureAdmin,
  type Fenetre,
} from "@/components/admin/briques";
import { GraphiqueBarres } from "@/components/admin/graphiques";

/**
 * Le parc des entreprises inscrites.
 *
 * ── Les cartes comptent ; la liste NOMME ────────────────────────────────────
 *
 * « 4 entreprises, dont 1 en attente » ne dit pas LAQUELLE est en attente, et
 * c'est pourtant la seule chose sur laquelle on peut agir. La liste se filtre
 * par état, et se cherche par nom ou sous-domaine.
 *
 * ⚠️  Des entreprises, jamais des personnes : ni adresse, ni nom de salarié.
 *     La même règle que `lib/admin/mesure.ts` — les salariés de nos clients ne
 *     sont pas nos sujets d'étude. Un test l'interdit.
 *
 * ⚠️  LE TYPE VIENT DU SERVEUR (`import type { AdminOverview }`), il n'est
 *     pas recopié ici : deux copies d'une même forme finissent toujours par
 *     diverger, et c'était déjà arrivé.
 */

type Etat = "toutes" | "abonnees" | "sans_abonnement" | "impayees" | "inachevees";

const ETATS: { cle: Etat; libelle: string }[] = [
  { cle: "toutes", libelle: "Toutes" },
  { cle: "abonnees", libelle: "Abonnées" },
  { cle: "sans_abonnement", libelle: "Sans abonnement" },
  { cle: "impayees", libelle: "Impayées" },
  { cle: "inachevees", libelle: "Provisionnement inachevé" },
];

type Entreprise = AdminOverview["entreprises"]["liste"][number];

function etatDe(e: Entreprise): Exclude<Etat, "toutes"> {
  if (e.impayeDepuis) return "impayees";
  if (e.activeeLe === null) return "inachevees";
  return e.payante ? "abonnees" : "sans_abonnement";
}

export function EntreprisesPanneau() {
  const [jours, setJours] = useState<Fenetre>(90);
  const [etat, setEtat] = useState<Etat>("toutes");
  const [recherche, setRecherche] = useState("");
  const overview = useLectureAdmin<AdminOverview>("/api/admin/overview");
  const series = useLectureAdmin<SeriesExploitation>(`/api/admin/series?jours=${jours}`);

  const entete = (
    <EnTetePage titre="Entreprises" description="Le parc : qui est inscrit, sur quel forfait, avec combien de sièges — et ce qui demande une action.">
      <BoutonActualiser
        enCours={overview.chargement || series.chargement}
        onClick={() => {
          void overview.recharger();
          void series.recharger();
        }}
      />
    </EnTetePage>
  );

  if (overview.erreur) {
    return (
      <>
        {entete}
        <Erreur message={overview.erreur} onReessayer={() => void overview.recharger()} />
      </>
    );
  }
  if (!overview.data) {
    return (
      <>
        {entete}
        <EnChargement />
      </>
    );
  }

  const { entreprises, utilisateurs } = overview.data;
  const tauxOccupation =
    utilisateurs.siegesPlafond > 0 ? Math.round((utilisateurs.siegesOccupes / utilisateurs.siegesPlafond) * 100) : 0;
  const comptes = { toutes: entreprises.liste.length } as Record<Etat, number>;
  for (const e of entreprises.liste) comptes[etatDe(e)] = (comptes[etatDe(e)] ?? 0) + 1;

  const terme = recherche.trim().toLowerCase();
  const liste = entreprises.liste.filter(
    (e) =>
      (etat === "toutes" || etatDe(e) === etat) &&
      (!terme || e.nom.toLowerCase().includes(terme) || (e.site ?? "").toLowerCase().includes(terme)),
  );

  return (
    <>
      {entete}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Carte titre="Entreprises" icone={<Building2 className="size-4" />}>
          <Chiffre valeur={nombre(entreprises.total)} libelle={`dont ${entreprises.actives} opérationnelles`} />
          <p className="mt-3 text-xs text-ink-faint">+{entreprises.nouvellesCeMois} ce mois-ci</p>
        </Carte>
        <Carte titre="Utilisateurs" icone={<Users className="size-4" />}>
          <Chiffre
            valeur={nombre(utilisateurs.dirigeants + utilisateurs.employes)}
            libelle={`${pluriel(utilisateurs.dirigeants, "dirigeant")}, ${pluriel(utilisateurs.employes, "employé")}`}
          />
          <p className="mt-3 text-xs text-ink-faint">{pluriel(utilisateurs.invitationsEnAttente, "invitation")} en attente</p>
        </Carte>
        <Carte titre="Sièges" icone={<Users className="size-4" />}>
          <Chiffre
            valeur={`${nombre(utilisateurs.siegesOccupes)} / ${nombre(utilisateurs.siegesPlafond)}`}
            libelle={`${tauxOccupation} % des sièges vendus sont occupés`}
          />
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-hover">
            <div className="h-full rounded-full bg-ok transition-[width] duration-500" style={{ width: `${Math.min(100, tauxOccupation)}%` }} />
          </div>
          {utilisateurs.desactives > 0 ? (
            <p className="mt-3 text-xs text-ink-faint">{pluriel(utilisateurs.desactives, "compte désactivé", "comptes désactivés")}, hors décompte</p>
          ) : null}
        </Carte>
        <Carte titre="Par forfait" icone={<Building2 className="size-4" />}>
          <ul className="space-y-1.5">
            {entreprises.parPlan.map((p) => (
              <li key={p.plan} className="flex items-center justify-between text-[13px]">
                <span className="text-ink-muted">{p.label}</span>
                <span className="font-semibold tabular-nums text-ink">{nombre(p.nombre)}</span>
              </li>
            ))}
          </ul>
        </Carte>
      </div>

      <Carte
        titre="Inscriptions par jour"
        nature="mesuré"
        action={<ChoixFenetre valeur={jours} onChange={setJours} choix={[30, 90, 365]} />}
      >
        {series.erreur ? (
          <p className="text-[13px] text-ink-faint">{series.erreur}</p>
        ) : !series.data ? (
          <EnChargement texte="Chargement…" />
        ) : (
          <GraphiqueBarres
            points={series.data.inscriptions.map((p) => ({
              cle: p.jour,
              libelle: libelleJour(p.jour, jours >= 365),
              valeur: p.valeur,
              partiel: p.jour === series.data!.aujourdhui,
            }))}
            libelleValeur="inscriptions"
            hauteur={140}
          />
        )}
        <p className="mt-2 text-[11px] text-ink-faint">
          Une entreprise supprimée ne s&apos;y voit plus : la courbe compte celles qui existent encore.
        </p>
      </Carte>

      <Carte
        titre="Entreprises inscrites"
        nature="mesuré"
        action={
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-faint" />
            <input
              type="search"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              placeholder="Nom ou sous-domaine…"
              aria-label="Rechercher une entreprise"
              className="w-56 rounded-lg border border-line bg-surface py-1.5 pl-8 pr-3 text-[13px] text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </div>
        }
      >
        <div role="tablist" aria-label="Filtrer par état" className="mb-4 flex flex-wrap gap-1.5">
          {ETATS.map((e) => {
            const actif = e.cle === etat;
            const n = comptes[e.cle] ?? 0;
            return (
              <button
                key={e.cle}
                type="button"
                role="tab"
                aria-selected={actif}
                onClick={() => setEtat(e.cle)}
                className={`rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors ${
                  actif ? "bg-accent text-white" : "text-ink-muted hover:bg-surface-2 hover:text-ink"
                }`}
              >
                {e.libelle}
                <span className={`ml-1.5 tabular-nums ${actif ? "text-white/70" : "text-ink-faint"}`}>{n}</span>
              </button>
            );
          })}
        </div>

        {liste.length === 0 ? (
          <p className="text-sm text-ink-faint">
            {entreprises.liste.length === 0 ? "Aucune entreprise inscrite." : "Aucune entreprise ne correspond."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-ink-faint">
                  <th className="pb-2 font-medium">Entreprise</th>
                  <th className="pb-2 font-medium">Forfait</th>
                  <th className="pb-2 text-right font-medium">Sièges</th>
                  <th className="pb-2 text-right font-medium">Crédits</th>
                  <th className="pb-2 font-medium">Inscrite le</th>
                  <th className="pb-2 font-medium">État</th>
                </tr>
              </thead>
              <tbody>
                {liste.map((e) => (
                  <tr key={e.id} className="border-b border-line last:border-0">
                    <td className="py-2">
                      <span className="text-ink">{e.nom}</span>
                      {/* Le sous-domaine sous le nom : c'est par lui qu'on rejoint
                          l'espace du client quand il faut regarder. */}
                      {e.site ? <span className="block font-mono text-[11px] text-ink-faint">{e.site}</span> : null}
                    </td>
                    <td className="py-2 text-ink-muted">
                      {e.planLabel}
                      {e.periodicite === "year" ? (
                        <span className="ml-1.5 rounded-full bg-surface-hover px-1.5 py-0.5 text-[11px] text-ink-muted">annuel</span>
                      ) : null}
                    </td>
                    <td className="py-2 text-right tabular-nums text-ink-muted">
                      {nombre(e.sieges)} / {nombre(e.siegesPlafond)}
                    </td>
                    <td className="py-2 text-right tabular-nums text-ink-muted">{nombre(e.creditsSolde)}</td>
                    <td className="py-2 whitespace-nowrap text-ink-muted">{dateCourte(e.inscriteLe)}</td>
                    <td className="py-2 whitespace-nowrap">
                      {/* L'impayé passe AVANT le reste : une entreprise en défaut
                          de paiement mais parfaitement provisionnée n'est pas
                          « active », c'est celle qu'il faut relancer. */}
                      {e.impayeDepuis ? (
                        <span className="text-danger">Impayé depuis le {dateCourte(e.impayeDepuis)}</span>
                      ) : e.activeeLe === null ? (
                        <span className="text-warn">Provisionnement inachevé</span>
                      ) : e.payante ? (
                        <span className="text-ok">Abonnée</span>
                      ) : (
                        <span className="text-ink-muted">Active, sans abonnement</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Carte>
    </>
  );
}
