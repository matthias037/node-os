"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Handshake, Landmark, Mail, MessageCircle, Phone, Plus, UserPlus } from "lucide-react";

import { DocumentErp, type ContexteFiche } from "@/components/erp/document-view";
import { PanneauCommandesClient } from "@/components/erp/gpao/panneaux";
import { Button } from "@/components/erp/button";
import { Section } from "@/components/erp/section";
import { inputClasses } from "@/components/erp/field";
import { ChangerEtat } from "@/components/crm/changer-etat";
import { ChoisirCouleur } from "@/components/crm/choisir-couleur";
import { RegistreDeLaFiche } from "@/components/crm/registre-de-la-fiche";
import {
  HistoriqueEtats,
  PanneauAffairesDuContact,
  PanneauDevis,
  PanneauInterlocuteurs,
  PanneauLies,
  PanneauNotes,
  PanneauRelances,
  Rattachement,
} from "@/components/crm/panneaux";
import { convertirPisteEnAffaire, listerDocuments, mettreAJourDocument, type DocumentFrappe } from "@/lib/erp/api";
import { CHAMP_ADRESSE } from "@/config/crm-champs";
import { bougeEnClair } from "@/lib/marches/pastille";
import { ressourceParSlug } from "@/config/ressources";
import { useRessourceDuSite } from "@/lib/erp/champs-maison";
import { lienWhatsAppDuContact } from "@/lib/whatsapp";

/**
 * La fiche d'un document du CRM : la fiche générique, plus ce qu'un CRM y met.
 *
 * ── Ce que chaque fiche offre, et pourquoi ──────────────────────────────────
 *
 *   Piste          convertir en affaire (le geste qui fait avancer), changer
 *                  l'état, appeler, écrire ; relances et notes rattachées ;
 *                  « Compléter » depuis le registre des entreprises.
 *   Affaire        changer l'étape (gagnée, perdue avec motif), créer un devis ;
 *                  interlocuteurs, devis, relances, notes.
 *   Entreprise     nouvelle affaire, nouvel interlocuteur ; ses affaires, ses
 *                  pistes, ses interlocuteurs ; « Compléter » aussi.
 *   Interlocuteur  appeler, écrire, nouvelle affaire ; ses affaires.
 *   Relance        marquer faite ; la fiche à laquelle elle se rattache.
 *
 * Aucun de ces gestes n'existait : une fiche se lisait, se modifiait, se
 * supprimait. Tout le reste supposait de naviguer et de retaper — le
 * propriétaire l'a résumé le 16/09/2026 : « il manque énormément de boutons
 * d'action divers ».
 *
 * ⚠️  La DA ne change pas : mêmes `Section`, mêmes `Button`, mêmes pastilles.
 *     Une seule action `primary` par fiche.
 */
export function FicheCrm({
  slug,
  nom,
  messagerie,
  erp,
  marches = false,
  registre = false,
}: {
  slug: string;
  nom: string;
  /** Le forfait comprend la messagerie : « Écrire » ouvre le composeur interne. */
  messagerie: boolean;
  /** Le forfait comprend la gestion : « Créer un devis » a un endroit où mener. */
  erp: boolean;
  /** Les marchés publics sont ouverts à cet espace : une affaire peut en venir. */
  marches?: boolean;
  /** « Compléter » depuis le registre des entreprises est ouvert à cet espace. */
  registre?: boolean;
}) {
  const router = useRouter();
  // Sans la couleur tant que le site ne porte pas le champ (voir `lib/erp/champs-maison`).
  const { ressource } = useRessourceDuSite(ressourceParSlug(slug)!);
  const [conversion, setConversion] = useState(false);

  function ecrire(email: string) {
    if (messagerie) router.push(`/mail?composer=1&a=${encodeURIComponent(email)}`);
    else window.location.assign(`mailto:${email}`);
  }

  function appeler(numero: string) {
    window.location.assign(`tel:${numero.replace(/\s+/g, "")}`);
  }

  /** Appeler et écrire, quand la fiche porte un numéro ou une adresse. */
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

  switch (slug) {
    case "pistes":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          entete={(ctx) => (
            <>
              <ChangerEtat ressource={ressource} ctx={ctx} />
              <ChoisirCouleur ressource={ressource} ctx={ctx} />
            </>
          )}
          actions={(ctx) => (
            <>
              {!ctx.doc.converted ? (
                <Button
                  variant="primary"
                  icon={Handshake}
                  disabled={ctx.action !== null}
                  onClick={() => setConversion((c) => !c)}
                >
                  Convertir en affaire
                </Button>
              ) : null}
              {contact(ctx, "email", ["mobile_no", "phone"])}
            </>
          )}
          apres={(ctx) => (
            <>
              {ctx.doc.converted ? <AffaireIssueDeLaPiste piste={nom} /> : null}
              {conversion && !ctx.doc.converted ? (
                <ConversionPiste ctx={ctx} onFerme={() => setConversion(false)} />
              ) : null}
              {registre ? (
                // L'adresse ne s'écrit que si le site porte ses champs (voir `lib/erp/champs-maison`).
                <RegistreDeLaFiche cible="piste" nom={nom} doc={ctx.doc} avecAdresse={Boolean(ressource.champsMaison?.includes(CHAMP_ADRESSE))} />
              ) : null}
              <div className="grid gap-6 lg:grid-cols-2">
                <PanneauRelances doctype="CRM Lead" nom={nom} delay={2} />
                <PanneauNotes doctype="CRM Lead" nom={nom} delay={3} />
              </div>
              <HistoriqueEtats journal={ctx.doc.status_change_log} delay={4} />
            </>
          )}
        />
      );

    case "affaires":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          entete={(ctx) => <ChangerEtat ressource={ressource} ctx={ctx} />}
          actions={(ctx) => (
            <>
              {erp ? (
                <Button
                  variant="primary"
                  icon={Plus}
                  disabled={ctx.action !== null}
                  onClick={() => router.push(`/erp/devis/nouveau?affaire=${encodeURIComponent(nom)}`)}
                >
                  Créer un devis
                </Button>
              ) : null}
              {contact(ctx, "email", ["mobile_no", "phone"])}
            </>
          )}
          apres={(ctx) => (
            <>
              {typeof ctx.doc.lead === "string" && ctx.doc.lead ? (
                <p className="text-[13px] text-ink-muted">
                  Créée depuis la piste{" "}
                  <Link href={`/crm/pistes/${encodeURIComponent(ctx.doc.lead)}`} className="font-medium text-ink hover:underline">
                    {String(ctx.doc.lead_name || ctx.doc.lead)}
                  </Link>
                  .
                </p>
              ) : null}
              {marches ? <MarcheDeLAffaire affaire={nom} /> : null}
              <div className="grid gap-6 lg:grid-cols-2">
                <PanneauInterlocuteurs
                  affaire={nom}
                  contacts={Array.isArray(ctx.doc.contacts) ? (ctx.doc.contacts as never[]) : []}
                  recharger={ctx.recharger}
                  delay={2}
                />
                {erp ? <PanneauDevis affaire={nom} delay={3} /> : null}
                {/* Les commandes du client et leur fabrication (GPAO,
                    16/10/2026) : « où en est ma commande ? » sans appeler
                    l'atelier. Rien ne s'affiche sans commande lisible. */}
                {erp && typeof ctx.doc.organization === "string" ? (
                  <PanneauCommandesClient entreprise={ctx.doc.organization} delay={3} />
                ) : null}
                <PanneauRelances doctype="CRM Deal" nom={nom} delay={4} />
                <PanneauNotes doctype="CRM Deal" nom={nom} delay={5} />
              </div>
              <HistoriqueEtats journal={ctx.doc.status_change_log} delay={6} />
            </>
          )}
        />
      );

    case "entreprises":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          actions={(ctx) => (
            <>
              <Button
                variant="primary"
                icon={Handshake}
                disabled={ctx.action !== null}
                onClick={() => router.push(`/crm/affaires/nouveau?organization=${encodeURIComponent(nom)}&depuis=fiche`)}
              >
                Nouvelle affaire
              </Button>
              <Button
                variant="secondary"
                icon={UserPlus}
                disabled={ctx.action !== null}
                onClick={() => router.push(`/crm/interlocuteurs/nouveau?company_name=${encodeURIComponent(nom)}&depuis=fiche`)}
              >
                Nouvel interlocuteur
              </Button>
            </>
          )}
          apres={(ctx) => (
            <>
              {registre ? <RegistreDeLaFiche cible="entreprise" nom={nom} doc={ctx.doc} avecAdresse={false} /> : null}
              <div className="grid gap-6 lg:grid-cols-2">
                <PanneauLies
                  titre="Affaires"
                  vide="Aucune affaire avec cette entreprise. La première se crée depuis le bouton ci-dessus."
                  doctype="CRM Deal"
                  filtres={{ organization: nom }}
                  champs={["organization", "status", "expected_deal_value", "next_step"]}
                  ligne={(d) => ({
                    titre: String(d.next_step || d.name),
                    sousTitre: d.next_step ? d.name : undefined,
                    etat: String(d.status ?? ""),
                    montant: Number(d.expected_deal_value) || 0,
                  })}
                  delay={2}
                />
                <PanneauLies
                  titre="Interlocuteurs"
                  vide="Personne rattachée à cette entreprise dans le carnet."
                  doctype="Contact"
                  filtres={{ company_name: nom }}
                  champs={["full_name", "email_id", "mobile_no", "designation"]}
                  ligne={(d) => ({
                    titre: String(d.full_name || d.name),
                    sousTitre: [d.designation, d.email_id, d.mobile_no].filter(Boolean).join(" · ") || undefined,
                  })}
                  delay={3}
                />
                <PanneauLies
                  titre="Pistes"
                  vide="Aucune piste ne cite cette entreprise."
                  doctype="CRM Lead"
                  filtres={{ organization: nom }}
                  champs={["lead_name", "status", "email", "mobile_no"]}
                  ligne={(d) => ({
                    titre: String(d.lead_name || d.name),
                    sousTitre: [d.email, d.mobile_no].filter(Boolean).join(" · ") || undefined,
                    etat: String(d.status ?? ""),
                  })}
                  delay={4}
                />
                {erp ? <PanneauCommandesClient entreprise={nom} delay={5} /> : null}
              </div>
            </>
          )}
        />
      );

    case "interlocuteurs":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          actions={(ctx) => (
            <>
              <Button
                variant="primary"
                icon={Handshake}
                disabled={ctx.action !== null}
                onClick={() => router.push(`/crm/affaires/nouveau?contact=${encodeURIComponent(nom)}&depuis=fiche`)}
              >
                Nouvelle affaire
              </Button>
              {contact(ctx, "email_id", ["mobile_no", "phone"])}
            </>
          )}
          apres={(ctx) => (
            <div className="grid gap-6 lg:grid-cols-2">
              <PanneauAffairesDuContact contact={nom} delay={2} />
              {typeof ctx.doc.email_id === "string" && ctx.doc.email_id ? (
                <PanneauLies
                  titre="Pistes"
                  vide="Aucune piste à cette adresse."
                  doctype="CRM Lead"
                  filtres={{ email: ctx.doc.email_id }}
                  champs={["lead_name", "status", "organization"]}
                  ligne={(d) => ({
                    titre: String(d.lead_name || d.name),
                    sousTitre: d.organization ? String(d.organization) : undefined,
                    etat: String(d.status ?? ""),
                  })}
                  delay={3}
                />
              ) : null}
            </div>
          )}
        />
      );

    case "relances":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          actions={(ctx) => {
            const faite = String(ctx.doc.status) === "Done";
            return (
              <Button
                variant={faite ? "secondary" : "primary"}
                icon={Check}
                disabled={ctx.action !== null}
                onClick={() =>
                  void ctx.executer("relance", () =>
                    mettreAJourDocument("CRM Task", nom, { status: faite ? "Todo" : "Done" }).then(() => undefined),
                  )
                }
              >
                {ctx.action === "relance" ? "Enregistrement…" : faite ? "Rouvrir" : "Marquer faite"}
              </Button>
            );
          }}
          apres={(ctx) => <Rattachement doc={ctx.doc} delay={2} />}
        />
      );

    case "notes":
      return <DocumentErp slug={slug} nom={nom} apres={(ctx) => <Rattachement doc={ctx.doc} delay={2} />} />;

    default:
      return <DocumentErp slug={slug} nom={nom} />;
  }
}

/**
 * Convertir une piste en affaire — l'encart, sous la fiche.
 *
 * Frappe fait le travail de fond : il crée l'interlocuteur (ou retrouve celui
 * qui porte cet e-mail), inscrit l'entreprise au carnet si elle n'y est pas,
 * ouvre l'affaire et marque la piste. On lui confie en plus ce que l'on sait
 * déjà de la vente : le montant attendu et l'échéance, pour que l'affaire
 * arrive au tableau avec son poids.
 */
function ConversionPiste({ ctx, onFerme }: { ctx: ContexteFiche; onFerme: () => void }) {
  const router = useRouter();
  const id = useId();
  const [montant, setMontant] = useState("");
  const [echeance, setEcheance] = useState("");
  const entreprise = String(ctx.doc.organization ?? "").trim();
  const personne = String(ctx.doc.lead_name ?? "").trim();
  const enCours = ctx.action === "convertir";

  function convertir() {
    void ctx.executer("convertir", async () => {
      const affaire: Record<string, unknown> = {};
      if (Number(montant) > 0) affaire.expected_deal_value = Number(montant);
      if (/^\d{4}-\d{2}-\d{2}$/.test(echeance)) affaire.expected_closure_date = echeance;
      const cree = await convertirPisteEnAffaire(ctx.doc.name, affaire);
      router.push(`/crm/affaires/${encodeURIComponent(cree)}`);
    });
  }

  return (
    <Section title="Convertir en affaire" delay={1}>
      <div className="space-y-4">
        <p className="text-[13px] leading-relaxed text-ink-muted">
          {entreprise ? (
            <>
              L&apos;entreprise <span className="font-medium text-ink">{entreprise}</span> sera inscrite au
              carnet si elle n&apos;y est pas encore,{" "}
            </>
          ) : (
            <>Cette piste ne nomme aucune entreprise : l&apos;affaire s&apos;ouvrira sans, vous pourrez la rattacher ensuite. </>
          )}
          {personne ? (
            <>
              <span className="font-medium text-ink">{personne}</span> deviendra son interlocuteur,{" "}
            </>
          ) : null}
          et la piste passera « Qualifiée ».
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor={`${id}-montant`} className="block text-[13px] font-medium text-ink">
              Montant attendu (€)
            </label>
            <input
              id={`${id}-montant`}
              type="number"
              min={0}
              step="any"
              value={montant}
              onChange={(e) => setMontant(e.target.value)}
              placeholder="Facultatif"
              className={inputClasses(false)}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${id}-echeance`} className="block text-[13px] font-medium text-ink">
              Échéance
            </label>
            <input
              id={`${id}-echeance`}
              type="date"
              value={echeance}
              onChange={(e) => setEcheance(e.target.value)}
              className={inputClasses(false)}
            />
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onFerme} disabled={enCours}>
            Annuler
          </Button>
          <Button variant="primary" icon={Handshake} onClick={convertir} disabled={enCours}>
            {enCours ? "Conversion…" : "Convertir"}
          </Button>
        </div>
      </div>
    </Section>
  );
}

/**
 * Cette affaire vient d'un marché public : on mène à son dossier.
 *
 * La question est posée à notre serveur (`marches_suivis`), pas à Frappe : une
 * affaire ne porte aucun champ qui dise d'où elle vient. Tant qu'il n'a pas
 * répondu — ou s'il répond que l'affaire ne vient pas d'un marché —, rien ne
 * s'affiche.
 *
 * ⚠️  Monté seulement là où les marchés publics sont ouverts (`marches`) : dans
 *     les autres espaces, la question recevrait « introuvable » à chaque fiche
 *     d'affaire ouverte — un appel pour rien, et une erreur dans la console.
 */
function MarcheDeLAffaire({ affaire }: { affaire: string }) {
  const [marche, setMarche] = useState<{ annonce: string; limite: string | null; bouge: string } | null>(null);

  useEffect(() => {
    let annule = false;
    fetch(`/api/crm/marches/suivis?affaire=${encodeURIComponent(affaire)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((corps: { annonce?: unknown; limite?: unknown; bouge?: { le: unknown; motif: unknown } | null } | null) => {
        if (annule || !corps || typeof corps.annonce !== "string") return;
        // Ce que la veille a vu arriver à l'avis (rectifié, annulé…) : dit ici, car c'est sur l'affaire qu'on travaille.
        setMarche({ annonce: corps.annonce, limite: typeof corps.limite === "string" ? corps.limite : null, bouge: bougeEnClair(corps.bouge) });
      })
      .catch(() => undefined);
    return () => {
      annule = true;
    };
  }, [affaire]);

  if (!marche) return null;
  return (
    <div className="animate-rise flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
      <Landmark className="size-4 shrink-0 text-accent" />
      <p className="min-w-0 flex-1 text-[13px] text-ink">
        Cette affaire répond à un marché public <span className="font-medium">(avis n° {marche.annonce})</span>. Ses étapes sont dans les relances ci-dessous.
      </p>
      {/* Une pastille écrite ici, et non celle du kit des connecteurs : la fiche ne charge pas un kit pour un mot. */}
      {marche.bouge ? (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-amber-500" />
          {marche.bouge}
        </span>
      ) : null}
      <Link href={`/crm/marches/${encodeURIComponent(marche.annonce)}`} className="inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:underline">
        Ouvrir le dossier <ArrowRight className="size-3.5" />
      </Link>
    </div>
  );
}

/** La piste est convertie : on mène à l'affaire, au lieu de laisser une fiche figée. */
function AffaireIssueDeLaPiste({ piste }: { piste: string }) {
  const [affaire, setAffaire] = useState<DocumentFrappe | null | undefined>(undefined);

  useEffect(() => {
    let annule = false;
    listerDocuments("CRM Deal", { champs: ["organization", "status"], filtres: { lead: piste }, limite: 1 })
      .then((l) => {
        if (!annule) setAffaire(l[0] ?? null);
      })
      .catch(() => {
        if (!annule) setAffaire(null);
      });
    return () => {
      annule = true;
    };
  }, [piste]);

  return (
    <div className="animate-rise flex flex-wrap items-center gap-3 rounded-xl border border-line bg-[var(--color-ok)]/10 px-4 py-3">
      <Check className="size-4 shrink-0 text-[var(--color-ok)]" />
      <p className="min-w-0 flex-1 text-[13px] text-ink">
        Cette piste a été convertie en affaire
        {affaire ? (
          <>
            {" "}
            chez <span className="font-medium">{String(affaire.organization || affaire.name)}</span>
          </>
        ) : null}
        .
      </p>
      {affaire ? (
        <Link
          href={`/crm/affaires/${encodeURIComponent(affaire.name)}`}
          className="inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:underline"
        >
          Ouvrir l&apos;affaire <ArrowRight className="size-3.5" />
        </Link>
      ) : null}
    </div>
  );
}
