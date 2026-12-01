import { Sparkles } from "lucide-react";
import {
  EcranAffaires,
  EcranAtelier,
  EcranAutomatisation,
  EcranBesoins,
  EcranBorne,
  EcranCompteRendu,
  EcranConges,
  EcranDevis,
  EcranDiscussion,
  EcranEtude,
  EcranFactureElectronique,
  EcranFacturesRecues,
  EcranLignes,
  EcranMarches,
  EcranMessagerie,
  EcranPlanning,
  EcranRegistre,
  EcranSequence,
  EcranSalaries,
  EcranTableauBord,
  EcranTri,
} from "@/components/vitrine/ecrans";
import type { CleExtrait } from "@/config/pages-logiciels";

/**
 * L'extrait montré à côté de chaque logiciel — le même sur la page d'accueil
 * et sur la page dédiée, pour que le visiteur retrouve ce qu'il a déjà vu.
 */

/** Le principe de l'assistant, sans faux dialogue. */
export function PrincipeAssistant({ className = "" }: { className?: string }) {
  return (
    <div className={`rounded-2xl border border-line bg-surface p-6 shadow-[var(--shadow-ecran)] ${className}`}>
      <div className="flex items-center gap-2 text-[12px] font-medium text-ink-faint">
        <Sparkles className="size-3.5 text-accent" />
        Conversation
      </div>
      <div className="mt-4 space-y-3">
        <div className="ml-auto w-fit max-w-[80%] rounded-2xl rounded-br-sm bg-accent px-3.5 py-2 text-[13px] text-white">
          Rédige une réponse ferme et polie à un client qui conteste un délai de livraison.
        </div>
        <div className="w-fit max-w-[85%] space-y-1.5 rounded-2xl rounded-bl-sm bg-surface-2 px-3.5 py-2.5">
          <div className="h-1.5 w-40 rounded-full bg-line-strong" />
          <div className="h-1.5 w-52 rounded-full bg-line-strong" />
          <div className="h-1.5 w-32 rounded-full bg-line-strong" />
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3">
        {["Rapide · 1 crédit", "Approfondi · 2 crédits", "Web"].map((o) => (
          <span key={o} className="rounded-full border border-line px-2.5 py-1 text-[11px] font-medium text-ink-muted">
            {o}
          </span>
        ))}
      </div>
      <p className="mt-3 text-[12px] leading-relaxed text-ink-faint">
        La réponse dépend de votre question : nous n&apos;en montrons pas
        d&apos;exemple inventé. Le web n&apos;est consulté que si vous l&apos;activez.
      </p>
    </div>
  );
}

/**
 * L'extrait d'un logiciel, par identifiant.
 *
 * L'ERP porte DEUX écrans : la fiche d'un devis et le tableau de bord
 * d'encaissement, qui relève de la facturation. La conversation n'a pas
 * d'écran à montrer — une réponse reconstruite serait une promesse de
 * réponse — : on montre le principe.
 */
export function extraitDe(id: string): React.ReactNode {
  switch (id) {
    case "crm":
      return <EcranAffaires />;
    case "erp":
      return (
        <div className="space-y-4">
          <EcranLignes />
          <EcranTableauBord />
        </div>
      );
    case "rh":
      return <EcranSalaries />;
    case "projets":
      return <EcranPlanning />;
    case "mail":
      return <EcranMessagerie />;
    case "sessions":
      return <EcranCompteRendu />;
    case "autopilot":
      return <EcranAutomatisation />;
    case "marketseek":
      return <EcranEtude />;
    case "growth":
      return <EcranSequence />;
    case "pointage":
      return <EcranBorne />;
    default:
      return <PrincipeAssistant />;
  }
}

/**
 * Les extraits par clé, pour les pages de chaque logiciel (16/10/2026).
 *
 * `Record<CleExtrait, …>` : une clé ajoutée à `config/pages-logiciels` sans son
 * dessin ici ne compile pas.
 */
const ECRANS: Record<CleExtrait, (p: { className?: string }) => React.ReactNode> = {
  affaires: EcranAffaires,
  marches: EcranMarches,
  registre: EcranRegistre,
  devis: EcranDevis,
  lignes: EcranLignes,
  tableau: EcranTableauBord,
  "facture-electronique": EcranFactureElectronique,
  "factures-recues": EcranFacturesRecues,
  atelier: EcranAtelier,
  besoins: EcranBesoins,
  salaries: EcranSalaries,
  conges: EcranConges,
  planning: EcranPlanning,
  messagerie: EcranMessagerie,
  tri: EcranTri,
  assistant: PrincipeAssistant,
  "compte-rendu": EcranCompteRendu,
  automatisation: EcranAutomatisation,
  etude: EcranEtude,
  sequence: EcranSequence,
  borne: EcranBorne,
  discussion: EcranDiscussion,
};

export function ecranDe(cle: CleExtrait, className = ""): React.ReactNode {
  const Ecran = ECRANS[cle];
  return <Ecran className={className} />;
}
