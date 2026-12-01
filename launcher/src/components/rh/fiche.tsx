"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarCheck, CalendarRange, Check, Receipt, UserMinus, Wallet, X } from "lucide-react";
import { DocumentErp } from "@/components/erp/document-view";
import { Button } from "@/components/erp/button";
import { Section } from "@/components/erp/section";
import { StatusPill } from "@/components/erp/status-pill";
import { formaterEuros } from "@/components/erp/line-items";
import { formaterDate } from "@/components/erp/liste-view";
import {
  listerDocuments,
  rembourserNoteDeFrais,
  soldeConges,
  statuerConge,
  statuerNoteDeFrais,
  type DocumentFrappe,
} from "@/lib/erp/api";
import { traduireTerme } from "@/lib/erp/lexique";
import {
  anciennete,
  lignesSanctionnees,
  peutRembourser,
  peutStatuerConge,
  peutStatuerNote,
  resteARembourser,
  soldesDepuisDetails,
  type SoldeConge,
} from "@/lib/rh/fiche";

/**
 * La fiche d'un document du RH : la fiche générique, plus ce qu'un dirigeant y
 * cherche.
 *
 * ── Le point de vue ─────────────────────────────────────────────────────────
 *
 * Un RH se vit sur le SALARIÉ (Lucca, PayFit, Factorial) : ses soldes, ses
 * absences, ses frais, à un endroit ; et une demande se STATUE là où on la lit,
 * d'un clic — approuver ou refuser — sans passer par un formulaire.
 *
 *   Salarié      ancienneté et statut en tête ; congé, note de frais, présence,
 *                attribution depuis la fiche ; soldes par type ; ses demandes,
 *                ses présences, ses frais, ses bulletins.
 *   Congé        approuver / refuser (statué puis validé, comme HRMS l'exige) ;
 *                le solde du salarié sur ce type.
 *   Note de frais  approuver / refuser (avec le montant sanctionné, sans lequel
 *                rien ne se rembourse) ; rembourser d'un clic.
 *   Attribution, présence, bulletin  le salarié, en un lien.
 *
 * ⚠️  Même kit, même DA : une seule action `primary` par fiche. Données
 *     personnelles : la fiche n'affiche que ce que le registre déclare déjà.
 */

const aujourdhui = () => new Date().toISOString().slice(0, 10);

export function FicheRh({ slug, nom }: { slug: string; nom: string }) {
  const router = useRouter();
  const nouveau = (cible: string, params: Record<string, string>) =>
    router.push(`/rh/${cible}/nouveau?${new URLSearchParams(params).toString()}`);

  switch (slug) {
    case "salaries":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          entete={(ctx) => {
            const statut = String(ctx.doc.status ?? "");
            const anc = anciennete(ctx.doc.date_of_joining, aujourdhui());
            return (
              <>
                <StatusPill status={statut} />
                <span className="text-[13px] text-ink-muted">
                  {[ctx.doc.designation, ctx.doc.department].filter(Boolean).join(" · ")}
                  {anc ? ` · ${statut === "Left" ? "a travaillé" : "en poste depuis"} ${anc}` : ""}
                </span>
              </>
            );
          }}
          actions={(ctx) => {
            const enPoste = String(ctx.doc.status ?? "") === "Active";
            return (
              <>
                {enPoste ? (
                  <Button variant="primary" icon={CalendarRange} disabled={ctx.action !== null} onClick={() => nouveau("conges", { employee: nom })}>
                    Demande de congé
                  </Button>
                ) : null}
                <Button variant="secondary" icon={Receipt} disabled={ctx.action !== null} onClick={() => nouveau("notes-frais", { employee: nom })}>
                  Note de frais
                </Button>
                <Button variant="secondary" icon={CalendarCheck} disabled={ctx.action !== null} onClick={() => nouveau("attributions-conges", { employee: nom })}>
                  Attribuer des congés
                </Button>
                <Button variant="secondary" icon={UserMinus} disabled={ctx.action !== null} onClick={() => nouveau("presences", { employee: nom, attendance_date: aujourdhui() })}>
                  Pointer
                </Button>
              </>
            );
          }}
          apres={() => (
            <div className="grid gap-6 lg:grid-cols-2">
              <PanneauSoldes employe={nom} delay={2} />
              <PanneauDuSalarie titre="Demandes de congé" vide="Aucune demande de congé." doctype="Leave Application" slug="conges" employe={nom} champs={["from_date", "to_date", "leave_type", "status", "total_leave_days"]} tri="from_date" rendu={(d) => [`${formaterDate(d.from_date)} → ${formaterDate(d.to_date)}`, traduireTerme(String(d.leave_type ?? "")), <StatusPill key="s" status={String(d.status ?? "")} />]} delay={3} />
              <PanneauDuSalarie titre="Notes de frais" vide="Aucune note de frais." doctype="Expense Claim" slug="notes-frais" employe={nom} champs={["posting_date", "approval_status", "status", "total_claimed_amount", "docstatus"]} tri="posting_date" rendu={(d) => [formaterDate(d.posting_date), formaterEuros(Number(d.total_claimed_amount) || 0), <StatusPill key="s" status={String(d.docstatus === 1 ? d.status : d.approval_status) || ""} />]} delay={4} />
              <PanneauDuSalarie titre="Présences récentes" vide="Aucune présence enregistrée." doctype="Attendance" slug="presences" employe={nom} champs={["attendance_date", "status", "working_hours"]} tri="attendance_date" rendu={(d) => [formaterDate(d.attendance_date), <StatusPill key="s" status={String(d.status ?? "")} />, d.working_hours ? `${d.working_hours} h` : ""]} delay={5} />
              <PanneauDuSalarie titre="Bulletins de paie" vide="Aucun bulletin." doctype="Salary Slip" slug="bulletins-paie" employe={nom} champs={["start_date", "end_date", "net_pay", "status"]} tri="start_date" rendu={(d) => [`${formaterDate(d.start_date)} → ${formaterDate(d.end_date)}`, formaterEuros(Number(d.net_pay) || 0), <StatusPill key="s" status={String(d.status ?? "")} />]} delay={6} />
            </div>
          )}
        />
      );

    case "conges":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          entete={(ctx) => (
            <>
              <StatusPill status={String(ctx.doc.docstatus === 2 ? "Cancelled" : ctx.doc.status ?? "Open")} />
              <span className="text-[13px] text-ink-muted">
                {traduireTerme(String(ctx.doc.leave_type ?? ""))} · {formaterDate(ctx.doc.from_date)} → {formaterDate(ctx.doc.to_date)}
                {ctx.doc.total_leave_days ? ` · ${ctx.doc.total_leave_days} jour${Number(ctx.doc.total_leave_days) > 1 ? "s" : ""}` : ""}
              </span>
            </>
          )}
          actions={(ctx) =>
            peutStatuerConge(ctx.doc) ? (
              <>
                <Button variant="primary" icon={Check} disabled={ctx.action !== null} onClick={() => void ctx.executer("approuver", () => statuerConge(nom, "Approved"))}>
                  {ctx.action === "approuver" ? "Approbation…" : "Approuver"}
                </Button>
                <Button variant="danger" icon={X} disabled={ctx.action !== null} onClick={() => void ctx.executer("refuser", () => statuerConge(nom, "Rejected"))}>
                  {ctx.action === "refuser" ? "Refus…" : "Refuser"}
                </Button>
              </>
            ) : null
          }
          apres={(ctx) => (
            <div className="grid gap-6 lg:grid-cols-2">
              <LienSalarie doc={ctx.doc} delay={2} />
              {typeof ctx.doc.employee === "string" ? (
                <PanneauSoldes employe={ctx.doc.employee} type={String(ctx.doc.leave_type ?? "")} delay={3} />
              ) : null}
            </div>
          )}
        />
      );

    case "notes-frais":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          entete={(ctx) => {
            const reste = resteARembourser(ctx.doc);
            return (
              <>
                <StatusPill status={String(ctx.doc.docstatus === 2 ? "Cancelled" : ctx.doc.docstatus === 1 ? ctx.doc.status : ctx.doc.approval_status) || "Draft"} />
                <span className="text-[13px] text-ink-muted">
                  {formaterEuros(Number(ctx.doc.total_claimed_amount) || 0)} demandés
                  {ctx.doc.docstatus === 1 ? ` · ${formaterEuros(Number(ctx.doc.total_sanctioned_amount) || 0)} accordés` : ""}
                  {reste > 0 ? (
                    <>
                      {" · reste à rembourser "}
                      <span className="font-semibold tabular-nums text-ink">{formaterEuros(reste)}</span>
                    </>
                  ) : null}
                </span>
              </>
            );
          }}
          actions={(ctx) => {
            const lignes = Array.isArray(ctx.doc.expenses) ? (ctx.doc.expenses as Record<string, unknown>[]) : [];
            if (peutStatuerNote(ctx.doc)) {
              return (
                <>
                  <Button variant="primary" icon={Check} visite="note-approuver" disabled={ctx.action !== null} onClick={() => void ctx.executer("approuver", () => statuerNoteDeFrais(nom, "Approved", lignesSanctionnees(lignes, ctx.doc.cost_center)))}>
                    {ctx.action === "approuver" ? "Approbation…" : "Approuver"}
                  </Button>
                  <Button variant="danger" icon={X} disabled={ctx.action !== null} onClick={() => void ctx.executer("refuser", () => statuerNoteDeFrais(nom, "Rejected", lignesSanctionnees(lignes, ctx.doc.cost_center)))}>
                    {ctx.action === "refuser" ? "Refus…" : "Refuser"}
                  </Button>
                </>
              );
            }
            if (peutRembourser(ctx.doc)) {
              return (
                <Button variant="primary" icon={Wallet} disabled={ctx.action !== null} onClick={() => void ctx.executer("rembourser", async () => { await rembourserNoteDeFrais(nom); })}>
                  {ctx.action === "rembourser" ? "Remboursement…" : `Rembourser ${formaterEuros(resteARembourser(ctx.doc))}`}
                </Button>
              );
            }
            return null;
          }}
          apres={(ctx) => (
            <div className="grid gap-6 lg:grid-cols-2">
              <LienSalarie doc={ctx.doc} delay={2} />
            </div>
          )}
        />
      );

    case "attributions-conges":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          entete={(ctx) => (
            <>
              <StatusPill status={["Draft", "Submitted", "Cancelled"][Number(ctx.doc.docstatus) || 0]} />
              <span className="text-[13px] text-ink-muted">
                {traduireTerme(String(ctx.doc.leave_type ?? ""))} · {String(ctx.doc.total_leaves_allocated ?? ctx.doc.new_leaves_allocated ?? "")} jours · {formaterDate(ctx.doc.from_date)} → {formaterDate(ctx.doc.to_date)}
              </span>
            </>
          )}
          apres={(ctx) => (
            <div className="grid gap-6 lg:grid-cols-2">
              <LienSalarie doc={ctx.doc} delay={2} />
              {typeof ctx.doc.employee === "string" ? <PanneauSoldes employe={ctx.doc.employee} delay={3} /> : null}
            </div>
          )}
        />
      );

    case "presences":
    case "bulletins-paie":
      return (
        <DocumentErp
          slug={slug}
          nom={nom}
          entete={(ctx) => (
            <StatusPill status={String(ctx.doc.docstatus === 2 ? "Cancelled" : ctx.doc.status ?? ["Draft", "Submitted"][Number(ctx.doc.docstatus) || 0])} />
          )}
          apres={(ctx) => (
            <div className="grid gap-6 lg:grid-cols-2">
              <LienSalarie doc={ctx.doc} delay={2} />
            </div>
          )}
        />
      );

    default:
      return <DocumentErp slug={slug} nom={nom} />;
  }
}

/** Le salarié d'un document, en un lien vers sa fiche. */
function LienSalarie({ doc, delay }: { doc: DocumentFrappe; delay: number }) {
  const employe = typeof doc.employee === "string" ? doc.employee : null;
  if (!employe) return null;
  return (
    <Section title="Salarié" delay={delay}>
      <Link href={`/rh/salaries/${encodeURIComponent(employe)}`} className="text-sm font-medium text-ink underline-offset-2 hover:text-accent-strong hover:underline">
        {String(doc.employee_name ?? employe)}
      </Link>
      <p className="mt-1 text-[13px] text-ink-muted">Ouvrir sa fiche : soldes, demandes, présences, frais.</p>
    </Section>
  );
}

/** Les soldes de congés d'un salarié, par type — ce que HRMS calcule lui-même. */
function PanneauSoldes({ employe, type, delay }: { employe: string; type?: string; delay: number }) {
  const [soldes, setSoldes] = useState<SoldeConge[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  useEffect(() => {
    let vivant = true;
    soldeConges(employe, aujourdhui())
      .then((d) => {
        if (vivant) setSoldes(soldesDepuisDetails(d));
      })
      .catch(() => {
        if (vivant) setErreur("Solde indisponible.");
      });
    return () => {
      vivant = false;
    };
  }, [employe]);
  const montres = soldes?.filter((s) => !type || s.type === type) ?? null;
  return (
    <Section title={type ? "Solde sur ce type de congé" : "Soldes de congés"} delay={delay}>
      {erreur ? (
        <p className="text-[13px] text-ink-faint">{erreur}</p>
      ) : montres === null ? (
        <p className="text-[13px] text-ink-faint">Chargement…</p>
      ) : montres.length === 0 ? (
        <p className="text-[13px] text-ink-muted">
          Aucun droit attribué{type ? " sur ce type" : ""}. Sans attribution, aucun congé ne peut être posé.
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {montres.map((s) => (
            <li key={s.type} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-[13px]">
              <span className="text-ink">{traduireTerme(s.type)}</span>
              <span className="tabular-nums text-ink-muted">
                <span className="font-semibold text-ink">{s.restants}</span> restant{s.restants > 1 ? "s" : ""} sur {s.attribues}
                {s.pris ? ` · ${s.pris} pris` : ""}
                {s.enAttente ? ` · ${s.enAttente} en attente` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Les documents d'un salarié (congés, frais, présences, bulletins). */
function PanneauDuSalarie({
  titre,
  vide,
  doctype,
  slug,
  employe,
  champs,
  tri,
  rendu,
  delay,
}: {
  titre: string;
  vide: string;
  doctype: string;
  slug: string;
  employe: string;
  champs: string[];
  tri: string;
  rendu: (doc: DocumentFrappe) => React.ReactNode[];
  delay: number;
}) {
  const [docs, setDocs] = useState<DocumentFrappe[] | null>(null);
  useEffect(() => {
    let vivant = true;
    listerDocuments(doctype, { champs, filtres: { employee: employe }, triPar: tri, sens: "desc", limite: 8 })
      .then((l) => {
        if (vivant) setDocs(l);
      })
      .catch(() => {
        if (vivant) setDocs([]);
      });
    return () => {
      vivant = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doctype, employe, tri]);
  return (
    <Section title={titre} delay={delay}>
      {docs === null ? (
        <p className="text-[13px] text-ink-faint">Chargement…</p>
      ) : docs.length === 0 ? (
        <p className="text-[13px] text-ink-muted">{vide}</p>
      ) : (
        <ul className="divide-y divide-line">
          {docs.map((d) => (
            <li key={d.name}>
              <Link href={`/rh/${slug}/${encodeURIComponent(d.name)}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[13px] text-ink transition-colors hover:text-accent-strong">
                {rendu(d).map((x, i) => (
                  <span key={i} className={i === 0 ? "font-medium" : "text-ink-muted"}>
                    {x}
                  </span>
                ))}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
