"use client";

import { useState, useSyncExternalStore } from "react";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Crown,
  FlaskConical,
  FolderCheck,
  FolderLock,
  FolderOpen,
  Link2,
  Link2Off,
  ListChecks,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  type LucideIcon,
} from "lucide-react";

import { Button } from "@/components/erp/button";
import { Section } from "@/components/erp/section";
import { GoogleDriveIcon, OneDriveIcon } from "@/components/ia/connector-brand-icons";
import {
  CLASSE_FOCUS_DEDANS,
  CarteACocher,
  CaseRonde,
  ChampACopier,
  DEGRADES,
  Message,
  Pastille,
  QuestionEnPlace,
  Repli,
  TuileDegrade,
  type Retour,
} from "@/components/ia/connecteurs-kit";
import { estApplicationBureau } from "@/config/bureau";
import { RETOURS_RANGEMENT, TEXTES_DU_STOCKAGE, TEXTES_RANGEMENT, compteDeRanges, raisonDuNavigateur, type GarantieDeRangement } from "@/config/rangement";
import { errorMessage, toApiError } from "@/lib/api-errors";
import { estUnFournisseur, type FournisseurDeCompte } from "@/lib/comptes-relies/fournisseurs";
import { phraseDIssue, quand } from "@/lib/connecteurs/affichage";
import { etatDuRangementBranche } from "@/lib/connecteurs/vue-densemble";
import type { EtatDuRangement } from "@/lib/rangement/etat";
import { DEPARTS, NATURES, NATURES_PAR_DEFAUT, type Depart, type NatureId } from "@/lib/rangement/natures";

/**
 * Le panneau « Vos documents » : les devis et les factures de l'entreprise,
 * rangés dans le Google Drive, le OneDrive ou le Dropbox du Dirigeant.
 *
 * ── Trois moments, un seul à l'écran ───────────────────────────────────────
 *
 *   1. rien n'est relié     → les trois étapes, et un bouton par stockage ;
 *   2. le stockage est relié → « que voulez-vous y ranger ? », puis un bouton ;
 *   3. le rangement tourne  → la PREUVE (la dernière passe, datée), le dossier
 *                             à ouvrir, et les gestes.
 *
 * ── La preuve, pas la promesse ──────────────────────────────────────────────
 *
 * Comme pour l'agenda : le bandeau vert « Dernier rangement… » est ce qui
 * distingue « branché » de « réglé un jour ». Le bouton « Déposer un fichier
 * d'essai » donne cette preuve tout de suite, sans attendre la prochaine
 * facture.
 *
 * L'état est tenu par l'écran (`Connecteurs`), pas ici : la tuile doit changer
 * au moment même où ce panneau change. Les routes refont le contrôle du
 * Dirigeant (`requireManager`).
 */

const ICONES_ETAPES: readonly LucideIcon[] = [Link2, ListChecks, FolderCheck];
const ICONES_GARANTIES: Record<GarantieDeRangement["cle"], LucideIcon> = { dossier: FolderLock, depot: Upload, avous: UserCheck, dirigeant: Crown };
const LOGOS: Record<FournisseurDeCompte, typeof GoogleDriveIcon> = { google: GoogleDriveIcon, microsoft: OneDriveIcon };

/** Su seulement dans le navigateur : au rendu du serveur, on se croit dans un navigateur ordinaire. */
function useDansLeBureau(): boolean {
  return useSyncExternalStore(
    () => () => undefined,
    () => estApplicationBureau(navigator.userAgent),
    () => false,
  );
}

type Geste = "activer" | "natures" | "maintenant" | "essai" | "suspendre" | "retirer" | "delier";

export function BlocRangement({
  etat,
  surEtat,
  retours = {},
}: {
  etat: EtatDuRangement;
  surEtat: (etat: EtatDuRangement) => void;
  /** L'issue d'un parcours chez un fournisseur, quand la personne en revient POUR le rangement. */
  retours?: Partial<Record<FournisseurDeCompte, string>>;
}) {
  const dansLeBureau = useDansLeBureau();
  const [occupe, setOccupe] = useState<Geste | null>(null);
  const [dit, setDit] = useState<Retour | undefined>(() => {
    for (const f of etat.fournisseurs) {
      const issue = phraseDIssue(RETOURS_RANGEMENT, retours[f]);
      // « Relié » se lit déjà à l'écran — le bandeau vert qui porte l'adresse du
      // compte, puis la question « que voulez-vous y ranger ? ». Le redire
      // au-dessus ferait deux bandeaux verts pour une seule nouvelle.
      if (issue && !(retours[f] === "relie" && etat.comptes[f]?.accorde && !etat.rangement)) return { ton: issue.ton, texte: issue.texte(f) };
    }
    return undefined;
  });
  const [natures, setNatures] = useState<NatureId[]>(etat.rangement?.natures.length ? etat.rangement.natures : [...NATURES_PAR_DEFAUT]);
  const [depart, setDepart] = useState<Depart>("maintenant");
  const [question, setQuestion] = useState<"retirer" | null>(null);
  // Le compte que la personne s'apprête à délier, tant qu'elle n'a pas confirmé.
  const [aDelier, setADelier] = useState<FournisseurDeCompte | null>(null);

  if (etat.fournisseurs.length === 0) return null;
  const t = TEXTES_RANGEMENT;
  const r = etat.rangement;
  const pastille = etatDuRangementBranche(etat, true);

  const geste = async (action: Geste, corps: Record<string, unknown> = {}) => {
    setOccupe(action);
    setDit(undefined);
    setQuestion(null);
    setADelier(null);
    try {
      const res = await fetch("/api/rangement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...corps }),
      });
      if (!res.ok) throw await toApiError(res);
      const lu = (await res.json()) as { etat: EtatDuRangement; message?: string; ton?: "ok" | "erreur" };
      surEtat(lu.etat);
      if (lu.etat.rangement) setNatures(lu.etat.rangement.natures);
      if (lu.message) setDit({ ton: lu.ton === "erreur" ? "erreur" : "ok", texte: lu.message });
    } catch (err) {
      setDit({ ton: "erreur", texte: errorMessage(err) });
    } finally {
      setOccupe(null);
    }
  };

  const basculer = (id: NatureId, coche: boolean) => {
    const suivantes = NATURES.filter((n) => (n.id === id ? coche : natures.includes(n.id))).map((n) => n.id);
    if (!r) return setNatures(suivantes);
    // Le rangement tourne : la case vaut tout de suite. La dernière ne se
    // décoche pas — un rangement qui ne range rien se met en pause, et le dit.
    if (suivantes.length === 0) {
      setDit({ ton: "erreur", texte: "Gardez au moins un type de document — ou mettez le rangement en pause." });
      return;
    }
    setNatures(suivantes);
    void geste("natures", { natures: suivantes });
  };

  // Les stockages chez qui la personne peut ranger MAINTENANT : reliés, et avec l'autorisation.
  const prets = etat.fournisseurs.filter((f) => etat.comptes[f]?.accorde && !etat.comptes[f]?.rompue);
  const approuve = quand(etat.approuveLe);

  const entete = (
    <div className="group flex items-start gap-3.5">
      <TuileDegrade degrade={DEGRADES.documents} icone={FolderOpen} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2 className="text-base font-semibold tracking-tight text-ink">{t.titre}</h2>
          {r ? <Pastille ton={pastille.ton}>{pastille.libelle}</Pastille> : null}
        </div>
        <p className="mt-0.5 text-[13px] leading-relaxed text-ink-muted">{t.resume}</p>
      </div>
    </div>
  );

  const choix = (
    <div className="space-y-2">
      <p className="text-[13px] font-semibold text-ink">{r ? "Ce qui est rangé" : "Que voulez-vous y ranger ?"}</p>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {NATURES.map((n) => (
          <CarteACocher
            key={n.id}
            coche={natures.includes(n.id)}
            surChangement={(coche) => basculer(n.id, coche)}
            titre={n.titre}
            detail={n.detail}
            inactif={occupe !== null}
          />
        ))}
      </div>
    </div>
  );

  return (
    <Section>
      <div className="space-y-5">
        {entete}
        <Message retour={dit} />

        {r ? (
          <EnService
            etat={etat}
            occupe={occupe}
            question={question}
            surQuestion={setQuestion}
            surGeste={geste}
            choix={choix}
            prets={prets}
          />
        ) : prets.length > 0 ? (
          // ── Le stockage est relié : il reste à dire quoi ranger ─────────────
          <div className="animate-rise space-y-4">
            {prets.map((f) => (
              <div key={f} className="space-y-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] leading-relaxed text-ink">
                  <span className="flex min-w-0 flex-1 items-start gap-2.5">
                    <Check className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" strokeWidth={3} />
                    <span className="min-w-0">
                      {`${TEXTES_DU_STOCKAGE[f].nom} relié : `}
                      <strong className="break-all font-semibold">{etat.comptes[f]!.compte}</strong>
                    </span>
                  </span>
                  {/* Un compte qui ne sert qu'ici (Dropbox) se délie ici : aucun autre écran ne le montre. */}
                  {etat.comptes[f]!.seulementIci && aDelier !== f ? (
                    <button
                      type="button"
                      disabled={occupe !== null}
                      onClick={() => setADelier(f)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-medium text-ink-muted transition-colors duration-150 hover:bg-emerald-100 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Link2Off className="size-3.5" />
                      Délier
                    </button>
                  ) : null}
                </div>
                {aDelier === f ? (
                  <QuestionEnPlace
                    question={`Délier ${TEXTES_DU_STOCKAGE[f].votre} ?`}
                    precision="NØDE OS n'y aura plus accès. Rien n'y est supprimé."
                    libelleOui="Délier"
                    danger
                    occupe={occupe !== null}
                    surOui={() => void geste("delier", { fournisseur: f })}
                    surNon={() => setADelier(null)}
                  />
                ) : null}
              </div>
            ))}
            {choix}
            <div className="space-y-2">
              <p className="text-[13px] font-semibold text-ink">Depuis quand ?</p>
              <div role="radiogroup" aria-label="Depuis quand ranger" className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {DEPARTS.map((d) => {
                  const choisi = depart === d.id;
                  return (
                    <label
                      key={d.id}
                      className={`group flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 transition-colors duration-150 ${CLASSE_FOCUS_DEDANS} ${
                        choisi ? "border-[var(--color-accent)]/40 bg-accent-soft/60" : "border-line bg-surface hover:border-line-strong hover:bg-surface-2"
                      }`}
                    >
                      <input type="radio" name="depart-rangement" className="sr-only" checked={choisi} onChange={() => setDepart(d.id)} />
                      <CaseRonde etat={choisi ? "coche" : "vide"} />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-ink">{d.titre}</span>
                        <span className="block text-xs leading-relaxed text-ink-muted">{d.detail}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {prets.map((f) => (
                <Button
                  key={f}
                  variant="primary"
                  icon={FolderCheck}
                  disabled={occupe !== null || natures.length === 0}
                  onClick={() => void geste("activer", { fournisseur: f, natures, depart })}
                >
                  {occupe === "activer" ? "Mise en place…" : prets.length > 1 ? `Ranger dans ${TEXTES_DU_STOCKAGE[f].nom}` : "Commencer à ranger"}
                </Button>
              ))}
              {natures.length === 0 ? <span className="text-[13px] text-ink-muted">Cochez au moins un type de document.</span> : null}
            </div>
            <Repli titre="En savoir plus">
              <div className="space-y-2 text-[13px] leading-relaxed text-ink-muted">
                {prets.map((f) => (
                  <p key={f}>{`${TEXTES_DU_STOCKAGE[f].nom} : ${TEXTES_DU_STOCKAGE[f].dossier}`}</p>
                ))}
                <p>{t.precisionDuDepart}</p>
                <p>{t.rythme}</p>
              </div>
            </Repli>
          </div>
        ) : (
          // ── Rien n'est relié : les trois étapes, et un bouton par stockage ──
          <>
            <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {t.etapes.map((e, i) => {
                const Icone = ICONES_ETAPES[i];
                return (
                  <li
                    key={e.titre}
                    className="animate-rise flex items-start gap-3 rounded-xl bg-surface-2 px-3.5 py-3"
                    style={{ "--delay": `${i * 70}ms` } as React.CSSProperties}
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface text-rose-600 ring-1 ring-line">
                      <Icone className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold text-ink">{`${i + 1}. ${e.titre}`}</span>
                      <span className="block text-xs leading-relaxed text-ink-muted">{e.detail}</span>
                    </span>
                  </li>
                );
              })}
            </ol>

            <div className={`grid grid-cols-1 gap-3 ${etat.fournisseurs.length > 1 ? "sm:grid-cols-2" : ""}`}>
              {etat.fournisseurs.map((f, i) => (
                <TuileStockage
                  key={f}
                  fournisseur={f}
                  horsNavigateur={TEXTES_DU_STOCKAGE[f].navigateurSeulement && dansLeBureau}
                  // Relié pour autre chose (son agenda), ou liaison à refaire : le même bouton, dit autrement.
                  aRefaire={Boolean(etat.comptes[f]?.rompue)}
                  // Un nombre impair de stockages : le dernier prend la largeur, plutôt que de laisser un trou.
                  large={etat.fournisseurs.length > 1 && etat.fournisseurs.length % 2 === 1 && i === etat.fournisseurs.length - 1}
                />
              ))}
            </div>
          </>
        )}

        {/* ── L'accord de l'administrateur (Microsoft 365) ───────────────────── */}
        {etat.fournisseurs.includes("microsoft") && !(r && r.fournisseur !== "microsoft") && !etat.comptes.microsoft?.accorde ? (
          approuve ? (
            <p className="flex items-start gap-2 text-[13px] leading-relaxed text-ink-muted">
              <Check className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" />
              {`OneDrive : l'administrateur de votre Microsoft 365 a approuvé NØDE OS ${approuve}.`}
            </p>
          ) : (
            <details className="group/accord rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
              <summary className="flex cursor-pointer list-none items-start gap-2 text-[13px] leading-relaxed text-ink [&::-webkit-details-marker]:hidden">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
                <span className="min-w-0 flex-1">
                  <strong className="font-semibold">OneDrive :</strong>
                  {" l'administrateur de votre Microsoft 365 doit d'abord approuver NØDE OS, une fois pour tous."}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 font-medium text-ink-muted">
                  Comment faire
                  <ChevronDown className="size-3.5 transition-transform duration-200 group-open/accord:rotate-180" />
                </span>
              </summary>
              <div className="animate-fade mt-3 space-y-2">
                <p className="text-[13px] leading-relaxed text-ink-muted">
                  {
                    "C'est souvent la personne qui a acheté vos licences, ou votre prestataire informatique. Transmettez-lui ce lien : il approuve une fois, pour toute l'entreprise, sans avoir besoin d'un compte NØDE OS. Le lien reste valable trente jours. Si c'est vous, cochez sur l'écran de Microsoft le consentement « pour le compte de votre organisation »."
                  }
                </p>
                {etat.lienDApprobation ? (
                  <ChampACopier valeur={etat.lienDApprobation} libelle="Lien d'approbation à transmettre à l'administrateur Microsoft 365" />
                ) : (
                  <p className="text-[13px] leading-relaxed text-[var(--color-warn)]">
                    {"Le lien d'approbation n'a pas pu être préparé. Rechargez la page ; si cela se reproduit, écrivez-nous depuis le support."}
                  </p>
                )}
              </div>
            </details>
          )
        ) : null}

        {/* ── Ce qui engage : en étiquettes, le détail à un clic ─────────────── */}
        <details className="group/garanties">
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 [&::-webkit-details-marker]:hidden">
            {t.garanties.map((g) => {
              const Icone = ICONES_GARANTIES[g.cle];
              return (
                <span key={g.cle} className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-ink-muted">
                  <Icone className="size-3.5 shrink-0" />
                  {g.libelle}
                </span>
              );
            })}
            <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted">
              Détail
              <ChevronDown className="size-3.5 transition-transform duration-200 group-open/garanties:rotate-180" />
            </span>
          </summary>
          <dl className="animate-fade mt-3 space-y-2.5">
            {t.garanties.map((g) => (
              <div key={g.cle}>
                <dt className="text-[13px] font-semibold text-ink">{g.libelle}</dt>
                <dd className="text-[13px] leading-relaxed text-ink-muted">{g.detail}</dd>
              </div>
            ))}
          </dl>
        </details>
      </div>
    </Section>
  );
}

/** Le rangement existe : sa preuve, son dossier, ses gestes. */
function EnService({
  etat,
  occupe,
  question,
  surQuestion,
  surGeste,
  choix,
  prets,
}: {
  etat: EtatDuRangement;
  occupe: Geste | null;
  question: "retirer" | null;
  surQuestion: (q: "retirer" | null) => void;
  surGeste: (action: Geste, corps?: Record<string, unknown>) => void;
  choix: React.ReactNode;
  prets: FournisseurDeCompte[];
}) {
  const r = etat.rangement!;
  const stockage = TEXTES_DU_STOCKAGE[r.fournisseur];
  const Logo = LOGOS[r.fournisseur];
  const passe = quand(r.dernierePasseLe);
  const enDefaut = r.actif && r.echecsDeSuite > 0;
  // Remettre en service chez SOI : il faut que son propre stockage soit relié.
  const peutRemettre = prets.includes(r.fournisseur);

  return (
    <div className="animate-rise space-y-4">
      {/* ── La preuve ───────────────────────────────────────────────────── */}
      {r.rompue ? (
        <Bandeau ton="attention">
          {`La liaison avec ${stockage.nom} ne vaut plus : le rangement est suspendu. ${stockage.siRompue ? `${stockage.siRompue} ` : ""}${
            r.aMoi ? "Reliez de nouveau votre compte, il reprendra de lui-même." : `C'est à ${r.parQui} de relier de nouveau son compte.`
          }`}
        </Bandeau>
      ) : r.arretMotif ? (
        <Bandeau ton="attention">{r.arretMotif}</Bandeau>
      ) : !r.actif ? (
        <Bandeau ton="neutre">Le rangement est en pause : rien n&apos;est déposé pour l&apos;instant.</Bandeau>
      ) : passe && !enDefaut ? (
        <Bandeau ton="ok">{`Dernier rangement ${passe} : ${r.dernierDetail ?? "fait."}`}</Bandeau>
      ) : passe ? (
        <Bandeau ton="attention">{`Dernier essai ${passe} : ${r.dernierDetail ?? "il n'a pas abouti."}`}</Bandeau>
      ) : (
        <Bandeau ton="info">Le premier rangement est en cours : il apparaîtra ici dans quelques minutes.</Bandeau>
      )}

      {/* ── Où c'est ────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-surface">
          <Logo className="size-5" />
        </span>
        <span className="min-w-[10rem] flex-1">
          <span className="block text-sm font-semibold text-ink">{`${stockage.nom} · ${compteDeRanges(r.ranges)}`}</span>
          <span className="block truncate text-xs text-ink-muted">{r.aMoi ? r.compte : `Chez ${r.parQui} (${r.compte})`}</span>
          {/* Pas d'adresse où ouvrir le dossier (Dropbox) : on dit où il est. */}
          {!r.lien && stockage.ouLeTrouver ? <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">{stockage.ouLeTrouver}</span> : null}
        </span>
        {r.lien ? (
          <a
            href={r.lien}
            target="_blank"
            rel="noreferrer"
            className="group/lien ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-[13px] font-medium text-ink transition-colors duration-150 hover:border-line-strong hover:bg-surface-hover"
          >
            Ouvrir le dossier
            <ArrowUpRight className="size-3.5 text-ink-muted transition-transform duration-200 group-hover/lien:-translate-y-0.5 group-hover/lien:translate-x-0.5" />
          </a>
        ) : null}
      </div>

      {r.abandonnes.length > 0 ? (
        <details className="group/refus rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <summary className="flex cursor-pointer list-none items-start gap-2 text-[13px] leading-relaxed text-ink [&::-webkit-details-marker]:hidden">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
            <span className="min-w-0 flex-1">
              {r.abandonnes.length > 1
                ? `${r.abandonnes.length} documents n'ont pas pu être rangés.`
                : "1 document n'a pas pu être rangé."}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 font-medium text-ink-muted">
              Lesquels
              <ChevronDown className="size-3.5 transition-transform duration-200 group-open/refus:rotate-180" />
            </span>
          </summary>
          <div className="animate-fade mt-2 space-y-1.5 text-[13px] leading-relaxed text-ink-muted">
            <p className="break-words font-mono text-[12px] text-ink">{r.abandonnes.join(" · ")}</p>
            <p>{"Leur PDF n'a pas pu être produit après dix essais, ou il dépasse 5 Mo. Téléchargez-les depuis leur fiche, et dites-le-nous depuis le support si cela se répète."}</p>
          </div>
        </details>
      ) : null}

      {choix}

      {question === "retirer" ? (
        <QuestionEnPlace
          question="Retirer le rangement ?"
          precision={`Plus rien ne sera déposé${
            // Un compte qui ne sert qu'au rangement (Dropbox) part avec lui : le dire avant, pas après.
            estUnFournisseur(r.fournisseur) ? "" : `, et ${stockage.nom} sera délié de NØDE OS`
          }. Les fichiers déjà rangés restent dans ${stockage.votre} : NØDE OS n'y touche pas.`}
          libelleOui="Retirer"
          danger
          occupe={occupe !== null}
          surOui={() => surGeste("retirer")}
          surNon={() => surQuestion(null)}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {r.actif && !r.rompue ? (
            <>
              <Button icon={RefreshCw} disabled={occupe !== null} onClick={() => surGeste("maintenant")}>
                {occupe === "maintenant" ? "Rangement…" : "Ranger maintenant"}
              </Button>
              <Button icon={FlaskConical} disabled={occupe !== null} onClick={() => surGeste("essai")}>
                {occupe === "essai" ? "Dépôt…" : "Déposer un fichier d'essai"}
              </Button>
              <Button variant="ghost" icon={Pause} disabled={occupe !== null} onClick={() => surGeste("suspendre")}>
                Mettre en pause
              </Button>
            </>
          ) : peutRemettre ? (
            <Button variant="primary" icon={Play} disabled={occupe !== null} onClick={() => surGeste("activer", { fournisseur: r.fournisseur, natures: r.natures.length ? r.natures : NATURES_PAR_DEFAUT })}>
              {occupe === "activer" ? "Remise en service…" : "Remettre en service"}
            </Button>
          ) : r.aMoi || r.rompue ? (
            <a
              href={`/api/rangement/${r.fournisseur}/relier`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-[13px] font-medium text-white transition-colors duration-150 hover:bg-accent-hover"
            >
              <Link2 className="size-4" />
              {`Relier de nouveau ${stockage.nom}`}
            </a>
          ) : null}
          <Button variant="ghost" icon={Trash2} disabled={occupe !== null} onClick={() => surQuestion("retirer")}>
            Retirer
          </Button>
        </div>
      )}
    </div>
  );
}

const TONS_DE_BANDEAU = {
  ok: { classe: "border-emerald-200 bg-emerald-50", icone: Check, teinte: "text-[var(--color-ok)]" },
  attention: { classe: "border-amber-200 bg-amber-50", icone: AlertCircle, teinte: "text-[var(--color-warn)]" },
  info: { classe: "border-blue-200 bg-blue-50", icone: AlertCircle, teinte: "text-blue-600" },
  neutre: { classe: "border-line bg-surface-2", icone: Pause, teinte: "text-ink-faint" },
} as const;

function Bandeau({ ton, children }: { ton: keyof typeof TONS_DE_BANDEAU; children: React.ReactNode }) {
  const t = TONS_DE_BANDEAU[ton];
  const Icone = t.icone;
  return (
    <p className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-[13px] leading-relaxed text-ink ${t.classe}`}>
      <Icone className={`mt-0.5 size-4 shrink-0 ${t.teinte}`} strokeWidth={ton === "ok" ? 3 : 2} />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

function TuileStockage({
  fournisseur,
  horsNavigateur,
  aRefaire,
  large = false,
}: {
  fournisseur: FournisseurDeCompte;
  horsNavigateur: boolean;
  aRefaire: boolean;
  /** La tuile prend toute la largeur de la grille. */
  large?: boolean;
}) {
  const textes = TEXTES_DU_STOCKAGE[fournisseur];
  const largeur = large ? "sm:col-span-2" : "";
  const Logo = LOGOS[fournisseur];
  const logo = (
    <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-surface">
      <Logo className="size-5" />
    </span>
  );

  // Le fournisseur refuse son écran de connexion dans la fenêtre d'une application :
  // un bouton qui mène à un refus est pire qu'une absence.
  if (horsNavigateur) {
    return (
      <div className={`flex items-center gap-3 rounded-2xl border border-dashed border-line-strong bg-surface-2/60 px-4 py-3 ${largeur}`}>
        {logo}
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-ink-muted">{textes.bouton}</span>
          <span className="block text-xs leading-relaxed text-ink-muted">{raisonDuNavigateur(textes)}</span>
        </span>
      </div>
    );
  }

  return (
    // Une navigation, pas un appel : le navigateur part chez le fournisseur.
    <a
      href={`/api/rangement/${fournisseur}/relier`}
      className={`group/tuile flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_12px_28px_-14px_rgba(16,24,40,0.22)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] ${largeur}`}
    >
      {logo}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-ink">{aRefaire ? `Relier de nouveau ${textes.nom}` : textes.bouton}</span>
        <span className="block truncate text-xs text-ink-muted">{textes.pourQui}</span>
      </span>
      <ArrowRight className="size-4 shrink-0 text-ink-faint transition-[transform,color] duration-200 group-hover/tuile:translate-x-1 group-hover/tuile:text-ink" />
    </a>
  );
}
