"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, CalendarClock, Check, Eraser, Eye, FlaskConical, Link2, Lock, Power, RefreshCw, ToggleRight, Unlink, type LucideIcon } from "lucide-react";

import { Button } from "@/components/erp/button";
import { Section } from "@/components/erp/section";
import { GoogleCalendarIcon, OutlookIcon } from "@/components/ia/connector-brand-icons";
import { CLASSE_LIEN_BOUTON, ChampACopier, DEGRADES, Message, Pastille, Repli, TuileDegrade, type Retour } from "@/components/ia/connecteurs-kit";
import { estApplicationBureau } from "@/config/bureau";
import {
  GARANTIES_DE_LECTURE,
  RETOURS_RENDEZVOUS,
  TEXTES_DE_LAGENDA_LU,
  TEXTES_RENDEZVOUS,
  compteDeRendezVous,
  phraseDuRefus,
  type GarantieDeLecture,
} from "@/config/rendezvous";
import type { EtatsDesComptes } from "@/lib/agenda/etat-comptes";
import { REFUS_A_REGLER } from "@/lib/agenda/rendezvous";
import type { CompteDeRendezVous, EtatDesRendezVous } from "@/lib/agenda/rendezvous-etat";
import { errorMessage, toApiError } from "@/lib/api-errors";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { phraseDIssue, quand } from "@/lib/connecteurs/affichage";
import { PASTILLES_DE_LECTURE, etatDesRendezVousBranches, momentDeLecture } from "@/lib/connecteurs/vue-densemble";

/**
 * Le panneau « Vos rendez-vous » : la personne demande que ses rendez-vous
 * d'aujourd'hui et de demain soient lus dans son agenda et affichés sur son
 * accueil — ou retire sa demande.
 *
 * ── Un geste par agenda, et la preuve ───────────────────────────────────────
 *
 * Une carte par agenda ouvert à l'espace (Google Agenda, Outlook), avec UN
 * bouton. Une fois la lecture demandée, la carte ne dit pas « Activé » : elle
 * dit ce que la dernière lecture a rendu, et quand — « Dernière lecture le
 * 07/10/2026 à 22:14 : 3 rendez-vous ». Sa pastille n'est verte que si une
 * lecture a abouti.
 *
 * ── Ce qui est dit AVANT ────────────────────────────────────────────────────
 *
 * Jusqu'ici NØDE OS promettait de ne pas lire les rendez-vous. Il les lit
 * désormais pour qui le demande : les quatre garanties sont donc affichées en
 * clair tant que rien n'est demandé, et restent à un clic ensuite.
 *
 * L'état est tenu par l'écran (`Connecteurs`), pas ici : la tuile doit changer
 * au moment même où ce panneau change.
 */

const ICONES_GARANTIES: Record<GarantieDeLecture["cle"], LucideIcon> = { demande: ToggleRight, garde: Eraser, prive: Lock, assistant: Eye };
const LOGOS: Record<Fournisseur, typeof GoogleCalendarIcon> = { google: GoogleCalendarIcon, microsoft: OutlookIcon };

/** Su seulement dans le navigateur : au rendu du serveur, on se croit dans un navigateur ordinaire. */
function useDansLeBureau(): boolean {
  return useSyncExternalStore(
    () => () => undefined,
    () => estApplicationBureau(navigator.userAgent),
    () => false,
  );
}

export function BlocRendezVous({
  etat,
  surEtat,
  surComptes,
  retours = {},
}: {
  etat: EtatDesRendezVous;
  surEtat: (etat: EtatDesRendezVous) => void;
  /** Cesser la lecture peut délier le compte : le panneau de l'agenda doit le savoir aussitôt. */
  surComptes: (comptes: EtatsDesComptes) => void;
  /** L'issue d'un parcours chez un fournisseur, quand la personne en revient POUR ses rendez-vous. */
  retours?: Partial<Record<Fournisseur, string>>;
}) {
  const dansLeBureau = useDansLeBureau();
  const [occupe, setOccupe] = useState<string | null>(null);
  const [dit, setDit] = useState<Retour | undefined>(() => {
    for (const f of etat.fournisseurs) {
      // « relie » n'a pas de phrase : la carte montre ce qui vient d'être lu, et c'est mieux qu'une phrase.
      const issue = phraseDIssue(RETOURS_RENDEZVOUS, retours[f]);
      if (issue) return { ton: issue.ton, texte: issue.texte(f) };
    }
    return undefined;
  });

  if (etat.fournisseurs.length === 0) return null;
  const t = TEXTES_RENDEZVOUS;
  const pastille = etatDesRendezVousBranches(etat);
  const rienDeDemande = etat.fournisseurs.every((f) => !etat.comptes[f]?.demandeLe);

  const geste = async (action: "lire" | "ne_plus_lire", fournisseur: Fournisseur) => {
    setOccupe(`${action}-${fournisseur}`);
    setDit(undefined);
    try {
      const res = await fetch("/api/rendezvous", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, fournisseur }),
      });
      if (!res.ok) throw await toApiError(res);
      const lu = (await res.json()) as { rendezvous: EtatDesRendezVous; comptes: EtatsDesComptes; message?: string; ton?: "ok" | "erreur" };
      surEtat(lu.rendezvous);
      surComptes(lu.comptes);
      if (lu.message) setDit({ ton: lu.ton === "erreur" ? "erreur" : "ok", texte: lu.message });
    } catch (err) {
      setDit({ ton: "erreur", texte: errorMessage(err) });
    } finally {
      setOccupe(null);
    }
  };

  // Une navigation, pas un appel : le navigateur part chez le fournisseur.
  const partir = (fournisseur: Fournisseur) => {
    setOccupe(`relier-${fournisseur}`);
    window.location.assign(`/api/rendezvous/${fournisseur}/relier`);
  };

  const garanties = (
    <ul className="grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-2">
      {GARANTIES_DE_LECTURE.map((g) => {
        const Icone = ICONES_GARANTIES[g.cle];
        return (
          <li key={g.cle} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-ink-muted">
            <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg bg-fuchsia-50 text-fuchsia-700">
              <Icone className="size-3.5" />
            </span>
            <span>
              <strong className="font-medium text-ink">{g.titre}</strong>
              {g.texte}
            </span>
          </li>
        );
      })}
    </ul>
  );

  return (
    <Section>
      <div className="space-y-5">
        <div className="group flex items-start gap-3.5">
          <TuileDegrade degrade={DEGRADES.rendezvous} icone={CalendarClock} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h2 className="text-base font-semibold tracking-tight text-ink">{t.titre}</h2>
              {rienDeDemande ? null : <Pastille ton={pastille.ton}>{pastille.libelle}</Pastille>}
            </div>
            <p className="mt-0.5 text-[13px] leading-relaxed text-ink-muted">{t.resume}</p>
          </div>
        </div>

        <Message retour={dit} />

        {/* Tant que rien n'est demandé, les garanties sont à l'écran : c'est sur elles que la personne décide. */}
        {rienDeDemande ? garanties : null}

        <div className="space-y-3">
          {etat.fournisseurs.map((f) => (
            <CarteDAgenda
              key={f}
              fournisseur={f}
              compte={etat.comptes[f]}
              enEssai={etat.enEssai.includes(f)}
              lienDApprobation={etat.lienDApprobation}
              horsNavigateur={TEXTES_DE_LAGENDA_LU[f].navigateurSeulement && dansLeBureau}
              occupe={occupe}
              surLire={() => void geste("lire", f)}
              surArret={() => void geste("ne_plus_lire", f)}
              surDepart={() => partir(f)}
            />
          ))}
        </div>

        {rienDeDemande ? null : <Repli titre="Ce que NØDE OS lit, et ce qu'il n'en fait pas">{garanties}</Repli>}
      </div>
    </Section>
  );
}

const BANDEAUX = {
  ok: { cadre: "border-emerald-200 bg-emerald-50", icone: "text-[var(--color-ok)]" },
  info: { cadre: "border-blue-200 bg-blue-50", icone: "text-blue-600" },
  attention: { cadre: "border-amber-200 bg-amber-50", icone: "text-[var(--color-warn)]" },
  neutre: { cadre: "border-line bg-surface-2", icone: "text-ink-faint" },
} as const;

function Bandeau({ ton, children }: { ton: keyof typeof BANDEAUX; children: React.ReactNode }) {
  const b = BANDEAUX[ton];
  return (
    <p className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-[13px] leading-relaxed text-ink ${b.cadre}`}>
      {ton === "ok" ? <Check className={`mt-0.5 size-4 shrink-0 ${b.icone}`} strokeWidth={3} /> : <AlertCircle className={`mt-0.5 size-4 shrink-0 ${b.icone}`} />}
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** Un agenda : son logo, son état en un mot, la preuve, et UN geste principal. */
function CarteDAgenda({
  fournisseur,
  compte,
  enEssai,
  lienDApprobation,
  horsNavigateur,
  occupe,
  surLire,
  surArret,
  surDepart,
}: {
  fournisseur: Fournisseur;
  compte: CompteDeRendezVous | undefined;
  enEssai: boolean;
  lienDApprobation: string | null;
  horsNavigateur: boolean;
  occupe: string | null;
  surLire: () => void;
  surArret: () => void;
  surDepart: () => void;
}) {
  const t = TEXTES_DE_LAGENDA_LU[fournisseur];
  const Logo = LOGOS[fournisseur];
  // Le même calcul que la tuile du haut de l'écran : une carte et sa tuile ne peuvent pas se contredire.
  const moment = momentDeLecture(compte);
  const pastille = PASTILLES_DE_LECTURE[moment];
  const inactif = occupe !== null;
  const lu = quand(compte?.luLe);

  // Ce qui ne va pas, dit dans les mots de la personne — le plus grave d'abord.
  const aRegler =
    moment !== "a_regler" || !compte
      ? null
      : compte.rompue
        ? phraseDuRefus(fournisseur, "a_relier")
        : !compte.permise
          ? phraseDuRefus(fournisseur, "autorisation")
          : compte.refus
            ? phraseDuRefus(fournisseur, compte.refus)
            : null;
  // « Sans agenda » ne se répare pas en repassant chez le fournisseur.
  const seRepareEnRepartant = moment === "a_regler" && compte?.refus !== "sans_agenda";
  // Un agenda qui n'a pas répondu la dernière fois : dit, sans alarmer — il reprendra seul.
  const passager = compte?.refus && !REFUS_A_REGLER.has(compte.refus) ? phraseDuRefus(fournisseur, compte.refus) : null;

  const arret = (
    <Button variant="ghost" icon={Power} disabled={inactif} onClick={surArret}>
      {occupe === `ne_plus_lire-${fournisseur}` ? "Arrêt…" : "Ne plus les lire"}
    </Button>
  );

  const depart = (libelle: string) =>
    horsNavigateur ? (
      <Bandeau ton="neutre">
        {`${t.compte} refuse d'afficher son écran de connexion dans une application. Ouvrez NØDE OS dans votre navigateur pour le demander : vos rendez-vous s'afficheront ensuite ici aussi.`}
      </Bandeau>
    ) : (
      <Button variant="primary" icon={moment === "a_regler" ? RefreshCw : Link2} disabled={inactif} onClick={surDepart}>
        {occupe === `relier-${fournisseur}` ? "Ouverture…" : libelle}
      </Button>
    );

  return (
    <div id={`rendezvous-${fournisseur}`} className="scroll-mt-24 space-y-3 rounded-xl border border-line p-4">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-surface">
          <Logo className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-sm font-semibold text-ink">{t.agenda}</p>
          <Pastille ton={pastille.ton}>{pastille.libelle}</Pastille>
        </div>
      </div>

      {moment === "lu" && compte ? (
        <>
          {/* ── La preuve : ce que la dernière lecture a rendu, datée. ── */}
          <Bandeau ton="ok">
            {`Dernière lecture ${lu ?? "à l'instant"} : ${compteDeRendezVous(compte.nombre ?? 0)}.`}
            <span className="block text-ink-muted">{`Compte : ${compte.compte}`}</span>
          </Bandeau>
          {passager ? <p className="text-[13px] leading-relaxed text-ink-muted">{passager}</p> : null}
          <div className="flex flex-wrap items-center gap-1.5">
            <Link href="/apps" className={CLASSE_LIEN_BOUTON}>
              Voir sur mon accueil
              <ArrowRight className="size-4 text-ink-muted" />
            </Link>
            {arret}
          </div>
        </>
      ) : moment === "attente" && compte ? (
        <>
          <Bandeau ton="info">
            {passager ?? `Demandé ${quand(compte.demandeLe) ?? "à l'instant"}. La première lecture a lieu à l'ouverture de votre accueil.`}
            <span className="block text-ink-muted">{`Compte : ${compte.compte}`}</span>
          </Bandeau>
          <div className="flex flex-wrap items-center gap-1.5">
            <Link href="/apps" className={CLASSE_LIEN_BOUTON}>
              Ouvrir mon accueil
              <ArrowRight className="size-4 text-ink-muted" />
            </Link>
            {arret}
          </div>
        </>
      ) : moment === "a_regler" && compte ? (
        <>
          <Bandeau ton="attention">
            {aRegler}
            <span className="block text-ink-muted">{`Compte : ${compte.compte}`}</span>
          </Bandeau>
          <div className="flex flex-wrap items-center gap-1.5">
            {seRepareEnRepartant ? depart("Demander de nouveau") : null}
            {arret}
          </div>
        </>
      ) : moment === "un_clic" && compte ? (
        <>
          <p className="text-[13px] leading-relaxed text-ink-muted">
            {"Votre compte "}
            <strong className="font-medium text-ink">{compte.compte}</strong>
            {" est déjà relié : un clic suffit, sans repasser chez "}
            {`${t.compte}.`}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="primary" icon={CalendarClock} disabled={inactif} onClick={surLire}>
              {occupe === `lire-${fournisseur}` ? "Lecture…" : "Afficher mes rendez-vous"}
            </Button>
            {/* Un compte relié qui ne sert à rien d'autre doit pouvoir être retiré d'ici. */}
            {compte.seul ? (
              <Button variant="ghost" icon={Unlink} disabled={inactif} onClick={surArret}>
                Délier ce compte
              </Button>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <p className="text-[13px] leading-relaxed text-ink-muted">{t.avantDePartir}</p>
          {enEssai && t.pendantLEssai && !horsNavigateur ? (
            <p className="flex items-start gap-2.5 rounded-xl border border-dashed border-line-strong px-4 py-3 text-[13px] leading-relaxed text-ink-muted">
              <FlaskConical className="mt-0.5 size-4 shrink-0 text-ink-muted" />
              <span>{t.pendantLEssai}</span>
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-1.5">
            {depart(t.demander)}
            {compte?.seul ? (
              <Button variant="ghost" icon={Unlink} disabled={inactif} onClick={surArret}>
                Délier ce compte
              </Button>
            ) : null}
          </div>
        </>
      )}

      {/* ── L'accord de l'administrateur (Microsoft 365) ──────────────────────
          Tant que la lecture n'est pas en place : c'est ce lien qu'on transmet
          quand Microsoft répond « Approbation requise ». */}
      {t.avecApprobation && moment !== "lu" && moment !== "un_clic" ? (
        <Repli titre="Microsoft affiche « Approbation requise » ?">
          <div className="space-y-2 rounded-xl border border-line bg-surface-2 px-4 py-3">
            <p className="text-[13px] leading-relaxed text-ink-muted">
              {"Microsoft réserve à l'administrateur de chaque organisation le droit d'ouvrir les agendas à un logiciel. Il approuve une fois, pour toute l'entreprise : transmettez-lui ce lien, valable trente jours."}
            </p>
            {lienDApprobation ? (
              <ChampACopier valeur={lienDApprobation} libelle="Lien d'approbation à transmettre à l'administrateur Microsoft 365" />
            ) : (
              <p className="text-[13px] leading-relaxed text-[var(--color-warn)]">
                {"Le lien d'approbation n'a pas pu être préparé. Rechargez la page ; si cela se reproduit, écrivez-nous depuis le support."}
              </p>
            )}
          </div>
        </Repli>
      ) : null}
    </div>
  );
}
