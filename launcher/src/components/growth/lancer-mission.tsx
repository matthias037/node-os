"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Loader2, Mail, Pause, Pencil, Play, Rocket, Send, TrendingUp } from "lucide-react";
import { PLAFOND_JOUR_DEFAUT, FENETRE_DEFAUT } from "@/config/growth";
import type { Mission } from "@/config/growth-missions";
import { MISSIONS } from "@/config/growth-missions";
import { donneesExemple, rendre } from "@/lib/growth/fusion";
import type { Etape } from "@/lib/growth/types";
import { Button } from "@/components/erp/button";
import { CLASSE_CHAMP, CocheAnimee, Message, Pastille, Repli, TuileDegrade, type Retour } from "@/components/ia/connecteurs-kit";

/**
 * Préparer et lancer une mission en un écran (26/10/2026).
 *
 * Trois choses à voir, une seule à décider : QUI recevra (lu dans vos données,
 * avec de vrais noms), CE QUI partira (déjà écrit, rendu avec le premier vrai
 * destinataire, modifiable), et le bouton qui dit ce qu'il fait — « Lancer la
 * relance de 12 devis ». Tout le reste (fenêtre horaire, plafond, règles
 * d'arrêt) est réglé d'avance et se lit sous « Comment Growth s'y prend ».
 */

interface Donnees {
  candidats: number;
  enJeu: number | null;
  resultat: { gagnes: number; montant: number | null } | null;
  exemples: { nom: string; entreprise: string; email: string; donnees: Record<string, string> }[];
  etapes: Etape[];
  boites: { id: string; adresse: string; libelle: string }[];
  boite: string | null;
  sequence: { id: string; statut: string; motifPause: string | null; envoyes: number; enCours: number; repondus: number } | null;
  peutPiloter: boolean;
  coutMessage: number;
  entreprise: string;
}

const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const nombre = new Intl.NumberFormat("fr-FR");

function quand(etapes: Etape[], i: number): string {
  if (i === 0) return "Dès le lancement";
  const jours = etapes.slice(1, i + 1).reduce((t, e) => t + e.delaiJours, 0);
  return `${jours} jours plus tard, sans réponse`;
}

async function poster(url: string, corps: unknown): Promise<Record<string, unknown>> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });
  const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) throw new Error(typeof d.error === "string" ? d.error : "L'opération a échoué.");
  return d;
}

export function LancerMission({ cle }: { cle: string }) {
  const mission = MISSIONS.find((m) => m.cle === cle) as Mission;
  const [d, setD] = useState<Donnees | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [etapes, setEtapes] = useState<Etape[]>([]);
  const [boite, setBoite] = useState("");
  const [edition, setEdition] = useState<number | null>(null);
  const [occupe, setOccupe] = useState<"test" | "lancer" | "pause" | null>(null);
  const [retour, setRetour] = useState<Retour | undefined>();
  const [lance, setLance] = useState(false);

  const charger = useCallback(async () => {
    const r = await fetch(`/api/growth/missions/${cle}`, { cache: "no-store" });
    const x = (await r.json().catch(() => null)) as (Donnees & { error?: string }) | null;
    if (!r.ok || !x || x.error) {
      setErreur(x?.error ?? "La mission n'a pas pu être lue.");
      return;
    }
    setD(x);
    setEtapes(x.etapes);
    setBoite(x.boite ?? "");
  }, [cle]);

  useEffect(() => {
    // Chargement initial de l'écran : la mise à jour d'état arrive après la réponse.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger();
  }, [charger]);

  if (erreur) return <Message retour={{ ton: "erreur", texte: erreur }} />;
  if (!d) {
    return (
      <div className="flex items-center gap-2 py-16 text-sm text-ink-muted">
        <Loader2 className="size-4 animate-spin" /> Je regarde vos données…
      </div>
    );
  }

  const exemple = d.exemples[0]?.donnees ?? donneesExemple(["prenom", "nom", "entreprise", "email", "client", "devis_numero", "devis_montant", "devis_date", "derniere_commande", "affaire_etat"]);
  const active = d.sequence?.statut === "active";
  const pause = d.sequence?.statut === "pause";
  const creditsMax = d.candidats * etapes.length * d.coutMessage;
  const sansBoite = d.boites.length === 0;
  const boiteAChoisir = d.boites.length > 1 && !boite;

  async function preparer(): Promise<string> {
    const r = await poster(`/api/growth/missions/${cle}`, { etapes, boite: boite || null });
    return String(r.id);
  }

  async function test() {
    setOccupe("test");
    setRetour(undefined);
    try {
      const id = await preparer();
      const r = await poster(`/api/growth/${id}/test`, { etape: 0 });
      setRetour({ ton: "ok", texte: `Le premier message vient de partir vers ${String(r.destinataire)} : regardez votre boîte de réception.` });
    } catch (e) {
      setRetour({ ton: "erreur", texte: e instanceof Error ? e.message : "Le message n'est pas parti." });
    } finally {
      setOccupe(null);
    }
  }

  async function lancer() {
    setOccupe("lancer");
    setRetour(undefined);
    try {
      const id = await preparer();
      await poster(`/api/growth/${id}/etat`, { statut: "active" });
      setLance(true);
      await charger();
    } catch (e) {
      setRetour({ ton: "erreur", texte: e instanceof Error ? e.message : "La relance n'a pas pu démarrer." });
    } finally {
      setOccupe(null);
    }
  }

  async function mettreEnPause() {
    if (!d?.sequence) return;
    setOccupe("pause");
    setRetour(undefined);
    try {
      await poster(`/api/growth/${d.sequence.id}/etat`, { statut: "pause" });
      setLance(false);
      await charger();
    } catch (e) {
      setRetour({ ton: "erreur", texte: e instanceof Error ? e.message : "La mise en pause a échoué." });
    } finally {
      setOccupe(null);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href="/growth" className="inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Growth
      </Link>

      <header className="flex items-start gap-4">
        <TuileDegrade degrade={mission.degrade} icone={mission.icone} taille="size-12" />
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{mission.titre}</h1>
          <p className="text-sm text-ink-muted">{mission.promesse}</p>
        </div>
      </header>

      {active || pause ? (
        <section className="animate-rise space-y-4 rounded-2xl border border-line bg-surface p-5">
          <div className="flex items-center gap-3">
            {lance ? <CocheAnimee /> : null}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-base font-semibold text-ink">{active ? "Growth s'en occupe" : "Mission en pause"}</p>
                {active ? <Pastille ton="ok">En cours</Pastille> : <Pastille ton="attention">En pause</Pastille>}
              </div>
              {pause && d.sequence?.motifPause ? <p className="text-sm text-ink-muted">{d.sequence.motifPause}</p> : null}
              {active ? <p className="text-sm text-ink-muted">Les messages partent de votre boîte aux heures de bureau. Vous n&apos;avez rien d&apos;autre à faire.</p> : null}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { libelle: "En cours de relance", valeur: nombre.format(d.sequence!.enCours) },
              { libelle: "Messages envoyés", valeur: nombre.format(d.sequence!.envoyes) },
              { libelle: "Réponses reçues", valeur: nombre.format(d.sequence!.repondus) },
            ].map((t) => (
              <div key={t.libelle} className="rounded-xl bg-surface-2 px-4 py-3">
                <p className="text-xs text-ink-muted">{t.libelle}</p>
                <p className="text-xl font-bold text-ink">{t.valeur}</p>
              </div>
            ))}
          </div>
          {d.resultat && d.resultat.gagnes > 0 ? (
            <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
              <TrendingUp className="size-4" />
              {nombre.format(d.resultat.gagnes)} {mission.victoire}
              {d.resultat.montant ? ` · ${euros.format(d.resultat.montant)}` : ""}
            </p>
          ) : null}
          {d.peutPiloter ? (
            <div className="flex flex-wrap gap-2">
              {active ? (
                <Button icon={Pause} onClick={mettreEnPause} disabled={occupe !== null}>Mettre en pause</Button>
              ) : (
                <Button variant="primary" icon={Play} onClick={lancer} disabled={occupe !== null}>Reprendre</Button>
              )}
              <Link href={`/growth/${d.sequence!.id}`} className="inline-flex items-center rounded-xl px-3.5 py-2 text-[13px] font-medium text-ink-muted hover:text-ink">
                Voir le détail, message par message
              </Link>
            </div>
          ) : null}
          <Message retour={retour} />
        </section>
      ) : null}

      {!active ? (
        <>
          <section className="rounded-2xl border border-line bg-surface p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Qui va recevoir</p>
            {d.candidats === 0 ? (
              <p className="mt-2 text-sm text-ink-muted">
                Rien à relancer pour le moment : dès qu&apos;un {mission.unite.un} correspondra, il apparaîtra ici.
              </p>
            ) : (
              <>
                <p className="mt-1 text-3xl font-bold tracking-tight text-ink">
                  {nombre.format(d.candidats)} {d.candidats > 1 ? mission.unite.des : mission.unite.un}
                  {d.enJeu ? <span className="text-lg font-semibold text-[var(--color-ok)]"> · {euros.format(d.enJeu)} en jeu</span> : null}
                </p>
                <ul className="mt-3 divide-y divide-line">
                  {d.exemples.map((x) => (
                    <li key={`${x.email}-${x.donnees.devis_numero ?? ""}`} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <span className="min-w-0 truncate text-ink">
                        {x.entreprise || x.nom || x.email}
                        {x.nom && x.entreprise ? <span className="text-ink-muted"> · {x.nom}</span> : null}
                      </span>
                      <span className="shrink-0 text-ink-muted">{x.donnees.devis_montant || x.donnees.derniere_commande || x.donnees.affaire_etat || ""}</span>
                    </li>
                  ))}
                </ul>
                {d.candidats > d.exemples.length ? (
                  <p className="mt-1 text-xs text-ink-faint">et {nombre.format(d.candidats - d.exemples.length)} autres</p>
                ) : null}
              </>
            )}
          </section>

          <section className="space-y-3 rounded-2xl border border-line bg-surface p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Ce qui partira, de votre boîte</p>
            {etapes.map((e, i) => (
              <div key={i} className="rounded-xl border border-line bg-canvas p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted">
                    <Mail className="size-3.5" /> Message {i + 1} · {quand(etapes, i)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEdition(edition === i ? null : i)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                  >
                    <Pencil className="size-3" /> {edition === i ? "Voir le rendu" : "Modifier"}
                  </button>
                </div>
                {edition === i ? (
                  <div className="mt-3 space-y-2">
                    <input
                      className={CLASSE_CHAMP}
                      value={e.objet}
                      onChange={(ev) => setEtapes((l) => l.map((x, k) => (k === i ? { ...x, objet: ev.target.value } : x)))}
                      aria-label={`Objet du message ${i + 1}`}
                    />
                    <textarea
                      className={`${CLASSE_CHAMP} min-h-44 leading-relaxed`}
                      value={e.corps}
                      onChange={(ev) => setEtapes((l) => l.map((x, k) => (k === i ? { ...x, corps: ev.target.value } : x)))}
                      aria-label={`Texte du message ${i + 1}`}
                    />
                    <p className="text-xs text-ink-faint">Les mots entre accolades, comme {"{{prenom}}"}, sont remplacés pour chaque destinataire.</p>
                  </div>
                ) : (
                  <div className="mt-2">
                    <p className="text-sm font-semibold text-ink">{rendre(e.objet, exemple)}</p>
                    <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-ink-muted">{rendre(e.corps, exemple)}</p>
                  </div>
                )}
              </div>
            ))}
            <p className="text-xs text-ink-faint">
              Chaque message se termine par le nom de {d.entreprise} et un lien pour ne plus rien recevoir. Personne ne reçoit deux fois le même.
            </p>
          </section>

          <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
            {sansBoite ? (
              <p className="text-sm text-ink">
                Raccordez d&apos;abord votre boîte mail : les messages partent de chez vous, avec votre adresse.{" "}
                <Link href="/settings/messagerie" className="font-semibold text-accent hover:underline">Raccorder ma boîte</Link>
              </p>
            ) : d.boites.length > 1 ? (
              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-ink">Envoyer depuis</span>
                <select className={CLASSE_CHAMP} value={boite} onChange={(e) => setBoite(e.target.value)}>
                  <option value="">Choisir une boîte…</option>
                  {d.boites.map((b) => (
                    <option key={b.id} value={b.id}>{b.libelle ? `${b.libelle} · ${b.adresse}` : b.adresse}</option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="text-sm text-ink-muted">Envoyé depuis <span className="font-medium text-ink">{d.boites[0].adresse}</span></p>
            )}

            {d.peutPiloter ? (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Button
                  variant="primary"
                  icon={occupe === "lancer" ? Loader2 : Rocket}
                  onClick={lancer}
                  disabled={occupe !== null || sansBoite || boiteAChoisir || d.candidats === 0}
                >
                  {pause ? "Reprendre la relance" : `Lancer la relance de ${d.candidats > 1 ? `${nombre.format(d.candidats)} ${mission.unite.des}` : `1 ${mission.unite.un}`}`}
                </Button>
                <Button icon={occupe === "test" ? Loader2 : Send} onClick={test} disabled={occupe !== null || sansBoite || boiteAChoisir}>
                  M&apos;envoyer le premier message
                </Button>
              </div>
            ) : (
              <p className="text-sm text-ink-muted">Cette mission a été préparée par un collègue : lui ou le dirigeant peut la lancer.</p>
            )}
            <p className="text-xs text-ink-faint">
              {d.coutMessage} crédit par message réellement envoyé
              {creditsMax > 0 ? `, ${nombre.format(creditsMax)} au plus si personne ne répond` : ""}. Une réponse arrête aussitôt les relances.
            </p>
            <Message retour={retour} />
            <Repli titre="Comment Growth s'y prend">
              <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-ink-muted">
                <li>Les messages partent du lundi au vendredi, entre {FENETRE_DEFAUT.debut} h et {FENETRE_DEFAUT.fin} h, {PLAFOND_JOUR_DEFAUT} au plus par jour, pour que votre boîte reste bien vue des messageries.</li>
                <li>Dès qu&apos;un destinataire vous répond, ou que son {mission.unite.un} avance, Growth arrête de lui écrire.</li>
                <li>Il ne contacte que des personnes avec qui vous êtes déjà en relation : jamais une liste achetée.</li>
                <li>Les résultats se lisent dans vos données : {mission.victoire}.</li>
              </ul>
            </Repli>
          </section>
        </>
      ) : null}
    </div>
  );
}
