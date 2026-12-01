"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Monitor,
  KeyRound,
  Plus,
  Power,
  Trash2,
  Copy,
  Check,
  Loader2,
  ShieldAlert,
  CalendarClock,
  RefreshCw,
  SlidersHorizontal,
  Hammer,
  AlertTriangle,
  Hourglass,
} from "lucide-react";
import { heureDeChamp, motifDuCode, type EtatCode } from "@/lib/pointage/etat-codes";

/**
 * Réglages du pointage : les bornes, et les codes des salariés.
 *
 * ⚠️  UN JETON ET UN CODE NE SONT MONTRÉS QU'UNE FOIS. Ils ne sont pas
 *     conservés en clair — exactement comme un mot de passe. Cet écran ne peut
 *     donc pas les relire, et c'est délibéré : pouvoir le faire transformerait
 *     cette page en liste des identifiants de tout le personnel.
 */

interface Borne {
  id: string;
  nom: string;
  active: boolean;
  installeeParNom: string;
  derniereActivite: string | null;
  bloqueeJusqua: string | null;
}

interface Code {
  employe: string;
  employeNom: string;
  longueur: number;
  majLe: string;
}

interface Reglages {
  longueurCode: number;
  productionActive: boolean;
}

interface AffaireVue {
  affaire: string;
  libelle: string;
  /** Le numéro que les opérateurs tapent sur la borne. */
  numero: string;
  /** Le temps où quelqu'un était dessus. */
  operateur: string;
  /** Le temps où la machine a tourné seule. */
  masque: string;
  enCours: boolean;
  bonnes: number;
  rebutees: number;
  passages: number;
}

interface Salarie {
  id: string;
  nom: string;
  /** Le statut ERPNext : Active, Inactive, Suspended, Left. */
  statut: string;
  rattache: boolean;
}

interface Horaire {
  nom: string;
  debut: string;
  fin: string;
  actif: boolean;
  derniereConversion: string | null;
  depuis: string | null;
  salariesRattaches: number;
}

interface Journee {
  salarie: string;
  date: string;
  statut: string;
  heures: number | null;
  entree: string | null;
  sortie: string | null;
}

export default function ReglagesPointage() {
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [bornes, setBornes] = useState<Borne[]>([]);
  const [codes, setCodes] = useState<Code[]>([]);
  const [salaries, setSalaries] = useState<Salarie[]>([]);
  const [personnelLu, setPersonnelLu] = useState(true);
  const [etatsCodes, setEtatsCodes] = useState<Record<string, EtatCode>>({});
  const [horaire, setHoraire] = useState<Horaire | null>(null);
  const [journees, setJournees] = useState<Journee[]>([]);
  const [reglages, setReglages] = useState<Reglages>({ longueurCode: 6, productionActive: false });
  const [affaires, setAffaires] = useState<AffaireVue[]>([]);
  const [debut, setDebut] = useState("09:00");
  const [fin, setFin] = useState("17:00");

  const [nomBorne, setNomBorne] = useState("");
  const [secret, setSecret] = useState<{ titre: string; valeur: string; pour: string } | null>(null);
  const [copie, setCopie] = useState(false);
  const [occupe, setOccupe] = useState(false);

  const charger = useCallback(async () => {
    try {
      const r = await fetch("/api/settings/pointage", { cache: "no-store" });
      if (!r.ok) {
        const c = await r.json().catch(() => ({}));
        setErreur(
          c?.error === "plan_upgrade_required"
            ? "Le pointage fait partie du module RH, absent de votre forfait."
            : "Le pointage n'a pas pu être chargé.",
        );
        return;
      }
      const c = await r.json();
      setBornes(c.bornes ?? []);
      setCodes(c.codes ?? []);
      setSalaries(c.salaries ?? []);
      setPersonnelLu(c.personnelLu !== false);
      setEtatsCodes(c.etatsCodes ?? {});
      setHoraire(c.horaire ?? null);
      setJournees(c.journees ?? []);
      if (c.reglages) setReglages(c.reglages);
      setAffaires(c.affaires ?? []);
      if (c.horaire) {
        setDebut(heureDeChamp(c.horaire.debut) || "09:00");
        setFin(heureDeChamp(c.horaire.fin) || "17:00");
      }
      setErreur(null);
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    void charger();
  }, [charger]);

  async function agir(corps: Record<string, unknown>) {
    setOccupe(true);
    try {
      const r = await fetch("/api/settings/pointage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corps),
      });
      const c = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErreur(c?.error ?? "L'opération n'a pas abouti.");
        return null;
      }
      await charger();
      return c;
    } finally {
      setOccupe(false);
    }
  }

  const avecCode = new Set(codes.map((c) => c.employe));
  // ⚠️  Seulement les fiches ACTIVES : la borne refuse les autres, leur donner
  //     un code serait distribuer un code qui ne marche pas.
  const actifs = salaries.filter((s) => s.statut === "Active");
  const sansCode = actifs.filter((s) => !avecCode.has(s.id));
  const parId = new Map(salaries.map((s) => [s.id, s]));
  // ⚠️  Qui détient un code que la borne ne pourra plus envoyer seule. Voir la
  //     migration 042 : la borne part dès qu'on atteint la longueur réglée, donc
  //     un code plus long ou plus court demande la touche Entrée. Nommer ces
  //     personnes est la seule façon d'éviter la file d'attente du lundi matin.
  const codesDeTravers = codes.filter((c) => c.longueur !== reglages.longueurCode);

  return (
    <div className="mx-auto max-w-3xl space-y-8 p-6">
      <div>
        <Link
          href="/settings"
          className="mb-4 inline-flex items-center gap-2 text-xs font-semibold text-ink-muted hover:text-ink"
        >
          <ArrowLeft className="size-4" /> Réglages
        </Link>
        <h1 className="text-xl font-bold text-ink">Pointage</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Une borne à l&apos;entrée, un code par salarié. Les pointages alimentent
          l&apos;assiduité.
        </p>
      </div>

      {/* ⚠️  Le cadre légal est rappelé ICI, au moment de la mise en place, et non
              dans une page d'aide que personne n'ouvre. */}
      <div className="flex gap-3 rounded-xl border border-line bg-surface-2 p-4 text-[13px] leading-relaxed text-ink-muted">
        <ShieldAlert className="size-5 shrink-0 text-ink-faint" />
        <div className="space-y-1">
          <p>
            Le pointage est un traitement de données encadré : informez vos
            salariés de sa mise en place et de sa finalité, et inscrivez-le à
            votre registre des traitements.
          </p>
          <p className="text-ink-faint">
            Le pointage par empreinte digitale n&apos;est pas proposé : la CNIL
            l&apos;encadre par un règlement type qui exige une justification que
            le contrôle horaire ne fournit pas.
          </p>
        </div>
      </div>

      {erreur && (
        <p className="rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger-soft)] p-3 text-sm text-ink">
          {erreur}
        </p>
      )}

      {/* ── Le secret, montré une seule fois ─────────────────────────────── */}
      {secret && (
        <div className="space-y-3 rounded-2xl border border-accent bg-accent-soft p-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-accent">
            {secret.titre}
          </p>
          <p className="text-sm text-ink">{secret.pour}</p>
          <div className="flex items-center gap-2">
            <code className="flex-1 rounded-xl border border-line bg-surface px-4 py-3 text-center text-lg font-semibold tracking-widest text-ink">
              {secret.valeur}
            </code>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(secret.valeur);
                setCopie(true);
                window.setTimeout(() => setCopie(false), 2000);
              }}
              className="grid size-11 place-items-center rounded-xl border border-line text-ink-muted hover:bg-surface-2"
              aria-label="Copier"
            >
              {copie ? <Check className="size-4" /> : <Copy className="size-4" />}
            </button>
          </div>
          <p className="text-xs font-semibold text-ink-muted">
            ⚠️ Notez-le maintenant : il ne sera plus jamais affiché. Nous ne le
            conservons pas en clair, et personne — nous compris — ne peut le
            retrouver.
          </p>
          <button
            type="button"
            onClick={() => setSecret(null)}
            className="text-xs font-semibold text-ink-muted underline"
          >
            J&apos;ai noté, masquer
          </button>
        </div>
      )}

      {chargement ? (
        <p className="flex items-center gap-2 text-sm text-ink-muted">
          <Loader2 className="size-4 animate-spin" /> Chargement…
        </p>
      ) : (
        <>
          {/* ── Les bornes ─────────────────────────────────────────────────── */}
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-bold text-ink">
              <Monitor className="size-4" /> Bornes
            </h2>
            <p className="text-[13px] text-ink-muted">
              Ouvrez <code className="rounded bg-surface-2 px-1">/pointage</code> sur
              le PC ou la tablette de l&apos;entrée, saisissez le jeton une fois, et
              laissez la page ouverte en plein écran.
            </p>

            {bornes.length === 0 ? (
              <p className="text-sm text-ink-faint">Aucune borne installée.</p>
            ) : (
              <ul className="space-y-2">
                {bornes.map((b) => (
                  <li
                    key={b.id}
                    className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-ink">{b.nom}</span>
                      <span className="block text-xs text-ink-muted">
                        Installée par {b.installeeParNom}
                        {b.derniereActivite
                          ? ` · dernier pointage ${new Date(b.derniereActivite).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}`
                          : " · jamais utilisée"}
                        {b.bloqueeJusqua && new Date(b.bloqueeJusqua) > new Date()
                          ? " · suspendue (trop d'essais)"
                          : ""}
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={occupe}
                      onClick={() => void agir({ action: "basculer_borne", id: b.id })}
                      title={b.active ? "Désactiver" : "Réactiver"}
                      className={`grid size-9 place-items-center rounded-lg border ${
                        b.active
                          ? "border-[var(--color-ok)]/40 text-[var(--color-ok)]"
                          : "border-line text-ink-faint"
                      }`}
                    >
                      <Power className="size-4" />
                    </button>
                    <button
                      type="button"
                      disabled={occupe}
                      onClick={() => {
                        if (window.confirm(`Supprimer la borne « ${b.nom} » ?`)) {
                          void agir({ action: "supprimer_borne", id: b.id });
                        }
                      }}
                      className="grid size-9 place-items-center rounded-lg border border-line text-ink-faint hover:text-[var(--color-danger)]"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex gap-2">
              <input
                data-visite="pointage-nom"
                value={nomBorne}
                onChange={(e) => setNomBorne(e.target.value)}
                placeholder="Entrée principale"
                className="flex-1 rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
              />
              <button
                type="button"
                data-visite="pointage-installer"
                disabled={occupe || !nomBorne.trim()}
                onClick={async () => {
                  const c = await agir({ action: "creer_borne", nom: nomBorne });
                  if (c?.jeton) {
                    setSecret({
                      titre: "Jeton de la borne",
                      valeur: c.jeton,
                      pour: `À saisir une fois sur l'appareil « ${nomBorne} ».`,
                    });
                    setNomBorne("");
                  }
                }}
                className="flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-accent-ink disabled:opacity-40"
              >
                <Plus className="size-4" /> Installer une borne
              </button>
            </div>
          </section>

          {/* ── Ce que le Dirigeant règle ──────────────────────────────────── */}
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-bold text-ink">
              <SlidersHorizontal className="size-4" /> Réglages de la borne
            </h2>

            <div className="space-y-4 rounded-xl border border-line bg-surface p-4">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-ink-muted">Longueur du code</p>
                <div className="flex flex-wrap gap-2">
                  {[2, 3, 4, 5, 6].map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={occupe || n === reglages.longueurCode}
                      onClick={() => void agir({ action: "reglages", longueurCode: n })}
                      className={`h-10 w-12 rounded-xl border text-sm font-bold tabular-nums transition-colors ${
                        n === reglages.longueurCode
                          ? "border-accent bg-accent-soft text-accent-strong"
                          : "border-line bg-surface text-ink-muted hover:bg-surface-2"
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                {/* ⚠️  Le compromis est ÉCRIT, pas laissé à deviner : un code
                        court se tape d'une main devant une borne, et se devine
                        en autant d'essais. */}
                <p className="text-[13px] leading-relaxed text-ink-muted">
                  {reglages.longueurCode <= 3
                    ? `Court et rapide à taper, mais ${10 ** reglages.longueurCode} combinaisons seulement : ne convient qu'à une petite équipe. La borne se suspend après dix essais ratés, c'est ce qui protège réellement.`
                    : `${(10 ** reglages.longueurCode).toLocaleString("fr-FR")} combinaisons. La borne se suspend après dix essais ratés.`}
                </p>
              </div>

              {codesDeTravers.length > 0 && (
                <div className="flex gap-3 rounded-xl border border-[var(--color-warn)]/40 bg-surface-2 p-3">
                  <AlertTriangle className="size-4 shrink-0 text-[var(--color-warn)]" />
                  <div className="space-y-2 text-[13px] leading-relaxed text-ink-muted">
                    <p>
                      {codesDeTravers.length} code
                      {codesDeTravers.length > 1 ? "s" : ""} en circulation
                      {codesDeTravers.length > 1 ? " n'ont" : " n'a"} pas cette
                      longueur. La borne s&apos;envoie dès {reglages.longueurCode}{" "}
                      chiffres : {codesDeTravers.length > 1 ? "ces personnes devront" : "cette personne devra"}{" "}
                      finir par la touche Entrée, ou recevoir un nouveau code.
                    </p>
                    <p className="text-ink-faint">
                      {codesDeTravers.map((c) => c.employeNom).join(", ")}
                    </p>
                  </div>
                </div>
              )}

              <div className="flex items-start gap-3 border-t border-line pt-4">
                <Hammer className="mt-0.5 size-4 shrink-0 text-ink-faint" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm font-semibold text-ink">Pointage de production</p>
                  <p className="text-[13px] leading-relaxed text-ink-muted">
                    Ajoute deux registres à la borne. En <strong>production</strong>,
                    l&apos;opérateur tape son code puis le numéro de sa production —
                    celui d&apos;un projet ou d&apos;une tâche de votre logiciel ; le
                    même geste ouvre, puis referme en demandant les pièces bonnes
                    et rebutées. Les heures partent dans une feuille de temps,
                    laissée en brouillon pour que vous puissiez la corriger avant
                    de la valider.
                  </p>
                  <p className="text-[13px] leading-relaxed text-ink-faint">
                    En <strong>temps masqué</strong>, il déclare simplement qu&apos;une
                    machine tourne seule : un début, une fin. Ce temps compte pour
                    la production, jamais pour ses heures — les deux ne sont
                    jamais additionnés.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={occupe}
                  onClick={() =>
                    void agir({ action: "reglages", productionActive: !reglages.productionActive })
                  }
                  aria-pressed={reglages.productionActive}
                  className={`mt-0.5 h-7 w-12 shrink-0 rounded-full border transition-colors ${
                    reglages.productionActive
                      ? "border-accent bg-accent"
                      : "border-line bg-surface-hover"
                  }`}
                >
                  <span
                    className={`block size-5 rounded-full bg-surface transition-transform ${
                      reglages.productionActive ? "translate-x-6" : "translate-x-0.5"
                    }`}
                  />
                </button>
              </div>
            </div>
          </section>

          {/* ── L'horaire, qui transforme les pointages en journées ────────── */}
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-bold text-ink">
              <CalendarClock className="size-4" /> Horaires et assiduité
            </h2>
            <p className="text-[13px] leading-relaxed text-ink-muted">
              Les pointages deviennent des journées d&apos;assiduité chaque nuit.
              Vous les retrouverez dans{" "}
              <Link href="/rh/presences" className="underline">
                RH → Présences
              </Link>
              .
            </p>

            {/* ⚠️  DIT PLUTÔT QUE MASQUÉ. Vérifié en production : l'ERP marque et
                    SOUMET une absence pour chaque jour ouvré sans pointage, et ce
                    n'est pas désactivable. Le découvrir sur un bulletin de paie
                    serait la pire façon de l'apprendre. */}
            <div className="flex gap-3 rounded-xl border border-[var(--color-warn)]/40 bg-surface-2 p-3 text-[13px] leading-relaxed text-ink-muted">
              <AlertTriangle className="size-4 shrink-0 text-[var(--color-warn)]" />
              <div className="space-y-1">
                <p>
                  Une fois l&apos;assiduité activée, chaque jour ouvré sans
                  pointage devient une <strong>absence</strong> pour les salariés
                  rattachés. Ne rattachez donc que les personnes qui pointent
                  vraiment, et corrigez la journée depuis RH → Présences si
                  quelqu&apos;un a oublié son code.
                </p>
                <p className="text-ink-faint">
                  Les samedis et dimanches sont exclus automatiquement. Les jours
                  fériés ne le sont pas : ils varient d&apos;une entreprise à
                  l&apos;autre, et sont à ajouter à la liste « Jours de repos ».
                </p>
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-line bg-surface p-4">
              <div className="flex flex-wrap items-end gap-3">
                <label className="space-y-1">
                  <span className="block text-xs font-semibold text-ink-muted">Début de journée</span>
                  <input
                    type="time"
                    value={debut}
                    onChange={(e) => setDebut(e.target.value)}
                    className="rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-xs font-semibold text-ink-muted">Fin de journée</span>
                  <input
                    type="time"
                    value={fin}
                    onChange={(e) => setFin(e.target.value)}
                    className="rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
                  />
                </label>
                <button
                  type="button"
                  disabled={occupe}
                  onClick={() => void agir({ action: "poser_horaire", debut, fin })}
                  className="rounded-xl bg-accent px-4 py-2 text-xs font-bold text-accent-ink disabled:opacity-40"
                >
                  {horaire ? "Mettre à jour" : "Activer l'assiduité"}
                </button>
              </div>

              {horaire ? (
                <div className="space-y-2 border-t border-line pt-3">
                  <p className="text-[13px] text-ink-muted">
                    {horaire.salariesRattaches} salarié
                    {horaire.salariesRattaches > 1 ? "s" : ""} rattaché
                    {horaire.salariesRattaches > 1 ? "s" : ""} · assiduité calculée
                    depuis le{" "}
                    {horaire.depuis
                      ? new Date(horaire.depuis).toLocaleDateString("fr-FR")
                      : "—"}
                  </p>
                  {/* ⚠️  « 0 salarié rattaché » sans dire où l'on rattache laissait
                          croire à une panne : le geste est sur chaque code. */}
                  {horaire.salariesRattaches === 0 && (
                    <p className="text-[13px] text-ink-faint">
                      Personne n&apos;est encore rattaché : activez l&apos;assiduité
                      salarié par salarié, dans « Codes des salariés » ci-dessous.
                    </p>
                  )}
                  {/* ⚠️  Rendre le silence lisible : sans cette ligne, une
                          conversion qui ne tourne plus est indiscernable d'une
                          journée sans pointage. */}
                  <p className="text-[13px] text-ink-muted">
                    Dernière conversion :{" "}
                    {horaire.derniereConversion
                      ? new Date(horaire.derniereConversion.replace(" ", "T")).toLocaleString(
                          "fr-FR",
                          { dateStyle: "short", timeStyle: "short" },
                        )
                      : "jamais"}
                  </p>
                  <button
                    type="button"
                    disabled={occupe}
                    onClick={() => void agir({ action: "convertir" })}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-ink-muted hover:bg-surface-2 disabled:opacity-40"
                  >
                    <RefreshCw className="size-3.5" /> Convertir maintenant
                  </button>
                </div>
              ) : (
                <p className="border-t border-line pt-3 text-[13px] text-ink-faint">
                  Tant qu&apos;aucun horaire n&apos;est activé, les pointages sont
                  enregistrés mais ne deviennent pas des journées d&apos;assiduité.
                </p>
              )}
            </div>

            {/* Les dernières journées : la preuve que la chaîne aboutit. */}
            {journees.length > 0 && (
              <div className="overflow-hidden rounded-xl border border-line">
                <table className="w-full text-[13px]">
                  <thead className="bg-surface-2 text-left text-xs text-ink-muted">
                    <tr>
                      <th className="px-3 py-2">Salarié</th>
                      <th className="px-3 py-2">Jour</th>
                      <th className="px-3 py-2">Entrée</th>
                      <th className="px-3 py-2">Sortie</th>
                      <th className="px-3 py-2 text-right">Heures</th>
                    </tr>
                  </thead>
                  <tbody>
                    {journees.map((j, i) => (
                      <tr key={`${j.salarie}-${j.date}-${i}`} className="border-t border-line">
                        <td className="px-3 py-2 text-ink">{j.salarie}</td>
                        <td className="px-3 py-2 text-ink-muted">
                          {new Date(j.date).toLocaleDateString("fr-FR")}
                        </td>
                        <td className="px-3 py-2 text-ink-muted">{j.entree ?? "—"}</td>
                        <td className="px-3 py-2 text-ink-muted">{j.sortie ?? "—"}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-ink">
                          {j.heures !== null ? j.heures.toFixed(2) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* ── Ce que les productions ont coûté ──────────────────────────── */}
          {reglages.productionActive && affaires.length > 0 && (
            <section className="space-y-3">
              <h2 className="flex items-center gap-2 text-sm font-bold text-ink">
                <Hourglass className="size-4" /> Productions
              </h2>
              {/* ⚠️  TROIS COLONNES DE TEMPS ET DE PIÈCES, JAMAIS UN TOTAL. Un
                      opérateur qui lance une machine puis passe sur une autre
                      production fait avancer deux choses à la fois : additionner
                      facturerait deux heures pour une heure d'homme. Et le rebut
                      n'est jamais soustrait — c'est une information de qualité,
                      pas une correction de quantité. */}
              <p className="text-[13px] leading-relaxed text-ink-muted">
                Le temps où quelqu&apos;un était dessus, celui où la machine a
                tourné seule, et ce qui en est sorti. Les deux temps ne
                s&apos;additionnent pas : ils répondent à deux questions
                différentes.
              </p>
              <div className="overflow-x-auto rounded-xl border border-line">
                <table className="w-full text-[13px]">
                  <thead className="bg-surface-2 text-left text-xs text-ink-muted">
                    <tr>
                      <th className="px-3 py-2">Production</th>
                      <th className="px-3 py-2 text-right">Opérateur</th>
                      <th className="px-3 py-2 text-right">Temps masqué</th>
                      <th className="px-3 py-2 text-right">Bonnes</th>
                      <th className="px-3 py-2 text-right">Rebut</th>
                    </tr>
                  </thead>
                  <tbody>
                    {affaires.map((a) => (
                      <tr key={a.affaire} className="border-t border-line">
                        <td className="px-3 py-2 text-ink">
                          {a.libelle}
                          <span className="block text-xs text-ink-faint">
                            {a.numero ? `n° ${a.numero}` : a.affaire}
                            {a.passages > 0 &&
                              ` · ${a.passages} passage${a.passages > 1 ? "s" : ""}`}
                          </span>
                          {a.enCours && (
                            <span className="mt-1 inline-block rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent-strong">
                              machine en marche
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-ink">
                          {a.operateur}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                          {a.masque}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-ink">
                          {a.bonnes}
                        </td>
                        <td
                          className={`px-3 py-2 text-right tabular-nums ${
                            a.rebutees > 0 ? "font-semibold text-[var(--color-warn)]" : "text-ink-faint"
                          }`}
                        >
                          {a.rebutees}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* ── Les codes ──────────────────────────────────────────────────── */}
          <section className="space-y-3" data-visite="pointage-codes">
            <h2 className="flex items-center gap-2 text-sm font-bold text-ink">
              <KeyRound className="size-4" /> Codes des salariés
            </h2>

            {/* ⚠️  DEUX SITUATIONS, DEUX PHRASES. La lecture refusée et le RH
                    sans salarié actif s'affichaient pareil (« Aucun salarié
                    lisible »), juste au-dessus d'un code bien vivant : l'écran
                    se contredisait (19/10/2026). */}
            {!personnelLu ? (
              <p className="text-[13px] text-ink-muted">
                Le personnel n&apos;a pas pu être lu dans le RH. Les codes
                ci-dessous ne sont pas vérifiés : rechargez la page dans un instant.
              </p>
            ) : (
              actifs.length === 0 && (
                <p className="text-[13px] text-ink-muted">
                  Aucun salarié actif dans le RH. Créez sa fiche dans{" "}
                  <Link href="/rh" className="underline">
                    RH → Personnel
                  </Link>{" "}
                  pour lui donner un code.
                </p>
              )
            )}

            {codes.length > 0 && (
              <ul className="space-y-2">
                {codes.map((c) => {
                  const etat = personnelLu ? etatsCodes[c.employe] : undefined;
                  const motif = motifDuCode(etat, parId.get(c.employe)?.statut);
                  return (
                  <li
                    key={c.employe}
                    className={`flex items-center gap-3 rounded-xl border bg-surface p-3 ${
                      motif ? "border-[var(--color-warn)]/50" : "border-line"
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-ink">
                        {c.employeNom}
                      </span>
                      <span className="block text-xs text-ink-muted">
                        Code à {c.longueur} chiffres · attribué le{" "}
                        {new Date(c.majLe).toLocaleDateString("fr-FR")}
                        {horaire && etat === "actif" && (
                          <>
                            {" · "}
                            {/* ⚠️  LE RETRAIT DOIT ÊTRE AUSSI FACILE QUE L'AJOUT.
                                    Un salarié rattaché qui ne pointe pas récolte
                                    une absence chaque nuit : ne pouvoir
                                    qu'activer laissait le Dirigeant sans issue,
                                    sauf à ouvrir l'ERP. */}
                            {salaries.find((s) => s.id === c.employe)?.rattache ? (
                              <button
                                type="button"
                                disabled={occupe}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `Retirer ${c.employeNom} du calcul d'assiduité ? Ses pointages resteront enregistrés, mais ne deviendront plus des journées.`,
                                    )
                                  ) {
                                    void agir({ action: "detacher", employe: c.employe });
                                  }
                                }}
                                className="underline"
                              >
                                assiduité activée — retirer
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={occupe}
                                onClick={() =>
                                  void agir({ action: "rattacher", employe: c.employe })
                                }
                                className="underline"
                              >
                                activer l&apos;assiduité
                              </button>
                            )}
                          </>
                        )}
                      </span>
                      {motif && (
                        <span className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--color-warn)]">
                          <AlertTriangle className="size-3.5 shrink-0" /> {motif}
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      disabled={occupe || (etat !== undefined && etat !== "actif")}
                      onClick={async () => {
                        const c2 = await agir({
                          action: "attribuer_code",
                          employe: c.employe,
                          employeNom: c.employeNom,
                        });
                        if (c2?.code) {
                          setSecret({
                            titre: "Nouveau code",
                            valeur: c2.code,
                            pour: `À remettre à ${c.employeNom}. L'ancien ne fonctionne plus.`,
                          });
                        }
                      }}
                      className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-ink-muted hover:bg-surface-2 disabled:opacity-40"
                    >
                      Nouveau code
                    </button>
                    <button
                      type="button"
                      disabled={occupe}
                      onClick={() => {
                        if (window.confirm(`Retirer le code de ${c.employeNom} ?`)) {
                          void agir({ action: "retirer_code", employe: c.employe });
                        }
                      }}
                      className="grid size-9 place-items-center rounded-lg border border-line text-ink-faint hover:text-[var(--color-danger)]"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                  );
                })}
              </ul>
            )}

            {sansCode.length > 0 && (
              <div className="space-y-2 rounded-xl border border-line bg-surface-2 p-3">
                <p className="text-xs font-semibold text-ink-muted">
                  Sans code ({sansCode.length})
                </p>
                <ul className="flex flex-wrap gap-2">
                  {sansCode.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        disabled={occupe}
                        onClick={async () => {
                          const c = await agir({
                            action: "attribuer_code",
                            employe: s.id,
                            employeNom: s.nom,
                          });
                          if (c?.code) {
                            setSecret({
                              titre: "Code de pointage",
                              valeur: c.code,
                              pour: `À remettre à ${s.nom}.`,
                            });
                          }
                        }}
                        className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:border-accent"
                      >
                        + {s.nom}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
