"use client";

import { useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Circle, Plus, Star, X, type LucideIcon } from "lucide-react";

import { Button } from "@/components/erp/button";
import { Section } from "@/components/erp/section";
import { StatusPill } from "@/components/erp/status-pill";
import { inputClasses } from "@/components/erp/field";
import { LinkField } from "@/components/erp/link-field";
import { formaterEuros } from "@/components/erp/line-items";
import { formaterDate } from "@/components/erp/liste-view";
import { traduireTerme } from "@/lib/erp/lexique";
import {
  affairesDuContact,
  ajouterInterlocuteur,
  creerDocument,
  definirInterlocuteurPrincipal,
  devisDeLAffaire,
  listerDocuments,
  mettreAJourDocument,
  retirerInterlocuteur,
  FrappeError,
  type DevisLie,
  type DocumentFrappe,
} from "@/lib/erp/api";
import { IMPORTANCE_RELANCE, RESSOURCES_CRM, prenomNom } from "@/config/crm";
import { PointImportance } from "@/components/erp/importance";
import { cheminFiche, enHtml } from "@/lib/crm/fiche";
import { useDonneesModifiees } from "@/lib/donnees-modifiees";

/**
 * Ce qui se rattache à une fiche du CRM, sur la fiche elle-même.
 *
 * ── Le point de vue ─────────────────────────────────────────────────────────
 *
 * Un CRM ne se vit pas dans ses listes : il se vit sur la fiche d'une affaire,
 * d'une piste, d'une entreprise. C'est là qu'un commercial arrive après un
 * appel, et là qu'il doit trouver, sans naviguer : ce qu'il reste à faire, ce
 * qui s'est dit, qui est en face, et ce qui a déjà été envoyé. Pipedrive,
 * HubSpot et Attio partagent cette forme — champs d'un côté, activités et liens
 * de l'autre — et c'est elle qui est reprise ici.
 *
 * Chaque panneau lit SES documents rattachés et permet d'en ajouter un sans
 * quitter la page : la prochaine relance, une note d'appel, un interlocuteur.
 * Écrire depuis la fiche au lieu d'ouvrir un formulaire ailleurs, c'est
 * l'essentiel de ce qui sépare un CRM qu'on tient à jour d'un CRM qu'on
 * abandonne.
 *
 * ⚠️  Les écritures passent par le navigateur avec la session de la personne
 *     (`lib/erp/api`), comme le reste des écrans : les permissions de Frappe
 *     restent la seule frontière.
 */

function aujourdhui(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Texte lisible d'un contenu HTML de note — sans jamais l'injecter. */
function texteBrut(html: string): string {
  if (typeof window === "undefined") return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  return (doc.body.textContent ?? "").replace(/\s+/g, " ").trim();
}

function Vide({ children }: { children: React.ReactNode }) {
  return <p className="px-5 py-4 text-[13px] text-ink-muted">{children}</p>;
}

function Refus({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="px-5 pb-3 text-xs text-[var(--color-danger)]">{message}</p>;
}

function messageDe(err: unknown, sinon: string): string {
  return err instanceof FrappeError || err instanceof Error ? err.message : sinon;
}

// ── Relances ────────────────────────────────────────────────────────────────

const A_FAIRE = new Set(["Backlog", "Todo", "In Progress"]);

export function PanneauRelances({
  doctype,
  nom,
  delay = 2,
  surChange,
}: {
  doctype: string;
  nom: string;
  delay?: number;
  /**
   * Les relances viennent d'être lues, cochées ou complétées : qui les résume ailleurs sur la page (l'avancement d'un
   * marché suivi) le sait sans les relire. Doit être STABLE (`useCallback`) : elle est rappelée à chaque changement.
   */
  surChange?: (relances: DocumentFrappe[]) => void;
}) {
  const [relances, setRelances] = useState<DocumentFrappe[] | null>(null);
  const [titre, setTitre] = useState("");
  const [echeance, setEcheance] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const id = useId();

  const charger = useCallback(async () => {
    try {
      setRelances(
        await listerDocuments("CRM Task", {
          champs: ["title", "status", "due_date", "priority", "assigned_to"],
          filtres: { reference_doctype: doctype, reference_docname: nom },
          triPar: "due_date",
          sens: "asc",
          limite: 50,
        }),
      );
    } catch {
      setRelances([]);
    }
  }, [doctype, nom]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger();
  }, [charger]);

  // Y compris l'état « optimiste » d'une coche : l'avancement suit le doigt, et revient avec lui si Frappe refuse.
  useEffect(() => {
    if (relances) surChange?.(relances);
  }, [relances, surChange]);

  async function ajouter() {
    const t = titre.trim();
    if (!t) return;
    setEnvoi(true);
    setRefus(null);
    try {
      await creerDocument("CRM Task", {
        title: t,
        status: "Todo",
        ...(echeance ? { due_date: echeance } : {}),
        reference_doctype: doctype,
        reference_docname: nom,
      });
      setTitre("");
      setEcheance("");
      await charger();
    } catch (err) {
      setRefus(messageDe(err, "La relance n'a pas été ajoutée."));
    } finally {
      setEnvoi(false);
    }
  }

  async function basculer(relance: DocumentFrappe) {
    const faite = String(relance.status) === "Done";
    setRefus(null);
    // Optimiste : la coche répond au doigt, et revient si Frappe refuse.
    setRelances((l) =>
      (l ?? []).map((r) => (r.name === relance.name ? { ...r, status: faite ? "Todo" : "Done" } : r)),
    );
    try {
      await mettreAJourDocument("CRM Task", relance.name, { status: faite ? "Todo" : "Done" });
    } catch (err) {
      setRefus(messageDe(err, "L'état de la relance n'a pas pu changer."));
      await charger();
    }
  }

  const jour = aujourdhui();
  const enAttente = (relances ?? []).filter((r) => A_FAIRE.has(String(r.status)));
  const faites = (relances ?? []).filter((r) => !A_FAIRE.has(String(r.status)));

  return (
    <Section
      title="Relances"
      description={
        relances === null
          ? undefined
          : enAttente.length === 0
            ? "Rien de prévu."
            : `${enAttente.length} à faire.`
      }
      delay={delay}
      flush
    >
      {relances === null ? (
        <Vide>Chargement…</Vide>
      ) : relances.length === 0 ? (
        <Vide>Aucune relance. Notez la prochaine ci-dessous : c&apos;est par oubli qu&apos;une affaire se perd.</Vide>
      ) : (
        <ul className="divide-y divide-line">
          {[...enAttente, ...faites].map((r) => {
            const faite = String(r.status) === "Done";
            const date = typeof r.due_date === "string" ? r.due_date.slice(0, 10) : "";
            const enRetard = !faite && date !== "" && date < jour;
            return (
              <li key={r.name} className="flex items-center gap-3 px-5 py-2.5">
                <button
                  type="button"
                  onClick={() => void basculer(r)}
                  aria-label={faite ? "Rouvrir" : "Marquer faite"}
                  title={faite ? "Rouvrir" : "Marquer faite"}
                  className={`shrink-0 transition-colors ${faite ? "text-[var(--color-ok)]" : "text-ink-faint hover:text-accent"}`}
                >
                  {faite ? <CheckCircle2 className="size-5" /> : <Circle className="size-5" />}
                </button>
                <PointImportance valeur={faite ? null : r.priority} importance={IMPORTANCE_RELANCE} />
                <Link
                  href={`/crm/relances/${encodeURIComponent(r.name)}`}
                  className={`min-w-0 flex-1 truncate text-[13px] ${faite ? "text-ink-muted line-through" : "text-ink hover:underline"}`}
                >
                  {String(r.title)}
                </Link>
                {date ? (
                  <span
                    className={`shrink-0 text-xs ${enRetard ? "font-medium text-[var(--color-danger)]" : "text-ink-muted"}`}
                  >
                    {enRetard ? "en retard · " : ""}
                    {formaterDate(date)}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <Refus message={refus} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ajouter();
        }}
        className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3"
      >
        <label htmlFor={`${id}-titre`} className="sr-only">
          Prochaine relance
        </label>
        <input
          id={`${id}-titre`}
          value={titre}
          onChange={(e) => setTitre(e.target.value)}
          placeholder="Prochaine relance — « Rappeler pour le devis »"
          className={`${inputClasses(false)} min-w-[12rem] flex-1`}
        />
        <label htmlFor={`${id}-date`} className="sr-only">
          Échéance
        </label>
        <input
          id={`${id}-date`}
          type="date"
          value={echeance}
          onChange={(e) => setEcheance(e.target.value)}
          className={`${inputClasses(false)} w-40`}
        />
        <Button type="submit" variant="secondary" icon={Plus} disabled={envoi || !titre.trim()}>
          {envoi ? "Ajout…" : "Ajouter"}
        </Button>
      </form>
    </Section>
  );
}

// ── Notes ───────────────────────────────────────────────────────────────────

export function PanneauNotes({
  doctype,
  nom,
  delay = 3,
}: {
  doctype: string;
  nom: string;
  delay?: number;
}) {
  const [notes, setNotes] = useState<DocumentFrappe[] | null>(null);
  const [titre, setTitre] = useState("");
  const [contenu, setContenu] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const id = useId();

  const charger = useCallback(async () => {
    try {
      setNotes(
        await listerDocuments("FCRM Note", {
          champs: ["title", "content", "modified", "owner"],
          filtres: { reference_doctype: doctype, reference_docname: nom },
          triPar: "modified",
          sens: "desc",
          limite: 50,
        }),
      );
    } catch {
      setNotes([]);
    }
  }, [doctype, nom]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger();
  }, [charger]);

  // Une note déposée d'ailleurs — « Compléter », l'assistant — s'affiche sans recharger la page.
  useDonneesModifiees(charger);

  async function ajouter() {
    const t = titre.trim();
    if (!t) return;
    setEnvoi(true);
    setRefus(null);
    try {
      await creerDocument("FCRM Note", {
        title: t,
        content: enHtml(contenu),
        reference_doctype: doctype,
        reference_docname: nom,
      });
      setTitre("");
      setContenu("");
      await charger();
    } catch (err) {
      setRefus(messageDe(err, "La note n'a pas été ajoutée."));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <Section title="Notes" description={notes ? `${notes.length} note${notes.length > 1 ? "s" : ""}` : undefined} delay={delay} flush>
      {notes === null ? (
        <Vide>Chargement…</Vide>
      ) : notes.length === 0 ? (
        <Vide>Aucune note. Un compte rendu d&apos;appel, une objection, un prix évoqué : ce qui se dit se note ici.</Vide>
      ) : (
        <ul className="divide-y divide-line">
          {notes.map((n) => {
            const texte = texteBrut(String(n.content ?? ""));
            return (
              <li key={n.name} className="px-5 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <Link
                    href={`/crm/notes/${encodeURIComponent(n.name)}`}
                    className="min-w-0 truncate text-[13px] font-medium text-ink hover:underline"
                  >
                    {String(n.title)}
                  </Link>
                  <span className="shrink-0 text-xs text-ink-faint">{formaterDate(n.modified)}</span>
                </div>
                {texte ? <p className="mt-0.5 line-clamp-3 text-[13px] text-ink-muted">{texte}</p> : null}
              </li>
            );
          })}
        </ul>
      )}
      <Refus message={refus} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ajouter();
        }}
        className="space-y-2 border-t border-line px-5 py-3"
      >
        <label htmlFor={`${id}-titre`} className="sr-only">
          Titre de la note
        </label>
        <input
          id={`${id}-titre`}
          value={titre}
          onChange={(e) => setTitre(e.target.value)}
          placeholder="Nouvelle note — « Appel du 16/09 »"
          className={inputClasses(false)}
        />
        {titre.trim() ? (
          <>
            <label htmlFor={`${id}-contenu`} className="sr-only">
              Contenu
            </label>
            <textarea
              id={`${id}-contenu`}
              rows={3}
              value={contenu}
              onChange={(e) => setContenu(e.target.value)}
              placeholder="Ce qui s'est dit, en quelques lignes."
              className={inputClasses(false)}
            />
          </>
        ) : null}
        <div className="flex justify-end">
          <Button type="submit" variant="secondary" icon={Plus} disabled={envoi || !titre.trim()}>
            {envoi ? "Ajout…" : "Ajouter la note"}
          </Button>
        </div>
      </form>
    </Section>
  );
}

// ── Interlocuteurs d'une affaire ────────────────────────────────────────────

interface LigneContact {
  contact: string;
  full_name?: string;
  email?: string;
  mobile_no?: string;
  is_primary?: number;
}

export function PanneauInterlocuteurs({
  affaire,
  contacts,
  recharger,
  delay = 2,
}: {
  affaire: string;
  contacts: LigneContact[];
  recharger: () => Promise<void>;
  delay?: number;
}) {
  const [choix, setChoix] = useState("");
  const [envoi, setEnvoi] = useState<string | null>(null);
  const [refus, setRefus] = useState<string | null>(null);

  async function faire(nom: string, operation: () => Promise<void>, sinon: string) {
    setEnvoi(nom);
    setRefus(null);
    try {
      await operation();
      await recharger();
    } catch (err) {
      setRefus(messageDe(err, sinon));
    } finally {
      setEnvoi(null);
    }
  }

  return (
    <Section
      title="Interlocuteurs"
      description={
        contacts.length === 0
          ? "Personne en face, pour l'instant."
          : `${contacts.length} personne${contacts.length > 1 ? "s" : ""}. L'e-mail et le téléphone de l'affaire sont ceux de l'interlocuteur principal.`
      }
      delay={delay}
      flush
    >
      {contacts.length > 0 ? (
        <ul className="divide-y divide-line">
          {contacts.map((c) => (
            <li key={c.contact} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5">
              <Link
                href={`/crm/interlocuteurs/${encodeURIComponent(c.contact)}`}
                className="min-w-0 truncate text-[13px] font-medium text-ink hover:underline"
              >
                {c.full_name || c.contact}
              </Link>
              {c.is_primary ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">
                  <Star className="size-3" /> Principal
                </span>
              ) : (
                <button
                  type="button"
                  disabled={envoi !== null}
                  onClick={() =>
                    void faire(
                      `principal:${c.contact}`,
                      () => definirInterlocuteurPrincipal(affaire, c.contact),
                      "Impossible de désigner l'interlocuteur principal.",
                    )
                  }
                  className="text-[11px] text-ink-muted underline-offset-2 hover:text-ink hover:underline disabled:opacity-50"
                >
                  définir principal
                </button>
              )}
              <span className="min-w-0 flex-1 truncate text-xs text-ink-muted">
                {[c.email, c.mobile_no].filter(Boolean).join(" · ")}
              </span>
              <button
                type="button"
                aria-label={`Retirer ${c.full_name || c.contact}`}
                title="Retirer de l'affaire"
                disabled={envoi !== null}
                onClick={() =>
                  void faire(
                    `retirer:${c.contact}`,
                    () => retirerInterlocuteur(affaire, c.contact),
                    "Impossible de retirer cet interlocuteur.",
                  )
                }
                className="grid size-7 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-surface-2 hover:text-[var(--color-danger)] disabled:opacity-50"
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <Refus message={refus} />
      <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
        <div className="min-w-[14rem] flex-1">
          <LinkField
            doctype="Contact"
            valeur={choix}
            onChange={setChoix}
            placeholder="Ajouter un interlocuteur — tapez un nom, ou créez-le"
            creation={{ champNom: "first_name", construire: prenomNom }}
          />
        </div>
        <Button
          variant="secondary"
          icon={Plus}
          disabled={!choix || envoi !== null}
          onClick={() =>
            void faire(
              "ajouter",
              async () => {
                await ajouterInterlocuteur(affaire, choix);
                setChoix("");
              },
              "Impossible d'ajouter cet interlocuteur.",
            )
          }
        >
          {envoi === "ajouter" ? "Ajout…" : "Ajouter"}
        </Button>
      </div>
    </Section>
  );
}

// ── Devis d'une affaire ─────────────────────────────────────────────────────

export function PanneauDevis({ affaire, delay = 3 }: { affaire: string; delay?: number }) {
  const router = useRouter();
  const [devis, setDevis] = useState<DevisLie[] | null>(null);
  const [indisponible, setIndisponible] = useState(false);

  useEffect(() => {
    let annule = false;
    devisDeLAffaire(affaire)
      .then((l) => {
        if (!annule) setDevis(l);
      })
      .catch(() => {
        if (!annule) {
          setDevis([]);
          setIndisponible(true);
        }
      });
    return () => {
      annule = true;
    };
  }, [affaire]);

  return (
    <Section
      title="Devis"
      description={devis === null ? undefined : devis.length === 0 ? "Aucun devis envoyé." : `${devis.length} devis rattaché${devis.length > 1 ? "s" : ""}.`}
      delay={delay}
      flush
      action={
        <Button
          variant="secondary"
          icon={Plus}
          onClick={() => router.push(`/erp/devis/nouveau?affaire=${encodeURIComponent(affaire)}`)}
        >
          Nouveau devis
        </Button>
      }
    >
      {devis === null ? (
        <Vide>Chargement…</Vide>
      ) : indisponible ? (
        <Vide>Les devis de cette affaire n&apos;ont pas pu être lus.</Vide>
      ) : devis.length === 0 ? (
        <Vide>
          Le premier devis reprend le client et les produits de l&apos;affaire : rien à retaper.
        </Vide>
      ) : (
        <ul className="divide-y divide-line">
          {devis.map((d) => (
            <li key={d.name} className="flex items-center gap-3 px-5 py-2.5">
              <Link
                href={`/erp/devis/${encodeURIComponent(d.name)}`}
                className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink hover:underline"
              >
                {d.name}
              </Link>
              <span className="text-xs text-ink-muted">{formaterDate(d.transaction_date)}</span>
              <span className="text-[13px] font-medium tabular-nums text-ink">{formaterEuros(Number(d.grand_total) || 0)}</span>
              <StatusPill status={d.status} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

// ── Une liste de documents liés, générique ──────────────────────────────────

export function PanneauLies({
  titre,
  vide,
  icone,
  doctype,
  filtres,
  champs,
  ligne,
  action,
  delay = 2,
}: {
  titre: string;
  vide: string;
  icone?: LucideIcon;
  doctype: string;
  filtres: Record<string, unknown>;
  champs: string[];
  /** Ce qu'une ligne affiche. */
  ligne: (doc: DocumentFrappe) => { titre: string; sousTitre?: string; etat?: string; montant?: number };
  action?: React.ReactNode;
  delay?: number;
}) {
  const [documents, setDocuments] = useState<DocumentFrappe[] | null>(null);
  void icone;

  useEffect(() => {
    let annule = false;
    listerDocuments(doctype, { champs, filtres, triPar: "modified", sens: "desc", limite: 50 })
      .then((l) => {
        if (!annule) setDocuments(l);
      })
      .catch(() => {
        if (!annule) setDocuments([]);
      });
    return () => {
      annule = true;
    };
    // `filtres` et `champs` sont des littéraux du parent : sérialisés.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doctype, JSON.stringify(filtres), champs.join(",")]);

  return (
    <Section
      title={titre}
      description={documents === null ? undefined : documents.length === 0 ? undefined : `${documents.length}`}
      delay={delay}
      flush
      action={action}
    >
      {documents === null ? (
        <Vide>Chargement…</Vide>
      ) : documents.length === 0 ? (
        <Vide>{vide}</Vide>
      ) : (
        <ul className="divide-y divide-line">
          {documents.map((d) => {
            const l = ligne(d);
            const chemin = cheminFiche(doctype, d.name);
            return (
              <li key={d.name} className="flex items-center gap-3 px-5 py-2.5">
                <span className="min-w-0 flex-1">
                  {chemin ? (
                    <Link href={chemin} className="block truncate text-[13px] font-medium text-ink hover:underline">
                      {l.titre}
                    </Link>
                  ) : (
                    <span className="block truncate text-[13px] font-medium text-ink">{l.titre}</span>
                  )}
                  {l.sousTitre ? <span className="block truncate text-xs text-ink-muted">{l.sousTitre}</span> : null}
                </span>
                {l.montant !== undefined && l.montant > 0 ? (
                  <span className="text-[13px] font-medium tabular-nums text-ink">{formaterEuros(l.montant)}</span>
                ) : null}
                {l.etat ? <StatusPill status={l.etat} /> : null}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

// ── Affaires d'un interlocuteur ─────────────────────────────────────────────

export function PanneauAffairesDuContact({ contact, delay = 2 }: { contact: string; delay?: number }) {
  const [affaires, setAffaires] = useState<DocumentFrappe[] | null>(null);

  useEffect(() => {
    let annule = false;
    affairesDuContact(contact)
      .then((l) => {
        if (!annule) setAffaires(l);
      })
      .catch(() => {
        if (!annule) setAffaires([]);
      });
    return () => {
      annule = true;
    };
  }, [contact]);

  return (
    <Section title="Affaires" delay={delay} flush>
      {affaires === null ? (
        <Vide>Chargement…</Vide>
      ) : affaires.length === 0 ? (
        <Vide>Cette personne ne figure sur aucune affaire.</Vide>
      ) : (
        <ul className="divide-y divide-line">
          {affaires.map((a) => (
            <li key={a.name} className="flex items-center gap-3 px-5 py-2.5">
              <Link
                href={`/crm/affaires/${encodeURIComponent(a.name)}`}
                className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink hover:underline"
              >
                {String(a.organization || a.name)}
              </Link>
              <StatusPill status={String(a.status ?? "")} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

// ── Historique des états ────────────────────────────────────────────────────

interface EntreeJournal {
  name?: string;
  from?: string;
  to?: string;
  to_date?: string;
  from_date?: string;
  log_owner?: string;
}

export function HistoriqueEtats({ journal, delay = 5 }: { journal: unknown; delay?: number }) {
  const entrees = (Array.isArray(journal) ? (journal as EntreeJournal[]) : []).filter((e) => e.to);
  if (entrees.length === 0) return null;
  return (
    <Section title="Historique des états" delay={delay} flush>
      <ul className="divide-y divide-line">
        {[...entrees].reverse().map((e, i) => (
          <li key={e.name ?? i} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-[13px]">
            <span className="text-ink">
              {e.from ? `${traduireTerme(e.from)} → ` : ""}
              <span className="font-medium">{traduireTerme(e.to ?? "")}</span>
            </span>
            <span className="text-xs text-ink-muted">
              {formaterDate(e.to_date)}
              {e.log_owner ? ` · ${e.log_owner}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

// ── Rattachement d'une relance ou d'une note ────────────────────────────────

export function Rattachement({ doc, delay = 2 }: { doc: DocumentFrappe; delay?: number }) {
  const doctype = typeof doc.reference_doctype === "string" ? doc.reference_doctype : "";
  const nom = typeof doc.reference_docname === "string" ? doc.reference_docname : "";
  if (!doctype || !nom) return null;
  const r = RESSOURCES_CRM.find((x) => x.doctype === doctype);
  const chemin = cheminFiche(doctype, nom);
  return (
    <Section title="Rattachée à" delay={delay}>
      {chemin ? (
        <Link href={chemin} className="text-[13px] font-medium text-ink hover:underline">
          {r?.libelleSingulier ? `${r.libelleSingulier.replace(/^./, (c) => c.toUpperCase())} · ` : ""}
          {nom}
        </Link>
      ) : (
        <span className="text-[13px] text-ink">
          {doctype} · {nom}
        </span>
      )}
    </Section>
  );
}
