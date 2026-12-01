import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { GraduationCap, Lock, MonitorSmartphone, Play, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { getSessionOrNull } from "@/lib/auth/session";
import { withTenant } from "@/lib/db/tenant";
import { coursesFor, lockedCoursesFor, minutes } from "@/config/courses";
import { FEATURE_BY_APP_ID, planAllows, planOf } from "@/config/plans";
import { VISITES } from "@/config/visites";
import { CarteCours, EnTete, EtapeParcours, etatDe } from "@/components/ia/cours/catalogue";
import { ApprendreEnFaisant, type VisiteDuCatalogue } from "@/components/formations/apprendre-en-faisant";
import { accompagnementPour, parcoursDe } from "@/lib/accompagnement/parcours-de";
import { progression } from "@/lib/accompagnement/parcours";
import { lireAvancee } from "@/lib/accompagnement/suivi";
import { ecransRetiresPour } from "@/lib/tenancy/acces-pages";

export const metadata: Metadata = {
  title: "Formations",
};

/**
 * Catalogue des formations.
 *
 * ── Deux parcours, deux lectures ────────────────────────────────────────────
 *
 * Les cours LOGICIELS se prennent dans n'importe quel ordre : une grille de
 * cartes, une par logiciel, avec sa jauge. Le parcours IA se suit dans l'ordre
 * — comprendre avant de demander, demander avant d'automatiser — : une liste
 * numérotée, reliée, qui dit où l'on en est.
 *
 * Le filtrage par forfait et par rôle est fait ici, côté serveur : un cours
 * écarté n'est pas grisé, il n'est pas envoyé.
 */

type Avancement = { step_index: number; quiz_score: number | null; completed_at: Date | null };

/** Le logiciel d'une visite, par le premier segment de son écran. */
const LOGICIEL_DE_LA_VISITE: Record<string, string> = {
  apps: "Votre espace",
  crm: "CRM",
  erp: "Gestion",
  rh: "Ressources humaines",
  gantt: "Projets",
  mail: "NØDE Mail",
  conversation: "Assistant",
  sessions: "Sessions",
  autopilot: "Autopilot",
  marketseek: "MarketSeek",
  growth: "Growth",
};

export default async function CoursesPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  // Un cours dont l'écran est retiré (par le métier, ou à la personne) n'est
  // pas proposé : ses exercices seraient impossibles à faire.
  const retires = new Set(await ecransRetiresPour(session));
  const available = coursesFor({ plan: session.plan, isManager: session.isManager }).filter(
    (c) => !c.course.ecran || !retires.has(c.course.ecran),
  );
  const locked = lockedCoursesFor({ plan: session.plan, isManager: session.isManager });

  const progress = await withTenant(session.tenantId, async (tx) => {
    const { rows } = await tx.query<{ course_id: string } & Avancement>(
      "SELECT course_id, step_index, quiz_score, completed_at FROM course_progress WHERE user_id = $1",
      [session.userId],
    );
    return new Map(rows.map((r) => [r.course_id, r]));
  });

  // ── Apprendre en faisant : l'accompagnement et les visites guidées ──────
  //
  // L'avancée de l'accompagnement se lit dans ce qui est RETENU (migration
  // 088) : rien ne se compte ici, l'onglet s'ouvre sans attendre Frappe.
  const accompagnement = accompagnementPour(session)
    ? await Promise.all([parcoursDe(session), lireAvancee(session.tenantId, session.userId)])
        .then(([etapesAcc, { avancee, constatees }]) => {
          const ids = etapesAcc.map((e) => e.id);
          const { faites, total } = progression(ids, avancee, new Set(constatees));
          return { faites, total, etat: avancee.etat };
        })
        .catch(() => null)
    : null;
  const visites: VisiteDuCatalogue[] = VISITES.filter((v) => {
    const feature = FEATURE_BY_APP_ID[v.chemin.split("/")[1]];
    return !feature || planAllows(session.plan, feature);
  }).map((v) => ({
    id: v.id,
    titre: v.titre,
    logiciel: LOGICIEL_DE_LA_VISITE[v.chemin.split("/")[1]] ?? "Votre espace",
    bulles: v.etapes.length,
    invitation: v.invitation,
  }));

  const logiciels = available.filter((c) => c.track === "logiciel");
  const ia = available.filter((c) => c.track === "ia");

  const validees = available.filter((c) => etatDe(c, progress.get(c.id)).etat === "validee").length;
  const enCours = available.filter((c) => etatDe(c, progress.get(c.id)).etat === "en_cours");
  const heures = Math.round((available.reduce((n, c) => n + minutes(c), 0) / 60) * 10) / 10;
  const reprise = enCours[0] ?? available.find((c) => etatDe(c, progress.get(c.id)).etat === "a_commencer") ?? available[0];

  return (
    <div className="mx-auto max-w-5xl space-y-10">
      <PageHeader
        title="Formations"
        description="Se servir de vos logiciels, et tirer parti de l'IA sans lui faire dire n'importe quoi."
      />

      {/* ── Le bandeau : où j'en suis ─────────────────────────────────────── */}
      <section className="relative overflow-hidden rounded-3xl border border-line bg-surface p-6 shadow-xs sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-16 size-64 rounded-full bg-accent-soft opacity-70 blur-2xl" />
        <div className="relative grid gap-6 lg:grid-cols-[1fr_auto] lg:items-center">
          <div className="space-y-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/20 bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">
              <GraduationCap className="size-3.5" />
              Académie NØDE OS
            </span>
            <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {validees === 0
                ? "Commencez par ce que vous utilisez tous les jours"
                : validees === available.length
                  ? "Toutes les formations sont validées"
                  : `${validees} formation${validees > 1 ? "s" : ""} validée${validees > 1 ? "s" : ""} sur ${available.length}`}
            </h2>
            <p className="max-w-xl text-sm leading-relaxed text-ink-muted">
              {available.length} formation{available.length > 1 ? "s" : ""} ouverte{available.length > 1 ? "s" : ""} par votre forfait{" "}
              {planOf(session.plan).labelFr}
              {session.isManager ? " et votre rôle de dirigeant" : ""}, soit environ {String(heures).replace(".", ",")} h. Chaque cours mêle explications,
              exercices faits dans le vrai logiciel et vérifiés d&apos;un clic, et un examen ; votre avancement vous suit d&apos;un poste à l&apos;autre.
            </p>
            {reprise ? (
              <Link
                href={`/ia/cours/${reprise.id}`}
                className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-bold text-white shadow-xs transition-colors hover:bg-accent-hover"
              >
                <Play className="size-4 fill-current" />
                {enCours[0] ? `Reprendre « ${reprise.title} »` : `Commencer « ${reprise.title} »`}
              </Link>
            ) : null}
          </div>
          <dl className="grid grid-cols-3 gap-3 lg:w-80">
            {[
              ["Ouvertes", String(available.length)],
              ["Validées", String(validees)],
              ["Heures", String(heures).replace(".", ",")],
            ].map(([l, v]) => (
              <div key={l} className="rounded-2xl border border-line bg-canvas p-3 text-center">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{l}</dt>
                <dd className="mt-1 text-2xl font-semibold tabular-nums text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <ApprendreEnFaisant accompagnement={accompagnement} visites={visites} />

      {/* ── Vos logiciels ────────────────────────────────────────────────── */}
      {logiciels.length > 0 ? (
        <section className="space-y-4">
          <EnTete
            icone={<MonitorSmartphone className="size-4 text-accent" />}
            titre="Vos logiciels"
            texte="Un cours par logiciel, écran par écran. Dans l'ordre que vous voulez."
          />
          <div className="grid gap-3 sm:grid-cols-2">
            {logiciels.map((entry) => (
              <CarteCours key={entry.id} entry={entry} avancement={etatDe(entry, progress.get(entry.id))} />
            ))}
          </div>
        </section>
      ) : null}

      {/* ── Le parcours IA ───────────────────────────────────────────────── */}
      {ia.length > 0 ? (
        <section className="space-y-4">
          <EnTete
            icone={<Sparkles className="size-4 text-accent" />}
            titre="Intelligence artificielle — de la théorie à la pratique"
            texte="Dans cet ordre : comprendre, connaître le modèle que vous utilisez, demander, protéger, vérifier, appliquer à votre métier, automatiser."
          />
          <ol className="relative space-y-3 pl-9 sm:pl-11">
            <span aria-hidden className="absolute bottom-6 left-[15px] top-6 w-px bg-line-strong sm:left-[19px]" />
            {ia.map((entry, i) => (
              <EtapeParcours key={entry.id} entry={entry} numero={i + 1} avancement={etatDe(entry, progress.get(entry.id))} />
            ))}
          </ol>
          <p className="text-xs leading-relaxed text-ink-faint">
            Ce parcours est la mesure de « maîtrise de l&apos;IA » que le règlement européen sur l&apos;intelligence artificielle
            (art. 4) demande aux entreprises qui en mettent entre les mains de leur personnel : le dirigeant voit qui a suivi quoi,
            et les examens en gardent la trace.
          </p>
        </section>
      ) : null}

      {/* ── Ce qui n'est pas ouvert ──────────────────────────────────────── */}
      {locked.length > 0 ? (
        <section className="space-y-3">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Non incluses dans votre forfait</h3>
          <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
            {locked.map(({ entry, reason }) => (
              <div key={entry.id} className="flex items-start gap-3 px-5 py-3.5">
                <Lock className="mt-0.5 size-4 shrink-0 text-ink-faint" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink">{entry.title}</p>
                  <p className="text-xs text-ink-muted">
                    {reason === "role"
                      ? "Réservée au dirigeant de votre entreprise."
                      : `Demande le logiciel « ${entry.requiredFeature} », absent du forfait ${planOf(session.plan).labelFr}.`}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
