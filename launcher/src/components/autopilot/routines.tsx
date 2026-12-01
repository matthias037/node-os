"use client";

import { useCallback, useEffect, useState } from "react";
import { Eye, Loader2, Pause, Play, Power } from "lucide-react";
import { ROUTINES, type Routine, type RoutineCle } from "@/config/autopilot-routines";
import { Button } from "@/components/erp/button";
import { CLASSE_CHAMP, Message, Pastille, TuileDegrade, type Retour } from "@/components/ia/connecteurs-kit";

/**
 * Les routines d'Autopilot, en tête de l'écran des automatisations (26/10/2026).
 *
 * Une tuile par routine, un seul geste : « Activer ». Le destinataire est la
 * personne connectée, l'heure est réglée d'avance, la boîte d'envoi se choisit
 * seulement s'il y en a plusieurs. Au-dessus, ce qu'Autopilot a fait ce mois-ci —
 * y compris les fois où il s'est tu parce que tout allait bien.
 */

interface EtatRoutine {
  cle: RoutineCle;
  tache: {
    id: string;
    statut: "actif" | "pause" | "archive";
    prochaineExecution: string | null;
    derniere: { statut: string; le: string; resume: string | null; erreur: string | null } | null;
    createurNom: string;
    boite: string | null;
    destinataires: string[];
  } | null;
}

interface Donnees {
  routines: EtatRoutine[];
  bilan: { verifications: number; messages: number };
  peutCreer: boolean;
  boites: { id: string; adresse: string; libelle: string }[];
  email: string;
}

interface Apercu {
  objet: string;
  corps: string;
  reserve?: string;
}

const quandFr = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const nombre = new Intl.NumberFormat("fr-FR");

async function poster(url: string, corps?: unknown): Promise<Record<string, unknown>> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: corps === undefined ? undefined : JSON.stringify(corps) });
  const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) throw new Error(typeof d.error === "string" ? d.error : "L'opération a échoué.");
  return d;
}

export function RoutinesAutopilot({ apresChangement }: { apresChangement?: () => void }) {
  const [d, setD] = useState<Donnees | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [boite, setBoite] = useState("");
  const [occupe, setOccupe] = useState<RoutineCle | null>(null);
  const [retours, setRetours] = useState<Partial<Record<RoutineCle, Retour>>>({});
  const [apercus, setApercus] = useState<Partial<Record<RoutineCle, Apercu>>>({});

  const charger = useCallback(async () => {
    const r = await fetch("/api/autopilot/routines", { cache: "no-store" });
    const x = (await r.json().catch(() => null)) as (Donnees & { error?: string }) | null;
    if (!r.ok || !x || x.error) {
      setErreur(r.status === 403 ? null : "Les routines n'ont pas pu être lues.");
      return;
    }
    setD(x);
  }, []);

  useEffect(() => {
    // Chargement initial : l'état change après la réponse du serveur.
    void charger();
  }, [charger]);

  if (erreur) return <Message retour={{ ton: "erreur", texte: erreur }} />;
  if (!d) return null;

  async function geste(r: Routine, faire: () => Promise<unknown>) {
    setOccupe(r.cle);
    setRetours((x) => ({ ...x, [r.cle]: undefined }));
    try {
      await faire();
      await charger();
      apresChangement?.();
    } catch (e) {
      setRetours((x) => ({ ...x, [r.cle]: { ton: "erreur", texte: e instanceof Error ? e.message : "L'opération a échoué." } }));
    } finally {
      setOccupe(null);
    }
  }

  async function voirApercu(r: Routine, tacheBoite?: string) {
    setOccupe(r.cle);
    try {
      const x = await poster("/api/autopilot/apercu", {
        action: r.action,
        parametres: { ...r.parametres, destinataires: [d!.email], ...(tacheBoite ? { boite: tacheBoite } : {}) },
      });
      setApercus((a) => ({ ...a, [r.cle]: x.apercu as Apercu }));
    } catch (e) {
      setRetours((x) => ({ ...x, [r.cle]: { ton: "erreur", texte: e instanceof Error ? e.message : "L'aperçu n'a pas pu être composé." } }));
    } finally {
      setOccupe(null);
    }
  }

  const ouvertes = ROUTINES.filter((r) => d.routines.some((x) => x.cle === r.cle));
  const boiteAChoisir = d.boites.length > 1;

  return (
    <section className="space-y-4" data-visite="autopilot-routines">
      <div className="rounded-3xl bg-gradient-to-br from-amber-500 via-orange-500 to-rose-500 p-6 text-white shadow-[0_24px_48px_-24px_rgba(16,24,40,0.45)]">
        <p className="text-sm font-medium text-white/85">Autopilot veille sur votre entreprise</p>
        <p className="mt-1 text-2xl font-bold tracking-tight">
          {d.bilan.verifications > 0
            ? `${nombre.format(d.bilan.verifications)} vérification${d.bilan.verifications > 1 ? "s" : ""} ce mois-ci`
            : "Il travaille quand vous ne lui demandez rien"}
        </p>
        <p className="mt-1 text-sm text-white/85">
          {d.bilan.verifications > 0
            ? `${nombre.format(d.bilan.messages)} message${d.bilan.messages > 1 ? "s" : ""} envoyé${d.bilan.messages > 1 ? "s" : ""}, et le silence les autres fois : tout allait bien.`
            : "Il regarde vos données à heure fixe et ne vous écrit que s'il y a quelque chose à faire."}
        </p>
      </div>

      {boiteAChoisir && d.peutCreer && d.routines.some((x) => !x.tache) ? (
        <label className="flex flex-col gap-1.5 text-sm sm:flex-row sm:items-center sm:gap-3">
          <span className="font-medium text-zinc-800">Les messages partent de</span>
          <select className={`${CLASSE_CHAMP} sm:max-w-sm`} value={boite} onChange={(e) => setBoite(e.target.value)}>
            <option value="">Choisir une boîte…</option>
            {d.boites.map((b) => (
              <option key={b.id} value={b.id}>{b.libelle ? `${b.libelle} · ${b.adresse}` : b.adresse}</option>
            ))}
          </select>
        </label>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-3">
        {ouvertes.map((r) => {
          const t = d.routines.find((x) => x.cle === r.cle)?.tache ?? null;
          const active = t?.statut === "actif";
          const apercu = apercus[r.cle];
          return (
            <div key={r.cle} className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xs">
              <div className="flex items-start justify-between gap-2">
                <TuileDegrade degrade={r.degrade} icone={r.icone} />
                {t ? active ? <Pastille ton="ok">Active</Pastille> : <Pastille ton="attention">En pause</Pastille> : null}
              </div>
              <p className="text-[15px] font-semibold leading-snug text-zinc-900">{r.titre}</p>
              <p className="text-sm leading-relaxed text-zinc-600">{r.promesse}</p>
              <p className="text-xs text-zinc-500">
                {r.quand} · {r.cout}
              </p>

              {t ? (
                <div className="space-y-1 rounded-xl bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
                  {active && t.prochaineExecution ? <p>Prochain passage : {quandFr.format(new Date(t.prochaineExecution))}</p> : null}
                  {t.derniere?.resume ? <p>Dernier passage : {t.derniere.resume}</p> : null}
                  {t.derniere?.erreur ? <p className="text-red-700">Dernier passage en échec : {t.derniere.erreur}</p> : null}
                  <p className="text-zinc-400">Pour {t.destinataires.join(", ") || "personne"} · programmée par {t.createurNom}</p>
                </div>
              ) : null}

              {apercu ? (
                <div className="animate-rise rounded-xl border border-zinc-200 bg-zinc-50 p-3">
                  <p className="text-sm font-semibold text-zinc-900">{apercu.objet}</p>
                  <p className="mt-1 max-h-48 overflow-y-auto whitespace-pre-line text-xs leading-relaxed text-zinc-600">{apercu.corps}</p>
                  {apercu.reserve ? <p className="mt-2 text-xs text-zinc-500">{apercu.reserve}</p> : null}
                </div>
              ) : null}

              <div className="mt-auto flex flex-wrap gap-2">
                {!t && d.peutCreer ? (
                  <Button
                    variant="primary"
                    icon={occupe === r.cle ? Loader2 : Power}
                    disabled={occupe !== null || (boiteAChoisir && !boite) || d.boites.length === 0}
                    onClick={() => geste(r, () => poster("/api/autopilot/routines", { routine: r.cle, boite: boite || undefined }))}
                  >
                    Activer
                  </Button>
                ) : null}
                {t && d.peutCreer ? (
                  <Button
                    icon={active ? Pause : Play}
                    disabled={occupe !== null}
                    onClick={() => geste(r, () => poster(`/api/autopilot/taches/${t.id}`))}
                  >
                    {active ? "Mettre en pause" : "Reprendre"}
                  </Button>
                ) : null}
                {t ? (
                  <Button icon={occupe === r.cle ? Loader2 : Eye} disabled={occupe !== null} onClick={() => voirApercu(r, t.boite ?? undefined)}>
                    Voir le message de demain
                  </Button>
                ) : null}
              </div>
              {!t && !d.peutCreer ? <p className="text-xs text-zinc-500">Le dirigeant peut l&apos;activer.</p> : null}
              {!t && d.peutCreer && d.boites.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  Raccordez d&apos;abord votre boîte mail dans <a href="/settings/messagerie" className="font-medium text-amber-700 hover:underline">Réglages</a> : c&apos;est d&apos;elle que partent les messages.
                </p>
              ) : null}
              <Message retour={retours[r.cle]} />
            </div>
          );
        })}
      </div>
    </section>
  );
}
