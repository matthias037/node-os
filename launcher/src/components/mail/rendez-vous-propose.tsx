"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AlertCircle, CalendarPlus, Check, ChevronDown, Download, Loader2, Sparkles, Video } from "lucide-react";

import { DEGRADES, TuileDegrade } from "@/components/ia/connecteurs-kit";
import { GoogleCalendarIcon, OutlookIcon } from "@/components/ia/connector-brand-icons";
import type { SaisieRendezVous } from "@/lib/agenda/enregistres";
import { errorMessage, toApiError } from "@/lib/api-errors";

/**
 * Le rendez-vous qu'un message fixe, proposé sous son en-tête — et le bouton
 * qui l'ENREGISTRE dans l'agenda de NØDE OS.
 *
 * ── Ce que fait le clic ─────────────────────────────────────────────────────
 *
 * « Ajouter à mon agenda » enregistre le rendez-vous dans NØDE OS
 * (`POST /api/agenda/rendez-vous`) : il apparaît dans le calendrier de Projets,
 * et l'agenda « NØDE OS » que la personne a relié chez Google ou Microsoft le
 * reçoit dans la minute — c'est ce que le propriétaire a demandé le 15/10/2026
 * (« que ça mette à jour le calendrier qu'il y a déjà sur NØDE OS »).
 *
 * Le chevron ouvre les AUTRES agendas : l'événement prérempli dans Google
 * Agenda ou Outlook (un nouvel onglet, la personne enregistre là-bas), ou un
 * fichier `.ics`. Utile à qui n'a relié aucun agenda.
 *
 * C'est toujours un geste de la personne : l'IA a lu, rien n'est enregistré
 * sans ce clic.
 */

type Autre = "google" | "outlook" | "outlook-com" | "ics";

export interface LiensAgenda {
  google: string;
  outlook: string;
  "outlook-com": string;
}

const AUTRES: { id: Autre; libelle: string }[] = [
  { id: "google", libelle: "Google Agenda" },
  { id: "outlook", libelle: "Outlook (Microsoft 365)" },
  { id: "outlook-com", libelle: "Outlook.com" },
  { id: "ics", libelle: "Apple Calendrier ou autre (.ics)" },
];

function Icone({ id, className }: { id: Autre; className: string }) {
  if (id === "google") return <GoogleCalendarIcon className={className} />;
  if (id === "ics") return <Download className={`${className} text-ink-muted`} />;
  return <OutlookIcon className={className} />;
}

const CLASSE_BOUTON =
  "inline-flex h-9 items-center justify-center gap-2 bg-ink px-3.5 text-[13px] font-semibold text-white transition-colors duration-150 hover:bg-ink/85 disabled:cursor-wait disabled:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]";

type Etat =
  | { phase: "pret" }
  | { phase: "envoi" }
  | { phase: "fait"; deja: boolean; relie: boolean }
  | { phase: "erreur"; message: string };

/** Le calendrier de Projets, ouvert sur le mois du rendez-vous. */
const lienDuCalendrier = (jour: string) => `/gantt?vue=calendrier&jour=${jour}`;

export function AjouterAgenda({
  saisie,
  liens,
  ics,
  nomFichier,
}: {
  saisie: SaisieRendezVous;
  liens: LiensAgenda;
  ics: string;
  nomFichier: string;
}) {
  const [etat, setEtat] = useState<Etat>({ phase: "pret" });
  const [menu, setMenu] = useState(false);
  const zone = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const dehors = (e: PointerEvent) => {
      if (!zone.current?.contains(e.target as Node)) setMenu(false);
    };
    const echap = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(false);
    };
    document.addEventListener("pointerdown", dehors);
    document.addEventListener("keydown", echap);
    return () => {
      document.removeEventListener("pointerdown", dehors);
      document.removeEventListener("keydown", echap);
    };
  }, [menu]);

  async function enregistrer() {
    setEtat({ phase: "envoi" });
    try {
      const reponse = await fetch("/api/agenda/rendez-vous", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(saisie),
      });
      if (!reponse.ok) throw await toApiError(reponse);
      const corps = (await reponse.json()) as { deja: boolean; relie: boolean };
      setEtat({ phase: "fait", deja: corps.deja, relie: corps.relie });
    } catch (err) {
      setEtat({ phase: "erreur", message: errorMessage(err) });
    }
  }

  function telecharger() {
    setMenu(false);
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = nomFichier;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Laissé le temps au navigateur de commencer le téléchargement.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  if (etat.phase === "fait") {
    return (
      <div className="flex w-full shrink-0 flex-col items-start gap-1 @lg:w-auto @lg:items-end">
        <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--color-ok)]">
          <Check className="size-4 animate-rebond" />
          {etat.deja ? "Déjà dans votre agenda" : "Ajouté à votre agenda"}
        </span>
        <span className="text-[12px] text-ink-muted">
          {etat.relie ? "Il arrive aussi dans votre agenda relié. " : null}
          <Link href={lienDuCalendrier(saisie.jour)} className="font-medium text-ink underline-offset-2 hover:underline">
            Voir le calendrier
          </Link>
        </span>
      </div>
    );
  }

  return (
    <div ref={zone} className="relative flex w-full shrink-0 flex-col items-stretch gap-1 @lg:w-auto @lg:items-end">
      <div className="flex">
        <button
          type="button"
          onClick={enregistrer}
          disabled={etat.phase === "envoi"}
          className={`${CLASSE_BOUTON} flex-1 rounded-l-xl`}
        >
          {etat.phase === "envoi" ? <Loader2 className="size-4 animate-spin" /> : <CalendarPlus className="size-4" />}
          Ajouter à mon agenda
        </button>
        <button
          type="button"
          onClick={() => setMenu((m) => !m)}
          aria-haspopup="menu"
          aria-expanded={menu}
          aria-label="Ouvrir dans un autre agenda"
          title="Ouvrir dans un autre agenda"
          className={`${CLASSE_BOUTON} rounded-r-xl border-l border-white/20 px-2.5`}
        >
          <ChevronDown className={`size-4 transition-transform duration-150 ${menu ? "rotate-180" : ""}`} />
        </button>
      </div>

      {etat.phase === "erreur" ? (
        <span role="alert" className="inline-flex items-center gap-1 text-[12px] text-[var(--color-danger)]">
          <AlertCircle className="size-3.5 shrink-0" />
          {etat.message}
        </span>
      ) : null}

      {menu ? (
        <div
          role="menu"
          className="animate-fade absolute right-0 top-10 z-20 w-64 overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-[0_18px_40px_-18px_rgba(16,24,40,0.45)]"
        >
          <p className="px-3 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wide text-ink-muted">Autres agendas</p>
          {AUTRES.map((d) =>
            d.id === "ics" ? (
              <button
                key={d.id}
                type="button"
                role="menuitem"
                onClick={telecharger}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] text-ink transition-colors hover:bg-surface-2"
              >
                <Icone id={d.id} className="size-5" />
                {d.libelle}
              </button>
            ) : (
              <a
                key={d.id}
                role="menuitem"
                href={liens[d.id]}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMenu(false)}
                className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] text-ink transition-colors hover:bg-surface-2"
              >
                <Icone id={d.id} className="size-5" />
                {d.libelle}
              </a>
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}

/** La carte d'un rendez-vous proposé : ce que c'est, quand, où — et le bouton. */
export function CarteRendezVous({
  saisie,
  titre,
  quand,
  lieu,
  visio,
  liens,
  ics,
  nomFichier,
}: {
  saisie: SaisieRendezVous;
  titre: string;
  quand: string;
  lieu: string;
  /** Le service de la visioconférence (« Google Meet »), s'il y en a une. */
  visio: string | null;
  liens: LiensAgenda;
  ics: string;
  nomFichier: string;
}) {
  // ⚠️  La mise en page suit la largeur de la CARTE (`@container`), pas celle de
  //     l'écran : le panneau de lecture est étroit à côté de la liste, et une
  //     carte réglée sur l'écran y écrasait son texte à une lettre par ligne
  //     (vu sur la planche de charte). Sous 32 rem, le bouton passe dessous.
  return (
    <div className="@container animate-rise">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface-2 p-3 @lg:flex-nowrap">
        <TuileDegrade degrade={DEGRADES.agenda} icone={CalendarPlus} taille="size-10" />
        <div className="min-w-0 flex-1 space-y-0.5">
          {/* Le titre passe à la ligne plutôt que d'être coupé : sur un téléphone, la
              pastille lui prendrait la moitié de la place. */}
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-semibold text-ink">
            <span className="min-w-0 break-words">{titre}</span>
            <span
              title="Lu dans ce message par l'IA : vérifiez la date avant d'enregistrer."
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent-strong"
            >
              <Sparkles className="size-3" />
              Proposé par l&apos;IA
            </span>
          </p>
          <p className="text-[13px] text-ink-muted">
            <span className="font-medium text-ink/80">{quand}</span>
            {lieu ? ` · ${lieu}` : null}
            {visio ? (
              <span className="ml-1.5 inline-flex items-center gap-1 align-middle text-[12px]">
                <Video className="size-3.5" />
                {visio}
              </span>
            ) : null}
          </p>
        </div>
        <AjouterAgenda saisie={saisie} liens={liens} ics={ics} nomFichier={nomFichier} />
      </div>
    </div>
  );
}
