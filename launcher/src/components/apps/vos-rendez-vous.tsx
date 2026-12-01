"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, CalendarClock, MapPin, RefreshCw, Settings2 } from "lucide-react";

import { GoogleCalendarIcon, OutlookIcon } from "@/components/ia/connector-brand-icons";
import { TEXTES_DE_LAGENDA_LU, TEXTES_RENDEZVOUS, phraseDuRefus } from "@/config/rendezvous";
import { MAX_PAR_AGENDA, REFUS_A_REGLER, type RendezVous, type VosRendezVous } from "@/lib/agenda/rendezvous";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";

/**
 * « Vos rendez-vous », en haut de l'accueil : ceux d'aujourd'hui et de demain,
 * lus dans l'agenda de la personne au moment où elle ouvre la page.
 *
 * ── Rendu seulement à qui l'a demandé ───────────────────────────────────────
 *
 * La page ne monte ce bloc que si la personne a demandé la lecture
 * (`agendasALire`). Pour tous les autres, l'accueil est inchangé : ni
 * emplacement vide, ni invitation.
 *
 * ── Lu APRÈS l'affichage de la page ─────────────────────────────────────────
 *
 * La lecture passe par Google ou Microsoft : une seconde, parfois huit. La page
 * ne l'attend pas — elle s'affiche, et ce bloc se remplit ensuite. Rien n'est
 * gardé ici non plus : recharger la page, c'est relire.
 *
 * ⚠️  « Rien de prévu » ne s'écrit que si un agenda a RÉPONDU. Un agenda muet
 *     n'est pas un agenda vide : l'écrire ferait manquer un rendez-vous.
 */

const LOGOS: Record<Fournisseur, typeof GoogleCalendarIcon> = { google: GoogleCalendarIcon, microsoft: OutlookIcon };

/** Au-delà, la journée se déplie à la demande : l'accueil reste un accueil. */
const VISIBLES = 6;

export type VueDesRendezVous = { phase: "charge" } | { phase: "lu"; lu: VosRendezVous } | { phase: "patientez" } | { phase: "erreur" };

// « mercredi 7 octobre » — le jour est une DATE de calendrier : lue en temps
// universel, elle ne glisse pas d'un jour selon le fuseau du poste.
const JOUR = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
const dateEcrite = (jour: string) => {
  const d = new Date(`${jour}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? "" : JOUR.format(d);
};

function horaire(r: RendezVous): string {
  if (r.journee) return "Journée";
  if (r.de && r.a) return r.de === r.a ? r.de : `${r.de} – ${r.a}`;
  if (r.de) return `dès ${r.de}`;
  return r.a ? `jusqu'à ${r.a}` : "Journée";
}

/** Le bloc de l'accueil : il lit, puis montre. */
export function VosRendezVousBloc() {
  const [tour, setTour] = useState(0);
  const [vue, setVue] = useState<VueDesRendezVous>({ phase: "charge" });

  useEffect(() => {
    let annule = false;

    async function charger() {
      try {
        const res = await fetch("/api/rendezvous", { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const lu = (await res.json()) as VosRendezVous | { patientez: number };
        if (annule) return;
        setVue("patientez" in lu ? { phase: "patientez" } : { phase: "lu", lu });
      } catch {
        if (!annule) setVue({ phase: "erreur" });
      }
    }

    void charger();
    return () => {
      annule = true;
    };
  }, [tour]);

  const relire = () => {
    setVue({ phase: "charge" });
    setTour((n) => n + 1);
  };

  return <BlocDesRendezVous vue={vue} surRelire={relire} />;
}

/**
 * Le bloc sans sa lecture : ce qu'il montre pour un état donné. La planche de
 * charte s'en sert pour le présenter état par état, sans agenda ni session.
 */
export function BlocDesRendezVous({ vue, surRelire }: { vue: VueDesRendezVous; surRelire: () => void }) {
  // La personne a cessé la lecture depuis un autre onglet : plus rien à montrer.
  if (vue.phase === "lu" && vue.lu.agendas.length === 0) return null;

  const lu = vue.phase === "lu" ? vue.lu : null;
  const repondu = lu ? lu.agendas.filter((a) => a.refus === null) : [];
  const plusieurs = (lu?.agendas.length ?? 0) > 1;

  return (
    <section aria-labelledby="titre-rendez-vous" className="animate-rise space-y-4 rounded-2xl border border-line bg-surface p-6 shadow-xs">
      <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="rounded-xl bg-gradient-to-br from-fuchsia-500 to-purple-600 p-2 text-white shadow-xs">
            <CalendarClock className="size-5" />
          </div>
          <div className="min-w-0">
            <h2 id="titre-rendez-vous" className="truncate text-base font-bold text-ink">
              {TEXTES_RENDEZVOUS.bloc}
            </h2>
            <p className="truncate text-xs text-ink-muted">
              {lu && repondu.length > 0
                ? `Lus à l'instant dans ${repondu.map((a) => TEXTES_DE_LAGENDA_LU[a.fournisseur].agenda).join(" et ")}.`
                : "Aujourd'hui et demain, lus dans votre agenda."}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={surRelire}
            disabled={vue.phase === "charge"}
            aria-label="Relire mes rendez-vous"
            title="Relire mes rendez-vous"
            className="grid size-8 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] disabled:opacity-60 sm:size-9"
          >
            <RefreshCw className={`size-4 ${vue.phase === "charge" ? "animate-spin" : ""}`} />
          </button>
          <Link
            href="/ia/connecteurs?pour=rendezvous"
            aria-label="Régler l'affichage de mes rendez-vous"
            title="Régler l'affichage de mes rendez-vous"
            className="grid size-8 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] sm:size-9"
          >
            <Settings2 className="size-4" />
          </Link>
        </div>
      </div>

      {vue.phase === "charge" ? (
        <div className="grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2" aria-busy="true" aria-label="Lecture de vos rendez-vous">
          {[0, 1].map((colonne) => (
            <div key={colonne} className="space-y-3">
              <div className="h-3 w-32 animate-pulse rounded bg-surface-2" />
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3">
                  <div className="h-4 w-24 animate-pulse rounded bg-surface-2" />
                  <div className="h-4 flex-1 animate-pulse rounded bg-surface-2" />
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : vue.phase === "erreur" || vue.phase === "patientez" ? (
        <p className="flex items-start gap-2.5 text-[13px] leading-relaxed text-ink-muted">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
          <span>
            {vue.phase === "patientez"
              ? "Trop de lectures à la suite. Patientez une minute, puis relisez. "
              : "Vos rendez-vous n'ont pas pu être lus pour l'instant. "}
            <button type="button" onClick={surRelire} className="font-medium text-ink underline underline-offset-2 hover:no-underline">
              Relire
            </button>
          </span>
        </p>
      ) : lu ? (
        <>
          {/* ⚠️  Les jours ne s'affichent que si un agenda a répondu : sans cela,
              « Rien de prévu » serait écrit au-dessus d'un agenda qu'on n'a pas lu. */}
          {repondu.length > 0 ? (
            <div className="grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2">
              {([0, 1] as const).map((jour) => (
                <Jour
                  key={jour}
                  titre={jour === 0 ? "Aujourd'hui" : "Demain"}
                  date={dateEcrite(lu.jours[jour])}
                  lignes={lu.rendezVous.filter((r) => r.jour === jour)}
                  avecLogo={plusieurs}
                />
              ))}
            </div>
          ) : null}

          {lu.agendas.map((a) => {
            const t = TEXTES_DE_LAGENDA_LU[a.fournisseur];
            if (a.refus) {
              return (
                <p key={a.fournisseur} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-ink-muted">
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
                  <span>
                    {`${phraseDuRefus(a.fournisseur, a.refus)} `}
                    {REFUS_A_REGLER.has(a.refus) ? (
                      <Link href="/ia/connecteurs?pour=rendezvous" className="font-medium text-ink underline underline-offset-2 hover:no-underline">
                        Régler
                      </Link>
                    ) : (
                      <button type="button" onClick={surRelire} className="font-medium text-ink underline underline-offset-2 hover:no-underline">
                        Relire
                      </button>
                    )}
                  </span>
                </p>
              );
            }
            // Ce qui manque est DIT : un rendez-vous qu'on n'a pas su lire, ou une
            // liste coupée, ne doit pas passer pour une journée plus légère.
            const manques = [
              a.illisibles > 0 ? `${a.illisibles} rendez-vous de ${t.votreAgenda} n'${a.illisibles > 1 ? "ont" : "a"} pas pu être lu${a.illisibles > 1 ? "s" : ""}.` : null,
              a.tronque ? `Seuls les ${MAX_PAR_AGENDA} premiers rendez-vous de ${t.votreAgenda} sont lus.` : null,
            ].filter((m): m is string => m !== null);
            return manques.length > 0 ? (
              <p key={a.fournisseur} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-ink-muted">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-ink-faint" />
                <span>{manques.join(" ")}</span>
              </p>
            ) : null;
          })}
        </>
      ) : null}
    </section>
  );
}

function Jour({ titre, date, lignes, avecLogo }: { titre: string; date: string; lignes: RendezVous[]; avecLogo: boolean }) {
  const [tout, setTout] = useState(false);
  const montrees = tout ? lignes : lignes.slice(0, VISIBLES);
  const cachees = lignes.length - montrees.length;

  return (
    <div className="min-w-0 space-y-1.5">
      <p className="flex items-baseline gap-2 text-xs">
        <span className="font-bold uppercase tracking-wider text-ink">{titre}</span>
        <span className="truncate text-ink-muted">{date}</span>
      </p>
      {lignes.length === 0 ? (
        <p className="py-1.5 text-[13px] text-ink-muted">{TEXTES_RENDEZVOUS.aucun}</p>
      ) : (
        <ul>
          {montrees.map((r, i) => (
            <li key={`${i}-${r.de ?? "j"}-${r.titre ?? ""}`}>
              <Ligne r={r} avecLogo={avecLogo} />
            </li>
          ))}
        </ul>
      )}
      {cachees > 0 ? (
        <button
          type="button"
          onClick={() => setTout(true)}
          className="rounded-md text-[13px] font-medium text-ink-muted underline-offset-2 transition-colors hover:text-ink hover:underline"
        >
          {`+ ${cachees} autre${cachees > 1 ? "s" : ""}`}
        </button>
      ) : null}
    </div>
  );
}

function Ligne({ r, avecLogo }: { r: RendezVous; avecLogo: boolean }) {
  const Logo = LOGOS[r.fournisseur];
  // Sur un téléphone, l'heure passe AU-DESSUS de l'intitulé : côte à côte, elle
  // lui prendrait le tiers de la ligne et tout intitulé un peu long serait coupé.
  const contenu = (
    <>
      <span className="shrink-0 text-xs font-semibold tabular-nums text-ink sm:w-[6.75rem] sm:pt-px sm:text-[13px]">{horaire(r)}</span>
      <span className="flex min-w-0 flex-1 items-start gap-2">
        <span className="min-w-0 flex-1">
          <span className={`line-clamp-2 break-words text-sm font-medium sm:line-clamp-1 ${r.prive || !r.titre ? "italic text-ink-muted" : "text-ink"}`}>
            {r.prive ? TEXTES_RENDEZVOUS.prive : (r.titre ?? TEXTES_RENDEZVOUS.sansTitre)}
          </span>
          {r.lieu ? (
            <span className="flex items-center gap-1 text-xs text-ink-muted">
              <MapPin className="size-3 shrink-0" />
              <span className="truncate">{r.lieu}</span>
            </span>
          ) : null}
        </span>
        {avecLogo ? <Logo className="mt-0.5 size-4 shrink-0" aria-label={TEXTES_DE_LAGENDA_LU[r.fournisseur].agenda} /> : null}
      </span>
    </>
  );
  // Un rendez-vous terminé reste lisible, mais l'œil va au suivant.
  const classe = `-mx-2 flex flex-col gap-0.5 rounded-lg px-2 py-1.5 sm:flex-row sm:items-start sm:gap-3 ${r.passe ? "opacity-55" : ""}`;

  return r.lien ? (
    <a
      href={r.lien}
      target="_blank"
      rel="noreferrer noopener"
      className={`${classe} transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]`}
    >
      {contenu}
    </a>
  ) : (
    <div className={classe}>{contenu}</div>
  );
}
