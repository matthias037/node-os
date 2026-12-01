"use client";

import { useMemo, useState } from "react";
import { Plus, Search, X } from "lucide-react";

import { Button } from "@/components/erp/button";
import { Field, Input, Select } from "@/components/erp/field";
import { Section } from "@/components/erp/section";
import { CarteACocher, QuestionEnPlace, Repli } from "@/components/ia/connecteurs-kit";
import { chercherDescripteurs, zoneEnClair } from "@/lib/marches/affichage";
import { DESCRIPTEURS_MAX, LIBELLES_DES_TYPES, TYPES_DE_MARCHE, normaliserProfil, type ProfilMarches, type TypeDeMarche } from "@/lib/marches/profil";
import { REGIONS, libelleDuDescripteur, nomDuDepartement, regionDuDepartement } from "@/lib/marches/referentiel";

/**
 * Le réglage du tri : les métiers, la zone, les genres de marchés.
 *
 * Trois blocs, chacun une question posée dans les mots du Dirigeant. Ce qui
 * est coché ici trie la liste de TOUTE l'équipe : c'est donc lui seul qui le
 * règle. Rien n'est enregistré avant le bouton.
 */
export function ReglageDuTri({
  initial,
  regle,
  surEnregistre,
  surRetourAuDeduit,
  surFerme,
}: {
  initial: ProfilMarches;
  /** Vrai quand un réglage est déjà enregistré : on peut alors revenir au tri déduit. */
  regle: boolean;
  surEnregistre: (profil: ProfilMarches) => Promise<string | null>;
  surRetourAuDeduit: () => Promise<void>;
  surFerme: () => void;
}) {
  const [profil, setProfil] = useState<ProfilMarches>(initial);
  const [saisie, setSaisie] = useState("");
  const [siren, setSiren] = useState("");
  const [occupe, setOccupe] = useState<"enregistrer" | "deduire" | "retour" | null>(null);
  const [refus, setRefus] = useState<string | null>(null);
  const [trouve, setTrouve] = useState<string | null>(null);
  const [question, setQuestion] = useState(false);

  const propositions = useMemo(() => chercherDescripteurs(saisie, profil.descripteurs), [saisie, profil.descripteurs]);
  const plein = profil.descripteurs.length >= DESCRIPTEURS_MAX;
  const tousLesTypes = profil.types.length === 0;

  const changer = (suite: Partial<ProfilMarches>) => setProfil((p) => normaliserProfil({ ...p, ...suite }));

  const ajouterMetier = (code: number) => {
    changer({ descripteurs: [...profil.descripteurs, code] });
    setSaisie("");
  };
  const basculerType = (t: TypeDeMarche, coche: boolean) => {
    const actuels: TypeDeMarche[] = tousLesTypes ? [...TYPES_DE_MARCHE] : profil.types;
    const suivants = coche ? [...actuels, t] : actuels.filter((x) => x !== t);
    // Aucun genre coché ne veut rien dire : on revient à « tous ».
    changer({ types: suivants.length === 0 ? [] : suivants });
  };
  const region = profil.siege ? regionDuDepartement(profil.siege) : null;

  async function deduire() {
    setOccupe("deduire");
    setRefus(null);
    setTrouve(null);
    try {
      const reponse = await fetch("/api/crm/marches/deduire", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ siren }) });
      const corps = (await reponse.json().catch(() => ({}))) as { profil?: ProfilMarches; entreprise?: { nom?: string }; message?: string };
      if (!reponse.ok || !corps.profil) {
        setRefus(corps.message ?? "Le registre des entreprises ne répond pas.");
        return;
      }
      setProfil(normaliserProfil(corps.profil));
      setTrouve(corps.profil.descripteurs.length > 0 ? `Rempli d'après ${corps.entreprise?.nom || "votre entreprise"}. Vérifiez, puis enregistrez.` : "Entreprise trouvée, mais son code d'activité ne dit pas son métier : choisissez-le ci-dessus.");
    } catch {
      setRefus("Le registre des entreprises ne répond pas.");
    } finally {
      setOccupe(null);
    }
  }

  async function enregistrer() {
    setOccupe("enregistrer");
    setRefus(null);
    const erreur = await surEnregistre(profil);
    setOccupe(null);
    if (erreur) setRefus(erreur);
  }

  return (
    <Section title="Régler le tri" description="Vos métiers et votre zone décident des marchés proposés à toute l'équipe.">
      <div className="space-y-6">
        {/* ── Les métiers ── */}
        <div className="space-y-2.5">
          <Field label="Vos métiers" hint={plein ? `${DESCRIPTEURS_MAX} métiers au plus.` : undefined}>
            {({ id, invalid }) => (
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
                <Input
                  id={id}
                  invalid={invalid}
                  value={saisie}
                  disabled={plein}
                  onChange={(e) => setSaisie(e.target.value)}
                  placeholder="Ajouter un métier : menuiserie, électricité, nettoyage…"
                  autoComplete="off"
                  style={{ paddingLeft: "2.25rem" }}
                />
              </div>
            )}
          </Field>
          {propositions.length > 0 ? (
            <div className="animate-fade flex flex-wrap gap-1.5">
              {propositions.map((p) => (
                <button
                  key={p.code}
                  type="button"
                  onClick={() => ajouterMetier(p.code)}
                  className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-[var(--color-accent)] hover:bg-accent-soft"
                >
                  <Plus className="size-3" />
                  {p.libelle}
                </button>
              ))}
            </div>
          ) : saisie.trim().length >= 2 ? (
            <p className="text-xs text-ink-muted">Aucun métier du BOAMP ne porte ce nom. Essayez un mot plus court.</p>
          ) : null}
          <div className="flex flex-wrap gap-1.5">
            {profil.descripteurs.length === 0 ? (
              <p className="text-[13px] text-ink-muted">Aucun métier choisi : la liste restera vide.</p>
            ) : (
              profil.descripteurs.map((code) => (
                <span key={code} className="animate-rebond inline-flex items-center gap-1 rounded-full bg-accent-soft py-1 pl-2.5 pr-1 text-xs font-medium text-accent-strong">
                  {libelleDuDescripteur(code)}
                  <button
                    type="button"
                    aria-label={`Retirer ${libelleDuDescripteur(code)}`}
                    onClick={() => changer({ descripteurs: profil.descripteurs.filter((c) => c !== code) })}
                    className="grid size-5 place-items-center rounded-full transition-colors hover:bg-[var(--color-accent)]/15"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ))
            )}
          </div>
        </div>

        {/* ── La zone ── */}
        <div className="space-y-2.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Votre département" hint="À métier égal, ses marchés passent devant.">
              {({ id, invalid }) => (
                <Select id={id} invalid={invalid} value={profil.siege ?? ""} onChange={(e) => changer({ siege: e.target.value || null })}>
                  <option value="">Non précisé</option>
                  {REGIONS.map((r) => (
                    <optgroup key={r.nom} label={r.nom}>
                      {r.departements.map((d) => (
                        <option key={d.code} value={d.code}>
                          {d.nom}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Ajouter un département à la zone" hint="Une zone vide couvre la France entière.">
              {({ id, invalid }) => (
                <Select
                  id={id}
                  invalid={invalid}
                  value=""
                  onChange={(e) => {
                    if (e.target.value) changer({ departements: [...profil.departements, e.target.value] });
                  }}
                >
                  <option value="">Choisir…</option>
                  {REGIONS.map((r) => (
                    <optgroup key={r.nom} label={r.nom}>
                      {r.departements
                        .filter((d) => !profil.departements.includes(d.code))
                        .map((d) => (
                          <option key={d.code} value={d.code}>
                            {d.nom}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-medium text-ink">{`Zone : ${zoneEnClair(profil.departements)}`}</span>
            {profil.siege ? (
              <Button variant="ghost" onClick={() => changer({ departements: [profil.siege as string] })}>
                Mon département seul
              </Button>
            ) : null}
            {region ? (
              <Button variant="ghost" onClick={() => changer({ departements: region.departements.map((d) => d.code) })}>
                {`Toute la région ${region.nom}`}
              </Button>
            ) : null}
            <Button variant="ghost" onClick={() => changer({ departements: [] })}>
              France entière
            </Button>
          </div>
          {profil.departements.length > 0 && profil.departements.length <= 24 ? (
            <div className="flex flex-wrap gap-1.5">
              {profil.departements.map((code) => (
                <span key={code} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface py-1 pl-2.5 pr-1 text-xs font-medium text-ink">
                  {nomDuDepartement(code)}
                  <button
                    type="button"
                    aria-label={`Retirer ${nomDuDepartement(code)}`}
                    onClick={() => changer({ departements: profil.departements.filter((c) => c !== code) })}
                    className="grid size-5 place-items-center rounded-full text-ink-faint transition-colors hover:bg-surface-hover hover:text-ink"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
        </div>

        {/* ── Les genres de marchés ── */}
        <div className="space-y-2">
          <p className="text-[13px] font-medium text-ink">Genres de marchés</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {TYPES_DE_MARCHE.map((t) => (
              <CarteACocher key={t} coche={tousLesTypes || profil.types.includes(t)} surChangement={(c) => basculerType(t, c)} titre={LIBELLES_DES_TYPES[t]} />
            ))}
          </div>
        </div>

        {/* ── Remplir d'après un SIREN ── */}
        <Repli titre="Remplir d'après votre SIREN">
          <div className="space-y-2">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[12rem] flex-1">
                <Field label="SIREN" hint="Neuf chiffres. Il est envoyé au registre public des entreprises pour lire votre code d'activité ; il n'est pas gardé ici.">
                  {({ id, invalid }) => (
                    <Input id={id} invalid={invalid} value={siren} inputMode="numeric" maxLength={11} onChange={(e) => setSiren(e.target.value)} placeholder="123 456 789" autoComplete="off" />
                  )}
                </Field>
              </div>
              <Button disabled={occupe !== null || siren.replace(/\s/g, "").length !== 9} onClick={() => void deduire()}>
                {occupe === "deduire" ? "Recherche…" : "Remplir"}
              </Button>
            </div>
            {trouve ? <p className="animate-fade text-[13px] text-[var(--color-ok)]">{trouve}</p> : null}
          </div>
        </Repli>

        {refus ? (
          <p role="alert" className="animate-fade rounded-xl bg-[var(--color-danger-soft)] px-3.5 py-2.5 text-[13px] text-[var(--color-danger)]">
            {refus}
          </p>
        ) : null}

        {question ? (
          <QuestionEnPlace
            question="Revenir au tri déduit ?"
            precision="Votre réglage est retiré. Le tri se refait d'après votre code d'activité et votre région."
            libelleOui="Revenir au tri déduit"
            occupe={occupe === "retour"}
            surOui={() => {
              setOccupe("retour");
              void surRetourAuDeduit().finally(() => setOccupe(null));
            }}
            surNon={() => setQuestion(false)}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <Button variant="primary" disabled={occupe !== null || profil.descripteurs.length === 0} onClick={() => void enregistrer()}>
              {occupe === "enregistrer" ? "Enregistrement…" : "Enregistrer le tri"}
            </Button>
            <Button variant="ghost" disabled={occupe !== null} onClick={surFerme}>
              Annuler
            </Button>
            {regle ? (
              <span className="ml-auto">
                <Button variant="ghost" disabled={occupe !== null} onClick={() => setQuestion(true)}>
                  Revenir au tri déduit
                </Button>
              </span>
            ) : null}
          </div>
        )}
      </div>
    </Section>
  );
}
