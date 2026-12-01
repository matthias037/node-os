"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bell, BellOff, BellRing } from "lucide-react";
import { phraseDesNouveaux } from "@/lib/mail/nouveautes-calcul";
import { useNouveautesDuMail } from "@/lib/mail/use-nouveautes";

/**
 * « 2 nouveaux messages — Afficher », et la bannière du système.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CE COMPOSANT FAIT, ET CE QU'IL NE FAIT PAS
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Demandé le 15/10/2026 : « un système de notifications pour les nouveaux
 * mails ». Trois signaux, du plus discret au plus intrusif :
 *
 *   1. le titre de l'onglet devient « (2) … » — visible depuis un autre onglet,
 *      sans rien demander à personne ;
 *   2. un avis en tête de liste, avec un bouton qui affiche les nouveaux ;
 *   3. une vraie bannière du système, SI la personne l'a demandée.
 *
 * ── La bannière ne porte AUCUN contenu, et c'est une décision ───────────────
 *
 * « 2 nouveaux messages », jamais l'objet ni l'expéditeur. Une bannière
 * s'affiche sur un écran que d'autres voient — en réunion, en atelier, projeté.
 * C'est la même règle que la passerelle des Discussions, qui notifie sans
 * contenu. Si le propriétaire veut l'objet, c'est un choix à poser à l'écran,
 * pas un défaut à corriger.
 *
 * ── Elle ne sonne que si l'on regarde AILLEURS ──────────────────────────────
 *
 * Onglet sous les yeux : l'avis suffit, une bannière par-dessus serait du
 * bruit. C'est aussi pourquoi ce composant compte en fond (`enFond`), à la
 * différence de la pastille du launcher : une notification n'a d'intérêt que
 * quand on ne regarde pas.
 *
 * ── Ce qui est « vu » se décide ICI, pas sur le serveur ─────────────────────
 *
 * Le serveur fait avancer le repère en affichant la liste, mais le décompte du
 * navigateur a jusqu'à une minute de retard. L'avis garde donc sa propre
 * mémoire (`vus`), ajustée PENDANT le rendu — jamais dans un effet, que la
 * règle `react-hooks/set-state-in-effect` refuse à juste titre. Sans cela,
 * cliquer « Afficher » laisserait l'avis en place une minute, et on recliquerait.
 */
export function AvisNouveaux({ boitesAffichees }: { boitesAffichees: string[] }) {
  // ⚠️  On ne compte QUE les boîtes à l'écran. Annoncer « 3 nouveaux » pour une
  //     autre boîte ferait cliquer « Afficher » sur une liste où ils ne sont
  //     pas — la pastille du rail, elle, dit déjà ce qui arrive ailleurs.
  //
  //     La vue par défaut est « Toutes » : en pratique, tout est couvert. Qui
  //     choisit une boîte restreint ses avis à celle-là, ce qui est cohérent
  //     avec ce qu'il regarde.
  const concernees = new Set(boitesAffichees);
  const nouveautes = useNouveautesDuMail(concernees.size > 0, { enFond: true });
  const total = (nouveautes?.boites ?? [])
    .filter((b) => concernees.has(b.boiteId))
    .reduce((n, b) => n + b.nouveaux, 0);
  const [vus, setVus] = useState(0);
  const [, demarrer] = useTransition();
  const router = useRouter();

  // Le serveur a repris la main (liste réaffichée, donc repère avancé) : notre
  // mémoire locale n'a plus de raison d'être.
  if (total < vus) setVus(total);
  const restants = Math.max(0, total - vus);

  /** `null` tant qu'on ne sait pas : rendu serveur, aucune API de notification. */
  const [permission, setPermission] = useState<NotificationPermission | null>(null);
  const annonce = useRef(0);
  const titreBase = useRef<string | null>(null);

  useEffect(() => {
    // Le navigateur seul sait si les bannières sont autorisées, et il n'y a pas
    // d'autre moment que le montage pour le lui demander. État de LECTURE, pas
    // un calcul — le même cas que la pastille des marchés.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (typeof Notification !== "undefined") setPermission(Notification.permission);
  }, []);

  // ── Le titre de l'onglet ──────────────────────────────────────────────────
  useEffect(() => {
    if (titreBase.current === null) titreBase.current = document.title;
    const base = titreBase.current;
    document.title = restants > 0 ? `(${restants}) ${base}` : base;
    return () => {
      document.title = base;
    };
  }, [restants]);

  // ── La bannière ───────────────────────────────────────────────────────────
  useEffect(() => {
    const precedent = annonce.current;
    annonce.current = restants;
    if (restants <= precedent) return;
    if (document.visibilityState === "visible") return;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;

    // `tag` : une seule bannière pour la messagerie, remplacée à chaque fois.
    // Dix messages ne font pas dix bannières empilées.
    const banniere = new Notification("NØDE Mail", {
      body: phraseDesNouveaux(restants),
      tag: "nodeos-mail-nouveaux",
    });
    banniere.onclick = () => {
      window.focus();
      banniere.close();
    };
  }, [restants]);

  async function demanderLesBannieres() {
    if (typeof Notification === "undefined") return;
    // L'appel DOIT partir d'un clic : les navigateurs refusent une demande
    // spontanée, et Safari la refuse définitivement pour la page.
    const reponse = await Notification.requestPermission();
    setPermission(reponse);
  }

  const afficher = () => {
    setVus(total);
    demarrer(() => router.refresh());
  };

  return (
    <div className="flex items-center gap-2">
      {restants > 0 && (
        <button
          type="button"
          onClick={afficher}
          className="animate-pop flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-[12px] font-semibold text-white transition-opacity hover:opacity-90"
        >
          <BellRing className="size-3.5" />
          {phraseDesNouveaux(restants)}
          <span className="font-normal opacity-80">— afficher</span>
        </button>
      )}

      {/* Proposé seulement quand le navigateur sait faire ET que rien n'est
          encore décidé : une fois accordé, la bannière va de soi ; une fois
          refusé, redemander ne sert à rien (le navigateur ne rouvre pas la
          question). */}
      {permission === "default" && (
        <button
          type="button"
          onClick={() => void demanderLesBannieres()}
          title="M'avertir sur le bureau quand un message arrive"
          className="flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-[13px] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
        >
          <Bell className="size-4" />
          <span className="hidden lg:inline">{"M'avertir"}</span>
        </button>
      )}
      {permission === "denied" && (
        <span
          title="Les notifications sont bloquées pour ce site dans les réglages de votre navigateur."
          className="hidden shrink-0 items-center gap-1.5 px-1 text-[12px] text-ink-faint lg:flex"
        >
          <BellOff className="size-3.5" />
          Avertissements bloqués
        </span>
      )}
    </div>
  );
}
