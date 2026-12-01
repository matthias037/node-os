"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ClipboardCheck, Factory, Loader2, ShoppingBag, Truck, XCircle } from "lucide-react";
import { LinkField } from "@/components/erp/link-field";

import { Section } from "@/components/erp/section";
import { Button } from "@/components/erp/button";
import { StatusPill } from "@/components/erp/status-pill";
import { inputClasses } from "@/components/erp/field";
import { formaterEuros } from "@/components/erp/line-items";
import { formaterDate } from "@/components/erp/liste-view";
import { verifierPermission, type DocumentFrappe } from "@/lib/erp/api";
import { dureeLisible, nombreLisible } from "@/lib/erp/fabrication";
import { SEUIL_DE_DERIVE, coutsDeLOrdre, jourDe, type CoutsDOrdre, type Mouvement } from "@/lib/erp/gpao";
import {
  clientDeLEntreprise,
  commanderAuSousTraitant,
  commandesDeSousTraitance,
  commandesDuClient,
  controlerLaFiche,
  controlesDe,
  donneesDeCout,
  entrepotsParDefaut,
  lancerProposition,
  lotsDeLOrdre,
  nomenclaturesParDefaut,
  ordresDesCommandes,
  sousTraitanceDuPoste,
} from "@/lib/erp/gpao-api";

/**
 * Les panneaux de la GPAO posés sur les fiches existantes — ordre de
 * fabrication, fiche de travail, commande client, fiche CRM — pour que
 * l'atelier, la vente et le suivi client lisent LA MÊME fabrication.
 */

function Vide({ children }: { children: React.ReactNode }) {
  return <p className="text-[13px] text-ink-muted">{children}</p>;
}

function useLecture<T>(lire: () => Promise<T>, cle: string): { valeur: T | null; erreur: string | null } {
  const [etat, setEtat] = useState<{ cle: string; valeur: T | null; erreur: string | null }>({ cle: "", valeur: null, erreur: null });
  useEffect(() => {
    let annule = false;
    lire()
      .then((valeur) => !annule && setEtat({ cle, valeur, erreur: null }))
      .catch((e: unknown) => !annule && setEtat({ cle, valeur: null, erreur: e instanceof Error ? e.message : "Lecture impossible." }));
    return () => {
      annule = true;
    };
    // `lire` change à chaque rendu ; `cle` dit quand relire.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cle]);
  return etat.cle === cle ? etat : { valeur: null, erreur: null };
}

// ════════════════════════════════════════════════════════════════════════════
// L'ORDRE DE FABRICATION
// ════════════════════════════════════════════════════════════════════════════

/** La commande client et sa date, dans l'en-tête de l'ordre. */
export function CommandeDeLOrdre({ doc }: { doc: DocumentFrappe }) {
  const commande = String(doc.sales_order ?? "");
  const livraison = jourDe(doc.expected_delivery_date);
  if (!commande && !livraison) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 text-[13px] text-ink-muted">
      {commande ? (
        <Link href={`/erp/commandes/${encodeURIComponent(commande)}`} className="inline-flex items-center gap-1 text-ink hover:text-accent">
          <ShoppingBag className="size-3.5" /> {commande}
        </Link>
      ) : null}
      {livraison ? <span>· à livrer le {formaterDate(livraison)}</span> : null}
    </span>
  );
}

function Ecart({ valeur, pourcent }: { valeur: number | null; pourcent: number | null }) {
  if (valeur === null) return <span className="text-ink-faint">—</span>;
  const teinte = Math.abs(valeur) < 0.005 ? "text-ink-muted" : valeur > 0 ? "text-[var(--color-danger)]" : "text-[var(--color-ok)]";
  return (
    <span className={`font-semibold tabular-nums ${teinte}`}>
      {valeur > 0 ? "+" : ""}
      {formaterEuros(valeur)}
      {pourcent !== null ? ` (${pourcent > 0 ? "+" : ""}${nombreLisible(Math.round(pourcent * 10) / 10)} %)` : ""}
    </span>
  );
}

/** Prévu contre réel : matière, opérations, et le coût d'une pièce. */
export function PanneauCouts({ doc, delay }: { doc: DocumentFrappe; delay: number }) {
  const { valeur, erreur } = useLecture(() => donneesDeCout(doc), `${doc.name}:${String(doc.modified ?? "")}`);
  const c: CoutsDOrdre | null = valeur ? coutsDeLOrdre(doc, valeur.declarations, valeur.nomenclature) : null;

  return (
    <Section title="Coûts : prévu et réel" description="La matière effectivement sortie et le temps pointé, contre la nomenclature et la gamme." delay={delay}>
      {erreur ? (
        <Vide>{erreur}</Vide>
      ) : !c ? (
        <Vide>Lecture…</Vide>
      ) : (
        <div className="space-y-4">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-ink-faint">
                <th className="pb-2 font-semibold" />
                <th className="pb-2 text-right font-semibold">Prévu</th>
                <th className="pb-2 text-right font-semibold">Réel</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              <tr>
                <td className="py-2 text-ink">Matière</td>
                <td className="py-2 text-right tabular-nums">{formaterEuros(c.matierePrevue)}</td>
                <td className="py-2 text-right tabular-nums">{c.matiereReelle === null ? <span className="text-ink-faint">à la déclaration</span> : formaterEuros(c.matiereReelle)}</td>
              </tr>
              <tr>
                <td className="py-2 text-ink">Opérations</td>
                <td className="py-2 text-right tabular-nums">{formaterEuros(c.operationsPrevues)}</td>
                <td className="py-2 text-right tabular-nums">{formaterEuros(c.operationsReelles)}</td>
              </tr>
              <tr className="font-semibold">
                <td className="py-2 text-ink">Coût d&apos;une pièce</td>
                <td className="py-2 text-right tabular-nums">{formaterEuros(c.unitairePrevu)}</td>
                <td className="py-2 text-right tabular-nums">{c.unitaireReel === null ? <span className="font-normal text-ink-faint">—</span> : formaterEuros(c.unitaireReel)}</td>
              </tr>
            </tbody>
          </table>
          {c.solde ? (
            <p className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2 text-[13px]">
              <span className="text-ink-muted">Écart sur les pièces produites</span>
              <Ecart valeur={c.ecart} pourcent={c.ecartPourcent} />
            </p>
          ) : c.consomme !== null ? (
            // En cours, l'écart n'a pas de sens (voir `coutsDeLOrdre`) : la part
            // du budget consommée, à lire contre l'avancement de l'ordre.
            <div className="rounded-xl bg-surface-2 px-3 py-2 text-[13px]">
              <p className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-ink-muted">Budget consommé</span>
                <span className="font-semibold tabular-nums text-ink">{nombreLisible(Math.round(c.consomme * 100))} %</span>
              </p>
              <p className="mt-0.5 text-[12px] text-ink-faint">L&apos;écart se calcule quand l&apos;ordre est terminé.</p>
            </div>
          ) : null}
          {c.temps.length > 0 ? (
            <ul className="space-y-2">
              {c.temps.map((t) => {
                // Au RYTHME des pièces faites (`tempsDOperation`) : 12 h pour 12
                // pièces sur 40, c'est +100 %, pas « 12 h sur 20 ».
                const alerte = t.derive !== null && t.derive > SEUIL_DE_DERIVE;
                const avance = t.derive !== null && t.derive < -SEUIL_DE_DERIVE;
                return (
                  <li key={t.operation} className="text-[12px]">
                    <span className="flex items-center justify-between gap-3">
                      <span className="truncate text-ink">{t.operation}</span>
                      <span className="tabular-nums text-ink-muted">
                        <span className={alerte ? "font-semibold text-[var(--color-danger)]" : "text-ink"}>{dureeLisible(t.reel)}</span> pointées / {dureeLisible(t.prevu)} prévues
                      </span>
                    </span>
                    {t.derive !== null ? (
                      <span className={`mt-0.5 block text-right ${alerte ? "text-[var(--color-danger)]" : avance ? "text-[var(--color-ok)]" : "text-ink-faint"}`}>
                        {t.parPieceReel !== null && t.parPiecePrevu !== null
                          ? `${dureeLisible(t.parPieceReel)} par pièce contre ${dureeLisible(t.parPiecePrevu)} prévues`
                          : t.fixe
                            ? "le réglage, contre son temps prévu"
                            : `pour les ${nombreLisible(t.faites)} pièce${t.faites >= 2 ? "s" : ""} faites`}
                        {` · ${t.derive > 0 ? "+" : ""}${nombreLisible(Math.round(t.derive * 100))} %`}
                        {alerte ? " — à ce rythme, la gamme est sous-estimée" : ""}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      )}
    </Section>
  );
}

function ListeDeLots({ mouvements }: { mouvements: Mouvement[] }) {
  const lots = mouvements.flatMap((m) => m.lots.map((l) => ({ ...l, article: m.article })));
  return (
    <ul className="flex flex-wrap gap-2">
      {lots.map((l, i) => (
        <li key={`${l.lot}${l.serie}${i}`}>
          <Link
            href={`/erp/tracabilite?lot=${encodeURIComponent(l.lot || l.serie)}`}
            className="block rounded-lg border border-line px-2.5 py-1.5 text-[12px] transition-colors hover:border-line-strong hover:bg-surface-2"
          >
            <span className="block font-medium text-ink">{l.lot || l.serie}</span>
            <span className="block text-ink-muted">
              {l.article} · {nombreLisible(l.quantite)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Les lots nés de l'ordre, et ceux qu'il a consommés — chacun se trace. */
export function PanneauLots({ ordre, delay }: { ordre: DocumentFrappe; delay: number }) {
  const { valeur, erreur } = useLecture(() => lotsDeLOrdre(ordre.name), `${ordre.name}:${String(ordre.modified ?? "")}`);
  if (!valeur && !erreur) return null;
  if (valeur && valeur.produits.length === 0 && valeur.consommes.length === 0) return null;
  return (
    <Section title="Lots" description="Nés de cet ordre, et consommés par lui. Cliquez pour remonter ou descendre la chaîne." delay={delay}>
      {erreur ? (
        <Vide>{erreur}</Vide>
      ) : valeur ? (
        <div className="space-y-4">
          {valeur.produits.length > 0 ? (
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Produits</p>
              <ListeDeLots mouvements={valeur.produits} />
            </div>
          ) : null}
          {valeur.consommes.length > 0 ? (
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Matière consommée</p>
              <ListeDeLots mouvements={valeur.consommes} />
            </div>
          ) : null}
        </div>
      ) : null}
    </Section>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// LA FICHE DE TRAVAIL : le contrôle qualité
// ════════════════════════════════════════════════════════════════════════════

export function PanneauControle({ fiche, delay }: { fiche: DocumentFrappe; delay: number }) {
  const [version, setVersion] = useState(0);
  const [ouvert, setOuvert] = useState(false);
  const [peut, setPeut] = useState(false);
  const [accepte, setAccepte] = useState(true);
  const [echantillon, setEchantillon] = useState("1");
  const [remarques, setRemarques] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const { valeur: controles } = useLecture(() => controlesDe(fiche.name), `${fiche.name}:${version}`);

  useEffect(() => {
    void verifierPermission("Quality Inspection", "create").then(setPeut).catch(() => setPeut(false));
  }, []);

  const enregistrer = async () => {
    setEnvoi(true);
    setErreur(null);
    try {
      await controlerLaFiche(fiche, { accepte, echantillon: Number(echantillon.replace(",", ".")) || 0, remarques });
      setOuvert(false);
      setRemarques("");
      setVersion((v) => v + 1);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Contrôle refusé.");
    } finally {
      setEnvoi(false);
    }
  };

  const annulee = fiche.docstatus === 2;
  return (
    <Section
      title="Contrôle qualité"
      description="Pièces contrôlées sur ce poste : conformes ou non, et pourquoi."
      delay={delay}
      action={
        peut && !annulee && !ouvert ? (
          <Button icon={ClipboardCheck} onClick={() => setOuvert(true)}>
            Contrôler
          </Button>
        ) : undefined
      }
    >
      {ouvert ? (
        <div className="mb-4 space-y-3 rounded-xl border border-line p-3">
          <div className="flex gap-2" role="radiogroup" aria-label="Résultat">
            {[
              { v: true, libelle: "Conforme", icone: CheckCircle2, teinte: "border-emerald-500 bg-emerald-500/10 text-[var(--color-ok)]" },
              { v: false, libelle: "Non conforme", icone: XCircle, teinte: "border-[var(--color-danger)] bg-[var(--color-danger-soft)] text-[var(--color-danger)]" },
            ].map((o) => (
              <button
                key={o.libelle}
                type="button"
                role="radio"
                aria-checked={accepte === o.v}
                onClick={() => setAccepte(o.v)}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-[13px] font-medium transition-colors ${
                  accepte === o.v ? o.teinte : "border-line text-ink-muted hover:bg-surface-2"
                }`}
              >
                <o.icone className="size-4" /> {o.libelle}
              </button>
            ))}
          </div>
          <label className="block text-[12px] text-ink-muted">
            Pièces contrôlées
            <input inputMode="decimal" value={echantillon} onChange={(e) => setEchantillon(e.target.value)} className={`${inputClasses(false)} mt-1`} />
          </label>
          <label className="block text-[12px] text-ink-muted">
            {accepte ? "Remarque (facultative)" : "Ce qui ne va pas"}
            <textarea value={remarques} onChange={(e) => setRemarques(e.target.value)} rows={2} className={`${inputClasses(!accepte && !remarques.trim() && erreur !== null)} mt-1`} />
          </label>
          {erreur ? <p className="text-[12px] text-[var(--color-danger)]">{erreur}</p> : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOuvert(false)} disabled={envoi}>
              Annuler
            </Button>
            <Button variant="primary" icon={ClipboardCheck} onClick={() => void enregistrer()} disabled={envoi}>
              {envoi ? "Enregistrement…" : "Enregistrer le contrôle"}
            </Button>
          </div>
        </div>
      ) : null}

      {!controles ? (
        <Vide>Lecture…</Vide>
      ) : controles.length === 0 ? (
        <Vide>Aucun contrôle sur cette fiche.</Vide>
      ) : (
        <ul className="space-y-2">
          {controles.map((c) => {
            const ok = c.status === "Accepted";
            return (
              <li key={c.name} className="flex items-start gap-2.5 text-[13px]">
                {ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" />}
                <span className="min-w-0 flex-1">
                  <span className="font-medium text-ink">{ok ? "Conforme" : "Non conforme"}</span>
                  <span className="text-ink-muted">
                    {" "}
                    · {nombreLisible(Number(c.sample_size) || 0)} contrôlée{Number(c.sample_size) >= 2 ? "s" : ""} · {formaterDate(c.report_date)}
                    {c.inspected_by ? ` · ${String(c.inspected_by)}` : ""}
                  </span>
                  {c.remarks ? <span className="block text-ink-muted">{String(c.remarks)}</span> : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {!peut ? <p className="mt-3 text-[12px] text-ink-faint">Votre rôle ne permet pas d&apos;enregistrer un contrôle.</p> : null}
    </Section>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// LA FICHE DE TRAVAIL : ce que la borne a reçu, rebuts compris (17/10/2026)
// ════════════════════════════════════════════════════════════════════════════

interface Passages {
  bonnes: number;
  rebutees: number;
  passages: number;
  operateurs: { nom: string; bonnes: number; rebutees: number }[];
}

/**
 * Les pièces déclarées à la borne sur cette fiche, et surtout les REBUTS : ils
 * ne peuvent pas s'écrire sur la fiche chez ERPNext (mesuré), ils restaient
 * donc invisibles jusqu'à la fin de l'ordre. Rien ne s'affiche sans passage.
 */
export function PanneauBorne({ fiche, delay }: { fiche: string; delay: number }) {
  const { valeur } = useLecture<Passages | null>(async () => {
    const r = await fetch(`/api/pointage/fiche?nom=${encodeURIComponent(fiche)}`, { credentials: "include", cache: "no-store" });
    return r.ok ? ((await r.json()) as Passages) : null;
  }, fiche);
  if (!valeur || valeur.passages === 0) return null;
  const taux = valeur.bonnes + valeur.rebutees > 0 ? valeur.rebutees / (valeur.bonnes + valeur.rebutees) : 0;
  return (
    <Section title="À la borne" description={`${valeur.passages} passage${valeur.passages > 1 ? "s" : ""} d'opérateur sur cette fiche.`} delay={delay}>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-emerald-500/10 px-3 py-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-ok)]">Bonnes</p>
          <p className="text-lg font-semibold tabular-nums text-ink">{nombreLisible(valeur.bonnes)}</p>
        </div>
        <div className={`rounded-xl px-3 py-2 ${valeur.rebutees > 0 ? "bg-[var(--color-danger-soft)]" : "bg-surface-2"}`}>
          <p className={`text-[11px] font-semibold uppercase tracking-wider ${valeur.rebutees > 0 ? "text-[var(--color-danger)]" : "text-ink-faint"}`}>Rebuts</p>
          <p className="text-lg font-semibold tabular-nums text-ink">
            {nombreLisible(valeur.rebutees)}
            {valeur.rebutees > 0 ? <span className="ml-1.5 text-[12px] font-normal text-ink-muted">{nombreLisible(Math.round(taux * 1000) / 10)} %</span> : null}
          </p>
        </div>
      </div>
      {valeur.operateurs.length > 1 ? (
        <ul className="mt-3 space-y-1 text-[12px] text-ink-muted">
          {valeur.operateurs.map((o) => (
            <li key={o.nom} className="flex justify-between gap-3">
              <span className="truncate">{o.nom}</span>
              <span className="tabular-nums">
                {nombreLisible(o.bonnes)} bonnes{o.rebutees > 0 ? ` · ${nombreLisible(o.rebutees)} rebuts` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-3 text-[12px] text-ink-faint">Les rebuts ne s&apos;écrivent pas sur la fiche chez ERPNext : à sa clôture, ce qui manque au compte est compté perdu.</p>
    </Section>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// LA FICHE DE TRAVAIL : la sous-traitance
// ════════════════════════════════════════════════════════════════════════════

/**
 * Sur la fiche d'une opération faite par un sous-traitant (poste « sous-traité ») :
 * la commande à lui passer, et celles déjà passées. Les pièces revenues se
 * pointent sur la fiche comme les autres — le poste sous-traité n'a pas de
 * coût horaire, c'est la facture du sous-traitant qui porte le prix.
 *
 * Rien ne s'affiche pour un poste de l'atelier.
 */
export function PanneauSousTraitance({ fiche, delay }: { fiche: DocumentFrappe; delay: number }) {
  const [version, setVersion] = useState(0);
  const [fournisseur, setFournisseur] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<{ ton: "ok" | "erreur"; texte: string; lien?: string } | null>(null);
  const [peut, setPeut] = useState(false);
  const { valeur } = useLecture(async () => {
    const st = await sousTraitanceDuPoste(String(fiche.workstation ?? ""));
    if (!st) return null;
    const commandes = await commandesDeSousTraitance(fiche.name).catch(() => [] as DocumentFrappe[]);
    // Une commande à plusieurs lignes revient une fois par ligne : la jointure.
    return { ...st, commandes: [...new Map(commandes.map((c) => [c.name, c])).values()] };
  }, `${fiche.name}:${version}`);

  useEffect(() => {
    void verifierPermission("Purchase Order", "create").then(setPeut).catch(() => setPeut(false));
  }, []);

  if (!valeur) return null;
  const commander = async () => {
    setEnvoi(true);
    setMessage(null);
    try {
      const nom = await commanderAuSousTraitant(fiche, fournisseur, valeur.delaiJours, new Date().toISOString().slice(0, 10));
      setMessage({ ton: "ok", texte: `${nom} préparée en brouillon : relisez le prix, puis envoyez-la.`, lien: `/erp/commandes-fournisseur/${encodeURIComponent(nom)}` });
      setVersion((v) => v + 1);
    } catch (e) {
      setMessage({ ton: "erreur", texte: e instanceof Error ? e.message : "Commande refusée." });
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <Section title="Sous-traitance" description={`Cette opération part chez un sous-traitant — délai compté : ${valeur.delaiJours} jours ouvrés.`} delay={delay}>
      {valeur.commandes.length > 0 ? (
        <ul className="mb-4 space-y-1.5">
          {valeur.commandes.map((c) => (
            <li key={c.name}>
              <Link href={`/erp/commandes-fournisseur/${encodeURIComponent(c.name)}`} className="flex flex-wrap items-center gap-3 rounded-lg px-2 py-1 hover:bg-surface-2">
                <Truck className="size-4 text-ink-faint" />
                <span className="text-[13px] font-medium text-ink">{c.name}</span>
                <span className="text-[12px] text-ink-muted">{String(c.supplier_name || c.supplier || "")}</span>
                <StatusPill status={String(c.status ?? "Draft")} doctype="Purchase Order" />
                <span className="ml-auto text-[12px] text-ink-muted">retour prévu {formaterDate(c.schedule_date)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {peut && fiche.docstatus === 0 ? (
        // Empilés : le panneau vit dans une demi-colonne, où un champ et un
        // bouton côte à côte réduisaient le champ à une lettre (vu le 16/10/2026).
        <div className="flex flex-col items-stretch gap-2 [&>button]:self-end">
          <LinkField doctype="Supplier" valeur={fournisseur} onChange={setFournisseur} placeholder="Sous-traitant…" />
          <Button icon={Truck} onClick={() => void commander()} disabled={envoi || !fournisseur}>
            {envoi ? "Préparation…" : valeur.commandes.length > 0 ? "Nouvelle commande" : "Commander au sous-traitant"}
          </Button>
        </div>
      ) : !peut ? (
        <p className="text-[12px] text-ink-faint">Votre rôle ne permet pas de passer une commande fournisseur : transmettez-la à la personne qui achète.</p>
      ) : null}
      {message ? (
        <p className={`mt-2 text-[12px] ${message.ton === "ok" ? "text-[var(--color-ok)]" : "text-[var(--color-danger)]"}`}>
          {message.lien ? (
            <Link href={message.lien} className="underline underline-offset-2">
              {message.texte}
            </Link>
          ) : (
            message.texte
          )}
        </p>
      ) : null}
      <p className="mt-3 text-[12px] text-ink-faint">Au retour des pièces, pointez-les sur cette fiche comme pour une opération de l&apos;atelier.</p>
    </Section>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// LA COMMANDE CLIENT : sa fabrication
// ════════════════════════════════════════════════════════════════════════════

function Avancement({ o }: { o: DocumentFrappe }) {
  const q = Number(o.qty) || 0;
  const fait = Number(o.produced_qty) || 0;
  return (
    <span className="flex min-w-[120px] items-center gap-2">
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
        <span className="block h-full bg-[var(--color-ok)]" style={{ width: `${q > 0 ? Math.min(100, (fait / q) * 100) : 0}%` }} />
      </span>
      <span className="text-[12px] tabular-nums text-ink-muted">
        {nombreLisible(fait)}/{nombreLisible(q)}
      </span>
    </span>
  );
}

/**
 * Sur la fiche d'une commande validée : chaque ligne qui se FABRIQUE, ses
 * ordres et leur avancement — et « Lancer » pour ce qui ne l'est pas encore.
 */
export function PanneauFabricationDeCommande({ commande, delay }: { commande: DocumentFrappe; delay: number }) {
  const [version, setVersion] = useState(0);
  const [etat, setEtat] = useState<Record<string, string>>({});
  const [peutLancer, setPeutLancer] = useState(false);
  const lignes = (Array.isArray(commande.items) ? commande.items : []) as Record<string, unknown>[];
  const { valeur } = useLecture(
    async () => {
      const [ordres, boms] = await Promise.all([
        ordresDesCommandes([commande.name]),
        nomenclaturesParDefaut(lignes.map((l) => String(l.item_code ?? ""))),
      ]);
      return { ordres, boms };
    },
    `${commande.name}:${String(commande.modified ?? "")}:${version}`,
  );

  useEffect(() => {
    void verifierPermission("Work Order", "submit").then(setPeutLancer).catch(() => setPeutLancer(false));
  }, []);

  if (commande.docstatus !== 1 || !valeur || valeur.boms.size === 0) return null;
  const fabriquees = lignes.filter((l) => valeur.boms.has(String(l.item_code)));

  const lancer = async (l: Record<string, unknown>, reste: number) => {
    const cle = String(l.name);
    setEtat((x) => ({ ...x, [cle]: "Lancement…" }));
    try {
      const livraison = jourDe(l.delivery_date) ?? jourDe(commande.delivery_date);
      const r = await lancerProposition(
        {
          article: String(l.item_code),
          designation: String(l.item_name ?? l.item_code),
          nomenclature: valeur.boms.get(String(l.item_code))!,
          quantite: reste,
          pour: livraison,
          lancerLe: new Date().toISOString().slice(0, 10),
          enRetard: false,
          niveau: 0,
          pourLesCommandes: [{ commande: commande.name, ligne: cle, client: String(commande.customer_name ?? ""), quantite: reste }],
        },
        await entrepotsParDefaut(),
      );
      setEtat((x) => ({ ...x, [cle]: r.lance ? "" : `${r.ordre} créé en brouillon : ${r.motif}` }));
      setVersion((v) => v + 1);
    } catch (e) {
      setEtat((x) => ({ ...x, [cle]: e instanceof Error ? e.message : "Lancement refusé." }));
    }
  };

  return (
    <Section title="Fabrication" description="Les ordres qui fabriquent cette commande, et ce qui reste à lancer." delay={delay}>
      <ul className="divide-y divide-line">
        {fabriquees.map((l) => {
          const cle = String(l.name);
          const ordres = valeur.ordres.filter((o) => o.sales_order_item === cle || (!o.sales_order_item && o.production_item === l.item_code));
          const lance = ordres.filter((o) => o.status !== "Closed" && o.status !== "Stopped").reduce((s, o) => s + (Number(o.qty) || 0), 0);
          const aLivrer = ((Number(l.qty) || 0) - (Number(l.delivered_qty) || 0)) * (Number(l.conversion_factor) || 1);
          const reste = Math.max(0, Math.ceil(aLivrer - lance));
          return (
            <li key={cle} className="py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-ink">
                  {String(l.item_name ?? l.item_code)} <span className="tabular-nums text-ink-muted">× {nombreLisible(Number(l.qty) || 0)}</span>
                </span>
                {reste > 0 && peutLancer ? (
                  <Button icon={Factory} onClick={() => void lancer(l, reste)} disabled={etat[cle] === "Lancement…"}>
                    {etat[cle] === "Lancement…" ? "Lancement…" : `Lancer ${nombreLisible(reste)}`}
                  </Button>
                ) : null}
              </div>
              {etat[cle] && etat[cle] !== "Lancement…" ? <p className="mt-1 text-[12px] text-[var(--color-danger)]">{etat[cle]}</p> : null}
              {ordres.length > 0 ? (
                <ul className="mt-2 space-y-1.5">
                  {ordres.map((o) => (
                    <li key={o.name}>
                      <Link href={`/erp/ordres-fabrication/${encodeURIComponent(o.name)}`} className="flex flex-wrap items-center gap-3 rounded-lg px-2 py-1 hover:bg-surface-2">
                        <span className="text-[12px] font-medium text-ink">{o.name}</span>
                        <StatusPill status={String(o.status ?? "Draft")} doctype="Work Order" />
                        <Avancement o={o} />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-[12px] text-ink-muted">Pas encore lancée.</p>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// LA FICHE CRM : les commandes du client
// ════════════════════════════════════════════════════════════════════════════

/**
 * Les commandes d'un client et l'avancement de leur fabrication, sur sa fiche
 * CRM : le commercial répond « où en est ma commande ? » sans appeler
 * l'atelier.
 *
 * Ne s'affiche que si le client a des commandes LISIBLES : un commercial sans
 * droit sur les commandes ne voit pas un panneau vide.
 */
export function PanneauCommandesClient({ entreprise, delay }: { entreprise: string; delay: number }) {
  const { valeur } = useLecture(async () => {
    const client = await clientDeLEntreprise(entreprise);
    if (!client) return { commandes: [] as DocumentFrappe[], ordres: [] as DocumentFrappe[] };
    const commandes = await commandesDuClient(client);
    const ordres = await ordresDesCommandes(commandes.filter((c) => c.docstatus === 1).map((c) => c.name)).catch(() => [] as DocumentFrappe[]);
    return { commandes, ordres };
  }, entreprise);

  if (!entreprise || !valeur || valeur.commandes.length === 0) return null;
  return (
    <Section title="Commandes" description="Ce que ce client a commandé, et où en est sa fabrication." delay={delay}>
      <ul className="divide-y divide-line">
        {valeur.commandes.map((c) => {
          const ordres = valeur.ordres.filter((o) => o.sales_order === c.name);
          const q = ordres.reduce((s, o) => s + (Number(o.qty) || 0), 0);
          const fait = ordres.reduce((s, o) => s + (Number(o.produced_qty) || 0), 0);
          return (
            <li key={c.name} className="py-2.5 first:pt-0 last:pb-0">
              <Link href={`/erp/commandes/${encodeURIComponent(c.name)}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-1 hover:bg-surface-2">
                <span className="text-[13px] font-medium text-ink">{c.name}</span>
                <StatusPill status={String(c.status ?? "Draft")} doctype="Sales Order" />
                <span className="text-[12px] text-ink-muted">livraison {formaterDate(c.delivery_date)}</span>
                <span className="ml-auto text-[13px] tabular-nums text-ink">{formaterEuros(Number(c.grand_total) || 0)}</span>
              </Link>
              {ordres.length > 0 ? (
                <span className="mt-1 flex items-center gap-2 px-1 text-[12px] text-ink-muted">
                  <Factory className="size-3.5" />
                  {fait >= q ? "Fabrication terminée" : `${ordres.length} ordre${ordres.length > 1 ? "s" : ""} en atelier`}
                  <span className="h-1.5 w-24 overflow-hidden rounded-full bg-surface-2">
                    <span className="block h-full bg-[var(--color-ok)]" style={{ width: `${q > 0 ? Math.min(100, (fait / q) * 100) : 0}%` }} />
                  </span>
                  {nombreLisible(fait)}/{nombreLisible(q)}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

export function Chargement() {
  return <Loader2 className="size-4 animate-spin text-ink-faint" />;
}
