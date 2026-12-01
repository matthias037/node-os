"use client";

import { useState } from "react";
import { ArrowLeft, BellRing, Calculator, Check, Copy, FileQuestionMark, Handshake, MapPinned, MessageCircleQuestionMark, RotateCcw, Send, Sparkles, TriangleAlert, type LucideIcon } from "lucide-react";

import { Button } from "@/components/erp/button";
import { CLASSE_CHAMP, TuileDegrade } from "@/components/ia/connecteurs-kit";
import { CREDITS_COURRIER, GENRES, PRECISION_MAX, adresseDuComposeur, adresseMailto, genreDe, type Brouillon, type GenreDeCourrier } from "@/lib/marches/courrier-genres";
import { demanderCourrier } from "@/lib/marches/gestes";

/** Où en est la rédaction : on choisit un genre, on précise, on relit le brouillon. Un seul de ces trois écrans à la fois. */
export type EtatDuCourrier =
  | { phase: "choix" }
  | { phase: "saisie"; genre: GenreDeCourrier; precision: string; envoi?: boolean; refus?: string }
  | { phase: "brouillon"; genre: GenreDeCourrier; precision: string; brouillon: Brouillon; envoi?: boolean; refus?: string };

const HABITS: Record<GenreDeCourrier, { icone: LucideIcon; degrade: string }> = {
  question: { icone: MessageCircleQuestionMark, degrade: "bg-gradient-to-br from-sky-400 to-indigo-600" },
  visite: { icone: MapPinned, degrade: "bg-gradient-to-br from-emerald-400 to-teal-600" },
  devis: { icone: Calculator, degrade: "bg-gradient-to-br from-amber-400 to-orange-600" },
  groupement: { icone: Handshake, degrade: "bg-gradient-to-br from-fuchsia-400 to-purple-600" },
  motifs: { icone: FileQuestionMark, degrade: "bg-gradient-to-br from-rose-400 to-red-600" },
  relance: { icone: BellRing, degrade: "bg-gradient-to-br from-slate-400 to-slate-600" },
};

const COUT = `${CREDITS_COURRIER} crédit${CREDITS_COURRIER > 1 ? "s" : ""}`;

/**
 * L'e-mail rédigé par l'assistant — sans ses appels : la planche de charte le
 * monte avec un brouillon inventé, `CourrierDuMarche` avec le vrai.
 *
 * ⚠️  RIEN NE PART D'ICI. Le brouillon s'ouvre dans la messagerie de la
 *     personne (ou son logiciel de courrier), où elle le relit et l'envoie.
 */
export function VueDuCourrier({
  etat,
  messagerie,
  destinataire,
  surGenre,
  surPrecision,
  surRediger,
  surBrouillon,
  surRetour,
}: {
  etat: EtatDuCourrier;
  /** Le forfait comprend la messagerie : le brouillon s'y ouvre. Sinon, c'est le logiciel de courrier de la personne. */
  messagerie: boolean;
  /** L'adresse que l'acheteur publie dans l'avis ; vide quand il n'en donne pas. */
  destinataire: string;
  surGenre: (genre: GenreDeCourrier) => void;
  surPrecision: (precision: string) => void;
  surRediger: () => void;
  /** La personne corrige le brouillon avant de l'ouvrir dans sa messagerie. */
  surBrouillon: (brouillon: Brouillon) => void;
  surRetour: () => void;
}) {
  const [copie, setCopie] = useState(false);

  if (etat.phase === "choix") {
    return (
      <div>
        <div className="grid gap-2 sm:grid-cols-2">
          {GENRES.map((g) => (
            <button
              key={g.cle}
              type="button"
              onClick={() => surGenre(g.cle)}
              className="group flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 text-left transition-colors duration-150 hover:border-line-strong hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
            >
              <TuileDegrade degrade={HABITS[g.cle].degrade} icone={HABITS[g.cle].icone} taille="size-9" />
              <span className="min-w-0 text-[13px] font-medium text-ink">{g.libelle}</span>
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-ink-muted">{`L'assistant écrit un brouillon (${COUT}). Vous le relisez, et c'est vous qui l'envoyez.`}</p>
      </div>
    );
  }

  const genre = genreDe(etat.genre)!;
  const retour = (
    <button type="button" onClick={surRetour} className="inline-flex items-center gap-1.5 rounded-md text-[13px] font-medium text-ink-muted transition-colors hover:text-ink">
      <ArrowLeft className="size-4" />
      Un autre e-mail
    </button>
  );
  const refus = etat.refus ? (
    <p role="alert" className="animate-fade flex items-start gap-2 rounded-xl bg-[var(--color-danger-soft)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--color-danger)]">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      {etat.refus}
    </p>
  ) : null;

  if (etat.phase === "saisie") {
    const manque = genre.precision.requise && etat.precision.trim().length < 3;
    return (
      <div className="space-y-3">
        {retour}
        <div className="flex items-center gap-3">
          <TuileDegrade degrade={HABITS[genre.cle].degrade} icone={HABITS[genre.cle].icone} taille="size-9" />
          <p className="text-sm font-semibold text-ink">{genre.libelle}</p>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-muted">{genre.precision.libelle}</span>
          <textarea
            value={etat.precision}
            onChange={(e) => surPrecision(e.target.value.slice(0, PRECISION_MAX))}
            rows={3}
            placeholder={genre.precision.exemple}
            disabled={etat.envoi}
            className={`${CLASSE_CHAMP} resize-y`}
          />
        </label>
        {refus}
        <Button variant="primary" icon={Sparkles} onClick={surRediger} disabled={etat.envoi || manque}>
          {etat.envoi ? "L'assistant écrit…" : `Rédiger · ${COUT}`}
        </Button>
      </div>
    );
  }

  const { brouillon } = etat;
  const versLAcheteur = genre.destinataire === "acheteur" ? destinataire : "";
  const adresse = messagerie ? adresseDuComposeur(brouillon, versLAcheteur) : adresseMailto(brouillon, versLAcheteur);
  async function copier() {
    try {
      await navigator.clipboard.writeText(`${brouillon.objet}\n\n${brouillon.corps}`);
      setCopie(true);
      window.setTimeout(() => setCopie(false), 1800);
    } catch {
      /* Le presse-papiers est refusé hors d'un contexte sécurisé : le texte reste sélectionnable à la main. */
    }
  }

  return (
    <div className="animate-fade space-y-3">
      {retour}
      {brouillon.aVerifier.length > 0 ? (
        <div className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-[13px] leading-relaxed text-amber-800">
          <p className="flex items-center gap-1.5 font-medium">
            <TriangleAlert className="size-4 shrink-0" />À relire avant d&apos;envoyer
          </p>
          <ul className="mt-1 space-y-0.5">
            {brouillon.aVerifier.map((constat, i) => (
              <li key={i} className="break-words">
                {constat}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-ink-muted">Objet</span>
        <input value={brouillon.objet} onChange={(e) => surBrouillon({ ...brouillon, objet: e.target.value })} className={CLASSE_CHAMP} />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-ink-muted">Message</span>
        <textarea value={brouillon.corps} onChange={(e) => surBrouillon({ ...brouillon, corps: e.target.value })} rows={12} className={`${CLASSE_CHAMP} resize-y leading-relaxed`} />
      </label>
      {refus}
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={adresse}
          className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-[13px] font-medium text-white transition-colors duration-150 hover:bg-accent-strong"
        >
          <Send className="size-4" />
          {messagerie ? "Ouvrir dans ma messagerie" : "Ouvrir dans mon courrier"}
        </a>
        <Button icon={copie ? Check : Copy} onClick={() => void copier()}>
          {copie ? "Copié" : "Copier"}
        </Button>
        <Button variant="ghost" icon={RotateCcw} onClick={surRediger} disabled={etat.envoi}>
          {etat.envoi ? "L'assistant écrit…" : `Refaire · ${COUT}`}
        </Button>
      </div>
      <p className="text-xs leading-relaxed text-ink-muted">
        {genre.destinataire === "acheteur"
          ? versLAcheteur
            ? "Un brouillon, adressé au contact de l'avis : rien ne part tant que vous ne l'envoyez pas. Les questions sur un marché se posent le plus souvent sur la plateforme de l'acheteur — vérifiez le règlement."
            : "Un brouillon : l'avis ne donne pas d'adresse, à vous de l'indiquer. Les questions sur un marché se posent le plus souvent sur la plateforme de l'acheteur."
          : "Un brouillon : à vous d'indiquer le destinataire. Rien ne part tant que vous ne l'envoyez pas."}
      </p>
    </div>
  );
}

/** L'e-mail de l'assistant, branché : il demande le brouillon, et garde ce que la personne y corrige. */
export function CourrierDuMarche({ id, messagerie, destinataire }: { id: string; messagerie: boolean; destinataire: string }) {
  const [etat, setEtat] = useState<EtatDuCourrier>({ phase: "choix" });

  async function rediger() {
    if (etat.phase === "choix") return;
    const { genre, precision } = etat;
    setEtat({ ...etat, envoi: true, refus: undefined });
    const rendu = await demanderCourrier(id, genre, precision);
    // Un refus laisse en place ce que la personne avait déjà : sa précision, ou le brouillon précédent.
    setEtat((e) => (e.phase === "choix" ? e : "brouillon" in rendu ? { phase: "brouillon", genre, precision, brouillon: rendu.brouillon } : { ...e, envoi: false, refus: rendu.refus }));
  }

  return (
    <VueDuCourrier
      etat={etat}
      messagerie={messagerie}
      destinataire={destinataire}
      surGenre={(genre) => setEtat({ phase: "saisie", genre, precision: "" })}
      surPrecision={(precision) => setEtat((e) => (e.phase === "saisie" ? { ...e, precision } : e))}
      surRediger={() => void rediger()}
      surBrouillon={(brouillon) => setEtat((e) => (e.phase === "brouillon" ? { ...e, brouillon } : e))}
      surRetour={() => setEtat({ phase: "choix" })}
    />
  );
}
