"use client";

import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  FolderKanban,
  Loader2,
  MessagesSquare,
  Pencil,
  Plus,
  Send,
  Settings2,
  Trash2,
  Wifi,
  WifiOff,
} from "lucide-react";
import { RetourAuHub } from "@/components/ui/retour-hub";
import { TiroirMobile } from "@/components/ui/tiroir-mobile";
import { Sheet } from "@/components/ui/sheet";
import { PERMISSIONS, possede } from "@/lib/discussions/permissions";
import { LONGUEUR_MESSAGE_MAX } from "@/lib/discussions/validation";
import { appeler, ouvrirPasserelle, type EtatConnexion } from "@/lib/discussions/client";
import type { EtatInitial, Message, Role } from "@/lib/discussions/depot";
import type { MessagePasserelle } from "@/lib/discussions/passerelle";
import { FormulaireDiscussion, Pastille } from "@/components/discussions/formulaire-discussion";

/**
 * NØDE Discussions — l'écran.
 *
 * ── Ce que l'écran croit, et ce qu'il vérifie ───────────────────────────────
 *
 * Il ne décide d'AUCUN droit. Les boutons grisés ne sont qu'une politesse : le
 * serveur recalcule tout à chaque appel, et un bouton qu'on réactiverait dans
 * les outils du navigateur n'obtiendrait qu'un refus.
 *
 * ── Les deux sources des messages ───────────────────────────────────────────
 *
 * Une page lue par l'API, et les événements de la passerelle. Elles se
 * chevauchent — un message peut arriver par les deux — et se fusionnent par
 * identifiant (`fusionner`). Ce chevauchement est voulu : c'est ce qui garantit
 * qu'il n'y a pas de trou entre les deux.
 */

interface Fil {
  messages: Message[];
  complet: boolean;
}

interface Reperes {
  aujourdhui: string;
  hier: string;
}

const CINQ_MINUTES = 5 * 60_000;
const CLE_SALON = "nodeos:discussions:salon";

function lireSalonMemorise(): string | null {
  try {
    return window.localStorage.getItem(CLE_SALON);
  } catch {
    return null;
  }
}

function memoriserSalon(id: string): void {
  try {
    window.localStorage.setItem(CLE_SALON, id);
  } catch {
    // Stockage bloqué : l'écran s'ouvrira simplement sur le premier salon.
  }
}

/**
 * La date du jour est lue HORS du rendu — au chargement et à chaque événement —
 * puis passée aux libellés. Lue pendant le rendu, elle rendrait le composant
 * impur : deux rendus de la même donnée pourraient différer d'un jour.
 */
function reperesDuJour(): Reperes {
  const aujourdhui = new Date();
  const hier = new Date(aujourdhui);
  hier.setDate(aujourdhui.getDate() - 1);
  return { aujourdhui: aujourdhui.toDateString(), hier: hier.toDateString() };
}

const FORMAT_HEURE = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit" });
const FORMAT_JOUR = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" });

function libelleDuJour(iso: string, reperes: Reperes | null): string {
  const jour = new Date(iso).toDateString();
  if (reperes && jour === reperes.aujourdhui) return "Aujourd'hui";
  if (reperes && jour === reperes.hier) return "Hier";
  const texte = FORMAT_JOUR.format(new Date(iso));
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

/** Les messages de deux sources, sans doublon, dans l'ordre du serveur. */
function fusionner(a: Message[], b: Message[]): Message[] {
  const parId = new Map<string, Message>();
  for (const m of [...a, ...b]) {
    const connu = parId.get(m.id);
    // La version modifiée l'emporte : un événement de modification peut
    // arriver avant la page qui contient encore l'ancien texte.
    if (!connu || (m.modifieLe ?? "") >= (connu.modifieLe ?? "")) parId.set(m.id, m);
  }
  return [...parId.values()].sort((x, y) => {
    if (x.creeLe !== y.creeLe) return x.creeLe < y.creeLe ? -1 : 1;
    return x.id < y.id ? -1 : x.id > y.id ? 1 : 0;
  });
}

function initiales(nom: string): string {
  const mots = nom.trim().split(/\s+/).filter(Boolean);
  const premiere = mots[0]?.[0] ?? "";
  const derniere = mots.length > 1 ? (mots[mots.length - 1][0] ?? "") : "";
  return (premiere + derniere).toUpperCase() || "?";
}

function teinte(texte: string): number {
  let h = 0;
  for (const c of texte) h = (h * 31 + (c.codePointAt(0) ?? 0)) % 360;
  return h;
}

/** Les adresses deviennent des liens. Tout le reste reste du texte, échappé par React. */
function avecLiens(texte: string): ReactNode[] {
  return texte.split(/(https?:\/\/[^\s<>"]+)/g).map((morceau, i) =>
    /^https?:\/\//.test(morceau) ? (
      <a
        key={i}
        href={morceau}
        target="_blank"
        rel="noopener noreferrer"
        className="break-all text-accent-strong underline underline-offset-2"
      >
        {morceau}
      </a>
    ) : (
      <Fragment key={i}>{morceau}</Fragment>
    ),
  );
}

function ajusterHauteur(zone: HTMLTextAreaElement | null): void {
  if (!zone) return;
  zone.style.height = "auto";
  zone.style.height = `${Math.min(zone.scrollHeight, 192)}px`;
}

/** Une teinte stable pour un texte : la couleur d'une discussion ne change pas d'une visite à l'autre. */
function teinteDe(texte: string): number {
  let h = 0;
  for (const c of texte) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

function Avatar({ nom }: { nom: string }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-9 place-items-center rounded-full text-[12px] font-semibold text-white"
      style={{ backgroundColor: `hsl(${teinte(nom)} 42% 44%)` }}
    >
      {initiales(nom)}
    </span>
  );
}

function IndicateurConnexion({ etat }: { etat: EtatConnexion }) {
  if (etat === "en_direct") {
    return (
      <span className="hidden items-center gap-1.5 text-[12px] text-ok sm:flex">
        <Wifi className="size-3.5" />
        En direct
      </span>
    );
  }
  if (etat === "reconnexion") {
    return (
      <span role="status" className="flex items-center gap-1.5 text-[12px] text-warn">
        <WifiOff className="size-3.5" />
        Reconnexion…
      </span>
    );
  }
  return (
    <span role="status" className="flex items-center gap-1.5 text-[12px] text-ink-muted">
      <Loader2 className="size-3.5 animate-spin" />
      Connexion…
    </span>
  );
}

export function EspaceDiscussions() {
  const [etat, setEtat] = useState<EtatInitial | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [salonId, setSalonId] = useState<string | null>(null);
  const [fils, setFils] = useState<Record<string, Fil>>({});
  const [erreurFil, setErreurFil] = useState<string | null>(null);
  const [nonLus, setNonLus] = useState<Record<string, boolean>>({});
  const [connexion, setConnexion] = useState<EtatConnexion>("connexion");
  const [panneau, setPanneau] = useState<null | "nouveau" | "reglages">(null);
  const [brouillons, setBrouillons] = useState<Record<string, string>>({});
  const [envoi, setEnvoi] = useState(false);
  const [erreurEnvoi, setErreurEnvoi] = useState<string | null>(null);
  const [edition, setEdition] = useState<{ id: string; texte: string } | null>(null);
  const [aSupprimer, setASupprimer] = useState<string | null>(null);
  const [anciensEnCours, setAnciensEnCours] = useState(false);
  const [reperes, setReperes] = useState<Reperes | null>(null);

  /** Le dernier numéro d'événement reçu : c'est lui que la passerelle reprend. */
  const seq = useRef(0);
  const moi = useRef<string | null>(null);
  const salonCourant = useRef<string | null>(null);
  const resynchro = useRef<Promise<void> | null>(null);
  const relecture = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enChargement = useRef(new Set<string>());
  const filRef = useRef<HTMLDivElement>(null);
  const saisie = useRef<HTMLTextAreaElement>(null);
  const zoneEdition = useRef<HTMLTextAreaElement>(null);
  /** Collé au bas du fil : un nouveau message fait défiler. Remonté : rien ne bouge. */
  const colle = useRef(true);

  const chargerEtat = useCallback(async (reprendre = false) => {
    const suivant = await appeler<EtatInitial>("/api/discussions");
    if (reprendre) seq.current = suivant.dernierSeq;
    moi.current = suivant.moi.id;
    setReperes(reperesDuJour());
    setEtat(suivant);
    setSalonId((actuel) => {
      if (actuel && suivant.salons.some((s) => s.id === actuel)) return actuel;
      const memorise = lireSalonMemorise();
      if (memorise && suivant.salons.some((s) => s.id === memorise)) return memorise;
      return suivant.salons[0]?.id ?? null;
    });
  }, []);

  const chargerMessages = useCallback(async (id: string, avant?: string) => {
    const page = await appeler<Fil>(
      `/api/discussions/salons/${id}/messages${avant ? `?avant=${encodeURIComponent(avant)}` : ""}`,
    );
    setFils((prev) => ({
      ...prev,
      [id]: {
        messages: fusionner(prev[id]?.messages ?? [], page.messages),
        // Seule une page PLUS ANCIENNE renseigne sur le début du fil.
        complet: avant ? page.complet : (prev[id]?.complet ?? page.complet),
      },
    }));
  }, []);

  /**
   * Trop d'événements manqués, ou un numéro venu d'ailleurs : on relit tout.
   * La passerelle attend la fin de cette relecture avant de se reconnecter —
   * sinon elle repartirait de l'ancien numéro et redemanderait la même chose.
   */
  const resynchroniser = useCallback(() => {
    if (resynchro.current) return;
    resynchro.current = (async () => {
      enChargement.current.clear();
      setFils({});
      try {
        await chargerEtat(true);
      } catch {
        // La passerelle réessaiera ; l'écran garde ce qu'il affiche.
      }
    })().finally(() => {
      resynchro.current = null;
    });
  }, [chargerEtat]);

  const appliquer = useCallback(
    (message: MessagePasserelle) => {
      if (message.op === "resynchroniser") {
        resynchroniser();
        return;
      }
      if (message.op !== "evenement") return;

      const evenement = message.evenement;
      if (evenement.seq > seq.current) seq.current = evenement.seq;

      if ((evenement.type === "message_cree" || evenement.type === "message_modifie") && evenement.message) {
        const recu = evenement.message;
        setReperes(reperesDuJour());
        setFils((prev) => {
          const fil = prev[recu.salonId];
          // Pas encore ouvert : il sera lu entier à son ouverture.
          if (!fil) return prev;
          return { ...prev, [recu.salonId]: { ...fil, messages: fusionner(fil.messages, [recu]) } };
        });
        if (
          evenement.type === "message_cree" &&
          recu.salonId !== salonCourant.current &&
          recu.auteur.id !== moi.current
        ) {
          setNonLus((prev) => ({ ...prev, [recu.salonId]: true }));
        }
        return;
      }

      if (evenement.type === "message_supprime") {
        const salon = evenement.salonId;
        if (!salon) return;
        setFils((prev) => {
          const fil = prev[salon];
          if (!fil) return prev;
          return { ...prev, [salon]: { ...fil, messages: fil.messages.filter((m) => m.id !== evenement.refId) } };
        });
        return;
      }

      // Salons et droits : l'état se relit, en groupant — dix réglages
      // enregistrés d'affilée ne doivent pas déclencher dix relectures.
      if (relecture.current) clearTimeout(relecture.current);
      relecture.current = setTimeout(() => {
        void chargerEtat().catch(() => {});
      }, 250);
    },
    [chargerEtat, resynchroniser],
  );

  const appliquerRef = useRef(appliquer);
  useEffect(() => {
    appliquerRef.current = appliquer;
  }, [appliquer]);

  useEffect(() => {
    salonCourant.current = salonId;
  }, [salonId]);

  // L'état, puis la passerelle — dans cet ordre : c'est l'état qui donne le
  // numéro à partir duquel reprendre.
  useEffect(() => {
    let vivant = true;
    let fermer: (() => void) | null = null;

    void (async () => {
      try {
        await chargerEtat(true);
      } catch (err) {
        if (vivant) setErreur(err instanceof Error ? err.message : "Les discussions sont indisponibles.");
        return;
      }
      if (!vivant) return;
      fermer = ouvrirPasserelle({
        depuis: async () => {
          if (resynchro.current) await resynchro.current;
          return seq.current;
        },
        surMessage: (message) => appliquerRef.current(message),
        surEtat: (nouvel) => {
          if (vivant) setConnexion(nouvel);
        },
      });
    })();

    return () => {
      vivant = false;
      fermer?.();
      if (relecture.current) clearTimeout(relecture.current);
    };
  }, [chargerEtat]);

  useEffect(() => {
    if (!salonId || fils[salonId] || enChargement.current.has(salonId)) return;
    const id = salonId;
    enChargement.current.add(id);
    chargerMessages(id)
      .catch((err) => setErreurFil(err instanceof Error ? err.message : "Les messages n'ont pas pu être lus."))
      .finally(() => enChargement.current.delete(id));
  }, [salonId, fils, chargerMessages]);

  const salon = etat?.salons.find((s) => s.id === salonId) ?? null;
  const fil = salonId ? fils[salonId] : undefined;
  const messages = fil?.messages;

  useLayoutEffect(() => {
    const zone = filRef.current;
    if (zone && colle.current) zone.scrollTop = zone.scrollHeight;
  }, [messages, salonId]);

  /** La couleur d'un nom : celle de son rôle coloré le plus haut, comme sur Discord. */
  const couleurs = useMemo(() => {
    const parMembre = new Map<string, string>();
    if (!etat) return parMembre;
    const roles = new Map(etat.roles.map((r) => [r.id, r]));
    for (const membre of etat.membres) {
      const couleur = membre.roles
        .map((id) => roles.get(id))
        .filter((r): r is Role => Boolean(r?.couleur))
        .sort((a, b) => b.position - a.position)[0]?.couleur;
      if (couleur) parMembre.set(membre.id, couleur);
    }
    return parMembre;
  }, [etat]);

  const peutEcrire = salon ? possede(salon.droits, PERMISSIONS.ENVOYER_MESSAGES) : false;
  const peutGererMessages = salon ? possede(salon.droits, PERMISSIONS.GERER_MESSAGES) : false;
  const peutRegler = salon ? possede(salon.droits, PERMISSIONS.GERER_SALONS) : false;
  // Depuis le 23/10/2026, quiconque peut écrire ouvre une discussion (`creerSalon`).
  const peutCreer = etat ? possede(etat.moi.droits, PERMISSIONS.ENVOYER_MESSAGES) || possede(etat.moi.droits, PERMISSIONS.GERER_SALONS) : false;
  const nomDe = (id: string) => etat?.membres.find((m) => m.id === id)?.nom ?? "?";
  const brouillon = salonId ? (brouillons[salonId] ?? "") : "";

  function choisirSalon(id: string) {
    colle.current = true;
    setSalonId(id);
    setNonLus((prev) => (prev[id] ? { ...prev, [id]: false } : prev));
    setEdition(null);
    setASupprimer(null);
    setErreurEnvoi(null);
    setErreurFil(null);
    memoriserSalon(id);
  }

  async function envoyer() {
    if (!salon || envoi) return;
    const texte = brouillon.trim();
    if (!texte) return;

    setEnvoi(true);
    setErreurEnvoi(null);
    try {
      const { message } = await appeler<{ message: Message }>(`/api/discussions/salons/${salon.id}/messages`, {
        method: "POST",
        corps: { contenu: texte },
      });
      colle.current = true;
      setBrouillons((prev) => ({ ...prev, [salon.id]: "" }));
      if (saisie.current) saisie.current.style.height = "auto";
      // Sans attendre la passerelle : l'auteur voit son message tout de suite,
      // et l'événement qui arrivera ensuite sera fusionné par identifiant.
      setFils((prev) => {
        const actuel = prev[message.salonId];
        return actuel
          ? { ...prev, [message.salonId]: { ...actuel, messages: fusionner(actuel.messages, [message]) } }
          : prev;
      });
    } catch (err) {
      setErreurEnvoi(err instanceof Error ? err.message : "Le message n'est pas parti.");
    } finally {
      setEnvoi(false);
      saisie.current?.focus();
    }
  }

  function commencerEdition(message: Message) {
    setASupprimer(null);
    setEdition({ id: message.id, texte: message.contenu });
    requestAnimationFrame(() => zoneEdition.current?.focus());
  }

  async function enregistrerEdition() {
    if (!edition) return;
    const { id, texte } = edition;
    try {
      const { message } = await appeler<{ message: Message }>(`/api/discussions/messages/${id}`, {
        method: "PATCH",
        corps: { contenu: texte },
      });
      setEdition(null);
      setFils((prev) => {
        const actuel = prev[message.salonId];
        return actuel
          ? { ...prev, [message.salonId]: { ...actuel, messages: fusionner(actuel.messages, [message]) } }
          : prev;
      });
    } catch (err) {
      setErreurFil(err instanceof Error ? err.message : "La modification n'a pas été enregistrée.");
    }
  }

  async function supprimer(id: string) {
    if (!salon) return;
    const salonDuMessage = salon.id;
    try {
      await appeler(`/api/discussions/messages/${id}`, { method: "DELETE" });
      setASupprimer(null);
      setFils((prev) => {
        const actuel = prev[salonDuMessage];
        return actuel
          ? { ...prev, [salonDuMessage]: { ...actuel, messages: actuel.messages.filter((m) => m.id !== id) } }
          : prev;
      });
    } catch (err) {
      setErreurFil(err instanceof Error ? err.message : "Le message n'a pas été supprimé.");
    }
  }

  async function chargerAnciens() {
    if (!salon || !messages?.length || anciensEnCours) return;
    const zone = filRef.current;
    // La distance au BAS reste constante : les messages ajoutés au-dessus ne
    // doivent pas faire sauter ce qu'on était en train de lire.
    const depuisLeBas = zone ? zone.scrollHeight - zone.scrollTop : 0;
    colle.current = false;
    setAnciensEnCours(true);
    try {
      await chargerMessages(salon.id, messages[0].id);
      requestAnimationFrame(() => {
        const z = filRef.current;
        if (z) z.scrollTop = z.scrollHeight - depuisLeBas;
      });
    } catch (err) {
      setErreurFil(err instanceof Error ? err.message : "Les messages précédents n'ont pas pu être lus.");
    } finally {
      setAnciensEnCours(false);
    }
  }

  function surDefilement() {
    const zone = filRef.current;
    if (zone) colle.current = zone.scrollHeight - zone.scrollTop - zone.clientHeight < 80;
  }

  if (erreur) {
    return (
      <div className="grid h-dvh place-items-center bg-canvas p-6 text-center">
        <div className="max-w-sm">
          <p className="text-[15px] font-semibold text-ink">Les discussions ne se sont pas ouvertes</p>
          <p className="mt-1 text-sm text-ink-muted">{erreur}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover"
          >
            Réessayer
          </button>
          <div className="mt-4">
            <RetourAuHub />
          </div>
        </div>
      </div>
    );
  }

  // ⚠️  Rendue UNE fois, montrée à deux endroits : dans le tiroir sous 1024 px,
  //     dans la colonne au-delà. Voir `components/ui/tiroir-mobile`.
  const lateral = (
    <div className="flex h-full min-h-0 flex-col">
      {/* Le retour au hub EN HAUT : la leçon de `RetourAuHub`, dont la version
          posée en bas de colonne était présente et introuvable. */}
      <div className="pt-3">
        <RetourAuHub />
      </div>

      <div className="px-4 pb-3 pt-1">
        <h1 className="flex items-center gap-2 px-1 text-[17px] font-semibold tracking-tight text-ink">
          <MessagesSquare className="size-4 text-ink-muted" />
          Discussions
        </h1>
        {peutCreer ? (
          <button
            type="button"
            data-visite="discussions-nouvelle"
            onClick={() => setPanneau("nouveau")}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-3 py-2.5 text-[14px] font-semibold text-white shadow-sm transition-colors hover:bg-accent-hover"
          >
            <Plus className="size-4" />
            Nouvelle discussion
          </button>
        ) : null}
      </div>

      <nav aria-label="Discussions" data-visite="discussions-liste" className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <ul className="space-y-1">
          {etat?.salons.map((s) => {
            const actif = s.id === salonId;
            const nonLu = Boolean(nonLus[s.id]) && !actif;
            const detail = s.projet?.libelle ?? (s.participants === null ? "Tout le monde" : `${s.participants.length} personne${s.participants.length > 1 ? "s" : ""}`);
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => choisirSalon(s.id)}
                  aria-current={actif ? "page" : undefined}
                  className={`flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors ${
                    actif ? "bg-accent-soft" : "hover:bg-surface-hover"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="grid size-9 shrink-0 place-items-center rounded-xl text-[13px] font-semibold text-white"
                    style={{ background: `linear-gradient(135deg, hsl(${teinteDe(s.titre)} 60% 52%), hsl(${(teinteDe(s.titre) + 40) % 360} 60% 42%))` }}
                  >
                    {s.titre.trim()[0]?.toUpperCase() ?? "#"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[14px] ${nonLu || actif ? "font-semibold text-ink" : "text-ink"}`}>{s.titre}</span>
                    <span className="flex items-center gap-1 truncate text-[12px] text-ink-muted">
                      {s.projet ? <FolderKanban className="size-3 shrink-0" /> : null}
                      <span className="truncate">{detail}</span>
                    </span>
                  </span>
                  {nonLu ? <span className="size-2 shrink-0 rounded-full bg-accent" aria-label="Nouveaux messages" /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-canvas lg:flex-row">
      <TiroirMobile
        titre={
          <span className="truncate text-sm font-semibold text-ink">{salon ? salon.titre : "Discussions"}</span>
        }
        className="border-line bg-surface/95 text-ink"
      >
        {lateral}
      </TiroirMobile>

      <aside className="hidden w-72 shrink-0 border-r border-line bg-sidebar lg:flex lg:flex-col">{lateral}</aside>

      <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
        {!etat ? (
          <div className="grid flex-1 place-items-center">
            <span className="flex items-center gap-2 text-sm text-ink-muted">
              <Loader2 className="size-4 animate-spin" />
              Ouverture des discussions…
            </span>
          </div>
        ) : !salon ? (
          <div className="grid flex-1 place-items-center p-6 text-center">
            <div className="max-w-sm">
              <MessagesSquare className="mx-auto size-8 text-ink-faint" />
              <p className="mt-3 text-[15px] font-semibold text-ink">Aucune discussion pour vous</p>
              <p className="mt-1 text-sm text-ink-muted">
                {peutCreer
                  ? "Ouvrez la première : un nom, un projet, des personnes."
                  : "Une discussion apparaîtra ici dès qu'on vous y ajoutera."}
              </p>
              {peutCreer ? (
                <button
                  type="button"
                  onClick={() => setPanneau("nouveau")}
                  className="mt-4 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover"
                >
                  Nouvelle discussion
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <>
            <header className="flex min-h-14 shrink-0 items-center gap-3 border-b border-line px-4 py-2 sm:px-6">
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-[15px] font-semibold text-ink">{salon.titre}</h2>
                {salon.projet ? (
                  <p className="flex items-center gap-1 truncate text-[12px] text-ink-muted">
                    <FolderKanban className="size-3 shrink-0" />
                    <span className="truncate">{salon.projet.libelle}</span>
                  </p>
                ) : salon.sujet ? (
                  <p className="truncate text-[12px] text-ink-muted">{salon.sujet}</p>
                ) : null}
              </div>
              {/* Qui est dedans, d'un coup d'œil. */}
              {salon.participants ? (
                <div className="hidden items-center -space-x-2 sm:flex" title={salon.participants.map(nomDe).join(", ")}>
                  {salon.participants.slice(0, 4).map((id) => (
                    <Pastille key={id} nom={nomDe(id)} taille="size-7" />
                  ))}
                  {salon.participants.length > 4 ? (
                    <span className="grid size-7 place-items-center rounded-full bg-surface-2 text-[11px] font-semibold text-ink-muted ring-2 ring-surface">
                      +{salon.participants.length - 4}
                    </span>
                  ) : null}
                </div>
              ) : (
                <span className="hidden text-[12px] text-ink-muted sm:inline">Toute l&apos;équipe</span>
              )}
              <IndicateurConnexion etat={connexion} />
              {peutRegler ? (
                <button
                  type="button"
                  onClick={() => setPanneau("reglages")}
                  aria-label="Régler la discussion"
                  title="Nom, projet, personnes"
                  className="grid size-9 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
                >
                  <Settings2 className="size-4" />
                </button>
              ) : null}
            </header>

            <div
              ref={filRef}
              onScroll={surDefilement}
              className="min-h-0 flex-1 overflow-y-auto px-2 py-4 sm:px-4"
              aria-live="polite"
              aria-label={`Messages de ${salon.titre}`}
            >
              {erreurFil ? (
                <p role="alert" className="mx-2 mb-3 rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger">
                  {erreurFil}
                </p>
              ) : null}

              {!fil ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="size-5 animate-spin text-ink-faint" />
                </div>
              ) : (
                <>
                  {!fil.complet ? (
                    <div className="flex justify-center pb-2">
                      <button
                        type="button"
                        onClick={() => void chargerAnciens()}
                        disabled={anciensEnCours}
                        className="rounded-full border border-line px-3 py-1 text-[12px] text-ink-muted transition-colors hover:border-line-strong hover:text-ink disabled:opacity-50"
                      >
                        {anciensEnCours ? "Chargement…" : "Messages précédents"}
                      </button>
                    </div>
                  ) : (
                    <div className="px-4 pb-4 pt-6">
                      <p className="text-[17px] font-semibold text-ink">Le début de « {salon.titre} »</p>
                      <p className="mt-1 text-[13px] text-ink-muted">{salon.sujet ?? (fil.messages.length === 0 ? "Rien n'a encore été écrit ici." : null)}</p>
                    </div>
                  )}

                  {fil.messages.map((m, i) => {
                    const precedent = fil.messages[i - 1];
                    const jour = libelleDuJour(m.creeLe, reperes);
                    const nouveauJour = !precedent || libelleDuJour(precedent.creeLe, reperes) !== jour;
                    const compact =
                      !nouveauJour &&
                      precedent !== undefined &&
                      precedent.auteur.id === m.auteur.id &&
                      new Date(m.creeLe).getTime() - new Date(precedent.creeLe).getTime() < CINQ_MINUTES;
                    const estMoi = m.auteur.id !== null && m.auteur.id === etat.moi.id;
                    const peutSupprimer = estMoi || peutGererMessages;
                    const couleur = m.auteur.id ? couleurs.get(m.auteur.id) : undefined;

                    return (
                      <Fragment key={m.id}>
                        {nouveauJour ? (
                          <div role="separator" className="my-3 flex items-center gap-3 px-4 text-[11px] font-medium text-ink-faint">
                            <span className="h-px flex-1 bg-line" />
                            {jour}
                            <span className="h-px flex-1 bg-line" />
                          </div>
                        ) : null}

                        <div
                          className={`group relative flex gap-3 rounded-lg px-2 transition-colors hover:bg-surface-2 ${
                            compact ? "py-0.5" : "mt-1.5 py-1"
                          }`}
                        >
                          <div className="w-9 shrink-0">
                            {compact ? (
                              <time
                                dateTime={m.creeLe}
                                className="block pt-1 text-right text-[10px] text-ink-faint opacity-0 group-hover:opacity-100"
                              >
                                {FORMAT_HEURE.format(new Date(m.creeLe))}
                              </time>
                            ) : (
                              <Avatar nom={m.auteur.nom} />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            {!compact ? (
                              <p className="flex items-baseline gap-2">
                                <span
                                  className="text-[14px] font-semibold text-ink"
                                  style={couleur ? { color: couleur } : undefined}
                                >
                                  {m.auteur.nom}
                                </span>
                                <time dateTime={m.creeLe} className="text-[11px] text-ink-faint">
                                  {FORMAT_HEURE.format(new Date(m.creeLe))}
                                </time>
                              </p>
                            ) : null}

                            {edition?.id === m.id ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void enregistrerEdition();
                                }}
                                className="mt-1"
                              >
                                <textarea
                                  ref={zoneEdition}
                                  value={edition.texte}
                                  maxLength={LONGUEUR_MESSAGE_MAX}
                                  rows={2}
                                  aria-label="Modifier le message"
                                  onChange={(e) => setEdition({ id: m.id, texte: e.target.value })}
                                  onKeyDown={(e) => {
                                    if (e.key === "Escape") setEdition(null);
                                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                                      e.preventDefault();
                                      void enregistrerEdition();
                                    }
                                  }}
                                  className="w-full resize-y rounded-lg border border-line-strong bg-surface px-3 py-2 text-[14px] text-ink outline-none focus:border-accent"
                                />
                                <div className="mt-1 flex flex-wrap items-center gap-3 text-[12px]">
                                  <button type="submit" className="font-semibold text-accent-strong hover:underline">
                                    Enregistrer
                                  </button>
                                  <button type="button" onClick={() => setEdition(null)} className="text-ink-muted hover:underline">
                                    Annuler
                                  </button>
                                  <span className="text-ink-faint">Échap pour annuler · Entrée pour enregistrer</span>
                                </div>
                              </form>
                            ) : (
                              <p className="whitespace-pre-wrap break-words text-[14px] leading-relaxed text-ink">
                                {avecLiens(m.contenu)}
                                {m.modifieLe ? <span className="ml-1 text-[11px] text-ink-faint">(modifié)</span> : null}
                              </p>
                            )}

                            {aSupprimer === m.id ? (
                              <div role="alert" className="mt-1 flex flex-wrap items-center gap-3 text-[12px]">
                                <span className="text-ink">Supprimer ce message ? C&apos;est définitif.</span>
                                <button
                                  type="button"
                                  onClick={() => void supprimer(m.id)}
                                  className="font-semibold text-danger hover:underline"
                                >
                                  Supprimer
                                </button>
                                <button type="button" onClick={() => setASupprimer(null)} className="text-ink-muted hover:underline">
                                  Annuler
                                </button>
                              </div>
                            ) : null}
                          </div>

                          {(estMoi || peutSupprimer) && edition?.id !== m.id ? (
                            <div className="absolute -top-3 right-2 flex gap-0.5 rounded-lg border border-line bg-surface p-0.5 opacity-0 shadow-sm transition-opacity focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
                              {estMoi ? (
                                <button
                                  type="button"
                                  onClick={() => commencerEdition(m)}
                                  aria-label="Modifier le message"
                                  title="Modifier"
                                  className="grid size-7 place-items-center rounded-md text-ink-muted hover:bg-surface-hover hover:text-ink"
                                >
                                  <Pencil className="size-3.5" />
                                </button>
                              ) : null}
                              {peutSupprimer ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEdition(null);
                                    setASupprimer(m.id);
                                  }}
                                  aria-label="Supprimer le message"
                                  title="Supprimer"
                                  className="grid size-7 place-items-center rounded-md text-ink-muted hover:bg-surface-hover hover:text-danger"
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      </Fragment>
                    );
                  })}
                </>
              )}
            </div>

            <footer className="shrink-0 border-t border-line px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-3 sm:px-6">
              {peutEcrire ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void envoyer();
                  }}
                  className="flex items-end gap-2 rounded-xl border border-line-strong bg-surface px-3 py-2 transition-colors focus-within:border-accent"
                >
                  <label htmlFor="saisie-message" className="sr-only">
                    Message dans {salon.titre}
                  </label>
                  <textarea
                    id="saisie-message"
                    ref={saisie}
                    rows={1}
                    value={brouillon}
                    maxLength={LONGUEUR_MESSAGE_MAX}
                    placeholder={`Écrire dans « ${salon.titre} »`}
                    onChange={(e) => {
                      const valeur = e.target.value;
                      setBrouillons((prev) => ({ ...prev, [salon.id]: valeur }));
                      ajusterHauteur(e.target);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void envoyer();
                      }
                    }}
                    className="max-h-48 min-h-[1.5rem] flex-1 resize-none bg-transparent py-1 text-[14px] leading-relaxed text-ink outline-none placeholder:text-ink-faint"
                  />
                  <button
                    type="submit"
                    disabled={envoi || !brouillon.trim()}
                    aria-label="Envoyer"
                    className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-white transition-colors hover:bg-accent-hover disabled:opacity-40"
                  >
                    {envoi ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                  </button>
                </form>
              ) : (
                <p className="rounded-xl bg-surface-2 px-4 py-3 text-center text-[13px] text-ink-muted">
                  Vous pouvez lire cette discussion, pas y écrire.
                </p>
              )}
              {erreurEnvoi ? (
                <p role="alert" className="mt-2 text-[13px] text-danger">
                  {erreurEnvoi}
                </p>
              ) : peutEcrire ? (
                <p className="mt-1.5 hidden text-[11px] text-ink-faint sm:block">
                  Entrée pour envoyer · Maj + Entrée pour aller à la ligne
                </p>
              ) : null}
            </footer>
          </>
        )}
      </main>

      {panneau === "nouveau" && etat ? (
        <FormulaireDiscussion
          membres={etat.membres}
          moi={etat.moi.id}
          onFermer={() => setPanneau(null)}
          onEnregistre={(cree) => {
            setPanneau(null);
            void chargerEtat()
              .then(() => choisirSalon(cree.id))
              .catch(() => {});
          }}
        />
      ) : null}

      {panneau === "reglages" && salon && etat ? (
        <FormulaireDiscussion
          key={salon.id}
          salon={salon}
          membres={etat.membres}
          moi={etat.moi.id}
          onFermer={() => setPanneau(null)}
          onEnregistre={() => {
            setPanneau(null);
            void chargerEtat().catch(() => {});
          }}
          onArchive={() => {
            setPanneau(null);
            void chargerEtat().catch(() => {});
          }}
        />
      ) : null}
    </div>
  );
}
