"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, AlertTriangle, ArrowRight, Circle } from "lucide-react";

import { BoutonGoogle } from "@/components/auth/bouton-google";
import { BoutonMicrosoft } from "@/components/auth/bouton-microsoft";
import { PLANS } from "@/config/plans";
import { OFFRE_ESSENTIEL } from "@/lib/billing/grille";

/**
 * Écran final de l'onboarding — avancement RÉEL du provisionnement.
 *
 * ── Ce qu'il remplace ────────────────────────────────────────────────────────
 *
 * Le tunnel se terminait par `router.push("/apps")`. Comme l'inscription ne
 * délivre pas de session — c'est Frappe qui émet le cookie, et le compte n'y
 * existe pas encore — l'utilisateur atterrissait sur l'écran de connexion, sans
 * un mot, juste après avoir créé son espace.
 *
 * ── Pourquoi une progression réelle, et non une animation ────────────────────
 *
 * Chaque étape affichée correspond à une ligne effectivement écrite : la société
 * dans ERPNext, le compte Frappe, les logiciels retenus, les invitations. Rien
 * n'est simulé. Une barre de progression décorative aurait affiché « terminé »
 * pendant que la file de synchronisation échouait — c'est exactement le défaut
 * d'origine, où « Compte créé et logiciels configurés avec succès ! » s'affichait
 * alors que 100 % des synchronisations échouaient.
 *
 * L'écran interroge `/api/onboarding/status` avec le jeton opaque renvoyé par
 * l'inscription : à ce stade il n'y a pas de session sur laquelle s'appuyer.
 *
 * ── La barre de progression : elle avance toujours, elle ne ment jamais ─────
 *
 * Les étapes seules ne bougent que toutes les dix ou vingt secondes : entre
 * deux, l'écran semble figé et le client s'en va. La barre comble cet
 * intervalle en avançant avec le temps écoulé, sur une durée typique mesurée.
 *
 * ⚠️  ELLE PLAFONNE À 92 % TANT QUE LE SERVEUR N'A PAS DIT « PRÊT ». Les 100 %
 *     ne s'affichent que sur `ready`, jamais sur une estimation. C'est la même
 *     leçon que ci-dessus : l'ancien écran annonçait « Compte créé et logiciels
 *     configurés avec succès ! » pendant que 100 % des synchronisations
 *     échouaient. Une barre qui rassure est utile ; une barre qui conclut à
 *     la place du serveur est un mensonge, et il se paie au premier incident.
 */

interface Step {
  key: string;
  label: string;
  status: "done" | "pending" | "failed";
  detail?: string;
}

interface StatusPayload {
  ready: boolean;
  failed: boolean;
  failureHint?: string;
  steps: Step[];
  tenant: {
    name: string;
    planLabel: string;
    credits: number;
    maxSeats: number;
    /** Sous-domaine dédié de l'entreprise, `null` tant qu'il n'est pas créé. */
    site: string | null;
    /** Adresse de connexion à cet espace. */
    url: string | null;
  };
  modules: string[];
  invitations: Array<{ email: string; accepted: boolean }>;
}

/** Intervalle d'interrogation. Le provisionnement prend quelques secondes. */
const POLL_MS = 2_000;
/**
 * Au-delà, on cesse d'interroger.
 *
 * Sans plafond, un onglet laissé ouvert interrogerait le serveur indéfiniment.
 * Deux minutes couvrent très largement un provisionnement normal ; au-delà, le
 * worker de retry prend le relais en arrière-plan et l'utilisateur peut fermer
 * la page sans rien perdre.
 */
const MAX_POLL_MS = 120_000;

/**
 * Durée typique d'un provisionnement, mesurée sur l'instance : environ 40 s
 * avec ERPNext, une quinzaine sans. La barre s'en sert pour avancer entre deux
 * étapes ; elle ne conclut pas pour autant — voir le plafond ci-dessous.
 */
const DUREE_TYPIQUE_MS = 40_000;

/** Plafond tant que le serveur n'a pas confirmé. Les 100 % appartiennent au serveur. */
const PLAFOND_ESTIME = 0.92;

/** Cadence de l'animation : assez fine pour que l'œil voie un mouvement continu. */
const TIC_MS = 250;

const MODULE_LABELS: Record<string, string> = {
  crm: "CRM Commercial",
  erp: "ERP & Stocks",
  rh: "RH & Paie",
  gantt: "Gantt Planning",
  mail: "NØDE Mail IA",
  conversation: "Conversation IA",
  sessions: "Sessions IA",
  marketseek: "NØDE MarketSeek",
  autopilot: "NØDE Autopilot",
  growth: "NØDE Growth Engine",
};

function StepRow({ step }: { step: Step }) {
  const icon =
    step.status === "done" ? (
      <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
    ) : step.status === "failed" ? (
      <AlertTriangle className="size-4 shrink-0 text-amber-600" />
    ) : (
      <Loader2 className="size-4 shrink-0 animate-spin text-ink-faint" />
    );

  return (
    <li className="flex items-start gap-3 py-2">
      <span className="mt-0.5">{icon}</span>
      <span className="flex-1">
        <span
          className={
            step.status === "done"
              ? "text-sm font-medium text-ink"
              : "text-sm text-ink-muted"
          }
        >
          {step.label}
        </span>
        {step.detail ? (
          <span className="block text-xs text-ink-faint">{step.detail}</span>
        ) : null}
      </span>
    </li>
  );
}

export function OnboardingProgress({
  token,
  companyName,
  planLabel,
  creditsBalance,
  invitationsSkipped,
  paymentRequired,
  entreePar = null,
}: {
  token: string;
  companyName: string;
  planLabel?: string;
  creditsBalance?: number;
  /** Adresses écartées faute de sièges disponibles sur le forfait. */
  invitationsSkipped?: string[];
  /** Vrai si l'espace attend son premier paiement pour s'ouvrir (tout nouvel espace, depuis le 16/10/2026). */
  paymentRequired?: boolean;
  /**
   * Le fournisseur par lequel la personne s'est inscrite SANS mot de passe.
   *
   * Elle n'a alors qu'une façon d'entrer, et « Se connecter » l'emmènerait
   * devant un champ de mot de passe qu'elle n'a jamais composé : on lui tend
   * le bouton de son fournisseur. Il part d'ICI, l'adresse principale — c'est
   * là que le fournisseur revient, et un ticket l'emmène dans son espace.
   */
  entreePar?: "google" | "microsoft" | null;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  /** 0 à 1. Ne recule jamais : une barre qui revient en arrière inquiète. */
  const [avancement, setAvancement] = useState(0.04);
  // ⚠️  `useRef(Date.now())` LISAIT L'HORLOGE PENDANT LE RENDU. Un rendu doit
  //     être pur : le compilateur React le refuse, et la valeur aurait de toute
  //     façon été celle du premier rendu, pas celle du début réel de l'attente.
  //     L'horodatage est donc posé dans l'effet, quand l'interrogation commence.
  const startedAt = useRef<number | null>(null);

  useEffect(() => {
    startedAt.current = Date.now();
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    async function poll() {
      try {
        const res = await fetch(
          `/api/onboarding/status?token=${encodeURIComponent(token)}`,
          { cache: "no-store" },
        );
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as StatusPayload;
        if (cancelled) return;

        setStatus(data);

        // On cesse d'interroger dès que c'est prêt ou définitivement en échec :
        // continuer n'apprendrait plus rien.
        if (data.ready || data.failed) return;
      } catch {
        // Erreur passagère : on retentera au prochain tour plutôt que
        // d'afficher une panne à l'utilisateur.
      }

      if (cancelled) return;
      if (Date.now() - (startedAt.current ?? Date.now()) > MAX_POLL_MS) {
        setTimedOut(true);
        return;
      }
      timer = setTimeout(poll, POLL_MS);
    }

    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [token]);

  const ready = status?.ready ?? false;
  const failed = status?.failed ?? false;

  // ── La barre ──────────────────────────────────────────────────────────────
  //
  // Deux sources : les étapes réellement franchies, et le temps écoulé. On
  // retient la plus avancée — le temps fait patienter quand les étapes se
  // taisent, les étapes reprennent la main dès qu'elles avancent plus vite.
  const etapesFaites = status?.steps.filter((e) => e.status === "done").length ?? 0;
  const etapesTotal = status?.steps.length ?? 4;

  useEffect(() => {
    // Rien à animer une fois conclu : les 100 % ne sont pas stockés, ils se
    // DÉDUISENT de `ready` au rendu (`affiche` ci-dessous). Les poser dans
    // l'état demanderait un `setState` dans l'effet, que le compilateur React
    // refuse à juste titre — et la vérité vivrait alors à deux endroits.
    if (failed || ready) return;
    const minuteur = setInterval(() => {
      const debut = startedAt.current ?? Date.now();
      const parTemps = Math.min(1, (Date.now() - debut) / DUREE_TYPIQUE_MS);
      const parEtapes = etapesTotal > 0 ? etapesFaites / etapesTotal : 0;
      const cible = Math.min(PLAFOND_ESTIME, Math.max(parEtapes, parTemps * PLAFOND_ESTIME));
      // On s'approche de la cible sans jamais reculer : le mouvement reste
      // visible même quand la cible n'a pas bougé.
      setAvancement((v) => (cible > v ? v + (cible - v) * 0.25 : v));
    }, TIC_MS);
    return () => clearInterval(minuteur);
  }, [ready, failed, etapesFaites, etapesTotal]);

  /** Ce que la barre montre : l'estimation, ou 100 % quand le serveur a conclu. */
  const affiche = ready ? 1 : avancement;

  /** L'étape en cours, pour dire ce qui se passe MAINTENANT. */
  const etapeCourante = status?.steps.find((e) => e.status === "pending");
  const steps = status?.steps ?? [
    { key: "workspace", label: "Espace de travail créé", status: "done" as const, detail: companyName },
    { key: "company", label: "Société créée dans l'ERP", status: "pending" as const },
    { key: "account", label: "Accès aux logiciels activés", status: "pending" as const },
    { key: "modules", label: "Logiciels configurés", status: "pending" as const },
  ];

  return (
    <div className="mx-auto w-full max-w-xl">
      <div className="rounded-2xl border border-line bg-surface p-8 shadow-xs">
        <div className="text-center">
          <div
            className={`mx-auto grid size-14 place-items-center rounded-2xl ${
              ready
                ? "bg-emerald-50 text-emerald-600"
                : failed
                  ? "bg-amber-50 text-amber-600"
                  : "bg-surface-2 text-ink-muted"
            }`}
          >
            {ready ? (
              <CheckCircle2 className="size-7" />
            ) : failed ? (
              <AlertTriangle className="size-7" />
            ) : (
              <Loader2 className="size-7 animate-spin" />
            )}
          </div>

          <h2 className="mt-5 text-xl font-bold tracking-tight text-ink">
            {ready
              ? "Votre espace est prêt"
              : failed
                ? "Configuration incomplète"
                : "Configuration de vos logiciels…"}
          </h2>

          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-ink-muted">
            {ready
              ? `${status?.tenant.name ?? companyName} est configurée. Vous pouvez vous connecter.`
              : failed
                ? status?.failureHint
                : etapeCourante
                  ? `${etapeCourante.label}… Restez sur cette page, cela prend moins d'une minute.`
                  : "Nous créons votre société et activons vos accès. Cela prend moins d'une minute."}
          </p>
        </div>

        {/* ── La barre ──────────────────────────────────────────────────────
            Elle avance en continu pour que l'attente ne ressemble pas à une
            panne. Elle ne dépasse pas 92 % tant que le serveur n'a pas
            confirmé : les 100 % lui appartiennent. */}
        {!failed ? (
          <div className="mt-6 space-y-1.5">
            <div className="h-2 overflow-hidden rounded-full bg-surface-2">
              <div
                className={`h-full rounded-full transition-all duration-300 ease-out ${
                  ready ? "bg-emerald-500" : "bg-accent"
                }`}
                style={{ width: `${Math.round(affiche * 100)}%` }}
                role="progressbar"
                aria-valuenow={Math.round(affiche * 100)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Préparation de votre espace"
              />
            </div>
            <p className="text-right text-[11px] tabular-nums text-ink-faint">
              {ready ? "Terminé" : `${Math.round(affiche * 100)} %`}
            </p>
          </div>
        ) : null}

        {/* Étapes réelles, pas une animation. */}
        <ul className="mt-6 divide-y divide-line rounded-xl border border-line bg-surface-2 px-4 py-2">
          {steps.map((step) => (
            <StepRow key={step.key} step={step} />
          ))}
        </ul>

        {status ? (
          <dl className="mt-4 space-y-2 rounded-xl border border-line bg-surface-2 p-4 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-ink-muted">Forfait de démarrage</dt>
              <dd className="font-medium text-ink">
                {status.tenant.planLabel ?? planLabel}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-ink-muted">Crédits IA inclus</dt>
              <dd className="font-medium tabular-nums text-ink">
                {new Intl.NumberFormat("fr-FR").format(
                  status.tenant.credits ?? creditsBalance ?? 0,
                )}
              </dd>
            </div>
            {status.modules.length > 0 ? (
              <div className="flex items-start justify-between gap-4">
                <dt className="shrink-0 text-ink-muted">Logiciels activés</dt>
                <dd className="text-right font-medium text-ink">
                  {status.modules.map((m) => MODULE_LABELS[m] ?? m).join(", ")}
                </dd>
              </div>
            ) : null}
            {status.invitations.length > 0 ? (
              <div className="flex items-start justify-between gap-4">
                <dt className="shrink-0 text-ink-muted">Invitations</dt>
                <dd className="text-right font-medium text-ink">
                  {status.invitations.length} collaborateur(s)
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}

        {/* ── Le paiement ouvre l'espace (16/10/2026) ──────────────────────────
            Dit avant qu'il n'entre : sinon il découvrirait un écran de paiement
            là où il attendait ses logiciels, et croirait à une erreur. */}
        {paymentRequired ? (
          <p className="mt-4 rounded-lg border border-line bg-surface-2 px-3.5 py-2.5 text-xs leading-relaxed text-ink-muted">
            {`En entrant, vous choisirez votre forfait — ${PLANS.essentiel.labelFr} : `}
            <strong className="text-ink">{`${OFFRE_ESSENTIEL.premierMois} le premier mois`}</strong>
            {`, puis ${OFFRE_ESSENTIEL.parMois} par mois. Vos logiciels et vos crédits s'ouvrent dès le paiement confirmé, sans autre réglage.`}
          </p>
        ) : null}

        {/* Les invitations écartées sont dites explicitement : les taire ferait
            croire que tout le monde a été invité. */}
        {invitationsSkipped && invitationsSkipped.length > 0 ? (
          <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900">
            {invitationsSkipped.length}{" "}adresse(s) n&apos;ont pas été invitées : le
            forfait de démarrage est limité en nombre d&apos;utilisateurs. Vous
            pourrez les inviter après avoir fait évoluer votre abonnement.
          </p>
        ) : null}

        {timedOut && !ready && !failed ? (
          <p className="mt-4 rounded-lg border border-line bg-surface-2 px-3.5 py-2.5 text-xs leading-relaxed text-ink-muted">
            La configuration prend plus de temps que prévu. Elle se poursuit en
            arrière-plan — vous pouvez fermer cette page et vous connecter dans
            quelques minutes.
          </p>
        ) : null}

        {/*
          L'adresse de l'entreprise, montrée dès qu'elle existe.

          Ce n'est pas décoratif : la session Frappe est liée au site, donc au
          sous-domaine. Se connecter depuis l'adresse racine renvoie ici de
          toute façon — autant que l'utilisateur reparte avec la bonne adresse,
          et la mette en favori.
        */}
        {status?.tenant.site ? (
          <div className="mt-6 rounded-lg border border-line bg-surface-2 px-4 py-3 text-left">
            <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
              L&apos;adresse de votre espace
            </p>
            {/* Police de la page, pas `font-mono` : simple précaution, voir la
                note de l'aperçu dans `inscription.tsx` (24/09/2026). */}
            <p className="mt-1 break-all text-sm font-medium tabular-nums text-ink">
              {status.tenant.site}
            </p>
          </div>
        ) : null}

        {entreePar ? (
          // Grisé tant que les accès ne sont pas activés : avant, le
          // fournisseur reconnaîtrait la personne et l'espace refuserait de
          // s'ouvrir — un échec qui ressemble à une panne.
          <div className="mt-6">
            {entreePar === "google" ? (
              <BoutonGoogle action="connexion" libelle="Entrer avec Google" desactive={!ready} />
            ) : (
              <BoutonMicrosoft action="connexion" libelle="Entrer avec Microsoft" desactive={!ready} />
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              // Vers le sous-domaine de l'entreprise quand il existe : c'est le
              // seul hôte où sa session pourra être ouverte.
              if (status?.tenant.url) {
                window.location.assign(status.tenant.url);
                return;
              }
              router.push("/login?from=/apps");
            }}
            className={`mt-6 inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${
              ready
                ? "bg-accent text-accent-ink hover:bg-accent-hover"
                : "border border-line bg-surface font-medium text-ink hover:border-line-strong hover:bg-surface-2"
            }`}
          >
            {ready ? "Se connecter" : "Essayer de me connecter"}
            <ArrowRight className="size-4" />
          </button>
        )}

        {!ready ? (
          <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-ink-faint">
            <Circle className="size-2 fill-current" />
            La connexion ne fonctionnera qu&apos;une fois vos accès activés.
          </p>
        ) : null}
      </div>
    </div>
  );
}
