"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Factory, Info, Layers, PackageSearch, RefreshCw, ShoppingCart, Truck } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Section } from "@/components/erp/section";
import { StatRow, StatTile } from "@/components/erp/stat-tile";
import { SkeletonStats, SkeletonTable } from "@/components/erp/skeleton";
import { Button } from "@/components/erp/button";
import { LinkField } from "@/components/erp/link-field";
import { CLASSE_LIEN_BOUTON } from "@/components/ia/connecteurs-kit";
import { verifierPermission } from "@/lib/erp/api";
import { nombreLisible } from "@/lib/erp/fabrication";
import { quantiteAvecUnite } from "@/lib/erp/lexique";
import {
  calculerBesoins,
  chargeDesPostes,
  commandesFournisseur,
  lundiDe,
  numeroDeSemaine,
  ordreDepuisDocument,
  placerOrdre,
  posteDepuisDocument,
  type ChargePoste,
  type NomenclatureCbn,
  type PropositionDAchat,
  type PropositionDeFabrication,
  type ResultatCbn,
} from "@/lib/erp/gpao";
import { chargerAtelier, chargerBesoins, creerCommandeFournisseur, entrepotsParDefaut, lancerProposition } from "@/lib/erp/gpao-api";
import { cleDeProposition, regroupements, type Regroupement } from "@/lib/erp/leviers-usinage";

/**
 * Le calcul des besoins (CBN) — des commandes clients à ce qu'il faut
 * fabriquer et acheter, et pour quand.
 *
 * Deux listes, un geste chacune : « Lancer » crée et valide l'ordre de
 * fabrication (rattaché à la commande qu'il sert) ; « Créer la commande »
 * prépare une commande fournisseur EN BROUILLON, à relire avant envoi — les
 * prix et conditions sont l'affaire de la personne qui achète.
 *
 * Les règles du calcul sont DITES en bas de page (`lib/erp/gpao.ts`) : un
 * calcul dont on ne sait pas d'où il sort ses chiffres ne se croit pas.
 */

type Onglet = "fabriquer" | "acheter";

function aujourdhuiIci(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * « aujourd'hui » pour une date passée ou du jour — « Commander le 17 oct. »
 * tombait un samedi et se lisait comme une erreur (audit du 17/10/2026) —,
 * sinon « le 24 oct. ».
 */
function quand(jour: string | null): string {
  if (!jour) return "—";
  return jour <= aujourdhuiIci() ? "aujourd'hui" : `le ${jourCourt(jour)}`;
}

function jourCourt(jour: string | null): string {
  if (!jour) return "—";
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${jour}T00:00:00Z`));
}

type Etat = { ton: "ok" | "erreur" | "attente"; texte: string; lien?: string };

export function CalculDesBesoins() {
  const aujourdhui = useMemo(() => aujourdhuiIci(), []);
  const [lu, setLu] = useState<{
    version: number;
    resultat: ResultatCbn;
    sansStock: boolean;
    tronque: boolean;
    nomenclatures: Map<string, NomenclatureCbn>;
    /** La charge actuelle des postes, pour dire ce que chaque lancement y ajoute ; `null` si illisible. */
    charge: ChargePoste[] | null;
  } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [onglet, setOnglet] = useState<Onglet>("fabriquer");
  const [etats, setEtats] = useState<Record<string, Etat>>({});
  const [droits, setDroits] = useState({ lancer: false, acheter: false });
  // Recalculer = changer de version ; le calcul est « en cours » tant que le
  // dernier résultat n'est pas celui de la version demandée.
  const [version, setVersion] = useState(0);
  const calculEnCours = lu?.version !== version && erreur === null;

  useEffect(() => {
    let annule = false;
    Promise.all([chargerBesoins(), chargerAtelier().catch(() => null)])
      .then(([d, atelier]) => {
        if (annule) return;
        let charge: ChargePoste[] | null = null;
        if (atelier) {
          const postes = atelier.postes.map(posteDepuisDocument);
          const parNom = new Map(postes.map((p) => [p.nom, p]));
          const placements = atelier.ordres.map((o) => placerOrdre(ordreDepuisDocument(o, atelier.reglages.get(String(o.bom_no ?? ""))), parNom, aujourdhui));
          charge = chargeDesPostes(placements, postes, aujourdhui, 10);
        }
        setLu({
          version,
          sansStock: d.disponibilites === null,
          tronque: d.tronque,
          nomenclatures: d.nomenclatures,
          charge,
          resultat: calculerBesoins({ ...d, disponibilites: d.disponibilites ?? new Map(), aujourdhui }),
        });
        setEtats({});
        setErreur(null);
      })
      .catch((e: unknown) => {
        if (!annule) setErreur(e instanceof Error ? e.message : "Calcul impossible.");
      });
    return () => {
      annule = true;
    };
  }, [version, aujourdhui]);

  useEffect(() => {
    void Promise.all([
      verifierPermission("Work Order", "submit").catch(() => false),
      verifierPermission("Purchase Order", "create").catch(() => false),
    ]).then(([lancer, acheter]) => setDroits({ lancer, acheter }));
  }, []);

  const resultat = lu?.resultat ?? null;
  const sansStock = lu?.sansStock ?? false;
  const tronque = lu?.tronque ?? false;
  const calculer = () => {
    setErreur(null);
    setVersion((v) => v + 1);
  };

  const poser = (cle: string, e: Etat) => setEtats((x) => ({ ...x, [cle]: e }));

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader
        title="Calcul des besoins"
        description="Ce qu'il faut fabriquer et acheter pour servir vos commandes clients à temps."
        action={
          <span className="flex gap-2">
            <Link href="/erp/atelier" className={CLASSE_LIEN_BOUTON}>
              Pilotage
            </Link>
            <Button icon={RefreshCw} onClick={calculer} disabled={calculEnCours}>
              {calculEnCours ? "Calcul…" : "Recalculer"}
            </Button>
          </span>
        }
      />

      {erreur ? (
        <Section>
          <EmptyState icon={AlertTriangle} title="Calcul impossible" description={erreur} />
        </Section>
      ) : !resultat ? (
        <>
          <SkeletonStats />
          <Section flush>
            <SkeletonTable rows={6} />
          </Section>
        </>
      ) : (
        <>
          <StatRow>
            <StatTile
              label="Lignes à servir"
              value={String(resultat.lignesAServir)}
              hint={`${resultat.lignesCouvertes} déjà couvertes`}
              icon={Truck}
              tone={resultat.lignesAServir > 0 && resultat.lignesCouvertes === resultat.lignesAServir ? "ok" : "neutral"}
            />
            <StatTile label="À fabriquer" value={String(resultat.aFabriquer.length)} hint="ordres proposés" icon={Factory} />
            <StatTile label="À acheter" value={String(resultat.aAcheter.length)} hint="articles" icon={ShoppingCart} />
            <StatTile
              label="Déjà en retard"
              value={String(resultat.aFabriquer.filter((p) => p.enRetard).length + resultat.aAcheter.filter((a) => a.enRetard).length)}
              hint="à lancer ou commander aujourd'hui"
              icon={AlertTriangle}
              tone={resultat.aFabriquer.some((p) => p.enRetard) || resultat.aAcheter.some((a) => a.enRetard) ? "danger" : "ok"}
            />
          </StatRow>

          {sansStock ? (
            <Avis ton="warn">
              Votre rôle ne permet pas de lire le stock : le calcul suppose un stock vide, et propose donc tout ce que les commandes demandent.
            </Avis>
          ) : null}
          {tronque ? <Avis ton="warn">Plus de 300 commandes à livrer : seules les 300 plus proches sont calculées.</Avis> : null}
          {resultat.alertes.map((a) => (
            <Avis key={a} ton="info">
              {a}
            </Avis>
          ))}

          <Section flush delay={1}>
            <div role="tablist" aria-label="Liste" className="flex flex-wrap gap-1.5 border-b border-line px-4 py-3 sm:px-5">
              {(
                [
                  ["fabriquer", `À fabriquer (${resultat.aFabriquer.length})`],
                  ["acheter", `À acheter (${resultat.aAcheter.length})`],
                ] as const
              ).map(([cle, libelle]) => (
                <button
                  key={cle}
                  type="button"
                  role="tab"
                  aria-selected={onglet === cle}
                  onClick={() => setOnglet(cle)}
                  className={`rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors ${
                    onglet === cle ? "bg-accent text-white" : "text-ink-muted hover:bg-surface-2 hover:text-ink"
                  }`}
                >
                  {libelle}
                </button>
              ))}
            </div>
            {onglet === "fabriquer" ? (
              <AFabriquer
                propositions={resultat.aFabriquer}
                achats={resultat.aAcheter}
                nomenclatures={lu?.nomenclatures ?? new Map()}
                charge={lu?.charge ?? null}
                etats={etats}
                poser={poser}
                peutLancer={droits.lancer}
              />
            ) : (
              <AAcheter achats={resultat.aAcheter} etats={etats} poser={poser} peutAcheter={droits.acheter} aujourdhui={aujourdhui} />
            )}
          </Section>

          <details className="rounded-2xl border border-line bg-surface px-5 py-4 text-[13px] text-ink-muted">
            <summary className="cursor-pointer font-medium text-ink">Comment ce calcul est fait</summary>
            <ul className="mt-3 list-disc space-y-1.5 pl-5">
              <li>Les commandes clients validées et pas encore livrées sont servies par date de livraison, la plus proche d&apos;abord.</li>
              <li>
                Disponible = en stock (tous entrepôts) + commandé aux fournisseurs + en fabrication − promis aux fabrications lancées − stock de
                sécurité de l&apos;article.
              </li>
              <li>Un article qui a une nomenclature par défaut se fabrique ; ses composants sont calculés au niveau suivant, jusqu&apos;à la matière.</li>
              <li>On propose exactement ce qui manque, arrondi au minimum de commande de l&apos;article.</li>
              <li>
                Date de lancement = date de besoin − temps de la gamme (7 h par jour). Date de commande = date de besoin − délai d&apos;achat de
                l&apos;article. Si elle est passée : aujourd&apos;hui, et c&apos;est marqué en retard.
              </li>
            </ul>
          </details>
        </>
      )}
    </div>
  );
}

function Avis({ ton, children }: { ton: "warn" | "info"; children: React.ReactNode }) {
  return (
    <p
      className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-[13px] ${
        ton === "warn" ? "border-amber-500/30 bg-amber-500/10 text-[var(--color-warn)]" : "border-line bg-surface text-ink-muted"
      }`}
    >
      <Info className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

function EtatDeLigne({ etat }: { etat: Etat | undefined }) {
  if (!etat) return null;
  const teinte = etat.ton === "ok" ? "text-[var(--color-ok)]" : etat.ton === "erreur" ? "text-[var(--color-danger)]" : "text-ink-muted";
  return (
    <span className={`block text-[12px] ${teinte}`}>
      {etat.lien ? (
        <Link href={etat.lien} className="underline underline-offset-2">
          {etat.texte}
        </Link>
      ) : (
        etat.texte
      )}
    </span>
  );
}

const cleDe = cleDeProposition;

/**
 * Ce qu'un lancement ajoute à chaque poste, la semaine où il démarre — et le
 * taux de charge qui en résulte. « Tout lancer » sans le voir, c'était
 * découvrir la surcharge après coup dans le pilotage (audit du 17/10/2026).
 */
function chargeAjoutee(
  p: PropositionDeFabrication,
  n: NomenclatureCbn | undefined,
  charge: ChargePoste[] | null,
): { poste: string; heures: number; numero: number; avant: number | null; apres: number | null }[] {
  if (!n?.operations?.length) return [];
  const parPoste = new Map<string, number>();
  for (const o of n.operations) {
    if (!o.poste) continue;
    const minutes = o.fixe ? o.minutes : (o.minutes / (n.quantite || 1)) * p.quantite;
    parPoste.set(o.poste, (parPoste.get(o.poste) ?? 0) + minutes / 60);
  }
  const lundi = lundiDe(p.lancerLe);
  return [...parPoste].map(([poste, heures]) => {
    const semaine = charge?.find((c) => c.poste === poste)?.semaines.find((s) => s.lundi === lundi);
    const cap = semaine?.capacite ?? 0;
    return {
      poste,
      heures,
      numero: numeroDeSemaine(lundi),
      avant: semaine && cap > 0 ? semaine.charge / cap : null,
      apres: semaine && cap > 0 ? (semaine.charge + heures) / cap : null,
    };
  });
}

function AFabriquer({
  propositions: brutes,
  achats,
  nomenclatures,
  charge,
  etats,
  poser,
  peutLancer,
}: {
  propositions: PropositionDeFabrication[];
  achats: PropositionDAchat[];
  nomenclatures: Map<string, NomenclatureCbn>;
  charge: ChargePoste[] | null;
  etats: Record<string, Etat>;
  poser: (cle: string, e: Etat) => void;
  peutLancer: boolean;
}) {
  const [tout, setTout] = useState(false);
  // Les regroupements ACCEPTÉS : la série remplace ses lancements dans la liste.
  const [acceptes, setAcceptes] = useState<Set<string>>(new Set());
  const idDe = (r: Regroupement) => r.cles.join("|");
  const proposes = regroupements(brutes, nomenclatures);
  const absorbees = new Set(proposes.filter((r) => acceptes.has(idDe(r))).flatMap((r) => r.cles));
  const propositions = [
    ...brutes.filter((p) => !absorbees.has(cleDe(p))),
    ...proposes.filter((r) => acceptes.has(idDe(r))).map((r) => r.proposition),
  ].sort((a, b) => a.lancerLe.localeCompare(b.lancerLe) || b.niveau - a.niveau);
  const aRegrouper = proposes.filter((r) => !acceptes.has(idDe(r)));
  const achatsParArticle = new Map(achats.map((a) => [a.article, a]));

  if (propositions.length === 0) {
    return (
      <div className="p-5">
        <EmptyState icon={CheckCircle2} title="Rien à fabriquer" description="Le stock et les fabrications en cours couvrent toutes vos commandes clients." />
      </div>
    );
  }

  const lancer = async (p: PropositionDeFabrication) => {
    const cle = cleDe(p);
    if (etats[cle]?.ton === "ok" || etats[cle]?.ton === "attente") return;
    poser(cle, { ton: "attente", texte: "Lancement…" });
    try {
      const entrepots = await entrepotsParDefaut();
      const r = await lancerProposition(p, entrepots);
      const lien = `/erp/ordres-fabrication/${encodeURIComponent(r.ordre)}`;
      poser(cle, r.lance ? { ton: "ok", texte: `${r.ordre} lancé`, lien } : { ton: "erreur", texte: `${r.ordre} créé en brouillon : ${r.motif}`, lien });
    } catch (e) {
      poser(cle, { ton: "erreur", texte: e instanceof Error ? e.message : "Lancement refusé." });
    }
  };

  // Les sous-ensembles d'abord : la liste est déjà triée par date de lancement.
  const lancerTout = async () => {
    setTout(true);
    for (const p of propositions) await lancer(p);
    setTout(false);
  };

  return (
    <div>
      {aRegrouper.length > 0 ? (
        <ul className="space-y-2 border-b border-line px-4 py-3 sm:px-5">
          {aRegrouper.map((r) => (
            <li key={idDe(r)} className="flex flex-wrap items-center gap-3 rounded-xl border border-sky-500/30 bg-sky-500/5 px-3 py-2.5 text-[13px]">
              <Layers className="size-4 shrink-0 text-sky-600 dark:text-sky-400" />
              <span className="min-w-0 flex-1 text-ink">
                <strong>{r.designation}</strong> est demandé {r.cles.length} fois en peu de jours : une seule série de{" "}
                <strong className="tabular-nums">{nombreLisible(r.quantite)}</strong> pièces lancée {quand(r.lancerLe)} économise{" "}
                <strong>
                  {r.reglagesEconomises} réglage{r.reglagesEconomises > 1 ? "s" : ""} ({dureeCourte(r.minutesEconomisees)})
                </strong>
                .
              </span>
              <Button icon={Layers} onClick={() => setAcceptes((x) => new Set(x).add(idDe(r)))}>
                Regrouper
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <p className="text-[13px] text-ink-muted">Triés par date de lancement. Un ordre lancé est rattaché à la commande qu&apos;il sert, s&apos;il n&apos;en sert qu&apos;une.</p>
        {peutLancer ? (
          <Button variant="primary" icon={Factory} onClick={() => void lancerTout()} disabled={tout}>
            {tout ? "Lancement…" : "Tout lancer"}
          </Button>
        ) : (
          <span className="text-[12px] text-ink-faint">Votre rôle ne permet pas de lancer une fabrication.</span>
        )}
      </div>
      <ul className="divide-y divide-line border-t border-line">
        {propositions.map((p) => {
          const cle = cleDe(p);
          const fait = etats[cle]?.ton === "ok";
          return (
            <li key={cle} className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-5 ${fait ? "opacity-60" : ""}`}>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-[13px] font-medium text-ink">
                  {p.niveau > 0 ? <span className="rounded bg-surface-2 px-1.5 text-[10px] font-semibold uppercase text-ink-muted">Sous-ensemble</span> : null}
                  <span className="truncate">{p.designation}</span>
                  <span className="shrink-0 tabular-nums text-ink-muted">× {nombreLisible(p.quantite)}</span>
                </span>
                <span className="block truncate text-[12px] text-ink-muted">
                  {p.pourLesCommandes.length > 0
                    ? p.pourLesCommandes.map((c) => `${c.client || c.commande} (${nombreLisible(c.quantite)})`).join(" · ")
                    : "pour un ordre parent"}
                </span>
                <ChargeEtMatiere p={p} n={nomenclatures.get(p.nomenclature)} charge={charge} achats={achatsParArticle} />
                <EtatDeLigne etat={etats[cle]} />
              </span>
              <span className="text-[12px] text-ink-muted">
                Lancer <strong className={p.enRetard ? "text-[var(--color-danger)]" : "text-ink"}>{quand(p.lancerLe)}</strong>
                {" · "}prêt pour le <strong className="text-ink">{jourCourt(p.pour)}</strong>
              </span>
              {peutLancer && !fait ? (
                <Button icon={Factory} onClick={() => void lancer(p)} disabled={etats[cle]?.ton === "attente" || tout}>
                  Lancer
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function dureeCourte(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, "0")}`;
}

/** Sous un lancement : les heures qu'il ajoute à chaque poste, et la matière à commander d'abord. */
function ChargeEtMatiere({
  p,
  n,
  charge,
  achats,
}: {
  p: PropositionDeFabrication;
  n: NomenclatureCbn | undefined;
  charge: ChargePoste[] | null;
  achats: Map<string, PropositionDAchat>;
}) {
  const ajout = chargeAjoutee(p, n, charge);
  const manquantes = (n?.composants ?? []).map((c) => achats.get(c.article)).filter((a): a is PropositionDAchat => Boolean(a));
  if (ajout.length === 0 && manquantes.length === 0) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
      {ajout.map((a) => (
        <span
          key={a.poste}
          className={a.apres !== null && a.apres > 1 ? "font-medium text-[var(--color-danger)]" : a.apres !== null && a.apres >= 0.85 ? "text-[var(--color-warn)]" : "text-ink-muted"}
        >
          +{nombreLisible(Math.round(a.heures * 10) / 10)} h {a.poste}
          {a.apres !== null ? ` (S${a.numero} : ${Math.round((a.avant ?? 0) * 100)} → ${Math.round(a.apres * 100)} %)` : ""}
        </span>
      ))}
      {manquantes.length > 0 ? (
        <span className="text-[var(--color-warn)]">
          Matière à commander : {manquantes.map((m) => `${m.designation} (${quand(m.commanderLe)})`).join(", ")}
        </span>
      ) : (
        <span className="text-[var(--color-ok)]">Matière disponible</span>
      )}
    </span>
  );
}

function AAcheter({
  achats,
  etats,
  poser,
  peutAcheter,
  aujourdhui,
}: {
  achats: PropositionDAchat[];
  etats: Record<string, Etat>;
  poser: (cle: string, e: Etat) => void;
  peutAcheter: boolean;
  aujourdhui: string;
}) {
  const [choisis, setChoisis] = useState<Map<string, string>>(new Map());

  if (achats.length === 0) {
    return (
      <div className="p-5">
        <EmptyState icon={PackageSearch} title="Rien à acheter" description="Le stock et les commandes fournisseur déjà passées couvrent toute la matière." />
      </div>
    );
  }

  const groupes = commandesFournisseur(achats, choisis);
  const sansFournisseur = achats.filter((a) => !a.fournisseur && !choisis.get(a.article));

  const commander = async (fournisseur: string, lignes: PropositionDAchat[]) => {
    const cle = `a:${fournisseur}`;
    poser(cle, { ton: "attente", texte: "Création…" });
    try {
      const { matiere } = await entrepotsParDefaut();
      const nom = await creerCommandeFournisseur(fournisseur, lignes, matiere, aujourdhui);
      poser(cle, { ton: "ok", texte: `${nom} créée en brouillon — relisez les prix, puis envoyez-la`, lien: `/erp/commandes-fournisseur/${encodeURIComponent(nom)}` });
    } catch (e) {
      poser(cle, { ton: "erreur", texte: e instanceof Error ? e.message : "Création refusée." });
    }
  };

  return (
    <div className="divide-y divide-line">
      {groupes.map((g) => {
        const cle = `a:${g.fournisseur}`;
        const fait = etats[cle]?.ton === "ok";
        return (
          <div key={g.fournisseur} className="px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                <span className="text-[13px] font-semibold text-ink">{g.fournisseur}</span>
                <EtatDeLigne etat={etats[cle]} />
              </span>
              {peutAcheter && !fait ? (
                <Button icon={ShoppingCart} onClick={() => void commander(g.fournisseur, g.lignes)} disabled={etats[cle]?.ton === "attente"}>
                  Créer la commande
                </Button>
              ) : null}
            </div>
            <LignesDAchat lignes={g.lignes} />
          </div>
        );
      })}

      {sansFournisseur.length > 0 ? (
        <div className="px-4 py-4 sm:px-5">
          <p className="text-[13px] font-semibold text-ink">Sans fournisseur habituel</p>
          <p className="text-[12px] text-ink-muted">Choisissez-en un : l&apos;article rejoint sa commande ci-dessus.</p>
          <ul className="mt-3 space-y-3">
            {sansFournisseur.map((a) => (
              <li key={a.article} className="grid gap-2 sm:grid-cols-[1fr_280px] sm:items-center">
                <LignesDAchat lignes={[a]} />
                <LinkField
                  doctype="Supplier"
                  valeur={choisis.get(a.article) ?? ""}
                  placeholder="Fournisseur…"
                  onChange={(v) => setChoisis((m) => new Map(m).set(a.article, v))}
                />
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {!peutAcheter ? <p className="px-4 py-3 text-[12px] text-ink-faint sm:px-5">Votre rôle ne permet pas de créer une commande fournisseur : transmettez cette liste à la personne qui achète.</p> : null}
    </div>
  );
}

function LignesDAchat({ lignes }: { lignes: PropositionDAchat[] }) {
  return (
    <ul className="mt-2 space-y-1">
      {lignes.map((a) => (
        <li key={a.article} className="flex flex-wrap items-baseline gap-x-3 text-[13px]">
          <span className="min-w-0 flex-1 truncate text-ink">
            {a.designation} <span className="tabular-nums text-ink-muted">{quantiteAvecUnite(nombreLisible(a.quantite), a.unite)}</span>
            {a.quantite > a.manque + 1e-9 ? <span className="text-[11px] text-ink-faint"> (manque {nombreLisible(a.manque)}, minimum de commande)</span> : null}
          </span>
          <span className="text-[12px] text-ink-muted">
            Commander <strong className={a.enRetard ? "text-[var(--color-danger)]" : "text-ink"}>{quand(a.commanderLe)}</strong> · pour le {jourCourt(a.pour)}
          </span>
        </li>
      ))}
    </ul>
  );
}
