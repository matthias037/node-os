import { redirect } from "next/navigation";
import Link from "next/link";
import { BookOpenCheck, Clock, Globe, SearchCheck, Sparkles } from "lucide-react";
import { getSessionOrNull } from "@/lib/auth/session";
import { listerEtudes, statistiques } from "@/lib/marketseek/depot";
import { COUT_ETUDE, SECTIONS_ETUDE } from "@/config/marketseek";
import { StatTile } from "@/components/erp/stat-tile";
import { SectionLabel } from "@/components/erp/section";
import { ListeEtudes } from "@/components/marketseek/liste-etudes";
import { QuestionsMarketSeek } from "@/components/marketseek/questions";
import { planAllows } from "@/config/plans";
import { metierDe } from "@/config/metiers";
import { metierDeLEntreprise } from "@/lib/metier/depot";
import { activiteDuMetier } from "@/config/marketseek-questions";

export const dynamic = "force-dynamic";

/**
 * Tableau de bord de MarketSeek.
 *
 * ⚠️  Cet écran remplace une maquette à contenu en dur — trois études
 *     inventées, aucun appel. Tout ce qui s'affiche ici vient de la base ; à
 *     l'ouverture d'un espace, il est vide, et il le dit.
 */
export default async function TableauBordMarketSeek() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const [stats, recentes, metier] = await Promise.all([
    statistiques(session.tenantId),
    listerEtudes(session.tenantId, 8),
    metierDeLEntreprise(session.tenantId),
  ]);
  // « tout » est le métier par défaut, qui n'en dit rien : la personne précisera le sien.
  const activite = metier && metier !== "tout" ? activiteDuMetier(metierDe(metier).libelle) : "";
  const donneesPossibles = planAllows(session.plan, "erp") || planAllows(session.plan, "crm");

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">NØDE MarketSeek</h1>
          <p className="text-sm text-ink-muted">
            Des études de marché documentées sur le web, sources à l&apos;appui, croisées
            avec vos propres données — prêtes dans l&apos;heure.
          </p>
        </div>
        <Link
          href="/marketseek/nouvelle"
          data-visite="marketseek-nouvelle"
          className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-white shadow-xs transition-colors hover:bg-accent-hover"
        >
          <SearchCheck className="size-4" />
          Nouvelle étude
        </Link>
      </header>

      <SectionLabel>Une décision à prendre ?</SectionLabel>
      <QuestionsMarketSeek activiteDuMetier={activite} solde={session.creditsBalance} donneesPossibles={donneesPossibles} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Études" value={String(stats.total)} icon={SearchCheck} />
        <StatTile
          label="Terminées"
          value={String(stats.terminees)}
          icon={BookOpenCheck}
          tone={stats.terminees > 0 ? "ok" : "neutral"}
        />
        <StatTile
          label="En cours"
          value={String(stats.enCours)}
          icon={Clock}
          tone={stats.enCours > 0 ? "warn" : "neutral"}
        />
        <StatTile
          label="Sources consultées"
          value={new Intl.NumberFormat("fr-FR").format(stats.sources)}
          icon={Globe}
          hint="Pages lues pour vos études, cumul"
        />
      </div>

      <SectionLabel>Comment ça marche</SectionLabel>
      <div data-visite="marketseek-principe" className="grid gap-3 sm:grid-cols-3">
        {[
          {
            icone: SearchCheck,
            titre: "Vous décrivez",
            texte: "Un produit, un service, un secteur ; une zone ; la décision que vous avez à prendre.",
          },
          {
            icone: Globe,
            titre: "Elle documente",
            texte: `${SECTIONS_ETUDE.length} sections — marché, clients, concurrence, prix, canaux, réglementation — à partir de pages réellement consultées, chaque chiffre avec sa source.`,
          },
          {
            icone: Sparkles,
            titre: "Vous décidez",
            texte: "Une synthèse, un SWOT, des recommandations classées, et votre position face au marché si vos données sont croisées.",
          },
        ].map((c) => (
          <div key={c.titre} className="rounded-2xl border border-line bg-surface p-4">
            <span className="grid size-9 place-items-center rounded-lg bg-surface-2 text-ink-muted">
              <c.icone className="size-4" />
            </span>
            <p className="mt-2.5 text-sm font-semibold text-ink">{c.titre}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">{c.texte}</p>
          </div>
        ))}
      </div>
      <p data-visite="marketseek-cout" className="text-xs text-ink-faint">
        Une étude coûte {COUT_ETUDE} crédits, connus avant de cliquer — remboursés si elle
        échoue.
      </p>

      <SectionLabel>Dernières études</SectionLabel>
      <ListeEtudes etudes={recentes} />

      {recentes.length > 0 ? (
        <div className="text-center">
          <Link href="/marketseek/toutes" className="text-sm font-medium text-accent hover:underline">
            Voir toutes les études
          </Link>
        </div>
      ) : null}
    </div>
  );
}
