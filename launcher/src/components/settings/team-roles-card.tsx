"use client";

import { Avatar } from "@/components/ui/avatar";
import { adressePhoto } from "@/lib/compte/photo";
import { initiales } from "@/lib/compte/profil";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Users,
  Shield,
  Loader2,
  Mail,
  Copy,
  Check,
  Trash2,
  Clock,
  Send,
  ArrowUpRight,
  KeyRound,
  UserMinus,
  RotateCcw,
  AlertCircle,
  UserPlus,
  X,
} from "lucide-react";
import { ApiError, toApiError, errorMessage } from "@/lib/api-errors";
import type { TeamOverview } from "@/lib/tenancy/team";
import { copierTexte } from "@/lib/navigateur";
import type { TrancheAffichee } from "@/config/plans";
import { eurosDe, grilleEnPhrase } from "@/lib/billing/grille";
import { PORTEE_DES_ROLES } from "@/lib/crm/commercial";
import { PORTEE_DES_ROLES_ERP } from "@/lib/tenancy/roles-frappe";

/**
 * Gestion d'équipe — sur données RÉELLES.
 *
 * ── Ce que cet écran affichait avant ────────────────────────────────────────
 *
 * Trois collaborateurs en dur (« Jean Dupont », « Sophie Martin »), avec des
 * identifiants inventés (`usr_emp_1`) et un forfait figé à `starter`. Aucun lien
 * avec la base. Chaque changement de rôle partait vers une route qui exige un
 * UUID et répondait 400 : la « gestion des accès » ne gérait rien.
 *
 * Le nombre de logiciels affichés était lui aussi figé à quatre, quel que soit
 * le forfait — un client Freemium se voyait proposer des rôles ERP, RH et Gantt
 * auxquels il n'a pas droit et que le serveur refuse.
 *
 * ── Ce qui change ───────────────────────────────────────────────────────────
 *
 * Tout vient de `GET /api/tenant/team`, y compris la LISTE DES COLONNES. Le
 * serveur n'envoie que les logiciels du forfait : il n'y a donc rien à masquer
 * côté navigateur, et rien à découvrir dans les outils de développement.
 */

type FeedbackKind = "success" | "error";

interface Montee {
  plan: string;
  labelFr: string;
  maxSeats: number;
  prixParSiegeCents: number | null;
  /** Grille dégressive du forfait supérieur (29/09/2026). */
  tranches: TrancheAffichee[];
  souscriptibleEnLigne: boolean;
}

interface Facturation {
  siegesAvant: number;
  siegesApres: number;
  prixParSiegeCents: number | null;
  mensuelAvantCents: number | null;
  mensuelApresCents: number | null;
  abonnementActif: boolean;
  montee: Montee | null;
}

export type TeamPayload = TeamOverview & {
  viewer: { userId: string; isManager: boolean; companyName: string };
  /** ⚠️  `null` pour un salarié : le montant de l'abonnement ne le regarde pas. */
  facturation?: Facturation | null;
};

/** Un montant en centimes, tel qu'on l'écrit à un dirigeant français. */
// ⚠️  Au centime : une place à 59,90 € annoncée « 60 € » (18/10/2026) n'était
//     pas le montant facturé.
function euros(cents: number): string {
  return eurosDe(cents);
}

/**
 * Les données initiales viennent du rendu SERVEUR, pas d'un effet.
 *
 * Deux raisons. D'abord l'écran s'affiche complet du premier coup, sans
 * clignotement ni cascade de requêtes. Ensuite, un chargement dans un
 * `useEffect` provoque un `setState` au montage — ce que le compilateur React
 * refuse désormais, et à juste titre : le serveur détient déjà ces données au
 * moment où il rend la page.
 *
 * Les rechargements qui suivent partent d'une ACTION de l'utilisateur (invitation
 * créée, rôle changé), donc d'un gestionnaire d'événement.
 */
export function TeamRolesCard({ initialTeam }: { initialTeam: TeamPayload }) {
  /** Identifiant de la ligne en cours de traitement : désarme ses boutons. */
  const [enCours, setEnCours] = useState<string | null>(null);
  /** Lien à transmettre à la main quand l'envoi automatique est indisponible. */
  const [lienASuivre, setLienASuivre] = useState<string | null>(null);
  /**
   * Le retrait en attente de confirmation.
   *
   * ⚠️  UNE VALIDATION EST EXIGÉE POUR RETIRER, jamais pour inviter. C'est la
   *     règle posée par le propriétaire, et elle est juste : inviter est
   *     réversible et sans perte, retirer coupe l'accès de quelqu'un à son
   *     outil de travail ET modifie la facture. Deux conséquences, dont une
   *     immédiate.
   *
   *     `window.confirm` ne convenait pas : il ne peut pas afficher le montant,
   *     et c'est précisément le chiffre qu'il faut voir avant de trancher.
   */
  const [aRetirer, setARetirer] = useState<{ id: string; nom: string } | null>(null);
  /** La marche suivante, quand le plafond de sièges est atteint. */
  const [monteeProposee, setMonteeProposee] = useState<Montee | null>(null);
  const [monteeEnCours, setMonteeEnCours] = useState(false);
  const [team, setTeam] = useState<TeamPayload>(initialTeam);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: FeedbackKind; text: string } | null>(
    null,
  );

  // Une réussite s'efface seule ; une erreur reste jusqu'à ce qu'on la ferme —
  // elle dit quelque chose à faire, et le lecteur a pu regarder ailleurs.
  useEffect(() => {
    if (feedback?.kind !== "success") return;
    const minuteur = window.setTimeout(() => setFeedback(null), 6000);
    return () => window.clearTimeout(minuteur);
  }, [feedback]);

  // ── Invitation ─────────────────────────────────────────────────────────────
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"employee" | "manager">("employee");
  const [inviting, setInviting] = useState(false);
  const [lastInviteUrl, setLastInviteUrl] = useState<string | null>(null);
  // L'envoi a-t-il réellement eu lieu ? Le serveur seul le sait : il dépend
  // d'un transport configuré côté plateforme, pas d'un réglage du client.
  const [inviteEnvoyee, setInviteEnvoyee] = useState(false);
  const [copied, setCopied] = useState(false);

  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/tenant/team", { cache: "no-store" });
      if (!res.ok) throw await toApiError(res);
      setTeam(await res.json());
      setLoadError(null);
    } catch (err) {
      // La vue précédente est CONSERVÉE : après une action réussie, effacer la
      // liste parce que la relecture a échoué serait plus déroutant que de
      // montrer un état légèrement daté, signalé comme tel.
      setLoadError(errorMessage(err));
    }
  }, []);

  const changeRole = async (memberId: string, appKey: string, newFrappeRole: string) => {
    const key = `${memberId}-${appKey}`;
    setSavingKey(key);
    setFeedback(null);
    try {
      const res = await fetch("/api/settings/team/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // `isManager` et `userPlan` ne sont PAS envoyés : le serveur les lit dans
        // la session. Les transmettre était l'ancien vecteur de contournement du
        // contrôle de forfait.
        body: JSON.stringify({ targetUserId: memberId, appKey, newFrappeRole }),
      });
      if (!res.ok) throw await toApiError(res);

      // Relecture serveur plutôt que mise à jour locale optimiste : le serveur
      // peut avoir RÉTROGRADÉ le rôle demandé vers ce que le forfait autorise.
      // Afficher le rôle demandé donnerait une vue fausse.
      await reload();
      setFeedback({ kind: "success", text: "Accès mis à jour." });
    } catch (err) {
      setFeedback({ kind: "error", text: errorMessage(err) });
    } finally {
      setSavingKey(null);
    }
  };

  const invite = async () => {
    setInviting(true);
    setFeedback(null);
    setLastInviteUrl(null);
    try {
      const res = await fetch("/api/tenant/team/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
      });
      if (!res.ok) throw await toApiError(res);
      const body = (await res.json()) as { inviteUrl: string; envoye?: boolean };
      setLastInviteUrl(body.inviteUrl);
      setInviteEnvoyee(Boolean(body.envoye));
      const destinataire = inviteEmail.trim();
      setInviteEmail("");
      await reload();
      setFeedback({
        kind: "success",
        text: body.envoye
          ? `Invitation envoyée à ${destinataire}.`
          : "Invitation créée.",
      });
    } catch (err) {
      // ⚠️  Le plafond n'est pas une erreur comme les autres : le serveur
      //     renvoie AVEC lui le forfait suivant et son tarif. On l'affiche
      //     plutôt que de laisser le Dirigeant devant un refus sec.
      //
      //     `details` porte le corps de la réponse — il était jeté par
      //     `toApiError` avant d'exister, ce qui rendait cette proposition
      //     invisible sans qu'aucune erreur ne le signale.
      const details =
        err instanceof ApiError && err.details && typeof err.details === "object"
          ? (err.details as { montee?: Montee | null })
          : null;
      if (details?.montee) setMonteeProposee(details.montee);
      setFeedback({ kind: "error", text: errorMessage(err) });
    } finally {
      setInviting(false);
    }
  };

  /** Applique la montée de forfait : une seule requête, aucun formulaire. */
  const monter = async (plan: string) => {
    setMonteeEnCours(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan }),
      });
      const d = (await res.json()) as { url?: string; updated?: boolean; error?: string };
      if (!res.ok) throw new Error(d.error ?? "La montée de forfait a échoué.");
      // `updated` = l'abonnement existant a été modifié sur place, il n'y a pas
      // de page de paiement à ouvrir. Sinon on y conduit.
      if (d.updated) {
        setMonteeProposee(null);
        await reload();
        setFeedback({
          kind: "success",
          text: "Forfait mis à jour. Vous pouvez inviter de nouveaux collaborateurs.",
        });
      } else if (d.url) {
        window.location.assign(d.url);
      }
    } catch (err) {
      setFeedback({ kind: "error", text: errorMessage(err) });
    } finally {
      setMonteeEnCours(false);
    }
  };

  const revoke = async (id: string, email: string) => {
    setFeedback(null);
    try {
      const res = await fetch(`/api/tenant/team/invitations/${id}`, { method: "DELETE" });
      if (!res.ok) throw await toApiError(res);
      await reload();
      setFeedback({ kind: "success", text: `Invitation de ${email} annulée.` });
    } catch (err) {
      setFeedback({ kind: "error", text: errorMessage(err) });
    }
  };

  /**
   * Renvoyer une invitation : nouveau lien, nouveau délai, MÊME siège.
   *
   * ⚠️  Le geste évident — recliquer « Inviter » — créait une SECONDE invitation
   *     pour la même adresse et brûlait un second siège en silence. Ce bouton
   *     existe pour qu'il n'y ait plus de raison de le faire.
   */
  const renvoyer = async (id: string, email: string) => {
    setFeedback(null);
    setEnCours(id);
    try {
      const res = await fetch(`/api/tenant/team/invitations/${id}/renvoyer`, {
        method: "POST",
      });
      if (!res.ok) throw await toApiError(res);
      const d = (await res.json()) as { envoye?: boolean; inviteUrl?: string };
      await reload();
      setFeedback({
        kind: "success",
        text: d.envoye
          ? `Nouvelle invitation envoyée à ${email}. L'ancien lien ne fonctionne plus.`
          : `Nouveau lien créé pour ${email} — l'envoi automatique est indisponible, transmettez-le vous-même.`,
      });
      if (!d.envoye && d.inviteUrl) setLienASuivre(d.inviteUrl);
    } catch (err) {
      setFeedback({ kind: "error", text: errorMessage(err) });
    } finally {
      setEnCours(null);
    }
  };

  /**
   * Envoyer à un collaborateur EXISTANT un lien pour se connecter.
   *
   * ── Ce que ce bouton résout ─────────────────────────────────────────────
   *
   * Une invitation ne sert QU'UNE FOIS. Une fois acceptée, recliquer dessus
   * affiche « lien expiré » — alors que le compte existe et fonctionne. La
   * personne revient alors vers son Dirigeant, qui n'avait rien à lui proposer :
   * réinviter aurait échoué, l'adresse étant déjà celle d'un compte.
   *
   * ⚠️  Le lien N'EST PAS rendu ici, et ce n'est pas un oubli. Il ouvre le
   *     compte d'une personne réelle — sa messagerie, ses documents, et les
   *     sessions qu'elle s'est enregistrées sur elle-même, que le produit
   *     promet de ne pas montrer à son Dirigeant. Il part à son adresse, et
   *     nulle part ailleurs.
   */
  const envoyerAcces = async (id: string, nom: string) => {
    setFeedback(null);
    setEnCours(id);
    try {
      const res = await fetch(`/api/tenant/team/membres/${id}/acces`, { method: "POST" });
      if (!res.ok) throw await toApiError(res);
      setFeedback({
        kind: "success",
        text: `Un lien de connexion a été envoyé à ${nom}. Il est valable une heure.`,
      });
    } catch (err) {
      setFeedback({ kind: "error", text: errorMessage(err) });
    } finally {
      setEnCours(null);
    }
  };

  /**
   * Retirer un collaborateur.
   *
   * ⚠️  La confirmation est OBLIGATOIRE et nomme la personne. C'est un geste qui
   *     coupe l'accès de quelqu'un à son outil de travail, souvent depuis une
   *     liste où deux lignes se ressemblent.
   */
  const retirer = async (id: string, nom: string) => {
    setFeedback(null);
    setEnCours(id);
    try {
      const res = await fetch(`/api/tenant/team/membres/${id}`, { method: "DELETE" });
      if (!res.ok) throw await toApiError(res);
      const d = (await res.json()) as {
        // `sieges` est nul quand l'alignement n'a pas abouti : il n'est lu que
        // dans la branche `aligne`, où il porte un vrai nombre.
        facturation?: { sieges: number | null; aligne: boolean };
      };
      await reload();
      setFeedback({
        kind: "success",
        // ⚠️  Les DEUX conditions : `aligne` dit que Stripe a répondu, `sieges`
        //     porte le nombre. Se fier au seul drapeau ferait afficher
        //     « passe à null siège » si l'un venait à changer sans l'autre.
        text: d.facturation?.aligne && d.facturation.sieges !== null
          ? `${nom} a été retiré. Votre abonnement passe à ${d.facturation.sieges} siège${d.facturation.sieges > 1 ? "s" : ""}, avoir émis au prorata.`
          // ⚠️  DIT, jamais tu. Un écart de facturation qu'on cache se
          //     découvre à l'échéance, et c'est alors nous qui avons l'air de
          //     l'avoir dissimulé.
          : `${nom} a été retiré de l'équipe. Sa place est libérée, mais votre abonnement n'a pas encore pu être mis à jour — il le sera automatiquement.`,
      });
    } catch (err) {
      setFeedback({ kind: "error", text: errorMessage(err) });
    } finally {
      setEnCours(null);
    }
  };

  /** Remettre quelqu'un, avec son identité et son travail. */
  const reintegrer = async (id: string, nom: string) => {
    setFeedback(null);
    setEnCours(id);
    try {
      const res = await fetch(`/api/tenant/team/membres/${id}`, { method: "POST" });
      if (!res.ok) throw await toApiError(res);
      await reload();
      setFeedback({ kind: "success", text: `${nom} a retrouvé son accès.` });
    } catch (err) {
      setFeedback({ kind: "error", text: errorMessage(err) });
    } finally {
      setEnCours(null);
    }
  };

  // ── Bandeau de relecture échouée ──────────────────────────────────────────
  //
  // La liste reste affichée : c'est un avertissement, pas un écran d'erreur.

  const canInvite = team.viewer.isManager && team.seatsAvailable > 0;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-xs font-medium uppercase tracking-wide text-ink-faint">
            Équipe & accès par logiciel
          </h3>
          <p className="mt-0.5 text-xs text-ink-muted">
            {team.viewer.isManager
              ? "Invitez vos collaborateurs et réglez leurs permissions."
              : "Les accès sont définis par le dirigeant de votre entreprise."}
          </p>
        </div>
        <span className="flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3 py-1 text-xs font-bold text-ink">
          <Users className="size-3.5" />
          {team.usedSeats} / {team.maxSeats} sièges — forfait {team.planLabel}
        </span>
      </div>

      {loadError && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          <span>
            Cette liste n&apos;a pas pu être actualisée ({loadError}). Elle peut ne pas
            refléter votre dernière action.
          </span>
        </div>
      )}

      {/* ── LE RÉSULTAT D'UN GESTE, TOUJOURS À L'ÉCRAN ────────────────────
          ⚠️  Il s'affichait EN TÊTE de la carte. Or la plupart des gestes
              partent de la liste — retirer, changer un rôle, envoyer un lien —
              et avec dix collaborateurs elle fait plusieurs écrans : réussite
              comme erreur tombaient hors de vue, et le geste semblait n'avoir
              rien fait. D'où un message fixe, sous l'en-tête de la coquille,
              centré sur la zone de contenu.

              Rendu dans `document.body` : un ancêtre portant une transformation
              (une animation d'entrée, par exemple) rendrait `fixed` relatif à
              lui, et le message défilerait avec la liste. `feedback` ne vaut
              jamais rien au rendu serveur — il naît d'un clic — : `document`
              est donc toujours là. */}
      {feedback &&
        createPortal(
          <div
            role={feedback.kind === "error" ? "alert" : "status"}
            className="animate-pop fixed inset-x-4 top-20 z-40 mx-auto flex max-w-md items-start gap-2.5 rounded-xl border border-line bg-surface p-3 shadow-[0_12px_32px_rgba(16,24,40,0.14)] lg:left-64"
          >
            {feedback.kind === "error" ? (
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-danger" />
            ) : (
              <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" />
            )}
            <p className="min-w-0 flex-1 text-xs font-semibold leading-relaxed text-ink">
              {feedback.text}
            </p>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Fermer le message"
              className="shrink-0 rounded-md p-0.5 text-ink-faint transition-colors hover:bg-surface-hover hover:text-ink"
            >
              <X className="size-3.5" />
            </button>
          </div>,
          document.body,
        )}

      {/* ── INVITER ───────────────────────────────────────────────────────── */}
      {team.viewer.isManager && (
        <div className="space-y-3 rounded-2xl border border-line bg-surface p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <UserPlus className="size-4 text-accent" />
            <h4 className="text-sm font-bold text-ink">Inviter un collaborateur</h4>
          </div>

          {team.seatsAvailable === 0 ? (
            <p className="text-xs text-ink-muted leading-relaxed">
              Votre forfait {team.planLabel} est limité à {team.maxSeats} utilisateurs, et
              ils sont tous attribués. Annulez une invitation en attente ou changez de
              forfait pour inviter davantage de personnes.
            </p>
          ) : (
            <>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="email"
                  data-visite="equipe-email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="collaborateur@entreprise.fr"
                  className="flex-1 rounded-xl border border-line bg-surface px-3.5 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                />
                <select
                  value={inviteRole}
                  onChange={(e) =>
                    setInviteRole(e.target.value === "manager" ? "manager" : "employee")
                  }
                  className="cursor-pointer rounded-xl border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink focus:border-accent focus:outline-none"
                >
                  <option value="employee">Collaborateur</option>
                  <option value="manager">Dirigeant</option>
                </select>
                <button
                  type="button"
                  data-visite="equipe-inviter"
                  onClick={() => void invite()}
                  disabled={inviting || !canInvite || !inviteEmail.trim()}
                  className="flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
                >
                  {inviting ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Mail className="size-3.5" />
                  )}
                  Inviter
                </button>
              </div>
              <p className="text-[11px] text-ink-faint">
                {team.seatsAvailable} siège{team.seatsAvailable > 1 ? "s" : ""} encore
                disponible{team.seatsAvailable > 1 ? "s" : ""}.
              </p>
            </>
          )}

          {/*
            Le lien reste affiché MÊME quand l'e-mail est parti.

            Ce n'est pas une redite : un message peut atterrir en indésirable ou
            se perdre chez le destinataire, et sans le lien sous la main le
            Dirigeant n'aurait d'autre recours que de réinviter — ce qui
            immobilise un second siège pour la même personne.

            Ce qui change selon `inviteEnvoyee`, c'est le TEXTE : on ne promet un
            envoi que lorsqu'il a réellement eu lieu.
          */}
          {lastInviteUrl && (
            <div className="space-y-2 rounded-xl border border-accent/30 bg-accent/5 p-3">
              <p className="text-[11px] font-semibold text-ink">
                {inviteEnvoyee
                  ? "L'invitation est partie par e-mail. Voici le même lien, si le message n'arrivait pas :"
                  : "Transmettez ce lien à la personne invitée — il est valable 14 jours et ne sert qu'une fois."}
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded-lg bg-surface px-2.5 py-1.5 text-[11px] text-ink-muted">
                  {lastInviteUrl}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void copierTexte(lastInviteUrl);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[11px] font-semibold text-ink hover:bg-surface-2"
                >
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  {copied ? "Copié" : "Copier"}
                </button>
              </div>
              <p className="text-[11px] text-ink-faint">
                {inviteEnvoyee
                  ? "Valable 14 jours, et ne sert qu'une fois."
                  : "Aucune messagerie n'est configurée sur cette instance : le lien doit être transmis par vos soins."}
              </p>
            </div>
          )}
        </div>
      )}

      {/* ── INVITATIONS EN ATTENTE ────────────────────────────────────────── */}
      {team.invitations.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="border-b border-line px-4 py-2.5 text-[11px] font-bold uppercase tracking-wide text-ink-faint">
            Invitations en attente
          </div>
          {team.invitations.map((inv) => (
            <div
              key={inv.id}
              className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-ink">{inv.email}</p>
                <p className="flex items-center gap-1.5 text-[11px] text-ink-muted">
                  <Clock className="size-3" />
                  {inv.expired ? (
                    <span className="text-danger">
                      Expirée — ce lien ne fonctionne plus
                    </span>
                  ) : (
                    <>
                      Valable jusqu&apos;au{" "}
                      {new Date(inv.expiresAt).toLocaleDateString("fr-FR")}
                    </>
                  )}
                  {inv.role === "manager" && " · Dirigeant"}
                </p>
              </div>
              {team.viewer.isManager && (
                <div className="flex shrink-0 items-center gap-2">
                  {/* ⚠️  « Renvoyer » AVANT « Annuler », et c'est délibéré : c'est
                      le geste utile neuf fois sur dix — un message perdu, une
                      boîte pleine, un délai dépassé. Placer l'annulation en
                      premier invitait à détruire l'invitation pour la refaire,
                      ce qui libère le siège et peut le faire perdre. */}
                  <button
                    type="button"
                    disabled={enCours === inv.id}
                    onClick={() => void renvoyer(inv.id, inv.email)}
                    className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[11px] font-semibold text-ink hover:bg-surface-hover disabled:opacity-50"
                  >
                    {enCours === inv.id ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Send className="size-3.5" />
                    )}
                    {inv.expired ? "Renvoyer un lien valable" : "Renvoyer"}
                  </button>
                  <button
                    type="button"
                    disabled={enCours === inv.id}
                    onClick={() => void revoke(inv.id, inv.email)}
                    className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[11px] font-semibold text-danger hover:border-danger/40 hover:bg-danger-soft disabled:opacity-50"
                  >
                    <Trash2 className="size-3.5" />
                    Annuler
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* ── PLAFOND ATTEINT : LA MARCHE SUIVANTE, PAS UN MUR ──────────────
          Décision du propriétaire : le plafond reste — c'est le garde-fou
          contre une facture qui s'emballe — mais il se franchit d'un bouton.
          Un refus sec au moment où l'entreprise grandit est la façon la plus
          sûre de la perdre. */}
      {monteeProposee ? (
        <div className="space-y-3 rounded-2xl border border-accent/30 bg-accent-soft p-4">
          <p className="text-sm font-bold text-ink">
            Tous vos sièges sont occupés
          </p>
          <p className="text-[12px] leading-relaxed text-ink-muted">
            {monteeProposee.labelFr} comprend {monteeProposee.maxSeats} sièges
            {grilleEnPhrase(monteeProposee.tranches ?? [])
              ? `, à prix dégressifs : ${grilleEnPhrase(monteeProposee.tranches ?? [])}, par mois.`
              : "."}{" "}
            {monteeProposee.souscriptibleEnLigne
              ? "La différence est facturée au prorata des jours restants ; vous pourrez inviter aussitôt."
              : "Ce forfait se négocie : écrivez-nous et nous l'ouvrons."}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {monteeProposee.souscriptibleEnLigne ? (
              <button
                type="button"
                disabled={monteeEnCours}
                onClick={() => void monter(monteeProposee.plan)}
                className="flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-[13px] font-bold text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
              >
                {monteeEnCours ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <ArrowUpRight className="size-3.5" />
                )}
                Passer à {monteeProposee.labelFr}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setMonteeProposee(null)}
              className="rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-surface-hover"
            >
              Retirer un collaborateur plutôt
            </button>
          </div>
        </div>
      ) : null}

      {/* ── LIEN À TRANSMETTRE SOI-MÊME ───────────────────────────────────
          Affiché quand l'envoi automatique n'a pas pu se faire. Sans lui, le
          Dirigeant apprend que le message n'est pas parti et n'a rien pour y
          remédier. */}
      {lienASuivre ? (
        <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-[11px] font-semibold text-amber-800">
            Transmettez ce lien vous-même — il expire dans 14 jours
          </p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg border border-amber-200 bg-surface px-2.5 py-1.5 text-[11px] text-ink">
              {lienASuivre}
            </code>
            <button
              type="button"
              onClick={() => void copierTexte(lienASuivre)}
              className="shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-ink hover:bg-surface-hover"
            >
              <Copy className="size-3.5" />
            </button>
          </div>
        </div>
      ) : null}

      {/* ── COLLABORATEURS RETIRÉS ────────────────────────────────────────
          ⚠️  Ils ne consomment aucun siège et n'ont accès à rien. Ils figurent
              ici pour une seule raison : un retrait fait par erreur doit être
              rattrapable. Sans cette liste, il ne le serait pas — leur adresse
              reste connue de l'index d'amorçage, donc une nouvelle invitation
              échouerait. */}
      {team.viewer.isManager && team.retires.length > 0 && (
        <details className="overflow-hidden rounded-2xl border border-line bg-surface">
          <summary className="cursor-pointer px-4 py-2.5 text-[11px] font-bold uppercase tracking-wide text-ink-faint">
            Collaborateurs retirés ({team.retires.length})
          </summary>
          {team.retires.map((r) => (
            <div
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-ink-muted">{r.fullName}</p>
                <p className="truncate text-[11px] text-ink-faint">
                  {r.email} · retiré le{" "}
                  {new Date(r.retireLe).toLocaleDateString("fr-FR")}
                </p>
              </div>
              <button
                type="button"
                disabled={enCours === r.id}
                onClick={() => void reintegrer(r.id, r.fullName)}
                className="flex shrink-0 items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[11px] font-semibold text-ink hover:bg-surface-hover disabled:opacity-50"
              >
                {enCours === r.id ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="size-3.5" />
                )}
                Réintégrer
              </button>
            </div>
          ))}
        </details>
      )}

      {/* ── MEMBRES ───────────────────────────────────────────────────────── */}
      <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
        {team.members.map((member) => (
          <div key={member.id} className="space-y-3 p-4 sm:p-5">
            <div className="flex items-center gap-3">
              <Avatar
                src={adressePhoto(member.photoVersion, member.id)}
                initiales={initiales(member.fullName, member.email)}
                libelle={member.fullName}
                className="size-9 text-xs"
              />
              <div className="min-w-0">
                <h4 className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
                  {member.fullName}
                  {member.role === "manager" && (
                    <span className="flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                      <Shield className="size-3" /> Dirigeant
                    </span>
                  )}
                  {member.id === team.viewer.userId && (
                    <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[10px] font-bold text-ink-muted">
                      Vous
                    </span>
                  )}
                  {/*
                    Le compte existe en base mais pas encore dans Frappe : la
                    file de synchronisation n'a pas fini. Le dire évite qu'on
                    croie à un échec quand la connexion est refusée.
                  */}
                  {member.pendingSync && (
                    <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[10px] font-bold text-ink-muted">
                      Activation en cours
                    </span>
                  )}
                </h4>
                <p className="truncate text-xs text-ink-muted">{member.email}</p>
              </div>

              {/* ── Retirer ────────────────────────────────────────────────
                  Absent sur SA PROPRE ligne : le serveur refuse déjà de se
                  retirer soi-même, mais proposer un bouton qui échoue toujours
                  est une invitation à la confusion. Absent aussi pour un
                  salarié, qui n'a pas ce droit. */}
              {team.viewer.isManager && member.id !== team.viewer.userId ? (
                <div className="ml-auto flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={enCours === member.id}
                  onClick={() => void envoyerAcces(member.id, member.fullName)}
                  title="Envoyer un lien pour se connecter"
                  className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[11px] font-semibold text-ink hover:bg-surface-hover disabled:opacity-50"
                >
                  {enCours === member.id ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="size-3.5" />
                  )}
                  Lien de connexion
                </button>
                <button
                  type="button"
                  disabled={enCours === member.id}
                  onClick={() => setARetirer({ id: member.id, nom: member.fullName })}
                  title="Retirer de l'équipe"
                  className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[11px] font-semibold text-danger hover:border-danger/40 hover:bg-danger-soft disabled:opacity-50"
                >
                  {enCours === member.id ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <UserMinus className="size-3.5" />
                  )}
                  Retirer
                </button>
                </div>
              ) : null}
            </div>

            {/* ── CONFIRMATION D'UN RETRAIT, DANS LA LIGNE MÊME ───────────────
                ⚠️  Elle s'affichait AU-DESSUS de toute la liste. Avec dix
                    collaborateurs, la ligne cliquée est plusieurs écrans plus
                    bas : la demande apparaissait hors de vue, « Retirer »
                    semblait ne rien faire, et aucun retrait n'était enregistré
                    en production au 11/09/2026 alors qu'un Dirigeant s'y
                    essayait. Elle s'ouvre désormais sous le nom de la
                    personne, et « Annuler » prend le focus — ce qui la ramène à
                    l'écran si la ligne touchait le bas.

                ⚠️  Le chiffre vient du SERVEUR (`facturation`), il n'est pas
                    recalculé ici : c'est le montant qu'on montre juste avant de
                    couper l'accès de quelqu'un, et deux définitions finiraient
                    par diverger. */}
            {aRetirer?.id === member.id ? (
              <div
                role="alertdialog"
                aria-label={`Retirer ${aRetirer.nom} de l'équipe`}
                className="space-y-3 rounded-2xl border border-danger/30 bg-danger-soft p-4"
              >
                {/* ⚠️  UNE SEULE EXPRESSION, et ce n'est pas un caprice : un
                    texte qui SUIT une expression et se termine par un retour à
                    la ligne perd son espace de tête à la compilation. Rendu
                    mesuré : « Retirer Hugo Exemplede l'équipe ? ». Le défaut
                    existait avant le déplacement de ce bloc. */}
                <p className="text-sm font-bold text-ink">
                  {`Retirer ${aRetirer.nom} de l'équipe ?`}
                </p>
                <ul className="space-y-1 text-[12px] leading-relaxed text-ink-muted">
                  <li>• Son accès est fermé immédiatement.</li>
                  <li>
                    • Ses devis, factures et documents restent à son nom — rien n&apos;est
                    effacé, et vous pourrez le réintégrer.
                  </li>
                  {team.facturation?.abonnementActif &&
                  team.facturation.mensuelAvantCents !== null &&
                  team.facturation.mensuelApresCents !== null ? (
                    <li className="text-ink">
                      • Votre abonnement passe de{" "}
                      <strong>
                        {team.facturation.siegesAvant} siège
                        {team.facturation.siegesAvant > 1 ? "s" : ""} —{" "}
                        {euros(team.facturation.mensuelAvantCents)}/mois
                      </strong>{" "}
                      à{" "}
                      <strong>
                        {team.facturation.siegesApres} siège
                        {team.facturation.siegesApres > 1 ? "s" : ""} —{" "}
                        {euros(team.facturation.mensuelApresCents)}/mois
                      </strong>
                      , avec un avoir immédiat au prorata des jours restants.
                    </li>
                  ) : (
                    <li>
                      {/* Aucun abonnement Stripe : promettre un avoir serait faux. */}
                      • Sa place est libérée dans votre forfait. Aucun abonnement
                      payant n&apos;est en cours, votre facturation ne change pas.
                    </li>
                  )}
                </ul>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={enCours === aRetirer.id}
                    onClick={() => {
                      const cible = aRetirer;
                      setARetirer(null);
                      void retirer(cible.id, cible.nom);
                    }}
                    className="flex items-center gap-1.5 rounded-xl bg-danger px-3.5 py-2 text-[13px] font-bold text-white transition-colors hover:opacity-90 disabled:opacity-50"
                  >
                    <UserMinus className="size-3.5" />
                    Retirer {aRetirer.nom}
                  </button>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setARetirer(null)}
                    className="rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-surface-hover"
                  >
                    Annuler
                  </button>
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2 lg:grid-cols-4">
              {team.apps.map((app) => {
                const saving = savingKey === `${member.id}-${app.appKey}`;
                const current = member.appRoles[app.appKey] ?? "";

                return (
                  <div
                    key={app.appKey}
                    className="space-y-1.5 rounded-xl border border-line/60 bg-surface-2/40 p-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-ink">{app.labelFr}</span>
                      {saving && <Loader2 className="size-3 animate-spin text-accent" />}
                    </div>
                    <select
                      value={current}
                      disabled={saving || !team.viewer.isManager}
                      onChange={(e) => void changeRole(member.id, app.appKey, e.target.value)}
                      className="w-full cursor-pointer rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink focus:border-accent focus:outline-none disabled:cursor-default disabled:opacity-60"
                    >
                      {/*
                        Un membre peut n'avoir AUCUN rôle sur un logiciel. Sans
                        cette entrée, le `<select>` afficherait le premier rôle
                        de la liste, laissant croire à un accès inexistant.
                      */}
                      {!current && <option value="">Aucun accès</option>}
                      {app.roles.map((r) => (
                        <option key={r.frappeRole} value={r.frappeRole}>
                          {r.labelFr}
                        </option>
                      ))}
                    </select>
                    {/*
                      Ce que ce rôle laisse VOIR (12/10/2026). Un salarié invité
                      naît « Commercial », et ne voit que ses pistes : rien ne
                      le disait à celui qui choisit, qui le découvrait par son
                      salarié — « je ne vois aucune piste ».
                    */}
                    {(PORTEE_DES_ROLES[current] ?? PORTEE_DES_ROLES_ERP[current]) ? (
                      <p className="text-[11px] leading-snug text-ink-muted">
                        {PORTEE_DES_ROLES[current] ?? PORTEE_DES_ROLES_ERP[current]}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {team.apps.length === 0 && (
              <p className="text-xs text-ink-muted">
                Votre forfait {team.planLabel}{" "}n&apos;inclut aucun logiciel à rôles
                configurables.
              </p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
