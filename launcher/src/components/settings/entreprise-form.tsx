"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Info,
  Loader2,
} from "lucide-react";
import { Section, SectionLabel } from "@/components/erp/section";
import { Field, Input, Select } from "@/components/erp/field";
import { FormGrid, FormFull, FormActions } from "@/components/erp/form-card";
import { LinkField } from "@/components/erp/link-field";
import { Button } from "@/components/erp/button";
import { toApiError, errorMessage } from "@/lib/api-errors";
import { controlerTvaFrancaise } from "@/lib/tenancy/tva-intracom";
import { controlerSiren } from "@/lib/facturation-electronique/identifiants";
import { NATURES_ACTIVITE, REGIMES_TVA } from "@/lib/facturation-electronique/societe";
import type { ParametresEntreprise } from "@/lib/tenancy/entreprise";

/**
 * Paramètres de l'entreprise, dans la langue visuelle de NØDE OS.
 *
 * ── Ce que cet écran remplace ───────────────────────────────────────────────
 *
 * Un lien vers `/app/company`, c'est-à-dire le Desk de Frappe : une fiche de
 * cinquante champs en anglais, avec des onglets « Accounts », « Stock
 * Settings », « Buying & Selling ». Le client y cherchait sa raison sociale
 * entre « Round Off Cost Center » et « Unrealized Exchange Gain/Loss Account ».
 *
 * On n'expose ici que ce qu'une PME a réellement à renseigner : son identité,
 * ses identifiants légaux, ses coordonnées de facturation. Le reste garde ses
 * valeurs par défaut, qui conviennent.
 *
 * ── Deux champs sont montrés mais non modifiables ───────────────────────────
 *
 * L'abréviation et l'exercice comptable. Les afficher grisés serait une
 * invitation à chercher comment les débloquer ; ils sont donc présentés comme
 * de l'information, avec la raison de leur immuabilité.
 */

interface Props {
  initial: ParametresEntreprise;
  /** Nom d'affichage du tenant, pour le lien de retour. */
  retourLibelle: string;
}

const dateLongue = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

function formaterDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : dateLongue.format(d);
}

export function EntrepriseForm({ initial, retourLibelle }: Props) {
  const [reference, setReference] = useState(initial);
  const [brouillon, setBrouillon] = useState(initial);
  const [enregistrement, setEnregistrement] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [succes, setSucces] = useState(false);

  const modifie = useMemo(
    () =>
      (
        [
          "raisonSociale",
          "devise",
          "pays",
          "numeroTva",
          "siren",
          "regimeTva",
          "natureActivite",
          "dateCreation",
          "telephone",
          "email",
          "siteWeb",
        ] as const
      ).some((c) => brouillon[c] !== reference[c]),
    [brouillon, reference],
  );

  // Contrôle vivant : la clé se vérifie à la frappe, pas seulement à
  // l'enregistrement. Le serveur applique la MÊME règle — une règle qui ne vit
  // que dans le navigateur n'est pas une règle.
  const controleTva = useMemo(
    () => controlerTvaFrancaise(brouillon.numeroTva),
    [brouillon.numeroTva],
  );

  // Même règle que le serveur, à la frappe : un SIREN se vérifie par sa clé, et
  // doit être celui que porte le numéro de TVA de la fiche.
  const controleSiren = useMemo(
    () => controlerSiren(brouillon.siren, brouillon.numeroTva),
    [brouillon.siren, brouillon.numeroTva],
  );

  const champ = useCallback(
    <K extends keyof ParametresEntreprise>(cle: K, valeur: ParametresEntreprise[K]) => {
      setSucces(false);
      setBrouillon((prec) => ({ ...prec, [cle]: valeur }));
    },
    [],
  );

  const enregistrer = useCallback(async () => {
    setEnregistrement(true);
    setErreur(null);
    setSucces(false);
    try {
      const res = await fetch("/api/settings/entreprise", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          raisonSociale: brouillon.raisonSociale,
          devise: brouillon.devise,
          pays: brouillon.pays,
          numeroTva: brouillon.numeroTva,
          siren: brouillon.siren,
          regimeTva: brouillon.regimeTva,
          natureActivite: brouillon.natureActivite,
          dateCreation: brouillon.dateCreation,
          telephone: brouillon.telephone,
          email: brouillon.email,
          siteWeb: brouillon.siteWeb,
        }),
      });
      if (!res.ok) throw await toApiError(res);

      const { entreprise } = (await res.json()) as {
        entreprise: ParametresEntreprise | null;
      };
      // On repart de ce qu'ERPNext a RÉELLEMENT enregistré, pas du brouillon :
      // il normalise certaines valeurs, et un renommage change aussi `nom`.
      if (entreprise) {
        setReference(entreprise);
        setBrouillon(entreprise);
      }
      setSucces(true);
    } catch (err) {
      setErreur(errorMessage(err));
    } finally {
      setEnregistrement(false);
    }
  }, [brouillon]);

  const annuler = useCallback(() => {
    setBrouillon(reference);
    setErreur(null);
    setSucces(false);
  }, [reference]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-3">
        <Link
          href="/settings"
          className="inline-flex items-center gap-1.5 text-sm text-ink-muted transition-colors hover:text-ink"
        >
          <ArrowLeft className="size-4" />
          {retourLibelle}
        </Link>
        <div className="space-y-1.5">
          <h2 className="text-2xl font-semibold tracking-tight text-ink">
            Paramètres de l&apos;entreprise
          </h2>
          <p className="text-sm text-ink-muted">
            Ces informations figurent sur vos devis, factures et documents comptables.
          </p>
        </div>
      </header>

      {erreur && (
        <div className="flex items-start gap-2.5 rounded-xl border border-danger/25 bg-danger-soft px-4 py-3">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-danger" />
          <p className="text-sm leading-relaxed text-danger">{erreur}</p>
        </div>
      )}

      {succes && (
        <div className="flex items-center gap-2.5 rounded-xl border border-ok/25 bg-ok/10 px-4 py-3">
          <Check className="size-4 shrink-0 text-ok" />
          <p className="text-sm font-medium text-ok">Modifications enregistrées.</p>
        </div>
      )}

      <SectionLabel>Identité</SectionLabel>
      <Section
        title="Identité de l’entreprise"
        description="Le nom et la devise qui figurent en en-tête de vos documents."
      >
        <FormGrid>
          <FormFull>
            <Field
              label="Raison sociale"
              required
              hint="Le nom légal de votre société, tel qu'il apparaît sur vos factures."
            >
              {({ id, invalid }) => (
                <Input
                  id={id}
                  invalid={invalid}
                  value={brouillon.raisonSociale}
                  maxLength={140}
                  onChange={(e) => champ("raisonSociale", e.target.value)}
                />
              )}
            </Field>
          </FormFull>

          <Field
            label="Devise"
            required
            hint="Celle de votre comptabilité."
          >
            {({ id, invalid }) => (
              <LinkField
                id={id}
                invalid={invalid}
                doctype="Currency"
                valeur={brouillon.devise}
                onChange={(v) => champ("devise", v)}
                placeholder="EUR…"
              />
            )}
          </Field>

          <Field label="Pays" required>
            {({ id, invalid }) => (
              <LinkField
                id={id}
                invalid={invalid}
                doctype="Country"
                valeur={brouillon.pays}
                onChange={(v) => champ("pays", v)}
                placeholder="France…"
              />
            )}
          </Field>
        </FormGrid>

        {/*
          L'abréviation n'est pas modifiable, et ce n'est pas un oubli : elle est
          gravée dans le nom de chaque compte du plan comptable et de chaque
          entrepôt. Le dire vaut mieux qu'un champ grisé sans explication.
        */}
        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-line bg-surface-2 px-3.5 py-3">
          <Info className="mt-0.5 size-3.5 shrink-0 text-ink-faint" />
          <p className="text-xs leading-relaxed text-ink-muted">
            Votre abréviation comptable est{" "}
            <span className="font-semibold text-ink">{reference.abreviation}</span>.
            Elle apparaît à la fin du nom de vos comptes ({reference.abreviation} dans
            « 411 - Clients - {reference.abreviation} ») et ne peut pas être modifiée :
            vos écritures existantes y font référence. Changer la raison sociale ne la
            change pas.
          </p>
        </div>
      </Section>

      <SectionLabel>Identifiants légaux</SectionLabel>
      <Section
        title="Immatriculation et exercice"
        description="Ce que l’administration et vos clients attendent sur une facture."
        delay={1}
      >
        <FormGrid>
          {/* ── Pourquoi ce champ mérite plus qu'une ligne d'aide ───────────
              Trois choses en dépendent, et aucune ne se manifeste au moment de
              la saisie : le nom réglementaire du FEC porte le SIREN qu'on y
              lit, la facture électronique exige ce numéro (BT-31), et il
              figure sur chaque facture papier. Une erreur se découvre donc
              devant l'administration. D'où la vérification de la clé, et le
              rappel quand le champ est vide. */}
          <Field
            visite="entreprise-tva"
            label="N° de TVA intracommunautaire"
            hint={
              // L'erreur s'affiche SOUS le champ : la répéter ici la montrait deux fois.
              controleTva.erreur
                ? undefined
                : (brouillon.numeroTva.trim()
                ? "Obligatoire sur vos factures dès que vous facturez dans l'Union européenne."
                : "Sans lui, l'export FEC ne peut pas porter votre SIREN et vos factures électroniques seront rejetées.")
            }
            error={controleTva.erreur ?? undefined}
          >
            {({ id, invalid }) => (
              <Input
                id={id}
                invalid={invalid}
                value={brouillon.numeroTva}
                placeholder="FR12345678901"
                onChange={(e) => champ("numeroTva", e.target.value)}
              />
            )}
          </Field>

          <Field label="Date de création">
            {({ id, invalid }) => (
              <Input
                id={id}
                invalid={invalid}
                type="date"
                value={brouillon.dateCreation}
                onChange={(e) => champ("dateCreation", e.target.value)}
              />
            )}
          </Field>
        </FormGrid>

        <div className="mt-4 rounded-xl border border-line bg-surface-2 px-4 py-3.5">
          <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
            Exercice comptable en cours
          </p>
          {reference.exercice ? (
            <>
              <p className="mt-1.5 text-sm font-medium text-ink">
                Du {formaterDate(reference.exercice.debut)} au{" "}
                {formaterDate(reference.exercice.fin)}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                L&apos;exercice se clôture automatiquement à sa date de fin, et le
                suivant s&apos;ouvre sans intervention. Pour un exercice décalé —
                clôture en juin, par exemple — écrivez-nous : le changer une fois des
                écritures enregistrées demande de les reventiler.
              </p>
            </>
          ) : (
            <p className="mt-1.5 text-sm text-ink-muted">
              Aucun exercice n&apos;est ouvert pour la date du jour. Écrivez-nous, nous
              le créons avec vous.
            </p>
          )}
        </div>
      </Section>

      <SectionLabel>Facturation électronique</SectionLabel>
      <Section
        title="Ce que la réforme a besoin de savoir de vous"
        description="Depuis le 1er septembre 2026, les factures entre entreprises passent par une plateforme agréée. Ces trois réglages décident de ce que vos factures y déclarent."
        delay={2}
      >
        {reference.facturationPrete ? (
          <FormGrid>
            {/* ── Le SIREN n'est pas une formalité ────────────────────────────
                C'est l'ADRESSE de l'entreprise dans l'annuaire de la réforme :
                sans lui aucune facture ne part, et un chiffre inversé l'envoie
                chez quelqu'un d'autre. D'où la clé vérifiée à la frappe, et la
                confrontation au numéro de TVA, qui le contient. */}
            <Field
              visite="entreprise-siren"
              label="SIREN"
              hint={
                controleSiren.erreur
                  ? undefined
                  : (brouillon.siren.trim()
                  ? "Votre adresse dans l'annuaire de la facturation électronique."
                  : "Neuf chiffres. Sans lui, vos factures ne peuvent pas être transmises par la plateforme.")
              }
              error={controleSiren.erreur ?? undefined}
            >
              {({ id, invalid }) => (
                <Input
                  id={id}
                  invalid={invalid}
                  inputMode="numeric"
                  value={brouillon.siren}
                  placeholder="123 456 789"
                  onChange={(e) => champ("siren", e.target.value)}
                />
              )}
            </Field>

            <Field
              label="Régime de TVA"
              hint={
                brouillon.regimeTva === "Franchise en base"
                  ? "Vos factures partiront sans TVA, avec la mention « TVA non applicable, art. 293 B du CGI »."
                  : "Il fixe le calendrier de vos déclarations à l'administration."
              }
            >
              {({ id, invalid }) => (
                <Select
                  id={id}
                  invalid={invalid}
                  value={brouillon.regimeTva}
                  onChange={(e) => champ("regimeTva", e.target.value)}
                >
                  <option value="">À préciser</option>
                  {REGIMES_TVA.map((r) => (
                    <option key={r.valeur} value={r.valeur}>
                      {r.libelle}
                    </option>
                  ))}
                </Select>
              )}
            </Field>

            <Field
              label="Vous vendez"
              hint={
                brouillon.natureActivite === "Biens"
                  ? "Seules vos factures se déclarent."
                  : "Pour des prestations de services, vos encaissements se déclarent aussi."
              }
            >
              {({ id, invalid }) => (
                <Select
                  id={id}
                  invalid={invalid}
                  value={brouillon.natureActivite}
                  onChange={(e) => champ("natureActivite", e.target.value)}
                >
                  <option value="">À préciser</option>
                  {NATURES_ACTIVITE.map((n) => (
                    <option key={n.valeur} value={n.valeur}>
                      {n.libelle}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </FormGrid>
        ) : (
          <p className="text-sm leading-relaxed text-ink-muted">
            Ces réglages ne sont pas encore disponibles sur votre espace : sa mise à
            niveau est en cours. Revenez dans quelques minutes — le reste de cette
            page s&apos;enregistre normalement.
          </p>
        )}
      </Section>

      <SectionLabel>Coordonnées</SectionLabel>
      <Section
        visite="entreprise-coordonnees"
        title="Coordonnées de facturation"
        description="Affichées en pied de vos devis et factures."
        delay={3}
      >
        <FormGrid>
          <Field label="Téléphone">
            {({ id, invalid }) => (
              <Input
                id={id}
                invalid={invalid}
                type="tel"
                value={brouillon.telephone}
                placeholder="01 23 45 67 89"
                onChange={(e) => champ("telephone", e.target.value)}
              />
            )}
          </Field>

          <Field label="E-mail">
            {({ id, invalid }) => (
              <Input
                id={id}
                invalid={invalid}
                type="email"
                value={brouillon.email}
                placeholder="contact@entreprise.fr"
                onChange={(e) => champ("email", e.target.value)}
              />
            )}
          </Field>

          <FormFull>
            <Field label="Site web">
              {({ id, invalid }) => (
                <Input
                  id={id}
                  invalid={invalid}
                  type="url"
                  value={brouillon.siteWeb}
                  placeholder="https://entreprise.fr"
                  onChange={(e) => champ("siteWeb", e.target.value)}
                />
              )}
            </Field>
          </FormFull>
        </FormGrid>

        <FormActions>
          <Button variant="ghost" onClick={annuler} disabled={!modifie || enregistrement}>
            Annuler
          </Button>
          <Button
            variant="primary"
            onClick={() => void enregistrer()}
            // Un numéro de TVA fautif bloque l'enregistrement : le serveur le
            // refuserait de toute façon, et laisser cliquer pour afficher
            // ensuite une erreur est une politesse qu'on peut s'épargner.
            visite="entreprise-enregistrer"
            disabled={
              !modifie ||
              enregistrement ||
              controleTva.erreur !== null ||
              controleSiren.erreur !== null
            }
          >
            {enregistrement && <Loader2 className="size-4 animate-spin" />}
            Enregistrer
          </Button>
        </FormActions>
      </Section>
    </div>
  );
}
