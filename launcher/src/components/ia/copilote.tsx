"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Clock, Loader2, Maximize2, Minimize2, Paperclip, Plus, Send, Square, Trash2, X } from "lucide-react";
import { useGrandEcran } from "@/lib/use-media";
import { MarkdownSimple } from "@/components/erp/markdown-simple";
import { FilAgent } from "@/components/ia/fil-agent";
import { useFilAgent, type PieceAEnvoyer } from "@/lib/atelier/use-fil-agent";
import { useSoldeCredits } from "@/lib/use-solde-credits";
import { Constats } from "@/components/ia/constats";
import { useConstats } from "@/lib/veille/use-constats";
import type { BlocAgent } from "@/lib/atelier/fil";
import type { Logiciel } from "@/lib/atelier/logiciels";
import {
  listerConversations as listerAnciennes,
  chargerFil as chargerAncienFil,
  type ModuleIA,
} from "@/lib/ia/memoire-client";
import { MODULES_IA } from "@/config/modules-ia";

/**
 * L'assistant « node IA » d'un logiciel — UN SEUL, partagé par tous.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUI A CHANGÉ LE 01/10/2026 : L'ASSISTANT TRAVAILLE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Ce panneau parlait à la plateforme d'agents, qui choisissait ses lectures par
 * mots-clés AVANT d'appeler le modèle, et rendait des cartes à cliquer. Il ne
 * lisait pas une fiche qu'on lui nommait, ne voyait jamais le résultat d'un
 * geste, n'enchaînait rien. Le propriétaire l'a résumé d'une capture : à
 * « prépare un mail à Paul Legrand », il proposait de créer la piste — elle
 * existait.
 *
 * Il passe désormais par la MÊME boucle d'outils que l'Atelier d'Autopilot
 * (`lib/atelier/boucle`) : il cherche, lit, écrit, relit ce qu'il a écrit, et
 * demande un accord — une fois, pour tous les gestes — avant ce qui sort de
 * l'entreprise ou porte un montant. Mêmes outils, même frontière, mêmes droits :
 * ceux de la personne.
 *
 * ── Ce que ce fichier garde, et ce qu'il a rendu ───────────────────────────
 *
 * Il garde ce qui est propre à un PANNEAU : le bouton flottant, la fenêtre qui
 * se détache et se redimensionne, le dépôt de fichiers, l'historique. Tout le
 * reste — lire le flux, tenir le fil, relayer le solde de crédits — vit dans
 * `useFilAgent` et `FilAgent`, que l'Atelier utilise aussi.
 *
 * ── Les crédits ───────────────────────────────────────────────────────────
 *
 * Une sollicitation coûtait 3 crédits d'avance, plus un « plan » facturé à
 * part, que la réponse aboutisse ou non — et le compteur ne bougeait pas avant
 * le rechargement de la page. Désormais : un crédit par étape de travail, rendu
 * si l'étape n'a rien produit ; le solde de l'en-tête suit chaque débit ; et
 * chaque réponse dit ce qu'elle a coûté.
 */

/** Le contrat d'un logiciel avec son assistant. */
export interface ProfilCopilote {
  /**
   * Le logiciel — et le module sous lequel ses anciennes conversations sont
   * rangées (`ia_conversations.module`). TYPÉ, et non une chaîne : le
   * 15/09/2026, « crm » était refusé par la route des conversations, et un
   * transtypage le cachait.
   */
  // Un assistant né après le 1er octobre 2026 (le marketing) n'a pas d'anciennes
  // conversations : son logiciel n'est pas un `ModuleIA`, et rien n'est relu.
  prefixe: Logiciel;
  /** Titre affiché en tête du panneau. */
  titre: string;
  /**
   * Ce que l'on propose à la personne qui ouvre le panneau.
   *
   * ⚠️  Uniquement ce que l'assistant SAIT faire, vérifié sur un vrai site. Le
   *     premier geste offert ne doit jamais être un échec garanti.
   */
  suggestions?: readonly string[];
  /** Ce que l'on propose quand une fiche est ouverte : « cette piste », « ce devis ». */
  suggestionsFiche?: readonly string[];
  /**
   * Le niveau choisi à l'ouverture, QUAND il est servi. « fort » pour un
   * assistant dont le travail est de chercher, juger et rédiger pour des
   * inconnus ; s'il n'est pas proposé, le panneau retombe sur « Standard ».
   */
  niveauParDefaut?: "moyen" | "fort";
}

/** Plafond par pièce jointe. Au-delà, la passerelle refuse la requête. */
const TAILLE_MAX = 4 * 1024 * 1024;
const PIECES_MAX = 4;
const FORMATS = ".xlsx,.csv,.pdf,.txt";

interface AncienneConversation {
  id: string;
  titre: string;
  date: string;
}

export function Copilote({
  profil,
  barreMobile = true,
}: {
  profil: ProfilCopilote;
  /**
   * Conservés pour les gabarits qui les passent encore. Les écrans retirés et
   * les logiciels du forfait sont désormais relus PAR LE SERVEUR à chaque
   * demande : il n'a plus à croire ce que le navigateur lui en dit.
   */
  ecransRetires?: readonly string[];
  basesAutorisees?: readonly string[];
  /**
   * Vrai quand le gabarit porte la barre de raccourcis du bas : le bouton
   * flottant se place au-dessus d'elle. La messagerie, sans barre, le laisse
   * au ras du bord.
   */
  barreMobile?: boolean;
}) {
  // ⚠️  DESTRUCTURÉ IMMÉDIATEMENT : les crochets ne dépendent que de chaînes,
  //     jamais de l'objet `profil`, qu'un appelant pourrait recréer à chaque
  //     rendu — une dépendance sur lui relancerait les effets en boucle.
  const { prefixe: origine, titre: titreAssistant } = profil;

  const [ouvert, setOuvert] = useState(false);
  const [flottant, setFlottant] = useState(false);
  // ⚠️  Le mode flottant n'existe qu'à partir de 1024 px : un panneau de
  //     380 px détaché sur un écran de 390 px sortirait du cadre, et ses
  //     poignées de redimensionnement à la souris n'ont pas d'équivalent au
  //     doigt. Sous ce seuil, `flottant` reste mémorisé mais ne s'applique pas.
  const grandEcran = useGrandEcran();
  const flotte = flottant && grandEcran;
  const [cadre, setCadre] = useState({ x: 0, y: 0, l: 440, h: 640 });

  const [historique, setHistorique] = useState(false);
  const [saisie, setSaisie] = useState("");
  const [niveau, setNiveau] = useState<string>(profil.niveauParDefaut ?? "moyen");
  const [fichiers, setFichiers] = useState<PieceAEnvoyer[]>([]);
  const [refusFichier, setRefusFichier] = useState<string | null>(null);
  const [survolDepot, setSurvolDepot] = useState(false);

  // Les conversations de l'ancien assistant : relues, jamais poursuivies.
  const [anciennes, setAnciennes] = useState<AncienneConversation[]>([]);
  const [ancienne, setAncienne] = useState<{ titre: string; blocs: BlocAgent[] } | null>(null);

  // Rien n'est chargé tant que le panneau est fermé : il vit dans le gabarit de
  // chaque logiciel, donc sur chaque page.
  const agent = useFilAgent(origine, ouvert);
  const { blocs, travaille, attenteAccord, conversations, courante, niveaux, etat, ouvrir: ouvrirFil } = agent;
  const solde = useSoldeCredits();
  // La veille, elle, est lue dès l'arrivée dans le logiciel : c'est elle qui dit
  // s'il y a quelque chose à voir AVANT qu'on ouvre le panneau.
  const { constats } = useConstats(origine);

  const chemin = usePathname();
  const requete = useSearchParams();

  // ── L'écran, AVEC sa chaîne de requête ──────────────────────────────────
  //
  // ⚠️  `usePathname()` seul rend « /mail », jamais « /mail?message=3f7a ».
  //     L'assistant recevrait le nom de l'écran sans ce qu'on y regarde : sur
  //     la messagerie, « réponds à ce message » n'a aucun sens sans le message.
  //
  //     C'est une ADRESSE qui part, rien d'autre. Le serveur la rapproche de son
  //     registre d'écrans pour savoir quelle fiche est ouverte : un libellé
  //     composé ici finirait dans la consigne donnée au modèle.
  const parametres = requete.toString();
  const ecran = parametres ? `${chemin}?${parametres}` : chemin;
  // Une fiche est ouverte quand l'adresse va au-delà de la liste — ou, pour la
  // messagerie, quand un message est désigné.
  const surUneFiche =
    requete.has("message") ||
    (chemin.split("/").filter(Boolean).length >= 3 && !/\/(nouveau|nouvelle)$/.test(chemin));

  const filRef = useRef<HTMLDivElement>(null);
  const inputFichier = useRef<HTMLInputElement>(null);
  const restauree = useRef(false);

  // ── À l'ouverture : la dernière conversation ────────────────────────────
  //
  // ⚠️  UNE FOIS, et non « tant qu'aucune conversation n'est ouverte ». Une
  //     garde sur l'état rouvrait la dernière conversation dès qu'on cliquait
  //     « Nouvelle conversation » : le bouton semblait ne rien faire
  //     (16/09/2026). Le garde est un ref — une conversation neuve reste neuve.
  useEffect(() => {
    if (etat !== "pret" || restauree.current) return;
    restauree.current = true;
    const derniere = conversations[0];
    if (derniere && !courante) void ouvrirFil(derniere.id);
  }, [etat, conversations, courante, ouvrirFil]);

  useEffect(() => {
    filRef.current?.scrollTo({ top: filRef.current.scrollHeight, behavior: "smooth" });
  }, [blocs, travaille, ancienne]);

  useEffect(() => {
    if (!ouvert) return;
    function auClavier(e: KeyboardEvent) {
      if (e.key === "Escape") setOuvert(false);
    }
    document.addEventListener("keydown", auClavier);
    return () => document.removeEventListener("keydown", auClavier);
  }, [ouvert]);

  // Un niveau qui n'est plus servi ne reste pas choisi.
  const niveauRetenu = niveaux.some((n) => n.niveau === niveau) ? niveau : (niveaux[0]?.niveau ?? "moyen");
  const prixDuNiveau = niveaux.find((n) => n.niveau === niveauRetenu)?.credits ?? 1;

  /**
   * Déplacement et redimensionnement.
   *
   * Les écouteurs vivent sur `document`, pas sur la poignée : une souris qui
   * sort du panneau pendant le glissement doit continuer à le piloter, sinon
   * il se fige dès qu'on va un peu vite.
   */
  const glisser = useCallback(
    (e: React.MouseEvent, mode: "deplacer" | "e" | "s" | "se") => {
      if (!flottant || !grandEcran) return;
      e.preventDefault();
      // Souris et cadre TENUS SÉPARÉMENT : fusionnés, les coordonnées du cadre
      // écrasaient celles de la souris, et la fenêtre sautait au premier pixel.
      const souris = { x: e.clientX, y: e.clientY };
      const depart = { ...cadre };

      function auMouvement(ev: MouseEvent) {
        const dx = ev.clientX - souris.x;
        const dy = ev.clientY - souris.y;
        if (mode === "deplacer") {
          setCadre({ ...depart, x: depart.x + dx, y: depart.y + dy });
          return;
        }
        setCadre({
          x: depart.x,
          y: depart.y,
          l: mode === "s" ? depart.l : Math.max(340, depart.l + dx),
          h: mode === "e" ? depart.h : Math.max(360, depart.h + dy),
        });
      }
      function auRelachement() {
        document.removeEventListener("mousemove", auMouvement);
        document.removeEventListener("mouseup", auRelachement);
      }
      document.addEventListener("mousemove", auMouvement);
      document.addEventListener("mouseup", auRelachement);
    },
    [flottant, grandEcran, cadre],
  );

  function nouvelleConversation() {
    agent.nouvelle();
    setAncienne(null);
    setFichiers([]);
    setRefusFichier(null);
    setHistorique(false);
  }

  async function ouvrirConversation(id: string) {
    setAncienne(null);
    setHistorique(false);
    await agent.ouvrir(id);
  }

  /** Une conversation de l'ancien assistant : son texte, et rien à poursuivre. */
  async function ouvrirAncienne(c: AncienneConversation) {
    setHistorique(false);
    const fil = await chargerAncienFil(c.id);
    setAncienne({
      titre: c.titre,
      blocs: fil.map((m) => ({ genre: m.role === "user" ? "moi" : "agent", texte: m.contenu }) as BlocAgent),
    });
  }

  function basculerHistorique() {
    if (!historique) {
      // Relues au moment d'afficher : elles vivent sur le serveur.
      void agent.chargerListe();
      // ⚠️  Seulement pour un logiciel qui AVAIT un assistant avant : la route
      //     des anciennes conversations refuse (400) un module qu'elle ne
      //     connaît pas — voir `config/modules-ia.ts`.
      if ((MODULES_IA as readonly string[]).includes(origine)) {
        void listerAnciennes(origine as ModuleIA).then((l) =>
          setAnciennes(l.map((c) => ({ id: c.id, titre: c.titre, date: c.majLe }))),
        );
      }
    }
    setHistorique((h) => !h);
  }

  /** Les fichiers choisis, lus en data URL : c'est le serveur qui les interprète. */
  function ajouterFichiers(liste: FileList | null) {
    if (!liste) return;
    setRefusFichier(null);
    for (const fichier of Array.from(liste)) {
      if (fichier.size > TAILLE_MAX) {
        setRefusFichier(`« ${fichier.name} » dépasse 4 Mo et n'a pas été joint.`);
        continue;
      }
      if (!FORMATS.split(",").some((ext) => fichier.name.toLowerCase().endsWith(ext))) {
        setRefusFichier(`« ${fichier.name} » : ce format n'est pas lu. Joignez un .xlsx, .csv, .pdf ou .txt.`);
        continue;
      }
      const lecteur = new FileReader();
      lecteur.onload = () => {
        if (typeof lecteur.result !== "string") return;
        const contenu = lecteur.result;
        setFichiers((f) =>
          f.length >= PIECES_MAX || f.some((x) => x.nom === fichier.name) ? f : [...f, { nom: fichier.name, contenu }],
        );
      };
      lecteur.readAsDataURL(fichier);
    }
  }

  async function envoyer() {
    const texte = saisie.trim();
    // ⚠️  Plus de refus quand une carte attend : un message écrit à ce moment
    //     est une CORRECTION — la carte devient caduque et l'assistant refait
    //     les gestes avec elle (sa demande du 17/10/2026).
    if ((!texte && fichiers.length === 0) || travaille) return;
    const jointes = fichiers;
    setSaisie("");
    setFichiers([]);
    setRefusFichier(null);
    setAncienne(null);
    await agent.envoyer(texte, { niveau: niveauRetenu, chemin: ecran, pieces: jointes });
  }

  if (!ouvert) {
    return (
      <button
        type="button"
        onClick={() => setOuvert(true)}
        title={
          constats.length > 0
            ? `node IA — ${constats.length} constat${constats.length > 1 ? "s" : ""} à regarder`
            : "Ouvrir node IA"
        }
        aria-label="Ouvrir l'assistant node IA"
        // Les repères de la visite guidée de l'assistant (`config/visites.ts`).
        // Celui-ci est le seul qu'elle fait CLIQUER : il ouvre le panneau, rien d'autre.
        //
        // Pas de condition sur le forfait : l'assistant d'un logiciel est compris
        // dès que le logiciel l'est, et le gabarit renvoie à l'accueil qui ne l'a pas.
        // (Fermé, le panneau ne sait d'ailleurs rien de son état : il ne charge
        // rien avant d'être ouvert.)
        data-visite="copilote-bouton"
        // ⚠️  PAS d'`overflow-hidden` ici (18/10/2026) : il rognait la pastille
        //     du nombre de constats, posée À CHEVAL sur le bord — on voyait un
        //     rond coupé, ou rien. Seule l'icône est arrondie, plus bas.
        className={`fixed right-4 z-40 flex size-12 items-center justify-center rounded-full border border-line bg-surface p-1.5 shadow-lg transition-all duration-200 hover:scale-105 hover:shadow-xl active:scale-95 lg:bottom-4 ${
          barreMobile
            ? "bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))]"
            : "bottom-[max(1rem,env(safe-area-inset-bottom,0px))]"
        }`}
      >
        <span className="block size-full overflow-hidden rounded-full">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" className="size-full object-contain" />
        </span>
        {/* ── Une pastille qui DIT quelque chose ───────────────────────────
            Un point clignotait ici en permanence : décoratif, donc ignoré au
            bout d'une journée. La pastille n'apparaît plus que s'il y a des
            constats, et porte leur nombre. */}
        {constats.length > 0 ? (
          <span
            className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[11px] font-bold leading-none text-accent-ink ring-2 ring-surface"
            aria-label={`${constats.length} constat${constats.length > 1 ? "s" : ""} à regarder`}
          >
            {constats.length}
          </span>
        ) : null}
      </button>
    );
  }

  const suggestions = (surUneFiche && profil.suggestionsFiche?.length ? profil.suggestionsFiche : profil.suggestions) ?? [];
  const filAffiche = ancienne ? ancienne.blocs : blocs;
  const saisieBloquee = travaille || etat !== "pret";

  return (
    <div
      style={
        flotte
          ? {
              transform: `translate(${cadre.x}px, ${cadre.y}px)`,
              width: `${cadre.l}px`,
              height: `${cadre.h}px`,
            }
          : undefined
      }
      className={
        flotte
          ? "animate-pop fixed bottom-4 right-4 z-50 flex flex-col rounded-2xl border border-line bg-surface shadow-[0_16px_48px_rgba(16,24,40,0.18)]"
          : "animate-slide-in fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-line bg-surface pb-[env(safe-area-inset-bottom,0px)] shadow-[0_16px_48px_rgba(16,24,40,0.16)]"
      }
      onDragOver={(e) => {
        e.preventDefault();
        setSurvolDepot(true);
      }}
      onDragLeave={() => setSurvolDepot(false)}
      onDrop={(e) => {
        e.preventDefault();
        setSurvolDepot(false);
        ajouterFichiers(e.dataTransfer.files);
      }}
    >
      <header
        onMouseDown={(e) => glisser(e, "deplacer")}
        className={`border-b border-line px-4 py-3 ${
          flotte ? "cursor-grab select-none active:cursor-grabbing" : ""
        }`}
      >
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon.svg" alt="" className="size-6 shrink-0" />
            <span className="text-sm font-semibold text-ink">node IA</span>
          </span>

          <span className="flex items-center gap-0.5">
            <BoutonIcone titre="Nouvelle conversation" onClick={nouvelleConversation}>
              <Plus className="size-4" />
            </BoutonIcone>
            <BoutonIcone titre="Historique" actif={historique} onClick={basculerHistorique}>
              <Clock className="size-4" />
            </BoutonIcone>
            {grandEcran ? (
              <BoutonIcone
                titre={flottant ? "Ancrer à droite" : "Détacher"}
                onClick={() => setFlottant((f) => !f)}
              >
                {flottant ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
              </BoutonIcone>
            ) : null}
            <BoutonIcone titre="Fermer" onClick={() => setOuvert(false)}>
              <X className="size-4" />
            </BoutonIcone>
          </span>
        </div>

        <p className="mt-1 flex items-center justify-between gap-3 text-[11px] text-ink-muted">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate">{titreAssistant}</span>
            {/* En pleine conversation, les constats ne sont plus à l'écran : ce
                rappel y ramène, en ouvrant une conversation neuve. */}
            {constats.length > 0 && (filAffiche.length > 0 || historique) ? (
              <button
                type="button"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={nouvelleConversation}
                className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-semibold text-accent-strong hover:underline"
              >
                {constats.length} à regarder
              </button>
            ) : null}
          </span>
          {/* Le solde suit chaque étape : il baisse quand l'assistant travaille,
              remonte quand une étape est rendue. */}
          {solde ? (
            <span className="shrink-0 tabular-nums" title="Crédits IA restants de votre entreprise">
              {solde.balance.toLocaleString("fr-FR")} crédit{solde.balance > 1 ? "s" : ""}
            </span>
          ) : null}
        </p>
      </header>

      {historique ? (
        <div className="flex-1 overflow-y-auto p-3">
          {conversations.length === 0 && anciennes.length === 0 ? (
            <p className="text-[13px] text-ink-muted">Aucune conversation enregistrée.</p>
          ) : null}

          {conversations.length > 0 ? (
            <ul className="space-y-1">
              {conversations.map((c) => (
                <li key={c.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void ouvrirConversation(c.id)}
                    className={`min-w-0 flex-1 rounded-lg px-3 py-2 text-left text-[13px] transition-colors hover:bg-surface-2 ${
                      c.id === courante && !ancienne ? "bg-accent-soft text-accent-strong" : "text-ink"
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <span className="min-w-0 truncate">{c.titre}</span>
                      {c.enAttente ? (
                        <span
                          className="size-1.5 shrink-0 rounded-full bg-accent"
                          title="Un geste attend votre accord"
                        />
                      ) : null}
                    </span>
                    <span className="block text-[11px] text-ink-faint">
                      {new Date(c.majLe).toLocaleDateString("fr-FR")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void agent.supprimer(c.id)}
                    aria-label="Supprimer cette conversation"
                    className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)]"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {conversations.length > 0 ? (
            <p className="px-3 pt-3 text-[11px] leading-relaxed text-ink-faint">
              Une conversation s&apos;efface seule 30 jours après son dernier message.
            </p>
          ) : null}

          {/* ── L'ancien assistant ────────────────────────────────────────────
              Ses conversations ne sont pas perdues : elles se relisent. Elles ne
              se poursuivent pas — il ne lisait pas vos données, et reprendre
              son fil ferait croire à l'assistant d'aujourd'hui qu'il a dit ce
              que l'autre avait deviné. */}
          {anciennes.length > 0 ? (
            <>
              <p className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                Avant le 1er octobre 2026
              </p>
              <ul className="space-y-1">
                {anciennes.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => void ouvrirAncienne(c)}
                      className="w-full rounded-lg px-3 py-2 text-left text-[13px] text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink"
                    >
                      <span className="block truncate">{c.titre}</span>
                      <span className="block text-[11px] text-ink-faint">
                        {new Date(c.date).toLocaleDateString("fr-FR")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      ) : (
        <div ref={filRef} className="flex-1 space-y-3 overflow-y-auto p-4">
          {etat === "hors_forfait" ? (
            <p className="rounded-xl border border-line bg-surface-2 p-3 text-[13px] leading-relaxed text-ink">
              Cet assistant n&apos;est pas compris dans votre forfait.
            </p>
          ) : null}
          {etat === "indisponible" ? (
            <p className="rounded-xl bg-[var(--color-danger-soft)] p-3 text-[13px] text-ink">
              L&apos;assistant n&apos;a pas pu être chargé. Réessayez dans un instant.
            </p>
          ) : null}

          {ancienne ? (
            <p className="rounded-xl border border-line bg-surface-2 p-3 text-[12px] leading-relaxed text-ink-muted">
              « {ancienne.titre} »{" "}
              date de l&apos;ancien assistant : elle se relit, elle ne se poursuit pas. Écrivez
              ci-dessous pour ouvrir une nouvelle conversation.
            </p>
          ) : null}

          {etat === "pret" && filAffiche.length === 0 ? (
            <div className="space-y-4">
              <p className="text-[13px] leading-relaxed text-ink-muted">
                Bonjour&nbsp;! Je lis vos vraies données, j&apos;enchaîne le travail et je vous
                montre chaque étape. J&apos;agis avec vos droits. Un envoi, un devis ou une
                facture vous sont toujours soumis avant d&apos;être faits.
              </p>
              <Constats
                constats={constats}
                ton="panneau"
                occupe={travaille}
                onPreparer={(consigne) => void agent.envoyer(consigne, { niveau: niveauRetenu, chemin: ecran })}
                onNaviguer={flotte ? undefined : () => setOuvert(false)}
              />
              <div className="space-y-1.5">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSaisie(s)}
                    className="block w-full rounded-lg border border-line px-3 py-2 text-left text-[13px] text-ink-muted transition-colors hover:border-line-strong hover:bg-surface-2 hover:text-ink"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <FilAgent
            blocs={filAffiche}
            ton="panneau"
            occupe={travaille && !ancienne}
            arretDemande={agent.arretDemande}
            rendreTexte={(texte) => <MarkdownSimple texte={texte} />}
            onTrancher={(accord, gestes) => void agent.trancher(accord, gestes)}
            // Retoucher un message à la main — jamais sur une ancienne conversation.
            onRetoucher={ancienne ? undefined : agent.retoucher}
            // La suite proposée, d'un clic — jamais sur une ancienne conversation, en lecture seule.
            onSuite={ancienne ? undefined : (consigne) => void agent.envoyer(consigne, { niveau: niveauRetenu, chemin: ecran })}
            // ⚠️  Ancré, le panneau recouvre l'écran qu'on vient d'ouvrir : il se
            //     referme. Détaché, il reste — c'est tout l'intérêt de le détacher.
            onNaviguer={flotte ? undefined : () => setOuvert(false)}
          />
        </div>
      )}

      <div className={`border-t border-line p-3 ${survolDepot ? "bg-accent-soft" : ""}`}>
        {fichiers.length > 0 ? (
          <ul className="mb-2 flex flex-wrap gap-1.5">
            {fichiers.map((f) => (
              <li
                key={f.nom}
                className="flex max-w-full items-center gap-1 rounded-lg border border-line bg-surface-2 py-1 pl-2 pr-1 text-[11px] text-ink"
              >
                <Paperclip className="size-3 shrink-0 text-ink-faint" />
                <span className="min-w-0 truncate">{f.nom}</span>
                <button
                  type="button"
                  onClick={() => setFichiers((l) => l.filter((x) => x.nom !== f.nom))}
                  aria-label={`Retirer ${f.nom}`}
                  className="grid size-5 shrink-0 place-items-center rounded text-ink-faint hover:bg-surface-hover hover:text-ink"
                >
                  <X className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {refusFichier ? <p className="mb-2 text-[11px] text-danger">{refusFichier}</p> : null}

        <textarea
          value={saisie}
          onChange={(e) => setSaisie(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void envoyer();
            }
          }}
          rows={2}
          disabled={saisieBloquee}
          placeholder={
            attenteAccord && !ancienne
              ? "Une correction ? Écrivez-la : une nouvelle carte suivra."
              : "Dites ce que vous voulez faire…"
          }
          aria-label="Message à l'assistant"
          data-visite="copilote-saisie"
          className="w-full resize-none rounded-lg border border-line bg-surface px-3 py-2 text-[13px] text-ink transition-colors placeholder:text-ink-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:bg-surface-2 disabled:text-ink-faint"
        />

        <div className="mt-2 flex items-center gap-2">
          {/* ── Le niveau, et ce qu'il coûte ─────────────────────────────────
              ⚠️  Le choix n'apparaît que s'il y en a un : un niveau que le
                  compte ne sert pas n'est pas proposé. L'ancien sélecteur
                  offrait « Raisonnement », qui demandait un modèle refusé — la
                  réponse venait du même modèle, et rien ne le disait. */}
          <span className="flex min-w-0 items-center" data-visite="copilote-cout" title="Une étape est un appel au modèle. Une étape qui n'a rien produit est rendue.">
            {niveaux.length > 1 ? (
              <select
                value={niveauRetenu}
                onChange={(e) => setNiveau(e.target.value)}
                aria-label="Niveau de l'assistant"
                title={niveaux.find((n) => n.niveau === niveauRetenu)?.description}
                className="min-w-0 rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
              >
                {niveaux.map((n) => (
                  <option key={n.niveau} value={n.niveau}>
                    {n.libelle} — {n.credits} crédit{n.credits > 1 ? "s" : ""} par étape
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-[11px] text-ink-faint">
                {prixDuNiveau} crédit{prixDuNiveau > 1 ? "s" : ""} par étape de travail
              </span>
            )}
          </span>

          <input
            ref={inputFichier}
            type="file"
            multiple
            accept={FORMATS}
            className="hidden"
            onChange={(e) => {
              ajouterFichiers(e.target.files);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => inputFichier.current?.click()}
            disabled={saisieBloquee || fichiers.length >= PIECES_MAX}
            aria-label="Joindre un fichier"
            title="Joindre un tableau (.xlsx, .csv) ou un document (.pdf, .txt)"
            data-visite="copilote-joindre"
            className="ml-auto grid size-8 shrink-0 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-surface-hover hover:text-ink disabled:opacity-40"
          >
            <Paperclip className="size-4" />
          </button>

          {/* Pendant le travail, l'envoi devient « Arrêter » (sa demande du
              19/10/2026) : l'étape en cours se termine, rien d'autre ne part. */}
          {travaille && !ancienne ? (
            <button
              type="button"
              onClick={() => void agent.arreter()}
              disabled={agent.arretDemande}
              aria-label="Arrêter le travail en cours"
              title={agent.arretDemande ? "Arrêt demandé : l'étape en cours se termine" : "Arrêter le travail en cours"}
              className="grid size-9 shrink-0 place-items-center rounded-lg border border-line-strong bg-surface text-ink transition-colors hover:bg-surface-2 disabled:cursor-wait disabled:opacity-60"
            >
              {agent.arretDemande ? <Loader2 className="size-4 animate-spin" /> : <Square className="size-3.5 fill-current" />}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void envoyer()}
              disabled={saisieBloquee || (!saisie.trim() && fichiers.length === 0)}
              aria-label="Envoyer"
              className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-accent-ink transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Send className="size-4" />
            </button>
          )}
        </div>
      </div>

      {flotte ? (
        <>
          <div
            onMouseDown={(e) => glisser(e, "e")}
            className="absolute right-0 top-0 h-full w-1.5 cursor-e-resize"
          />
          <div
            onMouseDown={(e) => glisser(e, "s")}
            className="absolute bottom-0 left-0 h-1.5 w-full cursor-s-resize"
          />
          <div
            onMouseDown={(e) => glisser(e, "se")}
            className="absolute bottom-0 right-0 size-3.5 cursor-se-resize"
          />
        </>
      ) : null}
    </div>
  );
}

function BoutonIcone({
  titre,
  onClick,
  actif = false,
  children,
}: {
  titre: string;
  onClick: () => void;
  actif?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={titre}
      aria-label={titre}
      // Propagation stoppée : sans cela, cliquer une icône de l'en-tête
      // déclenchait aussi le glissement du panneau en mode flottant.
      onMouseDown={(e) => e.stopPropagation()}
      className={`grid size-8 place-items-center rounded-lg transition-colors ${
        actif ? "bg-accent-soft text-accent-strong" : "text-ink-faint hover:bg-surface-hover hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}
