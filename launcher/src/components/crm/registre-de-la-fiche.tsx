"use client";

import { useRef, useState } from "react";
import { Briefcase, CalendarDays, Check, ChevronRight, CloudOff, ExternalLink, Landmark, MapPin, RefreshCw, Search, SearchCheck, TrendingUp, UserRound, Users, type LucideIcon } from "lucide-react";

import { Button } from "@/components/erp/button";
import { CLASSE_CHAMP, TuileDegrade } from "@/components/ia/connecteurs-kit";
import { signalerDonneesModifiees } from "@/lib/donnees-modifiees";
import type { Candidat } from "@/lib/registre/candidat";
import { aAjouter, enumeration, montantCourt, phrasesDeLAjout, sirenEnClair, termesDeLaFiche, type Ajout, type Cible } from "@/lib/registre/completer";
import { ajouterALaFiche, chercherAuRegistre, sirenConnu } from "@/lib/registre/gestes";
import { TERMES_MIN } from "@/lib/registre/termes";

/**
 * Où en est « Compléter » : au repos, en recherche, devant un choix, devant la
 * fiche d'une entreprise, ou après l'avoir ajoutée. Un seul de ces écrans à la
 * fois.
 */
export type EtatDuRegistre =
  | { phase: "repos" }
  | { phase: "recherche" }
  | { phase: "panne" }
  /** Plusieurs entreprises, ou aucune. `cherche` : faux tant que rien n'a été demandé au registre (une piste sans nom d'entreprise). */
  | { phase: "choix"; candidats: Candidat[]; cherche: boolean }
  /** `parSiren` : retrouvée par le SIREN d'une note — c'est elle, sans homonyme possible. */
  | { phase: "fiche"; candidat: Candidat; parSiren: boolean; envoi?: boolean }
  | { phase: "fait"; candidat: Candidat; ajout: Ajout };

const lieu = (c: Candidat): string => (c.ville ? `${c.ville}${c.codePostal ? ` (${c.codePostal})` : ""}` : "");

/** « 6 à 9 salariés » : le libellé du registre, sans sa parenthèse d'explication. */
const effectifCourt = (c: Candidat): string => c.effectif.split(" (")[0];

function Tuile({ icone: Icone, teinte, libelle, valeur, detail }: { icone: LucideIcon; teinte: string; libelle: string; valeur: string; detail?: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-surface-2 px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-xs text-ink-muted">
        <Icone className={`size-3.5 shrink-0 ${teinte}`} />
        {libelle}
      </p>
      <p className="mt-1 break-words text-[13px] font-medium leading-snug text-ink">{valeur}</p>
      {detail ? <p className="text-xs tabular-nums text-ink-faint">{detail}</p> : null}
    </div>
  );
}

/** Ce que le registre dit d'une entreprise : quatre tuiles au plus, puis qui la dirige et où elle est. */
function FicheDuRegistre({ c }: { c: Candidat }) {
  return (
    <div className="space-y-3">
      <div>
        <p className="break-words text-[15px] font-semibold leading-snug text-ink">{c.nom || `SIREN ${sirenEnClair(c.siren)}`}</p>
        {c.forme ? <p className="break-words text-[13px] text-ink-muted">{c.forme}</p> : null}
        {c.cessee ? <p className="mt-1 text-[13px] font-medium text-[var(--color-danger)]">Le registre la dit cessée.</p> : null}
      </div>

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {c.activite || c.naf ? <Tuile icone={Briefcase} teinte="text-sky-600" libelle="Activité" valeur={c.activite || c.naf} detail={c.activite ? c.naf : undefined} /> : null}
        {c.effectif ? (
          <Tuile icone={Users} teinte="text-emerald-600" libelle="Effectif" valeur={effectifCourt(c)} detail={c.anneeDeLEffectif ? `relevé en ${c.anneeDeLEffectif}` : undefined} />
        ) : c.sansSalarie ? (
          <Tuile icone={Users} teinte="text-emerald-600" libelle="Effectif" valeur="Sans salarié déclaré" />
        ) : null}
        {c.chiffre ? <Tuile icone={TrendingUp} teinte="text-fuchsia-600" libelle="Chiffre d'affaires" valeur={montantCourt(c.chiffre.montant)} detail={c.chiffre.annee} /> : null}
        {c.creation ? <Tuile icone={CalendarDays} teinte="text-amber-600" libelle="Création" valeur={c.creation} detail={c.etablissements !== null && c.etablissements > 1 ? `${c.etablissements} établissements` : undefined} /> : null}
      </div>

      <dl className="space-y-1.5 text-[13px]">
        {c.dirigeants.length > 0 ? (
          <div className="flex items-start gap-2">
            <UserRound className="mt-0.5 size-4 shrink-0 text-ink-faint" />
            <dt className="sr-only">{c.dirigeants.length > 1 ? "Dirigeants" : "Dirigeant"}</dt>
            <dd className="min-w-0 break-words text-ink">
              {c.dirigeants.map((d, i) => (
                <span key={`${d.nom}-${i}`} className="block">
                  <span className="font-medium">{d.nom}</span>
                  {d.qualite ? <span className="text-ink-muted">{` · ${d.qualite}`}</span> : null}
                </span>
              ))}
            </dd>
          </div>
        ) : null}
        {c.adresse ? (
          <div className="flex items-start gap-2">
            <MapPin className="mt-0.5 size-4 shrink-0 text-ink-faint" />
            <dt className="sr-only">Adresse du siège</dt>
            <dd className="min-w-0 break-words text-ink">{c.adresse}</dd>
          </div>
        ) : null}
      </dl>

      <p className="text-xs text-ink-faint">
        {`SIREN ${sirenEnClair(c.siren)} · `}
        <a href={`https://annuaire-entreprises.data.gouv.fr/entreprise/${c.siren}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline-offset-2 hover:text-ink hover:underline">
          Fiche officielle
          <ExternalLink className="size-3" />
        </a>
      </p>
    </div>
  );
}

/**
 * « Compléter » — sans ses appels : la planche de charte le monte avec des
 * entreprises inventées, `RegistreDeLaFiche` avec le registre.
 *
 * ⚠️  Pas de bouton `primary` ici : la fiche a déjà le sien (« Convertir en
 *     affaire », « Nouvelle affaire »), et il n'y en a qu'un par écran.
 */
export function VueDuRegistre({
  cible,
  etat,
  termes,
  ajouts,
  surCompleter,
  surTermes,
  surChercher,
  surChoisir,
  surAutre,
  surAjouter,
}: {
  cible: Cible;
  etat: EtatDuRegistre;
  /** Ce que la personne cherche, quand elle cherche autrement que par le nom de la fiche. */
  termes: string;
  /** Ce que « Ajouter à la fiche » écrira pour l'entreprise affichée (« l'effectif », « une note »). Vide : rien à ajouter. */
  ajouts: readonly string[];
  surCompleter: () => void;
  surTermes: (termes: string) => void;
  surChercher: () => void;
  surChoisir: (candidat: Candidat) => void;
  /** « Ce n'est pas elle » : retour au choix, avec le champ de recherche. */
  surAutre: () => void;
  surAjouter: () => void;
}) {
  let contenu: React.ReactNode = null;

  if (etat.phase === "recherche") {
    contenu = (
      <div className="space-y-2.5" aria-hidden="true">
        <div className="h-5 w-1/2 animate-pulse rounded-md bg-surface-2" />
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <div className="h-16 animate-pulse rounded-xl bg-surface-2" />
          <div className="h-16 animate-pulse rounded-xl bg-surface-2" />
        </div>
      </div>
    );
  } else if (etat.phase === "panne") {
    contenu = (
      <div className="flex flex-wrap items-center gap-3">
        <CloudOff className="size-4 shrink-0 text-ink-faint" />
        <p className="min-w-0 flex-1 text-[13px] text-ink-muted">Le registre des entreprises ne répond pas pour l&apos;instant.</p>
        <Button icon={RefreshCw} onClick={surCompleter}>
          Réessayer
        </Button>
      </div>
    );
  } else if (etat.phase === "choix") {
    contenu = (
      <div className="space-y-3">
        {etat.candidats.length > 0 ? (
          <>
            <p className="text-[13px] font-medium text-ink">Laquelle est-ce ?</p>
            <ul className="space-y-1.5">
              {etat.candidats.map((c) => (
                <li key={c.siren}>
                  <button
                    type="button"
                    onClick={() => surChoisir(c)}
                    className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 text-left transition-colors duration-150 hover:border-line-strong hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
                  >
                    <span className="min-w-0 flex-1">
                      {/* Le nom en entier, et la commune AVANT l'activité : sur un téléphone, c'est elle qui départage deux homonymes. */}
                      <span className="block break-words text-[13px] font-medium text-ink">{c.nom || `SIREN ${sirenEnClair(c.siren)}`}</span>
                      <span className="block truncate text-xs text-ink-muted">{[lieu(c), c.activite].filter(Boolean).join(" · ")}</span>
                    </span>
                    {c.cessee ? <span className="shrink-0 rounded-full bg-[var(--color-danger-soft)] px-2 py-0.5 text-xs font-medium text-[var(--color-danger)]">Cessée</span> : null}
                    <ChevronRight className="size-4 shrink-0 text-ink-faint" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-[13px] leading-relaxed text-ink-muted">
            {etat.cherche ? "Le registre ne trouve pas cette entreprise. Essayez son nom exact, ou son SIREN." : cible === "piste" ? "Cette piste ne nomme pas d'entreprise : écrivez son nom, ou son SIREN." : "Écrivez le nom de l'entreprise, ou son SIREN."}
          </p>
        )}
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            surChercher();
          }}
        >
          <input value={termes} onChange={(e) => surTermes(e.target.value)} placeholder="Nom de l'entreprise ou SIREN" aria-label="Nom de l'entreprise ou SIREN" className={`${CLASSE_CHAMP} min-w-0 flex-1 basis-48`} />
          <Button type="submit" icon={Search} disabled={termes.trim().length < TERMES_MIN}>
            Chercher
          </Button>
        </form>
      </div>
    );
  } else if (etat.phase === "fiche") {
    contenu = (
      <div className="animate-fade space-y-4">
        <FicheDuRegistre c={etat.candidat} />
        <div className="flex flex-wrap items-center gap-2">
          {ajouts.length > 0 ? (
            <Button icon={Check} onClick={surAjouter} disabled={etat.envoi}>
              {etat.envoi ? "Ajout…" : "Ajouter à la fiche"}
            </Button>
          ) : null}
          <Button variant="ghost" onClick={surAutre} disabled={etat.envoi}>
            Ce n&apos;est pas elle
          </Button>
        </div>
        {/* Ce qui sera écrit, dit AVANT le clic : rien d'autre ne bouge sur la fiche. */}
        <p className="text-xs leading-relaxed text-ink-faint">
          {etat.parSiren ? "Retrouvée par le SIREN de vos notes. " : ""}
          {ajouts.length > 0 ? `À ajouter : ${enumeration(ajouts)}.` : "Rien à ajouter : la fiche le dit déjà."}
        </p>
      </div>
    );
  } else if (etat.phase === "fait") {
    const { faits, reserves } = phrasesDeLAjout(etat.ajout);
    contenu = (
      <div className="space-y-4">
        <FicheDuRegistre c={etat.candidat} />
        <div className="animate-fade space-y-1 text-[13px] leading-relaxed">
          {faits.map((phrase) => (
            <p key={phrase} className="flex items-start gap-1.5 text-emerald-700">
              <Check className="mt-0.5 size-4 shrink-0" />
              {phrase}
            </p>
          ))}
          {reserves.map((phrase) => (
            <p key={phrase} className="break-words text-ink-muted">
              {phrase}
            </p>
          ))}
        </div>
      </div>
    );
  }

  return (
    <section className="animate-rise rounded-2xl border border-line bg-surface shadow-xs">
      <div className="flex flex-wrap items-center gap-3.5 px-5 py-4">
        <TuileDegrade degrade="bg-gradient-to-br from-sky-400 to-indigo-600" icone={Landmark} taille="size-10" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-ink">Registre des entreprises</h2>
          <p className="text-[13px] text-ink-muted">Activité, effectif, dirigeant, adresse.</p>
        </div>
        {etat.phase === "repos" ? (
          <Button icon={SearchCheck} onClick={surCompleter}>
            Compléter
          </Button>
        ) : null}
      </div>
      {contenu ? <div className="border-t border-line px-5 py-4">{contenu}</div> : null}
    </section>
  );
}

/**
 * « Compléter », branché sur la fiche d'une piste ou d'une entreprise.
 *
 * Rien n'est demandé au registre tant que la personne n'a pas cliqué : ouvrir
 * une fiche n'envoie le nom de personne nulle part.
 */
export function RegistreDeLaFiche({
  cible,
  nom,
  doc,
  avecAdresse,
}: {
  cible: Cible;
  /** Le nom de la fiche chez Frappe. */
  nom: string;
  doc: Record<string, unknown>;
  /** Le site porte les champs d'adresse des pistes. */
  avecAdresse: boolean;
}) {
  const [etat, setEtat] = useState<EtatDuRegistre>({ phase: "repos" });
  const [termes, setTermes] = useState("");
  /** Les entreprises du dernier choix : « Ce n'est pas elle » y ramène. */
  const [proposes, setProposes] = useState<Candidat[]>([]);
  // Une réponse en retard ne remplace pas la recherche lancée après elle.
  const tour = useRef(0);
  const dernier = useRef<() => void>(() => undefined);

  async function parNom(q: string, codePostal: string, moi: number) {
    let recherche = await chercherAuRegistre(q, codePostal);
    // Le code postal de la piste n'est pas toujours celui d'un établissement : sans résultat, on cherche sans lui.
    if ("candidats" in recherche && recherche.candidats.length === 0 && codePostal) recherche = await chercherAuRegistre(q);
    if (moi !== tour.current) return;
    if ("panne" in recherche) return setEtat({ phase: "panne" });
    setProposes(recherche.candidats);
    if (recherche.candidats.length === 1) setEtat({ phase: "fiche", candidat: recherche.candidats[0], parSiren: false });
    else setEtat({ phase: "choix", candidats: recherche.candidats, cherche: true });
  }

  async function completer() {
    const moi = (tour.current += 1);
    dernier.current = () => void completer();
    setEtat({ phase: "recherche" });
    const { q, codePostal } = termesDeLaFiche(cible, doc);
    setTermes(q);

    // D'abord le SIREN qu'une note donne déjà : avec lui, pas d'homonyme.
    const siren = cible === "piste" ? await sirenConnu(nom) : "";
    if (siren) {
      const recherche = await chercherAuRegistre(siren);
      if (moi !== tour.current) return;
      if ("candidats" in recherche && recherche.candidats.length === 1) {
        setProposes(recherche.candidats);
        return setEtat({ phase: "fiche", candidat: recherche.candidats[0], parSiren: true });
      }
    }
    if (moi !== tour.current) return;
    if (!q) return setEtat({ phase: "choix", candidats: [], cherche: false });
    await parNom(q, codePostal, moi);
  }

  function chercher() {
    const q = termes.trim();
    if (q.length < TERMES_MIN) return;
    const moi = (tour.current += 1);
    dernier.current = chercher;
    setEtat({ phase: "recherche" });
    void parNom(q, "", moi);
  }

  async function ajouter() {
    if (etat.phase !== "fiche" || etat.envoi) return;
    const { candidat } = etat;
    setEtat({ ...etat, envoi: true });
    const jour = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date());
    const ajout = await ajouterALaFiche({ cible, nom, doc, candidat, avecAdresse, jour });
    setEtat({ phase: "fait", candidat, ajout });
    // La fiche et ses notes relisent ce qu'elles affichent.
    signalerDonneesModifiees();
  }

  const affiche = etat.phase === "fiche" ? etat.candidat : null;
  return (
    <VueDuRegistre
      cible={cible}
      etat={etat}
      termes={termes}
      ajouts={affiche ? aAjouter(cible, doc, affiche, avecAdresse) : []}
      surCompleter={() => (etat.phase === "panne" ? dernier.current() : void completer())}
      surTermes={setTermes}
      surChercher={chercher}
      surChoisir={(candidat) => setEtat({ phase: "fiche", candidat, parSiren: false })}
      surAutre={() => setEtat({ phase: "choix", candidats: proposes, cherche: true })}
      surAjouter={() => void ajouter()}
    />
  );
}
