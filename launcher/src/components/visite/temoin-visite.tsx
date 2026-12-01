"use client";

import { useState } from "react";
import { Blocks, Bot, Coins, Compass, LayoutGrid, Paperclip, Send, Sparkles } from "lucide-react";

import { MoteurDeVisite } from "@/components/visite/visite-guidee";
import { VISITES, VISITE_ACCUEIL, type Visite } from "@/config/visites";

/**
 * Témoin de la visite guidée, pour la planche de design.
 *
 * Un accueil inventé, réduit à ce que la visite montre : les deux blocs de
 * tuiles, la barre, les crédits, le menu. La visite jouée ici est la VRAIE
 * (`config/visites.ts`) et le moteur est le vrai : seul l'accueil est un décor.
 * Rien n'est noté nulle part — la dernière issue est seulement affichée.
 *
 * Le second bouton joue un GESTE inventé (cliquer, écrire, enregistrer) : il
 * montre les deux autres façons d'avancer, que la visite de l'accueil n'a pas.
 *
 * Le troisième joue la VRAIE visite de l'assistant du CRM, sur un panneau en
 * décor : le vrai (`components/ia/copilote.tsx`) ne pose son repère que
 * lorsqu'il est prêt, ce qui demande une session. C'est là que la bulle du
 * fichier d'exemple se regarde.
 */

const GESTE: Visite = {
  id: "temoin-geste",
  titre: "Votre premier client",
  chemin: "/admin/design",
  invitation: "Trente secondes : vous créez un vrai client, et vous saurez créer tout le reste.",
  conclusion: "Votre premier client est créé. Devis, factures et relances partiront de sa fiche.",
  etapes: [
    { cible: "temoin-nouveau", titre: "Un nouveau client", texte: "Tout commence par ce bouton.", avance: "clic" },
    {
      cible: "temoin-nom",
      titre: "Son nom",
      texte: "Le nom de l'entreprise, ou de la personne. Le reste peut attendre.",
      // Une explication de plus, comme sur les fonctions compliquées des vrais logiciels.
      explication: "Un nom qui commence par « M. » ou « Mme » crée un particulier ; les autres, une société. Vous pourrez le changer dans la fiche.",
      avance: "saisie",
    },
    { cible: "temoin-enregistrer", titre: "Enregistrez", texte: "C'est tout : la fiche existe dès maintenant.", avance: "clic" },
  ],
};

const TUILES = ["CRM", "Gestion", "RH", "Projets", "Messagerie"];
const OUTILS = ["Conversation IA", "Sessions IA", "Autopilot"];

export function TemoinVisite() {
  const [visite, setVisite] = useState<Visite | null>(null);
  const [issue, setIssue] = useState<string | null>(null);
  const [formulaire, setFormulaire] = useState(false);
  /** Le décor de l'assistant : son bouton, puis son panneau ouvert. */
  const [panneau, setPanneau] = useState(false);
  const accueil = VISITES.find((v) => v.id === VISITE_ACCUEIL)!;
  const visiteAssistant = VISITES.find((v) => v.id === "crm-assistant")!;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setVisite(accueil)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-sm font-semibold text-white hover:bg-accent-hover"
        >
          <Compass className="size-4" />
          Jouer le tour de l&apos;accueil
        </button>
        <button
          type="button"
          onClick={() => {
            setFormulaire(false);
            setVisite(GESTE);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-semibold text-ink hover:bg-surface-hover"
        >
          Jouer un geste guidé
        </button>
        <button
          type="button"
          onClick={() => {
            setPanneau(false);
            setVisite(visiteAssistant);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-semibold text-ink hover:bg-surface-hover"
        >
          Jouer la visite de l&apos;assistant
        </button>
        {issue ? <span className="text-xs font-medium text-ink-muted">Dernière issue : {issue}</span> : null}
      </div>

      {/* ── L'accueil, en décor ─────────────────────────────────────────── */}
      <div className="overflow-hidden rounded-2xl border border-line bg-canvas">
        <div className="flex items-center gap-3 border-b border-line bg-surface px-4 py-3">
          <span className="text-sm font-semibold text-ink">Applications</span>
          <span className="ml-auto flex items-center gap-2">
            <span data-visite="accueil-credits" className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-[13px] font-medium text-ink-muted">
              <Coins className="size-3.5 text-accent" />
              Crédits
            </span>
            <span data-visite="accueil-menu" className="grid size-9 place-items-center rounded-full border border-line bg-surface-2 text-xs font-semibold text-ink">
              MD
            </span>
          </span>
        </div>

        <div className="space-y-4 p-4">
          <section data-visite="accueil-logiciels" className="space-y-3 rounded-2xl border border-line bg-surface p-4">
            <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
              <span className="grid size-8 place-items-center rounded-lg bg-blue-600 text-white">
                <Blocks className="size-4" />
              </span>
              Logiciels Métier &amp; de Gestion
            </h3>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
              {TUILES.map((t) => (
                <span key={t} className="rounded-xl border border-line bg-surface-2 px-3 py-4 text-center text-xs font-semibold text-ink">
                  {t}
                </span>
              ))}
            </div>
          </section>

          <section data-visite="accueil-ia" className="space-y-3 rounded-2xl border border-purple-200 bg-purple-50/30 p-4">
            <h3 className="flex items-center gap-2 text-sm font-bold text-purple-950">
              <span className="grid size-8 place-items-center rounded-lg bg-purple-600 text-white">
                <Sparkles className="size-4" />
              </span>
              Outils IA
            </h3>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
              {OUTILS.map((t) => (
                <span key={t} className="rounded-xl border border-purple-200 bg-surface px-3 py-4 text-center text-xs font-semibold text-purple-950">
                  {t}
                </span>
              ))}
            </div>
          </section>

          {/* Le décor du geste guidé : une liste, puis son formulaire. */}
          <section className="space-y-3 rounded-2xl border border-line bg-surface p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-ink">Clients</h3>
              <button
                type="button"
                data-visite="temoin-nouveau"
                onClick={() => setFormulaire(true)}
                className="rounded-lg bg-ink px-3 py-1.5 text-xs font-semibold text-white"
              >
                Nouveau client
              </button>
            </div>
            {formulaire ? (
              <div className="flex flex-wrap items-end gap-2">
                <label className="min-w-0 flex-1 text-xs font-medium text-ink-muted">
                  Nom du client
                  <input data-visite="temoin-nom" className="mt-1 block w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink" />
                </label>
                <button
                  type="button"
                  data-visite="temoin-enregistrer"
                  onClick={() => setFormulaire(false)}
                  className="rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-white"
                >
                  Enregistrer
                </button>
              </div>
            ) : (
              <p className="text-xs text-ink-faint">Aucun client pour l&apos;instant.</p>
            )}
          </section>
        </div>

        {/* Le décor de l'assistant : les quatre repères du vrai panneau, rien derrière. */}
        <section className="flex flex-wrap items-end justify-end gap-3 px-4 pb-4">
          {panneau ? (
            <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-3 shadow-lg">
              <div className="flex items-center justify-between pb-2">
                <span className="text-sm font-semibold text-ink">node IA</span>
                <button type="button" onClick={() => setPanneau(false)} className="text-xs text-ink-muted hover:underline">
                  Fermer
                </button>
              </div>
              <textarea
                data-visite="copilote-saisie"
                rows={2}
                readOnly
                placeholder="Dites ce que vous voulez faire…"
                className="w-full resize-none rounded-lg border border-line bg-surface px-3 py-2 text-[13px] text-ink"
              />
              <div className="mt-2 flex items-center gap-2">
                <span data-visite="copilote-cout" className="text-[11px] text-ink-faint">
                  1 crédit par étape de travail
                </span>
                <span data-visite="copilote-joindre" className="ml-auto grid size-8 place-items-center rounded-lg text-ink-faint">
                  <Paperclip className="size-4" />
                </span>
                <span className="grid size-9 place-items-center rounded-lg bg-accent text-accent-ink opacity-40">
                  <Send className="size-4" />
                </span>
              </div>
            </div>
          ) : (
            <button
              type="button"
              data-visite="copilote-bouton"
              onClick={() => setPanneau(true)}
              aria-label="Ouvrir l'assistant (décor)"
              className="grid size-12 place-items-center rounded-full border border-line bg-surface text-ink shadow-lg"
            >
              <Bot className="size-5" />
            </button>
          )}
        </section>

        <div data-visite="accueil-barre" className="flex items-center justify-around border-t border-line bg-surface px-4 py-2.5 text-[11px] font-medium text-ink-muted">
          <span className="flex items-center gap-1.5 text-accent">
            <LayoutGrid className="size-4" />
            Logiciels
          </span>
          <span>Tableau</span>
          <span>Formations</span>
          <span>Réglages</span>
        </div>
      </div>

      {visite ? (
        <MoteurDeVisite
          key={visite.id}
          visite={visite}
          surIssue={(i) => setIssue(`${visite.titre} — ${i === "faite" ? "suivie jusqu'au bout" : "passée"}`)}
          surFermeture={() => setVisite(null)}
        />
      ) : null}
    </div>
  );
}
