import { Suspense } from "react";
import { TriangleAlert } from "lucide-react";
import { messageSso } from "@/lib/auth/messages-sso";
import type { Metadata } from "next";
import { Inscription } from "@/components/auth/inscription";
import { InvitedSignup } from "@/components/auth/invited-signup";
import { Wordmark } from "@/components/brand/wordmark";
import { googleOAuthConfigured } from "@/lib/oauth/google";
import { microsoftOAuthConfigured } from "@/lib/oauth/microsoft";
import Link from "next/link";
import { inscriptionFermee } from "@/lib/inscription-fermee";

export const metadata: Metadata = {
  title: "Inscription",
  // Plus une page à trouver : l'inscription est fermée (25/11/2026).
  robots: { index: false, follow: true },
};

// ── Pourquoi la page est dynamique ──────────────────────────────────────────
//
// Comme `/login`, elle lit des variables d'environnement pour savoir quels
// fournisseurs proposer. Figée au build, elle montrerait la configuration du
// moment où l'image a été construite, pas celle du serveur : poser les clés
// n'y changerait rien tant qu'on ne reconstruit pas.
export const dynamic = "force-dynamic";

/**
 * Deux parcours distincts derrière la même adresse.
 *
 * ── Pourquoi l'aiguillage est ici, côté serveur ─────────────────────────────
 *
 * Avec un jeton d'invitation, la personne REJOINT une entreprise existante ;
 * sans jeton, elle en CRÉE une. Ce sont deux opérations différentes, sur deux
 * endpoints différents (`/api/invitations/accept` contre `/api/auth/register`).
 *
 * L'aiguillage se faisait auparavant à l'intérieur du tunnel, et se réduisait à
 * `initialRole = inviteToken ? "employee" : "manager"` — une variable qui ne
 * changeait aucun appel. Le jeton était donc lu puis oublié, et l'invité créait
 * une entreprise.
 *
 * ── Les deux noms de paramètre ──────────────────────────────────────────────
 *
 * L'API produit `?invitation=`. Le tunnel lisait `?invite=`. Les DEUX sont
 * acceptés ici : des liens à l'ancien format ont pu être transmis, et un client
 * qui clique ne doit pas tomber sur le mauvais parcours à cause d'un nom de
 * paramètre.
 */
export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const raw = params.invitation ?? params.invite;
  const token = (Array.isArray(raw) ? raw[0] : raw)?.trim() || null;

  // Le retour d'un fournisseur peut échouer et rediriger ici avec un motif.
  // Sans affichage, la personne revient sur un formulaire inchangé et ne sait
  // pas pourquoi — voir `lib/auth/messages-sso`.
  const brutErreur = params.erreur;
  const message = messageSso(Array.isArray(brutErreur) ? brutErreur[0] : brutErreur);

  // ── L'inscription est fermée (25/11/2026) ─────────────────────────────────
  //
  // Sans invitation, plus personne ne crée d'espace : on dit où aller. Avec une
  // invitation, on rejoint un espace QUI EXISTE déjà : ce parcours reste.
  if (!token && inscriptionFermee()) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-surface-2/40 p-6 text-center font-sans">
        <Wordmark size="md" />
        <h1 className="mt-6 max-w-md text-balance text-2xl font-extrabold tracking-tight text-ink">
          NØDE OS s&apos;installe désormais chez vous
        </h1>
        <p className="mt-3 max-w-md text-[15px] leading-relaxed text-ink-muted">
          L&apos;inscription en ligne est fermée. Nous vous montrons le logiciel lors d&apos;une démonstration
          gratuite, puis nous l&apos;installons sur votre matériel.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link href="/demo?depuis=inscription" className="rounded-xl bg-accent px-5 py-3 text-[15px] font-semibold text-white hover:bg-accent-hover">
            Réserver une démo
          </Link>
          <Link href="/installation" className="rounded-xl border border-line bg-surface px-5 py-3 text-[15px] font-medium text-ink">
            L&apos;installation chez vous
          </Link>
        </div>
      </div>
    );
  }

  // Un bouton dont les identifiants ne sont pas renseignés mène à un écran
  // d'erreur après que le visiteur a cliqué. Mieux vaut ne pas le montrer.
  const google = await googleOAuthConfigured();
  const microsoft = microsoftOAuthConfigured();

  return (
    // `h-screen` + `overflow-hidden` : la page ne défile JAMAIS. Ce qui doit
    // défiler défile à l'intérieur de la carte, pas sous les pieds du visiteur.
    <div className="h-dvh overflow-hidden bg-surface-2/40 flex flex-col justify-center items-center p-4 sm:p-6 font-sans">
      {/* En-tête COMPACTE : chaque pixel pris ici est un pixel de moins pour
          l'étape, et l'objectif est qu'une étape tienne dans l'écran sans
          défilement. */}
      <div className="text-center space-y-1 mb-4 shrink-0">
        <div className="flex justify-center mb-2">
          <Wordmark size="md" />
        </div>
        {/* ── Le titre appartient à l'écran, pas à la page ────────────────
            Le tunnel n'a plus qu'un champ à sa première étape ; annoncer
            « quelques questions pour personnaliser votre suite » promettait
            un formulaire là où il n'y en a plus, et sapait l'argument même du
            nouveau parcours : sa brièveté.

            Le composant `Inscription` porte donc son propre titre, qui change
            d'un écran à l'autre. Seul le parcours d'un COLLABORATEUR INVITÉ,
            servi par un autre composant, garde le sien ici. */}
        {token ? (
          <>
            <h1 className="text-xl sm:text-2xl font-extrabold text-ink tracking-tight">
              Rejoindre votre équipe
            </h1>
            <p className="text-xs text-ink-muted">
              Votre espace de travail est déjà configuré par votre entreprise.
            </p>
          </>
        ) : null}
      </div>

      {message ? (
        <p
          role="alert"
          className="mb-4 flex w-full max-w-md shrink-0 items-start gap-2.5 rounded-xl border border-[var(--color-warn)]/40 bg-[color-mix(in_oklab,var(--color-warn)_10%,transparent)] px-3.5 py-3 text-[13px] leading-relaxed text-ink"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
          <span>{message}</span>
        </p>
      ) : null}

      <div className="min-h-0 w-full flex-1 flex flex-col items-center">
      <Suspense
        fallback={
          <div className="p-8 text-center text-xs text-ink-muted">
            Chargement de la configuration...
          </div>
        }
      >
        {token ? (
          <InvitedSignup token={token} />
        ) : (
          <>
            <Inscription google={google} microsoft={microsoft} />
          </>
        )}
      </Suspense>
      </div>
    </div>
  );
}
