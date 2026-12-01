"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  AlertCircle,
  Check,
  ChevronRight,
  Eraser,
  Eye,
  FlaskConical,
  Folder,
  FolderPlus,
  FolderSearch,
  Link2,
  ListChecks,
  Loader2,
  Power,
  RefreshCw,
  Sparkles,
  X,
  type LucideIcon,
} from "lucide-react";

import { Button } from "@/components/erp/button";
import { Section } from "@/components/erp/section";
import { GoogleDriveIcon, OneDriveIcon } from "@/components/ia/connector-brand-icons";
import { CLASSE_FOCUS_DEDANS, CaseRonde, ChampACopier, DEGRADES, Message, Pastille, Repli, TuileDegrade, type Retour } from "@/components/ia/connecteurs-kit";
import { estApplicationBureau } from "@/config/bureau";
import {
  GARANTIES_DES_DOSSIERS,
  RETOURS_DOSSIERS,
  TEXTES_DOSSIERS,
  TEXTES_DU_STOCKAGE_LU,
  compteDeFichiersLus,
  phraseDuParcours,
  type GarantieDesDossiers,
} from "@/config/dossiers";
import type { EtatsDesComptes } from "@/lib/agenda/etat-comptes";
import { errorMessage, toApiError } from "@/lib/api-errors";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { phraseDIssue, quand } from "@/lib/connecteurs/affichage";
import { etatDesDossiersBranches, momentDesDossiers, pastilleDesDossiers, type MomentDesDossiers } from "@/lib/connecteurs/vue-densemble";
import type { CompteDeDossiers, DossierOuvert, EtatDesDossiers } from "@/lib/dossiers/etat";

/**
 * Le panneau « Lecture de vos dossiers » : la personne relie son stockage en
 * lecture, puis COCHE les dossiers où son assistant a le droit de chercher et
 * de lire — ou les referme.
 *
 * ── Deux temps, et il ne faut pas les fondre ────────────────────────────────
 *
 * Relier, c'est donner à NØDE OS de quoi lire tout un stockage : Google et
 * Microsoft n'accordent rien de plus étroit. Ce n'est PAS ouvrir quoi que ce
 * soit à l'assistant. La carte le dit — « À choisir », jamais « Branché » — et
 * montre aussitôt l'explorateur où l'on coche. Tant qu'aucun dossier n'est
 * coché, l'assistant ne voit rien, et n'a même pas l'outil pour chercher.
 *
 * ── Ce qui est dit AVANT ────────────────────────────────────────────────────
 *
 * Les quatre garanties sont à l'écran tant que rien n'est relié, et restent à
 * un clic ensuite. La phrase qui précède le bouton dit ce que l'écran du
 * fournisseur va demander, y compris ce qu'il a de large.
 *
 * L'état est tenu par l'écran (`Connecteurs`), pas ici : la tuile doit changer
 * au moment même où ce panneau change.
 */

const ICONES_GARANTIES: Record<GarantieDesDossiers["cle"], LucideIcon> = { choix: ListChecks, lecture: Eye, copie: Eraser, ia: Sparkles };
const LOGOS: Record<Fournisseur, typeof GoogleDriveIcon> = { google: GoogleDriveIcon, microsoft: OneDriveIcon };

/**
 * L'ordre des cartes : ce qui attend la personne d'abord, ce qui sert ensuite,
 * ce qui n'est pas relié en dernier. Qui revient d'avoir relié son Drive doit
 * tomber sur l'explorateur où cocher — pas sur l'offre de relier l'autre.
 */
const RANG: Record<MomentDesDossiers, number> = { a_regler: 0, a_choisir: 1, ouverts: 2, a_relier: 3 };

type Geste = { action: "ouvrir"; fournisseur: Fournisseur; dossier: string } | { action: "fermer"; fournisseur: Fournisseur; id: string } | { action: "ne_plus_lire"; fournisseur: Fournisseur };

/** Su seulement dans le navigateur : au rendu du serveur, on se croit dans un navigateur ordinaire. */
function useDansLeBureau(): boolean {
  return useSyncExternalStore(
    () => () => undefined,
    () => estApplicationBureau(navigator.userAgent),
    () => false,
  );
}

export function BlocDossiers({
  etat,
  surEtat,
  surComptes,
  retours = {},
  temoin,
}: {
  etat: EtatDesDossiers;
  surEtat: (etat: EtatDesDossiers) => void;
  /** Tout refermer peut délier le compte : le panneau de l'agenda doit le savoir aussitôt. */
  surComptes: (comptes: EtatsDesComptes) => void;
  /** L'issue d'un parcours chez un fournisseur, quand la personne en revient POUR ses dossiers. */
  retours?: Partial<Record<Fournisseur, string>>;
  /** Pour la planche de charte seulement : les dossiers que l'explorateur montre, sans rien demander à personne. */
  temoin?: ReadonlyArray<{ id: string; nom: string }>;
}) {
  const dansLeBureau = useDansLeBureau();
  const [occupe, setOccupe] = useState<string | null>(null);
  const [dit, setDit] = useState<Retour | undefined>(() => {
    for (const f of etat.fournisseurs) {
      const issue = phraseDIssue(RETOURS_DOSSIERS, retours[f]);
      if (issue) return { ton: issue.ton, texte: issue.texte(f) };
    }
    return undefined;
  });

  if (etat.fournisseurs.length === 0) return null;
  const t = TEXTES_DOSSIERS;
  const pastille = etatDesDossiersBranches(etat);
  const rienDeRelie = etat.fournisseurs.every((f) => momentDesDossiers(etat.comptes[f]) === "a_relier");
  // Le tri est stable : à rang égal, l'ordre des fournisseurs est gardé.
  const dansLOrdre = [...etat.fournisseurs].sort((a, b) => RANG[momentDesDossiers(etat.comptes[a])] - RANG[momentDesDossiers(etat.comptes[b])]);

  const geste = async (g: Geste) => {
    setOccupe(`${g.action}-${g.fournisseur}-${"dossier" in g ? g.dossier : "id" in g ? g.id : ""}`);
    setDit(undefined);
    try {
      const res = await fetch("/api/dossiers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(g) });
      if (!res.ok) throw await toApiError(res);
      const lu = (await res.json()) as { dossiers: EtatDesDossiers; comptes: EtatsDesComptes; message?: string; ton?: "ok" | "erreur" };
      surEtat(lu.dossiers);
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
    window.location.assign(`/api/dossiers/${fournisseur}/relier`);
  };

  const garanties = (
    <ul className="grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-2">
      {GARANTIES_DES_DOSSIERS.map((g) => {
        const Icone = ICONES_GARANTIES[g.cle];
        return (
          <li key={g.cle} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-ink-muted">
            <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg bg-lime-50 text-green-700">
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
          <TuileDegrade degrade={DEGRADES.dossiers} icone={FolderSearch} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h2 className="text-base font-semibold tracking-tight text-ink">{t.titre}</h2>
              {rienDeRelie ? null : <Pastille ton={pastille.ton}>{pastille.libelle}</Pastille>}
            </div>
            <p className="mt-0.5 text-[13px] leading-relaxed text-ink-muted">{t.resume}</p>
          </div>
        </div>

        <Message retour={dit} />

        {/* Tant que rien n'est relié, les garanties sont à l'écran : c'est sur elles que la personne décide. */}
        {rienDeRelie ? garanties : null}

        <div className="space-y-3">
          {dansLOrdre.map((f) => (
            <CarteDeStockage
              key={f}
              fournisseur={f}
              compte={etat.comptes[f]}
              enEssai={etat.enEssai.includes(f)}
              lienDApprobation={etat.lienDApprobation}
              plafond={etat.plafond}
              horsNavigateur={TEXTES_DU_STOCKAGE_LU[f].navigateurSeulement && dansLeBureau}
              occupe={occupe}
              surGeste={(g) => void geste(g)}
              surDepart={() => partir(f)}
              temoin={temoin}
            />
          ))}
        </div>

        {rienDeRelie ? null : <Repli titre="Ce que votre assistant voit, et ce qu'il n'en fait pas">{garanties}</Repli>}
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

/** Ce qui s'est fait dans un dossier ouvert, en une ligne. */
function trace(d: DossierOuvert): string {
  const regard = quand(d.luLe);
  if (!regard) return "Votre assistant n'y a pas encore regardé.";
  return `${compteDeFichiersLus(d.fichiersLus).replace(/^./, (c) => c.toUpperCase())} · dernier regard ${regard}`;
}

/** Un stockage : son logo, son état en un mot, les dossiers ouverts, et de quoi en cocher d'autres. */
function CarteDeStockage({
  fournisseur,
  compte,
  enEssai,
  lienDApprobation,
  plafond,
  horsNavigateur,
  occupe,
  surGeste,
  surDepart,
  temoin,
}: {
  fournisseur: Fournisseur;
  compte: CompteDeDossiers | undefined;
  enEssai: boolean;
  lienDApprobation: string | null;
  plafond: number;
  horsNavigateur: boolean;
  occupe: string | null;
  surGeste: (g: Geste) => void;
  surDepart: () => void;
  temoin?: ReadonlyArray<{ id: string; nom: string }>;
}) {
  const t = TEXTES_DU_STOCKAGE_LU[fournisseur];
  const Logo = LOGOS[fournisseur];
  // Le même calcul que la tuile du haut de l'écran : une carte et sa tuile ne peuvent pas se contredire.
  const moment = momentDesDossiers(compte);
  const pastille = pastilleDesDossiers(compte);
  const inactif = occupe !== null;
  // Rien d'ouvert encore : l'explorateur est là d'office — c'est le seul geste qui reste à faire.
  const [choix, setChoix] = useState(false);
  const explorateurOuvert = moment === "a_choisir" || (moment === "ouverts" && choix);

  const arret = (libelle: string) => (
    <Button variant="ghost" icon={Power} disabled={inactif} onClick={() => surGeste({ action: "ne_plus_lire", fournisseur })}>
      {occupe === `ne_plus_lire-${fournisseur}-` ? "Arrêt…" : libelle}
    </Button>
  );

  const depart = (libelle: string) =>
    horsNavigateur ? (
      <Bandeau ton="neutre">
        {`${t.compte} refuse d'afficher son écran de connexion dans une application. Ouvrez NØDE OS dans votre navigateur pour relier ${t.votreStockage} : vous cocherez ensuite vos dossiers ici aussi.`}
      </Bandeau>
    ) : (
      <Button variant="primary" icon={moment === "a_regler" ? RefreshCw : Link2} disabled={inactif} onClick={surDepart}>
        {occupe === `relier-${fournisseur}` ? "Ouverture…" : libelle}
      </Button>
    );

  return (
    <div id={`dossiers-${fournisseur}`} className="scroll-mt-24 space-y-3 rounded-xl border border-line p-4">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-surface">
          <Logo className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-sm font-semibold text-ink">{t.stockage}</p>
          <Pastille ton={pastille.ton}>{pastille.libelle}</Pastille>
        </div>
      </div>

      {moment === "a_relier" ? (
        <>
          <p className="text-[13px] leading-relaxed text-ink-muted">{t.avantDePartir}</p>
          {enEssai && t.pendantLEssai && !horsNavigateur ? (
            <p className="flex items-start gap-2.5 rounded-xl border border-dashed border-line-strong px-4 py-3 text-[13px] leading-relaxed text-ink-muted">
              <FlaskConical className="mt-0.5 size-4 shrink-0 text-ink-muted" />
              <span>{t.pendantLEssai}</span>
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-1.5">{depart(t.relier)}</div>
        </>
      ) : null}

      {moment === "a_regler" && compte ? (
        <>
          <Bandeau ton="attention">
            {phraseDuParcours(fournisseur, compte.rompue ? "a_relier" : "autorisation")}
            <span className="block text-ink-muted">{`Compte : ${compte.compte}`}</span>
          </Bandeau>
          <ListeDesOuverts dossiers={compte.dossiers} fournisseur={fournisseur} occupe={occupe} surGeste={surGeste} />
          <div className="flex flex-wrap items-center gap-1.5">
            {depart("Relier de nouveau")}
            {arret("Tout refermer")}
          </div>
        </>
      ) : null}

      {(moment === "a_choisir" || moment === "ouverts") && compte ? (
        <>
          {moment === "a_choisir" ? (
            <Bandeau ton="info">
              {"Relié en lecture. "}
              <strong className="font-medium">{"Rien n'est encore ouvert à votre assistant"}</strong>
              {" : cochez les dossiers ci-dessous."}
              <span className="block text-ink-muted">{`Compte : ${compte.compte}`}</span>
            </Bandeau>
          ) : (
            <>
              <ListeDesOuverts dossiers={compte.dossiers} fournisseur={fournisseur} occupe={occupe} surGeste={surGeste} />
              <p className="text-[13px] leading-relaxed text-ink-muted">{TEXTES_DOSSIERS.essayer}</p>
            </>
          )}

          {explorateurOuvert ? (
            <ChoixDeDossiers
              fournisseur={fournisseur}
              ouverts={compte.dossiers}
              plein={compte.dossiers.length >= plafond}
              plafond={plafond}
              occupe={occupe}
              surGeste={surGeste}
              temoin={temoin}
            />
          ) : null}

          <div className="flex flex-wrap items-center gap-1.5">
            {moment === "ouverts" ? (
              <Button icon={choix ? Check : FolderPlus} disabled={inactif} onClick={() => setChoix((v) => !v)}>
                {choix ? "J'ai fini" : "Ouvrir un autre dossier"}
              </Button>
            ) : null}
            {/* Rien d'ouvert : il n'y a rien à refermer — sauf le compte lui-même, s'il n'a été relié que pour cela. */}
            {moment === "ouverts" ? arret("Tout refermer") : compte.seul ? arret("Délier ce compte") : null}
          </div>
        </>
      ) : null}

      {/* ── L'accord de l'administrateur (Microsoft 365) ──────────────────────
          Tant que rien n'est ouvert : c'est ce lien qu'on transmet quand
          Microsoft répond « Approbation requise ». */}
      {t.avecApprobation && (moment === "a_relier" || moment === "a_regler") ? (
        <Repli titre="Microsoft affiche « Approbation requise » ?">
          <div className="space-y-2 rounded-xl border border-line bg-surface-2 px-4 py-3">
            <p className="text-[13px] leading-relaxed text-ink-muted">
              {"Selon les réglages de votre organisation, Microsoft peut réserver à son administrateur le droit d'ouvrir vos fichiers à un logiciel. Il approuve une fois, pour toute l'entreprise : transmettez-lui ce lien, valable trente jours."}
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

/** Les dossiers ouverts : un par ligne, avec ce qui s'y est fait, et de quoi le refermer d'un geste. */
function ListeDesOuverts({
  dossiers,
  fournisseur,
  occupe,
  surGeste,
}: {
  dossiers: readonly DossierOuvert[];
  fournisseur: Fournisseur;
  occupe: string | null;
  surGeste: (g: Geste) => void;
}) {
  return (
    <ul className="space-y-1.5">
      {dossiers.map((d) => (
        <li key={d.id} className="animate-rise flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-lime-50 text-green-700">
            <Folder className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-ink">{d.nom}</span>
            <span className="block truncate text-xs text-ink-muted">{trace(d)}</span>
          </span>
          <button
            type="button"
            disabled={occupe !== null}
            aria-label={`Refermer « ${d.nom} »`}
            title="Refermer ce dossier"
            onClick={() => surGeste({ action: "fermer", fournisseur, id: d.id })}
            className="grid size-9 shrink-0 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {occupe === `fermer-${fournisseur}-${d.id}` ? <Loader2 className="size-4 animate-spin" /> : <X className="size-4" />}
          </button>
        </li>
      ))}
    </ul>
  );
}

interface Niveau {
  /** `null` : la racine du stockage. */
  id: string | null;
  nom: string;
}

type Parcours = { cle: string; dossiers: Array<{ id: string; nom: string }>; tronque: boolean } | { cle: string; panne: string };

/**
 * L'explorateur où l'on coche : les dossiers du stockage, niveau par niveau.
 *
 * Le rond coche ou décoche un dossier ; la flèche y entre. On n'y voit que des
 * dossiers — aucun fichier n'est listé ici, ni demandé au fournisseur.
 */
function ChoixDeDossiers({
  fournisseur,
  ouverts,
  plein,
  plafond,
  occupe,
  surGeste,
  temoin,
}: {
  fournisseur: Fournisseur;
  ouverts: readonly DossierOuvert[];
  plein: boolean;
  plafond: number;
  occupe: string | null;
  surGeste: (g: Geste) => void;
  temoin?: ReadonlyArray<{ id: string; nom: string }>;
}) {
  const t = TEXTES_DU_STOCKAGE_LU[fournisseur];
  const [chemin, setChemin] = useState<Niveau[]>([{ id: null, nom: t.stockage }]);
  const [essai, setEssai] = useState(0);
  const [lu, setLu] = useState<Parcours | null>(null);
  const courant = chemin[chemin.length - 1];
  const cle = `${fournisseur}|${courant.id ?? ""}|${essai}`;

  useEffect(() => {
    // Sur la planche de charte : rien n'est demandé à personne.
    if (temoin) return;
    let annule = false;
    const rendre = (r: Parcours) => {
      if (!annule) setLu(r);
    };
    fetch(`/api/dossiers/${fournisseur}/parcourir${courant.id ? `?dans=${encodeURIComponent(courant.id)}` : ""}`, { cache: "no-store" })
      .then(async (res) => {
        const corps = (await res.json().catch(() => ({}))) as { dossiers?: Array<{ id: string; nom: string }>; tronque?: boolean; patientez?: number; message?: string };
        if (!res.ok) return rendre({ cle, panne: corps.message ?? phraseDuParcours(fournisseur, "indisponible") });
        if (typeof corps.patientez === "number") return rendre({ cle, panne: "Un instant : trop de dossiers dépliés d'affilée. Réessayez dans une minute." });
        rendre({ cle, dossiers: Array.isArray(corps.dossiers) ? corps.dossiers : [], tronque: Boolean(corps.tronque) });
      })
      .catch(() => rendre({ cle, panne: phraseDuParcours(fournisseur, "indisponible") }));
    return () => {
      annule = true;
    };
  }, [cle, fournisseur, courant.id, temoin]);

  // Ce qui est affiché est ce qui a été lu POUR ce niveau : pendant qu'on change de dossier, on attend.
  const pret: Parcours | null = temoin ? { cle, dossiers: [...temoin], tronque: false } : lu?.cle === cle ? lu : null;
  const parDossier = new Map(ouverts.map((d) => [d.dossier, d]));

  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <nav aria-label="Emplacement dans votre stockage" className="flex flex-wrap items-center gap-x-1 gap-y-0.5 border-b border-line bg-surface-2 px-3 py-2 text-[13px]">
        {chemin.map((n, i) => {
          const dernier = i === chemin.length - 1;
          return (
            <span key={`${n.id ?? "racine"}-${i}`} className="flex min-w-0 items-center gap-1">
              {i > 0 ? <ChevronRight className="size-3.5 shrink-0 text-ink-faint" /> : null}
              {dernier ? (
                <span aria-current="location" className="truncate font-medium text-ink">
                  {n.nom}
                </span>
              ) : (
                <button type="button" onClick={() => setChemin((c) => c.slice(0, i + 1))} className="truncate rounded text-ink-muted underline-offset-2 hover:text-ink hover:underline">
                  {n.nom}
                </button>
              )}
            </span>
          );
        })}
      </nav>

      {pret === null ? (
        <p className="flex items-center gap-2 px-4 py-5 text-[13px] text-ink-muted">
          <Loader2 className="size-4 animate-spin" />
          Lecture de vos dossiers…
        </p>
      ) : "panne" in pret ? (
        <div className="space-y-2 px-4 py-4">
          <p role="alert" className="flex items-start gap-2 text-[13px] leading-relaxed text-ink">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
            <span>{pret.panne}</span>
          </p>
          <Button icon={RefreshCw} onClick={() => setEssai((n) => n + 1)}>
            Réessayer
          </Button>
        </div>
      ) : pret.dossiers.length === 0 ? (
        <p className="px-4 py-5 text-[13px] text-ink-muted">Aucun sous-dossier ici.</p>
      ) : (
        <ul className="max-h-80 divide-y divide-line overflow-y-auto">
          {pret.dossiers.map((d) => {
            const ouvert = parDossier.get(d.id);
            const enCours = occupe === `ouvrir-${fournisseur}-${d.id}` || (ouvert ? occupe === `fermer-${fournisseur}-${ouvert.id}` : false);
            // Coché : on peut toujours décocher. Non coché : plus possible une fois la borne atteinte.
            const bloque = occupe !== null || (!ouvert && plein);
            return (
              <li key={d.id} className="flex items-stretch">
                <label
                  className={`group flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 transition-colors ${CLASSE_FOCUS_DEDANS} ${
                    bloque ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-surface-2"
                  } ${ouvert ? "bg-accent-soft/50" : ""}`}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={Boolean(ouvert)}
                    disabled={bloque}
                    onChange={() => surGeste(ouvert ? { action: "fermer", fournisseur, id: ouvert.id } : { action: "ouvrir", fournisseur, dossier: d.id })}
                  />
                  {enCours ? <Loader2 className="size-6 shrink-0 animate-spin text-ink-muted" /> : <CaseRonde etat={ouvert ? "coche" : "vide"} />}
                  <Folder className="size-4 shrink-0 text-ink-faint" />
                  <span className="min-w-0 truncate text-sm text-ink">{d.nom}</span>
                </label>
                <button
                  type="button"
                  aria-label={`Voir les sous-dossiers de « ${d.nom} »`}
                  title="Voir ses sous-dossiers"
                  onClick={() => setChemin((c) => [...c, { id: d.id, nom: d.nom }])}
                  className="grid w-11 shrink-0 place-items-center border-l border-line text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-accent)]"
                >
                  <ChevronRight className="size-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <p className="border-t border-line bg-surface-2 px-3 py-2 text-xs leading-relaxed text-ink-muted">
        {plein
          ? `${plafond} dossiers ouverts, le plus que NØDE OS accepte : refermez-en un pour en ouvrir un autre.`
          : pret && !("panne" in pret) && pret.tronque
            ? "Ce dossier en contient davantage : seuls les premiers sont montrés."
            : "Le rond ouvre un dossier et tout ce qu'il contient. La flèche montre ses sous-dossiers."}
      </p>
    </div>
  );
}
