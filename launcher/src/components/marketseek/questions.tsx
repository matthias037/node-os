"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2, SearchCheck, X } from "lucide-react";
import { COUT_ETUDE } from "@/config/marketseek";
import { QUESTIONS, composer, demandeManquante, type Question } from "@/config/marketseek-questions";
import { CLASSE_CHAMP, Message, Repli, TuileDegrade } from "@/components/ia/connecteurs-kit";
import { Button } from "@/components/erp/button";

/**
 * L'accueil de MarketSeek : quatre questions de dirigeant (26/10/2026). Une
 * tuile ouvre UN panneau : ce qu'il faut préciser (une zone, une activité),
 * la demande composée — lisible et modifiable sous « Voir la demande » —, et un
 * bouton qui dit son prix. Au départ, le métier réglé par l'entreprise.
 */

const CLE_MEMOIRE = "marketseek:reponses";

function memoire(): { activite?: string; zone?: string } {
  try {
    return JSON.parse(localStorage.getItem(CLE_MEMOIRE) ?? "{}") as { activite?: string; zone?: string };
  } catch {
    return {};
  }
}

export function QuestionsMarketSeek({
  activiteDuMetier,
  solde,
  donneesPossibles,
}: {
  activiteDuMetier: string;
  solde: number;
  donneesPossibles: boolean;
}) {
  const router = useRouter();
  const [ouverte, setOuverte] = useState<Question | null>(null);
  const [activite, setActivite] = useState(activiteDuMetier);
  const [zone, setZone] = useState("");
  const [idee, setIdee] = useState("");
  const [demande, setDemande] = useState<{ sujet: string; perimetre: string; objectif: string } | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);

  function ouvrir(q: Question) {
    const m = memoire();
    setOuverte(q);
    setActivite(activiteDuMetier || m.activite || "");
    setZone(q.cle === "zone" ? "" : (m.zone ?? ""));
    setIdee("");
    setDemande(null);
    setRefus(null);
  }

  const compose = ouverte ? (demande ?? composer(ouverte, { activite, zone, idee })) : null;
  const manque = ouverte && !demande ? demandeManquante(ouverte, { activite, zone, idee }) : null;
  const insuffisant = solde < COUT_ETUDE;

  async function lancer() {
    if (!ouverte || !compose || manque) return;
    setEnvoi(true);
    setRefus(null);
    try {
      localStorage.setItem(CLE_MEMOIRE, JSON.stringify({ activite, ...(ouverte.cle === "concurrents" || ouverte.cle === "prix" ? { zone } : { zone: memoire().zone }) }));
    } catch {
      // Mémoire de confort : son absence ne gêne rien.
    }
    try {
      const r = await fetch("/api/marketseek", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...compose, avecDonnees: donneesPossibles && ouverte.avecDonnees }),
      });
      const c = (await r.json().catch(() => ({}))) as { id?: string; message?: string; error?: string };
      if (!r.ok || !c.id) {
        setRefus(c.message ?? c.error ?? "L'étude n'a pas pu être lancée.");
        return;
      }
      router.push(`/marketseek/${c.id}`);
    } catch {
      setRefus("L'étude n'a pas pu être lancée.");
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {QUESTIONS.map((q) => (
          <button
            key={q.cle}
            type="button"
            onClick={() => ouvrir(q)}
            className={`group flex flex-col items-start gap-3 rounded-2xl border bg-surface p-4 text-left shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md ${
              ouverte?.cle === q.cle ? "border-accent ring-1 ring-accent" : "border-line hover:border-line-strong"
            }`}
          >
            <TuileDegrade degrade={q.degrade} icone={q.icone} />
            <span className="text-[15px] font-semibold leading-snug text-ink">{q.titre}</span>
            <span className="text-sm leading-relaxed text-ink-muted">{q.promesse}</span>
            <span className="mt-auto inline-flex items-center gap-1.5 text-sm font-semibold text-accent">
              Poser cette question <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
            </span>
          </button>
        ))}
      </div>

      {ouverte && compose ? (
        <section className="animate-rise space-y-4 rounded-2xl border border-line bg-surface p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <TuileDegrade degrade={ouverte.degrade} icone={ouverte.icone} taille="size-10" />
              <p className="text-base font-semibold text-ink">{ouverte.titre}</p>
            </div>
            <button type="button" onClick={() => setOuverte(null)} aria-label="Fermer" className="rounded-lg p-1 text-ink-faint hover:bg-surface-2 hover:text-ink">
              <X className="size-4" />
            </button>
          </div>

          {!demande ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1.5">
                <span className="text-sm font-medium text-ink">Votre métier</span>
                <input className={CLASSE_CHAMP} value={activite} onChange={(e) => setActivite(e.target.value)} placeholder="Ex. : menuiserie aluminium" />
              </label>
              {ouverte.demande ? (
                <label className="space-y-1.5">
                  <span className="text-sm font-medium text-ink">{ouverte.demande.libelle}</span>
                  <input
                    className={CLASSE_CHAMP}
                    value={ouverte.demande.cle === "zone" ? zone : idee}
                    onChange={(e) => (ouverte.demande?.cle === "zone" ? setZone(e.target.value) : setIdee(e.target.value))}
                    placeholder={`Ex. : ${ouverte.demande.exemple}`}
                    autoFocus
                  />
                </label>
              ) : (
                <label className="space-y-1.5">
                  <span className="text-sm font-medium text-ink">Votre zone <span className="font-normal text-ink-faint">(facultatif)</span></span>
                  <input className={CLASSE_CHAMP} value={zone} onChange={(e) => setZone(e.target.value)} placeholder="Ex. : Normandie" />
                </label>
              )}
            </div>
          ) : null}

          <Repli titre="Voir la demande envoyée">
            <div className="mt-2 space-y-2">
              <input
                className={CLASSE_CHAMP}
                value={compose.sujet}
                onChange={(e) => setDemande({ ...compose, sujet: e.target.value })}
                aria-label="Sujet de l'étude"
              />
              <textarea
                className={`${CLASSE_CHAMP} min-h-28 leading-relaxed`}
                value={compose.objectif}
                onChange={(e) => setDemande({ ...compose, objectif: e.target.value })}
                aria-label="Ce que l'étude doit trancher"
              />
              {demande ? (
                <button type="button" onClick={() => setDemande(null)} className="text-xs font-medium text-accent hover:underline">
                  Revenir à la demande composée
                </button>
              ) : null}
            </div>
          </Repli>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Button variant="primary" icon={envoi ? Loader2 : SearchCheck} onClick={lancer} disabled={envoi || Boolean(manque) || insuffisant}>
              {`Lancer l'étude · ${COUT_ETUDE} crédits`}
            </Button>
            <p className="text-xs text-ink-faint">
              {manque ?? (insuffisant ? `Il vous faut ${COUT_ETUDE} crédits, vous en avez ${solde}.` : "Prête en une dizaine de minutes, remboursée si elle échoue. Chaque chiffre porte sa source.")}
            </p>
          </div>
          {refus ? <Message retour={{ ton: "erreur", texte: refus }} /> : null}
        </section>
      ) : null}
    </div>
  );
}
