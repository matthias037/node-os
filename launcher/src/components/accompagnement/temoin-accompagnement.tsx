"use client";

import { useState } from "react";
import { MoteurDeVisite } from "@/components/visite/visite-guidee";
import { guideDe } from "@/config/accompagnement-guides";
import { FenetreAccompagnement, type Donnees } from "@/components/accompagnement/accompagnement";
import { etapesDuParcours, etapeParId } from "@/config/accompagnement";
import { planAllows } from "@/config/plans";
import { appliquer, AVANCEE_NEUVE, type ActionAccompagnement } from "@/lib/accompagnement/parcours";

/**
 * L'accompagnement sur la planche de design : la VRAIE fenêtre, le vrai
 * parcours d'un espace Starter, et des constats inventés — l'identité de
 * l'entreprise renseignée, trois clients créés. Les boutons agissent sur place,
 * par la même règle que le serveur (`appliquer`) ; rien n'est lu ni écrit.
 *
 * « Montrez-moi » joue le VRAI guide de l'étape « clients », avec le vrai
 * moteur, sur un décor : une liste et une fiche, qui portent les mêmes repères
 * que les vrais écrans. Le guide ne change pas de page (le décor est ici), et
 * son dernier geste — enregistrer, qui change d'écran — ne se joue pas.
 */

const ETAPES = etapesDuParcours((f) => planAllows("starter", f));
const IDS = ETAPES.map((e) => e.id);
const LECTURES = new Set(ETAPES.filter((e) => e.lecture).map((e) => e.id));

const DEPART: Donnees = {
  avancee: { ...AVANCEE_NEUVE, etape: "devis", faites: ["bienvenue", "droits"], passees: ["facturation-electronique"] },
  ids: IDS,
  constats: {
    entreprise: { fait: true, detail: "SIREN 123 456 789" },
    metier: { fait: true },
    equipe: { fait: true, detail: "2 collaborateurs invités" },
    messagerie: { fait: false },
    clients: { fait: true, detail: "3 clients enregistrés" },
    articles: { fait: true, detail: "12 articles enregistrés" },
    devis: { fait: false },
  },
};

/** Le guide des clients, sans changement de page : le décor est sur la planche. */
const GUIDE_CLIENTS = { ...guideDe("clients")!, ouvre: undefined };

export function TemoinAccompagnement() {
  const [donnees, setDonnees] = useState<Donnees>(DEPART);
  const [vue, setVue] = useState<string | null>(null);
  const [guide, setGuide] = useState(false);
  const [fiche, setFiche] = useState(false);

  const agir = (...actions: ActionAccompagnement[]) =>
    setDonnees((d) => {
      let a = d.avancee;
      for (const action of actions) a = appliquer(a, action, d.ids, LECTURES) ?? a;
      // « Je n'en ai plus besoin » : sur la planche, la fenêtre revient aussitôt.
      return { ...d, avancee: a.etat === "termine" ? { ...a, etat: "ouvert" } : a };
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 text-xs">
        {[
          ["devis", "Une étape à faire"],
          ["clients", "Une étape constatée faite"],
          ["bienvenue", "La bienvenue"],
        ].map(([id, libelle]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setVue(id);
              agir({ type: "aller", etape: id });
            }}
            className={`rounded-lg border px-2.5 py-1.5 font-semibold transition-colors ${
              vue === id ? "border-accent bg-accent-soft text-accent-strong" : "border-line text-ink-muted hover:bg-surface-hover"
            }`}
          >
            {libelle}
          </button>
        ))}
        <span className="self-center text-ink-faint">— {etapeParId(donnees.avancee.etape ?? "")?.titre ?? ""}</span>
      </div>
      <div className="grid gap-5 lg:grid-cols-[25rem_1fr]">
        <FenetreAccompagnement
          donnees={donnees}
          position="statique"
          onAgir={agir}
          onGuide={() => {
            setFiche(false);
            setVue("clients");
            agir({ type: "aller", etape: "clients" });
            setGuide(true);
          }}
        />
        {/* ── Le décor : la liste des clients, puis sa fiche ──────────────── */}
        <div className="rounded-2xl border border-line bg-surface p-5">
          {fiche ? (
            <div className="space-y-3">
              <p className="text-sm font-bold text-ink">Nouveau client</p>
              <label className="block" data-visite="champ-customer_name">
                <span className="text-xs font-semibold text-ink-muted">Nom du client *</span>
                <input className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm" placeholder="Menuiserie Durand" />
              </label>
              <button type="button" data-visite="formulaire-enregistrer" className="rounded-lg bg-accent px-3 py-2 text-xs font-bold text-accent-ink">
                Enregistrer
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-bold text-ink">Clients</p>
                <p className="text-xs text-ink-muted">Les tiers que vous facturez.</p>
              </div>
              <button
                type="button"
                data-visite="liste-nouveau"
                onClick={() => setFiche(true)}
                className="rounded-lg bg-accent px-3 py-2 text-xs font-bold text-accent-ink"
              >
                Nouveau client
              </button>
            </div>
          )}
        </div>
      </div>
      {guide ? <MoteurDeVisite visite={GUIDE_CLIENTS} directe surIssue={() => undefined} surFermeture={() => setGuide(false)} /> : null}
    </div>
  );
}
