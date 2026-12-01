import { Lock } from "lucide-react";
import { APP_ICONS, type LauncherApp } from "@/config/apps.config";
import { cn } from "@/lib/cn";

/** Rounded gradient tile carrying the app's own identity colour. */
function AppIcon({ app, muted }: { app: LauncherApp; muted?: boolean }) {
  const Icon = APP_ICONS[app.icon];

  return (
    <div
      className={cn(
        "grid size-12 place-items-center rounded-2xl text-white shadow-sm transition-transform duration-300 ease-out",
        muted
          ? "bg-slate-400"
          : `${app.accentGradient} group-hover:scale-[1.06]`,
      )}
    >
      <Icon className="size-6" strokeWidth={2} />
    </div>
  );
}

export function AppCard({
  app,
  index = 0,
  locked = false,
  pastille,
  versionTitre,
}: {
  app: LauncherApp;
  index?: number;
  /** Application non incluse dans le forfait du tenant : affichée, non cliquable. */
  locked?: boolean;
  /**
   * Un compteur posé sur l'icône — les nouveaux messages, aujourd'hui.
   *
   * Sur l'ICÔNE et non en haut à droite : la place y est déjà prise par le
   * numéro de version, et c'est là qu'un badge d'application se lit d'instinct.
   * Ignoré sur une tuile verrouillée ou « bientôt » : rien n'y arrive.
   */
  pastille?: React.ReactNode;
  /** « Mis à jour le … » : au survol de la version (`lib/apps/versions.ts`). */
  versionTitre?: string;
}) {
  // Staggered entrance across the grid — 45ms apart reads as one wave, not a queue.
  const stagger = { "--delay": `${index * 45}ms` } as React.CSSProperties;

  if (locked) {
    return (
      <div
        title={`Inclus à partir du forfait ${app.requiredPlan}`}
        aria-disabled="true"
        style={stagger}
        className="animate-rise relative flex cursor-not-allowed flex-col rounded-2xl border border-line bg-surface p-5 opacity-70"
      >
        <span className="absolute right-4 top-4 flex items-center gap-1 text-[11px] font-medium text-ink-faint">
          <Lock className="size-3" />
          Forfait supérieur
        </span>

        <AppIcon app={app} muted />

        <h3 className="mt-4 text-base font-semibold tracking-tight text-ink">
          {app.name}
        </h3>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">
          {app.description}
        </p>
      </div>
    );
  }

  if (app.status === "coming_soon") {
    return (
      <div
        title="Bientôt disponible"
        aria-disabled="true"
        style={stagger}
        className="animate-rise relative flex cursor-not-allowed flex-col rounded-2xl border border-line bg-surface p-5 opacity-70"
      >
        <span className="absolute right-4 top-4 flex items-center gap-1 text-[11px] font-medium text-ink-faint">
          <Lock className="size-3" />
          Bientôt
        </span>

        <AppIcon app={app} muted />

        <h3 className="mt-4 text-base font-semibold tracking-tight text-ink">
          {app.name}
        </h3>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">
          {app.description}
        </p>
      </div>
    );
  }

  return (
    <div style={stagger} className="animate-rise group relative">
      {/* Halo aux couleurs de l'app, révélé au survol. Purement décoratif, il
          vit derrière la carte pour ne jamais intercepter le pointeur. */}
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute -inset-1 rounded-[1.25rem] opacity-0 blur-xl transition-opacity duration-300 ease-out group-hover:opacity-25",
          app.accentGradient,
        )}
      />

      {/* Plain <a>, never next/link: /crm and /app are served by Frappe through
          the reverse proxy, so this has to be a real browser navigation. */}
      <a
        href={app.href}
        className="relative flex h-full flex-col rounded-2xl border border-line bg-surface p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-[transform,box-shadow,border-color] duration-200 ease-out will-change-transform hover:-translate-y-1 hover:border-line-strong hover:shadow-[0_12px_28px_rgba(16,24,40,0.10)]"
      >
        <span className="absolute right-4 top-4 text-[11px] font-medium text-ink-faint" title={versionTitre}>
          {app.version}
        </span>

        <span className="relative inline-flex">
          <AppIcon app={app} />
          {pastille ? (
            <span className="absolute -right-1.5 -top-1.5 flex">{pastille}</span>
          ) : null}
        </span>

        <h3 className="mt-4 text-base font-semibold tracking-tight text-ink">
          {app.name}
        </h3>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">
          {app.description}
        </p>
      </a>
    </div>
  );
}
