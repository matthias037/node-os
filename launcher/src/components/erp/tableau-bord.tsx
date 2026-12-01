"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, Car, CheckCircle2, Clock, Factory, FileText, KeyRound, Package, ShieldCheck, Sparkles, Truck, Wallet, type LucideIcon } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { Section } from "@/components/erp/section";
import { StatRow, StatTile } from "@/components/erp/stat-tile";
import { StatusPill } from "@/components/erp/status-pill";
import { SkeletonStats, SkeletonTable } from "@/components/erp/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { formaterEuros } from "@/components/erp/line-items";
import { formaterDate } from "@/components/erp/liste-view";
import { CLASSE_LIEN_BOUTON, TuileDegrade } from "@/components/ia/connecteurs-kit";
import { RESSOURCES_ERP } from "@/config/erp";
import { METIER_PAR_DEFAUT, aDesDossiers, metierDe, type TuileId } from "@/config/metiers";
import { compter, listerDocuments, type DocumentFrappe } from "@/lib/erp/api";
import { TUILES, TUILES_A_CHAMPS_MAISON, lireLesChiffres, type Chiffre, type Chiffres } from "@/lib/metier/chiffres";
import { champsMaisonPrets } from "@/lib/erp/champs-maison";
import { useMetier } from "@/lib/metier/contexte";
import { A_FAIRE, LECTURE_MAX, ranger, tuileAFaire, type DefinitionAFaire, type TuileAFaire } from "@/lib/erp/a-faire";
import { useRecents } from "@/components/erp/recherche";

/**
 * Tableau de bord de l'ERP.
 *
 * ── Ce qu'il montre, et pourquoi si peu ─────────────────────────────────────
 *
 * Quatre chiffres et deux listes. Un tableau de bord d'ERP couvert de
 * graphiques est joli sur une capture d'écran et illisible au quotidien : on
 * n'y trouve pas la seule chose qu'on venait chercher.
 *
 * ── Les quatre chiffres sont ceux du MÉTIER (12/10/2026) ────────────────────
 *
 * Qui me doit de l'argent et qu'est-ce qui est en retard : tout le monde se le
 * demande. Les deux autres dépendent de ce que fait l'entreprise — un atelier
 * regarde ses fabrications, un négociant ce qu'il doit livrer, un cabinet ses
 * devis sans réponse (`config/metiers.ts`). Sans métier réglé, ce sont les
 * quatre d'avant.
 *
 * Sous les chiffres, « À faire » (26/10/2026) : ce qui attend un geste, une
 * tuile par file (factures en retard, devis sans réponse, commandes à livrer…),
 * chacune ouvrant la liste sur son onglet (`lib/erp/a-faire.ts`). Puis les
 * documents repris récemment sur ce poste. Les cartes qui répétaient le menu,
 * pôle par pôle, sont parties : la recherche (Ctrl+K) et le menu rangé y
 * mènent plus vite.
 *
 * Les chiffres eux-mêmes sont lus par `lib/metier/chiffres.ts`.
 */

/** La couleur d'une tuile « à faire » dit son urgence. */
const DEGRADES: Record<DefinitionAFaire["ton"], string> = {
  danger: "bg-gradient-to-br from-rose-500 to-red-600",
  warn: "bg-gradient-to-br from-amber-400 to-orange-500",
  info: "bg-gradient-to-br from-sky-500 to-indigo-500",
  neutre: "bg-gradient-to-br from-slate-400 to-slate-600",
};

const ICONES: Record<TuileId, LucideIcon> = {
  "a-encaisser": Wallet,
  "en-retard": Clock,
  "facture-mois": Wallet,
  articles: Package,
  "devis-en-attente": FileText,
  "commandes-a-livrer": Truck,
  "fabrications-en-cours": Factory,
  "vehicules-sur-parc": Car,
  "attente-accord": ShieldCheck,
  "a-restituer": KeyRound,
};

function valeurDe(chiffre: Chiffre): string {
  return chiffre.genre === "montant" ? formaterEuros(chiffre.valeur) : String(chiffre.valeur);
}

export function TableauBordErp() {
  const router = useRouter();
  const { metier, retires, dirigeant } = useMetier();
  const fiche = metierDe(metier ?? METIER_PAR_DEFAUT);
  // Une chaîne, pas le tableau : l'effet ne doit repartir que si les tuiles changent.
  const cleDesTuiles = fiche.tuiles.join(",");

  const [chiffres, setChiffres] = useState<{ pour: string; lus: Chiffres } | null>(null);
  const [recentes, setRecentes] = useState<DocumentFrappe[] | null>(null);
  const [aFaire, setAFaire] = useState<{ pour: string; tuiles: TuileAFaire[] } | null>(null);
  const documentsRecents = useRecents();
  // Une chaîne : l'effet ne repart que si les écrans retirés changent.
  const cleRetires = retires.join(",");

  // « À faire » (26/10/2026) : une lecture par tuile, en parallèle. Un type
  // que le rôle ne lit pas retire sa tuile, sans erreur.
  useEffect(() => {
    let annule = false;
    const horsMenu = new Set(cleRetires.split(","));
    const defs = A_FAIRE.filter((d) => !horsMenu.has(`erp/${d.slug}`));
    void Promise.allSettled(
      defs.map(async (d) =>
        tuileAFaire(
          d,
          await listerDocuments(d.doctype, {
            champs: d.montant ? [d.montant] : [],
            filtres: { status: ["in", d.etats] },
            limite: LECTURE_MAX,
          }),
        ),
      ),
    ).then((lus) => {
      if (!annule) setAFaire({ pour: cleRetires, tuiles: lus.flatMap((l) => (l.status === "fulfilled" ? [l.value] : [])) });
    });
    return () => {
      annule = true;
    };
  }, [cleRetires]);

  useEffect(() => {
    let annule = false;
    const tuiles = cleDesTuiles.split(",") as TuileId[];
    const aujourdhui = new Date().toISOString().slice(0, 10);

    // Les tuiles de la carrosserie comptent sur un champ maison : on attend
    // qu'il soit posé, sinon la première ouverture afficherait « — ».
    const avantDeLire = tuiles.some((t) => TUILES_A_CHAMPS_MAISON.includes(t)) ? champsMaisonPrets("erp") : Promise.resolve(true);
    void avantDeLire
      .then(() => lireLesChiffres(tuiles, { lister: listerDocuments, compter }, aujourdhui))
      .then((lus) => {
        if (!annule) setChiffres({ pour: cleDesTuiles, lus });
      });

    void listerDocuments("Sales Invoice", {
      champs: ["customer", "posting_date", "status", "grand_total"],
      triPar: "posting_date",
      sens: "desc",
      limite: 5,
    })
      .then((dernieres) => {
        if (!annule) setRecentes(dernieres);
      })
      // Un ERP fraîchement provisionné n'a ni facture ni permission de les lire
      // tant que les rôles ne sont pas posés : la liste est vide, pas en panne.
      .catch(() => {
        if (!annule) setRecentes([]);
      });

    return () => {
      annule = true;
    };
  }, [cleDesTuiles]);

  // Les chiffres d'un autre jeu de tuiles ne sont pas ceux-ci : on attend les bons.
  const lus = chiffres?.pour === cleDesTuiles ? chiffres.lus : null;
  // Rien de lisible du tout : on le dit, plutôt que quatre tirets qui
  // passeraient pour un tableau de bord vide.
  const indisponible = lus !== null && fiche.tuiles.every((id) => !lus[id]);

  const tuilesAFaire = aFaire?.pour === cleRetires ? ranger(aFaire.tuiles) : null;

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader
        title="Tableau de bord"
        description={
          metier === null
            ? "L'essentiel de votre activité : encours client, retards et facturation du mois."
            : `L'essentiel pour votre métier : ${fiche.libelle}.`
        }
        action={
          dirigeant && metier !== null ? (
            <Link href="/settings/metier" className={CLASSE_LIEN_BOUTON}>
              Changer de métier
            </Link>
          ) : undefined
        }
      />

      {/* Le Dirigeant qui n'a rien choisi : l'ERP lui montre tout. Une seule
          carte le lui dit — elle disparaît dès qu'il a choisi, « Autre
          activité » compris. */}
      {dirigeant && metier === null ? (
        <Link
          href="/settings/metier"
          className="animate-rise group flex items-center gap-4 rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-line-strong hover:bg-surface-2"
        >
          <TuileDegrade degrade="bg-gradient-to-br from-violet-500 to-indigo-600" icone={Sparkles} />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-ink">Adaptez l&apos;ERP à votre métier</span>
            <span className="block text-[13px] text-ink-muted">Atelier, bâtiment, négoce, conseil, assurance : il n&apos;affichera que ce qui vous sert.</span>
          </span>
          <span className="hidden shrink-0 items-center gap-1 text-[13px] font-medium text-accent sm:flex">
            Choisir
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </span>
        </Link>
      ) : null}

      {/* La carrosserie (17/10/2026) : son écran de travail n'est pas une
          ressource, il se rejoint d'ici comme du menu. */}
      {aDesDossiers(metier) ? (
        <Link
          href="/erp/carrosserie"
          className="animate-rise group flex items-center gap-4 rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-line-strong hover:bg-surface-2"
        >
          <TuileDegrade degrade="bg-gradient-to-br from-red-500 to-rose-700" icone={Car} />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-ink">Dossiers véhicules</span>
            <span className="block text-[13px] text-ink-muted">
              {metier === "carrosserie" ? "Les véhicules à l'atelier, leur chiffrage, l'assurance et ce qui reste à faire." : "Les carrosseries en fabrication sur châssis, et les véhicules en réparation."}
            </span>
          </span>
          <span className="hidden shrink-0 items-center gap-1 text-[13px] font-medium text-accent sm:flex">
            Ouvrir
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </span>
        </Link>
      ) : null}

      {indisponible ? (
        <Section delay={1}>
          <EmptyState
            icon={AlertTriangle}
            title="Chiffres indisponibles"
            description="Vos indicateurs n'ont pas pu être lus. Cela arrive tant qu'aucune facture n'existe, ou si votre rôle ne donne pas accès à la comptabilité."
          />
        </Section>
      ) : lus === null ? (
        <SkeletonStats />
      ) : (
        <StatRow>
          {fiche.tuiles.map((id) => {
            const chiffre = lus[id];
            return chiffre ? (
              <StatTile key={id} label={TUILES[id].libelle} value={valeurDe(chiffre)} hint={TUILES[id].precision(chiffre)} icon={ICONES[id]} tone={chiffre.ton} />
            ) : (
              // Ce chiffre-là n'a pas pu être lu — le plus souvent, le rôle de
              // la personne ne lui ouvre pas ces documents. Les autres restent.
              <StatTile key={id} label={TUILES[id].libelle} value="—" hint="Non lisible avec votre rôle" icon={ICONES[id]} />
            );
          })}
        </StatRow>
      )}

      {/* Ce qui attend un geste : chaque tuile ouvre la liste sur ses documents. */}
      <Section title="À faire" description="Ce qui attend un geste de votre part." delay={2}>
        {tuilesAFaire === null ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-[76px] animate-pulse rounded-xl bg-surface-2" />
            ))}
          </div>
        ) : tuilesAFaire.aFaire.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-ink-muted">
            <CheckCircle2 className="size-5 text-[var(--color-ok)]" />
            Rien n&apos;attend : tout est à jour.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {tuilesAFaire.aFaire.map((t) => (
              <Link
                key={t.def.id}
                href={t.href}
                className="group flex items-center gap-3 rounded-xl border border-line bg-surface p-3.5 transition-colors hover:border-line-strong hover:bg-surface-2"
              >
                <TuileDegrade degrade={DEGRADES[t.def.ton]} icone={RESSOURCES_ERP.find((r) => r.slug === t.def.slug)?.icone ?? FileText} />
                <span className="min-w-0 flex-1">
                  <span className="block text-xl font-bold leading-tight tabular-nums text-ink">
                    {t.nombre >= LECTURE_MAX ? `${LECTURE_MAX}+` : t.nombre}
                  </span>
                  <span className="block text-[13px] font-medium leading-snug text-ink">{t.libelle}</span>
                  {t.montant !== null && t.montant > 0 ? (
                    <span className="block text-xs tabular-nums text-ink-muted">{formaterEuros(t.montant)}</span>
                  ) : null}
                </span>
                <ArrowRight className="size-4 shrink-0 -translate-x-1 text-ink-faint opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" />
              </Link>
            ))}
          </div>
        )}
      </Section>

      {/* Les documents ouverts récemment sur ce poste : pour y revenir d'un clic. */}
      {documentsRecents.length > 0 ? (
        <Section title="Repris récemment" delay={3}>
          <div className="flex flex-wrap gap-2">
            {documentsRecents.map((d) => (
              <Link
                key={d.href}
                href={d.href}
                className="inline-flex max-w-full items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-[13px] text-ink transition-colors hover:border-line-strong hover:bg-surface-2"
              >
                <Clock className="size-3.5 shrink-0 text-ink-faint" />
                <span className="truncate">{d.titre}</span>
                <span className="hidden shrink-0 text-xs text-ink-faint sm:inline">{d.genre}</span>
              </Link>
            ))}
          </div>
        </Section>
      ) : null}

      <Section
        title="Dernières factures de vente"
        description="Les cinq plus récentes, brouillons compris."
        delay={4}
        flush
      >
        {recentes === null ? (
          <SkeletonTable rows={5} />
        ) : recentes.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={RECEIPT_ICON}
              title="Aucune facture pour le moment"
              description="Vos factures de vente apparaîtront ici dès la première créée."
            />
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {recentes.map((f) => (
              <li key={f.name}>
                <button
                  type="button"
                  onClick={() =>
                    router.push(`/erp/factures-vente/${encodeURIComponent(f.name)}`)
                  }
                  className="flex w-full items-center gap-4 px-5 py-3 text-left transition-colors hover:bg-surface-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-ink">
                      {String(f.customer ?? f.name)}
                    </span>
                    <span className="block text-xs text-ink-muted">
                      {f.name} · {formaterDate(f.posting_date)}
                    </span>
                  </span>
                  <StatusPill status={String(f.status ?? "Draft")} />
                  <span className="shrink-0 text-[13px] font-medium tabular-nums text-ink">
                    {formaterEuros(Number(f.grand_total) || 0)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

    </div>
  );
}

// L'icône des factures, reprise du registre pour que l'état vide du tableau de
// bord et celui de la liste ne divergent pas.
const RECEIPT_ICON =
  RESSOURCES_ERP.find((r) => r.slug === "factures-vente")?.icone ?? Package;
