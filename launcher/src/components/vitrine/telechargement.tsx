"use client";

import { useSyncExternalStore } from "react";
import { Download, Laptop, Monitor } from "lucide-react";

/**
 * Les deux boutons de téléchargement, le bon en premier.
 *
 * ── Détecter sans rien casser ───────────────────────────────────────────────
 *
 * Le serveur ne sait pas quel ordinateur lit la page : il rend les deux cartes
 * dans un ordre neutre. Le navigateur reprend ensuite la main et met en avant
 * celle de son système. `useSyncExternalStore` fournit la valeur du serveur à
 * l'hydratation, puis celle du client — sans état posé dans un effet, et sans
 * écart d'hydratation.
 *
 * ⚠️  Les DEUX cartes restent toujours visibles. Qui lit la page sur son Mac
 *     télécharge souvent pour le PC d'un collègue.
 *
 * ⚠️  Un iPad se présente comme un Mac depuis iPadOS 13. On le reconnaît à son
 *     écran tactile : lui proposer un .dmg serait lui proposer un fichier qu'il
 *     ne peut pas ouvrir.
 */

type Systeme = "mac" | "windows" | "mobile" | "autre";

export interface CarteTelechargement {
  cle: "mac" | "windows";
  titre: string;
  url: string;
  systemeMinimum: string;
  architectures: string;
  taille: string | null;
}

function detecter(): Systeme {
  const agent = navigator.userAgent;
  const plateforme =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
    navigator.platform ??
    "";
  if (/iPhone|iPad|iPod|Android/i.test(agent)) return "mobile";
  if (/Mac/i.test(plateforme) || /Macintosh/i.test(agent)) {
    return navigator.maxTouchPoints > 1 ? "mobile" : "mac";
  }
  if (/Win/i.test(plateforme) || /Windows/i.test(agent)) return "windows";
  return "autre";
}

const sAbonner = () => () => {};

/** `produit` : le nom que le message mobile emploie (NØDE OS par défaut, NØDE CAD sur /cad). */
export function Telechargement({ cartes, produit = "NØDE OS" }: { cartes: CarteTelechargement[]; produit?: string }) {
  const systeme = useSyncExternalStore<Systeme | null>(sAbonner, detecter, () => null);

  const ordonnees = [...cartes].sort((a, b) => Number(b.cle === systeme) - Number(a.cle === systeme));

  return (
    <div>
      {systeme === "mobile" ? (
        <p className="mb-4 max-w-2xl rounded-xl border border-[var(--color-nuit-line)] bg-[var(--color-nuit-2)] px-4 py-3 text-[14px] text-[var(--color-nuit-ink)]">
          L&apos;application s&apos;installe sur un ordinateur. Sur téléphone et tablette, {produit}{" "}
          s&apos;utilise directement dans le navigateur.
        </p>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        {ordonnees.map((carte) => {
          const pourCetOrdinateur = carte.cle === systeme;
          const Icone = carte.cle === "mac" ? Laptop : Monitor;
          return (
            <div
              key={carte.cle}
              id={carte.cle}
              className={`flex scroll-mt-24 flex-col rounded-2xl border p-6 transition-colors ${
                pourCetOrdinateur
                  ? "border-[color-mix(in_oklab,var(--color-accent)_55%,transparent)] bg-[var(--color-nuit-2)]"
                  : "border-[var(--color-nuit-line)] bg-[color-mix(in_oklab,var(--color-nuit-2)_55%,transparent)]"
              }`}
            >
              {/* La pastille réserve sa place sur les deux cartes : sans cela,
                  la carte mise en avant descend son titre et les deux boutons
                  ne sont plus alignés. */}
              <div className="mb-3 h-6">
                {pourCetOrdinateur ? (
                  <span className="inline-flex rounded-full bg-[color-mix(in_oklab,var(--color-accent)_22%,transparent)] px-2.5 py-0.5 text-[11px] font-semibold text-[color-mix(in_oklab,var(--color-accent)_45%,white)]">
                    Pour cet ordinateur
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-[var(--color-nuit-line)] text-white">
                  <Icone className="size-5" />
                </span>
                <h2 className="text-[19px] font-medium tracking-tight text-white">{carte.titre}</h2>
              </div>

              <dl className="mt-4 flex-1 space-y-1 text-[13.5px] text-[var(--color-nuit-ink)]">
                <div>
                  <dt className="sr-only">Système</dt>
                  <dd>{carte.systemeMinimum}</dd>
                </div>
                <div>
                  <dt className="sr-only">Processeurs</dt>
                  <dd>{carte.architectures}</dd>
                </div>
                {carte.taille ? (
                  <div>
                    <dt className="sr-only">Taille</dt>
                    <dd>{carte.taille}</dd>
                  </div>
                ) : null}
              </dl>

              <a
                href={carte.url}
                download
                className={`mt-6 inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-[14px] font-semibold transition-colors ${
                  pourCetOrdinateur
                    ? "bg-accent text-white hover:bg-accent-hover"
                    : "border border-[var(--color-nuit-line)] text-white hover:border-white/35"
                }`}
              >
                <Download className="size-4" />
                {carte.cle === "mac" ? "Télécharger pour Mac" : "Télécharger pour Windows"}
              </a>
            </div>
          );
        })}
      </div>
    </div>
  );
}
