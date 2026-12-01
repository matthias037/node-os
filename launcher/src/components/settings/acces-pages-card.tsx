"use client";

import { useCallback, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Loader2,
  LayoutGrid,
  Info,
} from "lucide-react";
import { toApiError, errorMessage } from "@/lib/api-errors";
import type {
  ApercuAcces,
  EcranReglable,
  MembreAcces,
} from "@/lib/tenancy/acces-pages";

/**
 * Accès aux écrans, salarié par salarié.
 *
 * ── La case cochée veut dire « accessible » ─────────────────────────────────
 *
 * En base, on stocke des REFUS (voir la migration 018). À l'écran, c'est
 * l'inverse qui se lit naturellement : on coche ce que la personne PEUT voir.
 * La conversion se fait ici, au moment d'enregistrer. Montrer des cases « à
 * cocher pour interdire » obligerait le Dirigeant à raisonner en négatif sur
 * vingt-huit lignes.
 *
 * ── Les données viennent du rendu SERVEUR ──────────────────────────────────
 *
 * Comme `TeamRolesCard`, et pour les mêmes raisons : l'écran s'affiche complet
 * du premier coup, et un chargement dans un `useEffect` provoquerait un
 * `setState` au montage — ce que le compilateur React refuse. Les rechargements
 * qui suivent partent d'un ENREGISTREMENT, donc d'un gestionnaire d'événement.
 */

/** Nom lisible des modules, dans l'ordre où ils apparaissent dans la barre. */
const MODULES: Record<string, string> = {
  erp: "Gestion (ERP)",
  rh: "Ressources humaines",
  gantt: "Projets & planning",
};

export function AccesPagesCard({ initial }: { initial: ApercuAcces }) {
  const [donnees, setDonnees] = useState<ApercuAcces>(initial);
  const [erreur, setErreur] = useState<string | null>(null);

  const [ouvert, setOuvert] = useState<string | null>(null);
  /** État des cases en cours d'édition : `cle` → accessible. */
  const [brouillon, setBrouillon] = useState<Set<string>>(new Set());
  const [enregistrement, setEnregistrement] = useState(false);
  const [succes, setSucces] = useState<string | null>(null);

  const recharger = useCallback(async () => {
    const res = await fetch("/api/settings/team/acces", { cache: "no-store" });
    if (!res.ok) throw await toApiError(res);
    setDonnees((await res.json()) as ApercuAcces);
  }, []);

  const ouvrir = useCallback(
    async (membre: MembreAcces) => {
      if (ouvert === membre.id) {
        setOuvert(null);
        return;
      }
      setOuvert(membre.id);
      setSucces(null);
      // Cases cochées = écrans NON refusés.
      const refus = new Set(membre.refus);
      setBrouillon(
        new Set(donnees.ecrans.map((e) => e.cle).filter((c) => !refus.has(c))),
      );
    },
    [ouvert, donnees],
  );

  const enregistrer = useCallback(
    async (membre: MembreAcces) => {
      setEnregistrement(true);
      setSucces(null);
      try {
        // Retour au vocabulaire de la base : ce qui n'est pas coché est refusé.
        const refus = donnees.ecrans.map((e) => e.cle).filter((c) => !brouillon.has(c));
        const res = await fetch("/api/settings/team/acces", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: membre.id, refus }),
        });
        if (!res.ok) throw await toApiError(res);
        setSucces(membre.id);
        await recharger();
      } catch (err) {
        setErreur(errorMessage(err));
      } finally {
        setEnregistrement(false);
      }
    },
    [donnees, brouillon, recharger],
  );

  // Écrans groupés par module puis par pôle, comme la barre latérale les montre.
  const parModule = useMemo(() => {
    const groupes = new Map<string, EcranReglable[]>();
    for (const e of donnees.ecrans) {
      const liste = groupes.get(e.base);
      if (liste) liste.push(e);
      else groupes.set(e.base, [e]);
    }
    return [...groupes.entries()];
  }, [donnees]);

  const salaries = donnees.membres.filter((m) => !m.dirigeant);

  return (
    <section className="space-y-3 rounded-2xl border border-line bg-surface p-5 shadow-2xs">
      <header className="flex items-start gap-3">
        <LayoutGrid className="mt-0.5 size-4 shrink-0 text-ink-faint" />
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-ink">Accès aux écrans</h3>
          <p className="text-sm leading-relaxed text-ink-muted">
            Choisissez, pour chaque salarié, les pages qu&apos;il voit dans chaque
            logiciel. Décochez ce qui ne le concerne pas : les pages disparaissent de
            sa barre latérale.
          </p>
        </div>
      </header>

      {/*
        Cet avertissement n'est pas décoratif. Nos écrans interrogent Frappe
        depuis le navigateur : masquer une page empêche d'y aller, pas d'appeler
        l'API. Le Dirigeant doit savoir ce qu'il achète — présenter ce réglage
        comme une sécurité serait un mensonge, et un mensonge coûteux.
      */}
      <div className="flex items-start gap-2.5 rounded-xl border border-line bg-surface-2 px-3.5 py-3">
        <Info className="mt-0.5 size-3.5 shrink-0 text-ink-faint" />
        <p className="text-xs leading-relaxed text-ink-muted">
          Ce réglage organise le quotidien : il range l&apos;outil, il ne verrouille
          pas la donnée. Pour interdire réellement l&apos;accès à une information
          sensible (la paie, la comptabilité), c&apos;est le rôle du salarié
          qu&apos;il faut restreindre — écrivez-nous, nous le faisons avec vous.
        </p>
      </div>

      {erreur && (
        <div className="flex items-start gap-2 rounded-xl border border-danger/25 bg-danger-soft px-3.5 py-3">
          <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-danger" />
          <p className="text-xs text-danger">{erreur}</p>
        </div>
      )}

      {salaries.length === 0 ? (
        <p className="py-4 text-sm text-ink-muted">
          Aucun salarié pour l&apos;instant. Invitez un collaborateur ci-dessus pour
          définir ses accès.
        </p>
      ) : (
        <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          {salaries.map((membre) => {
            const estOuvert = ouvert === membre.id;
            const retires = membre.refus.length;
            return (
              <div key={membre.id}>
                <button
                  type="button"
                  onClick={() => void ouvrir(membre)}
                  aria-expanded={estOuvert}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="truncate text-sm font-medium text-ink">{membre.nom}</p>
                    <p className="truncate text-xs text-ink-muted">{membre.email}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    {succes === membre.id && !estOuvert && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-ok">
                        <Check className="size-3.5" />
                        Enregistré
                      </span>
                    )}
                    <span className="text-xs text-ink-muted">
                      {retires === 0
                        ? "Tous les écrans"
                        : `${retires} écran${retires > 1 ? "s" : ""} retiré${retires > 1 ? "s" : ""}`}
                    </span>
                    <ChevronDown
                      className={`size-4 text-ink-faint transition-transform ${estOuvert ? "rotate-180" : ""}`}
                    />
                  </div>
                </button>

                {estOuvert && (
                  <div className="space-y-4 border-t border-line bg-surface-2 px-4 py-4">
                    {parModule.map(([base, ecrans]) => {
                      const tousCoches = ecrans.every((e) => brouillon.has(e.cle));
                      return (
                        <div key={base} className="space-y-2">
                          <div className="flex items-center justify-between gap-3">
                            <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
                              {MODULES[base] ?? base}
                            </h4>
                            {/*
                              Bascule de module : vingt-huit cases à décocher une
                              par une pour retirer un logiciel entier, c'est une
                              corvée qui décourage l'usage du réglage.
                            */}
                            <button
                              type="button"
                              onClick={() =>
                                setBrouillon((prec) => {
                                  const suivant = new Set(prec);
                                  for (const e of ecrans) {
                                    if (tousCoches) suivant.delete(e.cle);
                                    else suivant.add(e.cle);
                                  }
                                  return suivant;
                                })
                              }
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
                            >
                              {tousCoches ? (
                                <>
                                  <EyeOff className="size-3.5" />
                                  Tout retirer
                                </>
                              ) : (
                                <>
                                  <Eye className="size-3.5" />
                                  Tout donner
                                </>
                              )}
                            </button>
                          </div>

                          <div className="grid gap-1.5 sm:grid-cols-2">
                            {ecrans.map((ecran) => {
                              const coche = brouillon.has(ecran.cle);
                              return (
                                <label
                                  key={ecran.cle}
                                  className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-line bg-surface px-3 py-2 transition-colors hover:border-accent/40"
                                >
                                  <input
                                    type="checkbox"
                                    checked={coche}
                                    onChange={() =>
                                      setBrouillon((prec) => {
                                        const suivant = new Set(prec);
                                        if (coche) suivant.delete(ecran.cle);
                                        else suivant.add(ecran.cle);
                                        return suivant;
                                      })
                                    }
                                    className="size-4 shrink-0 rounded border-line accent-accent"
                                  />
                                  <span
                                    className={`truncate text-sm ${coche ? "text-ink" : "text-ink-faint line-through"}`}
                                  >
                                    {ecran.libelle}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}

                    <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
                      <button
                        type="button"
                        onClick={() => setOuvert(null)}
                        className="rounded-xl px-3.5 py-2 text-xs font-medium text-ink-muted transition-colors hover:bg-surface"
                      >
                        Annuler
                      </button>
                      <button
                        type="button"
                        onClick={() => void enregistrer(membre)}
                        disabled={enregistrement}
                        className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-accent-strong disabled:opacity-60"
                      >
                        {enregistrement && <Loader2 className="size-3.5 animate-spin" />}
                        Enregistrer les accès
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
