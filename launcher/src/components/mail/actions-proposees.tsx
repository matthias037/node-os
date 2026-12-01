import Link from "next/link";
import { UserPlus } from "lucide-react";

/**
 * Ce que ce message permet de faire ailleurs — PROPOSÉ, jamais fait.
 *
 * ── L'histoire de ce bloc ──────────────────────────────────────────────────
 *
 * Il remplace un automatisme. Le CRM créait une fiche prospect dès qu'un
 * inconnu écrivait : quarante-sept fiches en deux minutes chez le premier
 * client, dont Deezer et La Poste. Le propriétaire a demandé que l'action soit
 * proposée et non faite — et il a raison au-delà de ce cas : une donnée créée
 * sans qu'on la regarde est une donnée qu'il faudra supprimer une par une.
 *
 * C'est la même règle qui tient les rendez-vous que l'IA relève dans un
 * message (`rendez-vous-propose.tsx`) : le bouton ouvre l'agenda, c'est la
 * personne qui enregistre. Les deux cartes vivent sous l'en-tête du message,
 * où on les voit sans faire défiler.
 *
 * ── Le libellé du bouton n'est pas négociable ──────────────────────────────
 *
 * ⚠️  « Ouvrir le formulaire prérempli », jamais « Créer le prospect ». Le clic
 *     ouvre un formulaire ; c'est l'utilisateur qui enregistre. Un libellé qui
 *     laisse croire la fiche créée produit exactement l'inverse de ce qu'on
 *     cherche : personne ne la crée, et personne ne s'en aperçoit.
 *
 *     C'est la même formulation que `libelleProposition` impose aux propositions
 *     de l'assistant, et pour la même raison.
 */
export function ActionsProposees({
  prospect,
}: {
  prospect: { adresse: string; nom: string; href: string } | null;
}) {
  if (!prospect) return null;

  return (
    // La mise en page suit la largeur de la carte, comme celle des rendez-vous (`rendez-vous-propose.tsx`).
    <div className="@container">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface-2 p-3 @lg:flex-nowrap">
        {/* ⚠️  Pas `TuileDegrade` : ce bloc est rendu par le SERVEUR, et la tuile est
            un composant client — lui passer une icône (une fonction) fait
            échouer le rendu de tout le message. Pas `DEGRADES` non plus : une
            valeur lue dans un module client n'est, côté serveur, qu'une
            référence. Le dégradé des contacts, écrit en entier. */}
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-[0_8px_18px_-10px_rgba(16,24,40,0.55)]"
        >
          <UserPlus className="size-5" />
        </span>
        <p className="min-w-0 flex-1 text-[13px] leading-relaxed text-ink-muted">
          <span className="font-semibold text-ink">{prospect.nom || prospect.adresse}</span> n&apos;a pas encore de fiche dans votre CRM.
        </p>
        <Link
          href={prospect.href}
          className="inline-flex h-9 w-full shrink-0 items-center justify-center rounded-xl border border-line bg-surface px-3.5 text-[13px] font-medium text-ink transition-colors hover:bg-surface-hover @lg:w-auto"
        >
          Ouvrir le formulaire prérempli
        </Link>
      </div>
    </div>
  );
}
