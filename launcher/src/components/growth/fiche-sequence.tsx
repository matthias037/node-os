"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CircleAlert,
  Loader2,
  MailCheck,
  MessageSquareReply,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Send,
  Square,
  Trash2,
  Users,
} from "lucide-react";
import { COUT_MESSAGE, STATUTS_INSCRIT, STATUTS_SEQUENCE, audienceParCle } from "@/config/growth";
import { missionDeObjectif, missionParCle } from "@/config/growth-missions";
import { libelleDate } from "@/lib/growth/calendrier";
import { Section, SectionLabel } from "@/components/erp/section";
import { StatTile } from "@/components/erp/stat-tile";
import { TEINTES } from "@/components/growth/liste-sequences";
import type { Destinataire, Inscrit, Sequence } from "@/lib/growth/types";

/**
 * La fiche d'une séquence : ce qu'elle vise, ce qu'elle dit, ce qu'elle a fait.
 *
 * L'aperçu de l'audience est relu à l'ouverture, avec les droits de la
 * personne — il n'inscrit personne. Les compteurs et la liste sont relus
 * toutes les trente secondes tant que la séquence est active.
 */

interface Apercu {
  audience: { total: number; nouveaux: number; dejaInscrits: number; desinscrits: number; exemples: Destinataire[] } | null;
  messages: Array<{ objet: string; corps: string } | null>;
  adresse: string;
  erreur: string | null;
}

export function FicheSequence({
  initiale,
  inscritsInitiaux,
  peutGerer,
  monEmail,
}: {
  initiale: Sequence;
  inscritsInitiaux: Inscrit[];
  peutGerer: boolean;
  monEmail: string;
}) {
  const router = useRouter();
  const [s, setS] = useState(initiale);
  const [inscrits, setInscrits] = useState(inscritsInitiaux);
  const [apercu, setApercu] = useState<Apercu | null>(null);
  const [chargement, setChargement] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [message, setMessage] = useState<{ ton: "ok" | "danger"; texte: string } | null>(null);
  const [etapeTest, setEtapeTest] = useState(0);

  const relire = useCallback(async () => {
    const r = await fetch(`/api/growth/${initiale.id}`, { cache: "no-store" }).catch(() => null);
    if (!r || !r.ok) return;
    const c = await r.json().catch(() => null);
    if (c?.sequence) {
      setS(c.sequence as Sequence);
      setInscrits((c.inscrits ?? []) as Inscrit[]);
    }
  }, [initiale.id]);

  // Lit l'aperçu sans toucher à l'état : c'est l'appelant qui décide quoi en
  // faire — l'effet de montage le pose, le bouton « Relire » aussi.
  const lireApercu = useCallback(async (): Promise<Apercu> => {
    try {
      const r = await fetch(`/api/growth/${initiale.id}/apercu`, { cache: "no-store" });
      const c = await r.json().catch(() => ({}));
      return {
        audience: r.ok ? c.audience : null,
        messages: c.messages ?? [],
        adresse: c.adresse ?? "",
        erreur: r.ok ? null : (c.error ?? "L'audience n'a pas pu être lue."),
      };
    } catch {
      return { audience: null, messages: [], adresse: "", erreur: "L'audience n'a pas pu être lue." };
    }
  }, [initiale.id]);

  useEffect(() => {
    let vivant = true;
    void lireApercu().then((a) => {
      if (vivant) setApercu(a);
    });
    return () => {
      vivant = false;
    };
  }, [lireApercu]);

  async function relireApercu() {
    setChargement(true);
    try {
      setApercu(await lireApercu());
    } finally {
      setChargement(false);
    }
  }

  useEffect(() => {
    if (s.statut !== "active") return;
    const minuteur = setInterval(() => void relire(), 30_000);
    return () => clearInterval(minuteur);
  }, [s.statut, relire]);

  async function changerEtat(statut: "active" | "pause" | "terminee") {
    setMessage(null);
    setOccupe(true);
    try {
      const r = await fetch(`/api/growth/${s.id}/etat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ statut }),
      });
      const c = await r.json().catch(() => ({}));
      if (!r.ok) {
        setMessage({ ton: "danger", texte: c?.error ?? "Le changement d'état a échoué." });
        return;
      }
      await relire();
      if (statut === "active") setMessage({ ton: "ok", texte: "Séquence activée : la première passe a lieu dans les dix minutes, aux heures ouvrées." });
    } finally {
      setOccupe(false);
    }
  }

  async function envoyerTest() {
    setMessage(null);
    setOccupe(true);
    try {
      const r = await fetch(`/api/growth/${s.id}/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ etape: etapeTest }),
      });
      const c = await r.json().catch(() => ({}));
      if (!r.ok) setMessage({ ton: "danger", texte: c?.error ?? "Le message de test n'est pas parti." });
      else setMessage({ ton: "ok", texte: `Message ${etapeTest + 1} envoyé à ${c.destinataire} depuis ${c.expediteur}.` });
    } finally {
      setOccupe(false);
    }
  }

  async function supprimer() {
    if (!window.confirm(s.statut === "active" ? "Supprimer cette séquence active ? Plus aucun message ne partira." : "Supprimer définitivement cette séquence ?")) return;
    setOccupe(true);
    try {
      const r = await fetch(`/api/growth/${s.id}`, { method: "DELETE" });
      if (r.ok) router.push("/growth");
      else setMessage({ ton: "danger", texte: "La suppression a échoué." });
    } finally {
      setOccupe(false);
    }
  }

  const statut = STATUTS_SEQUENCE[s.statut];
  const definition = audienceParCle(s.audience.type);
  const nb = new Intl.NumberFormat("fr-FR");

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="space-y-3">
        <Link href="/growth" className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted transition-colors hover:text-ink">
          <ArrowLeft className="size-3.5" />
          Toutes les séquences
        </Link>
        <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-ink">{s.nom}</h1>
              <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${TEINTES[statut.ton]}`}>{statut.libelle}</span>
            </div>
            <p className="text-sm text-ink-muted">
              {definition?.titre ?? s.audience.type} · {s.etapes.length} message{s.etapes.length > 1 ? "s" : ""}
              {s.createurNom ? ` · créée par ${s.createurNom}` : ""}
              {s.dernierePasseLe ? ` · dernière passe ${libelleDate(s.dernierePasseLe)}` : ""}
            </p>
            {s.objectif ? <p className="text-sm text-ink"><span className="text-ink-muted">Objectif : </span>{missionParCle(missionDeObjectif(s.objectif) ?? "")?.titre ?? s.objectif}</p> : null}
          </div>
          {peutGerer ? (
            <div className="flex shrink-0 flex-wrap gap-2">
              {s.statut === "active" ? (
                <Bouton onClick={() => void changerEtat("pause")} disabled={occupe} icone={Pause}>Mettre en pause</Bouton>
              ) : s.statut !== "terminee" ? (
                <Bouton onClick={() => void changerEtat("active")} disabled={occupe} icone={Play} principal>
                  {s.statut === "pause" ? "Reprendre" : "Activer"}
                </Bouton>
              ) : null}
              {s.statut !== "active" ? (
                <Link href={`/growth/${s.id}/modifier`} className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-surface-hover">
                  <Pencil className="size-4" />
                  Modifier
                </Link>
              ) : null}
              {s.statut === "active" || s.statut === "pause" ? (
                <Bouton onClick={() => void changerEtat("terminee")} disabled={occupe} icone={Square}>Terminer</Bouton>
              ) : null}
              <Bouton onClick={() => void supprimer()} disabled={occupe} icone={Trash2} danger>Supprimer</Bouton>
            </div>
          ) : null}
        </header>
      </div>

      {s.statut === "pause" && s.motifPause ? (
        <p className="flex items-start gap-2 rounded-xl border border-[var(--color-warn)]/40 bg-[color-mix(in_oklab,var(--color-warn)_10%,transparent)] px-4 py-3 text-[13px] text-ink">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
          <span><span className="font-semibold">Mise en pause automatiquement : </span>{s.motifPause}</span>
        </p>
      ) : null}
      {s.statut === "active" ? (
        <p className="text-xs text-ink-muted">
          Une passe toutes les dix minutes : nouveaux destinataires inscrits, réponses et documents relus, messages dus envoyés entre {s.regles.fenetre.debut} h et {s.regles.fenetre.fin} h{s.regles.joursOuvres ? ", du lundi au vendredi" : ""}, {s.regles.plafondJour} par jour au plus. Vous pouvez fermer la page.
        </p>
      ) : null}
      {message ? (
        <p className={`rounded-xl border px-4 py-3 text-[13px] text-ink ${message.ton === "ok" ? "border-[var(--color-ok)]/40 bg-[color-mix(in_oklab,var(--color-ok)_10%,transparent)]" : "border-[var(--color-danger)]/40 bg-[var(--color-danger-soft)]"}`}>
          {message.texte}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Inscrits" value={nb.format(s.stats.inscrits)} icon={Users} hint={`${s.stats.enCours} en cours`} />
        <StatTile label="Messages envoyés" value={nb.format(s.stats.envoyes)} icon={MailCheck} hint={`${COUT_MESSAGE} crédit chacun`} />
        <StatTile label="Réponses" value={nb.format(s.stats.repondus)} icon={MessageSquareReply} tone={s.stats.repondus > 0 ? "ok" : "neutral"} />
        <StatTile label="Sortis" value={nb.format(s.stats.arretes + s.stats.desinscrits)} icon={Square} hint={`${s.stats.desinscrits} désinscrit${s.stats.desinscrits > 1 ? "s" : ""}, ${s.stats.echecs} échec${s.stats.echecs > 1 ? "s" : ""}`} tone={s.stats.echecs > 0 ? "warn" : "neutral"} />
      </div>

      <Section
        title="L'audience, maintenant"
        description={definition ? `${definition.titre} — ${definition.description}` : undefined}
        action={
          <button type="button" onClick={() => void relireApercu()} disabled={chargement} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover disabled:opacity-50">
            {chargement ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            Relire
          </button>
        }
      >
        {!apercu ? (
          <p className="text-sm text-ink-muted">Lecture de vos données…</p>
        ) : apercu?.erreur ? (
          <p className="text-sm text-[var(--color-danger)]">{apercu.erreur}</p>
        ) : apercu?.audience ? (
          <div className="space-y-3">
            <p className="text-sm text-ink">
              <span className="font-semibold">{apercu.audience.total}</span> destinataire{apercu.audience.total > 1 ? "s" : ""} correspondent aujourd&apos;hui :{" "}
              <span className="font-semibold">{apercu.audience.nouveaux}</span> à inscrire à la prochaine passe,{" "}
              {apercu.audience.dejaInscrits} déjà inscrit{apercu.audience.dejaInscrits > 1 ? "s" : ""}, {apercu.audience.desinscrits} désinscrit{apercu.audience.desinscrits > 1 ? "s" : ""}.
            </p>
            {apercu.audience.exemples.length > 0 ? (
              <div className="overflow-x-auto rounded-xl border border-line">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-line bg-surface-2 text-left text-[11px] uppercase tracking-wider text-ink-faint">
                      <th className="px-3 py-2 font-semibold">Adresse</th>
                      <th className="px-3 py-2 font-semibold">Nom</th>
                      <th className="px-3 py-2 font-semibold">Entreprise</th>
                      <th className="px-3 py-2 font-semibold">Document</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {apercu.audience.exemples.map((d) => (
                      <tr key={d.email}>
                        <td className="px-3 py-2 text-ink">{d.email}</td>
                        <td className="px-3 py-2 text-ink-muted">{d.nom || "—"}</td>
                        <td className="px-3 py-2 text-ink-muted">{d.entreprise || "—"}</td>
                        <td className="px-3 py-2 text-ink-faint">{d.refNom}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ) : null}
      </Section>

      <Section
        title="Les messages"
        description={apercu?.adresse ? `Envoyés depuis ${apercu.adresse}, avec sa signature. Rendus ici avec des données d'exemple.` : "Rendus avec des données d'exemple."}
        action={
          peutGerer && s.etapes.length > 0 ? (
            <div className="flex items-center gap-2">
              <select value={etapeTest} onChange={(e) => setEtapeTest(Number(e.target.value))} className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink" aria-label="Message à tester">
                {s.etapes.map((_, i) => <option key={i} value={i}>Message {i + 1}</option>)}
              </select>
              <button type="button" onClick={() => void envoyerTest()} disabled={occupe} title={`Vous l'envoyer à ${monEmail}`} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-hover disabled:opacity-50">
                <Send className="size-3.5" />
                Me l&apos;envoyer
              </button>
            </div>
          ) : undefined
        }
      >
        <ol className="space-y-4">
          {s.etapes.map((e, i) => {
            const rendu = apercu?.messages?.[i];
            return (
              <li key={i} className="rounded-xl border border-line bg-canvas p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                  Message {i + 1} · {i === 0 ? "dès l'inscription" : `${e.delaiJours} jour${e.delaiJours > 1 ? "s" : ""} après le précédent`}
                </p>
                <p className="mt-1 text-sm font-semibold text-ink">{rendu?.objet ?? e.objet}</p>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink-muted">{rendu?.corps ?? e.corps}</p>
              </li>
            );
          })}
        </ol>
      </Section>

      <Section title="Destinataires" description="Chacun n'entre qu'une fois. Sort dès qu'une règle le dit." flush>
        {inscrits.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-muted">Personne encore : les inscriptions se font à la première passe, après l&apos;activation.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-line bg-surface-2 text-left text-[11px] uppercase tracking-wider text-ink-faint">
                  <th className="px-5 py-2 font-semibold">Destinataire</th>
                  <th className="px-3 py-2 font-semibold">Étape</th>
                  <th className="px-3 py-2 font-semibold">Prochain envoi</th>
                  <th className="px-3 py-2 font-semibold">État</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {inscrits.map((i) => {
                  const st = STATUTS_INSCRIT[i.statut];
                  return (
                    <tr key={i.id}>
                      <td className="px-5 py-2.5">
                        <p className="text-ink">{i.email}</p>
                        <p className="text-ink-faint">{[i.nom, i.entreprise].filter(Boolean).join(" · ") || i.refNom}</p>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-ink-muted">{Math.min(i.etape, s.etapes.length)}/{s.etapes.length}</td>
                      <td className="px-3 py-2.5 text-ink-muted">{i.statut === "en_cours" ? libelleDate(i.prochaineLe) : "—"}</td>
                      <td className="px-3 py-2.5">
                        <span className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${TEINTES[st.ton]}`}>{st.libelle}</span>
                        {i.motif ? <p className="mt-0.5 max-w-xs truncate text-ink-faint" title={i.motif}>{i.motif}</p> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {s.journal.length > 0 ? (
        <Section title="Journal" flush>
          <ol className="divide-y divide-line">
            {[...s.journal].reverse().map((e, i) => (
              <li key={i} className="flex gap-3 px-5 py-2 text-xs">
                <span className="w-32 shrink-0 tabular-nums text-ink-faint">{libelleDate(e.le)}</span>
                <span className="text-ink">{e.texte}</span>
              </li>
            ))}
          </ol>
        </Section>
      ) : null}

      <div>
        <SectionLabel>Ce que le destinataire voit</SectionLabel>
        <p className="mt-1 text-xs leading-relaxed text-ink-faint">
          Chaque message part de votre adresse, avec la signature de la boîte, et porte en pied qui écrit et un lien pour ne plus recevoir de messages — obligatoire en prospection professionnelle, et impossible à retirer.
        </p>
      </div>
    </div>
  );
}

function Bouton({
  children, onClick, disabled, icone: Icone, principal = false, danger = false,
}: {
  children: React.ReactNode; onClick: () => void; disabled?: boolean;
  icone: React.ComponentType<{ className?: string }>; principal?: boolean; danger?: boolean;
}) {
  const classes = principal
    ? "bg-accent text-white hover:bg-accent-hover"
    : danger
      ? "border border-line bg-surface text-ink-muted hover:border-[var(--color-danger)]/40 hover:text-[var(--color-danger)]"
      : "border border-line bg-surface text-ink hover:bg-surface-hover";
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-medium transition-colors disabled:opacity-50 ${classes}`}>
      <Icone className="size-4" />
      {children}
    </button>
  );
}
