"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, Eye, EyeOff, Loader2 } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { FrappeError, WrongLoginHostError, logout } from "@/lib/frappe";
import { BoutonGoogle, SeparateurOu } from "@/components/auth/bouton-google";
import { BoutonMicrosoft } from "@/components/auth/bouton-microsoft";

/** Only allow same-site relative paths back from ?from=, never an open redirect. */
function safeRedirect(from: string | null): string {
  if (from && from.startsWith("/") && !from.startsWith("//")) return from;
  return "/apps";
}

/**
 * L'adresse de l'espace d'une entreprise est-elle acceptable ?
 *
 * Elle est construite par le serveur à partir de `tenants.frappe_site`, colonne
 * contrainte en base à un nom d'hôte DNS — donc sans `/`, `@` ni `:`. Le
 * contrôle ici est une seconde barrière : on refuse tout ce qui changerait de
 * protocole ou de port, seul le nom d'hôte ayant vocation à différer.
 */
function safeTenantUrl(raw: string): string | null {
  try {
    const target = new URL(raw);
    const here = new URL(window.location.href);
    if (target.protocol !== here.protocol) return null;
    if (target.port !== here.port) return null;
    if (target.hostname === here.hostname) return null;
    return target.toString();
  } catch {
    return null;
  }
}

export function LoginForm({
  google = true,
  microsoft = false,
}: {
  /** Identifiants OAuth renseignés côté serveur — sinon le bouton est masqué. */
  google?: boolean;
  microsoft?: boolean;
}) {
  const { signIn } = useAuth();
  const searchParams = useSearchParams();

  // ── Nettoyer la session morte qui a mené ici ────────────────────────────
  //
  // `?expired=1` signifie que `RequireAuth` a constaté auprès de Frappe que la
  // session ne vaut plus rien. Le cookie `sid` est pourtant toujours là, et il
  // est HttpOnly : le navigateur ne peut pas s'en débarrasser seul.
  //
  // Tant qu'il traîne, l'utilisateur qui reviendrait sur /apps sans se
  // reconnecter retomberait dans la boucle. On demande donc à Frappe de le
  // révoquer — la seule partie qui en ait le pouvoir.
  //
  // L'échec est ignoré volontairement : si la session est déjà morte côté
  // serveur, la déconnexion échoue, et c'est sans importance. Ce qui compte
  // est que le formulaire s'affiche.
  useEffect(() => {
    if (searchParams.get("expired") !== "1") return;
    void logout().catch(() => {});
  }, [searchParams]);

  // Pré-remplie quand l'utilisateur arrive depuis l'adresse racine : il vient
  // d'y saisir son adresse, la redemander serait une friction gratuite.
  const [email, setEmail] = useState(() => searchParams.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);

    try {
      const resultat = await signIn(email.trim(), password);
      // `apres` prime sur `from` : le serveur sait sur QUEL site la session
      // vient d'être ouverte, la page de départ ne le sait pas. Il ne rend
      // jamais qu'un chemin local, `safeRedirect` le revérifie quand même.
      const destination = safeRedirect(
        resultat?.apres ?? searchParams.get("from"),
      );
      // Hard navigation: it re-runs proxy.ts with the freshly set `sid` cookie.
      window.location.assign(destination);
    } catch (caught) {
      // ── Identifiants bons, mais l'espace vit sur sa propre adresse ────────
      //
      // La session Frappe est liée au site : elle doit être ouverte là-bas. On y
      // emmène l'utilisateur sans rien lui redemander — le serveur a rangé la
      // session qu'il vient d'obtenir derrière un ticket à usage unique, porté
      // par l'URL.
      //
      // ⚠️  Ne RIEN ajouter à cette adresse quand elle porte un ticket : elle est
      //     complète, et y accrocher l'e-mail le ferait figurer dans une URL —
      //     donc dans les journaux d'accès et l'historique du navigateur.
      //
      // Le repli (`sessionPortee` faux) est l'ancien parcours : le serveur y
      // met lui-même l'e-mail pour pré-remplir le second formulaire.
      if (caught instanceof WrongLoginHostError) {
        const destination = safeTenantUrl(caught.redirectTo);
        if (destination) {
          window.location.assign(destination);
          return;
        }
      }

      setError(
        caught instanceof FrappeError
          ? caught.message
          : "Connexion impossible. Réessayez.",
      );
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/*
        Les fournisseurs AVANT le formulaire : c'est le chemin le plus court pour
        qui a un compte Google Workspace ou Microsoft 365, et les placer après
        reviendrait à les cacher sous le pli sur un téléphone.

        ⚠️  Un bouton n'est rendu que si ses identifiants sont réellement
            configurés : sinon il mène à un écran d'erreur APRÈS le clic, ce qui
            donne l'impression d'une panne alors que rien n'est cassé.
      */}
      {(google || microsoft) && (
        <div className="space-y-2.5">
          {google && <BoutonGoogle action="connexion" />}
          {microsoft && <BoutonMicrosoft action="connexion" />}
        </div>
      )}
      {(google || microsoft) && <SeparateurOu />}

      <div className="space-y-2">
        <label
          htmlFor="email"
          className="block text-sm font-medium text-ink-muted"
        >
          Adresse e-mail ou identifiant
        </label>
        {/*
          `type="text"` et non `type="email"` : Frappe accepte les deux formes
          dans `usr`, et le compte `Administrator` n'a pas d'arobase. La
          validation native du navigateur le rejetterait, rendant le compte
          d'administration impossible à utiliser depuis le launcher.
          `inputMode="email"` garde le clavier adapté sur mobile.
        */}
        <input
          id="email"
          name="email"
          type="text"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="vous@entreprise.fr"
          className="w-full rounded-lg border border-line bg-surface-2 px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-faint transition-colors hover:border-line-strong focus:border-accent focus:outline-none"
        />
      </div>

      <div className="space-y-2">
        {/* Le lien vit à côté du LIBELLÉ, pas sous le bouton d'envoi : c'est là
            que l'œil se pose au moment précis où le mot de passe ne revient
            pas. Placé plus bas, il est cherché après deux échecs de saisie. */}
        <div className="flex items-baseline justify-between gap-3">
          <label
            htmlFor="password"
            className="block text-sm font-medium text-ink-muted"
          >
            Mot de passe
          </label>
          <a
            href={
              // L'adresse déjà saisie est reprise dans l'écran suivant : la
              // retaper est une friction gratuite au pire moment.
              email.trim()
                ? `/mot-de-passe-oublie?email=${encodeURIComponent(email.trim())}`
                : "/mot-de-passe-oublie"
            }
            className="text-[13px] font-medium text-ink-muted underline-offset-2 transition-colors hover:text-ink hover:underline"
          >
            Mot de passe oublié ?
          </a>
        </div>
        <div className="relative">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="••••••••"
            className="w-full rounded-lg border border-line bg-surface-2 py-2.5 pl-3.5 pr-11 text-sm text-ink placeholder:text-ink-faint transition-colors hover:border-line-strong focus:border-accent focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setShowPassword((visible) => !visible)}
            className="absolute inset-y-0 right-0 grid w-11 place-items-center text-ink-faint transition-colors hover:text-ink-muted"
            aria-label={
              showPassword
                ? "Masquer le mot de passe"
                : "Afficher le mot de passe"
            }
          >
            {showPassword ? (
              <EyeOff className="size-4" />
            ) : (
              <Eye className="size-4" />
            )}
          </button>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="animate-rise flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}

      {/* ── Qui s'est inscrit par Google ou Microsoft n'a PAS de mot de passe ──
          Depuis le 11/10/2026, l'inscription par un fournisseur n'en fait plus
          composer. Devant un refus, cette personne chercherait un mot de passe
          qu'elle n'a jamais eu : on lui dit par où elle entre, et comment en
          créer un si elle en veut (l'application de bureau en demande un).
          Affiché seulement APRÈS un refus : avant, c'est du bruit. */}
      {error && (google || microsoft) ? (
        <p className="text-[13px] text-ink-muted">
          Inscrit avec Google ou Microsoft ? Entrez par le bouton du haut — ou créez un mot de passe
          avec « Mot de passe oublié ».
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-[background-color,transform] duration-200 ease-out hover:bg-accent-hover active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100"
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : null}
        {pending ? "Connexion…" : "Se connecter"}
      </button>
    </form>
  );
}
