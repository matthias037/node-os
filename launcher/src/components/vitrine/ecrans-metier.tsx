import type { ReactNode } from "react";
import { Check, FileText, Paperclip, Plus, Recycle, Search } from "lucide-react";
import type { Metier } from "@/config/metiers";
import type { EcranDeMetier, FactureExemple } from "@/config/pages-metiers";
import { TUILES, type Chiffre } from "@/lib/metier/chiffres";
import { CONTROLES_AVANT_LIVRAISON, INFOS_ETAPE, LIBELLES_NATURE, TAUX_DE_DEPART, etapesDe } from "@/lib/erp/carrosserie";
import { QUANTITES_DE_DEVIS } from "@/lib/erp/leviers-usinage";
import { MODELES } from "@/lib/erp/documents";
import { CaptureReelle } from "@/components/vitrine/capture-reelle";
import { ecranDe } from "@/components/vitrine/extraits";
import { Etat, Fenetre, Onglets, Tableau, type Ton } from "@/components/vitrine/ecrans-parcours";

/**
 * Les écrans d'un métier, sur sa page publique (23/10/2026).
 *
 * Demande de Matthias : « une page bien précise et détaillée avec les vrais
 * écrans pour chaque métier ». Un écran ici est l'écran du logiciel RÉGLÉ pour
 * ce métier : ses quatre chiffres de tableau de bord (`metier.tuiles`), le nom
 * de son catalogue et de sa colonne de ligne (`metier.mots`), ses modèles de
 * documents — lus dans `config/metiers.ts`, le catalogue que l'ERP applique.
 *
 * Les libellés, colonnes, états et boutons sont relevés dans le produit
 * (`config/erp.ts`, `lib/erp/etats.ts`, `lib/erp/carrosserie.ts`,
 * `components/erp/gpao/*`) ; les VALEURS sont des données d'exemple, et la
 * légende le dit. Les calculs sont ceux du logiciel : le prix par quantité
 * reprend `chiffrage()`, le devis applique la remise puis la TVA.
 *
 * Composant serveur : aucune animation, rien à hydrater. Une page qui se lit
 * d'un bout à l'autre, pour un moteur comme pour un dirigeant.
 */

const euros = (n: number) =>
  `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ /g, " ")} €`;

const TON_FACTURE: Record<FactureExemple["etat"], Ton> = {
  Payée: "ok",
  "À encaisser": "warn",
  "En retard": "danger",
  Brouillon: "neutre",
};

function Bouton({ children, principal = false }: { children: ReactNode; principal?: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-[11px] font-medium ${
        principal ? "bg-accent text-white" : "border border-line text-ink-muted"
      }`}
    >
      {children}
    </span>
  );
}

function Defile({ children }: { children: ReactNode }) {
  // Un tableau trop large défile DANS son cadre, jamais la page.
  return <div className="overflow-x-auto">{children}</div>;
}

/** Le nom d'un écran de l'ERP dans les mots du métier. */
function motDe(m: Metier, slug: string, defaut: string): string {
  return m.mots?.[slug]?.libelle ?? defaut;
}

// ── Les écrans ──────────────────────────────────────────────────────────────

function TableauDeBord({ m, e }: { m: Metier; e: Extract<EcranDeMetier, { genre: "tableau-de-bord" }> }) {
  return (
    <Fenetre titre="Tableau de bord" libelle={`Le tableau de bord de l'ERP réglé pour « ${m.libelle} » : ${m.tuiles.map((t, i) => `${TUILES[t].libelle} ${e.chiffres[i].valeur}`).join(", ")}, puis les dernières factures de vente.`}>
      <div className="grid grid-cols-2 gap-2.5 p-4">
        {m.tuiles.map((t, i) => {
          const c = e.chiffres[i];
          const chiffre: Chiffre = { genre: "nombre", valeur: c.combien, combien: c.combien, ton: "neutral" };
          return (
            <div key={t} className="rounded-xl border border-line bg-canvas p-3">
              <p className="text-[9.5px] font-semibold uppercase tracking-wider text-ink-faint">{TUILES[t].libelle}</p>
              <p className={`mt-1 text-[17px] font-semibold tabular-nums ${t === "en-retard" ? "text-[var(--color-danger)]" : "text-ink"}`}>{c.valeur}</p>
              <p className="mt-0.5 text-[10.5px] text-ink-faint">{TUILES[t].precision(chiffre)}</p>
            </div>
          );
        })}
      </div>
      <div className="border-t border-line">
        <p className="px-4 pt-3 text-[11.5px] font-semibold text-ink">Dernières factures de vente</p>
        <p className="px-4 text-[10.5px] text-ink-faint">Les cinq plus récentes, brouillons compris.</p>
        <Defile>
          <Tableau
            colonnes={["N°", "Client", "État", "Montant"]}
            droite={[3]}
            lignes={e.factures.map((f) => ({
              cellules: [
                <span key="n" className="font-mono text-[10.5px] text-ink-muted">{f.numero}</span>,
                <span key="c" className="font-medium text-ink">{f.client}</span>,
                <Etat key="e" ton={TON_FACTURE[f.etat]}>{f.etat}</Etat>,
                <span key="m" className="font-semibold text-ink">{f.montant}</span>,
              ],
            }))}
          />
        </Defile>
      </div>
    </Fenetre>
  );
}

function Catalogue({ m, e }: { m: Metier; e: Extract<EcranDeMetier, { genre: "catalogue" }> }) {
  const titre = motDe(m, "articles", "Articles");
  const nouveau = m.mots?.articles?.nouveauLibelle ?? "Nouvel article";
  return (
    <Fenetre titre={titre} libelle={`La liste « ${titre} » de l'ERP : ${e.lignes.map((l) => l.designation).join(", ")}.`}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <span className="text-[11.5px] font-semibold text-ink">{titre}</span>
        <Bouton principal>
          <Plus className="size-3" />
          {nouveau}
        </Bouton>
      </div>
      <Defile>
        <Tableau
          colonnes={["Code", "Désignation", "Famille", "Unité"]}
          lignes={e.lignes.map((l) => ({
            cellules: [
              <span key="c" className="font-mono text-[10.5px] text-ink-muted">{l.code}</span>,
              <span key="d" className="font-medium text-ink">{l.designation}</span>,
              l.famille,
              l.unite,
            ],
          }))}
        />
      </Defile>
    </Fenetre>
  );
}

function Devis({ m, e }: { m: Metier; e: Extract<EcranDeMetier, { genre: "devis" }> }) {
  const colonne = m.mots?.articles?.dansUneLigne ?? "Article";
  const ht = e.lignes.reduce((s, l) => s + l.qte * l.prix * (1 - (l.remise ?? 0) / 100), 0);
  const tva = (ht * e.tva) / 100;
  const taux = String(e.tva).replace(".", ",");
  return (
    <Fenetre titre={`${e.numero} — ${e.client}`} libelle={`Un devis pour ${e.client} : ${e.lignes.map((l) => l.designation).join(", ")} ; total TTC ${euros(ht + tva)}.`}>
      <div className="px-4 py-3">
        <p className="text-[9.5px] font-semibold uppercase tracking-wider text-ink-faint">Lignes du devis</p>
        <Defile>
          <table className="mt-2 w-full min-w-[420px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line text-[9.5px] uppercase tracking-wider text-ink-faint">
                <th className="py-1.5 font-semibold">{colonne}</th>
                <th className="py-1.5 text-right font-semibold">Qté</th>
                <th className="py-1.5 text-right font-semibold">Prix unit.</th>
                <th className="py-1.5 text-right font-semibold">Remise %</th>
              </tr>
            </thead>
            <tbody>
              {e.lignes.map((l) => (
                <tr key={l.designation} className="border-b border-line last:border-0">
                  <td className="py-2 pr-3 text-[11.5px] text-ink">{l.designation}</td>
                  <td className="py-2 text-right text-[11.5px] tabular-nums text-ink-muted">{String(l.qte).replace(".", ",")}</td>
                  <td className="whitespace-nowrap py-2 text-right text-[11.5px] tabular-nums text-ink-muted">{euros(l.prix)}</td>
                  <td className="py-2 text-right text-[11.5px] tabular-nums text-ink-muted">{l.remise ?? 0} %</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Defile>
        <div className="mt-3 flex justify-end">
          <dl className="w-60 space-y-1 text-[11.5px]">
            <div className="flex justify-between gap-4">
              <dt className="text-ink-muted">Total HT</dt>
              <dd className="tabular-nums text-ink">{euros(ht)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-muted">{`TVA ${taux} %`}</dt>
              <dd className="tabular-nums text-ink">{euros(tva)}</dd>
            </div>
            <div className="flex justify-between gap-4 border-t border-line pt-1">
              <dt className="font-semibold text-ink">Total TTC</dt>
              <dd className="font-semibold tabular-nums text-ink">{euros(ht + tva)}</dd>
            </div>
          </dl>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
          <Bouton principal>
            <Check className="size-3" />
            Convertir en facture
          </Bouton>
          <Bouton>Envoyer le devis par e-mail</Bouton>
        </div>
      </div>
    </Fenetre>
  );
}

/** « Prix par quantité » : le calcul de `chiffrage()`, marge par défaut de l'écran (25 %). */
function Chiffrage({ e }: { e: Extract<EcranDeMetier, { genre: "chiffrage" }> }) {
  const marge = 0.25;
  const lignes = QUANTITES_DE_DEVIS.map((q) => {
    const reglage = e.reglage / q;
    const revient = e.matiere + e.usinage + reglage;
    const prix = revient / (1 - marge);
    return { q, reglage, revient, prix, total: prix * q };
  });
  return (
    <Fenetre titre={`Nomenclature — ${e.article}`} libelle={`Le prix par quantité de ${e.article} : de ${euros(lignes[0].prix)} la pièce à l'unité à ${euros(lignes[lignes.length - 1].prix)} par 250, réglage réparti sur la série.`}>
      <div className="px-4 pt-3">
        <p className="text-[12px] font-semibold text-ink">Prix par quantité</p>
        <p className="mt-0.5 text-[10.5px] leading-relaxed text-ink-muted">
          {`Réglage ${euros(e.reglage)} une fois, puis ${euros(e.matiere)} de matière et ${euros(e.usinage)} d'usinage par pièce.`}
        </p>
        <p className="mt-2 inline-flex items-center gap-2 text-[11px] text-ink-muted">
          Marge sur le prix
          <span className="rounded-md border border-line bg-canvas px-2 py-0.5 tabular-nums text-ink">25</span>%
        </p>
      </div>
      <Defile>
        <table className="mt-2 w-full min-w-[460px] border-collapse">
          <thead>
            <tr className="border-y border-line text-right text-[9.5px] uppercase tracking-wider text-ink-faint">
              <th className="px-4 py-2 text-left font-semibold">Quantité</th>
              <th className="px-2 py-2 font-semibold">Réglage / pièce</th>
              <th className="px-2 py-2 font-semibold">Revient / pièce</th>
              <th className="px-2 py-2 font-semibold">Prix / pièce</th>
              <th className="px-2 py-2 font-semibold">Total</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {lignes.map((l) => (
              <tr key={l.q} className="text-right text-[11.5px] tabular-nums">
                <td className="px-4 py-2 text-left font-medium text-ink">{l.q}</td>
                <td className="whitespace-nowrap px-2 py-2 text-ink-muted">{euros(l.reglage)}</td>
                <td className="whitespace-nowrap px-2 py-2 text-ink">{euros(l.revient)}</td>
                <td className="whitespace-nowrap px-2 py-2 font-semibold text-ink">{euros(l.prix)}</td>
                <td className="whitespace-nowrap px-2 py-2 text-ink-muted">{euros(l.total)}</td>
                <td className="px-4 py-1.5">
                  <span className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-[10.5px] text-ink-muted">
                    <FileText className="size-3" />
                    Devis
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Defile>
    </Fenetre>
  );
}

function Gamme({ e }: { e: Extract<EcranDeMetier, { genre: "gamme" }> }) {
  return (
    <Fenetre titre={`Gamme — ${e.nom}`} libelle={`La gamme « ${e.nom} » : ${e.operations.map((o) => `${o.operation} sur ${o.poste}, ${o.minutes} min${o.reglage ? " (réglage)" : ""}`).join(" ; ")}.`}>
      <div className="px-4 pt-3">
        <p className="text-[9.5px] font-semibold uppercase tracking-wider text-ink-faint">Nom de la gamme</p>
        <p className="mt-1 text-[12.5px] font-medium text-ink">{e.nom}</p>
        <p className="mt-3 text-[11.5px] font-semibold text-ink">Opérations, dans l&apos;ordre</p>
      </div>
      <Defile>
        <Tableau
          colonnes={["Opération", "Poste", "Minutes", "Lot", "Réglage"]}
          droite={[2, 3]}
          lignes={e.operations.map((o) => ({
            cellules: [
              <span key="o" className="font-medium text-ink">{o.operation}</span>,
              o.poste,
              String(o.minutes).replace(".", ","),
              String(o.lot),
              o.reglage ? (
                <span key="r" className="inline-grid size-4 place-items-center rounded bg-ink text-canvas">
                  <Check className="size-3" strokeWidth={3} />
                </span>
              ) : (
                <span key="r" className="inline-block size-4 rounded border border-line-strong" />
              ),
            ],
          }))}
        />
      </Defile>
    </Fenetre>
  );
}

function Recette({ m, e }: { m: Metier; e: Extract<EcranDeMetier, { genre: "recette" }> }) {
  const titre = motDe(m, "nomenclatures", "Nomenclatures");
  const produit = m.mots?.nomenclatures?.champs?.item?.libelle ?? "Article à fabriquer";
  const quantite = m.mots?.nomenclatures?.champs?.quantity?.libelle ?? "Quantité produite";
  return (
    <Fenetre titre={titre} libelle={`Une recette : ${e.produit}, pour ${e.quantite} ; ${e.composants.map((c) => `${c.composant} ${c.qte}`).join(", ")}.`}>
      <div className="grid gap-3 px-4 py-3 sm:grid-cols-[1fr_auto]">
        <div>
          <p className="text-[9.5px] font-semibold uppercase tracking-wider text-ink-faint">{produit}</p>
          <p className="mt-1 text-[12.5px] font-medium text-ink">{e.produit}</p>
        </div>
        <div>
          <p className="text-[9.5px] font-semibold uppercase tracking-wider text-ink-faint">{quantite}</p>
          <p className="mt-1 text-[12.5px] font-medium tabular-nums text-ink">{e.quantite}</p>
        </div>
      </div>
      <p className="border-t border-line px-4 pt-3 text-[11.5px] font-semibold text-ink">Composants</p>
      <Defile>
        <Tableau colonnes={["Composant", "Qté"]} droite={[1]} lignes={e.composants.map((c) => ({ cellules: [c.composant, c.qte] }))} />
      </Defile>
    </Fenetre>
  );
}

function Postes({ m, e }: { m: Metier; e: Extract<EcranDeMetier, { genre: "postes" }> }) {
  const titre = motDe(m, "postes-travail", "Postes de travail");
  const nouveau = m.mots?.["postes-travail"]?.nouveauLibelle ?? "Nouveau poste";
  return (
    <Fenetre titre={titre} libelle={`La liste « ${titre} » : ${e.lignes.map((l) => `${l.poste} à ${l.cout} de l'heure`).join(", ")}.`}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <span className="text-[11.5px] font-semibold text-ink">{titre}</span>
        <Bouton principal>
          <Plus className="size-3" />
          {nouveau}
        </Bouton>
      </div>
      <Defile>
        <Tableau
          colonnes={["Poste", "Coût horaire", "En parallèle"]}
          droite={[1, 2]}
          lignes={e.lignes.map((l) => ({ cellules: [<span key="p" className="font-medium text-ink">{l.poste}</span>, l.cout, String(l.parallele)] }))}
        />
      </Defile>
    </Fenetre>
  );
}

const TON_ORDRE = { "Non démarré": "neutre", "En cours": "warn", Terminé: "ok" } as const;

function Ordres({ e }: { e: Extract<EcranDeMetier, { genre: "ordres" }> }) {
  return (
    <Fenetre titre="Ordres de fabrication" libelle={`Les ordres de fabrication : ${e.lignes.map((l) => `${l.article}, ${l.qte} à produire, ${l.etat.toLowerCase()}`).join(" ; ")}.`}>
      <Defile>
        <Tableau
          colonnes={["N°", "Article", "Qté", "Début prévu", "État", "Produit"]}
          droite={[2, 5]}
          lignes={e.lignes.map((l) => ({
            cellules: [
              <span key="n" className="font-mono text-[10.5px] text-ink-muted">{l.numero}</span>,
              <span key="a" className="font-medium text-ink">{l.article}</span>,
              String(l.qte),
              l.debut,
              <Etat key="e" ton={TON_ORDRE[l.etat]}>{l.etat}</Etat>,
              String(l.produit),
            ],
          }))}
        />
      </Defile>
    </Fenetre>
  );
}

const TON_COMMANDE = { "À livrer et facturer": "warn", "À facturer": "warn", Terminé: "ok" } as const;

function Commandes({ e }: { e: Extract<EcranDeMetier, { genre: "commandes" }> }) {
  return (
    <Fenetre titre="Commandes" libelle={`Les commandes clients : ${e.lignes.map((l) => `${l.client}, livraison le ${l.livraison}, ${l.etat.toLowerCase()}`).join(" ; ")}.`}>
      <Defile>
        <Tableau
          colonnes={["N°", "Client", "Livraison", "État", "Montant"]}
          droite={[4]}
          lignes={e.lignes.map((l) => ({
            cellules: [
              <span key="n" className="font-mono text-[10.5px] text-ink-muted">{l.numero}</span>,
              <span key="c" className="font-medium text-ink">{l.client}</span>,
              l.livraison,
              <Etat key="e" ton={TON_COMMANDE[l.etat]}>{l.etat}</Etat>,
              <span key="m" className="font-semibold text-ink">{l.montant}</span>,
            ],
          }))}
        />
      </Defile>
      <div className="flex flex-wrap gap-2 border-t border-line px-4 py-3">
        <Bouton principal>Créer le bon de livraison</Bouton>
        <Bouton>Créer la facture</Bouton>
      </div>
    </Fenetre>
  );
}

function Tracabilite({ e }: { e: Extract<EcranDeMetier, { genre: "tracabilite" }> }) {
  const colonne = (titre: string, sous: string, lignes: { quoi: string; date: string; qte: string }[]) => (
    <div className="min-w-0 rounded-xl border border-line bg-canvas p-3">
      <p className="text-[11.5px] font-semibold text-ink">{titre}</p>
      <p className="text-[10.5px] text-ink-faint">{sous}</p>
      <ul className="mt-2 space-y-1.5">
        {lignes.map((l) => (
          <li key={l.quoi} className="flex items-baseline justify-between gap-3 text-[11px]">
            <span className="min-w-0 text-ink">
              {l.quoi}
              <span className="block text-[10px] text-ink-faint">{l.date}</span>
            </span>
            <span className="shrink-0 tabular-nums text-ink-muted">{l.qte}</span>
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <Fenetre titre="Traçabilité" libelle={`La traçabilité de ${e.numero} (${e.article}) : d'où il vient, où il est allé, et ${e.enStock} encore en stock.`}>
      <div className="px-4 py-3">
        <div className="flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-[11.5px]">
          <Search className="size-3.5 text-ink-faint" />
          <span className="font-mono text-ink">{e.numero}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-[11px] text-ink-muted">
            Article <span className="ml-1 font-medium text-ink">{e.article}</span>
          </p>
          <p className="text-[11px] text-ink-muted">
            Encore en stock <span className="ml-1 font-semibold tabular-nums text-ink">{e.enStock}</span>
          </p>
        </div>
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
          {colonne("D'où il vient", "Ses entrées en stock.", e.entrees)}
          {colonne("Où il est allé", "Ses sorties : clients, fabrications.", e.sorties)}
        </div>
      </div>
    </Fenetre>
  );
}

function Documents({ m, e }: { m: Metier; e: Extract<EcranDeMetier, { genre: "documents" }> }) {
  const modeles = (m.industrie?.modeles ?? [])
    .map((id) => MODELES.find((x) => x.id === id)?.libelle)
    .filter((x): x is string => Boolean(x));
  return (
    <Fenetre titre="Documents" libelle={`Les documents joints : ${e.fichiers.map((f) => `${f.nom} (${f.categorie})`).join(", ")}.`}>
      <ul className="divide-y divide-line">
        {e.fichiers.map((f) => (
          <li key={f.nom} className="flex items-center gap-3 px-4 py-2.5">
            <Paperclip className="size-3.5 shrink-0 text-ink-faint" />
            <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink">{f.nom}</span>
            <span className="shrink-0 rounded-full border border-line bg-canvas px-2 py-0.5 text-[10px] text-ink-muted">{f.categorie}</span>
          </li>
        ))}
      </ul>
      {modeles.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
          {modeles.slice(0, 3).map((x) => (
            <span key={x} className="rounded-full border border-line px-2.5 py-1 text-[10.5px] text-ink-muted">
              {x}
            </span>
          ))}
          <Bouton principal>
            <FileText className="size-3" />
            Créer le PDF
          </Bouton>
        </div>
      ) : null}
    </Fenetre>
  );
}

function Affaires({ e }: { e: Extract<EcranDeMetier, { genre: "affaires" }> }) {
  return (
    <Fenetre titre="Affaires" libelle={`Le tableau des affaires du CRM, en colonnes : ${e.colonnes.map((c) => `${c.etat} (${c.cartes.map((x) => x.entreprise).join(", ")})`).join(" ; ")}.`}>
      <Defile>
        <div className="grid min-w-[560px] grid-cols-4 gap-2.5 p-3">
          {e.colonnes.map((c) => (
            <div key={c.etat} className="min-w-0 rounded-xl bg-surface-2 p-2">
              <p className="px-1 text-[10.5px] font-semibold text-ink">
                {c.etat} <span className="font-normal text-ink-faint">{c.cartes.length}</span>
              </p>
              <ul className="mt-2 space-y-2">
                {c.cartes.map((x) => (
                  <li key={x.entreprise} className="rounded-lg border border-line bg-surface p-2">
                    <p className="truncate text-[11px] font-medium text-ink">{x.entreprise}</p>
                    <p className="mt-0.5 truncate text-[10px] text-ink-faint">{x.etape}</p>
                    <p className="mt-1 text-[11px] font-semibold tabular-nums text-ink">{x.montant}</p>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Defile>
    </Fenetre>
  );
}

function Dossiers({ e }: { e: Extract<EcranDeMetier, { genre: "dossiers" }> }) {
  const etapes = etapesDe(e.nature);
  return (
    <Fenetre
      titre="Dossiers véhicules"
      libelle={`Les dossiers ${e.nature === "fabrication" ? "de fabrication" : "de réparation"}, colonne par étape : ${etapes.map((x) => INFOS_ETAPE[x].libelle).join(", ")}.`}
    >
      <Onglets liste={["Réparations", "Fabrications"]} actif={e.nature === "fabrication" ? "Fabrications" : "Réparations"} />
      <Defile>
        <div className="grid min-w-[640px] grid-cols-5 gap-2 p-3">
          {etapes.map((x) => {
            const cartes = e.cartes.filter((c) => c.etape === x);
            return (
              <div key={x} className="min-w-0 rounded-xl bg-surface-2 p-2">
                <p className="px-1 text-[10.5px] font-semibold text-ink">
                  {INFOS_ETAPE[x].libelle} <span className="font-normal text-ink-faint">{cartes.length}</span>
                </p>
                <ul className="mt-2 space-y-2">
                  {cartes.map((c) => (
                    <li key={c.titre} className="rounded-lg border border-line bg-surface p-2">
                      <p className={`text-[11px] font-semibold leading-snug text-ink ${e.nature === "reparation" ? "truncate font-mono tracking-wide" : "line-clamp-2"}`}>{c.titre}</p>
                      <p className="mt-0.5 truncate text-[10px] text-ink-muted">{c.detail}</p>
                      <p className="mt-0.5 truncate text-[10px] text-ink-faint">{c.client}</p>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </Defile>
    </Fenetre>
  );
}

/** Le chiffrage d'un choc, aux taux de départ de l'atelier (`TAUX_DE_DEPART`). */
function ChiffrageCarrosserie({ e }: { e: Extract<EcranDeMetier, { genre: "chiffrage-carrosserie" }> }) {
  const mo = e.mainOeuvre.map((l) => ({ ...l, taux: TAUX_DE_DEPART.heures[l.nature], montant: l.heures * TAUX_DE_DEPART.heures[l.nature] }));
  const heuresPeinture = e.mainOeuvre.filter((l) => l.nature === "peinture").reduce((s, l) => s + l.heures, 0);
  const ingredients = heuresPeinture * TAUX_DE_DEPART.ingredients;
  const pieces = e.pieces.reduce((s, p) => s + p.prix, 0);
  const total = mo.reduce((s, l) => s + l.montant, 0) + ingredients + pieces;
  return (
    <Fenetre titre="Chiffrage" libelle={`Le chiffrage d'un choc ${e.zone.toLowerCase()} : main-d'œuvre, ingrédients peinture et pièces, ${euros(total)} HT.`}>
      <div className="px-4 py-3">
        <p className="text-[9.5px] font-semibold uppercase tracking-wider text-ink-faint">Zone du choc</p>
        <p className="mt-1 text-[12.5px] font-medium text-ink">{e.zone}</p>

        <p className="mt-3 text-[11.5px] font-semibold text-ink">Main-d&apos;œuvre</p>
        <ul className="mt-1.5 divide-y divide-line rounded-lg border border-line">
          {mo.map((l) => (
            <li key={l.nature} className="flex items-baseline justify-between gap-3 px-3 py-2 text-[11px]">
              <span className="text-ink">{LIBELLES_NATURE[l.nature].libelle}</span>
              <span className="tabular-nums text-ink-muted">{`${String(l.heures).replace(".", ",")} h × ${euros(l.taux)}`}</span>
              <span className="w-20 text-right font-medium tabular-nums text-ink">{euros(l.montant)}</span>
            </li>
          ))}
          {ingredients > 0 ? (
            <li className="flex items-baseline justify-between gap-3 px-3 py-2 text-[11px]">
              <span className="text-ink">Ingrédients peinture</span>
              <span className="tabular-nums text-ink-muted">{`${String(heuresPeinture).replace(".", ",")} h × ${euros(TAUX_DE_DEPART.ingredients)}`}</span>
              <span className="w-20 text-right font-medium tabular-nums text-ink">{euros(ingredients)}</span>
            </li>
          ) : null}
        </ul>

        <p className="mt-3 text-[11.5px] font-semibold text-ink">Pièces</p>
        <Defile>
          <table className="mt-1.5 w-full min-w-[380px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line text-[9.5px] uppercase tracking-wider text-ink-faint">
                <th className="py-1.5 font-semibold">Réf.</th>
                <th className="py-1.5 font-semibold">Pièce</th>
                <th className="py-1.5 text-right font-semibold">Prix HT</th>
              </tr>
            </thead>
            <tbody>
              {e.pieces.map((p) => (
                <tr key={p.reference} className="border-b border-line last:border-0">
                  <td className="py-2 font-mono text-[10.5px] text-ink-muted">{p.reference}</td>
                  <td className="py-2 text-[11.5px] text-ink">
                    {p.libelle}
                    {p.reemploi ? (
                      <span className="ml-2 inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-px text-[9.5px] font-semibold text-emerald-700">
                        <Recycle className="size-2.5" />
                        Réemploi
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 text-right text-[11.5px] tabular-nums text-ink">{euros(p.prix)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Defile>

        <div className="mt-3 flex items-baseline justify-between border-t border-line pt-2.5 text-[12px]">
          <span className="font-semibold text-ink">Total HT</span>
          <span className="font-semibold tabular-nums text-ink">{euros(total)}</span>
        </div>
      </div>
    </Fenetre>
  );
}

function Assurance({ e }: { e: Extract<EcranDeMetier, { genre: "assurance" }> }) {
  return (
    <Fenetre titre="Assurance & expert" libelle={`La partie assurance du dossier : ${e.champs.map((c) => `${c.libelle} ${c.valeur}`).join(", ")}.`}>
      <div className="px-4 py-3">
        <p className="flex items-center gap-2 text-[11.5px] text-ink">
          <span className="inline-grid size-4 place-items-center rounded bg-ink text-canvas">
            <Check className="size-3" strokeWidth={3} />
          </span>
          Pris en charge par une assurance
        </p>
        <dl className="mt-3 grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
          {e.champs.map((c) => (
            <div key={c.libelle} className="min-w-0">
              <dt className="text-[9.5px] font-semibold uppercase tracking-wider text-ink-faint">{c.libelle}</dt>
              <dd className="mt-0.5 truncate rounded-md border border-line bg-canvas px-2 py-1 text-[11.5px] tabular-nums text-ink">{c.valeur}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Fenetre>
  );
}

function Controle({ e }: { e: Extract<EcranDeMetier, { genre: "controle" }> }) {
  return (
    <Fenetre titre="Contrôle avant livraison" libelle={`Le contrôle avant livraison : ${e.coches} points sur ${CONTROLES_AVANT_LIVRAISON.length} cochés, la pesée (PTAC ${e.pesee.ptac}, tare ${e.pesee.tare}) et l'homologation ${e.homologation.reference}.`}>
      <div className="grid gap-4 px-4 py-3 md:grid-cols-[1.2fr_1fr]">
        <ul className="space-y-1.5">
          {CONTROLES_AVANT_LIVRAISON.map((c, i) => (
            <li key={c.id} className="flex items-start gap-2 text-[11px]">
              {i < e.coches ? (
                <span className="mt-px inline-grid size-4 shrink-0 place-items-center rounded bg-ink text-canvas">
                  <Check className="size-3" strokeWidth={3} />
                </span>
              ) : (
                <span className="mt-px inline-block size-4 shrink-0 rounded border border-line-strong" />
              )}
              <span className={i < e.coches ? "text-ink" : "text-ink-muted"}>{c.libelle}</span>
            </li>
          ))}
        </ul>
        <div className="space-y-3">
          <div className="rounded-xl border border-line bg-canvas p-3">
            <p className="text-[11.5px] font-semibold text-ink">Pesée</p>
            <dl className="mt-2 space-y-1 text-[11px]">
              {[
                ["PTAC du châssis", e.pesee.ptac],
                ["Tare pesée", e.pesee.tare],
                ["Pesé le", e.pesee.date],
              ].map(([l, v]) => (
                <div key={l} className="flex justify-between gap-3">
                  <dt className="text-ink-muted">{l}</dt>
                  <dd className="tabular-nums text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="rounded-xl border border-line bg-canvas p-3">
            <p className="text-[11.5px] font-semibold text-ink">Homologation</p>
            <dl className="mt-2 space-y-1 text-[11px]">
              {[
                ["Référence du PV", e.homologation.reference],
                ["Obtenue le", e.homologation.date],
              ].map(([l, v]) => (
                <div key={l} className="flex justify-between gap-3">
                  <dt className="text-ink-muted">{l}</dt>
                  <dd className="tabular-nums text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>
    </Fenetre>
  );
}

/** L'écran d'une étape, et la légende qui dit d'où il vient. */
export function EcranDuMetier({ metier, ecran }: { metier: Metier; ecran: EcranDeMetier }) {
  if (ecran.genre === "capture") return <CaptureReelle capture={ecran.capture} />;

  let contenu: ReactNode;
  switch (ecran.genre) {
    case "extrait":
      contenu = ecranDe(ecran.cle);
      break;
    case "tableau-de-bord":
      contenu = <TableauDeBord m={metier} e={ecran} />;
      break;
    case "catalogue":
      contenu = <Catalogue m={metier} e={ecran} />;
      break;
    case "devis":
      contenu = <Devis m={metier} e={ecran} />;
      break;
    case "chiffrage":
      contenu = <Chiffrage e={ecran} />;
      break;
    case "gamme":
      contenu = <Gamme e={ecran} />;
      break;
    case "recette":
      contenu = <Recette m={metier} e={ecran} />;
      break;
    case "postes":
      contenu = <Postes m={metier} e={ecran} />;
      break;
    case "ordres":
      contenu = <Ordres e={ecran} />;
      break;
    case "commandes":
      contenu = <Commandes e={ecran} />;
      break;
    case "tracabilite":
      contenu = <Tracabilite e={ecran} />;
      break;
    case "documents":
      contenu = <Documents m={metier} e={ecran} />;
      break;
    case "affaires":
      contenu = <Affaires e={ecran} />;
      break;
    case "dossiers":
      contenu = <Dossiers e={ecran} />;
      break;
    case "chiffrage-carrosserie":
      contenu = <ChiffrageCarrosserie e={ecran} />;
      break;
    case "assurance":
      contenu = <Assurance e={ecran} />;
      break;
    case "controle":
      contenu = <Controle e={ecran} />;
      break;
  }
  return (
    <figure className="min-w-0">
      {contenu}
      <figcaption className="mt-2.5 text-center text-[12px] text-ink-faint">
        {/* Un extrait commun du site n'est pas réglé pour ce métier : la légende ne le prétend pas. */}
        {ecran.genre === "extrait"
          ? "Écran de NØDE OS · données d'exemple"
          : `Écran de NØDE OS réglé pour « ${metier.libelle} » · données d'exemple`}
      </figcaption>
    </figure>
  );
}
