"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Save, Sparkles, Trash2 } from "lucide-react";
import { Section } from "@/components/erp/section";
import { Field, Input, Select, inputClasses } from "@/components/erp/field";
import {
  AUDIENCES,
  COUT_MESSAGE,
  COUT_REDACTION,
  ETAPES_MAX,
  ETATS_PROPOSES,
  FENETRE_DEFAUT,
  PLAFOND_JOUR_DEFAUT,
  PLAFOND_JOUR_MAX,
  audienceParCle,
  type AudienceCle,
} from "@/config/growth";
import { rendre, donneesExemple } from "@/lib/growth/fusion";
import {
  normaliserAudience,
  normaliserBoite,
  normaliserEtapes,
  normaliserNom,
  normaliserRegles,
  SequenceInvalideError,
} from "@/lib/growth/validation";
import type { Audience, Etape, Regles, Sequence } from "@/lib/growth/types";

/**
 * Le formulaire d'une séquence — création et modification.
 *
 * ── Quatre questions ────────────────────────────────────────────────────────
 *
 * À qui (l'audience), quoi (les messages), quand s'arrêter et à quel rythme
 * (les règles), depuis quelle boîte. Les messages peuvent être proposés par
 * le modèle depuis le brief — puis relus, corrigés, et seulement ensuite
 * activés depuis la fiche. Rien ne part d'ici.
 */

interface BoiteEnvoi {
  id: string;
  adresse: string;
  libelle: string;
}

const HEURES = Array.from({ length: 17 }, (_, i) => i + 6); // 6 h → 22 h

export function FormulaireSequence({
  boites,
  audiences,
  solde,
  initiale,
}: {
  boites: BoiteEnvoi[];
  audiences: AudienceCle[];
  solde: number;
  initiale?: Sequence;
}) {
  const router = useRouter();
  const proposables = AUDIENCES.filter((a) => audiences.includes(a.cle));

  const [nom, setNom] = useState(initiale?.nom ?? "");
  const [objectif, setObjectif] = useState(initiale?.objectif ?? "");
  const [type, setType] = useState<AudienceCle>(initiale?.audience.type ?? proposables[0]?.cle ?? "crm_pistes");
  const [statuts, setStatuts] = useState<string[]>(initiale?.audience.statuts ?? []);
  const [joursMax, setJoursMax] = useState(String(initiale?.audience.joursMax ?? 90));
  const [joursSansActivite, setJoursSansActivite] = useState(
    String(initiale?.audience.joursSansActivite ?? (initiale?.audience.type === "erp_devis" ? 7 : 14)),
  );
  const [moisSansCommande, setMoisSansCommande] = useState(String(initiale?.audience.moisSansCommande ?? 6));
  const [etapes, setEtapes] = useState<Etape[]>(
    initiale?.etapes.length ? initiale.etapes : [{ delaiJours: 0, objet: "", corps: "" }],
  );
  const [regles, setRegles] = useState<Regles>(
    initiale?.regles ?? {
      arretSiReponse: true,
      plafondJour: PLAFOND_JOUR_DEFAUT,
      fenetre: { ...FENETRE_DEFAUT },
      joursOuvres: true,
    },
  );
  const [boite, setBoite] = useState(initiale?.boite ?? (boites.length === 1 ? boites[0].id : ""));
  const [ton, setTon] = useState<"sobre" | "chaleureux" | "direct">("sobre");
  const [nbEtapes, setNbEtapes] = useState(3);
  const [redaction, setRedaction] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);

  const definition = audienceParCle(type);
  const champs = definition?.champs ?? [];
  const etatsProposes = ETATS_PROPOSES[type] ?? [];

  function audienceCourante(): Audience {
    const a: Audience = { type };
    if (etatsProposes.length && statuts.length) a.statuts = statuts;
    if (type === "crm_pistes") a.joursMax = Number(joursMax);
    if (type === "crm_affaires" || type === "erp_devis") a.joursSansActivite = Number(joursSansActivite);
    if (type === "erp_clients_dormants") a.moisSansCommande = Number(moisSansCommande);
    return a;
  }

  function changerType(t: AudienceCle) {
    setType(t);
    setStatuts([]);
    setJoursSansActivite(t === "erp_devis" ? "7" : "14");
  }

  function majEtape(i: number, champ: Partial<Etape>) {
    setEtapes((liste) => liste.map((e, k) => (k === i ? { ...e, ...champ } : e)));
  }

  function insererChamp(i: number, cle: string) {
    setEtapes((liste) =>
      liste.map((e, k) => (k === i ? { ...e, corps: `${e.corps}${e.corps.endsWith(" ") || !e.corps ? "" : " "}{{${cle}}}` } : e)),
    );
  }

  async function rediger() {
    setRefus(null);
    setRedaction(true);
    try {
      const r = await fetch("/api/growth/rediger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nom, objectif, audience: audienceCourante(), nbEtapes, ton }),
      });
      const c = await r.json().catch(() => ({}));
      if (!r.ok) {
        setRefus(c?.message ?? c?.error ?? "La rédaction a échoué.");
        return;
      }
      setEtapes(c.etapes as Etape[]);
    } catch {
      setRefus("La rédaction a échoué.");
    } finally {
      setRedaction(false);
    }
  }

  async function enregistrer() {
    setRefus(null);
    let charge;
    try {
      const audience = normaliserAudience(audienceCourante());
      charge = {
        nom: normaliserNom(nom),
        objectif,
        audience,
        etapes: normaliserEtapes(etapes, audience),
        regles: normaliserRegles(regles),
        boite: normaliserBoite(boite),
      };
      if (!charge.boite && boites.length > 1) {
        throw new SequenceInvalideError("Plusieurs boîtes peuvent envoyer ces messages : choisissez laquelle.");
      }
    } catch (err) {
      setRefus(err instanceof Error ? err.message : "Vérifiez la saisie.");
      return;
    }

    setEnvoi(true);
    try {
      const r = await fetch(initiale ? `/api/growth/${initiale.id}` : "/api/growth", {
        method: initiale ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(charge),
      });
      const c = await r.json().catch(() => ({}));
      if (!r.ok) {
        setRefus(c?.error ?? "La séquence n'a pas pu être enregistrée.");
        return;
      }
      router.push(`/growth/${initiale ? initiale.id : c.id}`);
    } catch {
      setRefus("La séquence n'a pas pu être enregistrée.");
    } finally {
      setEnvoi(false);
    }
  }

  const exemple = donneesExemple(champs.map((c) => c.cle));

  return (
    <div className="space-y-6">
      <Section title="La séquence" visite="growth-nom">
        <div className="space-y-4">
          <Field label="Nom" required hint="Pour vous : « Relance devis printemps », « Reprise clients 2025 »…">
            {({ id, invalid }) => (
              <Input id={id} invalid={invalid} value={nom} onChange={(e) => setNom(e.target.value)} maxLength={160} placeholder="Ex. : relance des devis sans réponse" />
            )}
          </Field>
          <Field label="Ce que vous voulez obtenir" hint="Le brief : ce que l'IA lira pour proposer les messages, et ce que vous relirez dans six mois.">
            {({ id, invalid }) => (
              <textarea
                id={id}
                rows={3}
                value={objectif}
                onChange={(e) => setObjectif(e.target.value)}
                maxLength={2000}
                placeholder="Ex. : obtenir un retour sur les devis envoyés il y a plus d'une semaine, proposer un appel de dix minutes."
                className={`${inputClasses(invalid)} resize-y`}
              />
            )}
          </Field>
        </div>
      </Section>

      <Section visite="growth-audience" title="À qui" description="Les destinataires sont lus dans vos données, avec vos droits, à chaque passe. Chacun n'entre qu'une fois.">
        {proposables.length === 0 ? (
          <p className="text-sm text-ink-muted">Aucune audience n&apos;est disponible : le CRM ou l&apos;ERP doivent être compris dans votre forfait.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {proposables.map((a) => {
              const actif = a.cle === type;
              return (
                <button
                  key={a.cle}
                  type="button"
                  onClick={() => changerType(a.cle)}
                  aria-pressed={actif}
                  className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                    actif ? "border-accent bg-accent-soft" : "border-line bg-surface hover:bg-surface-2"
                  }`}
                >
                  <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${actif ? "bg-accent text-white" : "bg-surface-2 text-ink-muted"}`}>
                    <a.icone className="size-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-ink">{a.titre}</span>
                    <span className="block text-xs leading-relaxed text-ink-muted">{a.description}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {etatsProposes.length > 0 ? (
            <div className="space-y-1.5 sm:col-span-2">
              <p className="text-[13px] font-medium text-ink">États retenus</p>
              <p className="text-xs text-ink-muted">Aucun coché : tous ces états.</p>
              <div className="flex flex-wrap gap-2">
                {etatsProposes.map((e) => {
                  const coche = statuts.includes(e.valeur);
                  return (
                    <label key={e.valeur} className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-[13px] ${coche ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface text-ink"}`}>
                      <input
                        type="checkbox"
                        checked={coche}
                        onChange={(ev) => setStatuts((l) => (ev.target.checked ? [...l, e.valeur] : l.filter((x) => x !== e.valeur)))}
                        className="size-3.5 accent-[var(--color-accent)]"
                      />
                      {e.libelle}
                    </label>
                  );
                })}
              </div>
            </div>
          ) : null}
          {type === "crm_pistes" ? (
            <Field label="Pistes créées depuis au plus" hint="En jours. Au-delà, la piste est trop ancienne pour une relance automatique.">
              {({ id, invalid }) => <Input id={id} invalid={invalid} type="number" min={1} max={365} value={joursMax} onChange={(e) => setJoursMax(e.target.value)} />}
            </Field>
          ) : null}
          {type === "crm_affaires" ? (
            <Field label="Sans mouvement depuis au moins" hint="En jours, depuis la dernière modification de l'affaire.">
              {({ id, invalid }) => <Input id={id} invalid={invalid} type="number" min={1} max={365} value={joursSansActivite} onChange={(e) => setJoursSansActivite(e.target.value)} />}
            </Field>
          ) : null}
          {type === "erp_devis" ? (
            <Field label="Devis envoyés depuis au moins" hint="En jours. Le devis doit être validé et encore ouvert.">
              {({ id, invalid }) => <Input id={id} invalid={invalid} type="number" min={1} max={180} value={joursSansActivite} onChange={(e) => setJoursSansActivite(e.target.value)} />}
            </Field>
          ) : null}
          {type === "erp_clients_dormants" ? (
            <Field label="Sans facture depuis au moins" hint="En mois. Un client qui n'a jamais commandé n'entre pas.">
              {({ id, invalid }) => <Input id={id} invalid={invalid} type="number" min={1} max={36} value={moisSansCommande} onChange={(e) => setMoisSansCommande(e.target.value)} />}
            </Field>
          ) : null}
        </div>
        {definition ? (
          <p className="mt-4 text-xs leading-relaxed text-ink-muted">
            <span className="font-semibold text-ink">Sort de la séquence quand : </span>
            {definition.arrets.join(" ; ")} ; ou quand la personne demande à ne plus recevoir de messages.
          </p>
        ) : null}
      </Section>

      <Section
        visite="growth-messages"
        title="Les messages"
        description={`Jusqu'à ${ETAPES_MAX}, espacés de quelques jours. La signature de la boîte et le lien de désinscription sont ajoutés à l'envoi.`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <select value={ton} onChange={(e) => setTon(e.target.value as typeof ton)} className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink" aria-label="Ton">
              <option value="sobre">Ton sobre</option>
              <option value="chaleureux">Ton chaleureux</option>
              <option value="direct">Ton direct</option>
            </select>
            <select value={nbEtapes} onChange={(e) => setNbEtapes(Number(e.target.value))} className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink" aria-label="Nombre de messages">
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>{n} message{n > 1 ? "s" : ""}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void rediger()}
              disabled={redaction || solde < COUT_REDACTION || !proposables.length}
              title={solde < COUT_REDACTION ? `Il faut ${COUT_REDACTION} crédits` : undefined}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-hover disabled:opacity-50"
            >
              {redaction ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
              Rédiger avec l&apos;IA ({COUT_REDACTION} crédits)
            </button>
          </div>
        }
      >
        <div className="space-y-5">
          {etapes.map((e, i) => (
            <div key={i} className="rounded-xl border border-line bg-canvas p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-ink">Message {i + 1}</p>
                <div className="flex items-center gap-2">
                  {i > 0 ? (
                    <label className="flex items-center gap-2 text-xs text-ink-muted">
                      envoyé
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={e.delaiJours}
                        onChange={(ev) => majEtape(i, { delaiJours: Number(ev.target.value) })}
                        className="w-16 rounded-lg border border-line bg-surface px-2 py-1 text-[13px] text-ink"
                        aria-label={`Délai du message ${i + 1}`}
                      />
                      jour(s) après le précédent
                    </label>
                  ) : (
                    <span className="text-xs text-ink-muted">envoyé dès l&apos;inscription</span>
                  )}
                  {etapes.length > 1 ? (
                    <button type="button" onClick={() => setEtapes((l) => l.filter((_, k) => k !== i))} aria-label={`Retirer le message ${i + 1}`} className="grid size-8 place-items-center rounded-lg text-ink-faint hover:bg-surface-hover hover:text-[var(--color-danger)]">
                      <Trash2 className="size-4" />
                    </button>
                  ) : null}
                </div>
              </div>
              <div className="mt-3 space-y-3">
                <Field label="Objet" required>
                  {({ id, invalid }) => <Input id={id} invalid={invalid} value={e.objet} onChange={(ev) => majEtape(i, { objet: ev.target.value })} maxLength={150} placeholder="Ex. : votre devis {{devis_numero}}" />}
                </Field>
                <Field label="Texte" required>
                  {({ id, invalid }) => (
                    <textarea id={id} rows={7} value={e.corps} onChange={(ev) => majEtape(i, { corps: ev.target.value })} maxLength={3000} placeholder={"Bonjour {{prenom}},\n\n…"} className={`${inputClasses(invalid)} resize-y font-mono text-[12.5px]`} />
                  )}
                </Field>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] uppercase tracking-wider text-ink-faint">Insérer :</span>
                  {champs.map((c) => (
                    <button key={c.cle} type="button" onClick={() => insererChamp(i, c.cle)} className="rounded-md border border-line bg-surface px-2 py-0.5 font-mono text-[11px] text-ink-muted hover:text-ink">
                      {`{{${c.cle}}}`}
                    </button>
                  ))}
                </div>
                {e.corps ? (
                  <details className="rounded-lg border border-line bg-surface p-3 text-xs text-ink-muted">
                    <summary className="cursor-pointer font-medium text-ink">Aperçu avec des données d&apos;exemple</summary>
                    <p className="mt-2 font-semibold text-ink">{rendre(e.objet, exemple)}</p>
                    <p className="mt-1 whitespace-pre-wrap leading-relaxed">{rendre(e.corps, exemple)}</p>
                  </details>
                ) : null}
              </div>
            </div>
          ))}
          {etapes.length < ETAPES_MAX ? (
            <button type="button" onClick={() => setEtapes((l) => [...l, { delaiJours: 3, objet: "", corps: "" }])} className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-line-strong px-3 py-2 text-[13px] font-medium text-ink-muted hover:text-ink">
              <Plus className="size-4" />
              Ajouter un message
            </button>
          ) : null}
        </div>
      </Section>

      <Section visite="growth-regles" title="Les règles" description="Le rythme et les arrêts. Les heures sont celles de Paris.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Messages par jour, au plus" hint={`Jusqu'à ${PLAFOND_JOUR_MAX}. Une boîte ordinaire qui en envoie davantage finit en indésirable.`}>
            {({ id, invalid }) => <Input id={id} invalid={invalid} type="number" min={1} max={PLAFOND_JOUR_MAX} value={regles.plafondJour} onChange={(e) => setRegles({ ...regles, plafondJour: Number(e.target.value) })} />}
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Entre">
              {({ id, invalid }) => (
                <Select id={id} invalid={invalid} value={regles.fenetre.debut} onChange={(e) => setRegles({ ...regles, fenetre: { ...regles.fenetre, debut: Number(e.target.value) } })}>
                  {HEURES.map((h) => <option key={h} value={h}>{h} h</option>)}
                </Select>
              )}
            </Field>
            <Field label="et">
              {({ id, invalid }) => (
                <Select id={id} invalid={invalid} value={regles.fenetre.fin} onChange={(e) => setRegles({ ...regles, fenetre: { ...regles.fenetre, fin: Number(e.target.value) } })}>
                  {HEURES.map((h) => <option key={h} value={h}>{h} h</option>)}
                </Select>
              )}
            </Field>
          </div>
          <label className="flex cursor-pointer items-center gap-3 text-sm text-ink">
            <input type="checkbox" checked={regles.joursOuvres} onChange={(e) => setRegles({ ...regles, joursOuvres: e.target.checked })} className="size-4 accent-[var(--color-accent)]" />
            Du lundi au vendredi seulement
          </label>
          <label className="flex cursor-pointer items-center gap-3 text-sm text-ink">
            <input type="checkbox" checked={regles.arretSiReponse} onChange={(e) => setRegles({ ...regles, arretSiReponse: e.target.checked })} className="size-4 accent-[var(--color-accent)]" />
            Arrêter dès qu&apos;on répond
          </label>
        </div>
      </Section>

      <Section title="Depuis quelle boîte" description="Les messages partent d'une boîte de votre entreprise, avec sa signature. Les réponses y arrivent.">
        {boites.length === 0 ? (
          <p className="text-sm text-ink-muted">
            Aucune messagerie n&apos;est raccordée. Raccordez une boîte dans Réglages → Messagerie : la séquence pourra être enregistrée, pas activée.
          </p>
        ) : (
          <Field label="Boîte d'envoi" required={boites.length > 1}>
            {({ id, invalid }) => (
              <Select id={id} invalid={invalid} value={boite} onChange={(e) => setBoite(e.target.value)}>
                {boites.length > 1 ? <option value="">Choisir…</option> : null}
                {boites.map((b) => (
                  <option key={b.id} value={b.id}>{b.adresse} — {b.libelle}</option>
                ))}
              </Select>
            )}
          </Field>
        )}
      </Section>

      {refus ? (
        <p className="rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger-soft)] px-4 py-3 text-[13px] text-ink">{refus}</p>
      ) : null}

      <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-ink-muted">
          <span className="font-semibold text-ink">{COUT_MESSAGE} crédit par message envoyé.</span>{" "}
          Rien ne part avant l&apos;activation, depuis la fiche.
        </p>
        <button
          type="button"
          onClick={() => void enregistrer()}
          disabled={envoi}
          data-visite="growth-enregistrer"
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-accent px-5 py-3 text-sm font-bold text-white shadow-xs transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
        >
          {envoi ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          {initiale ? "Enregistrer les modifications" : "Enregistrer le brouillon"}
        </button>
      </div>
    </div>
  );
}
