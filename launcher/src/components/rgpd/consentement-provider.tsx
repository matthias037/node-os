"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  COOKIE_CONSENTEMENT,
  DUREE_CONSENTEMENT_JOURS,
  FINALITES,
  choixParDefaut,
  ecrireConsentement,
  lireConsentement,
  type Consentement,
  type Finalite,
} from "@/lib/rgpd/consentement";

/**
 * État du consentement, partagé par la bannière, la page « Cookies » et le
 * chargeur de mesure d'audience.
 *
 * ── Une seule source, pour une raison précise ───────────────────────────────
 *
 * Trois composants doivent réagir au MÊME instant : la bannière disparaît, la
 * page de préférences se met à jour, et le script de mesure se charge — ou ne se
 * charge pas. Les faire lire le cookie chacun de leur côté produirait des états
 * divergents, dont le plus grave : un script chargé alors que l'utilisateur
 * vient de refuser.
 */

interface ValeurContexte {
  /** `null` tant qu'aucun choix valide n'existe : la bannière doit s'afficher. */
  consentement: Consentement | null;
  /** État effectif, choix exprimé ou valeurs par défaut. */
  actif: Record<Finalite, boolean>;
  /** Vrai une fois le cookie lu — évite d'afficher la bannière en un éclair. */
  pret: boolean;
  enregistrer: (choix: Record<Finalite, boolean>) => void;
  toutAccepter: () => void;
  toutRefuser: () => void;
  /** Rouvre le panneau depuis le pied de page. */
  ouvrirReglages: () => void;
  reglagesOuverts: boolean;
  fermerReglages: () => void;
}

const Contexte = createContext<ValeurContexte | null>(null);

function poserCookie(valeur: string) {
  const expire = new Date(
    Date.now() + DUREE_CONSENTEMENT_JOURS * 86_400_000,
  ).toUTCString();
  // `SameSite=Lax` : le choix doit survivre à un retour depuis Google OAuth.
  // Pas de `HttpOnly` — le navigateur doit pouvoir le lire pour décider de
  // charger, ou non, le script de mesure sans attendre un aller-retour serveur.
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${COOKIE_CONSENTEMENT}=${valeur}; Path=/; Expires=${expire}; SameSite=Lax${secure}`;
}

function lireCookieBrut(): string | null {
  if (typeof document === "undefined") return null;
  const trouve = document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${COOKIE_CONSENTEMENT}=`));
  return trouve ? trouve.slice(COOKIE_CONSENTEMENT.length + 1) : null;
}

export function ConsentementProvider({ children }: { children: React.ReactNode }) {
  const [consentement, setConsentement] = useState<Consentement | null>(null);
  const [pret, setPret] = useState(false);
  const [reglagesOuverts, setReglagesOuverts] = useState(false);

  useEffect(() => {
    // Lu après le montage : le rendu serveur ne connaît pas `document`, et
    // afficher la bannière puis la retirer produirait un clignotement à chaque
    // visite d'un utilisateur ayant déjà choisi.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setConsentement(lireConsentement(lireCookieBrut()));
    setPret(true);
  }, []);

  const enregistrer = useCallback((choix: Record<Finalite, boolean>) => {
    const brut = ecrireConsentement(choix);
    poserCookie(brut);
    setConsentement(lireConsentement(brut));
    setReglagesOuverts(false);
  }, []);

  const toutAccepter = useCallback(() => {
    enregistrer(
      FINALITES.reduce(
        (acc, f) => ({ ...acc, [f.cle]: true }),
        {} as Record<Finalite, boolean>,
      ),
    );
  }, [enregistrer]);

  const toutRefuser = useCallback(() => {
    // « Tout refuser » remet TOUT à faux, y compris la mesure interne pourtant
    // exemptée de consentement : quand quelqu'un refuse tout, il refuse tout.
    // Lui laisser une finalité active parce qu'elle est légalement permise
    // serait respecter la lettre en trahissant le geste.
    enregistrer(
      FINALITES.reduce(
        (acc, f) => ({ ...acc, [f.cle]: false }),
        {} as Record<Finalite, boolean>,
      ),
    );
  }, [enregistrer]);

  const valeur = useMemo<ValeurContexte>(
    () => ({
      consentement,
      actif: consentement?.choix ?? choixParDefaut(),
      pret,
      enregistrer,
      toutAccepter,
      toutRefuser,
      ouvrirReglages: () => setReglagesOuverts(true),
      reglagesOuverts,
      fermerReglages: () => setReglagesOuverts(false),
    }),
    [consentement, pret, enregistrer, toutAccepter, toutRefuser, reglagesOuverts],
  );

  return <Contexte.Provider value={valeur}>{children}</Contexte.Provider>;
}

export function useConsentement(): ValeurContexte {
  const v = useContext(Contexte);
  if (!v) {
    throw new Error("useConsentement doit être utilisé sous <ConsentementProvider>.");
  }
  return v;
}
