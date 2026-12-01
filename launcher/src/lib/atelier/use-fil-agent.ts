"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { notifyCreditsChanged, rafraichirCredits } from "@/lib/api-errors";
import {
  appliquerEvenement,
  attendUnAccord,
  depuisFil,
  gesteRetouche,
  soldeAnnonce,
  type BlocAgent,
  type EvenementBrut,
  type MessageDuFil,
} from "@/lib/atelier/fil";
import type { Origine } from "@/lib/atelier/logiciels";
import { signalerDonneesModifiees } from "@/lib/donnees-modifiees";

/**
 * Parler à l'agent — le même crochet pour l'Atelier et pour l'assistant de
 * chaque logiciel.
 *
 * ── Ce qu'il tient, et pourquoi en un seul endroit ─────────────────────────
 *
 * La conversation ouverte, le fil à l'écran, le flux qui le fait avancer, la
 * décision sur les gestes en attente — et le SOLDE. Chaque événement `credits`
 * du flux est relayé aussitôt à tous les compteurs de la page : un tour débité
 * se voit quand il est débité, pas au rechargement.
 */

export interface ConversationVue {
  id: string;
  titre: string;
  majLe: string;
  enAttente: boolean;
}

export interface NiveauPropose {
  niveau: "faible" | "moyen" | "fort";
  libelle: string;
  credits: number;
  description: string;
}

/** Un fichier choisi par la personne, prêt à partir. */
export interface PieceAEnvoyer {
  nom: string;
  /** Data URL — lue et interprétée par le serveur. */
  contenu: string;
}

export type EtatDuPanneau = "chargement" | "pret" | "hors_forfait" | "indisponible";

/**
 * Lit un flux JSON Lines et rend chaque événement.
 *
 * ⚠️  On ne traite que les lignes ENTIÈRES : un objet JSON coupé entre deux
 *     paquets réseau est illisible, et le jeter perdrait un morceau de réponse
 *     au milieu d'une phrase. Les lignes VIDES sont le battement du serveur :
 *     on les ignore.
 */
export async function lireFluxAgent(
  reponse: Response,
  surEvenement: (e: EvenementBrut) => void,
): Promise<void> {
  if (!reponse.body) return;
  const lecteur = reponse.body.getReader();
  const decodeur = new TextDecoder();
  let tampon = "";

  const traiter = (ligne: string) => {
    if (!ligne.trim()) return;
    try {
      surEvenement(JSON.parse(ligne) as EvenementBrut);
    } catch {
      /* ligne illisible : la suite vaut mieux qu'une erreur sur un fragment */
    }
  };

  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    tampon += decodeur.decode(value, { stream: true });
    const lignes = tampon.split("\n");
    tampon = lignes.pop() ?? "";
    lignes.forEach(traiter);
  }
  traiter(tampon);
}

/**
 * @param actif Faux tant que le panneau est fermé : rien n'est chargé. L'assistant
 *              vit dans le gabarit de chaque logiciel — sans cette garde, chaque
 *              page ouverte ferait une requête pour un panneau que personne n'a
 *              ouvert.
 */
export function useFilAgent(origine: Origine, actif = true) {
  const [etat, setEtat] = useState<EtatDuPanneau>("chargement");
  const [conversations, setConversations] = useState<ConversationVue[]>([]);
  const [niveaux, setNiveaux] = useState<NiveauPropose[]>([]);
  const [email, setEmail] = useState("");
  const [peutPlanifier, setPeutPlanifier] = useState(false);
  const [courante, setCourante] = useState<string | null>(null);
  const [blocs, setBlocs] = useState<BlocAgent[]>([]);
  const [travaille, setTravaille] = useState(false);
  /** « Arrêter » a été cliqué : le travail finit son étape en cours. */
  const [arretDemande, setArretDemande] = useState(false);
  /** La conversation dont le fil est à l'écran : une réponse tardive d'une autre ne doit pas s'y écrire. */
  const affichee = useRef<string | null>(null);
  /** Le travail en cours : sa conversation, et de quoi couper sa connexion. */
  const enCours = useRef<{ conversation: string; connexion: AbortController; coupee: boolean } | null>(null);

  const appliquer = useCallback((e: EvenementBrut) => {
    const solde = soldeAnnonce(e);
    if (solde !== null) {
      notifyCreditsChanged(solde);
      return;
    }
    // Le travail a écrit quelque chose : les écrans ouverts derrière le panneau
    // relisent ce qu'ils affichent, au lieu de montrer l'ancienne valeur.
    if (e.type === "fin" || e.type === "erreur") {
      const ecritures = (e.bilan as { ecritures?: unknown } | undefined)?.ecritures;
      if (typeof ecritures === "number" && ecritures > 0) signalerDonneesModifiees();
    }
    setBlocs((avant) => appliquerEvenement(avant, e));
  }, []);

  const chargerListe = useCallback(async (): Promise<ConversationVue[]> => {
    try {
      const r = await fetch(`/api/atelier/conversations?origine=${encodeURIComponent(origine)}`, {
        cache: "no-store",
      });
      if (r.status === 403) {
        const c = await r.json().catch(() => ({}));
        setEtat(c?.error === "plan_upgrade_required" ? "hors_forfait" : "indisponible");
        return [];
      }
      if (!r.ok) {
        setEtat("indisponible");
        return [];
      }
      const c = await r.json();
      const liste = (c.conversations ?? []) as ConversationVue[];
      setConversations(liste);
      setNiveaux(Array.isArray(c.niveaux) ? (c.niveaux as NiveauPropose[]) : []);
      setEmail(String(c.email ?? ""));
      setPeutPlanifier(Boolean(c.peutPlanifier));
      setEtat("pret");
      return liste;
    } catch {
      setEtat("indisponible");
      return [];
    }
  }, [origine]);

  const ouvrir = useCallback(async (id: string): Promise<void> => {
    affichee.current = id;
    setCourante(id);
    setBlocs([]);
    const r = await fetch(`/api/atelier/conversations/${id}`, { cache: "no-store" }).catch(() => null);
    if (!r || !r.ok || affichee.current !== id) return;
    const c = await r.json().catch(() => ({}));
    if (affichee.current !== id) return;
    setBlocs(depuisFil((c.messages ?? []) as MessageDuFil[]));
  }, []);

  /** Repart d'une page blanche. La conversation naîtra au premier message. */
  const nouvelle = useCallback(() => {
    affichee.current = null;
    setCourante(null);
    setBlocs([]);
  }, []);

  const supprimer = useCallback(
    async (id: string): Promise<void> => {
      const r = await fetch(`/api/atelier/conversations/${id}`, { method: "DELETE" }).catch(() => null);
      if (!r?.ok) return;
      setConversations((c) => c.filter((x) => x.id !== id));
      if (affichee.current === id) nouvelle();
    },
    [nouvelle],
  );

  /** Lit le flux d'une requête et tient l'écran à jour. */
  const suivre = useCallback(
    async (conversation: string, lancer: (signal: AbortSignal) => Promise<Response>): Promise<void> => {
      const travail = { conversation, connexion: new AbortController(), coupee: false };
      enCours.current = travail;
      setTravaille(true);
      setArretDemande(false);
      try {
        const r = await lancer(travail.connexion.signal);
        if (!r.ok && r.headers.get("Content-Type")?.includes("json")) {
          const c = await r.json().catch(() => ({}));
          const message =
            c?.error === "plan_upgrade_required"
              ? "Cet assistant n'est pas compris dans votre forfait."
              : typeof c?.error === "string"
                ? c.error
                : "Le travail n'a pas pu démarrer.";
          setBlocs((p) => [...p, { genre: "erreur", texte: message }]);
          return;
        }
        await lireFluxAgent(r, appliquer);
      } catch {
        // Coupée par « Arrêter » (le serveur n'a pas pu le faire lui-même) :
        // ce n'est pas une panne, et l'écran le dit comme le serveur l'aurait dit.
        setBlocs((p) => [
          ...p,
          travail.coupee
            ? { genre: "agent", texte: "Vous avez arrêté ce travail : seules les étapes ci-dessus ont été faites." }
            : { genre: "erreur", texte: "La connexion s'est interrompue." },
        ]);
        // Le flux s'est coupé : un tour a pu être débité, ou rendu, sans que
        // l'écran l'apprenne. Les compteurs relisent le solde.
        rafraichirCredits();
      } finally {
        if (enCours.current === travail) enCours.current = null;
        setTravaille(false);
        setArretDemande(false);
        void chargerListe();
      }
    },
    [appliquer, chargerListe],
  );

  const envoyer = useCallback(
    async (
      texte: string,
      options: { niveau?: string; chemin?: string; pieces?: PieceAEnvoyer[] } = {},
    ): Promise<boolean> => {
      const consigne = texte.trim();
      const pieces = options.pieces ?? [];
      if ((!consigne && pieces.length === 0) || travaille) return false;

      let id = courante;
      if (!id) {
        const r = await fetch("/api/atelier/conversations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ origine }),
        }).catch(() => null);
        if (!r?.ok) {
          setBlocs((p) => [...p, { genre: "erreur", texte: "La conversation n'a pas pu être ouverte." }]);
          return false;
        }
        id = String((await r.json()).id);
        affichee.current = id;
        setCourante(id);
      }

      setBlocs((p) => [
        ...p,
        {
          genre: "moi",
          texte: consigne || (pieces.length === 1 ? `Voici le fichier « ${pieces[0].nom} ».` : `Voici ${pieces.length} fichiers.`),
          ...(pieces.length ? { pieces: pieces.map((x) => x.nom) } : {}),
        },
      ]);

      await suivre(id, (signal) =>
        fetch(`/api/atelier/conversations/${id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            consigne,
            ...(options.niveau ? { niveau: options.niveau } : {}),
            ...(options.chemin ? { ecran: { chemin: options.chemin } } : {}),
            ...(pieces.length ? { pieces } : {}),
          }),
          signal,
        }),
      );
      return true;
    },
    [courante, origine, suivre, travaille],
  );

  /**
   * Répond à la demande d'accord.
   *
   * ⚠️  Ne part que des IDENTIFIANTS. Ce que chaque geste fera est relu en base
   *     par le serveur : ce qui est accordé est exactement ce qui a été montré.
   */
  const trancher = useCallback(
    async (accord: boolean, gestes?: string[]): Promise<void> => {
      if (!courante || travaille) return;
      await suivre(courante, (signal) =>
        fetch(`/api/atelier/conversations/${courante}/valider`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // Les gestes de la carte, pour un refus aussi : une carte remplacée
          // par une correction, tranchée depuis un autre onglet, est reconnue.
          body: JSON.stringify({ accord, ...(gestes ? { gestes } : {}) }),
          signal,
        }),
      );
    },
    [courante, suivre, travaille],
  );

  /**
   * Le bouton « Arrêter » : le serveur arrête le travail à son prochain point
   * d'arrêt (`arret.ts`), et le flux encore ouvert le dit.
   *
   * ⚠️  S'il répond qu'aucun travail ne tourne chez lui, la connexion est
   *     coupée ici : le serveur l'apprend et s'arrête aussi. Le travail ne doit
   *     jamais continuer parce que la demande d'arrêt s'est perdue.
   */
  const arreter = useCallback(async (): Promise<void> => {
    const travail = enCours.current;
    if (!travail || travail.coupee) return;
    setArretDemande(true);
    const r = await fetch(`/api/atelier/conversations/${travail.conversation}/arreter`, { method: "POST" }).catch(() => null);
    const c = r?.ok ? await r.json().catch(() => ({})) : {};
    if (c?.arrete === true || enCours.current !== travail) return;
    travail.coupee = true;
    travail.connexion.abort();
  }, []);

  /**
   * Retouche à la main l'objet ou le texte d'un geste en attente. Rend `null`
   * si c'est enregistré, sinon ce qui l'a empêché.
   *
   * ⚠️  La carte affiche ensuite ce que le SERVEUR rend — pas ce qui a été
   *     tapé : l'accord porte sur la version relue en base.
   */
  const retoucher = useCallback(
    async (messageId: string, valeurs: Record<string, string>): Promise<string | null> => {
      if (!courante || travaille) return "Attendez la fin du travail en cours.";
      const conversation = courante;
      const r = await fetch(`/api/atelier/conversations/${conversation}/gestes/${messageId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ valeurs }),
      }).catch(() => null);
      if (!r) return "La connexion s'est interrompue : rien n'a été modifié.";
      const c = await r.json().catch(() => ({}));
      if (!r.ok) return typeof c?.error === "string" ? c.error : "La modification n'a pas pu être enregistrée.";
      if (affichee.current === conversation) setBlocs((avant) => gesteRetouche(avant, messageId, c));
      return null;
    },
    [courante, travaille],
  );

  useEffect(() => {
    if (!actif) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture d'un système externe à l'ouverture
    void chargerListe();
  }, [actif, chargerListe]);

  return {
    etat,
    conversations,
    niveaux,
    email,
    peutPlanifier,
    courante,
    blocs,
    travaille,
    arretDemande,
    attenteAccord: attendUnAccord(blocs),
    chargerListe,
    ouvrir,
    nouvelle,
    supprimer,
    envoyer,
    trancher,
    retoucher,
    arreter,
  };
}
