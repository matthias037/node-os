"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";

/**
 * Repli des champs secondaires — la pièce maîtresse de l'épuration.
 *
 * ── Le chiffre qui justifie ce composant ────────────────────────────────────
 *
 * Une facture de vente ERPNext compte 144 champs, dont 13 obligatoires. Facture
 * d'achat : 135 pour 5. Article : 77 pour 3. Employé : 70 pour 6.
 *
 * Le formulaire brut affiche les 144. C'est ce qui fait dire à une PME qu'elle
 * « ne comprend rien à la page » — et c'est précisément l'écart que NØDE OS
 * vend.
 *
 * La règle appliquée ici, en trois niveaux :
 *
 *   Visible d'emblée  → les champs obligatoires, et eux seuls.
 *   Sous ce repli     → les cinq ou six réellement utiles à une PME.
 *   Absents           → les 125 autres, laissés aux valeurs par défaut
 *                       d'ERPNext, qui les calcule très bien sans nous.
 *
 * ⚠️  Ne jamais placer un champ OBLIGATOIRE ici. Le client validerait un
 *     formulaire d'apparence complète pour recevoir un refus du serveur portant
 *     sur un champ qu'il n'a jamais vu.
 */
export function OptionalFields({
  label = "Options",
  children,
  ouvertParDefaut = false,
  erreurDedans = false,
}: {
  label?: string;
  children: React.ReactNode;
  /**
   * Ouvrir d'emblée.
   *
   * ⚠️  Indispensable quand un assistant a prérempli l'un de ces champs. Replié,
   *     le bloc CACHE une valeur qui sera pourtant enregistrée : le bandeau dit
   *     « relisez-les » à propos de champs que l'écran n'affiche pas. Une valeur
   *     inventée par le modèle partirait alors dans ERPNext sans avoir été vue.
   */
  ouvertParDefaut?: boolean;
  /**
   * Une erreur se trouve dans ce bloc : il s'ouvre, et ne se referme pas sur
   * elle. Replié, il cacherait le seul message qui explique pourquoi
   * l'enregistrement est refusé — le formulaire semblerait ne rien faire.
   */
  erreurDedans?: boolean;
}) {
  const [ouvertChoisi, setOuvert] = useState(ouvertParDefaut);
  const ouvert = ouvertChoisi || erreurDedans;

  return (
    <div className="border-t border-line pt-4">
      <button
        type="button"
        onClick={() => setOuvert((v) => !v)}
        aria-expanded={ouvert}
        className="flex items-center gap-1.5 text-[13px] font-medium text-ink-muted transition-colors hover:text-ink"
      >
        <ChevronDown
          className={`size-4 transition-transform duration-200 ${ouvert ? "rotate-180" : ""}`}
        />
        {label}
      </button>

      {ouvert ? (
        <div className="animate-fade mt-4 space-y-4">{children}</div>
      ) : null}
    </div>
  );
}

/**
 * Grille de formulaire : deux colonnes sur grand écran, une sur mobile.
 *
 * Au-delà de deux colonnes, l'œil ne sait plus s'il doit lire en ligne ou en
 * colonne — c'est le défaut le plus visible des formulaires ERPNext denses.
 */
export function FormGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
}

/** Un champ qui occupe toute la largeur dans une `FormGrid`. */
export function FormFull({ children }: { children: React.ReactNode }) {
  return <div className="sm:col-span-2">{children}</div>;
}

/**
 * Barre d'actions d'un formulaire.
 *
 * ── Pourquoi elle N'est PAS collée en bas ───────────────────────────────────
 *
 * Premier jet : `sticky bottom-0`, pour qu'« Enregistrer » reste sous la main
 * sur un formulaire long. Vérifié dans le navigateur, le résultat était mauvais
 * — la barre flottait par-dessus « Ajouter une ligne » et le repli des options,
 * qu'on devinait en transparence derrière elle. Le geste le plus courant du
 * formulaire, masqué par le bouton de validation.
 *
 * Nos formulaires tiennent en une dizaine de champs, précisément parce qu'on
 * replie le reste : la barre est atteinte en un défilement. Le jour où un écran
 * la dépassera, ce sera le signe qu'il faut le découper, pas le rendre collant.
 *
 * Les marges négatives la font affleurer les bords de la carte, comme un pied
 * de page — c'est ce qui la distingue d'une rangée de boutons posée là.
 */
export function FormActions({ children }: { children: React.ReactNode }) {
  return (
    <div className="-mx-5 -mb-5 mt-2 flex flex-wrap items-center justify-end gap-2 rounded-b-2xl border-t border-line bg-surface-2/60 px-5 py-3">
      {children}
    </div>
  );
}
