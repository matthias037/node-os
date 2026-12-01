"use client";

import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronDown,
  Eraser,
  Hand,
  ListChecks,
  Lock,
  Search,
  ShieldCheck,
  Sparkles,
  Timer,
  UserPlus,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";

import { Button } from "@/components/erp/button";
import { Section } from "@/components/erp/section";
import { GoogleIcon, OutlookIcon } from "@/components/ia/connector-brand-icons";
import { CLASSE_CHAMP, CLASSE_FOCUS_DEDANS, CLASSE_LIEN_BOUTON, CaseRonde, ChampACopier, CocheAnimee, DEGRADES, TuileDegrade } from "@/components/ia/connecteurs-kit";
import { estApplicationBureau } from "@/config/bureau";
import { TEXTES_CONTACTS, TEXTES_PAR_FOURNISSEUR, resumeDesContacts, retourDesContacts, type Garantie } from "@/config/contacts-import";
import { executerProposition } from "@/lib/agents/executer-proposition";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { quand } from "@/lib/connecteurs/affichage";
import {
  decompteDuCarnet,
  initialesDuContact,
  nomDuContact,
  rangsVisibles,
  teinteDuContact,
  type ContactDeCarnet,
  type FiltreDeCarnet,
} from "@/lib/contacts/carnet";
import type { Carnet } from "@/lib/contacts/depot";
import type { EtatDesContacts } from "@/lib/contacts/etat";
import { ajouterLesPistes, estRegle, presenterLeBilan, resteAAjouter, type Bilan, type ResultatDeCreation, type Sort } from "@/lib/contacts/relecture";

/**
 * Importer ses contacts : le bloc de l'écran des connecteurs, et l'écran où
 * l'on choisit qui devient une piste.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CET ÉCRAN DOIT RESTER : TROIS GESTES, ET PRESQUE PAS DE TEXTE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * La première version expliquait tout en paragraphes : « plus jolie et surtout
 * beaucoup plus simple à comprendre », a demandé Matthias le 07/10/2026.
 * Celle-ci se comprend sans se lire :
 *
 *   • trois étapes numérotées, parce que c'en est vraiment trois ;
 *   • un contact = une fiche qu'on touche n'importe où pour la cocher ;
 *   • UN bouton, toujours au même endroit, qui dit combien il va en ajouter ;
 *   • chaque fiche dit ce qu'il lui est arrivé, en couleur : ajoutée, déjà là,
 *     refusée (et pourquoi).
 *
 * Les phrases qui engagent (lecture seule, rien de gardé, vingt-quatre heures)
 * n'ont pas disparu : elles sont à un clic, sous « En savoir plus ».
 *
 * ── Ce qui ne change pas ───────────────────────────────────────────────────
 *
 * RIEN N'EST COCHÉ D'AVANCE. « Sélectionner les professionnels » est un geste
 * proposé, que la personne fait ou non — jamais un choix fait à sa place.
 *
 * Les pistes sont créées par le navigateur, avec SA session : Frappe juge de ce
 * qu'elle a le droit d'écrire, et le même code que le copilote du CRM écarte
 * les doublons et les valeurs qu'une fiche refuserait.
 */

/** La tuile de l'import : le bleu du CRM, puisque c'est là que vont les contacts. */
function TuileContacts() {
  return <TuileDegrade degrade={DEGRADES.contacts} icone={Users} />;
}

/** Su seulement dans le navigateur : au rendu du serveur, on se croit dans un navigateur ordinaire. */
function useDansLeBureau(): boolean {
  return useSyncExternalStore(
    () => () => undefined,
    () => estApplicationBureau(navigator.userAgent),
    () => false,
  );
}

// ═══════════════════════ le bloc de l'écran des connecteurs ══════════════════

const ICONES_ETAPES: readonly LucideIcon[] = [ShieldCheck, ListChecks, UserPlus];
const ICONES_GARANTIES: Record<Garantie["cle"], LucideIcon> = { lecture: Lock, unique: Timer, accord: Hand, efface: Eraser };

/**
 * ⚠️  N'apparaît que si l'import est OUVERT à l'espace et que la personne a
 *     l'écran des pistes — ou qu'un carnet déjà lu l'attend. Fermé, il n'y a
 *     pas de bouton : c'est « Pas encore » qui en parle.
 */
export function BlocContacts({ etat }: { etat: EtatDesContacts }) {
  const { fournisseurs, enAttente } = etat;
  const dansLeBureau = useDansLeBureau();
  if (fournisseurs.length === 0 && enAttente.length === 0) return null;
  const t = TEXTES_CONTACTS;
  const approuve = quand(etat.approuveLe);

  return (
    <Section>
      <div className="space-y-5">
        <div className="group flex items-start gap-3.5">
          <TuileContacts />
          <div className="min-w-0">
            <h2 className="text-base font-semibold tracking-tight text-ink">{t.bloc}</h2>
            <p className="mt-0.5 text-[13px] leading-relaxed text-ink-muted">{resumeDesContacts(fournisseurs)}</p>
          </div>
        </div>

        {/* ── Un carnet déjà lu : c'est la seule chose à faire, on la met devant ── */}
        {enAttente.map((c) => (
          <Link
            key={c.fournisseur}
            href={`/ia/connecteurs/contacts?f=${c.fournisseur}`}
            className="group/attente animate-rise flex flex-wrap items-center gap-3 rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3.5 transition-colors duration-200 hover:border-blue-300 hover:bg-blue-100/70"
          >
            <span className="relative grid size-10 shrink-0 place-items-center">
              <span aria-hidden="true" className="animate-onde absolute inset-0 rounded-full bg-blue-400" />
              <span className="relative grid size-10 place-items-center rounded-full bg-blue-600 text-[13px] font-semibold tabular-nums text-white">
                {c.nombre > 999 ? "999+" : c.nombre}
              </span>
            </span>
            <span className="min-w-[8rem] flex-1">
              <span className="block text-sm font-semibold text-ink">
                {c.nombre > 1 ? `${c.nombre} contacts attendent votre choix` : "1 contact attend votre choix"}
              </span>
              <span className="block truncate text-xs text-ink-muted">
                {`Carnet ${TEXTES_PAR_FOURNISSEUR[c.fournisseur].carnet} · effacé ${quand(c.expireLe) ?? "sous vingt-quatre heures"} au plus tard`}
              </span>
            </span>
            <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-[13px] font-medium text-white transition-colors duration-200 group-hover/attente:bg-blue-700">
              Choisir
              <ArrowRight className="size-3.5 transition-transform duration-200 group-hover/attente:translate-x-0.5" />
            </span>
          </Link>
        ))}

        {fournisseurs.length > 0 ? (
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
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface text-blue-600 ring-1 ring-line">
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

            <div className={`grid grid-cols-1 gap-3 ${fournisseurs.length > 1 ? "sm:grid-cols-2" : ""}`}>
              {fournisseurs.map((f) => (
                <TuileFournisseur key={f} fournisseur={f} horsNavigateur={TEXTES_PAR_FOURNISSEUR[f].navigateurSeulement && dansLeBureau} />
              ))}
            </div>

            {/* ── L'accord de l'administrateur (Microsoft 365) ───────────────────
                Dit AVANT le clic, avec le lien à transmettre : c'est ce bloc
                qu'un salarié montre à son Dirigeant quand Microsoft lui répond
                « Approbation requise ». */}
            {fournisseurs.includes("microsoft") ? (
              approuve ? (
                <p className="flex items-start gap-2 text-[13px] leading-relaxed text-ink-muted">
                  <Check className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" />
                  {`Outlook : l'administrateur de votre Microsoft 365 a approuvé NØDE OS ${approuve}.`}
                </p>
              ) : (
                <details className="group/accord rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
                  <summary className="flex cursor-pointer list-none items-start gap-2 text-[13px] leading-relaxed text-ink [&::-webkit-details-marker]:hidden">
                    <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
                    <span className="min-w-0 flex-1">
                      <strong className="font-semibold">Outlook :</strong>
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
                    <LienDApprobation lien={etat.lienDApprobation} />
                  </div>
                </details>
              )
            ) : null}

            <details className="group/garanties">
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 [&::-webkit-details-marker]:hidden">
                {t.garanties.map((g) => {
                  const Icone = ICONES_GARANTIES[g.cle];
                  return (
                    <span key={g.cle} className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                      <Icone className="size-3.5" />
                      {g.libelle}
                    </span>
                  );
                })}
                <span className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-ink-muted transition-colors group-open/garanties:text-ink">
                  En savoir plus
                  <ChevronDown className="size-3.5 transition-transform duration-200 group-open/garanties:rotate-180" />
                </span>
              </summary>
              <dl className="animate-fade mt-3 space-y-3 rounded-xl border border-line bg-surface-2 px-4 py-3.5">
                {t.garanties.map((g) => (
                  <div key={g.cle}>
                    <dt className="text-[13px] font-medium text-ink">{g.libelle}</dt>
                    <dd className="text-[13px] leading-relaxed text-ink-muted">{g.detail}</dd>
                  </div>
                ))}
                {fournisseurs.map((f) => (
                  <div key={f}>
                    <dt className="text-[13px] font-medium text-ink">{`Sur l'écran de ${TEXTES_PAR_FOURNISSEUR[f].compte}`}</dt>
                    <dd className="text-[13px] leading-relaxed text-ink-muted">{TEXTES_PAR_FOURNISSEUR[f].avantLeClic}</dd>
                  </div>
                ))}
              </dl>
            </details>
          </>
        ) : (
          <p className="text-[13px] leading-relaxed text-ink-muted">
            {"L'import des contacts n'est plus proposé à votre espace : ce carnet, lui, reste à trier jusqu'à son effacement."}
          </p>
        )}
      </div>
    </Section>
  );
}

/** Une tuile par carnet : le logo, deux lignes, et une flèche qui avance sous le doigt. */
function TuileFournisseur({ fournisseur, horsNavigateur }: { fournisseur: Fournisseur; horsNavigateur: boolean }) {
  const textes = TEXTES_PAR_FOURNISSEUR[fournisseur];
  const Logo = fournisseur === "google" ? GoogleIcon : OutlookIcon;
  const logo = (
    <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-surface">
      <Logo className="size-5" />
    </span>
  );

  // Le fournisseur refuse son écran de connexion dans la fenêtre d'une application :
  // un bouton qui mène à un refus est pire qu'une absence.
  if (horsNavigateur) {
    return (
      <div id={`contacts-${fournisseur}`} className="flex scroll-mt-24 items-center gap-3 rounded-2xl border border-dashed border-line-strong bg-surface-2/60 px-4 py-3">
        {logo}
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-ink-muted">{textes.bouton}</span>
          <span className="block text-xs leading-relaxed text-ink-muted">
            {`À faire depuis votre navigateur : ${textes.compte} refuse d'afficher son écran de connexion dans une application.`}
          </span>
        </span>
      </div>
    );
  }

  return (
    // Une navigation, pas un appel : le navigateur part chez le fournisseur.
    <a
      id={`contacts-${fournisseur}`}
      href={`/api/contacts/${fournisseur}/lire`}
      className="group/tuile flex scroll-mt-24 items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_12px_28px_-14px_rgba(16,24,40,0.22)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
    >
      {logo}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-ink">{textes.bouton}</span>
        <span className="block truncate text-xs text-ink-muted">{textes.pourQui}</span>
      </span>
      <ArrowRight className="size-4 shrink-0 text-ink-faint transition-[transform,color] duration-200 group-hover/tuile:translate-x-1 group-hover/tuile:text-ink" />
    </a>
  );
}

function LienDApprobation({ lien }: { lien: string | null }) {
  return lien ? (
    <ChampACopier valeur={lien} libelle="Lien d'approbation à transmettre à l'administrateur Microsoft 365" />
  ) : (
    <p className="text-[13px] leading-relaxed text-[var(--color-warn)]">
      {"Le lien d'approbation n'a pas pu être préparé. Rechargez la page ; si cela se reproduit, écrivez-nous depuis le support."}
    </p>
  );
}

// ═══════════════════════════ choisir ses contacts ════════════════════════════

const PAR_PAGE = 100;
/** Jusque-là, le geste se passe de confirmation : on a coché chaque fiche à la main. */
const SANS_CONFIRMATION = 20;
/** Au-delà, l'import d'un seul geste devient long : on le fait en plusieurs fois, et on le dit. */
const LOT_MAX = 300;

/** Six teintes pour les pastilles : assez pour que deux voisins se distinguent, assez peu pour rester calme. */
const TEINTES = [
  "bg-sky-100 text-sky-700",
  "bg-violet-100 text-violet-700",
  "bg-amber-100 text-amber-800",
  "bg-emerald-100 text-emerald-700",
  "bg-rose-100 text-rose-700",
  "bg-indigo-100 text-indigo-700",
] as const;

const FILTRES: ReadonlyArray<{ cle: FiltreDeCarnet; libelle: string; court?: string }> = [
  { cle: "tous", libelle: "Tous" },
  // Sur un téléphone étroit, les trois onglets ne tiennent qu'avec un mot plus court.
  { cle: "pro", libelle: "Professionnels", court: "Pros" },
  { cle: "perso", libelle: "Autres" },
];

/** Les issues après lesquelles recommencer peut suffire. Les autres demandent autre chose qu'un second essai. */
const REESSAYABLES: ReadonlySet<string> = new Set(["annule", "contacts_refuses", "navigateur", "indisponible", "refuse"]);

/** Par le navigateur, avec la session de la personne : c'est Frappe qui juge de ce qu'elle peut écrire. */
const creerUnePiste = (valeurs: Record<string, string>): Promise<ResultatDeCreation> => executerProposition({ type: "CreerPiste", defaults: valeurs });

/** Où l'on en est : autoriser, choisir, c'est fait. */
function FilDesEtapes({ etape }: { etape: 1 | 2 | 3 }) {
  const noms = ["Autorisation", "Votre choix", "Dans vos pistes"];
  return (
    <ol className="flex items-center gap-2" aria-label="Les étapes de l'import">
      {noms.map((nom, i) => {
        const n = i + 1;
        // La dernière étape n'a pas de « suivante » : une fois atteinte, elle est faite.
        const fait = n < etape || (n === 3 && etape === 3);
        const actif = n === etape && !fait;
        return (
          <li key={nom} className={`flex items-center gap-2 ${i < noms.length - 1 ? "flex-1" : ""}`} aria-current={n === etape ? "step" : undefined}>
            <span
              className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums transition-colors duration-300 ${
                fait ? "bg-[var(--color-ok)] text-white" : actif ? "bg-blue-600 text-white ring-4 ring-blue-100" : "bg-surface-2 text-ink-faint"
              }`}
            >
              {fait ? <Check className="animate-rebond size-4" strokeWidth={3} /> : n}
            </span>
            <span className={`whitespace-nowrap text-[13px] font-medium ${actif ? "text-ink" : "hidden text-ink-muted sm:inline"}`}>{nom}</span>
            {i < noms.length - 1 ? (
              <span className="h-0.5 min-w-4 flex-1 overflow-hidden rounded-full bg-line" aria-hidden="true">
                <span className={`block h-full origin-left rounded-full bg-[var(--color-ok)] transition-transform duration-500 ease-out ${n < etape ? "scale-x-100" : "scale-x-0"}`} />
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function PastilleDuContact({ contact }: { contact: ContactDeCarnet }) {
  return (
    <span aria-hidden="true" className={`grid size-10 shrink-0 place-items-center rounded-full text-[13px] font-semibold ${TEINTES[teinteDuContact(contact, TEINTES.length)]}`}>
      {initialesDuContact(contact)}
    </span>
  );
}

export function RelectureDuCarnet({
  carnet,
  retour,
  ouverts = [],
  creer = creerUnePiste,
}: {
  carnet: Carnet | null;
  /** L'issue du parcours chez le fournisseur, lue dans l'adresse au retour. */
  retour: { fournisseur: Fournisseur; issue: string } | null;
  /** Les carnets que la personne peut (re)lire : de quoi proposer le geste suivant quand il n'y a rien à trier. */
  ouverts?: readonly Fournisseur[];
  /** La création d'une piste. Par défaut : le CRM, avec la session de la personne. La planche de charte en passe une fausse. */
  creer?: (valeurs: Record<string, string>) => Promise<ResultatDeCreation>;
}) {
  const [recherche, setRecherche] = useState("");
  const [filtre, setFiltre] = useState<FiltreDeCarnet>("tous");
  const [coches, setCoches] = useState<ReadonlySet<number>>(new Set());
  const [sorts, setSorts] = useState<ReadonlyMap<number, Sort>>(new Map());
  const [affiches, setAffiches] = useState(PAR_PAGE);
  const [enCours, setEnCours] = useState<{ fait: number; total: number } | null>(null);
  const [bilan, setBilan] = useState<{ bilan: Bilan; reste: number } | null>(null);
  const [demande, setDemande] = useState<"ajout" | "effacement" | null>(null);
  const [suggestion, setSuggestion] = useState(true);
  const [efface, setEfface] = useState(false);
  const [refusDEffacer, setRefusDEffacer] = useState(false);
  const arret = useRef(false);
  const dansLeBureau = useDansLeBureau();

  const contacts = useMemo(() => carnet?.contacts ?? [], [carnet]);
  const comptes = useMemo(() => decompteDuCarnet(contacts), [contacts]);
  // Les rangs des contacts qui passent la recherche et le filtre.
  const visibles = useMemo(() => rangsVisibles(contacts, recherche, filtre), [contacts, recherche, filtre]);

  // ── Rien à trier : dire pourquoi, et proposer le geste suivant ─────────────
  if (!carnet || efface) {
    const phrase = !efface && retour ? retourDesContacts(retour.fournisseur, retour.issue) : undefined;
    const echec = phrase?.ton === "erreur";
    const proposes =
      efface || (echec && !REESSAYABLES.has(retour?.issue ?? "")) ? [] : ouverts.filter((f) => !(TEXTES_PAR_FOURNISSEUR[f].navigateurSeulement && dansLeBureau));
    return (
      <div className="space-y-6">
        <FilDesEtapes etape={efface ? 3 : 1} />
        <div className="animate-rise rounded-2xl border border-line bg-surface px-6 py-10 text-center shadow-xs">
          <div className="flex justify-center">
            {efface ? (
              <CocheAnimee />
            ) : (
              <span
                className={`grid size-12 place-items-center rounded-2xl ${echec ? "bg-[var(--color-danger-soft)] text-[var(--color-danger)]" : "bg-blue-50 text-blue-600"}`}
              >
                {echec ? <AlertCircle className="size-6" /> : <Users className="size-6" />}
              </span>
            )}
          </div>
          <p className="mt-4 text-sm font-semibold text-ink">
            {efface ? "Carnet effacé" : echec ? "Votre carnet n'a pas été lu" : "Aucun carnet à trier pour l'instant"}
          </p>
          <p className="mx-auto mt-1 max-w-md text-[13px] leading-relaxed text-ink-muted" role={echec ? "alert" : undefined}>
            {efface
              ? "Les pistes ajoutées restent dans votre CRM. Rien d'autre n'a été gardé."
              : (phrase?.texte ?? "Lancez la lecture de votre carnet : vous choisirez ensuite qui devient une piste.")}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {efface ? (
              <Link href="/crm/pistes" className={CLASSE_LIEN_BOUTON}>
                Voir mes pistes
                <ArrowRight className="size-3.5" />
              </Link>
            ) : null}
            {proposes.map((f) => (
              <a key={f} href={`/api/contacts/${f}/lire`} className={CLASSE_LIEN_BOUTON}>
                {f === "google" ? <GoogleIcon className="size-4" /> : <OutlookIcon className="size-4" />}
                {echec && retour?.fournisseur === f ? "Réessayer" : TEXTES_PAR_FOURNISSEUR[f].bouton}
              </a>
            ))}
            <Link href="/ia/connecteurs" className={CLASSE_LIEN_BOUTON}>
              Retour aux connecteurs
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Un refus n'est pas définitif : le contact reste coché, et repart au clic suivant.
  const restantsCoches = resteAAjouter(coches, sorts);
  const nombre = restantsCoches.length;
  const aCocher = visibles.filter((i) => !estRegle(sorts.get(i)));
  const tousVisiblesCoches = aCocher.length > 0 && aCocher.every((i) => coches.has(i));
  const partiel = !tousVisiblesCoches && nombre > 0;
  const lot = restantsCoches.slice(0, LOT_MAX);
  const occupe = enCours !== null;
  const presentation = bilan ? presenterLeBilan(bilan.bilan, bilan.reste) : null;
  const termine = presentation?.ton === "ok" && nombre === 0;
  const source = TEXTES_PAR_FOURNISSEUR[carnet.fournisseur].carnet;
  const echeance = quand(carnet.expireLe);

  const basculer = (i: number) =>
    setCoches((avant) => {
      const apres = new Set(avant);
      if (apres.has(i)) apres.delete(i);
      else apres.add(i);
      return apres;
    });

  const toutCocher = () =>
    setCoches((avant) => {
      const apres = new Set(avant);
      if (tousVisiblesCoches) for (const i of aCocher) apres.delete(i);
      else for (const i of aCocher) apres.add(i);
      return apres;
    });

  // Un geste proposé, que la personne fait ou non : elle voit aussitôt ce qui est coché, et peut décocher.
  const cocherLesProfessionnels = () => {
    setRecherche("");
    setFiltre("pro");
    setAffiches(PAR_PAGE);
    setSuggestion(false);
    setCoches((avant) => new Set([...avant, ...rangsVisibles(contacts, "", "pro").filter((i) => !estRegle(sorts.get(i)))]));
  };

  const ajouter = async () => {
    if (lot.length === 0) return;
    arret.current = false;
    setDemande(null);
    setBilan(null);
    setEnCours({ fait: 0, total: lot.length });
    const resultat = await ajouterLesPistes({
      lot,
      contacts,
      creer,
      surSort: (rang, sort, faits) => {
        setSorts((avant) => new Map(avant).set(rang, sort));
        setEnCours({ fait: faits, total: lot.length });
      },
      arretDemande: () => arret.current,
    });
    setEnCours(null);
    // Ce qui reste coché sans être dans le CRM : le reste du lot, les refus, et ce qui dépassait le lot.
    setBilan({ bilan: resultat, reste: nombre - resultat.ajoutees - resultat.deja });
  };

  // Au-delà de quelques fiches, le geste est redit avant d'être fait — en place, la liste reste sous les yeux.
  const demanderLAjout = () => {
    if (lot.length > SANS_CONFIRMATION) setDemande("ajout");
    else void ajouter();
  };

  const effacer = async () => {
    setRefusDEffacer(false);
    try {
      const res = await fetch(`/api/contacts/${carnet.fournisseur}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      setEfface(true);
    } catch {
      setRefusDEffacer(true);
      setDemande(null);
    }
  };

  return (
    <div className="space-y-5">
      <FilDesEtapes etape={termine ? 3 : 2} />

      {/* ── Le carnet, en une ligne ──────────────────────────────────────── */}
      <div className="animate-rise rounded-2xl border border-line bg-surface p-5 shadow-xs">
        <div className="group flex items-start gap-3.5">
          <TuileContacts />
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold tracking-tight text-ink">
              {carnet.nombre > 1 ? `${carnet.nombre} contacts trouvés dans votre carnet ${source}` : `1 contact trouvé dans votre carnet ${source}`}
            </h2>
            <p className="mt-0.5 text-[13px] leading-relaxed text-ink-muted">
              {"Touchez ceux qui deviennent des pistes de votre CRM. Rien n'est coché d'avance."}
            </p>
            <p className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="size-3.5 text-ink-faint" />
                Visible de vous seul
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Timer className="size-3.5 text-ink-faint" />
                {`Effacé ${echeance ?? "sous vingt-quatre heures"} au plus tard`}
              </span>
              <span className="truncate text-ink-faint">{carnet.compte}</span>
            </p>
          </div>
        </div>
        <details className="group/savoir mt-3.5 border-t border-line pt-3">
          <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-medium text-ink-muted transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
            {"Bon à savoir avant d'ajouter"}
            <ChevronDown className="size-3.5 transition-transform duration-200 group-open/savoir:rotate-180" />
          </summary>
          <ul className="animate-fade mt-2.5 list-disc space-y-1.5 pl-5 text-[13px] leading-relaxed text-ink-muted">
            <li>{TEXTES_CONTACTS.partage}</li>
            <li>{TEXTES_CONTACTS.copie}</li>
            {carnet.tronque ? (
              <li className="text-[var(--color-warn)]">
                {`Ce carnet est plus long que ce que NØDE OS relit en une fois : une partie seulement de vos contacts est ici (${carnet.nombre}).`}
              </li>
            ) : null}
          </ul>
        </details>
      </div>

      {/* ── Aller plus vite : un geste proposé, jamais fait d'office ─────────── */}
      {suggestion && comptes.pro > 0 && comptes.pro < comptes.tous && coches.size === 0 && sorts.size === 0 && !occupe ? (
        <div className="animate-rise relative flex flex-wrap items-center gap-3 rounded-2xl border border-blue-200 bg-blue-50 py-3 pl-4 pr-12">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface text-blue-600">
            <Sparkles className="size-4" />
          </span>
          {/* Une largeur plancher : sans elle, la phrase se réduirait à un mot par ligne plutôt que de laisser le bouton passer dessous. */}
          <p className="min-w-[11rem] flex-1 text-[13px] leading-relaxed text-ink">
            <strong className="font-semibold">
              {comptes.pro > 1 ? `${comptes.pro} de ces contacts ont l'air professionnels.` : "1 de ces contacts a l'air professionnel."}
            </strong>
            {" Vous pourrez en décocher."}
          </p>
          <Button onClick={cocherLesProfessionnels}>{comptes.pro > 1 ? `Sélectionner ces ${comptes.pro}` : "Le sélectionner"}</Button>
          <button
            type="button"
            onClick={() => setSuggestion(false)}
            aria-label="Fermer cette suggestion"
            className="absolute right-2 top-2 grid size-8 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-surface hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </div>
      ) : null}

      {/* ── Chercher, trier ─────────────────────────────────────────────────── */}
      <div className="space-y-2">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            <input
              type="search"
              value={recherche}
              onChange={(e) => {
                setRecherche(e.target.value);
                setAffiches(PAR_PAGE);
              }}
              placeholder="Chercher un nom, une entreprise…"
              aria-label="Chercher dans le carnet"
              className={`${CLASSE_CHAMP} pl-9`}
            />
          </label>
          <div role="group" aria-label="Trier le carnet" className="flex shrink-0 gap-1 rounded-xl bg-surface-2 p-1">
            {FILTRES.map((f) => (
              <button
                key={f.cle}
                type="button"
                aria-pressed={filtre === f.cle}
                onClick={() => {
                  setFiltre(f.cle);
                  setAffiches(PAR_PAGE);
                }}
                className={`inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[13px] font-medium transition-colors duration-150 sm:flex-none sm:px-3 ${
                  filtre === f.cle ? "bg-surface text-ink shadow-xs" : "text-ink-muted hover:text-ink"
                }`}
              >
                {f.court ? (
                  <>
                    <span className="sm:hidden" aria-hidden="true">
                      {f.court}
                    </span>
                    <span className="sr-only sm:not-sr-only">{f.libelle}</span>
                  </>
                ) : (
                  f.libelle
                )}
                <span
                  className={`rounded-full px-1.5 py-px text-[11px] tabular-nums transition-colors duration-150 ${
                    filtre === f.cle ? "bg-blue-600 text-white" : "bg-surface text-ink-faint"
                  }`}
                >
                  {comptes[f.cle]}
                </span>
              </button>
            ))}
          </div>
        </div>
        {filtre === "pro" ? <p className="animate-fade text-xs leading-relaxed text-ink-muted">{TEXTES_CONTACTS.professionnels}</p> : null}
      </div>

      {/* ── Les fiches, et la barre du choix qui les suit ───────────────────── */}
      <div className="rounded-2xl border border-line bg-surface shadow-xs">
        <div className="sticky top-16 z-20 rounded-t-2xl border-b border-line bg-surface/95 backdrop-blur-sm">
          {enCours ? (
            <div className="px-4 py-3 sm:px-5" role="status">
              <div className="flex items-center gap-3">
                <span className="text-[13px] font-medium tabular-nums text-ink">{`Ajout en cours… ${enCours.fait} sur ${enCours.total}`}</span>
                <span className="ml-auto">
                  <Button variant="ghost" onClick={() => (arret.current = true)}>
                    Arrêter
                  </Button>
                </span>
              </div>
              <div
                className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2"
                role="progressbar"
                aria-label="Avancement de l'ajout"
                aria-valuemin={0}
                aria-valuemax={enCours.total}
                aria-valuenow={enCours.fait}
              >
                <div
                  className="barre-avance h-full rounded-full bg-blue-600 transition-[width] duration-300 ease-out"
                  style={{ width: `${Math.max(4, Math.round((enCours.fait / enCours.total) * 100))}%` }}
                />
              </div>
            </div>
          ) : demande === "ajout" ? (
            <div className="animate-fade space-y-2.5 px-4 py-3.5 sm:px-5">
              <p className="text-sm font-semibold text-ink">{`Ajouter ${lot.length} contacts à vos pistes ?`}</p>
              <p className="text-[13px] leading-relaxed text-ink-muted">{TEXTES_CONTACTS.partage}</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" icon={UserPlus} onClick={() => void ajouter()}>
                  {`Oui, ajouter ${lot.length} contacts`}
                </Button>
                <Button variant="ghost" onClick={() => setDemande(null)}>
                  Annuler
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
              <label className={`group flex min-w-0 cursor-pointer items-center gap-2.5 rounded-lg text-[13px] font-medium text-ink ${CLASSE_FOCUS_DEDANS}`}>
                <input type="checkbox" className="sr-only" checked={tousVisiblesCoches} onChange={toutCocher} disabled={aCocher.length === 0} />
                <CaseRonde etat={tousVisiblesCoches ? "coche" : partiel ? "partiel" : "vide"} />
                <span className="truncate tabular-nums">
                  {nombre === 0 ? `Tout sélectionner (${aCocher.length})` : nombre > 1 ? `${nombre} sélectionnés` : "1 sélectionné"}
                </span>
              </label>
              {nombre > 0 ? (
                <button
                  type="button"
                  onClick={() => setCoches(new Set())}
                  className="text-[13px] text-ink-muted underline-offset-2 transition-colors hover:text-ink hover:underline"
                >
                  Tout décocher
                </button>
              ) : null}
              <span className="ml-auto">
                <Button variant="primary" icon={UserPlus} onClick={demanderLAjout} disabled={nombre === 0}>
                  {nombre === 0 ? "Ajouter à mes pistes" : lot.length > 1 ? `Ajouter ${lot.length} contacts` : "Ajouter ce contact"}
                </Button>
              </span>
              {nombre > LOT_MAX ? (
                <p className="basis-full text-xs text-ink-muted">
                  {`${nombre} contacts cochés : ils s'ajoutent par ${LOT_MAX} à la fois, pour que vous puissiez arrêter en route.`}
                </p>
              ) : null}
            </div>
          )}
        </div>

        {/* ── Ce qui vient de se passer ─────────────────────────────────────── */}
        {presentation && !occupe ? (
          <div
            role="status"
            className={`animate-rise flex items-start gap-3.5 border-b border-line px-4 py-4 sm:px-5 ${
              presentation.ton === "ok" ? "bg-emerald-50" : presentation.ton === "mitige" ? "bg-amber-50" : "bg-[var(--color-danger-soft)]"
            }`}
          >
            {presentation.ton === "ok" ? (
              <CocheAnimee />
            ) : (
              <span
                className={`animate-rebond grid size-10 shrink-0 place-items-center rounded-full ${
                  presentation.ton === "mitige" ? "bg-amber-100 text-[var(--color-warn)]" : "bg-surface text-[var(--color-danger)]"
                }`}
              >
                <AlertCircle className="size-5" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink">{presentation.titre}</p>
              {presentation.detail ? <p className="mt-0.5 text-[13px] leading-relaxed text-ink-muted">{presentation.detail}</p> : null}
              {bilan && bilan.bilan.ajoutees + bilan.bilan.deja > 0 ? (
                <div className="mt-2.5">
                  <Link href="/crm/pistes" className={CLASSE_LIEN_BOUTON}>
                    Voir mes pistes
                    <ArrowRight className="size-3.5" />
                  </Link>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setBilan(null)}
              aria-label="Fermer ce message"
              className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-surface hover:text-ink"
            >
              <X className="size-4" />
            </button>
          </div>
        ) : null}

        {visibles.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ink-muted">Aucun contact ne correspond.</p>
        ) : (
          <ul className="divide-y divide-line">
            {visibles.slice(0, affiches).map((i, position) => {
              const c = contacts[i];
              const sort = sorts.get(i);
              const regle = estRegle(sort);
              const coche = coches.has(i) && !regle;
              const nom = nomDuContact(c);
              const lieu = [nom !== c.organisation ? c.organisation : "", c.fonction].filter(Boolean).join(" · ");
              const joindre = [c.email, c.telephone].filter(Boolean).join(" · ");
              return (
                <li key={i} className="animate-rise" style={{ "--delay": `${Math.min(position, 10) * 22}ms` } as React.CSSProperties}>
                  <label
                    className={`group flex items-center gap-3 px-4 py-3 transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-[var(--color-accent)] sm:px-5 ${
                      regle ? "cursor-default" : "cursor-pointer"
                    } ${sort?.etat === "ajoutee" ? "bg-emerald-50/60" : coche ? "bg-accent-soft/60" : regle ? "" : "hover:bg-surface-2"}`}
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={coche || regle}
                      onChange={() => basculer(i)}
                      disabled={regle || occupe}
                      aria-label={`Ajouter ${nom} à mes pistes`}
                    />
                    <PastilleDuContact contact={c} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink">{nom}</span>
                      {lieu ? <span className="block truncate text-[13px] text-ink-muted">{lieu}</span> : null}
                      {joindre ? <span className="block truncate text-xs text-ink-faint">{joindre}</span> : null}
                      {sort?.etat === "refusee" ? (
                        <span className="animate-fade mt-1 flex items-start gap-1.5 text-xs leading-relaxed text-[var(--color-danger)]">
                          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                          {sort.message}
                        </span>
                      ) : null}
                    </span>
                    {sort?.etat === "ajoutee" ? (
                      <span className="animate-rebond inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-700">
                        <Check className="size-3.5" strokeWidth={3} />
                        Ajouté
                      </span>
                    ) : sort?.etat === "deja" ? (
                      <span className="animate-rebond inline-flex shrink-0 items-center rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-ink-muted">Déjà dans vos pistes</span>
                    ) : (
                      <CaseRonde etat={coche ? "coche" : "vide"} />
                    )}
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {visibles.length > affiches ? (
          <div className="border-t border-line px-5 py-3 text-center">
            <Button variant="ghost" onClick={() => setAffiches((n) => n + PAR_PAGE)}>
              {`Afficher ${Math.min(PAR_PAGE, visibles.length - affiches)} de plus (${visibles.length - affiches} restants)`}
            </Button>
          </div>
        ) : null}
      </div>

      {/* ── Quand c'est fini ───────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-dashed border-line-strong px-4 py-3">
        <Eraser className="size-4 shrink-0 text-ink-faint" />
        {demande === "effacement" ? (
          <>
            <p className="min-w-0 flex-1 text-[13px] leading-relaxed text-ink">
              {"Effacer ce carnet ? Les pistes ajoutées restent dans votre CRM ; les autres contacts ne sont gardés nulle part."}
            </p>
            <Button variant="danger" onClick={() => void effacer()}>
              Oui, effacer
            </Button>
            <Button variant="ghost" onClick={() => setDemande(null)}>
              Annuler
            </Button>
          </>
        ) : (
          <>
            <p className="min-w-0 flex-1 text-[13px] leading-relaxed text-ink-muted">
              {refusDEffacer
                ? "Le carnet n'a pas pu être effacé pour l'instant. Il le sera de lui-même sous vingt-quatre heures."
                : `Vous avez fini ? Ce carnet s'efface tout seul ${echeance ?? "sous vingt-quatre heures"}.`}
            </p>
            <Button variant="ghost" onClick={() => setDemande("effacement")} disabled={occupe}>
              {"L'effacer maintenant"}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
