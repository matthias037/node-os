"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight, Check, Compass, Download, FileSpreadsheet, Lightbulb, MousePointerClick, X } from "lucide-react";

import { useAuth } from "@/components/auth/auth-provider";
import { suiviDesVisites } from "@/components/visite/suivi-client";
import { adresseDeLExemple, apercuDe } from "@/config/exemples-visite";
import { VISITES, ciblesDe, type EtapeDeVisite, type Visite } from "@/config/visites";
import {
  INVITATION,
  cheminAVisite,
  decoupe,
  estLaConclusion,
  fenetreNette,
  placerBulle,
  progression,
  sansCible,
  visiteAProposer,
  type Position,
  type Rectangle,
} from "@/lib/visites/parcours";

/**
 * La visite guidée : l'écran se floute, sauf ce qu'on montre.
 *
 * Deux composants, parce qu'ils répondent à deux questions :
 *
 *   • `VisiteGuidee` — QUELLE visite proposer ici, à cette personne ? Elle
 *     demande au serveur ce qui a déjà été vu, et note ce qui vient de l'être ;
 *   • `MoteurDeVisite` — COMMENT la jouer : trouver la cible, flouter le reste,
 *     poser la bulle, attendre le geste. Il ne sait rien de la session, ce qui
 *     permet de le regarder tourner sur la planche de design.
 *
 * ── Montée une fois, tout en haut ───────────────────────────────────────────
 *
 * Elle vit dans le gabarit racine, pas dans une page : une visite « un geste
 * par logiciel » traverse plusieurs écrans (la liste, puis le formulaire), et
 * un composant de page serait démonté au premier clic. Ici elle survit à la
 * navigation, et attend que la cible de l'étape suivante apparaisse.
 *
 * ── Ce qui reste net est VRAIMENT la page ───────────────────────────────────
 *
 * Le voile est découpé autour de la cible (`decoupe`) : ce qu'il ne couvre
 * pas n'est pas une image du bouton, c'est le bouton. Pour
 * une étape « clic », la personne fait le vrai geste. Pour une étape
 * « suivant », un cache transparent empêche de s'en servir : on regarde, et un
 * clic distrait ne fait pas quitter la page au milieu de la visite.
 *
 * ── Elle ne casse jamais rien ───────────────────────────────────────────────
 *
 * Aucune erreur d'ici ne se voit : si le serveur ne dit pas ce qui a déjà été
 * vu, rien n'est proposé ; si la cible d'une étape n'apparaît pas (un écran que
 * cette personne n'a pas), l'étape est sautée, ou la visite s'arrête sans bruit.
 */

/** Temps laissé à la page pour s'afficher avant de proposer une visite. */
const DELAI_PROPOSITION_MS = 700;
/** Temps laissé à la cible d'une étape pour apparaître APRÈS un changement d'écran (une liste qui charge). */
const ATTENTE_CIBLE_MS = 10_000;
/**
 * Le même, quand on n'a pas changé d'écran : la cible est là ou ne le sera pas.
 * Attendre dix secondes un élément que cette personne n'a pas (un bloc d'accueil
 * disparu, un lien réservé au dirigeant) laissait l'écran figé entre deux bulles.
 */
const ATTENTE_SUR_PLACE_MS = 2_000;

/**
 * Après un clic sur « Enregistrer » (une étape « depart »), le temps au moins
 * avant de conclure à un REFUS — un champ obligatoire, une ligne manquante. Le
 * refus se lit au bouton : pendant l'envoi il est occupé (« Enregistrement… »),
 * et il le reste jusqu'au changement d'écran quand tout va bien ; refusé, il
 * redevient cliquable sur le même écran. La vitre se lève alors : la personne
 * doit voir et corriger ce que l'écran lui signale. Sans cela, elle restait
 * devant un formulaire flouté, sans pouvoir rien y faire.
 *
 * ⚠️  Pas une simple minuterie : un enregistrement lent (un serveur chargé) se
 *     serait lu comme un refus.
 */
const DEPART_REFUSE_MS = 800;

/**
 * Le temps, après qu'on a trouvé la cible, pendant lequel l'écran finit de se
 * poser : un panneau qui s'ouvre, une liste qui se charge AU-DESSUS la
 * poussent vers le bas. Pendant ce temps, une cible qui sort de l'écran y est
 * ramenée. Passé ce temps, plus jamais : ce serait contrarier la personne qui
 * fait défiler la page elle-même. Mesuré sur les connecteurs : le bouton « Créer
 * mon lien d'agenda », centré à l'arrivée, finissait à moitié sous le bas de
 * l'écran une fois le panneau chargé.
 */
const MISE_EN_PLACE_MS = 2_500;
/** Temps laissé à la première cible pour s'afficher avant de renoncer à proposer. */
const ATTENTE_PROPOSITION_MS = 3_000;
const LARGEUR_BULLE = 360;

/** L'événement par lequel un écran demande une visite sans changer de page. */
const DEMANDE = "nodeos:visite";

/**
 * Demander une visite — « Visite guidée », dans le menu.
 *
 * Par un événement et non par l'adresse seule : quand on est DÉJÀ sur l'écran
 * de la visite, aller vers `?visite=accueil` ne change pas de page, et rien ne
 * se passerait.
 */
export function demanderVisite(id: string): void {
  window.dispatchEvent(new CustomEvent(DEMANDE, { detail: id }));
}

// ═════════════════════════════════════════════════════════════════════════════
// Quelle visite, pour qui
// ═════════════════════════════════════════════════════════════════════════════

export function VisiteGuidee() {
  const { status } = useAuth();
  const chemin = usePathname();

  /** Ce que la personne a déjà vu. `null` : pas encore su — on ne propose rien. */
  const [vues, setVues] = useState<ReadonlySet<string> | null>(null);
  const [visite, setVisite] = useState<Visite | null>(null);
  /** La visite que la personne a demandé de (re)voir, tant qu'elle n'a pas commencé. */
  const [demande, setDemande] = useState<string | null>(null);
  /** Les visites déjà proposées dans cet onglet : on n'insiste pas, même après une interruption. */
  const proposees = useRef(new Set<string>());
  /** Les logiciels où une visite a déjà été proposée d'office : la suivante attend la prochaine venue. */
  const servis = useRef(new Set<string>());

  // ── Ce qui a déjà été vu ──────────────────────────────────────────────────
  useEffect(() => {
    if (status !== "authenticated" || vues !== null || !cheminAVisite(VISITES, chemin)) return;
    let annule = false;
    // `null` : fermé à cet espace, incertain, ou injoignable — on ne propose rien.
    void suiviDesVisites().then((recu) => {
      if (annule || recu === null) return;
      setVues(new Set(recu.vues));
    });
    return () => {
      annule = true;
    };
  }, [status, vues, chemin]);

  // ── Une visite demandée : par le menu, ou par l'adresse (`?visite=accueil`) ──
  useEffect(() => {
    const surDemande = (e: Event) => setDemande(String((e as CustomEvent<string>).detail ?? ""));
    window.addEventListener(DEMANDE, surDemande);
    // L'adresse est lue une fois arrivé sur l'écran, puis nettoyée : sans cela
    // la visite reprendrait à chaque fois qu'on la termine.
    const minuterie = window.setTimeout(() => {
      const adresse = new URL(window.location.href);
      const voulue = adresse.searchParams.get("visite");
      if (!voulue) return;
      adresse.searchParams.delete("visite");
      window.history.replaceState(null, "", adresse);
      setDemande(voulue);
    }, 0);
    return () => {
      window.removeEventListener(DEMANDE, surDemande);
      window.clearTimeout(minuterie);
    };
  }, [chemin]);

  // ── Proposer la visite de cet écran ───────────────────────────────────────
  useEffect(() => {
    if (status !== "authenticated" || vues === null || visite !== null) return;
    const aJouer = visiteAProposer(VISITES, chemin, vues, demande, servis.current);
    if (!aJouer) return;
    // Une visite demandée se rejoue autant qu'on veut ; une visite proposée
    // d'office ne l'est qu'une fois par onglet.
    const voulue = demande === aJouer.id;
    if (!voulue && proposees.current.has(aJouer.id)) return;

    const debut = Date.now();
    let minuterie = 0;
    const proposer = () => {
      // Un guide joue déjà (l'accompagnement, une formation) : deux vitres
      // l'une sur l'autre ne montreraient plus rien. On attend qu'il finisse.
      if (!voulue && document.body.querySelector(":scope > [data-visite-en-cours]")) {
        minuterie = window.setTimeout(proposer, 1000);
        return;
      }
      // ── Sur l'écran même où elle commence, sa première cible doit être LÀ ──
      //
      // Une messagerie sans boîte, un outil hors du forfait, un assistant qui
      // n'est pas prêt n'ont rien à montrer : « Commencer » ne mènerait nulle
      // part. On lui laisse le temps de s'afficher, puis on renonce sans rien
      // noter — la visite se proposera le jour où l'écran aura de quoi.
      // Demandée, elle se joue quand même : c'est le moteur qui dira ce qui
      // manque.
      const premiere = aJouer.etapes[0];
      // Une visite sans écran de départ commence là où l'on est — l'accueil,
      // l'assistant d'un logiciel : son premier repère doit être sur CET écran.
      const surPlace = aJouer.ouvre === undefined || chemin === aJouer.ouvre;
      if (!voulue && surPlace && premiere && ciblesDe(premiere).length > 0 && !trouverCible(premiere)) {
        if (Date.now() - debut < ATTENTE_PROPOSITION_MS) minuterie = window.setTimeout(proposer, 300);
        return;
      }
      proposees.current.add(aJouer.id);
      // Demandée, une visite ne compte pas : seule une visite proposée d'office
      // fait attendre la suivante du même logiciel.
      if (!voulue) servis.current.add(aJouer.chemin);
      setDemande(null);
      setVisite(aJouer);
    };
    minuterie = window.setTimeout(proposer, voulue ? 0 : DELAI_PROPOSITION_MS);
    return () => window.clearTimeout(minuterie);
  }, [status, vues, visite, chemin, demande]);

  // ── Déconnecté en route : la visite s'efface avec l'écran ─────────────────
  useEffect(() => {
    if (status !== "unauthenticated") return;
    const minuterie = window.setTimeout(() => setVisite(null), 0);
    return () => window.clearTimeout(minuterie);
  }, [status]);

  const noter = useCallback(
    (issue: "faite" | "passee") => {
      if (!visite) return;
      const id = visite.id;
      setVues((p) => new Set([...(p ?? []), id]));
      void fetch("/api/visites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visite: id, etat: issue }),
      }).catch(() => {});
    },
    [visite],
  );
  const fermer = useCallback(() => setVisite(null), []);

  if (!visite) return null;
  return <MoteurDeVisite key={visite.id} visite={visite} surIssue={noter} surFermeture={fermer} />;
}

// ═════════════════════════════════════════════════════════════════════════════
// Comment la jouer
// ═════════════════════════════════════════════════════════════════════════════

/** Le premier élément VISIBLE parmi les cibles de l'étape. */
function trouverCible(etape: EtapeDeVisite): HTMLElement | null {
  for (const nom of ciblesDe(etape)) {
    for (const el of document.querySelectorAll<HTMLElement>(`[data-visite="${nom}"]`)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
  }
  return null;
}

function mesurer(el: HTMLElement): Rectangle {
  const r = el.getBoundingClientRect();
  let [gauche, haut, droite, bas] = [r.left, r.top, r.right, r.bottom];
  // Une liste de choix ouverte DÉBORDE de son champ (le client d'un devis, un
  // article) : elle fait partie de ce qu'on montre. Sans elle, ses propositions
  // restaient sous la vitre, floues et impossibles à cliquer.
  for (const liste of el.querySelectorAll<HTMLElement>('[role="listbox"]')) {
    const l = liste.getBoundingClientRect();
    if (l.width === 0 || l.height === 0) continue;
    [gauche, haut, droite, bas] = [Math.min(gauche, l.left), Math.min(haut, l.top), Math.max(droite, l.right), Math.max(bas, l.bottom)];
  }
  return { x: gauche, y: haut, largeur: droite - gauche, hauteur: bas - haut };
}

/** Le champ que porte une cible de saisie : elle-même, ou le premier qu'elle contient. */
function champDe(el: HTMLElement): HTMLInputElement | HTMLTextAreaElement | null {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el;
  return el.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
}

export function MoteurDeVisite({
  visite,
  surIssue,
  surFermeture,
  directe = false,
}: {
  visite: Visite;
  /** La visite vient d'être suivie jusqu'au bout (« faite ») ou refusée (« passee »). */
  surIssue: (issue: "faite" | "passee") => void;
  /** Il n'y a plus rien à montrer. */
  surFermeture: () => void;
  /**
   * Demandée d'un bouton qui disait déjà ce qu'elle allait faire (« Montrez-moi »
   * de l'accompagnement) : pas de bulle d'invitation, on va à l'écran et la
   * première étape se montre aussitôt.
   */
  directe?: boolean;
}) {
  const [rang, setRang] = useState(directe ? 0 : INVITATION);
  const [cible, setCible] = useState<HTMLElement | null>(null);
  const [rect, setRect] = useState<Rectangle | null>(null);
  const [ecran, setEcran] = useState({ largeur: 0, hauteur: 0 });
  const [position, setPosition] = useState<Position | null>(null);
  const [saisi, setSaisi] = useState(false);
  /** Ce qu'on voulait faire faire n'existe pas sur cet écran : on le dit, et on s'arrête. */
  const [impossible, setImpossible] = useState(false);
  /** « Enregistrer » cliqué, et l'écran n'a pas changé : refusé, la vitre se lève. */
  const [refuse, setRefuse] = useState(false);
  /**
   * Le bouton à cliquer est grisé — « Enregistrer » quand rien n'a changé. On
   * ne demande pas l'impossible : « Suivant » prend sa place. Sans cela, la
   * personne restait devant « À vous : cliquez dessus », sous la vitre.
   */
  const [inactive, setInactive] = useState(false);

  const chemin = usePathname();
  const router = useRouter();
  // Directe : l'écran où elle commence s'ouvre tout de suite, comme « Commencer ».
  const ouverte = useRef(false);
  useEffect(() => {
    if (!directe || ouverte.current) return;
    ouverte.current = true;
    if (visite.ouvre && window.location.pathname !== visite.ouvre) router.push(visite.ouvre);
  }, [directe, visite.ouvre, router]);
  /** Le chemin au moment où l'étape en cours a trouvé sa cible. */
  const cheminDeLEtape = useRef<string | null>(null);
  /** Combien d'étapes ont réellement été montrées. */
  const montrees = useRef(0);
  /** Quand la cible de l'étape a été trouvée (`MISE_EN_PLACE_MS`). */
  const trouveeLe = useRef(0);
  const bulle = useRef<HTMLDivElement>(null);
  const principal = useRef<HTMLButtonElement>(null);

  const invitation = rang === INVITATION;
  const conclusion = estLaConclusion(visite, rang);
  const etape = !invitation && !conclusion && !impossible ? visite.etapes[rang] : null;
  const auMilieu = !etape || ciblesDe(etape).length === 0;

  /** « Pas maintenant », la croix, Échap : on ne la reproposera pas d'office. */
  const passer = useCallback(() => {
    surIssue("passee");
    surFermeture();
  }, [surIssue, surFermeture]);

  const avancer = useCallback(() => {
    if (estLaConclusion(visite, rang + 1)) {
      // Rien n'a pu être montré (aucune cible sur cet écran) : dire « c'est
      // fait » serait faux, et noter la visite la retirerait pour toujours.
      if (montrees.current === 0) {
        surFermeture();
        return;
      }
      // Arrivée à la conclusion : la visite est suivie, quoi qu'il arrive ensuite.
      surIssue("faite");
    }
    cheminDeLEtape.current = null;
    setRang(rang + 1);
    setCible(null);
    setRect(null);
    setPosition(null);
    setRefuse(false);
    setInactive(false);
    setSaisi(false);
  }, [visite, rang, surIssue, surFermeture]);

  // ── Attendre la cible de l'étape ──────────────────────────────────────────
  useEffect(() => {
    if (!etape || cible || ciblesDe(etape).length === 0) return;
    const debut = Date.now();
    let fini = false;
    let minuterie = 0;
    // On vient de changer d'écran (l'ouverture de la visite, ou un clic qui
    // mène ailleurs) : la cible a le droit de mettre du temps. Sinon, non.
    const precedente = rang > 0 ? visite.etapes[rang - 1].avance : null;
    const apresNavigation = rang === 0 ? visite.ouvre !== undefined : precedente === "clic" || precedente === "depart";
    const attente = apresNavigation ? ATTENTE_CIBLE_MS : ATTENTE_SUR_PLACE_MS;
    const chercher = () => {
      if (fini) return;
      // Le geste part de SA liste : tant qu'on n'y est pas arrivé, le bouton
      // « Nouveau » d'une autre liste ne doit pas être pris pour le sien.
      const enRoute = rang === 0 && visite.ouvre !== undefined && window.location.pathname !== visite.ouvre;
      const el = enRoute ? null : trouverCible(etape);
      if (el) {
        el.scrollIntoView({ block: "center", inline: "nearest" });
        trouveeLe.current = Date.now();
        cheminDeLEtape.current = window.location.pathname;
        montrees.current += 1;
        setCible(el);
        return;
      }
      if (Date.now() - debut > attente) {
        // Montrer ce qui n'existe pas : on passe. Faire cliquer ce qui a DÉJÀ
        // été cliqué (le panneau de l'assistant était ouvert) : on passe aussi.
        // Sinon, ce qu'on voulait faire faire manque à cette personne : on le
        // dit, plutôt que de la laisser devant un écran où rien ne se passe.
        const suivante = visite.etapes[rang + 1];
        if (sansCible(etape, suivante !== undefined && trouverCible(suivante) !== null) === "suite") avancer();
        else {
          surIssue("passee");
          setImpossible(true);
        }
        return;
      }
      minuterie = window.setTimeout(chercher, 150);
    };
    minuterie = window.setTimeout(chercher, 0);
    return () => {
      fini = true;
      window.clearTimeout(minuterie);
    };
  }, [etape, cible, avancer, surIssue, rang, visite]);

  // ── Suivre la cible : elle bouge quand on fait défiler ou qu'on redimensionne ──
  useEffect(() => {
    let image = 0;
    const relever = () => {
      window.cancelAnimationFrame(image);
      image = window.requestAnimationFrame(() => {
        setEcran({ largeur: window.innerWidth, hauteur: window.innerHeight });
        if (!cible) return;
        // La cible a quitté la page (navigation) : on attend la suivante.
        if (!cible.isConnected) {
          setCible(null);
          setRect(null);
          return;
        }
        const r = mesurer(cible);
        // L'écran se pose encore et l'a poussée hors de vue : on la ramène.
        if (Date.now() - trouveeLe.current < MISE_EN_PLACE_MS && (r.y < 0 || r.y + r.hauteur > window.innerHeight)) {
          cible.scrollIntoView({ block: "center", inline: "nearest" });
          return;
        }
        setRect(r);
        setInactive(cible.matches(":disabled, [aria-disabled='true']"));
      });
    };
    relever();
    window.addEventListener("resize", relever);
    window.addEventListener("scroll", relever, true);
    const observateur = cible ? new ResizeObserver(relever) : null;
    if (cible) observateur?.observe(cible);
    // Une liste de choix qui s'ouvre dans la cible ne la redimensionne pas.
    const ouvertures = cible ? new MutationObserver(relever) : null;
    if (cible) ouvertures?.observe(cible, { childList: true, subtree: true });
    // Un défilement adouci, une image qui finit de charger : la cible bouge
    // sans qu'aucun événement ne le dise. On relève aussi à intervalle.
    const veille = window.setInterval(relever, 400);
    return () => {
      window.cancelAnimationFrame(image);
      window.removeEventListener("resize", relever);
      window.removeEventListener("scroll", relever, true);
      observateur?.disconnect();
      ouvertures?.disconnect();
      window.clearInterval(veille);
    };
  }, [cible]);

  // ── Le vrai geste : un clic sur la cible fait avancer ─────────────────────
  useEffect(() => {
    if (etape?.avance !== "clic" || !cible) return;
    const surClic = (e: MouseEvent) => {
      if (e.target instanceof Node && cible.contains(e.target)) avancer();
    };
    // En capture : un lien qui change de page démonte parfois sa cible avant
    // que l'événement ne remonte.
    document.addEventListener("click", surClic, true);
    return () => document.removeEventListener("click", surClic, true);
  }, [etape, cible, avancer]);

  // ── L'enregistrement refusé : l'écran n'a pas changé, on lève la vitre ────
  useEffect(() => {
    if (etape?.avance !== "depart" || !cible) return;
    let veille = 0;
    const surClic = (e: MouseEvent) => {
      if (!(e.target instanceof Node) || !cible.contains(e.target)) return;
      const avant = window.location.pathname;
      const debut = Date.now();
      window.clearInterval(veille);
      veille = window.setInterval(() => {
        if (window.location.pathname !== avant) return window.clearInterval(veille);
        const occupe = cible.matches(":disabled") || cible.getAttribute("aria-busy") === "true";
        if (!occupe && Date.now() - debut >= DEPART_REFUSE_MS) {
          window.clearInterval(veille);
          setRefuse(true);
        }
      }, 200);
    };
    document.addEventListener("click", surClic, true);
    return () => {
      document.removeEventListener("click", surClic, true);
      window.clearInterval(veille);
    };
  }, [etape, cible]);

  // ── L'enregistrement : l'étape n'est finie que lorsque l'écran a changé ───
  useEffect(() => {
    if (etape?.avance !== "depart" || cheminDeLEtape.current === null) return;
    if (chemin === cheminDeLEtape.current) return;
    const minuterie = window.setTimeout(avancer, 0);
    return () => window.clearTimeout(minuterie);
  }, [etape, chemin, avancer]);

  // ── La saisie : « Suivant » s'ouvre quand le champ n'est plus vide ────────
  useEffect(() => {
    if (etape?.avance !== "saisie" || !cible) return;
    const champ = champDe(cible);
    if (!champ) return;
    const lire = () => setSaisi(champ.value.trim() !== "");
    // Le champ peut être déjà rempli (une visite revue) : on le lit d'abord.
    const minuterie = window.setTimeout(lire, 0);
    champ.focus({ preventScroll: true });
    champ.addEventListener("input", lire);
    return () => {
      window.clearTimeout(minuterie);
      champ.removeEventListener("input", lire);
    };
  }, [etape, cible]);

  // ── Échap ferme ───────────────────────────────────────────────────────────
  useEffect(() => {
    const surTouche = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // À la dernière carte, l'issue est déjà notée : on ferme seulement.
      if (conclusion || impossible) surFermeture();
      else passer();
    };
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [conclusion, impossible, passer, surFermeture]);

  // ── Poser la bulle, une fois sa taille connue ─────────────────────────────
  useLayoutEffect(() => {
    if (!bulle.current || ecran.largeur === 0) return;
    if (!auMilieu && !rect) return;
    const b = bulle.current.getBoundingClientRect();
    setPosition(placerBulle(auMilieu ? null : rect, { largeur: b.width, hauteur: b.height }, ecran, { dessusDabord: etape?.avance === "saisie" }));
  }, [rang, rect, ecran, auMilieu, saisi, etape]);

  // Le bouton principal prend le curseur — sauf pendant une saisie, où il
  // l'enlèverait au champ qu'on demande justement de remplir.
  useEffect(() => {
    if (position && etape?.avance !== "saisie") principal.current?.focus({ preventScroll: true });
  }, [position, etape, rang]);

  if (typeof document === "undefined") return null;
  // Une cible attendue et pas encore là : rien à l'écran, la page reste libre.
  if (!auMilieu && !rect) return null;

  const nette = !auMilieu && rect ? fenetreNette(rect, ecran) : null;
  /** C'est à la personne d'agir sur la page : il n'y a pas de bouton « Suivant ». */
  const aLaPersonne = (etape?.avance === "clic" && !inactive) || etape?.avance === "depart";
  const titre = impossible
    ? "La visite s'arrête ici"
    : invitation
      ? visite.titre
      : conclusion
        ? "C'est fait"
        : refuse
          ? "Il manque quelque chose"
          : etape!.titre;
  const texte = refuse && etape
    ? "L'écran dit ce qui manque : complétez-le, puis enregistrez de nouveau."
    : impossible
    ? (visite.introuvable ??
      "Ce que je voulais vous montrer n'est pas disponible sur votre compte. S'il vous manque un droit, votre dirigeant peut vous l'ouvrir.")
    : invitation
      ? visite.invitation
      : conclusion
        ? visite.conclusion
        : etape!.texte;
  /** La dernière carte : il ne reste qu'à fermer. */
  const fin = conclusion || impossible;
  const commencer = () => {
    // Le geste part d'un écran précis : on y va pour la personne.
    if (visite.ouvre && chemin !== visite.ouvre) router.push(visite.ouvre);
    avancer();
  };

  return createPortal(
    <div className="print:hidden" data-visite-en-cours={visite.id}>
      {/* ── Le voile : flou partout, sauf sur ce qu'on montre ─────────────── */}
      {/* UN voile, découpé autour de la cible : ce qui est découpé laisse passer
          le clic — c'est le vrai bouton qu'on voit, pas son image. */}
      {/* Refusé : plus de vitre — tout le formulaire redevient lisible et libre. */}
      {refuse ? null : (
        <div
          aria-hidden
          className={`fixed inset-0 z-[200] bg-ink/45 backdrop-blur-[3px] ${nette ? "" : "animate-fade"}`}
          style={nette ? { clipPath: `path(evenodd, "${decoupe(nette, ecran)}")` } : undefined}
        />
      )}

      {nette ? (
        <>
          {/* Le cadre de ce qu'on montre. Il palpite quand c'est à la personne d'agir. */}
          <div
            aria-hidden
            className={`pointer-events-none fixed z-[201] rounded-xl ring-[3px] ring-accent ${aLaPersonne ? "motion-safe:animate-pulse" : ""}`}
            style={{ left: nette.x, top: nette.y, width: nette.largeur, height: nette.hauteur }}
          />
          {/* On regarde, on ne touche pas : seule une étape « clic » ou « saisie » laisse la cible libre. */}
          {etape?.avance === "suivant" ? (
            <div aria-hidden className="fixed z-[201]" style={{ left: nette.x, top: nette.y, width: nette.largeur, height: nette.hauteur }} />
          ) : null}
        </>
      ) : null}

      {/* ── La bulle ──────────────────────────────────────────────────────── */}
      <div
        ref={bulle}
        role="dialog"
        aria-labelledby="visite-titre"
        aria-describedby="visite-texte"
        className={`fixed z-[202] rounded-2xl border border-line bg-surface p-5 shadow-2xl ${position ? "animate-pop" : "invisible"}`}
        style={{ left: position?.x ?? 0, top: position?.y ?? 0, width: `min(${LARGEUR_BULLE}px, calc(100vw - 24px))` }}
      >
        {!fin ? (
          <button
            type="button"
            onClick={passer}
            aria-label="Fermer la visite"
            className="absolute right-3 top-3 grid size-8 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-surface-hover hover:text-ink"
          >
            <X className="size-4" />
          </button>
        ) : null}

        <div className="flex items-start gap-3 pr-8">
          <span className={`grid size-10 shrink-0 place-items-center rounded-xl text-white ${conclusion ? "bg-[var(--color-ok)]" : "bg-accent"}`} aria-hidden>
            {conclusion ? <Check className="size-5" /> : aLaPersonne ? <MousePointerClick className="size-5" /> : <Compass className="size-5" />}
          </span>
          <div className="min-w-0">
            <h2 id="visite-titre" className="text-base font-bold leading-snug text-ink">
              {titre}
            </h2>
            <p id="visite-texte" aria-live="polite" className="mt-1 text-sm leading-relaxed text-ink-muted">
              {texte}
            </p>
          </div>
        </div>

        {/* Un fichier concret : ses premières lignes, et de quoi le télécharger. */}
        {etape?.exemple ? <ExempleDansLaBulle exemple={etape.exemple} /> : null}

        {/* Ce qu'il faut savoir de plus : seulement sur les fonctions compliquées. */}
        {etape?.explication ? (
          <p className="mt-3 flex items-start gap-2 rounded-xl bg-accent-soft px-3 py-2.5 text-[13px] leading-relaxed text-ink">
            <Lightbulb className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
            <span>{etape.explication}</span>
          </p>
        ) : null}

        <div className="mt-4 flex items-center gap-3">
          {/* Où l'on en est : un point par étape, pas un chiffre à lire. */}
          {etape ? (
            <span className="flex items-center gap-1.5" role="img" aria-label={`Étape ${progression(visite, rang)}`}>
              {visite.etapes.map((_, i) => (
                <span key={i} className={`h-1.5 rounded-full transition-all ${i === rang ? "w-5 bg-accent" : i < rang ? "w-1.5 bg-accent/50" : "w-1.5 bg-line-strong"}`} />
              ))}
            </span>
          ) : null}

          <div className="ml-auto flex items-center gap-2">
            {invitation ? (
              <button type="button" onClick={passer} className="rounded-lg px-3 py-2 text-sm font-medium text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink">
                Pas maintenant
              </button>
            ) : null}

            {aLaPersonne ? (
              <span className="text-xs font-semibold text-accent">À vous : cliquez dessus</span>
            ) : (
              <button
                ref={principal}
                type="button"
                onClick={fin ? surFermeture : invitation ? commencer : avancer}
                disabled={etape?.avance === "saisie" && !saisi}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-40"
              >
                {invitation ? "Commencer" : fin ? "Terminer" : "Suivant"}
                {!fin ? <ArrowRight className="size-4" /> : null}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Le fichier d'exemple d'une étape : trois lignes d'un vrai classeur, comme on
 * les verrait dans un tableur, et un lien pour le télécharger.
 *
 * ⚠️  Le lien TÉLÉCHARGE, il ne joint rien à l'assistant : c'est la personne
 *     qui décidera de le lui donner — et de dépenser un crédit. Une visite ne
 *     le fait jamais pour elle.
 */
function ExempleDansLaBulle({ exemple }: { exemple: NonNullable<EtapeDeVisite["exemple"]> }) {
  const apercu = apercuDe(exemple);
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-line">
      <p className="flex items-center gap-1.5 border-b border-line bg-surface-2 px-2.5 py-1.5 text-[11px] font-semibold text-ink">
        <FileSpreadsheet className="size-3.5 shrink-0 text-[var(--color-ok)]" aria-hidden />
        <span className="min-w-0 truncate">{exemple.nom}</span>
        <span className="ml-auto shrink-0 font-normal text-ink-muted">{exemple.contenu}</span>
      </p>
      <table className="w-full table-fixed text-left text-[11px]">
        {/* La première colonne porte le nom — une entreprise, une désignation, une tâche : elle a la place. */}
        <colgroup>
          {apercu.colonnes.map((c, i) => (
            <col key={c} className={i === 0 ? "w-[44%]" : undefined} />
          ))}
        </colgroup>
        <thead>
          <tr className="text-ink-muted">
            {apercu.colonnes.map((c) => (
              <th key={c} scope="col" className="truncate border-b border-line px-2.5 py-1 font-medium">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {apercu.lignes.map((ligne, i) => (
            <tr key={i} className="text-ink">
              {ligne.map((cellule, j) => (
                <td key={j} className="truncate border-b border-line px-2.5 py-1">
                  {cellule}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] text-ink-muted">
        <span>{`… et ${apercu.autres} autres lignes`}</span>
        <a
          href={adresseDeLExemple(exemple)}
          download={exemple.nom}
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold text-accent-strong underline-offset-2 hover:underline"
        >
          <Download className="size-3.5" aria-hidden />
          Télécharger l&apos;exemple
        </a>
      </p>
    </div>
  );
}
