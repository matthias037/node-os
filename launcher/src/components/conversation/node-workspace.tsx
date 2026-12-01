"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  Plus,
  Paperclip,
  Search,
  Sparkles,
  Pin,
  Trash2,
  MapPin,
  Settings,
  X,
  Check,
  Copy,
  FolderOpen,
  Menu,
  ArrowLeft,
  FileText,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { PromptInput } from "@/components/conversation/prompt-input";
import { FormattedResponse } from "@/components/ui/reponse-formatee";
import { NodeLogoThinking } from "@/components/ui/node-logo-thinking";
import { AI_MODELS, type ChatSession, type ChatMessage } from "@/types/conversation-types";
import { toApiError, errorMessage, notifyCreditsChanged } from "@/lib/api-errors";
import { CreditsBlock } from "@/components/credits/credits-block";
import { RetourAuHub } from "@/components/ui/retour-hub";
import { copierTexte } from "@/lib/navigateur";
import { sourcesRelues } from "@/lib/orchestrator/documents-entreprise";
import { useAuth } from "@/components/auth/auth-provider";
import {
  listerConversations,
  creerConversation,
  chargerFil,
  enregistrer,
  supprimerConversation as supprimerDistante,
  epinglerConversation,
  anciennesConversations,
  reprendreAnciennes,
  effacerAnciennes,
} from "@/lib/ia/memoire-client";

/**
 * Nombre de tours passés transmis au modèle.
 *
 * Vingt suffisent à tenir le fil d'une conversation, et bornent le coût d'une
 * requête vendue à prix fixe. Au-delà, le modèle relit une histoire qu'il n'a
 * pas besoin de connaître pour répondre.
 */
const TOURS_ENVOYES = 20;

/**
 * Un message relu en base, remis dans la forme de l'écran.
 *
 * ⚠️  `meta` porte ce que l'écran ajoute au texte : modèle, crédits, pièces
 *     jointes. Relu avec des valeurs par défaut plutôt qu'avec confiance — une
 *     conversation enregistrée par une version antérieure n'a pas les mêmes
 *     clés, et un champ manquant traversant le rendu casserait l'affichage d'un
 *     historique ancien.
 */
function versChatMessage(m: {
  role: "user" | "assistant";
  contenu: string;
  meta: Record<string, unknown> | null;
  creeLe: string;
}): ChatMessage {
  const meta = m.meta ?? {};
  return {
    id: typeof meta.id === "string" ? meta.id : `${m.creeLe}-${m.role}`,
    role: m.role,
    content: m.contenu,
    timestamp:
      typeof meta.timestamp === "string"
        ? meta.timestamp
        : new Date(m.creeLe).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }),
    modelUsed: meta.modelUsed as ChatMessage["modelUsed"],
    creditsUsed: typeof meta.creditsUsed === "number" ? meta.creditsUsed : undefined,
    attachments: Array.isArray(meta.attachments)
      ? (meta.attachments as ChatMessage["attachments"])
      : undefined,
    sourcesDocuments: sourcesRelues(meta.sourcesDocuments),
  };
}

/** Un fichier en data URL : c'est ainsi que la route le reçoit (`pieces-jointes.ts`). */
function enDataUrl(fichier: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const lecteur = new FileReader();
    lecteur.onload = () => resolve(String(lecteur.result));
    lecteur.onerror = () => reject(new Error(`« ${fichier.name} » n'a pas pu être lu par le navigateur.`));
    lecteur.readAsDataURL(fichier);
  });
}

/**
 * Le texte d'un message tel qu'il repart dans l'historique.
 *
 * ⚠️  Le contenu d'un fichier joint n'est lu qu'avec la question qu'il
 *     accompagne : il ne repart pas aux tours suivants. Sans cette mention, le
 *     modèle ignorerait qu'il y a eu un fichier — ou croirait l'avoir encore
 *     sous les yeux. Avec elle, il sait dire « joignez-le à nouveau ».
 */
function texteDHistorique(m: ChatMessage): string {
  if (m.role !== "user" || !m.attachments?.length) return m.content;
  const noms = m.attachments.map((a) => `« ${a.name} »`).join(", ");
  return `${m.content}\n\n[Fichier${m.attachments.length > 1 ? "s" : ""} joint${m.attachments.length > 1 ? "s" : ""} à ce message : ${noms}. ${m.attachments.length > 1 ? "Leur" : "Son"} contenu n'est plus disponible : s'il faut le relire, demande de le joindre à nouveau.]`;
}

/** « Matthias Vandewalle » → « MV » ; sans nom, « ? ». */
function initiales(nom: string | null | undefined): string {
  const mots = (nom ?? "").trim().split(/\s+/).filter(Boolean);
  if (mots.length === 0) return "?";
  return ((mots[0]![0] ?? "") + (mots.length > 1 ? (mots[mots.length - 1]![0] ?? "") : "")).toUpperCase();
}

export function NodeWorkspace() {
  // Le nom affiché vient de la SESSION, jamais d'une constante : ces
  // écrans de démonstration portaient celui de l'éditeur, que chaque
  // client lisait à la place du sien.
  const { fullName } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  // Active Session & Chat History
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeSessionTitle, setActiveSessionTitle] = useState<string>("");
  // ── Le menu, sous 1024 px, est un TIROIR au-dessus du fil ────────────────
  //
  // `sidebarOpen` gouverne la largeur de la colonne sur bureau (déployée ou
  // réduite à ses icônes). Sur téléphone, la colonne n'a pas sa place à côté du
  // fil : elle s'ouvre par-dessus, et se referme dès qu'une discussion est
  // choisie — remise à zéro PENDANT LE RENDU, pas dans un effet.
  const [tiroirMobile, setTiroirMobile] = useState(false);
  const [sessionVue, setSessionVue] = useState<string | null>(null);
  if (activeSessionId !== sessionVue) {
    setSessionVue(activeSessionId);
    if (tiroirMobile) setTiroirMobile(false);
  }
  /** Libellés visibles : colonne déployée sur bureau, ou tiroir ouvert. */
  const etendu = sidebarOpen || tiroirMobile;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  /** Conversations restées dans l'ancien stockage de CE navigateur. */
  const [anciennes, setAnciennes] = useState(0);

  // ── L'historique vient du SERVEUR ────────────────────────────────────────
  //
  // ⚠️  Il vivait dans le `localStorage`, et y SURVIVAIT à la suppression du
  //     compte — constaté par le propriétaire. Sur un poste partagé, il passait
  //     d'un utilisateur au suivant. Voir la migration 040.
  //
  // La liste ne porte que les métadonnées ; les messages d'une conversation
  // sont lus à son ouverture. Tout charger d'un coup ferait descendre des
  // milliers de messages pour n'en afficher qu'un fil.
  useEffect(() => {
    let vivant = true;
    void (async () => {
      const liste = await listerConversations("conversation");
      if (!vivant) return;
      setSessions(
        liste.map((c) => ({
          id: c.id,
          title: c.titre,
          messages: [],
          pinned: c.epingle,
          updatedAt: new Date(c.majLe).getTime(),
        })),
      );
      const derniere = liste[0];
      if (derniere) {
        setActiveSessionId(derniere.id);
        setActiveSessionTitle(derniere.titre);
        const fil = await chargerFil(derniere.id);
        if (vivant) setMessages(fil.map(versChatMessage));
      }
      setAnciennes(anciennesConversations("conversation").length);
    })();
    return () => {
      vivant = false;
    };
  }, []);

  // Create new chat
  const newChat = () => {
    setActiveSessionId(null);
    setActiveSessionTitle("");
    setMessages([]);
  };

  // Open existing chat session
  const openSession = async (session: ChatSession) => {
    setActiveSessionId(session.id);
    setActiveSessionTitle(session.title);
    setMessages([]);
    const fil = await chargerFil(session.id);
    setMessages(fil.map(versChatMessage));
  };

  // Pin/Unpin session
  const togglePinSession = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const cible = sessions.find((s) => s.id === id);
    if (!cible) return;
    // L'écran suit immédiatement ; le serveur enregistre derrière. Un épinglage
    // qui attendrait l'aller-retour donnerait un bouton qui semble mort.
    setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, pinned: !s.pinned } : s)));
    void epinglerConversation(id, !cible.pinned);
  };

  // Delete session
  const deleteSession = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    // ⚠️  On attend la confirmation du serveur AVANT de retirer de l'écran. Une
    //     suppression optimiste qui échoue fait croire à l'effacement d'une
    //     conversation toujours là — sur une donnée personnelle, c'est la
    //     mauvaise erreur à commettre.
    if (!(await supprimerDistante(id))) return;
    const filtered = sessions.filter((s) => s.id !== id);
    setSessions(filtered);
    if (activeSessionId === id) {
      if (filtered.length > 0) {
        openSession(filtered[0]);
      } else {
        newChat();
      }
    }
  };

  // Filtered & sorted sessions (pinned first)
  const filteredSessions = sessions.filter((s) =>
    s.title.toLowerCase().includes(searchQuery.toLowerCase()),
  );
  const sortedSessions = [...filteredSessions].sort((a, b) => {
    if (a.pinned && !b.pinned) return -1;
    if (!a.pinned && b.pinned) return 1;
    return (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0);
  });

  const handleCopy = (text: string, id: string) => {
    void copierTexte(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Submit prompt from Input
  const handlePromptSubmit = async (
    prompt: string,
    meta: {
      model: string;
      effort: string;
      attachments: File[];
      enableWebSearch?: boolean;
    },
  ) => {
    if (!prompt.trim() && meta.attachments.length === 0) return;

    const pieces = meta.attachments.map((f) => ({
      name: f.name,
      size: `${(f.size / 1024).toFixed(1)} KB`,
      type: f.type,
    }));
    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      role: "user",
      content: prompt,
      timestamp: new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }),
      ...(pieces.length ? { attachments: pieces } : {}),
    };

    let currentSessionId = activeSessionId;
    let sessionTitle = activeSessionTitle;

    if (!currentSessionId) {
      // L'identifiant vient du SERVEUR : c'est lui qui porte la conversation, et
      // un identifiant fabriqué dans le navigateur ne désignerait rien en base.
      currentSessionId = await creerConversation("conversation");
      const titre = prompt.trim() || meta.attachments[0]?.name || "";
      sessionTitle = titre.slice(0, 36) + (titre.length > 36 ? "..." : "");
      setActiveSessionId(currentSessionId);
      setActiveSessionTitle(sessionTitle);
    }

    const placeholderId = `msg-placeholder-${Date.now()}`;
    const assistantPlaceholderMsg: ChatMessage = {
      id: placeholderId,
      role: "assistant",
      content: "",
      timestamp: new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }),
    };

    const currentMessages = [...messages, userMsg, assistantPlaceholderMsg];
    setMessages(currentMessages);
    setLoading(true);

    try {
      // Le CONTENU des fichiers, et non plus leur seul nom : c'est ce qui
      // manquait pour que l'assistant les lise (19/10/2026).
      const contenus = await Promise.all(
        meta.attachments.map(async (f) => ({ nom: f.name, contenu: await enDataUrl(f) })),
      );
      const res = await fetch("/api/conversation/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          modelId: meta.model,
          effort: meta.effort,
          enableWebSearch: meta.enableWebSearch,
          roleId: "general",
          prompt,
          // ── L'historique, sans la question courante et plafonné ─────────
          //
          // ⚠️  DEUX défauts corrigés ici.
          //
          // 1. Le message en cours partait EN DOUBLE : il était dans
          //    `currentMessages`, et le moteur le rajoute ensuite comme
          //    dernier tour. Le modèle lisait donc la question deux fois — et
          //    en mode « effort maximal », sous deux formulations différentes,
          //    l'une portant le préfixe et l'autre non.
          //
          // 2. Aucun plafond : toute la conversation repartait à chaque tour.
          //    Le prix, lui, est FIXE. Le coût fournisseur croissait donc à
          //    chaque échange pendant que la recette ne bougeait pas, jusqu'au
          //    502 que personne ne comprend. Les vingt derniers tours suffisent
          //    à tenir un fil, et la limite est ANNONCÉE sous la saisie plutôt
          //    que subie en silence.
          history: currentMessages
            .filter((m) => m.id !== placeholderId && m.id !== userMsg.id)
            .slice(-TOURS_ENVOYES)
            .map((m) => ({ role: m.role, content: texteDHistorique(m) })),
          ...(contenus.length ? { pieces: contenus } : {}),
          stream: true,
        }),
      });

      // Les erreurs du backend sont précises et actionnables (crédits
      // insuffisants avec le solde exact, forfait requis, délai de réessai) :
      // les réduire à « Erreur serveur. » les rendait inutilisables.
      //
      // ⚠️  Ce contrôle ne couvre QUE les refus survenus AVANT le premier
      //     morceau — crédits, forfait, cadence. Une panne en cours de flux
      //     arrive par un événement `erreur` : les en-têtes sont déjà partis,
      //     aucun statut HTTP ne peut plus changer.
      if (!res.ok) throw await toApiError(res);

      // ── Lecture du flux ────────────────────────────────────────────────
      //
      // Une ligne JSON par événement. On accumule le texte au fur et à mesure
      // et on repeint le message en place : c'est ce qui donne l'écriture mot
      // à mot, au lieu d'une minute d'écran figé suivie d'un bloc.
      const lecteur = res.body?.getReader();
      const decodeur = new TextDecoder();
      let tampon = "";
      let texte = "";
      let data: Record<string, unknown> = {};

      const peindre = (contenu: string) =>
        setMessages((precedents) =>
          precedents.map((m) => (m.id === placeholderId ? { ...m, content: contenu } : m)),
        );

      while (lecteur) {
        const { done, value } = await lecteur.read();
        if (done) break;
        tampon += decodeur.decode(value, { stream: true });
        // Seules les lignes ENTIÈRES sont du JSON valide : une ligne coupée
        // entre deux paquets est gardée pour le tour suivant.
        const lignes = tampon.split("\n");
        tampon = lignes.pop() ?? "";
        for (const ligne of lignes) {
          if (!ligne.trim()) continue;
          let ev: { type?: string; texte?: string; message?: string };
          try {
            ev = JSON.parse(ligne);
          } catch {
            continue;
          }
          if (ev.type === "morceau" && ev.texte) {
            texte += ev.texte;
            peindre(texte);
          } else if (ev.type === "erreur") {
            throw new Error(ev.message || "La réponse n'a pas pu être produite.");
          } else if (ev.type === "fin") {
            data = ev as Record<string, unknown>;
          }
        }
      }
      // La version post-traitée par le serveur fait foi ; le texte accumulé
      // n'a servi qu'à l'affichage progressif.
      data.content = (data.contenu as string) ?? texte;

      // Le solde renvoyé rafraîchit le widget de crédits, qui ne charge sinon
      // qu'au montage et resterait périmé après consommation.
      if (typeof data.creditsBalance === "number") {
        notifyCreditsChanged(data.creditsBalance);
      }

      // ⚠️  NE RIEN AJOUTER ICI. Le contenu affiché est celui que le modèle a
      //     réellement produit, et rien d'autre.
      //
      //     Le navigateur collait auparavant à cette réponse des blocs
      //     « 📌 Données issues de ERP — Gestion de stock » entièrement
      //     INVENTÉS : un devis #DEV-2026-089 à 14 500 € HT, des niveaux de
      //     stock, un chiffre d'affaires. Aucune requête n'était faite nulle
      //     part. Un dirigeant lisait des chiffres qu'il croyait siens.
      //
      //     Le jour où cette conversation lira vraiment les données du client,
      //     ce sera par un outil côté serveur, avec sa session — jamais par une
      //     constante posée dans le navigateur.
      const replyContent = data.content as string;

      const assistantMsg: ChatMessage = {
        id: placeholderId,
        role: "assistant",
        content: replyContent,
        // L'heure se lit ICI, à l'heure du navigateur : celle que le serveur
        // écrivait sortait dans SA langue et SON fuseau (« 12:34 PM » sous un
        // message de 14:33, vu le 21/10/2026).
        timestamp: new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }),
        // ⚠️  Plus de repli inventé ici. Il fabriquait trois étapes — « Analyse
        //     de la demande », « Planification d'Exécution » — et une durée de
        //     1 450 ms tirée de nulle part, affichées comme si le serveur les
        //     avait mesurées. Sans mesure, on ne montre rien.
        thinkingProcess: data.thinkingProcess as ChatMessage["thinkingProcess"],
        modelUsed: data.modelUsed as ChatMessage["modelUsed"],
        creditsUsed: data.creditsUsed as number,
        sourcesDocuments: sourcesRelues(data.sourcesDocuments),
      };

      const updatedMessages = currentMessages.map((m) =>
        m.id === placeholderId ? assistantMsg : m
      );
      setMessages(updatedMessages);

      // ── Enregistrement, côté serveur ──────────────────────────────────
      //
      // ⚠️  On envoie LE TOUR — la question et la réponse — et rien d'autre.
      //     Réécrire tout le fil à chaque message ferait grossir la requête
      //     avec la conversation, et dupliquerait en base au moindre re-rendu.
      if (currentSessionId) {
        void enregistrer(currentSessionId, [
          {
            role: "user",
            contenu: prompt,
            meta: { timestamp: userMsg.timestamp, ...(pieces.length ? { attachments: pieces } : {}) },
          },
          {
            role: "assistant",
            contenu: assistantMsg.content,
            meta: {
              timestamp: assistantMsg.timestamp,
              ...(assistantMsg.modelUsed ? { modelUsed: assistantMsg.modelUsed } : {}),
              ...(assistantMsg.creditsUsed ? { creditsUsed: assistantMsg.creditsUsed } : {}),
              ...(assistantMsg.sourcesDocuments ? { sourcesDocuments: assistantMsg.sourcesDocuments } : {}),
            },
          },
        ]);
      }

      const existingIdx = sessions.findIndex((s) => s.id === currentSessionId);
      setSessions(
        existingIdx !== -1
          ? sessions.map((s, idx) => (idx === existingIdx ? { ...s, updatedAt: Date.now() } : s))
          : [
              {
                id: currentSessionId as string,
                title: sessionTitle,
                messages: [],
                pinned: false,
                updatedAt: Date.now(),
              },
              ...sessions,
            ],
      );
    } catch (err) {
      console.error(err);
      const errorMsg: ChatMessage = {
        id: placeholderId,
        role: "assistant",
        content: `⚠️ ${errorMessage(err)}`,
        timestamp: new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }),
      };
      setMessages((prevMsgs) =>
        prevMsgs.map((m) => (m.id === placeholderId ? errorMsg : m))
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-dvh w-full overflow-hidden overscroll-none bg-surface text-ink font-sans selection:bg-accent/20">
      {/* 1. Left Expandable Gemini-Style Sidebar — un tiroir sous 1024 px. */}
      {tiroirMobile ? (
        <button
          type="button"
          aria-label="Fermer le menu"
          onClick={() => setTiroirMobile(false)}
          className="animate-fade fixed inset-0 z-30 cursor-default bg-ink/30 backdrop-blur-sm lg:hidden"
        />
      ) : null}
      <aside
        className={cn(
          "flex-col border-r border-line bg-surface-2 transition-all duration-300",
          tiroirMobile
            ? "animate-slide-in-left fixed inset-y-0 left-0 z-40 flex w-[min(18rem,86vw)] pb-[env(safe-area-inset-bottom,0px)] shadow-2xl"
            : "hidden",
          "lg:static lg:z-20 lg:flex lg:shadow-none",
          etendu ? "lg:w-64" : "lg:w-16",
        )}
      >
        {/* Top Header Logo + Toggle */}
        <div className="flex h-14 items-center justify-between px-4">
          <button
            type="button"
            onClick={() =>
              tiroirMobile ? setTiroirMobile(false) : setSidebarOpen((prev) => !prev)
            }
            className="flex items-center gap-3 text-ink hover:text-ink transition-colors"
            title={etendu ? "Réduire le menu" : "Ouvrir le menu"}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icon.svg"
              alt="Node OS Logo"
              className="size-6 shrink-0 transition-transform duration-200 hover:scale-105"
            />
            {etendu ? (
              <span className="text-base font-bold tracking-tight text-ink">
                NØDE IA
              </span>
            ) : null}
          </button>
        </div>

        {/* Le retour au hub, au-dessus de la navigation — la place fixée par
            `RetourAuHub` pour les sept autres modules. Masqué quand la colonne
            est repliée à 4 rem : un libellé de trois mots n'y tient pas, et le
            bandeau porte alors le lien. */}
        {etendu ? <RetourAuHub onNavigue={() => setTiroirMobile(false)} /> : null}

        {/* AI Credits Widget */}
        {etendu ? (
          <div className="px-3 pt-1">
            <CreditsBlock />
          </div>
        ) : null}

        {/* New Chat Button */}
        <div className="px-3 py-2">
          <button
            type="button"
            data-visite="conversation-nouvelle"
            onClick={() => {
              newChat();
              setTiroirMobile(false);
            }}
            className={cn(
              "flex items-center gap-3 rounded-full bg-surface-2 hover:bg-surface-hover text-ink font-medium transition-all shadow-xs",
              etendu ? "w-full px-4 py-2.5 text-xs" : "size-10 justify-center p-0",
            )}
          >
            <Plus className="size-4 shrink-0 text-ink" />
            {etendu ? <span>Nouvelle discussion</span> : null}
          </button>
        </div>

        {/* Sidebar Nav Items */}
        {etendu ? (
          <div className="flex-1 overflow-y-auto px-3 py-2 space-y-4 text-xs">
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => setIsSearchOpen((prev) => !prev)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-ink hover:bg-surface-hover hover:text-ink transition-colors text-left font-medium",
                  isSearchOpen || searchQuery ? "bg-surface-hover text-ink" : "",
                )}
              >
                <Search className="size-4 shrink-0 text-accent" />
                <span>Rechercher dans les discussions</span>
              </button>

              {/* Interactive Search Bar Input */}
              {isSearchOpen || searchQuery ? (
                <div className="relative my-2 px-1 animate-in fade-in zoom-in-95 duration-200">
                  <Search className="absolute left-3.5 top-2.5 size-3.5 text-ink-faint" />
                  <input
                    type="text"
                    autoFocus
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Titre ou mot clé..."
                    className="w-full rounded-full bg-surface border border-line-strong pl-8 pr-7 py-1.5 text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-accent shadow-xs"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-3 top-2 text-ink-faint hover:text-ink"
                      title="Effacer la recherche"
                    >
                      <X className="size-3.5" />
                    </button>
                  ) : null}
                </div>
              ) : null}

              {/* « Connecteurs NØDE » retiré de la conversation (21/10/2026, demande
                  de Matthias) : les connecteurs se règlent dans les Paramètres. */}
            </div>

            {/* Recent Conversations List */}
            <div className="pt-2 border-t border-line">
              <div className="flex items-center justify-between px-3 mb-1">
                <span className="text-[11px] font-semibold text-ink-muted uppercase tracking-wider">
                  {searchQuery ? "Résultats" : "Récentes"}
                </span>
                <span className="text-[10px] text-ink-faint font-mono">
                  {sortedSessions.length}
                </span>
              </div>
              <div className="mt-1 space-y-1 max-h-[320px] overflow-y-auto prompt-scrollbar pr-1">
                {/* ── L'historique resté dans ce navigateur ────────────────
                    ⚠️  Proposé, jamais repris tout seul : sur un poste partagé,
                        ce stockage peut porter les conversations d'un COLLÈGUE,
                        et les importer les attacherait au compte de celui qui
                        passe. Les effacer sans demander détruirait l'historique
                        d'un client qui paie. Seule la personne peut trancher. */}
                {anciennes > 0 && (
                  <div className="mb-3 space-y-2 rounded-xl border border-line bg-surface-2 p-3">
                    <p className="text-[12px] leading-relaxed text-ink">
                      {anciennes} conversation{anciennes > 1 ? "s" : ""}{" "}
                      {anciennes > 1 ? "sont restées" : "est restée"} dans ce
                      navigateur. Vos conversations sont désormais liées à votre
                      compte, et vous suivent d&apos;un poste à l&apos;autre.
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const n = await reprendreAnciennes("conversation");
                          setAnciennes(0);
                          if (n > 0) {
                            const liste = await listerConversations("conversation");
                            setSessions(
                              liste.map((c) => ({
                                id: c.id,
                                title: c.titre,
                                messages: [],
                                pinned: c.epingle,
                                updatedAt: new Date(c.majLe).getTime(),
                              })),
                            );
                          }
                        }}
                        className="rounded-lg bg-accent px-3 py-1.5 text-[12px] font-semibold text-accent-ink"
                      >
                        Les reprendre
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            window.confirm(
                              "Effacer définitivement les conversations restées dans ce navigateur ?",
                            )
                          ) {
                            effacerAnciennes("conversation");
                            setAnciennes(0);
                          }
                        }}
                        className="rounded-lg border border-line px-3 py-1.5 text-[12px] font-semibold text-ink-muted hover:bg-surface-3"
                      >
                        Les effacer
                      </button>
                    </div>
                  </div>
                )}

                {sortedSessions.length === 0 ? (
                  <div className="px-3 py-4 text-center text-[11px] text-ink-muted font-sans">
                    {searchQuery
                      ? `Aucune discussion pour "${searchQuery}"`
                      : "Aucune discussion récente"}
                  </div>
                ) : (
                  sortedSessions.map((session) => {
                    const isActive = session.id === activeSessionId;
                    return (
                      <div
                        key={session.id}
                        onClick={() => openSession(session)}
                        className={cn(
                          "group flex items-center justify-between rounded-full px-3 py-2 text-left text-xs transition-colors cursor-pointer",
                          isActive
                            ? "bg-accent-soft text-accent-strong font-semibold"
                            : "text-ink hover:bg-surface-hover hover:text-ink",
                        )}
                      >
                        <span className="truncate pr-2">{session.title}</span>
                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button
                            type="button"
                            onClick={(e) => togglePinSession(e, session.id)}
                            className={cn(
                              "p-1 rounded hover:bg-surface-hover transition-colors",
                              session.pinned ? "text-accent opacity-100" : "text-ink-muted",
                            )}
                            title={session.pinned ? "Dépingler" : "Epingler"}
                          >
                            <Pin className="size-3 shrink-0" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => deleteSession(e, session.id)}
                            className="p-1 rounded hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)] text-ink-muted transition-colors"
                            title="Supprimer la discussion"
                          >
                            <Trash2 className="size-3 shrink-0" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
              {/* ── La règle des 30 jours, dite là où on la subit ─────────────
                  Une conversation qui disparaît sans avoir été annoncée passe
                  pour une perte de données. Dite ici, sous la liste, avec le
                  moyen d'y échapper (épingler), elle devient un réglage. */}
              {sortedSessions.length > 0 && (
                <p className="px-3 pt-3 text-[11px] leading-relaxed text-ink-faint">
                  Une conversation s&apos;efface seule 30 jours après son dernier
                  message. Épinglez celles que vous voulez garder.
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center gap-4 py-4 text-ink-muted">
            <Search className="size-4 text-accent" />
            <Sparkles className="size-4 text-accent" />
            <FolderOpen className="size-4 text-accent" />
          </div>
        )}

        {/* User Profile Footer */}
        <div className="p-3 border-t border-line">
          <div className="flex items-center justify-between rounded-2xl bg-surface p-2 border border-line shadow-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-accent-ink shadow-xs">
                {initiales(fullName)}
              </div>
              {etendu ? (
                <div className="flex flex-col truncate">
                  <span className="text-xs font-semibold text-ink truncate">
                    {fullName ?? "Votre compte"}
                  </span>
                  <span className="flex items-center gap-1 text-[10px] text-ink-muted">
                    <MapPin className="size-2.5 text-accent" />
                    Bayeux, France
                  </span>
                </div>
              ) : null}
            </div>

            {etendu ? (
              <a
                href="/settings"
                className="text-ink-muted hover:text-ink transition-colors p-1"
                title="Paramètres NØDE OS"
              >
                <Settings className="size-4" />
              </a>
            ) : null}
          </div>
        </div>
      </aside>

      {/* 2. Main Central Canvas */}
      <main
        className={cn(
          "isolate flex flex-1 flex-col overflow-hidden relative transition-all duration-500",
          // ⚠️  L'accueil portait un dégradé radial orange → magenta → violet.
          //     La charte du produit interdit le dégradé de fond de section :
          //     c'est le marqueur numéro un d'un écran généré, et il n'avait
          //     aucun rapport avec le carmin de la marque. Le calme d'un écran
          //     de conversation vient du vide et de la mesure, pas d'un fond.
          "bg-surface text-ink",
        )}
      >
        {/* Le fond animé (21/10/2026, demande de Matthias) : deux taches très
            pâles, au carmin de la marque et à l'ardoise, qui dérivent
            lentement derrière la conversation. Figé si le visiteur demande
            moins d'animations ; jamais sous le texte d'une réponse avec assez
            de contraste pour le gêner (opacité basse, flou fort). */}
        <div aria-hidden className="conversation-fond pointer-events-none absolute inset-0 -z-10 overflow-hidden">
          <span className="conversation-fond-a" />
          <span className="conversation-fond-b" />
        </div>
        {/* Top Header Bar */}
        <header
          className={cn(
            "flex h-14 shrink-0 items-center justify-between px-3 sm:px-6 border-b transition-colors",
            messages.length === 0
              ? "border-line/60 bg-surface/40 backdrop-blur-md text-ink"
              : "border-line bg-surface text-ink",
          )}
        >
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setTiroirMobile(true)}
              aria-label="Ouvrir le menu"
              className="grid size-10 shrink-0 place-items-center rounded-lg text-current transition-colors hover:bg-surface-hover lg:hidden"
            >
              <Menu className="size-5" />
            </button>
            {/* ── Le retour au menu, dans le bandeau ───────────────────────
                Il visait `/dashboard` et s'annonçait « ← NØDE OS » : ni la
                destination ni le libellé du reste du produit, où l'on revient
                au hub des logiciels par « Tous mes logiciels ». Sur téléphone
                le mot « Dashboard » était même masqué, ne laissant qu'une
                flèche et un nom de marque — impossible d'y lire une sortie.
                Ce bandeau est la seule chose toujours visible : la colonne, où
                le même lien vit aussi, est repliée ou en tiroir. */}
            <Link
              href="/apps"
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-hover transition-colors"
            >
              <ArrowLeft className="size-3.5 shrink-0" />
              <span className="hidden sm:inline">Tous mes logiciels</span>
              <span className="sm:hidden">Menu</span>
            </Link>
            {activeSessionTitle ? (
              <span className="text-xs font-bold text-ink truncate max-w-md">
                {activeSessionTitle}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
          </div>
        </header>

        {/* Content Body */}
        {messages.length === 0 ? (
          /* Empty Workspace Welcome State */
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
            <div className="mb-6 flex items-center justify-center">
              <NodeLogoThinking size={80} variant="pong" active={false} showWalls={true} />
            </div>

            <h1 className="text-3xl font-extrabold text-ink tracking-tight mb-2 font-sans">
              Bonjour{fullName ? `, ${fullName.split(" ")[0]}` : ""}
            </h1>
            <p className="text-sm text-ink-muted max-w-lg mb-8 font-sans">
              NØDE OS est à votre service. Posez une question, lancez une recherche d&apos;entreprise ou pilotez votre système d&apos;exploitation IA.
            </p>

            <div data-visite="conversation-saisie" className="w-full max-w-2xl">
              <PromptInput
                onSubmit={handlePromptSubmit}
                placeholder="Écrire un message à NØDE IA..."
              />
            </div>
          </div>
        ) : (
          /* Active Chat Thread */
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto p-6 space-y-6 prompt-scrollbar">
              {messages.map((msg) => {
                const isUser = msg.role === "user";
                return (
                  <div
                    key={msg.id}
                    className={cn(
                      "w-full flex gap-4 transition-all",
                      isUser ? "justify-end" : "justify-start",
                    )}
                  >
                    {!isUser ? (
                      <div className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 border border-line shadow-2xs mt-0.5">
                        {/* Le logo ne bouge QUE pendant que l'IA réfléchit : la réponse
                            attendue est encore vide (21/10/2026). */}
                        <NodeLogoThinking size={20} variant="pong" active={!msg.content && msg.id.startsWith("msg-placeholder")} showWalls={false} />
                      </div>
                    ) : null}

                    <div
                      className={cn(
                        "flex flex-col gap-2 min-w-0",
                        // ⚠️  MESURE DE LECTURE. Une réponse qui court sur toute
                        //     la largeur d'un écran de 27 pouces est illisible :
                        //     l'œil perd sa ligne au retour. 65 caractères
                        //     environ, ce qui donne ~46 rem — c'est de là que
                        //     vient le calme d'un écran de conversation, pas
                        //     d'un effet.
                        isUser ? "max-w-xl items-end" : "flex-1 max-w-[46rem]",
                      )}
                    >
                      <div className="flex items-center gap-2 text-[11px] text-ink-faint">
                        <span className="font-semibold text-ink-muted">
                          {isUser ? (fullName?.split(" ")[0] ?? "Vous") : "NØDE IA (Mistral AI)"}
                        </span>
                        <span>{msg.timestamp}</span>
                        {/* ── Le modèle et le coût, DITS ────────────────────
                            `modelUsed` et `creditsUsed` voyageaient depuis le
                            serveur, étaient rangés sur le message… et n'étaient
                            affichés nulle part. Avec le mode « Automatique »
                            par défaut, personne ne pouvait savoir quel modèle
                            avait répondu ni pourquoi 1 ou 2 crédits avaient été
                            prélevés. C'est cette absence qui rendait
                            indétectable la surfacturation d'avant. */}
                        {!isUser && msg.modelUsed ? (
                          <span className="text-ink-faint">
                            · {AI_MODELS.find((m) => m.id === msg.modelUsed)?.name ?? msg.modelUsed}
                            {typeof msg.creditsUsed === "number"
                              ? ` · ${msg.creditsUsed} crédit${msg.creditsUsed > 1 ? "s" : ""}`
                              : ""}
                          </span>
                        ) : null}
                      </div>


                      {/* Message Content: Soft Grey User Bubble or Direct Canvas Assistant Text */}
                      {isUser ? (
                        <>
                          {msg.content ? (
                            <div className="rounded-3xl bg-surface-2 px-5 py-3 text-xs text-ink shadow-xs font-sans whitespace-pre-wrap">
                              {msg.content}
                            </div>
                          ) : null}
                          {msg.attachments?.length ? (
                            <ul className="flex flex-wrap justify-end gap-1.5" aria-label="Fichiers joints">
                              {msg.attachments.map((a, i) => (
                                <li
                                  key={`${a.name}-${i}`}
                                  className="flex max-w-[16rem] items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] text-ink-muted"
                                  title={`${a.name} — ${a.size}`}
                                >
                                  <Paperclip className="size-3 shrink-0" aria-hidden="true" />
                                  <span className="truncate">{a.name}</span>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </>
                      ) : !msg.content && msg.id.startsWith("msg-placeholder") ? (
                        <p role="status" className="flex items-center gap-2 py-1 text-xs text-ink-muted">
                          <span className="conversation-reflexion">Réflexion en cours</span>
                        </p>
                      ) : msg.content ? (
                        <div className="w-full text-xs leading-relaxed font-sans text-ink py-1">
                          <FormattedResponse content={msg.content} />

                          {/* Les Documents d'entreprise que la réponse cite — et
                              eux seuls (`sourcesCitees`). Chacun se retélécharge. */}
                          {msg.sourcesDocuments?.length ? (
                            <p className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-ink-muted">
                              <FileText className="size-3 shrink-0" aria-hidden="true" />
                              <span>Sources :</span>
                              {msg.sourcesDocuments.map((s, i) => (
                                <span key={`${s.id}-${s.page ?? ""}`}>
                                  <a href={`/api/ia/documents/${s.id}/original`} className="font-medium text-ink hover:underline">
                                    {s.nom}
                                  </a>
                                  {s.page ? `, p. ${s.page}` : ""}
                                  {i < msg.sourcesDocuments!.length - 1 ? " ·" : ""}
                                </span>
                              ))}
                            </p>
                          ) : null}

                          <div className="mt-4 flex items-center justify-start gap-2 pt-2 border-t border-line">
                            <button
                              type="button"
                              onClick={() => handleCopy(msg.content, msg.id)}
                              className="flex items-center gap-1 text-[11px] text-ink-faint hover:text-ink transition-colors"
                            >
                              {copiedId === msg.id ? (
                                <Check className="size-3 text-[var(--color-ok)]" />
                              ) : (
                                <Copy className="size-3" />
                              )}
                              {copiedId === msg.id ? "Copié !" : "Copier"}
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>

                    {isUser ? (
                      <div className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-accent-ink text-xs font-bold shadow-xs mt-0.5">
                        {/* Les initiales de la personne : « MV » était écrit en dur. */}
                        {initiales(fullName)}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {/* Docked Integrated Bottom Input Area (Gemini Style Capsule) */}
            <div className="flex justify-center border-t border-line bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] sm:p-4">
              <div data-visite="conversation-saisie" className="w-full max-w-3xl">
                <PromptInput
                  onSubmit={handlePromptSubmit}
                  placeholder="Écrire un message à NØDE IA..."
                />
                {/* La limite est DITE. Un fil qui perd sa mémoire en silence se
                    vit comme une panne ; annoncée, c'est une règle. */}
                {messages.length > TOURS_ENVOYES ? (
                  <p className="mt-2 text-center text-[11px] text-ink-faint">
                    Les {TOURS_ENVOYES} derniers messages de cette discussion sont
                    transmis à l&apos;assistant.
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
