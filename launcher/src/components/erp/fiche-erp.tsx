"use client";

import { FacturationElectroniqueFiche } from "@/components/erp/facturation-electronique";
import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, FileMinus, FileText, Mail, MessageCircle, Phone, Plus, Receipt, ShoppingBag, ShoppingCart, Wallet } from "lucide-react";

import { DocumentErp, type ContexteFiche } from "@/components/erp/document-view";
import { FicheDeTravail, FicheNomenclature, FicheOrdreDeFabrication } from "@/components/erp/fiche-atelier";
import { PanneauFabricationDeCommande } from "@/components/erp/gpao/panneaux";
import { Button } from "@/components/erp/button";
import { Section } from "@/components/erp/section";
import { StatusPill } from "@/components/erp/status-pill";
import { Select, inputClasses } from "@/components/erp/field";
import { formaterEuros } from "@/components/erp/line-items";
import { formaterDate } from "@/components/erp/liste-view";
import { lienWhatsAppDuContact } from "@/lib/whatsapp";
import {
  creerDepuisMethode,
  documentsNommes,
  encaisser,
  listerDocuments,
  paiementsDe,
  parentsParLigne,
  prixDe,
  stockDe,
  type DocumentFrappe,
  type PaiementImpute,
  type StockEntrepot,
} from "@/lib/erp/api";
import {
  avancementCommande,
  libelleMode,
  originesDesLignes,
  peutEncaisser,
  peutFaireAvoir,
  resteAEncaisser,
} from "@/lib/erp/fiche";

/**
 * La fiche d'un document de l'ERP : la fiche générique, plus ce qu'une PME y
 * cherche.
 *
 * ── Ce qui manquait, et pourquoi ────────────────────────────────────────────
 *
 * Une facture validée s'affichait sans dire ce qu'il restait à encaisser, et
 * rien ne permettait de l'encaisser : il fallait aller dans « Paiements »,
 * créer un paiement à la main, choisir le tiers, retaper le montant, puis
 * valider — cinq écrans pour constater un virement. Pennylane, Axonaut ou
 * Tiime le font d'un clic sur la facture. Un avoir supposait le Desk. Une
 * commande ne menait ni à sa livraison ni à sa facture. Un client n'affichait
 * ni ses devis, ni ses factures, ni son encours.
 *
 *   Facture         reste à encaisser en tête ; encaisser (avec date, mode,
 *                   référence), créer un avoir ; paiements reçus ; origine.
 *   Commande        avancement livré / facturé ; ses livraisons, ses factures.
 *   Devis           les commandes qui en sont sorties.
 *   Livraison       ses factures ; sa commande d'origine.
 *   Client          nouveau devis, nouvelle facture, écrire, appeler ; encours ;
 *                   ses devis, commandes et factures.
 *   Fournisseur     nouvelle facture, nouvelle commande ; ses factures à régler.
 *   Article         son stock par entrepôt, ses prix.
 *   Nomenclature, ordre de fabrication, fiche de travail
 *                   l'atelier — voir `fiche-atelier.tsx`.
 *
 * ⚠️  Même kit, même DA : une seule action `primary` par fiche.
 */
export function FicheErp({ slug, nom, messagerie }: { slug: string; nom: string; messagerie: boolean }) {
  const router = useRouter();
  const [encaissement, setEncaissement] = useState(false);

  function ecrire(email: string) {
    if (messagerie) router.push(`/mail?composer=1&a=${encodeURIComponent(email)}`);
    else window.location.assign(`mailto:${email}`);
  }
  function appeler(numero: string) {
    window.location.assign(`tel:${numero.replace(/\s+/g, "")}`);
  }
  function contact(ctx: ContexteFiche, champEmail: string, champsTelephone: string[]) {
    const email = String(ctx.doc[champEmail] ?? "").trim();
    const numero = champsTelephone.map((c) => String(ctx.doc[c] ?? "").trim()).find(Boolean) ?? "";
    // Le bouton n'existe que pour un numéro de portable : sur un fixe, il
    // mènerait à « ce numéro n'est pas sur WhatsApp ».
    const whatsapp = lienWhatsAppDuContact(champsTelephone.map((c) => String(ctx.doc[c] ?? "")));
    return (
      <>
        {numero ? (
          <Button variant="secondary" icon={Phone} onClick={() => appeler(numero)}>
            Appeler
          </Button>
        ) : null}
        {whatsapp ? (
          <Button
            variant="secondary"
            icon={MessageCircle}
            // Un nouvel onglet : la conversation s'ouvre à côté de la fiche, pas à sa place.
            onClick={() => window.open(whatsapp, "_blank", "noopener,noreferrer")}
          >
            WhatsApp
          </Button>
        ) : null}
        {email ? (
          <Button variant="secondary" icon={Mail} onClick={() => ecrire(email)}>
            Écrire
          </Button>
        ) : null}
      </>
    );
  }

  /** L'entête d'une facture : l'état, et ce qu'il reste à encaisser. */
  function enteteFacture(ctx: ContexteFiche, verbe: string) {
    const reste = resteAEncaisser(ctx.doc);
    return (
      <>
        <StatusPill status={String(ctx.doc.status ?? "")} />
        {reste > 0 ? (
          <span className="text-[13px] text-ink-muted">
            reste à {verbe} <span className="font-semibold tabular-nums text-ink">{formaterEuros(reste)}</span>
          </span>
        ) : null}
      </>
    );
  }

  switch (slug) {
    case "factures-vente":
    case "factures-achat": {
      const vente = slug === "factures-vente";
      const doctype = vente ? "Sales Invoice" : "Purchase Invoice";
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          entete={(ctx) => enteteFacture(ctx, vente ? "encaisser" : "régler")}
          actions={(ctx) => (
            <>
              {peutEncaisser(ctx.doc) ? (
                <Button
                  variant="primary"
                  icon={Wallet}
                  disabled={ctx.action !== null}
                  visite={vente ? "facture-encaisser" : undefined}
                  onClick={() => setEncaissement((e) => !e)}
                >
                  {vente ? "Encaisser" : "Régler"}
                </Button>
              ) : null}
              {peutFaireAvoir(ctx.doc) ? (
                <Button
                  variant="secondary"
                  icon={FileMinus}
                  disabled={ctx.action !== null}
                  onClick={() =>
                    void ctx.executer("avoir", async () => {
                      // L'avoir est un brouillon EN NÉGATIF de la facture : la
                      // personne le relit — quantités, montants — avant de le
                      // valider. Rien n'est écrit en comptabilité tant qu'elle
                      // ne l'a pas fait.
                      const cree = await creerDepuisMethode(
                        vente
                          ? "erpnext.accounts.doctype.sales_invoice.sales_invoice.make_sales_return"
                          : "erpnext.accounts.doctype.purchase_invoice.purchase_invoice.make_debit_note",
                        { source_name: nom },
                      );
                      router.push(`/erp/${slug}/${encodeURIComponent(cree.name)}`);
                    })
                  }
                >
                  {ctx.action === "avoir" ? "Création…" : "Créer un avoir"}
                </Button>
              ) : null}
              {vente ? contact(ctx, "contact_email", ["contact_mobile"]) : null}
            </>
          )}
          apres={(ctx) => (
            <>
              {encaissement && peutEncaisser(ctx.doc) ? (
                <CarteEncaissement
                  doctype={doctype}
                  ctx={ctx}
                  onFerme={() => setEncaissement(false)}
                />
              ) : null}
              {/* Ventes seulement : une facture d'ACHAT ne s'envoie pas, elle se
                  reçoit — et c'est la passe de fond qui la range. */}
              {vente ? (
                <FacturationElectroniqueFiche nom={nom} validee={ctx.doc.docstatus === 1} />
              ) : null}
              {ctx.doc.is_return && typeof ctx.doc.return_against === "string" ? (
                <p className="text-[13px] text-ink-muted">
                  Avoir sur la facture{" "}
                  <Link href={`/erp/${slug}/${encodeURIComponent(ctx.doc.return_against)}`} className="font-medium text-ink hover:underline">
                    {ctx.doc.return_against}
                  </Link>
                  .
                </p>
              ) : null}
              <div className="grid gap-6 lg:grid-cols-2">
                {ctx.doc.docstatus === 1 ? (
                  <PanneauPaiements
                    doctype={doctype}
                    nom={nom}
                    vente={vente}
                    delay={2}
                    // Ce qui bouge quand un paiement vient d'être imputé : le panneau se relit alors.
                    version={`${ctx.doc.modified ?? ""}|${ctx.doc.outstanding_amount ?? ""}|${ctx.doc.status ?? ""}`}
                  />
                ) : null}
                <PanneauOrigines
                  doc={ctx.doc}
                  liens={
                    vente
                      ? [
                          { champ: "sales_order", slug: "commandes", libelle: "Commande" },
                          { champ: "delivery_note", slug: "bons-livraison", libelle: "Bon de livraison" },
                        ]
                      : [
                          { champ: "purchase_order", slug: "commandes-fournisseur", libelle: "Commande fournisseur" },
                          { champ: "purchase_receipt", slug: "receptions", libelle: "Réception" },
                        ]
                  }
                  delay={3}
                />
              </div>
            </>
          )}
        />
      );
    }

    case "devis":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          apres={() => (
            <PanneauLiesParLigne
              titre="Suite donnée"
              vide="Aucune commande ni facture n'est encore issue de ce devis."
              sources={[
                { doctypeLigne: "Sales Order Item", doctypeParent: "Sales Order", champ: "prevdoc_docname", slug: "commandes", libelle: "Commande" },
              ]}
              valeur={nom}
              delay={2}
            />
          )}
        />
      );

    case "commandes":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          entete={(ctx) => (
            <>
              <StatusPill status={String(ctx.doc.status ?? "")} />
              {avancementCommande(ctx.doc, true) ? (
                <span className="text-[13px] text-ink-muted">{avancementCommande(ctx.doc, true)}</span>
              ) : null}
            </>
          )}
          apres={(ctx) => (
            <div className="grid gap-6 lg:grid-cols-2">
              <PanneauLiesParLigne
                titre="Livraisons et factures"
                vide="Rien n'est encore parti ni facturé sur cette commande."
                sources={[
                  { doctypeLigne: "Delivery Note Item", doctypeParent: "Delivery Note", champ: "against_sales_order", slug: "bons-livraison", libelle: "Bon de livraison" },
                  { doctypeLigne: "Sales Invoice Item", doctypeParent: "Sales Invoice", champ: "sales_order", slug: "factures-vente", libelle: "Facture" },
                ]}
                valeur={nom}
                delay={2}
              />
              <PanneauOrigines doc={ctx.doc} liens={[{ champ: "prevdoc_docname", slug: "devis", libelle: "Devis" }]} delay={3} />
              {/* Seulement si une ligne se FABRIQUE (nomenclature par défaut) :
                  un négociant ou un cabinet ne le voit jamais. */}
              <PanneauFabricationDeCommande commande={ctx.doc} delay={4} />
            </div>
          )}
        />
      );

    case "commandes-fournisseur":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          entete={(ctx) => (
            <>
              <StatusPill status={String(ctx.doc.status ?? "")} />
              {avancementCommande(ctx.doc, false) ? (
                <span className="text-[13px] text-ink-muted">{avancementCommande(ctx.doc, false)}</span>
              ) : null}
            </>
          )}
          apres={() => (
            <PanneauLiesParLigne
              titre="Réceptions et factures"
              vide="Rien n'est encore reçu ni facturé sur cette commande."
              sources={[
                { doctypeLigne: "Purchase Receipt Item", doctypeParent: "Purchase Receipt", champ: "purchase_order", slug: "receptions", libelle: "Réception" },
                { doctypeLigne: "Purchase Invoice Item", doctypeParent: "Purchase Invoice", champ: "purchase_order", slug: "factures-achat", libelle: "Facture" },
              ]}
              valeur={nom}
              delay={2}
            />
          )}
        />
      );

    case "bons-livraison":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          apres={(ctx) => (
            <div className="grid gap-6 lg:grid-cols-2">
              <PanneauLiesParLigne
                titre="Factures"
                vide="Cette livraison n'est pas encore facturée."
                sources={[{ doctypeLigne: "Sales Invoice Item", doctypeParent: "Sales Invoice", champ: "delivery_note", slug: "factures-vente", libelle: "Facture" }]}
                valeur={nom}
                delay={2}
              />
              <PanneauOrigines doc={ctx.doc} liens={[{ champ: "against_sales_order", slug: "commandes", libelle: "Commande" }]} delay={3} />
            </div>
          )}
        />
      );

    case "receptions":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          apres={(ctx) => (
            <div className="grid gap-6 lg:grid-cols-2">
              <PanneauLiesParLigne
                titre="Factures"
                vide="Cette réception n'est pas encore facturée."
                sources={[{ doctypeLigne: "Purchase Invoice Item", doctypeParent: "Purchase Invoice", champ: "purchase_receipt", slug: "factures-achat", libelle: "Facture" }]}
                valeur={nom}
                delay={2}
              />
              <PanneauOrigines doc={ctx.doc} liens={[{ champ: "purchase_order", slug: "commandes-fournisseur", libelle: "Commande fournisseur" }]} delay={3} />
            </div>
          )}
        />
      );

    case "paiements":
      return <DocumentErp slug={slug} nom={nom} apres={(ctx) => <PanneauReferencesPaiement doc={ctx.doc} delay={2} />} />;

    case "clients":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          actions={(ctx) => (
            <>
              <Button
                variant="primary"
                icon={FileText}
                disabled={ctx.action !== null}
                onClick={() => router.push(`/erp/devis/nouveau?quotation_to=Customer&party_name=${encodeURIComponent(nom)}&depuis=fiche`)}
              >
                Nouveau devis
              </Button>
              <Button
                variant="secondary"
                icon={Receipt}
                disabled={ctx.action !== null}
                onClick={() => router.push(`/erp/factures-vente/nouveau?customer=${encodeURIComponent(nom)}&depuis=fiche`)}
              >
                Nouvelle facture
              </Button>
              {contact(ctx, "email_id", ["mobile_no"])}
            </>
          )}
          apres={() => (
            <div className="grid gap-6 lg:grid-cols-2">
              <PanneauDocumentsDuTiers
                titre="Factures"
                vide="Aucune facture pour ce client."
                doctype="Sales Invoice"
                slug="factures-vente"
                filtres={{ customer: nom }}
                champs={["posting_date", "status", "grand_total", "outstanding_amount", "docstatus"]}
                encours
                delay={2}
              />
              <PanneauDocumentsDuTiers
                titre="Devis"
                vide="Aucun devis pour ce client."
                doctype="Quotation"
                slug="devis"
                filtres={{ party_name: nom, quotation_to: "Customer" }}
                champs={["transaction_date", "status", "grand_total"]}
                delay={3}
              />
              <PanneauDocumentsDuTiers
                titre="Commandes"
                vide="Aucune commande pour ce client."
                doctype="Sales Order"
                slug="commandes"
                filtres={{ customer: nom }}
                champs={["transaction_date", "status", "grand_total"]}
                delay={4}
              />
            </div>
          )}
        />
      );

    case "fournisseurs":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          actions={(ctx) => (
            <>
              <Button
                variant="primary"
                icon={Receipt}
                disabled={ctx.action !== null}
                onClick={() => router.push(`/erp/factures-achat/nouveau?supplier=${encodeURIComponent(nom)}&depuis=fiche`)}
              >
                Nouvelle facture d&apos;achat
              </Button>
              <Button
                variant="secondary"
                icon={ShoppingBag}
                disabled={ctx.action !== null}
                onClick={() => router.push(`/erp/commandes-fournisseur/nouveau?supplier=${encodeURIComponent(nom)}&depuis=fiche`)}
              >
                Nouvelle commande
              </Button>
              {contact(ctx, "email_id", ["mobile_no"])}
            </>
          )}
          apres={() => (
            <div className="grid gap-6 lg:grid-cols-2">
              <PanneauDocumentsDuTiers
                titre="Factures d'achat"
                vide="Aucune facture de ce fournisseur."
                doctype="Purchase Invoice"
                slug="factures-achat"
                filtres={{ supplier: nom }}
                champs={["posting_date", "status", "grand_total", "outstanding_amount", "docstatus"]}
                encours
                regler
                delay={2}
              />
              <PanneauDocumentsDuTiers
                titre="Commandes"
                vide="Aucune commande passée à ce fournisseur."
                doctype="Purchase Order"
                slug="commandes-fournisseur"
                filtres={{ supplier: nom }}
                champs={["transaction_date", "status", "grand_total"]}
                delay={3}
              />
            </div>
          )}
        />
      );

    case "articles":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          apres={(ctx) => (
            <div className="grid gap-6 lg:grid-cols-2">
              {ctx.doc.is_stock_item ? <PanneauStock article={nom} delay={2} /> : null}
              <PanneauPrix article={nom} delay={3} />
            </div>
          )}
        />
      );

    // ── L'atelier (13/10/2026) : lancer, pointer, déclarer ───────────────────
    case "nomenclatures":
      return <FicheNomenclature nom={nom} />;
    case "ordres-fabrication":
      return <FicheOrdreDeFabrication nom={nom} />;
    case "fiches-travail":
      return <FicheDeTravail nom={nom} />;

    default:
      return <DocumentErp slug={slug} nom={nom} />;
  }
}

// ── Encaisser une facture ───────────────────────────────────────────────────

function aujourdhui(): string {
  return new Date().toISOString().slice(0, 10);
}

function CarteEncaissement({
  doctype,
  ctx,
  onFerme,
}: {
  doctype: "Sales Invoice" | "Purchase Invoice";
  ctx: ContexteFiche;
  onFerme: () => void;
}) {
  const id = useId();
  const reste = resteAEncaisser(ctx.doc);
  const [montant, setMontant] = useState(String(reste));
  const [date, setDate] = useState(aujourdhui());
  const [modes, setModes] = useState<{ name: string; type: string }[] | null>(null);
  const [mode, setMode] = useState("");
  const [reference, setReference] = useState("");
  const [resultat, setResultat] = useState<{ paiement: string; valide: boolean; motif?: string } | null>(null);
  const vente = doctype === "Sales Invoice";
  const enCours = ctx.action === "encaisser";

  useEffect(() => {
    let annule = false;
    listerDocuments("Mode of Payment", { champs: ["type"], filtres: { enabled: 1 }, limite: 20 })
      .then((l) => {
        if (annule) return;
        const liste = l.map((m) => ({ name: m.name, type: String(m.type ?? "") }));
        setModes(liste);
        // Le virement d'abord : c'est ainsi qu'une PME est payée neuf fois sur dix.
        setMode((m) => m || liste.find((x) => x.name === "Wire Transfer")?.name || liste[0]?.name || "");
      })
      .catch(() => {
        if (!annule) setModes([]);
      });
    return () => {
      annule = true;
    };
  }, []);

  const typeMode = modes?.find((m) => m.name === mode)?.type ?? "";
  // ERPNext exige une référence pour tout paiement bancaire — pas pour les
  // espèces. Le demander ici évite le refus anglais à la validation.
  const referenceRequise = typeMode !== "Cash";
  const montantNombre = Number(montant);
  const pret =
    montantNombre > 0 && montantNombre <= reste + 0.005 && /^\d{4}-\d{2}-\d{2}$/.test(date) && (!referenceRequise || reference.trim());

  function confirmer() {
    setResultat(null);
    void ctx.executer("encaisser", async () => {
      const r = await encaisser(doctype, ctx.doc.name, {
        montant: montantNombre,
        date,
        mode: mode || undefined,
        reference: reference.trim() || undefined,
        dateReference: referenceRequise ? date : undefined,
      });
      setResultat(r);
      // `executer` relit la facture : l'état et le reste à encaisser se mettent
      // à jour d'eux-mêmes après un paiement validé.
    });
  }

  if (resultat) {
    return (
      <Section title={vente ? "Encaissement" : "Règlement"} delay={1}>
        <div className="space-y-3">
          <p className={`flex items-start gap-2 text-[13px] ${resultat.valide ? "text-ink" : "text-ink"}`}>
            <Check className={`mt-0.5 size-4 shrink-0 ${resultat.valide ? "text-[var(--color-ok)]" : "text-[var(--color-warn)]"}`} />
            <span>
              {resultat.valide ? (
                <>
                  Paiement <span className="font-medium">{resultat.paiement}</span> validé : la facture est à jour.
                </>
              ) : (
                <>
                  Le paiement <span className="font-medium">{resultat.paiement}</span> est enregistré en brouillon mais n&apos;a pas pu être
                  validé : {resultat.motif}
                </>
              )}
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" icon={Wallet} onClick={() => window.location.assign(`/erp/paiements/${encodeURIComponent(resultat.paiement)}`)}>
              Ouvrir le paiement
            </Button>
            <Button variant="ghost" onClick={onFerme}>
              Fermer
            </Button>
          </div>
        </div>
      </Section>
    );
  }

  return (
    <Section
      title={vente ? "Encaisser cette facture" : "Régler cette facture"}
      description={`${formaterEuros(reste)} ${vente ? "restent à encaisser" : "restent à régler"}. Le paiement est validé et lettré aussitôt : la facture passe « Payée » quand tout est reçu.`}
      delay={1}
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor={`${id}-montant`} className="block text-[13px] font-medium text-ink">
              Montant {vente ? "reçu" : "réglé"} (€)
            </label>
            <input
              id={`${id}-montant`}
              type="number"
              min={0}
              max={reste}
              step="0.01"
              value={montant}
              onChange={(e) => setMontant(e.target.value)}
              className={inputClasses(montantNombre <= 0 || montantNombre > reste + 0.005)}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${id}-date`} className="block text-[13px] font-medium text-ink">
              Date
            </label>
            <input id={`${id}-date`} type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClasses(false)} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${id}-mode`} className="block text-[13px] font-medium text-ink">
              Mode
            </label>
            <Select id={`${id}-mode`} invalid={false} value={mode} onChange={(e) => setMode(e.target.value)} disabled={modes === null}>
              {modes === null ? <option value="">Chargement…</option> : null}
              {(modes ?? []).map((m) => (
                <option key={m.name} value={m.name}>
                  {libelleMode(m.name)}
                </option>
              ))}
            </Select>
          </div>
          {referenceRequise ? (
            <div className="space-y-1.5">
              <label htmlFor={`${id}-ref`} className="block text-[13px] font-medium text-ink">
                Référence <span className="text-accent">*</span>
              </label>
              <input
                id={`${id}-ref`}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="N° de virement, de chèque…"
                className={inputClasses(false)}
              />
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onFerme} disabled={enCours}>
            Annuler
          </Button>
          <Button variant="primary" icon={Wallet} onClick={confirmer} disabled={!pret || enCours}>
            {enCours ? "Enregistrement…" : `Confirmer ${formaterEuros(montantNombre || 0)}`}
          </Button>
        </div>
      </div>
    </Section>
  );
}

// ── Panneaux ────────────────────────────────────────────────────────────────

function Vide({ children }: { children: React.ReactNode }) {
  return <p className="px-5 py-4 text-[13px] text-ink-muted">{children}</p>;
}

/**
 * ⚠️  `version` : sans elle, le panneau n'était lu qu'à l'ouverture de la page.
 *     Après un encaissement, la facture passait « Payée » au-dessus d'un
 *     « Aucun paiement imputé » resté affiché jusqu'au rechargement (relevé le
 *     13/10/2026).
 */
function PanneauPaiements({ doctype, nom, vente, delay, version }: { doctype: string; nom: string; vente: boolean; delay: number; version: string }) {
  const [paiements, setPaiements] = useState<PaiementImpute[] | null>(null);

  useEffect(() => {
    let annule = false;
    paiementsDe(doctype, nom)
      .then((l) => {
        if (!annule) setPaiements(l);
      })
      .catch(() => {
        if (!annule) setPaiements([]);
      });
    return () => {
      annule = true;
    };
  }, [doctype, nom, version]);

  return (
    <Section title={vente ? "Paiements reçus" : "Règlements"} delay={delay} flush>
      {paiements === null ? (
        <Vide>Chargement…</Vide>
      ) : paiements.length === 0 ? (
        <Vide>Aucun paiement imputé sur cette facture.</Vide>
      ) : (
        <ul className="divide-y divide-line">
          {paiements.map((p) => (
            <li key={p.paiement} className="flex items-center gap-3 px-5 py-2.5">
              <Link href={`/erp/paiements/${encodeURIComponent(p.paiement)}`} className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink hover:underline">
                {p.paiement}
              </Link>
              <span className="text-xs text-ink-muted">
                {formaterDate(p.date)}
                {p.mode ? ` · ${libelleMode(p.mode)}` : ""}
              </span>
              <span className="text-[13px] font-medium tabular-nums text-ink">{formaterEuros(p.montant)}</span>
              {p.docstatus === 0 ? <StatusPill status="Draft" /> : null}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Les documents d'origine cités par les lignes — commande, livraison, devis. */
function PanneauOrigines({
  doc,
  liens,
  delay,
}: {
  doc: DocumentFrappe;
  liens: { champ: string; slug: string; libelle: string }[];
  delay: number;
}) {
  const origines = liens.flatMap((l) => originesDesLignes(doc, l.champ).map((nom) => ({ ...l, nom })));
  if (origines.length === 0) return null;
  return (
    <Section title="Origine" delay={delay} flush>
      <ul className="divide-y divide-line">
        {origines.map((o) => (
          <li key={`${o.slug}/${o.nom}`} className="flex items-center gap-3 px-5 py-2.5">
            <span className="text-xs text-ink-muted">{o.libelle}</span>
            <Link href={`/erp/${o.slug}/${encodeURIComponent(o.nom)}`} className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink hover:underline">
              {o.nom}
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

interface SourceLiee {
  doctypeLigne: string;
  doctypeParent: string;
  champ: string;
  slug: string;
  libelle: string;
}

/** Les documents dont une LIGNE pointe celui-ci : livraisons d'une commande, factures d'une livraison. */
function PanneauLiesParLigne({
  titre,
  vide,
  sources,
  valeur,
  delay,
}: {
  titre: string;
  vide: string;
  sources: SourceLiee[];
  valeur: string;
  delay: number;
}) {
  const [lies, setLies] = useState<(DocumentFrappe & { _slug: string; _libelle: string })[] | null>(null);

  useEffect(() => {
    let annule = false;
    Promise.all(
      sources.map(async (s) => {
        const noms = await parentsParLigne(s.doctypeLigne, s.doctypeParent, s.champ, valeur).catch(() => [] as string[]);
        const docs = await documentsNommes(s.doctypeParent, noms, ["status", "posting_date", "transaction_date", "grand_total", "docstatus"]).catch(
          () => [] as DocumentFrappe[],
        );
        return docs.map((d) => ({ ...d, _slug: s.slug, _libelle: s.libelle }));
      }),
    ).then((listes) => {
      if (!annule) setLies(listes.flat());
    });
    return () => {
      annule = true;
    };
    // `sources` est un littéral du parent : sérialisé.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(sources), valeur]);

  return (
    <Section title={titre} delay={delay} flush>
      {lies === null ? (
        <Vide>Chargement…</Vide>
      ) : lies.length === 0 ? (
        <Vide>{vide}</Vide>
      ) : (
        <ul className="divide-y divide-line">
          {lies.map((d) => (
            <li key={`${d._slug}/${d.name}`} className="flex items-center gap-3 px-5 py-2.5">
              <span className="w-28 shrink-0 text-xs text-ink-muted">{d._libelle}</span>
              <Link href={`/erp/${d._slug}/${encodeURIComponent(d.name)}`} className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink hover:underline">
                {d.name}
              </Link>
              <span className="text-xs text-ink-muted">{formaterDate(d.posting_date ?? d.transaction_date)}</span>
              {typeof d.grand_total === "number" ? (
                <span className="text-[13px] font-medium tabular-nums text-ink">{formaterEuros(d.grand_total)}</span>
              ) : null}
              <StatusPill status={typeof d.status === "string" && d.status ? d.status : ["Draft", "Submitted", "Cancelled"][Number(d.docstatus) || 0]} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Les documents d'un client ou d'un fournisseur, avec son encours. */
function PanneauDocumentsDuTiers({
  titre,
  vide,
  doctype,
  slug,
  filtres,
  champs,
  encours = false,
  regler = false,
  delay,
}: {
  titre: string;
  vide: string;
  doctype: string;
  slug: string;
  filtres: Record<string, unknown>;
  champs: string[];
  /** Additionne ce qu'il reste à encaisser sur les factures validées. */
  encours?: boolean;
  regler?: boolean;
  delay: number;
}) {
  const [documents, setDocuments] = useState<DocumentFrappe[] | null>(null);

  useEffect(() => {
    let annule = false;
    listerDocuments(doctype, { champs, filtres, triPar: "creation", sens: "desc", limite: 30 })
      .then((l) => {
        if (!annule) setDocuments(l);
      })
      .catch(() => {
        if (!annule) setDocuments([]);
      });
    return () => {
      annule = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doctype, JSON.stringify(filtres), champs.join(",")]);

  const reste = encours
    ? (documents ?? []).filter((d) => d.docstatus === 1).reduce((s, d) => s + (Number(d.outstanding_amount) || 0), 0)
    : 0;

  return (
    <Section
      title={titre}
      description={
        documents === null
          ? undefined
          : encours && reste > 0
            ? `${formaterEuros(reste)} ${regler ? "à régler" : "à encaisser"} sur les factures validées.`
            : documents.length > 0
              ? `${documents.length} ${documents.length > 1 ? "documents" : "document"}${documents.length >= 30 ? " (les 30 derniers)" : ""}`
              : undefined
      }
      delay={delay}
      flush
    >
      {documents === null ? (
        <Vide>Chargement…</Vide>
      ) : documents.length === 0 ? (
        <Vide>{vide}</Vide>
      ) : (
        <ul className="divide-y divide-line">
          {documents.map((d) => (
            <li key={d.name} className="flex items-center gap-3 px-5 py-2.5">
              <Link href={`/erp/${slug}/${encodeURIComponent(d.name)}`} className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink hover:underline">
                {d.name}
              </Link>
              <span className="text-xs text-ink-muted">{formaterDate(d.posting_date ?? d.transaction_date)}</span>
              {typeof d.grand_total === "number" ? (
                <span className="text-[13px] font-medium tabular-nums text-ink">{formaterEuros(d.grand_total)}</span>
              ) : null}
              <StatusPill status={typeof d.status === "string" && d.status ? d.status : ["Draft", "Submitted", "Cancelled"][Number(d.docstatus) || 0]} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Les factures qu'un paiement solde, lues dans sa table de références. */
function PanneauReferencesPaiement({ doc, delay }: { doc: DocumentFrappe; delay: number }) {
  const references = Array.isArray(doc.references) ? (doc.references as Record<string, unknown>[]) : [];
  if (references.length === 0) return null;
  const slugDe = (doctype: string) =>
    ({ "Sales Invoice": "factures-vente", "Purchase Invoice": "factures-achat", "Sales Order": "commandes", "Purchase Order": "commandes-fournisseur" })[doctype];
  return (
    <Section title="Imputé sur" delay={delay} flush>
      <ul className="divide-y divide-line">
        {references.map((r, i) => {
          const doctype = String(r.reference_doctype ?? "");
          const nom = String(r.reference_name ?? "");
          const slug = slugDe(doctype);
          return (
            <li key={`${nom}-${i}`} className="flex items-center gap-3 px-5 py-2.5">
              {slug ? (
                <Link href={`/erp/${slug}/${encodeURIComponent(nom)}`} className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink hover:underline">
                  {nom}
                </Link>
              ) : (
                <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{nom}</span>
              )}
              <span className="text-[13px] font-medium tabular-nums text-ink">{formaterEuros(Number(r.allocated_amount) || 0)}</span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function PanneauStock({ article, delay }: { article: string; delay: number }) {
  const router = useRouter();
  const [stock, setStock] = useState<StockEntrepot[] | null>(null);

  useEffect(() => {
    let annule = false;
    stockDe(article)
      .then((l) => {
        if (!annule) setStock(l);
      })
      .catch(() => {
        if (!annule) setStock([]);
      });
    return () => {
      annule = true;
    };
  }, [article]);

  const total = (stock ?? []).reduce((s, e) => s + e.disponible, 0);
  return (
    <Section
      title="Stock"
      description={stock === null ? undefined : `${total.toLocaleString("fr-FR")} en stock, tous entrepôts.`}
      delay={delay}
      flush
      action={
        <Button variant="secondary" icon={Plus} onClick={() => router.push("/erp/mouvements-stock/nouveau")}>
          Mouvement
        </Button>
      }
    >
      {stock === null ? (
        <Vide>Chargement…</Vide>
      ) : stock.length === 0 ? (
        <Vide>Aucun mouvement enregistré : le stock de cet article est inconnu.</Vide>
      ) : (
        <ul className="divide-y divide-line">
          {stock.map((e) => (
            <li key={e.entrepot} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
              <span className="min-w-0 flex-1 truncate text-ink">{e.entrepot}</span>
              {e.reservee > 0 ? <span className="text-xs text-ink-muted">{e.reservee.toLocaleString("fr-FR")} réservé</span> : null}
              <span className="font-medium tabular-nums text-ink">{e.disponible.toLocaleString("fr-FR")}</span>
              {e.valeur > 0 ? <span className="text-xs tabular-nums text-ink-muted">{formaterEuros(e.valeur)}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function PanneauPrix({ article, delay }: { article: string; delay: number }) {
  const [prix, setPrix] = useState<{ liste: string; prix: number; vente: boolean }[] | null>(null);

  useEffect(() => {
    let annule = false;
    prixDe(article)
      .then((l) => {
        if (!annule) setPrix(l);
      })
      .catch(() => {
        if (!annule) setPrix([]);
      });
    return () => {
      annule = true;
    };
  }, [article]);

  return (
    <Section title="Prix" delay={delay} flush>
      {prix === null ? (
        <Vide>Chargement…</Vide>
      ) : prix.length === 0 ? (
        <Vide>Aucun prix enregistré : le prix se saisit sur chaque devis. Le « prix de vente indicatif » de la fiche sert de proposition.</Vide>
      ) : (
        <ul className="divide-y divide-line">
          {prix.map((p) => (
            <li key={p.liste} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
              <span className="min-w-0 flex-1 truncate text-ink">{p.liste}</span>
              <span className="text-xs text-ink-muted">{p.vente ? "vente" : "achat"}</span>
              <span className="font-medium tabular-nums text-ink">{formaterEuros(p.prix)}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

// Icônes importées pour les gabarits qui les réclament au registre : `ShoppingCart`
// reste ici pour la carte « Commandes » de l'accueil.
void ShoppingCart;
