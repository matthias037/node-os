import { Suspense } from "react";
import Link from "next/link";
import { LayoutGrid } from "lucide-react";
import { BoutonVisite } from "@/components/visite/bouton-visite";
import { BoutonRetour } from "@/components/navigation/bouton-retour";

/**
 * Le retour au hub, en HAUT de la barre latérale d'un module.
 *
 * ── Pourquoi il a déménagé ──────────────────────────────────────────────────
 *
 * Il existait déjà, en bas de chaque barre : texte gris, sous un séparateur,
 * au ras du bord inférieur de l'écran. Il était donc présent et introuvable —
 * signalé par un utilisateur qui cherchait « comment revenir au menu » dans
 * Sessions IA, alors que le lien était bien rendu à trois centimètres de sa
 * souris.
 *
 * ⚠️  Un élément qu'on ne trouve pas équivaut à un élément absent, et le
 *     constater ne suffit pas : « il est pourtant là » est une réponse qui ne
 *     répare rien. On le remet là où le regard va d'abord — au-dessus de la
 *     navigation, avant les entrées du module.
 *
 * ── Un seul composant pour les quatre modules ───────────────────────────────
 *
 * ERP, RH, Projets et Sessions avaient chacun leur copie du même bloc. Quatre
 * copies, c'est trois occasions de corriger l'une en oubliant les autres — ce
 * qui s'était déjà produit ailleurs dans ce dépôt, avec deux écrans qui
 * écrivaient le même compte de messagerie par deux chemins ignorants l'un de
 * l'autre.
 */
export function RetourAuHub({ onNavigue }: { onNavigue?: () => void }) {
  return (
    <div className="px-3 pb-2">
      {/* « Retour » d'abord (19/10/2026) : revenir à la page d'avant sans
          repasser par « Tous mes logiciels ». `Suspense` : le bouton lit les
          paramètres de l'adresse. */}
      <Suspense fallback={null}>
        <BoutonRetour onNavigue={onNavigue} />
      </Suspense>
      <Link
        href="/apps"
        onClick={onNavigue}
        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
      >
        <LayoutGrid className="size-4 shrink-0" />
        Tous mes logiciels
      </Link>
      {/* Refaire la visite de CE logiciel. Posé ici pour la même raison que le
          retour : c'est en haut de la barre qu'on cherche de l'aide. */}
      <BoutonVisite onLance={onNavigue} />
    </div>
  );
}
