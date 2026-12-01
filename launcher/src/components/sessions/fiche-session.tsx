"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  BellRing,
  Check,
  CheckCircle2,
  CheckSquare,
  FileText,
  Mail,
  Printer,
  Loader2,
  Play,
  RefreshCw,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Section } from "@/components/erp/section";
import { Button } from "@/components/erp/button";
import { dureeLisible } from "@/components/sessions/enregistreur";
import { MODELES_SESSION, STATUTS_SESSION, type TypeSession } from "@/config/sessions";
import { toApiError, errorMessage } from "@/lib/api-errors";
import type { SessionIa } from "@/lib/sessions/depot";
import { propositionDEnvoi, propositionsDuRapport } from "@/lib/sessions/propositions";
import {
  formeDuChamp,
  instantLisible,
  nomDuLocuteur,
  rapportNomme,
  valeurLisible,
} from "@/lib/sessions/lecture";
import {
  verdictProposition,
  libelleProposition,
} from "@/lib/agents/proposition";

/**
 * Fiche d'une session : traitement, compte-rendu, transcription.
 *
 * ── Le traitement est lancé ICI ─────────────────────────────────────────────
 *
 * La route `/api/sessions/[id]/traiter` est synchrone et peut durer plusieurs
 * minutes. On l'appelle donc depuis un écran que l'utilisateur peut regarder,
 * avec un état visible — plutôt que depuis le formulaire de création, où il
 * serait resté devant un bouton figé sans savoir si quelque chose se passe.
 *
 * ── Pourquoi pas de sondage périodique ──────────────────────────────────────
 *
 * Le traitement est synchrone : la réponse arrive quand il est fini. Un sondage
 * n'apporterait rien, sauf des requêtes inutiles — et il masquerait le vrai
 * défaut du modèle synchrone (l'onglet fermé interrompt tout), au lieu de le
 * rendre visible et donc corrigeable par « Relancer ».
 */

const dateComplete = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "long",
  timeStyle: "short",
});

const TEINTES: Record<string, string> = {
  neutre: "bg-surface-2 text-ink-muted",
  encours: "bg-accent-soft text-accent",
  ok: "bg-[var(--color-ok)]/10 text-[var(--color-ok)]",
  alerte: "bg-danger-soft text-danger",
};

export function FicheSession({
  initiale,
  lecteur = null,
  ecransRetires = [],
  audioSrc,
}: {
  initiale: SessionIa;
  /** Qui lit la fiche : c'est lui qui signe un message ouvert depuis ici. */
  lecteur?: string | null;
  /** Les écrans retirés à cette personne : une suite qui y mène est grisée, et dit pourquoi. */
  ecransRetires?: readonly string[];
  /** L'adresse de l'enregistrement, quand ce n'est pas celle de la session (planche de charte). */
  audioSrc?: string;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [session, setSession] = useState(initiale);
  const [traitement, setTraitement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [onglet, setOnglet] = useState<"rapport" | "transcription">("rapport");
  const [confirmeSuppression, setConfirmeSuppression] = useState(false);
  const lance = useRef(false);
  const lecteurAudio = useRef<HTMLAudioElement | null>(null);

  // ── Écouter un passage ────────────────────────────────────────────────────
  //
  // Chaque extrait du compte-rendu porte l'instant où il a été dit — calculé
  // par nous depuis les segments, jamais rendu par le modèle. Jusqu'ici cet
  // instant était enregistré et ne servait à rien : la formation promettait
  // « cliquez, le passage s'affiche », et rien n'était cliquable. Une preuve
  // qu'on ne peut pas aller entendre n'est qu'une phrase en italique.
  //
  // ⚠️  L'enregistrement n'est pas préchargé (`preload="none"`) : sa durée
  //     n'est connue qu'une fois les premiers octets reçus. On attend donc
  //     cette lecture avant de se placer — poser l'instant plus tôt est ignoré
  //     par le navigateur, et la lecture repartirait du début.
  const ecouter = useCallback((ms: number) => {
    const a = lecteurAudio.current;
    if (!a) return;
    // Deux secondes avant : on entend la phrase arriver, pas son milieu.
    const instant = Math.max(0, ms / 1000 - 2);
    const partir = () => {
      a.currentTime = instant;
      void a.play().catch(() => undefined);
    };
    if (a.readyState >= 1) partir();
    else {
      a.addEventListener("loadedmetadata", partir, { once: true });
      // `play()` déclenche le chargement ; la lecture ne commence qu'après.
      void a.play().catch(() => undefined);
    }
    a.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);

  // En cours au sens du SERVEUR : vrai même si cet onglet vient d'être ouvert.
  const enCours =
    traitement || session.statut === "transcription" || session.statut === "analyse";

  const modele = MODELES_SESSION[session.type as TypeSession];
  const statut = STATUTS_SESSION[session.statut] ?? { libelle: session.statut, ton: "neutre" };

  const traiter = useCallback(async () => {
    setTraitement(true);
    setErreur(null);
    try {
      const res = await fetch(`/api/sessions/${session.id}/traiter`, { method: "POST" });
      if (!res.ok) throw await toApiError(res);
      const fraiche = await fetch(`/api/sessions/${session.id}`, { cache: "no-store" });
      if (fraiche.ok) {
        const { session: maj } = (await fraiche.json()) as { session: SessionIa };
        setSession(maj);
        setOnglet("rapport");
      }
    } catch (err) {
      setErreur(errorMessage(err));
      // On recharge quand même : la transcription a pu réussir avant que
      // l'analyse n'échoue, et elle est acquise.
      const fraiche = await fetch(`/api/sessions/${session.id}`, { cache: "no-store" });
      if (fraiche.ok) {
        const { session: maj } = (await fraiche.json()) as { session: SessionIa };
        setSession(maj);
      }
    } finally {
      setTraitement(false);
    }
  }, [session.id]);

  // ── Sondage pendant le traitement ────────────────────────────────────────
  //
  // Le traitement est synchrone dans une requête qui peut durer plusieurs
  // minutes, mais la BASE, elle, avance : le statut passe de « transcription »
  // à « analyse » puis « terminee ». Sans ce sondage, l'écran affichait
  // « Transcription en cours… » du début à la fin — y compris pendant
  // l'analyse — parce qu'il ne lisait que la réponse finale du POST.
  //
  // ⚠️  S'ARRÊTE sur un statut terminal et au démontage. Un sondage oublié sur
  //     une session en échec, c'est une requête toutes les cinq secondes,
  //     indéfiniment, sur des routes sans limitation de débit.
  useEffect(() => {
    // ⚠️  Le STATUT PERSISTÉ, pas le drapeau local. Branché sur `traitement`
    //     seul, le sondage ne démarrait pas quand l'utilisateur rouvrait
    //     l'onglet pendant le traitement — ce que la phrase « vous pouvez
    //     fermer cet onglet » l'invite pourtant à faire. Il voyait alors un
    //     écran figé, sans étapes, et un bouton actif proposant de relancer un
    //     traitement en cours.
    //
    //     C'est aussi la condition d'arrêt que le commentaire promettait sans
    //     l'appliquer : « terminee », « echec » et « brouillon » l'arrêtent.
    if (!enCours) return;
    let vivant = true;
    const minuteur = setInterval(async () => {
      try {
        const r = await fetch(`/api/sessions/${session.id}`, { cache: "no-store" });
        if (!r.ok || !vivant) return;
        const { session: maj } = (await r.json()) as { session: SessionIa };
        if (vivant) setSession(maj);
      } catch {
        // Une secousse réseau ne doit pas interrompre le sondage : le
        // traitement, lui, continue côté serveur.
      }
    }, 5000);
    return () => {
      vivant = false;
      clearInterval(minuteur);
    };
  }, [enCours, session.id]);

  // Lancement automatique à l'arrivée depuis le formulaire de création.
  // `lance` évite un second départ si React remonte le composant.
  useEffect(() => {
    if (params.get("traiter") !== "1" || lance.current) return;
    if (session.statut !== "transcription") return;
    lance.current = true;
    // ⚠️  RETIRER le paramètre TOUT DE SUITE. Il restait dans l'URL, et
    //     `lance` est un `useRef` : il repart à `false` au rechargement. Un
    //     simple F5 pendant la transcription — que le bandeau invite désormais
    //     à faire (« vous pouvez fermer cet onglet ») — relançait donc le
    //     traitement TOUT SEUL, et le débit d'analyse n'étant pas idempotent,
    //     le client payait 2 crédits de plus pour un seul compte-rendu.
    router.replace(`/sessions/${session.id}`, { scroll: false });
    // `traiter` déclenche un appel RÉSEAU, pas un calcul dérivable du rendu :
    // il n'existe pas d'autre moment que le montage pour enchaîner sur la
    // création de la session. La règle vise les états dérivés, pas ce cas.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void traiter();
  }, [params, router, session.id, session.statut, traiter]);

  const supprimer = useCallback(async () => {
    // Plus de `confirm()` natif : la confirmation est dans le langage du
    // produit, en pied de page, avec ce qui sera détruit écrit à côté.
    const res = await fetch(`/api/sessions/${session.id}`, { method: "DELETE" });
    if (res.ok) router.push("/sessions");
    else setErreur("Suppression impossible.");
  }, [router, session.id]);

  const aRapport = session.rapport !== null;
  const aTranscription = Boolean(session.transcription);
  const aAudio = Boolean(session.audioOctets);

  // Le compte-rendu, à envoyer : un brouillon dans la messagerie, composé des
  // lignes mêmes de cette page. Rien ne part — la personne relit et envoie.
  const envoi = propositionDEnvoi({
    type: session.type as TypeSession,
    rapport: session.rapport ?? null,
    titreSession: session.titre,
    dateSession: session.creeLe ? new Date(session.creeLe).toLocaleDateString("fr-FR") : null,
    locuteurs: session.locuteurs,
    lecteur,
  });
  const verdictEnvoi = envoi ? verdictProposition(envoi, ecransRetires) : null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link
        href="/sessions"
        className="inline-flex items-center gap-1.5 text-sm text-ink-muted transition-colors hover:text-ink"
      >
        <ArrowLeft className="size-4" />
        Sessions IA
      </Link>

      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-ink">
              {session.titre}
            </h1>
            <span
              className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${TEINTES[statut.ton]}`}
            >
              {statut.libelle}
            </span>
          </div>
          <p className="text-sm text-ink-muted">
            {modele?.libelleSingulier ?? session.type} ·{" "}
            {dateComplete.format(new Date(session.creeLe))}
            {session.dureeMs ? ` · ${dureeLisible(session.dureeMs)}` : ""}
            {session.auteur ? ` · ${session.auteur}` : ""}
          </p>
        </div>

        <div className="non-imprimable flex shrink-0 flex-wrap items-center gap-2">
          {verdictEnvoi?.ouvrable ? (
            <Button
              variant="secondary"
              onClick={() => router.push(verdictEnvoi.href)}
              icon={Mail}
            >
              Envoyer par e-mail
            </Button>
          ) : null}
          {aRapport ? (
            <Button
              variant="secondary"
              onClick={() => {
                // ⚠️  L'onglet est FORCÉ sur le rapport avant d'imprimer.
                //     Sinon `window.print()` sortait la transcription brute
                //     sous un pied de page certifiant « compte-rendu produit
                //     par NØDE OS » — un document qui ment sur sa nature.
                setOnglet("rapport");
                requestAnimationFrame(() => window.print());
              }}
              icon={Printer}
            >
              Exporter en PDF
            </Button>
          ) : null}
          {session.statut !== "brouillon" ? (
            <Button
              variant={aRapport ? "secondary" : "primary"}
              onClick={() => void traiter()}
              disabled={enCours}
              icon={aRapport ? RefreshCw : Sparkles}
            >
              {enCours
                ? "Traitement…"
                : aRapport
                  ? "Relancer l'analyse (2 crédits)"
                  : "Lancer l'analyse"}
            </Button>
          ) : null}
        </div>
      </header>

      {erreur ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-danger/25 bg-danger-soft px-4 py-3">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-danger" />
          <p className="text-sm leading-relaxed text-danger">{erreur}</p>
        </div>
      ) : null}

      {enCours ? <EtapesTraitement statut={session.statut} /> : null}

      {session.erreur && !enCours ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-danger/25 bg-danger-soft px-4 py-3">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-danger" />
          <p className="text-sm leading-relaxed text-danger">{session.erreur}</p>
        </div>
      ) : null}

      {session.audioOctets ? (
        <Section title="Enregistrement">
          <audio
            ref={lecteurAudio}
            controls
            preload="none"
            src={audioSrc ?? `/api/sessions/${session.id}/audio`}
            className="w-full"
          />
          <p className="mt-2 text-xs text-ink-faint">
            {(session.audioOctets / 1024 / 1024).toFixed(1)} Mo ·{" "}
            {session.audioMime ?? "audio"}
          </p>
        </Section>
      ) : null}

      {session.locuteurs.length > 0 ? (
        <NommerLocuteurs session={session} onChange={setSession} />
      ) : null}

      {(aRapport || aTranscription) && (
        <>
          <div className="flex gap-1 rounded-xl border border-line p-1">
            <button
              type="button"
              onClick={() => setOnglet("rapport")}
              className={`flex-1 rounded-[10px] px-3 py-2 text-sm font-medium transition-colors ${
                onglet === "rapport"
                  ? "bg-accent text-white shadow-xs"
                  : "text-ink-muted hover:bg-surface-2"
              }`}
            >
              Compte-rendu
            </button>
            <button
              type="button"
              onClick={() => setOnglet("transcription")}
              className={`flex-1 rounded-[10px] px-3 py-2 text-sm font-medium transition-colors ${
                onglet === "transcription"
                  ? "bg-accent text-white shadow-xs"
                  : "text-ink-muted hover:bg-surface-2"
              }`}
            >
              Transcription
            </button>
          </div>

          {onglet === "rapport" ? (
            aRapport ? (
              <Rapport
                session={session}
                lecteur={lecteur}
                ecransRetires={ecransRetires}
                ecouter={aAudio ? ecouter : undefined}
              />
            ) : (
              <p className="rounded-2xl border border-dashed border-line bg-surface px-6 py-10 text-center text-sm text-ink-muted">
                La transcription est faite. Lancez l&apos;analyse pour obtenir le
                compte-rendu.
              </p>
            )
          ) : (
            <Transcription session={session} ecouter={aAudio ? ecouter : undefined} />
          )}
        </>
      )}

      {session.statut === "brouillon" ? (
        <p className="rounded-2xl border border-dashed border-line bg-surface px-6 py-10 text-center text-sm text-ink-muted">
          Aucun enregistrement n&apos;a été reçu pour cette session.
        </p>
      ) : null}

      {/* ── Pied de document ──────────────────────────────────────────────
          Visible SEULEMENT à l'impression : à l'écran, l'en-tête porte déjà
          ces informations. Sur papier, un compte-rendu sans provenance est un
          document dont on ne sait plus ce qui l'a produit — et celui-ci a été
          rédigé par une machine à partir d'une transcription automatique. */}
      {aRapport ? (
        <div className="hidden print:block border-t border-line pt-3 text-[10px] leading-relaxed text-ink-muted">
          <p>
            Compte-rendu produit automatiquement par NØDE OS à partir de
            l&apos;enregistrement du{" "}
            {dateComplete.format(new Date(session.creeLe))}
            {session.langue ? ` (langue détectée : ${session.langue})` : ""}.
          </p>
          <p>
            Les extraits cités ont été retrouvés dans l&apos;enregistrement ; les
            passages signalés comme non retrouvés sont à vérifier à
            l&apos;écoute. Ce document n&apos;a pas valeur de procès-verbal.
          </p>
        </div>
      ) : null}

      {/* ── La suppression, en pied de page ───────────────────────────────
          Elle était dans l'en-tête, à côté de l'action principale, protégée
          par un seul `confirm()`. La charte du kit l'interdit : détruire un
          enregistrement irremplaçable ne doit pas être le geste le plus facile
          de la page. On dit aussi ce qui sera détruit — l'audio, la
          transcription et le compte-rendu — parce qu'un « Supprimer » sec ne
          laisse pas mesurer ce qu'on perd. */}
      <div className="non-imprimable">
      <Section
        title="Supprimer cette session"
        description="L'enregistrement, sa transcription et son compte-rendu seront effacés définitivement. Ils ne peuvent pas être reconstitués."
      >
        {confirmeSuppression ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="danger" onClick={() => void supprimer()} icon={Trash2}>
              Confirmer la suppression
            </Button>
            <Button variant="ghost" onClick={() => setConfirmeSuppression(false)}>
              Annuler
            </Button>
          </div>
        ) : (
          <Button variant="danger" onClick={() => setConfirmeSuppression(true)} icon={Trash2}>
            Supprimer
          </Button>
        )}
      </Section>
      </div>
    </div>
  );
}

/**
 * L'attente, rendue lisible.
 *
 * ── Pourquoi des étapes plutôt qu'une barre ─────────────────────────────────
 *
 * Aucune donnée d'avancement n'existe entre l'envoi à Voxtral et sa réponse :
 * c'est un aller-retour unique. Une barre qui se remplirait serait une
 * animation, pas une mesure — et elle se bloquerait à 90 % pendant des minutes,
 * ce qui détruit plus de confiance que son absence.
 *
 * Deux étapes cochées sur un FAIT — le statut réel en base, relu toutes les
 * cinq secondes — en disent davantage et ne mentent pas.
 *
 * ⚠️  La phrase de pied dit « vous pouvez fermer cet onglet », et c'est VRAI :
 *     la route n'observe jamais l'annulation de la requête (son paramètre est
 *     nommé `_request`), le traitement se poursuit et s'écrit en base. L'ancien
 *     texte disait le contraire et retenait les gens devant leur écran pour
 *     rien.
 */
function EtapesTraitement({ statut }: { statut: string }) {
  const etapes = [
    { cle: "transcription", libelle: "Transcription de l'enregistrement" },
    { cle: "analyse", libelle: "Rédaction du compte-rendu" },
  ];
  // « analyse » et « terminee » impliquent que la transcription est faite.
  const rang = statut === "transcription" ? 0 : 1;

  return (
    <div className="rounded-2xl border border-line bg-surface px-5 py-4">
      <ol className="space-y-2.5">
        {etapes.map((e, i) => {
          const faite = i < rang;
          const encours = i === rang;
          return (
            <li key={e.cle} className="flex items-center gap-3">
              {faite ? (
                <CheckCircle2 className="size-4 shrink-0 text-[var(--color-ok)]" />
              ) : encours ? (
                <Loader2 className="size-4 shrink-0 animate-spin text-accent" />
              ) : (
                <span className="size-4 shrink-0 rounded-full border border-line-strong" />
              )}
              <span
                className={
                  faite || encours
                    ? "text-sm text-ink"
                    : "text-sm text-ink-faint"
                }
              >
                {e.libelle}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-3 border-t border-line pt-3 text-xs text-ink-muted">
        Comptez environ une minute par quart d&apos;heure d&apos;enregistrement.
        Vous pouvez fermer cet onglet : le traitement se poursuit, et le
        compte-rendu vous attendra ici.
      </p>
    </div>
  );
}

/** Écouter le passage : l'instant, et le geste. Absent quand la session n'a pas d'enregistrement. */
type Ecoute = ((ms: number) => void) | undefined;

function BoutonEcoute({ ms, ecouter }: { ms: unknown; ecouter: Ecoute }) {
  if (!ecouter || typeof ms !== "number" || !Number.isFinite(ms)) return null;
  const instant = instantLisible(ms);
  return (
    <button
      type="button"
      onClick={() => ecouter(ms)}
      aria-label={`Écouter ce passage, à ${instant}`}
      title="Écouter ce passage"
      className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums text-accent transition-colors hover:bg-accent-soft"
    >
      <Play className="size-3" />
      {instant}
    </button>
  );
}

/** L'icône d'une suite : celle de l'écran où elle mène. */
const ICONES_DES_SUITES: Record<string, LucideIcon> = {
  "/gantt/taches/nouveau": CheckSquare,
  "/crm/relances/nouveau": BellRing,
  "/mail": Mail,
  "/erp/devis/nouveau": FileText,
  "/crm/pistes/nouveau": UserPlus,
};

/**
 * Ce que la séance permet d'OUVRIR ailleurs.
 *
 * ── Pourquoi en tête, et pas en pied ────────────────────────────────────────
 *
 * Un compte-rendu se lit une fois. Ce qu'on en fait — relancer, planifier — est
 * la seule chose qui compte huit jours plus tard. Placer les actions sous cinq
 * sections de texte revient à les enterrer.
 *
 * ── Pas seulement des tâches (05/10/2026) ───────────────────────────────────
 *
 * Tout partait au planning, et la seule autre proposition — la fiche d'une
 * société évoquée — visait un écran retiré : elle sortait grisée. Chaque suite
 * dit maintenant où elle mène, par son icône et par sa ligne : une tâche du
 * planning, une relance du CRM, un message à relire, un devis, une piste.
 *
 * ⚠️  LE BOUTON OUVRE, IL NE CRÉE PAS. `libelleProposition` impose « Ouvrir le
 *     formulaire prérempli » : rien n'est enregistré tant que la personne n'a
 *     pas relu et cliqué elle-même. Un compte-rendu dont on croit à tort que
 *     les actions sont parties est plus dangereux qu'un compte-rendu inerte —
 *     personne ne relance, et on le découvre trois semaines plus tard.
 */
function ActionsProposees({
  session,
  lecteur,
  ecransRetires,
}: {
  session: SessionIa;
  lecteur: string | null;
  ecransRetires: readonly string[];
}) {
  const router = useRouter();
  const actions = propositionsDuRapport({
    type: session.type as TypeSession,
    rapport: session.rapport ?? null,
    titreSession: session.titre,
    dateSession: session.creeLe
      ? new Date(session.creeLe).toLocaleDateString("fr-FR")
      : null,
    idSession: session.id,
    locuteurs: session.locuteurs,
    lecteur,
  });

  if (actions.length === 0) return null;

  return (
    <Section
      title="Suites à donner"
      description="Chaque suite ouvre le bon écran, déjà rempli de ce que la séance en a dit. Vous relisez et enregistrez vous-même : rien n'est créé ni envoyé automatiquement."
    >
      <ul className="space-y-2">
        {actions.map((a) => {
          const v = verdictProposition(a.proposition, ecransRetires);
          const Icone = ICONES_DES_SUITES[a.chemin] ?? CheckSquare;
          return (
            // ⚠️  En COLONNE sur un téléphone. Côte à côte, le bouton prenait sa
            //     largeur et l'intitulé se lisait un mot par ligne, sous le
            //     bouton qui le recouvrait (relevé à 375 px le 05/10/2026).
            <li
              key={`${a.champ}-${a.index}`}
              className="flex flex-col gap-3 rounded-xl border border-line bg-surface-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="flex min-w-0 flex-1 items-start gap-3">
                <Icone className="mt-0.5 size-4 shrink-0 text-ink-faint" aria-hidden />
                <span className="min-w-0">
                  <span className="block text-sm text-ink">{a.intitule}</span>
                  {/* Vers QUOI on va, et ce que la séance en a dit. Sans cela,
                      deux boutons identiques mènent à deux écrans différents
                      et on ne le découvre qu'après. */}
                  <span className="mt-0.5 block text-xs text-ink-muted">
                    <span className="font-medium text-ink">{a.cible}</span>
                    {a.precisions.map((p) => ` · ${p}`).join("")}
                  </span>
                </span>
              </span>
              {/* Sous l'intitulé, aligné sur lui — après l'icône — tant que la
                  ligne est en colonne. */}
              <div className="flex shrink-0 flex-col items-start gap-1 pl-7 sm:items-end sm:pl-0">
                <Button
                  variant="secondary"
                  onClick={() => {
                    if (v.ouvrable) router.push(v.href);
                  }}
                  disabled={!v.ouvrable}
                >
                  {libelleProposition(a.proposition)}
                </Button>
                {/* Le motif du refus, écrit. Un bouton gris sans explication
                    fait conclure que le logiciel ne marche pas. */}
                {v.ouvrable ? null : (
                  <span className="text-[11px] text-ink-muted">{v.motif}</span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/** Compte-rendu, rendu à partir des champs déclarés par le modèle. */
function Rapport({
  session,
  lecteur,
  ecransRetires,
  ecouter,
}: {
  session: SessionIa;
  lecteur: string | null;
  ecransRetires: readonly string[];
  ecouter: Ecoute;
}) {
  const modele = MODELES_SESSION[session.type as TypeSession];
  // Les intervenants sous leur NOM, posé à l'affichage : nommer quelqu'un après
  // l'analyse n'oblige plus à la relancer (voir `lecture.ts`).
  const rapport = rapportNomme(session.rapport ?? {}, session.locuteurs);
  const douteux = Array.isArray(rapport.montants_a_verifier)
    ? (rapport.montants_a_verifier as unknown[]).filter((v): v is string => typeof v === "string")
    : [];
  // La réserve sur les montants se lit sous le PREMIER texte : c'est le résumé
  // qui les porte, et c'est lui qu'on recopie dans un message.
  const premierTexte = modele.champs.find((c) => c.forme === "texte" && rapport[c.cle]);

  return (
    <div className="space-y-4">
      {rapport.analyse_partielle === true ? (
        <p className="flex items-start gap-2.5 rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm leading-relaxed text-ink">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
          Séance très longue : seule la première partie de l&apos;enregistrement a
          été analysée. La fin figure dans la transcription, pas dans ce
          compte-rendu.
        </p>
      ) : null}
      {/* Sans résumé pour la porter, la réserve sur les montants se dit ici :
          elle ne dépend pas de la présence d'un texte. */}
      {!premierTexte && douteux.length > 0 ? (
        <p className="flex items-start gap-2.5 rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm leading-relaxed text-ink">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
          {douteux.length > 1 ? "Chiffres" : "Chiffre"} à vérifier à l&apos;écoute :{" "}
          {douteux.join(", ")}.
        </p>
      ) : null}
      <ActionsProposees session={session} lecteur={lecteur} ecransRetires={ecransRetires} />
      {modele.champs.map((champ) => {
        const valeur = rapport[champ.cle];
        const forme = formeDuChamp(champ, valeur);

        if (forme === "texte") {
          const texte = typeof valeur === "string" ? valeur : "";
          if (!texte) return null;
          return (
            <Section key={champ.cle} title={champ.libelle}>
              <p className="whitespace-pre-line text-sm leading-relaxed text-ink">
                {texte}
              </p>
              {/* Un montant que la transcription ne porte pas est DIT. Il a
                  peut-être été prononcé d'une façon que la recherche ne
                  reconnaît pas — c'est à l'écoute que cela se tranche, pas ici. */}
              {champ === premierTexte && douteux.length > 0 ? (
                <p className="mt-3 text-xs leading-relaxed text-[var(--color-warn)]">
                  {douteux.length > 1 ? "Chiffres" : "Chiffre"} à vérifier à
                  l&apos;écoute : {douteux.join(", ")} —{" "}
                  {douteux.length > 1 ? "ils n'ont pas été retrouvés tels quels" : "il n'a pas été retrouvé tel quel"}{" "}
                  dans la transcription.
                </p>
              ) : null}
            </Section>
          );
        }

        if (forme === "liste") {
          const items = Array.isArray(valeur) ? (valeur as string[]) : [];
          if (items.length === 0) return null;
          return (
            <Section key={champ.cle} title={champ.libelle}>
              <ul className="space-y-1.5">
                {items.map((item, i) => (
                  <li key={i} className="flex gap-2 text-sm leading-relaxed text-ink">
                    <Check className="mt-0.5 size-3.5 shrink-0 text-ink-faint" />
                    {item}
                  </li>
                ))}
              </ul>
            </Section>
          );
        }

        const blocs = Array.isArray(valeur)
          ? (valeur as Record<string, unknown>[])
          : [];
        if (blocs.length === 0) return null;
        // Les colonnes MASQUÉES servent au pont vers les autres logiciels
        // (l'échéance datée, le brouillon d'un message), pas au tableau — où
        // elles feraient doublon avec ce qui a été réellement prononcé.
        const colonnes = (champ.colonnes ?? []).filter((c) => !c.masquee);

        // ── Un sujet et sa synthèse : du texte, pas un tableau ─────────────
        //
        // Une synthèse fait trois à cinq phrases. Dans une cellule, elle se
        // lirait en colonne étroite à côté d'un titre de quatre mots ; ici le
        // titre coiffe son paragraphe, et l'instant ramène au passage.
        if (champ.preuve === "repere") {
          const [titre, ...corps] = colonnes;
          return (
            <Section key={champ.cle} title={champ.libelle}>
              <ol className="space-y-5">
                {blocs.map((bloc, i) => (
                  <li key={i}>
                    <div className="flex items-baseline justify-between gap-3">
                      <h3 className="text-sm font-semibold text-ink">
                        {String(bloc[titre?.cle ?? ""] ?? "")}
                      </h3>
                      <BoutonEcoute ms={bloc.debut_ms} ecouter={ecouter} />
                    </div>
                    {corps.map((c) =>
                      typeof bloc[c.cle] === "string" && bloc[c.cle] ? (
                        <p key={c.cle} className="mt-1 whitespace-pre-line text-sm leading-relaxed text-ink">
                          {String(bloc[c.cle])}
                        </p>
                      ) : null,
                    )}
                  </li>
                ))}
              </ol>
            </Section>
          );
        }

        return (
          <Section key={champ.cle} title={champ.libelle} flush>
            {/* Défilement horizontal PROPRE au tableau : sans ce conteneur, une
                colonne large ferait défiler la page entière sur mobile. */}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line">
                    {colonnes.map((c) => (
                      <th
                        key={c.cle}
                        className="whitespace-nowrap px-4 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-ink-faint"
                      >
                        {c.libelle}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {blocs.map((bloc, i) => {
                    const citation = String(bloc.citation ?? "").trim();
                    const qui = String(bloc.qui ?? "").trim();
                    const absente = bloc.citation_absente === true;
                    return (
                      <tr key={i}>
                        {colonnes.map((c, j) => {
                          const lisible = valeurLisible(c, bloc[c.cle]);
                          return (
                          <td
                            key={c.cle}
                            // La première colonne porte la phrase : sans largeur
                            // plancher, quatre colonnes sur un téléphone la
                            // réduisent à deux mots par ligne. Le tableau défile
                            // alors dans son cadre, la page ne bouge pas.
                            className={`px-4 py-2.5 align-top leading-relaxed text-ink ${j === 0 ? "min-w-[15rem]" : ""}`}
                          >
                            {/* Une valeur fermée — le type d'une action — se
                                lit comme une étiquette, pas comme du texte. */}
                            {c.libelles && lisible ? (
                              <span className="whitespace-nowrap rounded-md bg-surface-2 px-1.5 py-0.5 text-xs font-medium text-ink-muted">
                                {lisible}
                              </span>
                            ) : (
                              lisible || "—"
                            )}
                            {/* ── La preuve, sous la première colonne ──────
                                Une décision nue est une phrase qu'il faut
                                croire sur parole. Les mots exacts, VÉRIFIÉS
                                dans la transcription, la rendent contrôlable
                                six mois plus tard — et l'instant permet
                                d'aller les ENTENDRE. */}
                            {j === 0 && citation ? (
                              <span className="mt-1 block text-xs italic text-ink-muted">
                                « {citation} »{qui ? ` — ${qui}` : ""}
                                {/* L'attribution corrigée, DITE. Le modèle
                                    avait nommé quelqu'un d'autre ; les mots
                                    appartiennent à ce tour de parole-ci. Le
                                    taire donnerait à une correction l'apparence
                                    d'une lecture. */}
                                {bloc.qui_corrige === true ? (
                                  <span className="not-italic text-ink-faint">
                                    {" "}(attribution corrigée d&apos;après l&apos;enregistrement)
                                  </span>
                                ) : null}{" "}
                                <span className="not-italic">
                                  <BoutonEcoute ms={bloc.debut_ms} ecouter={ecouter} />
                                </span>
                              </span>
                            ) : null}
                            {/* Une coordonnée écartée est DITE. La taire
                                laisserait croire qu'elle n'a pas été donnée,
                                alors qu'elle l'a peut-être été — mal
                                transcrite. L'utilisateur sait alors qu'il doit
                                réécouter. */}
                            {(c.cle === "telephone" || c.cle === "courriel") &&
                            bloc[`${c.cle}_absent`] === true ? (
                              <span className="mt-1 block text-xs text-[var(--color-warn)]">
                                Donnée mal transcrite : à reprendre à
                                l&apos;écoute.
                              </span>
                            ) : null}
                            {j === 0 && absente ? (
                              <span className="mt-1 block text-xs text-[var(--color-warn)]">
                                Les mots cités n&apos;ont pas été retrouvés dans
                                l&apos;enregistrement : à vérifier à l&apos;écoute.
                              </span>
                            ) : null}
                          </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Section>
        );
      })}
    </div>
  );
}

/** Transcription, tour de parole par tour de parole. */
function Transcription({ session, ecouter }: { session: SessionIa; ecouter: Ecoute }) {
  if (session.segments.length === 0) {
    return (
      <Section title="Transcription">
        <p className="whitespace-pre-line text-sm leading-relaxed text-ink">
          {session.transcription}
        </p>
      </Section>
    );
  }

  return (
    <Section
      title="Transcription"
      description={
        ecouter
          ? "Horodatée, par tour de parole. Un instant cliqué lance l'écoute à cet endroit."
          : "Horodatée, par tour de parole."
      }
    >
      <div className="space-y-3">
        {session.segments.map((s, i) => (
          <div key={i} className="flex gap-3">
            <span className="w-16 shrink-0 pt-0.5 text-xs tabular-nums text-ink-faint">
              {ecouter ? <BoutonEcoute ms={s.debutMs} ecouter={ecouter} /> : dureeLisible(s.debutMs)}
            </span>
            <div className="min-w-0">
              {s.locuteur ? (
                <p className="text-xs font-medium text-accent">
                  {nomDuLocuteur(s.locuteur, session.locuteurs)}
                </p>
              ) : null}
              <p className="text-sm leading-relaxed text-ink">{s.texte}</p>
            </div>
          </div>
        ))}
      </div>
    </Section>
  );
}

/** Les noms que l'analyse a proposés pour les voix anonymes — relus sans rien supposer de leur forme. */
function nomsProposesDe(rapport: SessionIa["rapport"]): { locuteur: string; nom: string; citation: string }[] {
  const brut = rapport?.noms_proposes;
  if (!Array.isArray(brut)) return [];
  return brut.flatMap((p) => {
    if (!p || typeof p !== "object") return [];
    const { locuteur, nom, citation } = p as Record<string, unknown>;
    return typeof locuteur === "string" && typeof nom === "string" && nom.trim()
      ? [{ locuteur, nom: nom.trim(), citation: typeof citation === "string" ? citation : "" }]
      : [];
  });
}

/** Attribution d'un nom aux locuteurs détectés. */
function NommerLocuteurs({
  session,
  onChange,
}: {
  session: SessionIa;
  onChange: (s: SessionIa) => void;
}) {
  const [noms, setNoms] = useState<Record<string, string>>(() =>
    Object.fromEntries(session.locuteurs.map((l) => [l.id, l.nom ?? ""])),
  );
  const [enregistrement, setEnregistrement] = useState(false);
  const [succes, setSucces] = useState(false);
  const proposes = nomsProposesDe(session.rapport);

  const enregistrer = useCallback(async () => {
    setEnregistrement(true);
    setSucces(false);
    try {
      const res = await fetch(`/api/sessions/${session.id}/locuteurs`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ noms }),
      });
      if (res.ok) {
        const { session: maj } = (await res.json()) as { session: SessionIa };
        onChange(maj);
        setSucces(true);
      }
    } finally {
      setEnregistrement(false);
    }
  }, [noms, onChange, session.id]);

  return (
    <Section
      title="Participants"
      description="Nommez les intervenants : leurs noms s'affichent tout de suite dans le compte-rendu et la transcription, sans relancer l'analyse."
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {session.locuteurs.map((l) => {
          const propose = proposes.find((p) => p.locuteur === l.id);
          return (
            <div key={l.id} className="space-y-1.5">
              <label className="block space-y-1.5">
                <span className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
                  <Users className="size-3.5 text-ink-faint" />
                  {/* Le même mot que le compte-rendu emploie tant que la voix
                      n'est pas nommée : « Intervenant 2 » ici, « Intervenant 2 » là. */}
                  {nomDuLocuteur(l.id)}
                  <span className="text-xs font-normal text-ink-faint">
                    · {dureeLisible(l.tempsMs)} de parole
                  </span>
                </span>
                <input
                  value={noms[l.id] ?? ""}
                  placeholder="Nom de la personne"
                  maxLength={80}
                  onChange={(e) => {
                    setSucces(false);
                    setNoms((p) => ({ ...p, [l.id]: e.target.value }));
                  }}
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-[13px] text-ink transition-colors placeholder:text-ink-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
                />
              </label>
              {/* ── Le nom que la séance laisse entendre ─────────────────────
                  UNE PROPOSITION : les mots sont montrés, et rien n'est rempli
                  sans un geste. Une voix mal nommée attribuerait tout ce
                  qu'elle a dit à quelqu'un d'autre — c'est à la personne, qui
                  était dans la pièce, d'en décider. */}
              {propose && !(noms[l.id] ?? "").trim() ? (
                <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs leading-relaxed text-ink-muted">
                  <span>
                    Peut-être « {propose.nom} » — on entend « {propose.citation} ».
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSucces(false);
                      setNoms((p) => ({ ...p, [l.id]: propose.nom }));
                    }}
                    className="font-medium text-accent transition-colors hover:underline"
                  >
                    Utiliser ce nom
                  </button>
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex items-center justify-end gap-2">
        {succes ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-ok)]">
            <Check className="size-3.5" />
            Enregistré
          </span>
        ) : null}
        <Button onClick={() => void enregistrer()} disabled={enregistrement} icon={Play}>
          {enregistrement ? "Enregistrement…" : "Enregistrer les noms"}
        </Button>
      </div>
    </Section>
  );
}
