"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Zap,
  Play,
  Pause,
  Plus,
  ArrowLeft,
  Trash2,
  History,
  Lock,
  Pencil,
  Sparkles,
  Loader2,
} from "lucide-react";
import { CreditsBlock } from "@/components/credits/credits-block";
import { TiroirMobile } from "@/components/ui/tiroir-mobile";
import { Sheet } from "@/components/ui/sheet";
import {
  BarreSelection,
  CaseSelection,
  ConfirmationGroupee,
  useActionGroupee,
} from "@/components/ui/selection-groupee";
import { RECURRENCES_SIMPLES, decomposerCron } from "@/lib/autopilot/recurrence";
import { basculerChoix, conserverExistants, toutOuRien } from "@/lib/selection";
import { RoutinesAutopilot } from "@/components/autopilot/routines";

/**
 * NØDE Autopilot — les automatisations d'une entreprise.
 *
 * ⚠️  Cet écran remplace une maquette qui portait QUATRE TÂCHES EN DUR et ne
 *     faisait aucun appel réseau : « veille réglementaire », « relance WhatsApp
 *     des prospects »… Rien de tout cela n'existe. Ne pas les réintroduire comme
 *     exemples : un client qui voit une automatisation à l'écran croit qu'elle
 *     tourne, et le module était déjà proposé à la vente sur cette seule foi.
 *
 *     Le catalogue des actions vient du SERVEUR, filtré par le forfait. Ce qui
 *     n'est pas envoyé ne peut pas être choisi, même en trafiquant la page.
 */

interface Champ {
  cle: string;
  libelle: string;
  type: "texte" | "texte_long" | "destinataires" | "nombre" | "boite_envoi";
  requis: boolean;
  aide?: string;
  min?: number;
  max?: number;
}

/**
 * Ce qu'un passage coûte, dit sans mentir.
 *
 * Une action à prix fixe l'annonce. Une action qui fait travailler l'agent n'en
 * a pas : elle coûte un crédit par étape, et seul le coût CONSTATÉ des derniers
 * passages donne un ordre de grandeur. Elle affichait « 0 crédit ».
 */
function coutAffiche(fixe: number, moyen: number | null, gratuite = false): string {
  if (gratuite) return "aucun crédit";
  if (fixe > 0) return `${fixe} crédit${fixe > 1 ? "s" : ""} par exécution`;
  if (moyen !== null && moyen > 0) {
    const n = moyen.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
    return `${n} crédit${moyen >= 2 ? "s" : ""} par exécution en moyenne`;
  }
  return "1 crédit par étape de travail";
}

interface ActionCatalogue {
  cle: string;
  libelle: string;
  description: string;
  coutCredits: number;
  gratuite?: boolean;
  parametres: Champ[];
}

interface Apercu {
  expediteur: string;
  destinataires: string[];
  objet: string;
  corps: string;
  reserve?: string;
}

interface BoiteEnvoi {
  id: string;
  adresse: string;
  libelle: string;
}

interface Tache {
  id: string;
  nom: string;
  description: string | null;
  statut: "actif" | "pause" | "archive";
  action: string;
  actionLibelle: string;
  parametres: Record<string, unknown>;
  recurrence: string;
  /** L'expression brute, jamais affichée : elle sert à pré-remplir l'édition. */
  cron: string | null;
  fuseau: string;
  prochaineExecution: string | null;
  coutCredits: number;
  coutMoyen: number | null;
  gratuite?: boolean;
  plafondCreditsJour: number;
  createurNom: string;
  derniere: { statut: string; le: string; resume: string | null; erreur: string | null } | null;
}

interface Execution {
  id: string;
  statut: string;
  occurrence: string;
  demarreLe: string;
  dureeMs: number | null;
  resume: string | null;
  erreur: string | null;
  creditsDebites: number;
}

const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

/**
 * Une date, dite comme on la dirait à l'oral.
 *
 * ⚠️  Tolère l'absence et l'invalide. `Intl.DateTimeFormat.format()` sur une date
 *     invalide ne rend pas une chaîne vide : il lève `RangeError`, et un écran
 *     entier tombe pour une seule ligne mal formée.
 */
function quand(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}

/** L'état d'une exécution, en français et avec sa couleur. */
function etatExecution(statut: string): { texte: string; classe: string } {
  switch (statut) {
    case "succes":
      return { texte: "Réussie", classe: "text-emerald-700 bg-emerald-50 border-emerald-200" };
    case "echec":
      return { texte: "Échouée", classe: "text-red-700 bg-red-50 border-red-200" };
    case "encours":
      return { texte: "En cours", classe: "text-amber-700 bg-amber-50 border-amber-200" };
    case "ignoree":
      return { texte: "Ignorée", classe: "text-zinc-600 bg-zinc-100 border-zinc-200" };
    default:
      return { texte: statut, classe: "text-zinc-600 bg-zinc-100 border-zinc-200" };
  }
}

export default function AutopilotPage() {
  const [chargement, setChargement] = useState(true);
  const [horsForfait, setHorsForfait] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [taches, setTaches] = useState<Tache[]>([]);
  const [actions, setActions] = useState<ActionCatalogue[]>([]);
  const [boites, setBoites] = useState<BoiteEnvoi[]>([]);
  const [peutCreer, setPeutCreer] = useState(false);
  const [formulaireOuvert, setFormulaireOuvert] = useState(false);
  const [modifiee, setModifiee] = useState<Tache | null>(null);
  const [historiqueDe, setHistoriqueDe] = useState<Tache | null>(null);

  // ── La sélection multiple (16/09/2026) ────────────────────────────────────
  //
  // Plusieurs automatisations d'un coup : en pause, réactivées, arrêtées. Les
  // gestes sont ceux des boutons de chaque carte, appliqués en série ; les
  // refusées restent cochées.
  const [choisis, setChoisis] = useState<Set<string>>(() => new Set());
  const [arretDemande, setArretDemande] = useState(false);
  const groupe = useActionGroupee();
  const NOM_TACHE = { un: "automatisation", des: "automatisations", feminin: true };

  // ⚠️  PAS DE BLOC `catch` AUTOUR DE `fetch`. Il peut lever SYNCHRONEMENT, et
  //     le corps du `catch` serait alors atteignable avant le premier `await` —
  //     donc un `setState` synchrone dans l'effet qui appelle cette fonction,
  //     ce qui peint l'écran deux fois. Le réseau est rattrapé sur la promesse.
  const charger = useCallback(async () => {
    try {
      const r = await fetch("/api/autopilot/taches", { cache: "no-store" }).catch(
        () => null,
      );
      if (!r) {
        setErreur("Vos automatisations n'ont pas pu être chargées.");
        return;
      }
      if (r.status === 403) {
        const c = await r.json().catch(() => ({}));
        if (c?.error === "plan_upgrade_required") {
          setHorsForfait(true);
          return;
        }
      }
      const c = await r.json().catch(() => null);
      if (!r.ok || !c) {
        setErreur("Vos automatisations n'ont pas pu être chargées.");
        return;
      }
      const liste: Tache[] = c.taches ?? [];
      setTaches(liste);
      setChoisis((ch) => conserverExistants(ch, liste.map((t) => t.id)));
      setActions(c.actions ?? []);
      setBoites(c.boites ?? []);
      setPeutCreer(Boolean(c.peutCreer));
      setErreur(null);
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    void charger();
  }, [charger]);

  async function basculer(t: Tache) {
    const r = await fetch(`/api/autopilot/taches/${t.id}`, { method: "POST" });
    if (r.ok) void charger();
  }

  async function archiver(t: Tache) {
    // ⚠️  Confirmation exigée : arrêter une automatisation est une décision, et
    //     l'écran ne peut pas la défaire — un archivage ne se rouvre pas.
    if (!window.confirm(`Arrêter définitivement « ${t.nom} » ?\n\nSon historique restera consultable, mais elle ne pourra pas être réactivée.`)) {
      return;
    }
    const r = await fetch(`/api/autopilot/taches/${t.id}`, { method: "DELETE" });
    if (r.ok) void charger();
  }

  async function appelerTache(id: string, methode: "POST" | "DELETE") {
    const r = await fetch(`/api/autopilot/taches/${id}`, { method: methode });
    if (!r.ok) {
      const d = (await r.json().catch(() => null)) as { error?: string } | null;
      throw new Error(d?.error ?? "Le geste a échoué.");
    }
  }

  /** Un geste sur toute la sélection, puis la liste relue. */
  async function gesteGroupe(
    ids: string[],
    methode: "POST" | "DELETE",
    mots: { verbe: string; participe: string; suite?: string },
  ) {
    setArretDemande(false);
    const bilan = await groupe.lancer(ids, (id) => appelerTache(id, methode), {
      ...mots,
      nom: NOM_TACHE,
    });
    setChoisis(new Set(bilan.refus.map((r) => r.id)));
    void charger();
  }

  const selectionnees = taches.filter((t) => choisis.has(t.id));
  const aMettreEnPause = selectionnees.filter((t) => t.statut === "actif").map((t) => t.id);
  const aReactiver = selectionnees.filter((t) => t.statut === "pause").map((t) => t.id);
  const ordreTaches = taches.map((t) => t.id);
  const toutesCochees = ordreTaches.length > 0 && ordreTaches.every((id) => choisis.has(id));

  // ⚠️  Rendue UNE fois, montrée à deux endroits : dans le tiroir sous 1024 px,
  //     dans la colonne au-delà. Voir `components/ui/tiroir-mobile`.
  const lateral = (
    <div className="flex h-full flex-col justify-between p-4">
        <div className="space-y-6">
          <div className="flex items-center gap-3 px-2">
            <div className="p-2 rounded-2xl bg-amber-500 text-white shadow-xs">
              <Zap className="size-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-zinc-900">NØDE Autopilot</h1>
              <span className="text-[11px] text-amber-600 font-semibold bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                Tâches planifiées
              </span>
            </div>
          </div>

          {peutCreer && !horsForfait && (
            <button
              type="button"
              data-visite="autopilot-nouvelle"
              onClick={() => setFormulaireOuvert(true)}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs py-3 shadow-xs transition-all cursor-pointer"
            >
              <Plus className="size-4" />
              <span>Nouvelle automatisation</span>
            </button>
          )}

          <div className="bg-amber-50/50 border border-amber-200 rounded-xl p-3.5 space-y-2 text-xs text-amber-950">
            <span className="font-bold flex items-center gap-1.5">
              <Sparkles className="size-4 text-amber-600" />
              Ce qui s&apos;exécute sans vous
            </span>
            <p className="text-[11px] leading-relaxed text-amber-900">
              Une automatisation agit <strong>avec les droits de la personne qui l&apos;a
              créée</strong> — jamais plus. Elle s&apos;arrête d&apos;elle-même si le compte de
              cette personne est désactivé.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <CreditsBlock />
          <a
            href="/dashboard"
            className="flex items-center gap-2 text-xs font-semibold text-zinc-600 hover:text-zinc-900 p-2 rounded-xl hover:bg-zinc-100"
          >
            <ArrowLeft className="size-4" />
            <span>Retour au tableau de bord</span>
          </a>
        </div>
      </div>
  );

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden overscroll-none bg-[#f6f8fc] font-sans lg:flex-row">
      <TiroirMobile
        titre={<span className="truncate text-sm font-bold text-zinc-900">Automatisations</span>}
        className="border-zinc-200 bg-white/95 text-zinc-700"
      >
        {lateral}
      </TiroirMobile>
      <aside className="hidden w-72 shrink-0 border-r border-zinc-200 bg-white lg:flex lg:flex-col">{lateral}</aside>

      <main className="flex-1 flex flex-col overflow-y-auto p-4 space-y-6 sm:p-8">
        <div className="flex items-center justify-between border-b border-zinc-200/80 pb-4">
          <div>
            <h2 className="text-xl font-bold text-zinc-900">Automatisations</h2>
            <p className="text-xs text-zinc-500">
              Ce que NØDE OS fait pour vous à heure fixe, et ce que cela a donné.
            </p>
          </div>
          {!chargement && !horsForfait && (
            <span className="text-xs font-bold text-zinc-700 bg-white px-3 py-1.5 rounded-xl border border-zinc-200 shadow-xs">
              {taches.length === 0
                ? "Aucune automatisation"
                : `${taches.length} automatisation${taches.length > 1 ? "s" : ""}`}
            </span>
          )}
        </div>

        {!chargement && !horsForfait ? <RoutinesAutopilot apresChangement={() => void charger()} /> : null}

        {chargement && (
          <div className="flex items-center gap-2 text-sm text-zinc-500">
            <Loader2 className="size-4 animate-spin" />
            Chargement…
          </div>
        )}

        {horsForfait && (
          <div className="bg-white border border-zinc-200 rounded-2xl p-8 max-w-xl space-y-3">
            <Lock className="size-6 text-amber-600" />
            <h3 className="text-base font-bold text-zinc-900">
              Autopilot n&apos;est pas compris dans votre forfait
            </h3>
            <p className="text-sm text-zinc-600 leading-relaxed">
              Ce module exécute des tâches à heure fixe sans que personne n&apos;ait à s&apos;en
              occuper. Il est disponible à partir du forfait Pro Business.
            </p>
            <a
              href="/settings/subscription"
              className="inline-block rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs px-4 py-2.5"
            >
              Voir les forfaits
            </a>
          </div>
        )}

        {erreur && (
          <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-4 text-sm">
            {erreur}
          </div>
        )}

        {!chargement && !horsForfait && !erreur && taches.length === 0 && (
          <div className="bg-white border border-zinc-200 rounded-2xl p-8 max-w-xl space-y-3">
            <Zap className="size-6 text-amber-500" />
            <h3 className="text-base font-bold text-zinc-900">Rien ne tourne pour l&apos;instant</h3>
            <p className="text-sm text-zinc-600 leading-relaxed">
              {peutCreer
                ? "Créez une première automatisation : elle partira à l'heure que vous fixez, tous les jours, sans que vous ayez à y penser."
                : "Votre dirigeant n'a encore programmé aucune automatisation. Vous verrez ici tout ce qui s'exécute automatiquement dans l'entreprise."}
            </p>
            {/* Le geste, là où l'on regarde. Sous 1024 px, le bouton de la colonne
                est dans le tiroir du menu : sans celui-ci, un téléphone n'avait
                rien à toucher pour commencer. */}
            {peutCreer ? (
              <button
                type="button"
                data-visite="autopilot-nouvelle"
                onClick={() => setFormulaireOuvert(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition-all hover:bg-amber-600"
              >
                <Plus className="size-4" />
                Nouvelle automatisation
              </button>
            ) : null}
          </div>
        )}

        {taches.length > 0 && peutCreer && (
          <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
            <div className="flex items-center gap-2 px-3 py-1">
              <CaseSelection
                coche={toutesCochees}
                partiel={choisis.size > 0}
                libelle={toutesCochees ? "Tout désélectionner" : "Tout sélectionner"}
                onChange={() => setChoisis(toutOuRien(choisis, ordreTaches))}
              />
              <span className="text-[11px] text-zinc-400">
                {choisis.size === 0 ? "Cochez pour agir sur plusieurs automatisations" : ""}
              </span>
            </div>
            <BarreSelection
              nombre={choisis.size}
              nom={NOM_TACHE}
              onVider={() => {
                setChoisis(new Set());
                setArretDemande(false);
              }}
              avancement={groupe.avancement}
              avis={groupe.avis}
              onFermerAvis={groupe.fermerAvis}
              actions={
                <>
                  {aMettreEnPause.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        void gesteGroupe(aMettreEnPause, "POST", { verbe: "Mise en pause", participe: "mis", suite: "en pause" })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                    >
                      <Pause className="size-3.5" />
                      Mettre en pause ({aMettreEnPause.length})
                    </button>
                  )}
                  {aReactiver.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void gesteGroupe(aReactiver, "POST", { verbe: "Réactivation", participe: "réactivé" })}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                    >
                      <Play className="size-3.5" />
                      Réactiver ({aReactiver.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setArretDemande((a) => !a)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="size-3.5" />
                    Arrêter définitivement
                  </button>
                </>
              }
              panneau={
                arretDemande ? (
                  <ConfirmationGroupee
                    question={`Arrêter définitivement ${choisis.size} automatisation${choisis.size > 1 ? "s" : ""} ?`}
                    precision="Leur historique restera consultable, mais elles ne pourront pas être réactivées."
                    libelleConfirmer="Oui, arrêter"
                    danger
                    enCours={Boolean(groupe.avancement)}
                    onConfirmer={() => void gesteGroupe([...choisis], "DELETE", { verbe: "Arrêt", participe: "arrêté" })}
                    onRenoncer={() => setArretDemande(false)}
                  />
                ) : undefined
              }
            />
          </div>
        )}

        {taches.length > 0 && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {taches.map((t) => {
              const enPause = t.statut === "pause";
              const cochee = choisis.has(t.id);
              return (
                <div
                  key={t.id}
                  className={`rounded-2xl border p-5 space-y-4 shadow-xs ${
                    cochee ? "border-amber-300 bg-amber-50/40" : "border-zinc-200 bg-white"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    {peutCreer && (
                      <CaseSelection
                        coche={cochee}
                        libelle={`Sélectionner « ${t.nom} »`}
                        onChange={() => setChoisis(basculerChoix(choisis, t.id))}
                      />
                    )}
                    <div className="space-y-1 min-w-0 flex-1">
                      <span className="text-[10px] uppercase tracking-wider font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                        {t.actionLibelle}
                      </span>
                      <h3 className="text-sm font-bold text-zinc-900 break-words">{t.nom}</h3>
                      {t.description && (
                        <p className="text-xs text-zinc-500 break-words">{t.description}</p>
                      )}
                    </div>
                    {peutCreer && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setModifiee(t)}
                          title="Modifier"
                          className="p-2 rounded-xl border border-zinc-200 text-zinc-500 hover:text-amber-700 hover:border-amber-200 hover:bg-amber-50 cursor-pointer"
                        >
                          <Pencil className="size-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void basculer(t)}
                          title={enPause ? "Réactiver" : "Mettre en pause"}
                          className={`p-2 rounded-xl border transition-all cursor-pointer ${
                            enPause
                              ? "bg-zinc-100 border-zinc-200 text-zinc-500 hover:bg-zinc-200"
                              : "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                          }`}
                        >
                          {enPause ? <Play className="size-4" /> : <Pause className="size-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => void archiver(t)}
                          title="Arrêter définitivement"
                          className="p-2 rounded-xl border border-zinc-200 text-zinc-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  <dl className="space-y-1.5 text-xs bg-zinc-50 p-3 rounded-xl border border-zinc-100">
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-zinc-500">Fréquence</dt>
                      <dd className="font-semibold text-zinc-900 text-right">{t.recurrence}</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-zinc-500">Prochaine exécution</dt>
                      <dd
                        className={`font-semibold text-right ${
                          enPause ? "text-zinc-400" : "text-amber-700"
                        }`}
                      >
                        {enPause ? "En pause" : quand(t.prochaineExecution)}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-zinc-500">Programmée par</dt>
                      <dd className="text-zinc-700 text-right">{t.createurNom}</dd>
                    </div>
                  </dl>

                  {/* La dernière exécution, et elle seule : c'est ce qui dit d'un
                      coup d'œil si la chose fonctionne vraiment. */}
                  {t.derniere ? (
                    <div className="text-xs space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-full border font-semibold text-[11px] ${
                            etatExecution(t.derniere.statut).classe
                          }`}
                        >
                          {etatExecution(t.derniere.statut).texte}
                        </span>
                        <span className="text-zinc-500">{quand(t.derniere.le)}</span>
                      </div>
                      {t.derniere.erreur ? (
                        <p className="text-red-700 break-words">{t.derniere.erreur}</p>
                      ) : (
                        t.derniere.resume && (
                          <p className="text-zinc-600 break-words">{t.derniere.resume}</p>
                        )
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-400">Jamais encore exécutée.</p>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t border-zinc-100 text-xs">
                    <span className="text-zinc-400">
                      {coutAffiche(t.coutCredits, t.coutMoyen, t.gratuite)}
                      {t.gratuite ? "" : ` · plafond ${t.plafondCreditsJour}/jour`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setHistoriqueDe(t)}
                      className="flex items-center gap-1.5 font-semibold text-zinc-600 hover:text-zinc-900 cursor-pointer"
                    >
                      <History className="size-3.5" />
                      Historique
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      <FormulaireTache
        ouvert={formulaireOuvert}
        actions={actions}
        boites={boites}
        onFermer={() => setFormulaireOuvert(false)}
        onEnregistree={() => {
          setFormulaireOuvert(false);
          void charger();
        }}
      />

      {/* ⚠️  `key` PORTE L'IDENTIFIANT. Sans elle, ouvrir une deuxième
          automatisation réutiliserait le composant monté pour la première, avec
          ses champs — on corrigerait un objet d'e-mail en croyant en corriger un
          autre. La clé force un état neuf par tâche. */}
      <FormulaireTache
        key={modifiee?.id ?? "aucune"}
        ouvert={Boolean(modifiee)}
        tache={modifiee ?? undefined}
        actions={actions}
        boites={boites}
        onFermer={() => setModifiee(null)}
        onEnregistree={() => {
          setModifiee(null);
          void charger();
        }}
      />

      <PanneauHistorique tache={historiqueDe} onFermer={() => setHistoriqueDe(null)} />
    </div>
  );
}

/* ────────────────────────── Création & modification ────────────────────────── */

/**
 * Les paramètres enregistrés, ramenés à ce que les champs savent afficher.
 *
 * ⚠️  `destinataires` est stocké EN TABLEAU (`validerParametres` le découpe et
 *     le dédoublonne), alors que le champ est un `<input>` de texte. Le rendre
 *     tel quel afficherait `[object Object]` puis renverrait cette chaîne au
 *     serveur — la liste des destinataires d'une relance, remplacée par du
 *     bruit, sans qu'aucune validation ne s'en aperçoive.
 */
function valeursAffichables(parametres: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [cle, v] of Object.entries(parametres)) {
    if (v === null || v === undefined) continue;
    out[cle] = Array.isArray(v) ? v.join(", ") : String(v);
  }
  return out;
}

function FormulaireTache({
  ouvert,
  tache,
  actions,
  boites,
  onFermer,
  onEnregistree,
}: {
  ouvert: boolean;
  /** Absente : on crée. Présente : on modifie CETTE automatisation. */
  tache?: Tache;
  actions: ActionCatalogue[];
  boites: BoiteEnvoi[];
  onFermer: () => void;
  onEnregistree: () => void;
}) {
  const edition = Boolean(tache);

  // ⚠️  La récurrence enregistrée n'est pas toujours représentable par les
  //     quatre listes de l'écran (« toutes les 4 heures », le 31 du mois).
  //     `decomposerCron` rend alors `null` : on montre la phrase française, on
  //     verrouille les listes, et on RENVOIE LE CRON D'ORIGINE. Approcher
  //     réécrirait l'horaire d'une automatisation qu'on ouvrait pour corriger
  //     une virgule.
  const decompose = tache?.cron ? decomposerCron(tache.cron) : null;
  const recurrenceFigee = edition && !decompose;

  const [nom, setNom] = useState(tache?.nom ?? "");
  const [actionCle, setActionCle] = useState(tache?.action ?? "");
  const [valeurs, setValeurs] = useState<Record<string, string>>(
    tache ? valeursAffichables(tache.parametres) : {},
  );
  const [recurrence, setRecurrence] = useState<string>(decompose?.cle ?? "quotidien");
  const [heure, setHeure] = useState(decompose?.heure ?? "08:00");
  const [jourSemaine, setJourSemaine] = useState(decompose?.jourSemaine ?? 1);
  const [jourMois, setJourMois] = useState(decompose?.jourMois ?? 1);
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);

  // ── L'aperçu du message ───────────────────────────────────────────────────
  //
  // ⚠️  IL N'EST PAS CHARGÉ TOUT SEUL. Il lit les vraies factures du client :
  //     le déclencher à chaque frappe ferait autant d'allers-retours vers
  //     Frappe. On le demande, on le lit, on ferme.
  const [apercu, setApercu] = useState<Apercu | null>(null);
  const [apercuEnCours, setApercuEnCours] = useState(false);
  const [apercuRefus, setApercuRefus] = useState<string | null>(null);

  // Une seule action au catalogue : la choisir d'office évite une liste à un
  // élément, que personne ne comprend.
  //
  // ⚠️  EN MODIFICATION, l'action est celle de la tâche et rien d'autre — le
  //     serveur refuse d'en changer, puisque les paramètres sont validés contre
  //     son schéma. Le repli « s'il n'y en a qu'une » ne s'applique donc pas :
  //     il substituerait l'unique action du catalogue à une action retirée
  //     depuis, et le formulaire proposerait de saisir les paramètres d'une
  //     autre tâche que celle qu'on a ouverte.
  const choisie = edition
    ? actions.find((a) => a.cle === tache?.action)
    : (actions.find((a) => a.cle === actionCle) ??
      (actions.length === 1 ? actions[0] : undefined));

  /**
   * Les paramètres tels qu'ils partent — aperçu comme enregistrement.
   *
   * ⚠️  CE QUI PART DOIT ÊTRE CE QUI EST AFFICHÉ. Un identifiant de boîte
   *     enregistré que la liste ne contient plus n'apparaît nulle part à
   *     l'écran ; le laisser dans le corps de la requête ferait ré-enregistrer
   *     une adresse inaccessible — et composer l'aperçu depuis une expéditrice
   *     que le message n'utilisera pas.
   */
  function parametresNormalises(): Record<string, string> {
    const p: Record<string, string> = { ...valeurs };
    for (const champ of choisie?.parametres ?? []) {
      if (champ.type !== "boite_envoi") continue;
      if (boites.some((b) => b.id === p[champ.cle])) continue;
      if (boites.length === 1) p[champ.cle] = boites[0].id;
      else delete p[champ.cle];
    }
    return p;
  }

  async function voirLeMessage() {
    if (!choisie) return;
    setApercuRefus(null);
    setApercuEnCours(true);
    try {
      const r = await fetch("/api/autopilot/apercu", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: choisie.cle, parametres: parametresNormalises() }),
      }).catch(() => null);
      const c = r ? await r.json().catch(() => ({})) : {};
      if (!r || !r.ok) {
        setApercu(null);
        setApercuRefus(c?.error ?? "L'aperçu n'a pas pu être composé.");
        return;
      }
      setApercu(c.apercu ?? null);
    } finally {
      setApercuEnCours(false);
    }
  }

  async function soumettre() {
    if (!choisie) return;
    setRefus(null);

    const parametres = parametresNormalises();
    for (const champ of choisie.parametres) {
      // Plusieurs boîtes et aucune désignée : `boiteDeLaTache` refuserait à
      // l'exécution. Le dire maintenant, devant la personne, plutôt qu'à 3 h.
      if (champ.type === "boite_envoi" && !parametres[champ.cle] && boites.length > 1) {
        setRefus(`« ${champ.libelle} » : choisissez l'adresse d'où partira le message.`);
        return;
      }
    }

    let cron: string;
    if (recurrenceFigee) {
      // La récurrence n'est pas modifiable ici : on la renvoie telle quelle.
      cron = tache?.cron ?? "";
    } else {
      const [h, m] = heure.split(":").map((x) => Number.parseInt(x, 10));
      if (!Number.isFinite(h) || !Number.isFinite(m)) {
        setRefus("L'heure est illisible.");
        return;
      }
      // Le cron est composé ici et JAMAIS tapé : l'écran ne montre pas
      // d'expression, et le serveur revalide de toute façon ce qu'il reçoit.
      cron =
        recurrence === "jours_ouvres"
          ? `${m} ${h} * * 1-5`
          : recurrence === "hebdomadaire"
            ? `${m} ${h} * * ${jourSemaine}`
            : recurrence === "mensuel"
              ? `${m} ${h} ${jourMois} * *`
              : `${m} ${h} * * *`;
    }

    setEnvoi(true);
    try {
      const r = await fetch(
        edition ? `/api/autopilot/taches/${tache?.id}` : "/api/autopilot/taches",
        {
          method: edition ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nom,
            action: choisie.cle,
            parametres,
            cron,
            // Le fuseau du navigateur : « tous les matins à 8 h » veut dire 8 h
            // chez le client, pas 8 h UTC. Le serveur le refuse s'il est inconnu.
            //
            // ⚠️  EN MODIFICATION, on garde CELUI DE LA TÂCHE. Une automatisation
            //     réglée depuis Fort-de-France puis rouverte depuis Paris verrait
            //     sinon son heure se décaler de cinq heures, sans que rien à
            //     l'écran n'ait bougé.
            fuseau: edition
              ? tache?.fuseau
              : Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris",
          }),
        },
      );
      const c = await r.json().catch(() => ({}));
      if (!r.ok) {
        setRefus(c?.error ?? "L'automatisation n'a pas pu être enregistrée.");
        return;
      }
      if (!edition) {
        setNom("");
        setValeurs({});
      }
      onEnregistree();
    } catch {
      setRefus("L'automatisation n'a pas pu être enregistrée.");
    } finally {
      setEnvoi(false);
    }
  }

  const champClasses =
    "w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm text-zinc-900 focus:border-amber-400 focus:outline-none";

  return (
    <Sheet
      open={ouvert}
      onClose={onFermer}
      title={edition ? "Modifier l'automatisation" : "Nouvelle automatisation"}
    >
      <div className="space-y-5 text-sm" data-visite="autopilot-formulaire">
        {/* ⚠️  Dit avant tout le reste : une modification s'applique à la
            PROCHAINE exécution. Elle ne rattrape rien et ne défait rien — les
            messages déjà partis sont partis. */}
        {edition && (
          <p className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs leading-relaxed text-zinc-600">
            <strong className="text-zinc-800">{choisie?.libelle ?? tache?.actionLibelle}</strong> —
            ce que vous changez ici vaudra pour la prochaine exécution. Les messages déjà
            envoyés ne sont pas affectés.
            {tache?.statut === "pause" && " Cette automatisation restera en pause."}
            {/* ⚠️  Dit, parce que ce n'est pas devinable : modifier reprend
                l'automatisation à son compte. Sans cette phrase, quelqu'un
                pourrait croire corriger le message d'un collègue alors qu'il
                fait passer l'envoi sous sa propre adresse et ses propres
                droits. */}{" "}
            Une fois enregistrée, elle s&apos;exécutera avec vos droits et sous votre nom
            {tache?.createurNom ? ` (aujourd'hui : ${tache.createurNom})` : ""}.
          </p>
        )}

        {/* ⚠️  L'action n'est PAS modifiable : les paramètres sont validés
            contre son schéma, et en changer laisserait en base la saisie d'un
            autre formulaire. Le serveur refuse ; l'écran ne le propose pas. */}
        {edition && !choisie && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
            L&apos;action de cette automatisation n&apos;est plus disponible dans votre forfait :
            elle ne peut être qu&apos;arrêtée.
          </p>
        )}

        <label className="block space-y-1.5">
          <span className="font-semibold text-zinc-700">Nom</span>
          <input
            value={nom}
            onChange={(e) => setNom(e.target.value)}
            placeholder="Point d'équipe du lundi"
            className={champClasses}
          />
        </label>

        {!edition && actions.length > 1 && (
          <label className="block space-y-1.5">
            <span className="font-semibold text-zinc-700">Que doit-elle faire ?</span>
            <select
              value={choisie?.cle ?? ""}
              onChange={(e) => {
                setActionCle(e.target.value);
                setValeurs({});
              }}
              className={champClasses}
            >
              <option value="">Choisir…</option>
              {actions.map((a) => (
                <option key={a.cle} value={a.cle}>
                  {a.libelle}
                </option>
              ))}
            </select>
          </label>
        )}

        {choisie && (
          <>
            <p className="text-xs text-zinc-500 leading-relaxed bg-zinc-50 border border-zinc-100 rounded-xl p-3">
              {choisie.description} — {coutAffiche(choisie.coutCredits, null, choisie.gratuite)}.
            </p>

            {choisie.parametres.map((champ) => (
              <label key={champ.cle} className="block space-y-1.5">
                <span className="font-semibold text-zinc-700">
                  {champ.libelle}
                  {champ.requis && <span className="text-amber-600"> *</span>}
                </span>
                {champ.type === "boite_envoi" ? (
                  // ⚠️  UNE LISTE, JAMAIS UN CHAMP LIBRE. On ne tape pas une
                  //     adresse d'expéditeur : le droit d'écrire depuis une
                  //     boîte vit en base, et il est revérifié à chaque
                  //     exécution. Le champ porte l'identifiant de la boîte.
                  boites.length === 0 ? (
                    <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
                      Aucune messagerie n&apos;est raccordée. Le message ne peut pas
                      partir de votre adresse tant qu&apos;il n&apos;y en a pas —
                      raccordez-en une dans Réglages → Messagerie.
                    </p>
                  ) : (
                    <>
                      <select
                        // ⚠️  UNE BOÎTE ENREGISTRÉE QUI N'EST PLUS DANS LA LISTE
                        //     COMPTE POUR RIEN. Laisser `valeurs` porter son
                        //     identifiant afficherait un `<select>` sans option
                        //     correspondante — le navigateur montre alors la
                        //     PREMIÈRE adresse, et « Enregistrer » renverrait
                        //     l'ancienne : la relance continuerait d'échouer la
                        //     nuit, sous une adresse qui a l'air choisie.
                        value={
                          boites.some((b) => b.id === valeurs[champ.cle])
                            ? valeurs[champ.cle]
                            : boites.length === 1
                              ? boites[0].id
                              : ""
                        }
                        onChange={(e) => setValeurs({ ...valeurs, [champ.cle]: e.target.value })}
                        className={champClasses}
                      >
                        {/* Le choix explicite n'est proposé QUE s'il y a
                            plusieurs boîtes : une liste à un seul élément avec un
                            « — choisir — » en tête est une question inutile. */}
                        {boites.length > 1 && <option value="">— choisir une adresse —</option>}
                        {boites.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.adresse} — {b.libelle}
                          </option>
                        ))}
                      </select>
                      {edition &&
                        valeurs[champ.cle] &&
                        !boites.some((b) => b.id === valeurs[champ.cle]) && (
                          <span className="block text-xs leading-relaxed text-amber-800">
                            L&apos;adresse enregistrée ne fait pas partie de celles auxquelles
                            vous avez accès. Choisissez-en une : l&apos;automatisation partira
                            désormais en votre nom.
                          </span>
                        )}
                    </>
                  )
                ) : champ.type === "nombre" ? (
                  <input
                    type="number"
                    min={champ.min}
                    max={champ.max}
                    value={valeurs[champ.cle] ?? ""}
                    onChange={(e) => setValeurs({ ...valeurs, [champ.cle]: e.target.value })}
                    className={champClasses}
                  />
                ) : champ.type === "texte_long" ? (
                  <textarea
                    rows={4}
                    value={valeurs[champ.cle] ?? ""}
                    onChange={(e) => setValeurs({ ...valeurs, [champ.cle]: e.target.value })}
                    className={champClasses}
                  />
                ) : (
                  <input
                    value={valeurs[champ.cle] ?? ""}
                    onChange={(e) => setValeurs({ ...valeurs, [champ.cle]: e.target.value })}
                    className={champClasses}
                  />
                )}
                {champ.aide && <span className="text-xs text-zinc-500">{champ.aide}</span>}
              </label>
            ))}

            {/* ── Voir le message avant qu'il ne parte ────────────────────────
                ⚠️  Une automatisation qui écrit à des clients ne doit pas être
                    programmée à l'aveugle. On lit les VRAIES données du jour :
                    montrer un exemple inventé ferait valider un message que
                    personne n'a vraiment lu. */}
            {choisie.parametres.some((c) => c.type === "boite_envoi") && (
              <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-zinc-700">
                    Le message qui partira
                  </span>
                  <button
                    type="button"
                    onClick={() => void voirLeMessage()}
                    disabled={apercuEnCours}
                    className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
                  >
                    {apercuEnCours ? "Composition…" : apercu ? "Actualiser" : "Voir le message"}
                  </button>
                </div>

                {apercuRefus && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs leading-relaxed text-amber-900">
                    {apercuRefus}
                  </p>
                )}

                {apercu && (
                  <div className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
                    <p className="text-xs text-zinc-500">
                      <span className="font-semibold text-zinc-700">De :</span>{" "}
                      {apercu.expediteur}
                    </p>
                    <p className="text-xs text-zinc-500">
                      <span className="font-semibold text-zinc-700">À :</span>{" "}
                      {apercu.destinataires.join(", ") || "—"}
                    </p>
                    <p className="text-xs text-zinc-500">
                      <span className="font-semibold text-zinc-700">Objet :</span> {apercu.objet}
                    </p>
                    {apercu.corps && (
                      <pre className="max-h-64 overflow-auto rounded-lg bg-zinc-50 p-3 text-xs leading-relaxed whitespace-pre-wrap text-zinc-800">
                        {apercu.corps}
                      </pre>
                    )}
                    {apercu.reserve && (
                      <p className="text-xs leading-relaxed text-zinc-500">{apercu.reserve}</p>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        <div className="space-y-1.5">
          <span className="font-semibold text-zinc-700">Quand ?</span>

          {recurrenceFigee ? (
            // ⚠️  ON NE PROPOSE PAS DE REMPLACEMENT. Cette récurrence sort de ce
            //     que les quatre listes savent composer ; afficher « tous les
            //     jours à 8 h » comme point de départ ferait accepter d'un
            //     bouton un horaire que personne n'a choisi.
            <div className="space-y-1.5 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
              <p className="text-xs font-semibold text-zinc-800">{tache?.recurrence}</p>
              <p className="text-xs leading-relaxed text-zinc-500">
                Cette fréquence dépasse ce que cet écran sait régler : elle reste telle quelle.
                Le reste de l&apos;automatisation est modifiable.
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <select
                value={recurrence}
                onChange={(e) => setRecurrence(e.target.value)}
                className={`${champClasses} flex-1 min-w-40`}
              >
                {RECURRENCES_SIMPLES.map((r) => (
                  <option key={r.cle} value={r.cle}>
                    {r.libelle}
                  </option>
                ))}
              </select>

              {recurrence === "hebdomadaire" && (
                <select
                  value={jourSemaine}
                  onChange={(e) => setJourSemaine(Number(e.target.value))}
                  className={`${champClasses} flex-1 min-w-32`}
                >
                  {JOURS.map((j, i) => (
                    <option key={j} value={i}>
                      Le {j}
                    </option>
                  ))}
                </select>
              )}

              {recurrence === "mensuel" && (
                <select
                  value={jourMois}
                  onChange={(e) => setJourMois(Number(e.target.value))}
                  className={`${champClasses} flex-1 min-w-32`}
                >
                  {/* ⚠️  Jusqu'au 28 seulement. Le 31 sauterait février, avril, juin,
                      septembre et novembre — sept mois sur douze pour le 30. */}
                  {Array.from({ length: 28 }, (_, i) => i + 1).map((j) => (
                    <option key={j} value={j}>
                      Le {j}
                    </option>
                  ))}
                </select>
              )}

              <input
                type="time"
                value={heure}
                onChange={(e) => setHeure(e.target.value)}
                className={`${champClasses} w-32`}
              />
            </div>
          )}

          <span className="text-xs text-zinc-500">
            À l&apos;heure de{" "}
            {edition
              ? tache?.fuseau
              : Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris"}
            .
          </span>
        </div>

        {refus && (
          <p className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3 text-xs">
            {refus}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onFermer}
            className="rounded-xl px-4 py-2.5 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            data-visite="autopilot-programmer"
            disabled={envoi || !nom.trim() || !choisie}
            onClick={() => void soumettre()}
            className="rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs px-4 py-2.5 cursor-pointer flex items-center gap-2"
          >
            {envoi && <Loader2 className="size-3.5 animate-spin" />}
            {edition ? "Enregistrer" : "Programmer"}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

/* ────────────────────────── Historique ────────────────────────── */

function PanneauHistorique({
  tache,
  onFermer,
}: {
  tache: Tache | null;
  onFermer: () => void;
}) {
  const [executions, setExecutions] = useState<Execution[] | null>(null);

  // ⚠️  La remise à zéro se fait PENDANT LE RENDU, pas dans l'effet : sans cela,
  //     l'historique de la tâche précédente restait affiché sous le titre de la
  //     nouvelle le temps d'un aller-retour. Et un `setState` synchrone dans un
  //     effet peint l'écran deux fois — même motif que dans `ListeErp`.
  const [tacheVue, setTacheVue] = useState(tache?.id ?? null);
  if ((tache?.id ?? null) !== tacheVue) {
    setTacheVue(tache?.id ?? null);
    setExecutions(null);
  }

  useEffect(() => {
    if (!tache) return;
    let vivant = true;
    void (async () => {
      try {
        const r = await fetch(`/api/autopilot/taches/${tache.id}/executions`, {
          cache: "no-store",
        });
        const c = await r.json().catch(() => ({}));
        if (vivant) setExecutions(r.ok ? (c.executions ?? []) : []);
      } catch {
        if (vivant) setExecutions([]);
      }
    })();
    return () => {
      vivant = false;
    };
  }, [tache]);

  return (
    <Sheet open={Boolean(tache)} onClose={onFermer} title={tache ? tache.nom : "Historique"}>
      {executions === null ? (
        <div className="flex items-center gap-2 text-sm text-zinc-500">
          <Loader2 className="size-4 animate-spin" />
          Chargement…
        </div>
      ) : executions.length === 0 ? (
        <p className="text-sm text-zinc-500">
          Cette automatisation ne s&apos;est encore jamais exécutée.
        </p>
      ) : (
        <ul className="space-y-3">
          {executions.map((e) => {
            const etat = etatExecution(e.statut);
            return (
              <li key={e.id} className="border border-zinc-200 rounded-xl p-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full border font-semibold text-[11px] ${etat.classe}`}
                  >
                    {etat.texte}
                  </span>
                  <span className="text-zinc-500">{quand(e.demarreLe)}</span>
                </div>
                {e.erreur ? (
                  <p className="text-red-700 break-words">{e.erreur}</p>
                ) : (
                  e.resume && <p className="text-zinc-700 break-words">{e.resume}</p>
                )}
                <p className="text-zinc-400">
                  {/* L'occurrence PRÉVUE, et pas seulement l'instant du départ :
                      c'est elle qui explique un retard, et c'est elle qui sert de
                      clé d'idempotence côté moteur. */}
                  Prévue le {quand(e.occurrence)}
                  {e.dureeMs !== null && ` · ${(e.dureeMs / 1000).toFixed(1)} s`}
                  {e.creditsDebites > 0 && ` · ${e.creditsDebites} crédit${e.creditsDebites > 1 ? "s" : ""}`}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
}
