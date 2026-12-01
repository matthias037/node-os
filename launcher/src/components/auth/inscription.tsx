"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeft, ArrowRight, Check, Eye, EyeOff, Loader2, Send } from "lucide-react";

import { BoutonGoogle } from "@/components/auth/bouton-google";
import { BoutonMicrosoft } from "@/components/auth/bouton-microsoft";
import { OnboardingProgress } from "@/components/auth/onboarding-progress";
import { useConsentement } from "@/components/rgpd/consentement-provider";
import { estInterne, estPilote, provenanceDeLOnglet } from "@/lib/audience/onglet";
import { ApiError, toApiError, errorMessage } from "@/lib/api-errors";
import { identifiantLocal } from "@/lib/navigateur";
// ⚠️  La MÊME fonction que le serveur, pas une copie. L'aperçu de l'adresse
//     doit être exactement celle qui sera créée : deux implémentations
//     divergeraient au premier caractère exotique, et le client verrait une
//     adresse qu'il n'obtiendrait jamais.
import { slugifyCompany } from "@/lib/tenancy/site-name";
import { PLANS } from "@/config/plans";
import { OFFRE_ESSENTIEL } from "@/lib/billing/grille";

/**
 * Inscription — trois écrans avant le compte, un après.
 *
 * ── Ce que le tunnel précédent demandait, et pourquoi c'était trop ──────────
 *
 * Neuf écrans : dépôt de fichiers à analyser, choix du forfait, identité,
 * taille de l'équipe, choix des logiciels, invitations, mot de passe, réglage
 * des conversations IA, récapitulatif. Sur ces neuf, QUATRE seulement étaient
 * exigés par le serveur — nom, adresse, entreprise, mot de passe. Les cinq
 * autres demandaient des décisions à quelqu'un qui n'a pas encore vu le
 * produit, et chacune était une occasion de partir.
 *
 * Le pire d'entre eux ouvrait le tunnel : « déposez un fichier, on l'analyse ».
 * Demander un export comptable à un visiteur qui n'a pas de compte, c'est
 * demander la confiance avant de l'avoir méritée. Cet assistant existe
 * toujours — il vit dans l'application, sous /onboarding, là où il a du sens.
 *
 * ── Ce qui a été retenu du parcours de Slack ────────────────────────────────
 *
 * L'adresse d'abord, seule. Puis le strict minimum pour créer l'espace. Puis
 * les invitations, APRÈS la création, pendant que l'espace se prépare — c'est
 * là qu'elles ne coûtent plus rien en conversion, la personne étant déjà
 * engagée.
 *
 * Et surtout : l'adresse de l'espace s'écrit sous les doigts pendant qu'on
 * tape le nom de l'entreprise. C'est le moment où le produit devient concret,
 * et Slack en a fait le cœur de son inscription.
 *
 * ── Ce qui est différé, et où ───────────────────────────────────────────────
 *
 *   • le FORFAIT : tout le monde démarre en Freemium. Faire choisir un prix
 *     avant d'avoir montré quoi que ce soit est le meilleur moyen de ne rien
 *     vendre ; la montée se fait depuis Réglages → Facturation ;
 *   • les LOGICIELS : le forfait les détermine déjà ;
 *   • la TAILLE de l'équipe : elle se déduit des invitations ;
 *   • le PARTAGE des conversations IA : réglage, pas décision d'inscription.
 */

type Ecran = "adresse" | "code" | "espace";

function domaineTenant(): string {
  // L'adresse publique est la seule source fiable côté navigateur : le domaine
  // des espaces clients en dérive.
  if (typeof window === "undefined") return "node-os.fr";
  const hote = window.location.hostname;
  return hote === "localhost" ? "localhost" : hote.replace(/^www\./, "");
}

const REGLE_MOT_DE_PASSE =
  "8 caractères minimum, une majuscule, et un chiffre ou caractère spécial.";

function motDePasseFaible(mdp: string): boolean {
  return (
    mdp.length < 8 ||
    !/[A-Z]/.test(mdp) ||
    !/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(mdp)
  );
}

/**
 * ⚠️  Les deux drapeaux sont OBLIGATOIRES, sans valeur par défaut.
 *
 * Un défaut à `false` ferait disparaître les boutons en silence chez qui
 * oublierait de les passer — une perte de conversion que rien ne signalerait.
 * Un défaut à `true` afficherait un bouton menant à une erreur après le clic.
 * Les rendre obligatoires fait échouer la compilation, qui est le seul des
 * trois échecs qu'on remarque.
 */
export function Inscription({
  google,
  microsoft,
}: {
  /** Identifiants Google renseignés sur le serveur. */
  google: boolean;
  /** Identifiants Microsoft renseignés sur le serveur. */
  microsoft: boolean;
}) {
  const params = useSearchParams();

  // ── Retour d'un fournisseur d'identité ────────────────────────────────────
  //
  // Google donne l'adresse et le nom, vérifiés. Il ne donne PAS l'entreprise —
  // et c'est pour cela qu'il ne peut pas court-circuiter tout le parcours : il
  // fait gagner deux champs et l'étape du code, pas davantage.
  const via = params.get("via");
  const parFournisseur = via === "google" || via === "microsoft";

  const [ecran, setEcran] = useState<Ecran>(parFournisseur ? "espace" : "adresse");
  const [email, setEmail] = useState(() => params.get("email") ?? "");
  const [code, setCode] = useState("");
  const [nomComplet, setNomComplet] = useState(() => params.get("nom") ?? "");
  const [entreprise, setEntreprise] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [motDePasseVisible, setMotDePasseVisible] = useState(false);

  const [attente, setAttente] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [verificationActive, setVerificationActive] = useState(true);

  // ── Pas de mot de passe après Google ou Microsoft ─────────────────────────
  //
  // Qui revient d'un fournisseur entrera par lui : lui faire composer un mot de
  // passe (huit caractères, une majuscule, un chiffre, et la règle de Frappe en
  // plus) était l'écran où l'on perdait le plus de monde — 4 retours de Google
  // sur 7 s'y sont arrêtés (relevé du 11/10/2026).
  //
  // ⚠️  Ce n'est qu'un AFFICHAGE : `via` se lit dans l'adresse, donc s'écrit à
  //     la main. C'est le serveur qui décide, d'après la preuve qu'il a en
  //     base ; s'il en réclame un (`mot_de_passe_requis`), le champ revient.
  const [motDePasseReclame, setMotDePasseReclame] = useState(false);
  const sansMotDePasse = parFournisseur && !motDePasseReclame;
  /** La preuve d'adresse n'est plus là : il faut repartir du premier écran. */
  const [aReprendre, setAReprendre] = useState(false);

  const [cree, setCree] = useState<{
    token: string;
    entreprise: string;
    /** Le fournisseur par lequel la personne entrera, si aucun mot de passe n'a été posé. */
    entreePar: "google" | "microsoft" | null;
  } | null>(null);

  // ── Mesure du tunnel ──────────────────────────────────────────────────────
  //
  // Jeton d'onglet, anonyme, jamais transmis ailleurs. Il ne sert qu'à recoller
  // les étapes d'un même visiteur pour savoir où il s'arrête.
  const jetonParcours = useMemo(() => {
    if (typeof window === "undefined") return "";
    try {
      const cle = "nodeos_parcours";
      const existant = sessionStorage.getItem(cle);
      if (existant) return existant;
      const neuf = identifiantLocal()
        .replace(/[^A-Za-z0-9_-]/g, "")
        .slice(0, 32)
        .padEnd(16, "0");
      sessionStorage.setItem(cle, neuf);
      return neuf;
    } catch {
      return "";
    }
  }, []);

  // ── Ni nous, ni qui s'y oppose ───────────────────────────────────────────
  //
  // Un navigateur qui a ouvert l'espace d'exploitation est le nôtre : ses
  // inscriptions d'essai ne sont pas des visiteurs, et les refus qu'il provoque
  // ne disent rien du parcours (l'en-tête le dit au serveur). Et la mesure
  // interne se refuse dans les réglages des cookies : ce comptage en fait
  // partie, il s'y plie.
  const interne = useMemo(() => estInterne() || estPilote(), []);
  const { actif, pret } = useConsentement();
  const mesurable = pret && actif.mesureInterne && !interne;
  const entetes = useMemo(
    () => ({ "Content-Type": "application/json", ...(interne ? { "X-Nodeos-Interne": "1" } : {}) }),
    [interne],
  );

  const noterEtape = useCallback(
    (
      etape: number,
      // Ce qui a été TENTÉ sur cet écran — des faits, jamais leur contenu :
      // « une adresse a été envoyée », pas laquelle.
      faits: { abouti?: boolean; adresseEnvoyee?: boolean; fournisseur?: "google" | "microsoft" } = {},
    ) => {
      if (!jetonParcours || !mesurable) return;
      // D'où la visite est arrivée : établi à la première page de l'onglet.
      const provenance = provenanceDeLOnglet();
      void fetch("/api/telemetrie/inscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jeton: jetonParcours,
          etape,
          via: via ?? undefined,
          ...faits,
          referent: provenance?.referent ?? "",
          campagne: provenance?.campagne ?? "",
        }),
        keepalive: true,
      }).catch(() => {});
    },
    [jetonParcours, via, mesurable],
  );

  const NUMERO: Record<Ecran, number> = useMemo(
    () => ({ adresse: 0, code: 1, espace: 2 }),
    [],
  );

  useEffect(() => {
    noterEtape(NUMERO[ecran]);
  }, [ecran, noterEtape, NUMERO]);

  // ── Écran 1 : l'adresse ───────────────────────────────────────────────────
  async function demanderCode(evenement: React.FormEvent) {
    evenement.preventDefault();
    setErreur(null);
    setAttente(true);
    // AVANT la réponse : c'est la tentative qu'on compte. Si le serveur refuse
    // (adresse déjà prise, envoi impossible), la personne a quand même essayé —
    // et c'est exactement ce que l'ancien chiffre ne distinguait pas.
    noterEtape(NUMERO.adresse, { adresseEnvoyee: true });
    try {
      const r = await fetch("/api/auth/email/code", {
        method: "POST",
        headers: entetes,
        body: JSON.stringify({ email }),
      });
      const corps = (await r.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
        verificationActive?: boolean;
      };
      if (!r.ok) {
        setErreur(corps.message ?? corps.error ?? "Envoi impossible.");
        return;
      }
      // Instance sans messagerie : on ne fait pas attendre un code fantôme.
      if (corps.verificationActive === false) {
        setVerificationActive(false);
        setEcran("espace");
        return;
      }
      setEcran("code");
    } catch {
      setErreur("Le service est momentanément indisponible. Réessayez.");
    } finally {
      setAttente(false);
    }
  }

  // ── Écran 2 : le code ─────────────────────────────────────────────────────
  async function verifierCode(evenement: React.FormEvent) {
    evenement.preventDefault();
    setErreur(null);
    setAttente(true);
    try {
      const r = await fetch("/api/auth/email/code", {
        method: "PUT",
        headers: entetes,
        body: JSON.stringify({ email, code }),
      });
      if (!r.ok) {
        const corps = (await r.json().catch(() => ({}))) as { error?: string };
        setErreur(corps.error ?? "Code incorrect.");
        return;
      }
      setEcran("espace");
    } catch {
      setErreur("Le service est momentanément indisponible. Réessayez.");
    } finally {
      setAttente(false);
    }
  }

  // ── Écran 3 : création ────────────────────────────────────────────────────
  async function creerEspace(evenement: React.FormEvent) {
    evenement.preventDefault();
    setErreur(null);

    if (!nomComplet.trim() || !entreprise.trim()) {
      setErreur("Indiquez votre nom et celui de votre entreprise.");
      return;
    }
    if (!sansMotDePasse && motDePasseFaible(motDePasse)) {
      setErreur(`Mot de passe trop faible. ${REGLE_MOT_DE_PASSE}`);
      return;
    }

    setAttente(true);
    try {
      const r = await fetch("/api/auth/register", {
        method: "POST",
        headers: entetes,
        body: JSON.stringify({
          fullName: nomComplet.trim(),
          email: email.trim().toLowerCase(),
          companyName: entreprise.trim(),
          // Absent après Google ou Microsoft : le serveur n'en pose aucun.
          ...(sansMotDePasse ? {} : { password: motDePasse }),
          // Le reste est volontairement absent : le serveur applique ses
          // valeurs par défaut. Le forfait se choisit en entrant dans l'espace,
          // qui s'ouvre au premier paiement (16/10/2026).
        }),
      });
      if (!r.ok) throw await toApiError(r);

      const data = (await r.json()) as {
        onboardingToken: string;
        companyName: string;
        sansMotDePasse?: boolean;
      };
      noterEtape(NUMERO.espace + 1, { abouti: true });
      setCree({
        token: data.onboardingToken,
        entreprise: data.companyName,
        // Le serveur dit ce qu'il a fait : c'est lui, pas l'adresse de la page,
        // qui sait si un mot de passe a été posé.
        entreePar: data.sansMotDePasse && (via === "google" || via === "microsoft") ? via : null,
      });
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      // Le serveur n'a pas de preuve venue d'un fournisseur pour cette
      // adresse : il faut un mot de passe, le champ revient.
      if (code === "mot_de_passe_requis") setMotDePasseReclame(true);
      // La preuve a expiré, ou n'a pas été obtenue dans ce navigateur : rien
      // sur cet écran ne peut la refaire.
      if (code === "email_non_verifie") setAReprendre(true);
      setErreur(errorMessage(e));
      setAttente(false);
    }
  }

  // ── Après création : l'espace se prépare, on invite ───────────────────────
  if (cree) {
    return <ApresCreation token={cree.token} entreprise={cree.entreprise} entreePar={cree.entreePar} />;
  }

  const slug = slugifyCompany(entreprise);
  const champ =
    "w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-faint transition-colors hover:border-line-strong focus:border-accent focus:outline-none";

  return (
    <div className="space-y-5">
      {/* Trois points, pas une barre de huit : la brièveté du parcours est
          elle-même un argument, autant la montrer. */}
      <div className="flex items-center gap-1.5">
        {(["adresse", "code", "espace"] as const)
          .filter((e) => e !== "code" || (!parFournisseur && verificationActive))
          .map((e) => (
            <span
              key={e}
              className={`h-1 flex-1 rounded-full transition-colors ${
                NUMERO[e] <= NUMERO[ecran] ? "bg-accent" : "bg-surface-2"
              }`}
            />
          ))}
      </div>

      {erreur ? (
        <p
          role="alert"
          className="animate-rise flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{erreur}</span>
        </p>
      ) : null}

      {ecran === "adresse" ? (
        <form onSubmit={demanderCode} className="space-y-4">
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold tracking-tight text-ink">
              Créez votre espace
            </h1>
            <p className="text-sm text-ink-muted">
              Votre adresse professionnelle, et c&apos;est parti. Aucune carte
              bancaire.
            </p>
          </div>

          {/*
            Les deux fournisseurs, comme sur la connexion. Microsoft manquait
            ici depuis la refonte du tunnel : le dos savait déjà pré-remplir
            depuis un compte Entra (`start?action=inscription`), mais aucun
            bouton n'y menait, et Microsoft 365 est le plus répandu des deux
            dans les PME françaises.

            ⚠️  Un bouton n'est rendu que si ses identifiants sont configurés :
                sinon il mène à une erreur APRÈS le clic, ce qui ressemble à
                une panne alors que rien n'est cassé.
          */}
          {(google || microsoft) && (
            <>
              {/* Le clic est compté ICI, à la capture : le bouton quitte la
                  page aussitôt, et qui annule chez le fournisseur ne revient
                  jamais nous dire qu'il avait essayé. */}
              <div className="space-y-2.5">
                {google && (
                  <div onClickCapture={() => noterEtape(NUMERO.adresse, { fournisseur: "google" })}>
                    <BoutonGoogle action="inscription" libelle="Continuer avec Google" />
                  </div>
                )}
                {microsoft && (
                  <div onClickCapture={() => noterEtape(NUMERO.adresse, { fournisseur: "microsoft" })}>
                    <BoutonMicrosoft
                      action="inscription"
                      libelle="Continuer avec Microsoft"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center gap-3">
                <span className="h-px flex-1 bg-line" />
                <span className="text-[11px] uppercase tracking-wider text-ink-faint">
                  ou
                </span>
                <span className="h-px flex-1 bg-line" />
              </div>
            </>
          )}

          <input
            type="email"
            required
            autoFocus
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="vous@entreprise.fr"
            className={champ}
          />

          <button
            type="submit"
            disabled={attente}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-60"
          >
            {attente ? <Loader2 className="size-4 animate-spin" /> : null}
            {attente ? "Envoi…" : "Continuer"}
            {!attente ? <ArrowRight className="size-4" /> : null}
          </button>

          <p className="text-center text-xs text-ink-muted">
            Vous avez déjà un espace ?{" "}
            <a href="/login" className="font-semibold text-accent hover:underline">
              Se connecter
            </a>
          </p>
        </form>
      ) : null}

      {ecran === "code" ? (
        <form onSubmit={verifierCode} className="space-y-4">
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold tracking-tight text-ink">
              Confirmez votre adresse
            </h1>
            <p className="text-sm text-ink-muted">
              Nous avons envoyé un code à six chiffres à{" "}
              <span className="font-medium text-ink">{email}</span>.
            </p>
          </div>

          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="000000"
            className={`${champ} text-center font-mono text-lg tracking-[0.4em]`}
          />

          <button
            type="submit"
            disabled={attente || code.length !== 6}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-60"
          >
            {attente ? <Loader2 className="size-4 animate-spin" /> : null}
            {attente ? "Vérification…" : "Confirmer"}
          </button>

          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => {
                setCode("");
                setErreur(null);
                setEcran("adresse");
              }}
              className="inline-flex items-center gap-1.5 font-medium text-ink-muted hover:text-ink"
            >
              <ArrowLeft className="size-3.5" />
              Changer d&apos;adresse
            </button>
            <button
              type="button"
              disabled={attente}
              onClick={() => {
                setCode("");
                void demanderCode(new Event("submit") as unknown as React.FormEvent);
              }}
              className="font-medium text-ink-muted underline-offset-2 hover:text-ink hover:underline"
            >
              Renvoyer le code
            </button>
          </div>
        </form>
      ) : null}

      {ecran === "espace" ? (
        <form onSubmit={creerEspace} className="space-y-4">
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold tracking-tight text-ink">
              Votre espace
            </h1>
            <p className="text-sm text-ink-muted">
              {sansMotDePasse ? "Deux" : "Trois"} informations, et vos logiciels sont prêts.
            </p>
          </div>

          {parFournisseur ? (
            <p className="flex items-start gap-1.5 text-xs text-ink-muted">
              <Check className="mt-0.5 size-3.5 shrink-0 text-[var(--color-ok)]" />
              <span>
                {email} — adresse vérifiée par {via === "microsoft" ? "Microsoft" : "Google"}.
                {sansMotDePasse
                  ? ` Vous entrerez avec ${via === "microsoft" ? "Microsoft" : "Google"} : aucun mot de passe à retenir.`
                  : null}
              </span>
            </p>
          ) : null}

          {aReprendre ? (
            <a
              href="/register"
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-2"
            >
              <ArrowLeft className="size-4" />
              Reprendre l&apos;inscription
            </a>
          ) : null}

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-ink">Prénom et nom</span>
            <input
              type="text"
              required
              autoFocus={!parFournisseur}
              autoComplete="name"
              value={nomComplet}
              onChange={(e) => setNomComplet(e.target.value)}
              placeholder="Camille Durand"
              className={champ}
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-ink">Nom de l&apos;entreprise</span>
            {/* ⚠️  `autoComplete="off"`, et c'est une PARADE, pas un oubli.

                Le 24/09/2026, un visiteur sous Linux a vu Brave se FERMER en
                tapant ici. C'est un défaut connu de Brave 1.95 / Chromium 153
                (github.com/brave/brave-browser/issues/59220) : les suggestions
                d'adresse « pendant la frappe », actives par défaut dans cette
                version, font échouer une vérification du remplissage
                automatique (`BrowserAutofillManager::DidShowSuggestions`) dès le
                3ᵉ caractère, pour qui a une adresse enregistrée — et c'est le
                processus PRINCIPAL qui s'arrête, donc tout le navigateur. Corrigé
                dans Chromium 154 (Brave 1.96).

                Ce champ était le seul du formulaire sans `autocomplete` : le
                navigateur le laissait ouvert à ces suggestions. `off` ferme ce
                chemin (Chromium n'y entre que si le champ accepte le remplissage
                automatique) ; `organization` ne le fermerait PAS. On perd le
                remplissage du nom de société : c'est le prix, et il est faible.
                Revenir à `organization` quand Chromium 153 aura disparu. */}
            <input
              type="text"
              required
              autoFocus={parFournisseur}
              autoComplete="off"
              value={entreprise}
              onChange={(e) => setEntreprise(e.target.value)}
              placeholder="Atelier du Pont"
              className={champ}
            />
            {/* ── L'adresse qui s'écrit sous les doigts ─────────────────────
                Le moment le plus concret de l'inscription : l'entreprise voit
                SON adresse apparaître. C'est ce que Slack met au centre de son
                parcours, et c'est ce qui transforme un formulaire en espace.

                Police de la page, pas `font-mono` : c'était le premier texte à
                chasse fixe de la page, et il apparaissait à l'instant où Brave
                se fermait (24/09/2026). La cause établie est le remplissage
                automatique (voir le champ ci-dessus) ; retirer la police à
                chasse fixe n'est qu'une précaution, sans coût. */}
            <span className="block min-h-[1.25rem] text-xs text-ink-muted">
              {slug ? (
                <>
                  Votre espace :{" "}
                  <span className="font-medium tabular-nums text-ink">
                    {slug}.{domaineTenant()}
                  </span>
                </>
              ) : (
                "Votre espace aura sa propre adresse."
              )}
            </span>
          </label>

          {sansMotDePasse ? null : (
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-ink">Mot de passe</span>
              <div className="relative">
                <input
                  type={motDePasseVisible ? "text" : "password"}
                  required
                  autoComplete="new-password"
                  value={motDePasse}
                  onChange={(e) => setMotDePasse(e.target.value)}
                  placeholder="••••••••"
                  className={`${champ} pr-11`}
                />
                <button
                  type="button"
                  onClick={() => setMotDePasseVisible((v) => !v)}
                  aria-label={motDePasseVisible ? "Masquer" : "Afficher"}
                  className="absolute inset-y-0 right-0 grid w-11 place-items-center text-ink-faint hover:text-ink-muted"
                >
                  {motDePasseVisible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              <span className="block text-[11px] text-ink-faint">{REGLE_MOT_DE_PASSE}</span>
            </label>
          )}

          <button
            type="submit"
            disabled={attente}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-60"
          >
            {attente ? <Loader2 className="size-4 animate-spin" /> : null}
            {attente ? "Création…" : "Créer mon espace"}
          </button>

          <p className="text-center text-[11px] text-ink-faint">
            {`Votre espace s'ouvre à votre premier paiement : ${OFFRE_ESSENTIEL.premierMois} le premier mois avec ${PLANS.essentiel.labelFr}, sans engagement. Le forfait se change à tout moment.`}
          </p>
        </form>
      ) : null}
    </div>
  );
}

/**
 * Après création : l'espace se prépare, et pendant ce temps on invite.
 *
 * ── Pourquoi les invitations sont ICI et pas avant ──────────────────────────
 *
 * Elles étaient au milieu du tunnel, où elles demandaient les adresses de
 * collègues à quelqu'un qui n'avait encore rien vu — un écran de plus à passer,
 * souvent vide. Ici, l'espace existe, l'attente est de toute façon subie, et
 * l'invitation devient la chose utile à faire de ces deux minutes.
 *
 * C'est aussi ce qui fait de Slack un produit d'équipe dès le premier jour : le
 * compte solitaire ne revient pas, celui qui a invité trois collègues si.
 */
function ApresCreation({
  token,
  entreprise,
  entreePar,
}: {
  token: string;
  entreprise: string;
  entreePar: "google" | "microsoft" | null;
}) {
  const [adresses, setAdresses] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [resultat, setResultat] = useState<{ invitees: string[]; ignorees: string[] } | null>(
    null,
  );

  async function inviter() {
    setEnvoi(true);
    try {
      const emails = adresses
        .split(/[\s,;]+/)
        .map((e) => e.trim())
        .filter(Boolean);
      const r = await fetch("/api/onboarding/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, emails }),
      });
      const corps = (await r.json().catch(() => ({}))) as {
        invitees?: string[];
        ignorees?: string[];
      };
      setResultat({ invitees: corps.invitees ?? [], ignorees: corps.ignorees ?? [] });
      setAdresses("");
    } catch {
      setResultat({ invitees: [], ignorees: [] });
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Tout nouvel espace s'ouvre au premier paiement (16/10/2026) : l'écran le dit. */}
      <OnboardingProgress token={token} companyName={entreprise} entreePar={entreePar} paymentRequired />

      <div className="space-y-3 rounded-2xl border border-line bg-surface p-5">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-ink">
            Invitez votre équipe pendant la préparation
          </h2>
          <p className="text-xs text-ink-muted">
            Elles recevront un lien sécurisé. Vous pourrez en inviter d&apos;autres
            plus tard depuis vos réglages.
          </p>
        </div>

        {resultat ? (
          <div className="space-y-1.5 rounded-xl border border-line bg-surface-2 px-4 py-3">
            {resultat.invitees.length > 0 ? (
              <p className="flex items-start gap-2 text-[13px] text-ink">
                <Check className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" />
                <span>
                  Invitation envoyée à {resultat.invitees.join(", ")}.
                </span>
              </p>
            ) : null}
            {resultat.ignorees.length > 0 ? (
              <p className="text-[13px] text-ink-muted">
                Non envoyées : {resultat.ignorees.join(", ")} — adresse déjà
                utilisée, ou plafond de votre forfait atteint.
              </p>
            ) : null}
          </div>
        ) : null}

        <textarea
          rows={3}
          value={adresses}
          onChange={(e) => setAdresses(e.target.value)}
          placeholder="marie@entreprise.fr, paul@entreprise.fr"
          className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
        />

        <button
          type="button"
          onClick={() => void inviter()}
          disabled={envoi || !adresses.trim()}
          className="flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-60"
        >
          {envoi ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          {envoi ? "Envoi…" : "Envoyer les invitations"}
        </button>
      </div>
    </div>
  );
}
