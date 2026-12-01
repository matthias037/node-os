"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  Building2,
  CalendarClock,
  ChevronDown,
  ClipboardList,
  CloudOff,
  Coins,
  ExternalLink,
  FileText,
  Handshake,
  Hourglass,
  Info,
  Layers,
  ListChecks,
  Mail,
  MailPlus,
  MapPin,
  Phone,
  RefreshCw,
  RotateCcw,
  Scale,
  ScrollText,
  SearchX,
  Sparkles,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";

import { AcheteurDuMarche, ContactAuCarnet, useAcheteurDuMarche, VueDeLAcheteur, type PhaseDeLAcheteur } from "@/components/crm/marches/acheteur-du-marche";
import { Puce, Resume, type AnnonceAffichee, type EtatDeCarte } from "@/components/crm/marches/annonce-carte";
import { CourrierDuMarche } from "@/components/crm/marches/courrier-du-marche";
import { CarteDeLAcheteur, CarteDeLAssistant, EnTeteDuTableau, TuilesDuTableau, useGagnantsDuMetier, type AssistantDuDossier, type PhaseDesGagnantsCourts } from "@/components/crm/marches/tableau-de-bord";
import { ParcoursDeLaReponse, VueDuParcours } from "@/components/crm/marches/parcours";
import { Button } from "@/components/erp/button";
import { StatTile } from "@/components/erp/stat-tile";
import { Pastille, Repli, TuileDegrade } from "@/components/ia/connecteurs-kit";
import { EmptyState } from "@/components/ui/empty-state";
import { preparerEcritures } from "@/lib/erp/api";
import { echeance as echeanceEnMots, echeanceEnClair, familleCourte, jourCourt, lieuDeLaCarte, lignesDeLEvolution, type LigneDEvolution } from "@/lib/marches/affichage";
import { jourDeParis } from "@/lib/marches/annonce";
import { adresseAcceptable, contactDuCarnet } from "@/lib/marches/contact";
import { CREDITS_COURRIER } from "@/lib/marches/courrier-genres";
import { montantEnTuile, type CritereDuDossier, type Dossier } from "@/lib/marches/dossier";
import type { Etape } from "@/lib/marches/etapes";
import { demanderResume, enregistrerDecision, reserveDuSuivi, suivreLeMarche } from "@/lib/marches/gestes";
import { LIBELLES_DES_TYPES, type TypeDeMarche } from "@/lib/marches/profil";
import { avancement, type Avancement, type RelanceLue } from "@/lib/marches/tableau";

/** Ce que rend `GET /api/crm/marches/avis/<id>`. */
export interface DonneesDuDossier {
  annonce: AnnonceAffichee;
  dossier: Dossier;
  etapes: Etape[];
  dirigeant: boolean;
  /** La veille est ouverte à cet espace : une affaire qui suit ce marché se recale seule. */
  veille?: boolean;
  /** Faux quand les rectificatifs n'ont pas pu être lus : la date affichée est celle de l'avis d'origine. */
  suitesLues?: boolean;
  /** Le tableau de bord est ouvert à cet espace (`MARCHES_TABLEAU_ESPACES`) : la page prend sa nouvelle mise en page. */
  tableau?: boolean;
  /** Ce que l'assistant a écrit de ce marché — là où il est ouvert. `null` ou absent : pas d'assistant. */
  assistant?: AssistantDuDossier | null;
}

/**
 * Ce que le tableau de bord montre en plus de l'avis : l'acheteur (registre et
 * marchés attribués, lus après l'affichage de la page), qui gagne dans le
 * métier (lu à la demande), et où en est la réponse.
 */
export interface DonneesDuTableau {
  acheteur: PhaseDeLAcheteur;
  gagnants: PhaseDesGagnantsCourts;
  /** « Qui gagne dans votre métier ? » : lu seulement quand la personne le demande. */
  surGagnants: () => void;
  /** `null` : marché non suivi, ou relances de l'affaire pas encore lues. */
  avancement: Avancement | null;
}

export type PhaseDuDossier = { phase: "chargement" } | { phase: "panne"; sature: boolean } | { phase: "introuvable" } | { phase: "pret"; d: DonneesDuDossier };

const COUT_DU_RESUME = 2;

const TEINTES = {
  ok: "bg-emerald-50 text-emerald-700",
  warn: "bg-amber-50 text-amber-800",
  danger: "bg-rose-50 text-rose-700",
  neutral: "bg-surface-2 text-ink-muted",
} as const;

type CleDeVolet = "etapes" | "ecrire" | "remettre" | "jugement" | "lots" | "regles" | "dates" | "acheteur" | "savoir";

/**
 * Un volet du dossier : son titre, ce qu'il contient en un mot, et son contenu
 * replié. Un seul s'ouvre à la fois — la page se lit comme un sommaire, pas
 * comme un mur.
 */
function Volet({
  ancre,
  icone,
  degrade,
  titre,
  resume,
  ouvert,
  surBascule,
  garde = false,
  children,
}: {
  /** Son nom dans la page : une carte du tableau de bord y amène (« Tous ses marchés » ouvre « L'acheteur »). */
  ancre?: CleDeVolet;
  icone: LucideIcon;
  degrade: string;
  titre: string;
  resume: string;
  ouvert: boolean;
  surBascule: () => void;
  /** Le contenu reste monté, caché, une fois le volet refermé : ce qu'il a lu ou fait n'est pas perdu. */
  garde?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section id={ancre ? `volet-${ancre}` : undefined} className="scroll-mt-4 overflow-hidden rounded-2xl border border-line bg-surface transition-colors duration-150 hover:border-line-strong">
      <h3>
        <button
          type="button"
          onClick={surBascule}
          aria-expanded={ouvert}
          className="group flex w-full items-center gap-3.5 px-4 py-3.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-accent)] sm:px-5"
        >
          <TuileDegrade degrade={degrade} icone={icone} taille="size-10" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-ink">{titre}</span>
            <span className="block truncate text-[13px] text-ink-muted">{resume}</span>
          </span>
          <ChevronDown className={`size-4 shrink-0 text-ink-faint transition-transform duration-200 ${ouvert ? "rotate-180" : ""}`} />
        </button>
      </h3>
      {ouvert || garde ? (
        <div hidden={!ouvert} className="animate-fade border-t border-line px-4 py-4 sm:px-5">
          {children}
        </div>
      ) : null}
    </section>
  );
}

const Rien = ({ children }: { children: React.ReactNode }) => <p className="text-[13px] leading-relaxed text-ink-muted">{children}</p>;

function Liste({ lignes }: { lignes: readonly string[] }) {
  return (
    <ul className="space-y-1.5">
      {lignes.map((l, i) => (
        <li key={i} className="flex gap-2 text-[13px] leading-relaxed text-ink">
          <span aria-hidden="true" className="mt-[0.55em] size-1.5 shrink-0 rounded-full bg-accent" />
          <span className="min-w-0 break-words">{l}</span>
        </li>
      ))}
    </ul>
  );
}

function Criteres({ criteres }: { criteres: readonly CritereDuDossier[] }) {
  return (
    <ul className="space-y-2.5">
      {criteres.map((c, i) => (
        <li key={i} className="text-[13px] leading-relaxed text-ink">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="min-w-0 break-words font-medium">{c.nom}</span>
            {c.poids ? <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold tabular-nums text-accent-strong">{c.poids}</span> : null}
          </div>
          {c.detail ? (
            <div className="mt-1">
              <Repli titre="Le détail">
                <p className="text-[13px] leading-relaxed text-ink-muted">{c.detail}</p>
              </Repli>
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function LienExterne({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink transition-colors duration-150 hover:border-line-strong hover:bg-surface-hover"
    >
      {children}
      <ExternalLink className="size-3.5 text-ink-faint" />
    </a>
  );
}

const pluriel = (n: number, mot: string, mots = `${mot}s`): string => `${n} ${n > 1 ? mots : mot}`;
const mouvementReduit = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Ce que l'acheteur a publié depuis l'avis — en tête du dossier : une date
 * limite repoussée se lit avant tout le reste.
 *
 * ⚠️  Des dates et un lien, jamais le texte du rectificatif (il porte des noms).
 */
function CeQuiAChange({ lignes, recalage }: { lignes: readonly LigneDEvolution[]; /** Le marché est suivi, et la veille recale l'affaire. */ recalage: boolean }) {
  return (
    <section aria-label="Ce qui a changé depuis l'avis" className="animate-rise rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 sm:px-5">
      <ul className="space-y-2.5">
        {lignes.map((l) => (
          <li key={l.cle} className="flex items-start gap-3">
            <BellRing className="mt-0.5 size-4 shrink-0 text-amber-700" />
            {/* Le lien sous la phrase sur un téléphone (aligné sur elle, pas sur l'icône), à sa droite sur un écran large. */}
            <div className="min-w-0 flex-1 sm:flex sm:items-start sm:justify-between sm:gap-4">
              <p className="min-w-0 text-[13px] font-medium leading-relaxed text-amber-900">{l.texte}</p>
              {l.lien.interne ? (
                <Link href={l.lien.href} className="mt-1 inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-amber-900 underline underline-offset-2 sm:mt-0">
                  {l.lien.libelle}
                  <ArrowRight className="size-3.5" />
                </Link>
              ) : (
                <a href={l.lien.href} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-amber-900 underline underline-offset-2 sm:mt-0">
                  {l.lien.libelle}
                  <ExternalLink className="size-3.5" />
                </a>
              )}
            </div>
          </li>
        ))}
      </ul>
      {recalage ? <p className="mt-2 pl-7 text-xs leading-relaxed text-amber-800">L&apos;affaire suit : son échéance et ses relances se recalent seules, dans les deux heures.</p> : null}
    </section>
  );
}

/**
 * Le dossier, sans ses appels : ce que la planche de charte monte avec des
 * données inventées, et ce que `DossierDuMarche` nourrit avec les vraies.
 */
export function VueDuDossier({
  etat,
  carte,
  messagerie,
  tableau,
  relances,
  acheteur,
  carnet,
  courrier,
  surRecharger,
  surSuivre,
  surResumer,
  surEcarter,
  surRetablir,
}: {
  etat: PhaseDuDossier;
  carte: EtatDeCarte;
  /** Le forfait comprend la messagerie : « Écrire » ouvre le composeur interne. */
  messagerie: boolean;
  /** Le tableau de bord, là où il est ouvert : l'en-tête, les tuiles et les deux cartes remplacent le haut de la page d'avant. */
  tableau?: DonneesDuTableau;
  /** Les relances de l'affaire, quand le marché est suivi : les étapes s'y cochent. */
  relances?: React.ReactNode;
  /** Sa fiche au registre et ses marchés attribués : montés quand « L'acheteur » s'ouvre, pas avant. */
  acheteur?: React.ReactNode;
  /** « Ajouter à mes interlocuteurs », quand l'avis donne de quoi joindre son contact. */
  carnet?: React.ReactNode;
  /** L'e-mail rédigé par l'assistant : un brouillon, que la personne relit et envoie elle-même. */
  courrier?: React.ReactNode;
  surRecharger: () => void;
  surSuivre: () => void;
  surResumer: () => void;
  surEcarter: () => void;
  surRetablir: () => void;
}) {
  const [ouvert, setOuvert] = useState<CleDeVolet | null>("etapes");
  // « L'acheteur » lit le registre et le BOAMP en s'ouvrant : une fois vu, il reste monté — refermer n'y fait rien relire.
  const [acheteurVu, setAcheteurVu] = useState(false);
  // « Écrire » aussi : refermer le volet ne doit pas faire perdre un brouillon payé.
  const [ecrireVu, setEcrireVu] = useState(false);
  const basculer = (cle: CleDeVolet) => () => {
    if (cle === "acheteur") setAcheteurVu(true);
    if (cle === "ecrire") setEcrireVu(true);
    setOuvert((o) => (o === cle ? null : cle));
  };
  // Depuis une carte du tableau de bord : le volet s'ouvre (il ne se referme pas s'il l'était déjà), et la page y descend.
  const amener = (cle: CleDeVolet) => () => {
    if (cle === "acheteur") setAcheteurVu(true);
    if (cle === "ecrire") setEcrireVu(true);
    setOuvert(cle);
    requestAnimationFrame(() => document.getElementById(`volet-${cle}`)?.scrollIntoView({ block: "start", behavior: mouvementReduit() ? "auto" : "smooth" }));
  };
  // Un refus se dit là où le geste a été fait : celui du résumé dans la carte de l'assistant, les autres dans l'en-tête.
  const [refusDeLAssistant, setRefusDeLAssistant] = useState(false);
  const depuis = (assistant: boolean, geste: () => void) => () => {
    setRefusDeLAssistant(assistant);
    geste();
  };

  const retour = (
    <Link href="/crm/marches" className="inline-flex items-center gap-1.5 rounded-md text-[13px] font-medium text-ink-muted transition-colors hover:text-ink">
      <ArrowLeft className="size-4" />
      Marchés publics
    </Link>
  );

  if (etat.phase === "chargement") {
    return (
      <div className="space-y-5">
        {retour}
        <div className="h-40 animate-pulse rounded-2xl border border-line bg-surface" aria-hidden="true" />
        <div className="space-y-3" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[4.25rem] animate-pulse rounded-2xl border border-line bg-surface" />
          ))}
        </div>
      </div>
    );
  }

  if (etat.phase === "introuvable") {
    return (
      <div className="space-y-5">
        {retour}
        <EmptyState icon={SearchX} title="Cet avis n'est plus au BOAMP" description="Il a été retiré du portail, ou son numéro est faux. Ce que vous suivez n'est pas perdu : l'affaire est dans le CRM." />
      </div>
    );
  }

  if (etat.phase === "panne") {
    return (
      <div className="space-y-5">
        {retour}
        <EmptyState
          icon={CloudOff}
          title="Le BOAMP ne répond pas"
          description={etat.sature ? "Le service public qui publie les marchés refuse les demandes pour l'instant. Réessayez dans quelques minutes." : "C'est le service public qui publie les marchés. Réessayez dans quelques minutes."}
          action={
            <Button icon={RefreshCw} onClick={surRecharger}>
              Réessayer
            </Button>
          }
        />
      </div>
    );
  }

  const { annonce: a, dossier: d, etapes } = etat.d;
  const suivie = a.suivi?.etat === "suivie" && !carte.ecartee;
  const ecartee = carte.ecartee ?? a.suivi?.etat === "ecartee";
  const occupe = Boolean(carte.occupe);
  const delai = echeanceEnMots(a.joursRestants);
  // L'heure écrite dans l'avis l'emporte sur celle de la liste, qui ne l'a que pour les avis nationaux.
  const jour = d.echeance?.jour ?? a.jourLimite;
  const heure = d.echeance?.heure ?? a.heureLimite;
  const lieu = d.lieu || lieuDeLaCarte(a.lieux, a.departements.length);
  const autres = a.descripteurs.length - a.metiersReconnus.length;

  const candidature = d.pieces.filter((p) => p.quand === "candidature").map((p) => p.libelle);
  const siRetenu = d.pieces.filter((p) => p.quand === "attribution").map((p) => p.libelle);
  const lotsJuges = d.lots.filter((l) => l.criteres.length > 0);
  const nbCriteres = d.criteres.length > 0 ? d.criteres.length : (lotsJuges[0]?.criteres.length ?? 0);
  const regles = d.conditions.length + (d.visite ? 1 : 0);
  const contact = d.contact;
  const montant = montantEnTuile(d.montant);
  const changements = lignesDeLEvolution(a.evolution, { jour, heure });

  return (
    <div className="space-y-5">
      {retour}

      {changements.length > 0 ? <CeQuiAChange lignes={changements} recalage={suivie && Boolean(etat.d.veille) && changements.some((l) => l.cle === "rectifie")} /> : null}
      {etat.d.veille && etat.d.suitesLues === false ? (
        <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-[13px] leading-relaxed text-amber-800">
          Les avis rectificatifs n&apos;ont pas pu être lus : vérifiez la date limite sur l&apos;avis officiel.
        </p>
      ) : null}

      {tableau ? (
        <>
          {/* ── Le tableau de bord : quand, quoi, pour qui, où en est la réponse — puis les chiffres, l'assistant, l'acheteur ── */}
          <EnTeteDuTableau
            annonce={a}
            dossier={d}
            jour={jour}
            heure={heure}
            suivie={suivie}
            ecartee={ecartee}
            carte={carte}
            refus={refusDeLAssistant ? undefined : carte.refus}
            dejaDit={changements.length > 0}
            assistant={etat.d.assistant ?? null}
            avancement={suivie ? tableau.avancement : null}
            surSuivre={depuis(false, surSuivre)}
            surEcarter={depuis(false, surEcarter)}
            surRetablir={depuis(false, surRetablir)}
          />
          <TuilesDuTableau dossier={d} acheteur={tableau.acheteur} />
          <CarteDeLAssistant carte={carte} refus={refusDeLAssistant ? carte.refus : undefined} assistant={etat.d.assistant ?? null} coutDuResume={COUT_DU_RESUME} surResumer={depuis(true, surResumer)} surEcrire={courrier ? amener("ecrire") : undefined} />
          <CarteDeLAcheteur acheteur={tableau.acheteur} gagnants={tableau.gagnants} surGagnants={tableau.surGagnants} surDetail={amener("acheteur")} />
        </>
      ) : (
        <>
          {/* ── L'essentiel : quand, quoi, pour qui — et les trois gestes ── */}
          <div className="animate-rise rounded-2xl border border-line bg-surface p-4 sm:p-5">
            <div className="flex gap-3.5 sm:gap-5">
              <div className={`flex w-[5.5rem] shrink-0 flex-col items-center justify-center self-start rounded-2xl px-2 py-3 text-center ${TEINTES[delai.ton]}`}>
                <span className="text-lg font-semibold leading-tight tabular-nums">{delai.texte}</span>
                {jourCourt(jour) ? <span className="mt-0.5 text-xs leading-tight opacity-80">{jourCourt(jour)}</span> : null}
                {heure ? <span className="text-xs leading-tight opacity-80">{`à ${heure}`}</span> : null}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-semibold leading-snug text-ink sm:text-lg">{a.objet}</h2>
                <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-ink-muted">
                  <span className="inline-flex min-w-0 items-center gap-1">
                    <Building2 className="size-3.5 shrink-0 text-ink-faint" />
                    <span className="truncate">{d.acheteur.nom || a.acheteur || "Acheteur non précisé"}</span>
                  </span>
                  {lieu ? (
                    <span className="inline-flex min-w-0 items-center gap-1">
                      <MapPin className="size-3.5 shrink-0 text-ink-faint" />
                      <span className="truncate">{lieu}</span>
                    </span>
                  ) : null}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {a.metiersReconnus.map((m) => (
                    <Puce key={m} forte>
                      {m}
                    </Puce>
                  ))}
                  {autres > 0 ? <Puce>{`+ ${pluriel(autres, "autre métier", "autres métiers")}`}</Puce> : null}
                  {a.types.map((t) => (
                    <Puce key={t}>{LIBELLES_DES_TYPES[t as TypeDeMarche] ?? t}</Puce>
                  ))}
                  {a.famille ? <Puce>{familleCourte(a.famille)}</Puce> : null}
                  {/* Le bandeau du haut le dit déjà, avec ses dates : la pastille ne reste que pour un avis republié dont on ne sait rien de plus. */}
                  {a.rectificatif && changements.length === 0 ? <Pastille ton="attention">Avis rectifié</Pastille> : null}
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3.5">
              {suivie ? (
                <>
                  <Pastille ton="ok">Suivi</Pastille>
                  {a.suivi?.affaire ? (
                    <Link
                      href={`/crm/affaires/${encodeURIComponent(a.suivi.affaire)}`}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-[13px] font-medium text-white transition-colors hover:bg-accent-strong"
                    >
                      <Handshake className="size-4" />
                      Ouvrir l&apos;affaire
                    </Link>
                  ) : null}
                </>
              ) : ecartee ? (
                <>
                  <Pastille ton="neutre">Écarté</Pastille>
                  <Button icon={RotateCcw} disabled={occupe} onClick={surRetablir}>
                    Remettre dans la liste
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="primary" icon={Handshake} disabled={occupe} onClick={surSuivre}>
                    {carte.occupe === "suivre" ? "Création de l'affaire…" : "Suivre ce marché"}
                  </Button>
                  <Button variant="ghost" icon={X} disabled={occupe} onClick={surEcarter}>
                    Écarter
                  </Button>
                </>
              )}
              {carte.resume ? null : (
                <Button variant="ghost" icon={Sparkles} disabled={occupe} onClick={surResumer}>
                  {carte.occupe === "resumer" ? "Lecture de l'avis…" : `Résumer · ${COUT_DU_RESUME} crédits`}
                </Button>
              )}
              <span className="ml-auto">
                <LienExterne href={a.url}>Avis officiel</LienExterne>
              </span>
            </div>

            {carte.occupe === "resumer" ? (
              <p role="status" className="animate-fade mt-3 text-[13px] leading-relaxed text-ink-muted">
                L&apos;assistant lit l&apos;avis en entier : comptez jusqu&apos;à une minute.
              </p>
            ) : null}
            {carte.occupe === "suivre" ? (
              <p role="status" className="animate-fade mt-3 text-[13px] leading-relaxed text-ink-muted">
                L&apos;affaire s&apos;ouvre dans le CRM, avec ses étapes dans vos relances.
              </p>
            ) : null}
            {carte.refus ? (
              <p role="alert" className="animate-fade mt-3 flex items-start gap-2 rounded-xl bg-[var(--color-danger-soft)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--color-danger)]">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                {carte.refus}
              </p>
            ) : null}
            {carte.resume ? <Resume resume={carte.resume} /> : null}
          </div>

          {/* ── Trois chiffres. Une case vide se dit : « non écrit » n'est pas « zéro ». ── */}
          {/* Chaque tuile dans une grille d'une case : elle prend la hauteur de sa voisine, même quand elle n'a pas de sous-titre. */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="grid">
              <StatTile label="Montant" value={montant.valeur || "Non écrit"} icon={Coins} hint={d.montant ? montant.precision || undefined : d.lots.some((l) => l.montant) ? "Donné lot par lot" : "Voir le règlement"} />
            </div>
            <div className="grid">
              <StatTile label="Durée" value={d.duree || "Non écrite"} icon={Hourglass} hint={d.duree ? undefined : d.lots.some((l) => l.duree) ? "Donnée lot par lot" : "Voir le règlement"} />
            </div>
            <div className="col-span-2 grid sm:col-span-1">
              <StatTile label="Lots" value={d.lots.length > 0 ? String(d.lots.length) : "Un seul marché"} icon={Layers} hint={d.lots.length > 0 ? "Chacun se répond à part" : undefined} />
            </div>
          </div>
        </>
      )}

      {/* ── Les étapes : le plan avant « Suivre », puis le parcours qui se coche — chacune dit comment la faire ── */}
      <Volet
        icone={ListChecks}
        degrade="bg-gradient-to-br from-rose-400 to-pink-600"
        titre="Les étapes de la réponse"
        resume={
          suivie && relances
            ? tableau?.avancement && tableau.avancement.total > 0
              ? tableau.avancement.prochaine
                ? `${tableau.avancement.faites} sur ${tableau.avancement.total} · à faire : ${tableau.avancement.prochaine.titre}`
                : "Toutes les étapes sont faites"
              : "Où en est la réponse, et comment faire chaque étape"
            : etapes.length > 0
              ? `${pluriel(etapes.length, "étape")}, et comment faire chacune`
              : "Aucune étape à proposer"
        }
        ouvert={ouvert === "etapes"}
        surBascule={basculer("etapes")}
        garde
      >
        {suivie && relances ? relances : <VueDuParcours etapes={etapes} dossier={d} annonce={a} relances={null} aujourdHui={jourDeParis(new Date())} />}
      </Volet>

      {courrier ? (
        <Volet
          ancre="ecrire"
          icone={MailPlus}
          degrade="bg-gradient-to-br from-cyan-400 to-blue-600"
          titre="Écrire"
          resume={`Un e-mail rédigé par l'assistant · ${CREDITS_COURRIER} crédit${CREDITS_COURRIER > 1 ? "s" : ""}`}
          ouvert={ouvert === "ecrire"}
          surBascule={basculer("ecrire")}
          garde={ecrireVu}
        >
          {courrier}
        </Volet>
      ) : null}

      <Volet
        icone={ClipboardList}
        degrade="bg-gradient-to-br from-amber-400 to-orange-500"
        titre="Ce qu'il faut remettre"
        resume={candidature.length > 0 ? pluriel(candidature.length, "pièce demandée", "pièces demandées") : "L'avis renvoie au règlement de la consultation"}
        ouvert={ouvert === "remettre"}
        surBascule={basculer("remettre")}
      >
        {candidature.length > 0 ? <Liste lignes={candidature} /> : <Rien>La liste des pièces est dans le règlement de la consultation, à télécharger avec le dossier.</Rien>}
        {siRetenu.length > 0 ? (
          <div className="mt-3">
            <Repli titre={`Seulement si vous êtes retenu · ${siRetenu.length}`}>
              <Liste lignes={siRetenu} />
            </Repli>
          </div>
        ) : null}
        {d.liens.documents ? (
          <div className="mt-4">
            <LienExterne href={d.liens.documents}>Dossier de consultation</LienExterne>
          </div>
        ) : null}
      </Volet>

      <Volet
        icone={Scale}
        degrade="bg-gradient-to-br from-violet-500 to-indigo-600"
        titre="Comment l'offre est jugée"
        resume={nbCriteres > 0 ? `${pluriel(nbCriteres, "critère")}${d.criteres.length === 0 && lotsJuges.length > 1 ? ", différents selon le lot" : ""}` : "Les critères sont dans le règlement de la consultation"}
        ouvert={ouvert === "jugement"}
        surBascule={basculer("jugement")}
      >
        {d.criteres.length > 0 ? (
          <Criteres criteres={d.criteres} />
        ) : lotsJuges.length > 0 ? (
          <div className="space-y-4">
            {lotsJuges.map((l, i) => (
              <div key={i}>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-ink-faint">{l.titre}</p>
                <Criteres criteres={l.criteres} />
              </div>
            ))}
          </div>
        ) : (
          <Rien>L&apos;avis n&apos;écrit pas ses critères : ils sont dans le règlement de la consultation.</Rien>
        )}
      </Volet>

      {d.lots.length > 0 ? (
        <Volet icone={Layers} degrade="bg-gradient-to-br from-sky-400 to-blue-600" titre="Les lots" resume={pluriel(d.lots.length, "lot")} ouvert={ouvert === "lots"} surBascule={basculer("lots")}>
          <ul className="space-y-3">
            {d.lots.map((l, i) => (
              <li key={i} className="rounded-xl bg-surface-2 px-3.5 py-3">
                <p className="break-words text-[13px] font-medium leading-snug text-ink">{l.titre}</p>
                {l.montant || l.duree || l.lieu ? (
                  <p className="mt-1.5 flex flex-wrap gap-1.5">
                    {l.montant ? <Puce>{l.montant}</Puce> : null}
                    {l.duree ? <Puce>{l.duree}</Puce> : null}
                    {l.lieu ? <Puce>{l.lieu}</Puce> : null}
                  </p>
                ) : null}
                {l.description ? (
                  <div className="mt-2">
                    <Repli titre="La description">
                      <p className="text-[13px] leading-relaxed text-ink-muted">{l.description}</p>
                    </Repli>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </Volet>
      ) : null}

      <Volet
        icone={ScrollText}
        degrade="bg-gradient-to-br from-emerald-400 to-teal-600"
        titre="Les règles du jeu"
        resume={d.visite ? "Visite obligatoire" : regles > 0 ? pluriel(regles, "règle écrite", "règles écrites") : "Rien d'écrit dans l'avis"}
        ouvert={ouvert === "regles"}
        surBascule={basculer("regles")}
      >
        {d.visite ? <p className="mb-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-[13px] leading-relaxed text-amber-800">{d.visite}</p> : null}
        {d.conditions.length > 0 ? <Liste lignes={d.conditions} /> : d.visite ? null : <Rien>L&apos;avis ne précise ni le mode de dépôt ni les variantes : voir le règlement de la consultation.</Rien>}
      </Volet>

      <Volet
        icone={CalendarClock}
        degrade="bg-gradient-to-br from-fuchsia-500 to-purple-600"
        titre="Dates et adresses"
        resume={jour ? `Dépôt avant le ${echeanceEnClair({ jour, heure })}` : "Date limite non écrite"}
        ouvert={ouvert === "dates"}
        surBascule={basculer("dates")}
      >
        <dl className="space-y-2 text-[13px]">
          {jour ? (
            <div className="flex flex-wrap gap-x-3">
              <dt className="text-ink-muted">Date limite de réception des offres</dt>
              <dd className="font-medium text-ink">{`${echeanceEnClair({ jour, heure })}${heure ? "" : " — l'heure exacte est sur l'avis officiel"}`}</dd>
            </div>
          ) : null}
          {d.dates.map((x) => (
            <div key={x.libelle} className="flex flex-wrap gap-x-3">
              <dt className="text-ink-muted">{x.libelle}</dt>
              <dd className="text-ink">{x.quand}</dd>
            </div>
          ))}
          {d.reference ? (
            <div className="flex flex-wrap gap-x-3">
              <dt className="text-ink-muted">Référence de l&apos;acheteur</dt>
              <dd className="break-all text-ink">{d.reference}</dd>
            </div>
          ) : null}
        </dl>
        {heure ? <p className="mt-2 text-xs text-ink-muted">L&apos;heure est celle que l&apos;acheteur a écrite dans l&apos;avis.</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          {d.liens.documents ? <LienExterne href={d.liens.documents}>Dossier de consultation</LienExterne> : null}
          {d.liens.depot && d.liens.depot !== d.liens.documents ? <LienExterne href={d.liens.depot}>Dépôt des offres</LienExterne> : null}
          {d.liens.profil ? <LienExterne href={d.liens.profil}>Profil d&apos;acheteur</LienExterne> : null}
        </div>
      </Volet>

      <Volet
        ancre="acheteur"
        icone={Building2}
        degrade="bg-gradient-to-br from-lime-400 to-green-600"
        titre="L'acheteur"
        resume={[d.acheteur.nom || a.acheteur, contact ? "un contact dans l'avis" : ""].filter(Boolean).join(" · ") || "Non précisé"}
        ouvert={ouvert === "acheteur"}
        surBascule={basculer("acheteur")}
        garde={acheteurVu}
      >
        <p className="text-sm font-medium text-ink">{d.acheteur.nom || a.acheteur}</p>
        <p className="mt-0.5 text-[13px] leading-relaxed text-ink-muted">{[d.acheteur.adresse, d.acheteur.siret ? `${d.acheteur.siret.length === 9 ? "SIREN" : "SIRET"} ${d.acheteur.siret}` : ""].filter(Boolean).join(" · ")}</p>
        {d.acheteur.site ? (
          <div className="mt-3">
            <LienExterne href={d.acheteur.site}>Son site</LienExterne>
          </div>
        ) : null}
        {contact ? (
          <div className="mt-4 rounded-xl bg-surface-2 px-3.5 py-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-faint">Le contact de l&apos;avis</p>
            <p className="mt-1 break-words text-[13px] font-medium text-ink">{[contact.nom, contact.fonction].filter(Boolean).join(" — ") || "Service de l'acheteur"}</p>
            <p className="break-all text-[13px] text-ink-muted">{[contact.courriel, contact.telephone].filter(Boolean).join(" · ")}</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {contact.courriel ? (
                <a
                  href={messagerie ? `/mail?composer=1&a=${encodeURIComponent(contact.courriel)}&objet=${encodeURIComponent(`Avis n° ${a.id} — ${a.objet}`.slice(0, 160))}` : `mailto:${contact.courriel}`}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-hover"
                >
                  <Mail className="size-4" />
                  Écrire
                </a>
              ) : null}
              {contact.telephone ? (
                <a
                  href={`tel:${contact.telephone.replace(/\s+/g, "")}`}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-hover"
                >
                  <Phone className="size-4" />
                  Appeler
                </a>
              ) : null}
              {carnet}
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-ink-muted">Publié par l&apos;acheteur pour ce marché. Les questions sur le marché se posent le plus souvent sur sa plateforme.</p>
          </div>
        ) : null}
        {acheteur}
      </Volet>

      {d.description || d.aSavoir.length > 0 ? (
        <Volet
          icone={Info}
          degrade="bg-gradient-to-br from-slate-400 to-slate-600"
          titre="À savoir"
          resume={d.aSavoir.length > 0 ? pluriel(d.aSavoir.length, "précision de l'acheteur", "précisions de l'acheteur") : "La description du marché"}
          ouvert={ouvert === "savoir"}
          surBascule={basculer("savoir")}
        >
          <div className="space-y-3">
            {d.description && d.description !== a.objet ? <p className="break-words text-[13px] leading-relaxed text-ink">{d.description}</p> : null}
            {d.aSavoir.map((x, i) => (
              <p key={i} className="break-words text-[13px] leading-relaxed text-ink-muted">
                {x}
              </p>
            ))}
          </div>
        </Volet>
      ) : null}

      {/* La licence ouverte demande de dire d'où viennent les données. */}
      <p className="flex items-center justify-center gap-1.5 text-center text-[11px] leading-relaxed text-ink-faint">
        <FileText className="size-3 shrink-0" />
        Lu dans l&apos;avis publié au BOAMP (DILA), licence ouverte. Le règlement de la consultation fait foi.
      </p>
    </div>
  );
}

const lire = async (reponse: Response): Promise<Record<string, unknown>> => ((await reponse.json().catch(() => ({}))) as Record<string, unknown>) ?? {};

/** Le dossier branché : il lit l'avis, et fait les trois gestes. */
export function DossierDuMarche({ id, messagerie }: { id: string; messagerie: boolean }) {
  const [etat, setEtat] = useState<PhaseDuDossier>({ phase: "chargement" });
  const [carte, setCarte] = useState<EtatDeCarte>({});
  const tour = useRef(0);

  const charger = useCallback(async () => {
    const moi = (tour.current += 1);
    setEtat({ phase: "chargement" });
    try {
      const reponse = await fetch(`/api/crm/marches/avis/${encodeURIComponent(id)}`, { cache: "no-store" });
      const corps = await lire(reponse);
      if (moi !== tour.current) return;
      if (reponse.status === 404) setEtat({ phase: "introuvable" });
      else if (!reponse.ok || !corps.annonce) setEtat({ phase: "panne", sature: corps.sature === true });
      else setEtat({ phase: "pret", d: corps as unknown as DonneesDuDossier });
    } catch {
      if (moi === tour.current) setEtat({ phase: "panne", sature: false });
    }
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger();
  }, [charger]);

  // « Suivre » écrit chez Frappe : le jeton est éprouvé pendant que la personne lit encore le dossier.
  useEffect(() => {
    void preparerEcritures();
  }, []);

  // L'assistant écrit la fiche de ce marché pendant qu'on lit : elle est reprise sans recharger le dossier — ni les
  // volets ouverts ni un geste en cours ne bougent. Trois relectures au plus.
  const relectures = useRef(0);
  // Chaque relecture TENTÉE arme la suivante, qu'elle ait réussi ou non : une lecture manquée ne fige pas la carte.
  const [relues, setRelues] = useState(0);
  const enPreparation = etat.phase === "pret" && etat.d.assistant?.enPreparation === true;
  useEffect(() => {
    if (!enPreparation || relectures.current >= 3) return;
    const minuteur = window.setTimeout(async () => {
      relectures.current += 1;
      try {
        const reponse = await fetch(`/api/crm/marches/avis/${encodeURIComponent(id)}`, { cache: "no-store" });
        if (!reponse.ok) return;
        const neuf = (await reponse.json()) as DonneesDuDossier;
        setEtat((e) => (e.phase === "pret" ? { phase: "pret", d: { ...e.d, assistant: neuf.assistant ?? e.d.assistant } } : e));
      } catch {
        /* la relecture suivante réessaiera */
      } finally {
        setRelues((n) => n + 1);
      }
    }, 9_000);
    return () => window.clearTimeout(minuteur);
  }, [enPreparation, relues, id]);

  const surCarte = (suite: EtatDeCarte) => setCarte((c) => ({ ...c, ...suite }));
  const surSuivi = (suivi: AnnonceAffichee["suivi"]) => setEtat((e) => (e.phase === "pret" ? { phase: "pret", d: { ...e.d, annonce: { ...e.d.annonce, suivi } } } : e));
  const donnees = etat.phase === "pret" ? etat.d : null;

  async function suivre() {
    if (!donnees) return;
    surCarte({ occupe: "suivre", refus: undefined });
    try {
      const cree = await suivreLeMarche(donnees.annonce, donnees.etapes);
      surSuivi({ etat: "suivie", affaire: cree.affaire });
      surCarte({ occupe: undefined, ecartee: false, refus: reserveDuSuivi(cree) });
    } catch (err) {
      surCarte({ occupe: undefined, refus: err instanceof Error && err.message ? err.message : "L'affaire n'a pas pu être créée." });
    }
  }

  async function resumer() {
    if (!donnees) return;
    surCarte({ occupe: "resumer", refus: undefined });
    const rendu = await demanderResume(donnees.annonce.id);
    surCarte("resume" in rendu ? { occupe: undefined, resume: rendu.resume } : { occupe: undefined, refus: rendu.refus });
  }

  async function decider(etatVoulu: "ecartee" | null) {
    if (!donnees) return;
    surCarte({ occupe: "ecarter", refus: undefined });
    try {
      await enregistrerDecision(donnees.annonce, etatVoulu);
      surSuivi(etatVoulu ? { etat: "ecartee", affaire: null } : null);
      surCarte({ occupe: undefined, ecartee: etatVoulu === "ecartee" });
    } catch (err) {
      surCarte({ occupe: undefined, refus: err instanceof Error && err.message ? err.message : "La décision n'a pas été enregistrée." });
    }
  }

  const affaire = donnees?.annonce.suivi?.etat === "suivie" ? donnees.annonce.suivi.affaire : null;
  const contact = donnees?.dossier.contact ?? null;
  const nomDeLAcheteur = donnees ? donnees.dossier.acheteur.nom || donnees.annonce.acheteur : "";

  // ── Le tableau de bord, là où il est ouvert ──
  // L'acheteur est lu UNE fois, dès que l'avis est là : les tuiles et son volet partagent cette lecture.
  const tableau = donnees?.tableau === true;
  const { etat: acheteur, recharger: relireLAcheteur } = useAcheteurDuMarche(id, tableau);
  const gagnants = useGagnantsDuMetier();
  // Où en est la réponse : compté sur les relances de l'affaire, que leur panneau lit et tient à jour — sans les relire.
  const [avancee, setAvancee] = useState<{ affaire: string; a: Avancement } | null>(null);
  const surRelances = useCallback(
    (relances: readonly RelanceLue[]) => {
      if (affaire) setAvancee({ affaire, a: avancement(relances, jourDeParis(new Date())) });
    },
    [affaire],
  );

  return (
    <VueDuDossier
      etat={etat}
      carte={carte}
      messagerie={messagerie}
      // Un avancement lu pour une AUTRE affaire (marché écarté puis suivi de nouveau) ne se montre pas.
      tableau={tableau ? { acheteur, gagnants: gagnants.etat, surGagnants: gagnants.demander, avancement: avancee && avancee.affaire === affaire ? avancee.a : null } : undefined}
      acheteur={tableau ? <VueDeLAcheteur etat={acheteur} surRecharger={relireLAcheteur} /> : <AcheteurDuMarche id={id} />}
      // L'adresse du brouillon est celle que l'acheteur publie dans l'avis — quand elle a la forme d'une adresse.
      courrier={<CourrierDuMarche id={id} messagerie={messagerie} destinataire={adresseAcceptable(contact?.courriel ?? "")} />}
      // Le bouton n'existe que si l'avis donne de quoi joindre ce contact : une fiche sans adresse ni téléphone n'a rien à faire au carnet.
      carnet={contact && contactDuCarnet(contact, nomDeLAcheteur) ? <ContactAuCarnet contact={contact} acheteur={nomDeLAcheteur} affaire={affaire ?? null} /> : undefined}
      // Une fois suivi, les étapes VIVENT dans les relances de l'affaire : le parcours les coche, et les explique.
      relances={
        affaire && donnees ? (
          <ParcoursDeLaReponse etapes={donnees.etapes} dossier={donnees.dossier} annonce={donnees.annonce} affaire={affaire} surChange={tableau ? surRelances : undefined} />
        ) : undefined
      }
      surRecharger={() => void charger()}
      surSuivre={() => void suivre()}
      surResumer={() => void resumer()}
      surEcarter={() => void decider("ecartee")}
      surRetablir={() => void decider(null)}
    />
  );
}
