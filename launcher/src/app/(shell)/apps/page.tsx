import type { Metadata } from "next";
import { AppCard } from "@/components/apps/app-card";
import { PastilleMail } from "@/components/mail/pastille-mail";
import { VosRendezVousBloc } from "@/components/apps/vos-rendez-vous";
import { apps } from "@/config/apps.config";
import { Blocks, Sparkles } from "lucide-react";
import { phraseDeVersion, versionDe } from "@/lib/apps/versions";
import { agendasALire } from "@/lib/agenda/rendezvous-lecture";
import { getSessionOrNull } from "@/lib/auth/session";
import { planMeets } from "@/config/plans";
import { ChoixDuForfait } from "@/components/billing/choix-du-forfait";
import { activeSeats } from "@/lib/tenancy/provisioning";

export const metadata: Metadata = {
  title: "Applications",
};

/**
 * Rendu dynamique OBLIGATOIRE.
 *
 * Cette page dépend de la session, donc du cookie `sid`. Sans cette déclaration,
 * Next la prérend en statique : le filtrage par forfait serait alors figé au
 * moment du build, et tous les tenants verraient le même socle (Freemium), quel
 * que soit leur abonnement.
 *
 * La bascule automatique en dynamique ne peut pas jouer ici : `getSessionOrNull()`
 * intercepte ses erreurs pour dégrader proprement, ce qui capture aussi le signal
 * interne que Next émet depuis `cookies()` pour se déclarer dynamique.
 */
export const dynamic = "force-dynamic";

/**
 * Hub des applications.
 *
 * ── Le filtrage est SERVEUR ──────────────────────────────────────────────────
 *
 * Cette page affichait auparavant toutes les applications à tout le monde :
 * `requiredPlan` n'était lu que par l'assistant d'inscription. Un tenant Freemium
 * voyait donc MarketSeek, Autopilot et Growth Engine, et pouvait cliquer.
 *
 * Le forfait est ici lu depuis la session serveur. Cela reste un affichage : le
 * verrou réel est la vérification `requireFeature()` dans chaque route API — une
 * page ne protège jamais une ressource.
 */
export default async function AppsPage() {
  // `getSessionOrNull` et non `requireSession` : cette dernière construit des
  // NextResponse, inadaptées au rendu d'un composant serveur.
  const session = await getSessionOrNull();

  // Session absente ou tenant non provisionné : `proxy.ts` a déjà renvoyé les
  // visiteurs anonymes vers /login. Ici on dégrade sur l'état « sans forfait »
  // plutôt que de faire échouer la page — jamais sur un forfait qui ouvrirait
  // quelque chose (16/10/2026 ; c'était le Freemium).
  const plan = session?.plan ?? "en_attente";

  // ── Un espace sans forfait : le choisir, c'est tout ce qu'il y a à faire ───
  //
  // Un nouvel inscrit avant son premier paiement, ou un client dont
  // l'abonnement a pris fin. Un hub de logiciels tous verrouillés ne lui dirait
  // pas quoi faire ; ces trois tuiles, si.
  if (plan === "en_attente") {
    const sieges = session ? await activeSeats(session.tenantId).catch(() => 1) : 1;
    return (
      <div className="mx-auto max-w-5xl py-6 font-sans">
        <ChoixDuForfait
          sieges={sieges}
          isManager={Boolean(session?.isManager)}
          titre="Choisissez votre forfait pour ouvrir votre espace"
        />
      </div>
    );
  }

  // La version de chaque tuile se compte dans les Nouveautés publiées
  // (26/10/2026) : elle n'est plus écrite à la main.
  const versions = new Map(apps.map((app) => [app.id, versionDe(app.id)]));
  const avecVersions = apps.map((app) => ({ ...app, version: versions.get(app.id)?.version ?? app.version }));
  const titreDe = (id: string) => {
    const v = versions.get(id);
    return v ? phraseDeVersion(v) : undefined;
  };

  const allowed = avecVersions.filter((app) => planMeets(plan, app.requiredPlan));
  const locked = avecVersions.filter(
    (app) => !planMeets(plan, app.requiredPlan) && app.status === "active",
  );

  const businessApps = allowed.filter(
    (app) => app.category === "business_app" && app.status === "active",
  );
  const aiTools = allowed.filter(
    (app) => app.category === "ai_tool" && app.status === "active",
  );
  const upcoming = allowed.filter((app) => app.status === "coming_soon");

  // ── « Vos rendez-vous » : seulement pour qui l'a demandé ───────────────────
  //
  // Ici on ne lit AUCUN agenda : on demande seulement à la base si la personne
  // a demandé la lecture. Le bloc, lui, lit après l'affichage de la page — un
  // agenda lent ne doit pas retarder l'accueil.
  //
  // ⚠️  Au mieux : l'accueil ne tombe jamais parce que cette question a échoué.
  const avecRendezVous = session ? (await agendasALire(session).catch(() => [])).length > 0 : false;

  return (
    <div className="mx-auto max-w-[1400px] space-y-8 font-sans">
      {avecRendezVous ? <VosRendezVousBloc /> : null}

      {/* SECTION 1 : LOGICIELS DE GESTION & MÉTIER */}
      {/* `data-visite` : ce que la visite guidée de l'accueil montre (`config/visites.ts`). */}
      <section data-visite="accueil-logiciels" className="rounded-2xl border border-line bg-surface p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-line pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-600 text-white shadow-xs">
              <Blocks className="size-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-ink">Logiciels Métier & de Gestion</h2>
              <p className="text-xs text-ink-muted">Applications d&apos;exploitation quotidienne (CRM, ERP, RH, Mail, Gantt).</p>
            </div>
          </div>
          <span className="text-xs font-mono font-bold text-zinc-500 bg-zinc-100 px-3 py-1 rounded-full">
            {businessApps.length} Logiciels
          </span>
        </div>

        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4 pt-2">
          {businessApps.map((app, index) => (
            <AppCard
              key={app.id}
              app={app}
              index={index}
              versionTitre={titreDe(app.id)}
              // La seule pastille du hub : les nouveaux messages. Comptée par
              // le navigateur pour ne pas retarder l'arrivée sur le hub.
              pastille={app.id === "mail" ? <PastilleMail /> : undefined}
            />
          ))}
        </div>
      </section>

      {/* SECTION 2 : OUTILS IA */}
      <section data-visite="accueil-ia" className="rounded-2xl border border-purple-200 bg-purple-50/30 p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-purple-200 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-purple-600 text-white shadow-xs">
              <Sparkles className="size-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-purple-950">Outils IA</h2>
              <p className="text-xs text-purple-900/80">Micro-applications IA autonomes (Recherche, Veille, Marketing, Vocal).</p>
            </div>
          </div>
          <span className="text-xs font-mono font-bold text-purple-800 bg-purple-100 border border-purple-200 px-3 py-1 rounded-full">
            {aiTools.length} Outils IA
          </span>
        </div>

        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4 pt-2">
          {aiTools.map((app, index) => (
            <AppCard
              key={app.id}
              app={app}
              index={businessApps.length + index}
              versionTitre={titreDe(app.id)}
              pastille={app.id === "mail" ? <PastilleMail /> : undefined}
            />
          ))}
        </div>
      </section>

      {/* SECTION VERROUILLÉE PAR LE FORFAIT */}
      {locked.length > 0 ? (
        <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs">
          <h3 className="mb-1 text-xs font-bold uppercase tracking-wider text-ink-faint">
            Inclus dans un forfait supérieur
          </h3>
          <p className="mb-4 text-xs text-ink-muted">
            Ces outils ne sont pas activés sur votre forfait actuel.
          </p>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
            {locked.map((app, index) => (
              <AppCard key={app.id} app={app} index={index} locked />
            ))}
          </div>
        </section>
      ) : null}

      {/* SECTION BIENTÔT DISPONIBLE */}
      {upcoming.length > 0 ? (
        <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs">
          <h3 className="mb-4 text-xs font-bold uppercase tracking-wider text-ink-faint">
            Bientôt disponibles
          </h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
            {upcoming.map((app, index) => (
              <AppCard
                key={app.id}
                app={app}
                index={businessApps.length + aiTools.length + index}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
