"use client";

import { useEffect, useState } from "react";
import { Download, Loader2, TriangleAlert } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { Button } from "@/components/erp/button";
import { Section } from "@/components/erp/section";
import { Field, Input } from "@/components/erp/field";
import { construireFec, nomFichierFec, type AnomalieFec, type CompteFec } from "@/lib/erp/fec";
import { estChampRefuse, listerDocuments, FrappeError, type DocumentFrappe } from "@/lib/erp/api";

/**
 * Écran d'export du FEC.
 *
 * ── Un exercice, pas une période libre ──────────────────────────────────────
 *
 * Les dates sont préremplies avec l'exercice comptable ouvert. L'administration
 * demande le fichier d'un EXERCICE ; laisser l'écran vide inviterait à composer
 * une période approximative, et un FEC portant sur onze mois est un FEC faux.
 * Les bornes restent modifiables — un contrôle peut porter sur un exercice
 * antérieur.
 */
export function ExportFec() {
  const [debut, setDebut] = useState("");
  const [fin, setFin] = useState("");
  const [societe, setSociete] = useState<{ nom: string; devise: string; tvaIntracom: string | null; siren: string | null } | null>(null);
  const [exercices, setExercices] = useState<DocumentFrappe[]>([]);
  const [anomalies, setAnomalies] = useState<AnomalieFec[]>([]);
  const [enCours, setEnCours] = useState(false);
  const [progres, setProgres] = useState(0);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);

  // Exercices et société, lus une fois. Le SIREN est un champ ajouté par
  // NØDE OS, absent des espaces dont la facturation n'est pas prête : sans lui,
  // la lecture se refait sans ce champ plutôt que d'échouer.
  useEffect(() => {
    let annule = false;
    void (async () => {
      try {
        const lireSocietes = (champs: string[]) =>
          listerDocuments("Company", { champs, triPar: "creation", sens: "asc", limite: 1 });
        const [liste, societes] = await Promise.all([
          listerDocuments("Fiscal Year", {
            champs: ["year_start_date", "year_end_date"],
            triPar: "year_start_date",
            sens: "desc",
            limite: 100,
          }),
          lireSocietes(["tax_id", "siren", "default_currency"]).catch((err: unknown) => {
            if (estChampRefuse(err)) return lireSocietes(["tax_id", "default_currency"]);
            throw err;
          }),
        ]);
        if (annule) return;
        setExercices(liste);
        const e = liste[0];
        if (e) {
          setDebut(String(e.year_start_date ?? ""));
          setFin(String(e.year_end_date ?? ""));
        }
        const s = societes[0];
        if (s) {
          setSociete({
            nom: String(s.name),
            devise: String(s.default_currency ?? "EUR"),
            tvaIntracom: (s.tax_id as string | null) ?? null,
            siren: (s.siren as string | null) ?? null,
          });
        }
      } catch {
        // Préremplissage indisponible : les champs restent vides et saisissables.
      }
    })();
    return () => {
      annule = true;
    };
  }, []);

  async function exporter() {
    setErreur(null);
    setFait(null);
    setAnomalies([]);
    if (!societe) {
      setErreur("La société n'a pas pu être lue. Rechargez la page.");
      return;
    }
    if (!debut || !fin) {
      setErreur("Indiquez le début et la fin de l'exercice.");
      return;
    }
    if (debut > fin) {
      setErreur("La date de début est postérieure à la date de fin.");
      return;
    }

    setEnCours(true);
    setProgres(0);
    try {
      // Le plan comptable est chargé D'ABORD, et en entier : le FEC exige le
      // NUMÉRO de compte, et le découper du nom affiché
      // (« 4111 - Clients … - NT ») produirait des numéros faux dès qu'un
      // libellé contient un tiret.
      const comptes = new Map<string, CompteFec>();
      let depart = 0;
      for (;;) {
        const page = await listerDocuments("Account", {
          champs: ["name", "account_number", "account_name", "report_type"],
          // Un ordre TOTAL : à défaut, une tranche peut répéter un compte et
          // en omettre un autre.
          ordre: "name asc",
          limite: 500,
          depart,
        });
        for (const c of page) {
          comptes.set(String(c.name), {
            numero: String(c.account_number ?? ""),
            libelle: String(c.account_name ?? ""),
            bilan: c.report_type === "Balance Sheet",
          });
        }
        if (page.length < 500) break;
        depart += 500;
      }

      // L'exercice précédent : celui qui finit la veille du début choisi.
      const precedent = exercices.find((x) => {
        const finX = String(x.year_end_date ?? "");
        return finX < debut && !exercices.some((y) => String(y.year_end_date ?? "") > finX && String(y.year_end_date ?? "") < debut);
      });

      const { contenu, ecritures, anomalies: trouvees } = await construireFec({
        debut,
        fin,
        debutPrecedent: precedent ? String(precedent.year_start_date) : undefined,
        societe: societe.nom,
        devise: societe.devise,
        comptes,
        onProgres: setProgres,
      });

      // Un fichier que l'administration rejetterait n'est pas livré : on dit
      // pourquoi, ligne par ligne, et ce qu'il faut corriger dans ERPNext.
      if (trouvees.length) {
        setAnomalies(trouvees);
        return;
      }

      const nom = nomFichierFec({ siren: societe.siren, tvaIntracom: societe.tvaIntracom }, fin);
      // ── Encodage explicite ────────────────────────────────────────────────
      //
      // UTF-8 est admis par le format. On l'écrit tel quel, SANS BOM : certains
      // outils de contrôle lisent le BOM comme le premier caractère du nom de
      // la première colonne et rejettent l'en-tête.
      const blob = new Blob([contenu], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const lien = document.createElement("a");
      lien.href = url;
      lien.download = nom;
      lien.click();
      URL.revokeObjectURL(url);

      setProgres(ecritures);
      setFait(nom);
    } catch (e) {
      setErreur(
        e instanceof FrappeError
          ? e.message
          : "L'export a échoué. Réessayez, ou réduisez la période.",
      );
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="mx-auto max-w-[900px] space-y-6">
      <PageHeader
        title="Export FEC"
        description="Le fichier des écritures comptables à remettre à l'administration en cas de contrôle."
      />

      <Section delay={1}>
        <div className="space-y-5">
          <p className="text-[13px] leading-relaxed text-ink-muted">
            Le fichier reprend toutes les écritures validées de la période, dans
            le format des dix-huit colonnes imposé par l&apos;article A. 47 A-1
            du livre des procédures fiscales. Il transcrit ce que contient votre
            comptabilité — il ne la corrige pas.
          </p>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Début de l'exercice">
              {({ id, invalid }) => (
                <Input
                  id={id}
                  invalid={invalid}
                  type="date"
                  value={debut}
                  onChange={(e) => setDebut(e.target.value)}
                />
              )}
            </Field>
            <Field label="Fin de l'exercice">
              {({ id, invalid }) => (
                <Input
                  id={id}
                  invalid={invalid}
                  type="date"
                  value={fin}
                  onChange={(e) => setFin(e.target.value)}
                />
              )}
            </Field>
          </div>

          {/* Le nom du fichier est réglementaire et contient le SIREN : sans
              numéro de TVA sur la fiche société, il faudra le renommer à la
              main. On le dit AVANT l'export, pas après. */}
          {societe && !nomFichierFec(societe, fin).match(/^\d{9}/) ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-line bg-surface-2 px-4 py-3">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
              <p className="text-[13px] text-ink-muted">
                Ni SIREN ni numéro de TVA intracommunautaire valable sur votre
                société : le nom du fichier ne pourra pas porter votre SIREN,
                comme l&apos;exige le format. Renseignez-le dans les paramètres
                de l&apos;entreprise, ou renommez le fichier avant de le
                transmettre.
              </p>
            </div>
          ) : null}

          {erreur ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-line bg-[var(--color-danger-soft)] px-4 py-3">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" />
              <p className="text-[13px] text-ink">{erreur}</p>
            </div>
          ) : null}

          {anomalies.length ? (
            <div className="space-y-2 rounded-xl border border-line bg-[var(--color-danger-soft)] px-4 py-3">
              <p className="flex items-start gap-2.5 text-[13px] font-medium text-ink">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" />
                Fichier non téléchargé : {anomalies.length.toLocaleString("fr-FR")} point
                {anomalies.length > 1 ? "s" : ""} le ferai{anomalies.length > 1 ? "en" : ""}t rejeter par
                l&apos;administration.
              </p>
              <ul className="space-y-0.5 pl-6 text-[12.5px] text-ink-muted">
                {[...new Set(anomalies.map((a) => a.message))].slice(0, 8).map((m) => (
                  <li key={m}>• {m}</li>
                ))}
              </ul>
              <p className="pl-6 text-[12.5px] text-ink-muted">
                Un compte sans numéro se corrige dans le plan comptable (champ « Numéro de compte »).
              </p>
            </div>
          ) : null}

          {fait ? (
            <div className="rounded-xl border border-line bg-[var(--color-ok)]/10 px-4 py-3">
              <p className="text-[13px] text-ink">
                Fichier <span className="font-medium">{fait}</span> téléchargé —{" "}
                {progres.toLocaleString("fr-FR")} écritures.
              </p>
            </div>
          ) : null}

          <div className="flex items-center gap-3">
            <Button variant="primary" icon={Download} onClick={exporter} disabled={enCours}>
              {enCours ? "Constitution du fichier…" : "Télécharger le FEC"}
            </Button>
            {enCours ? (
              <span className="flex items-center gap-2 text-[13px] text-ink-muted">
                <Loader2 className="size-3.5 animate-spin" />
                {progres.toLocaleString("fr-FR")} écritures lues
              </span>
            ) : null}
          </div>
        </div>
      </Section>
    </div>
  );
}
