"use client";

import { useCallback, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  FileSpreadsheet,
  Loader2,
  Paperclip,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Section } from "@/components/erp/section";
import { Button } from "@/components/erp/button";
import { toApiError, errorMessage } from "@/lib/api-errors";
import {
  champsDe,
  definitionDe,
  grouperParLogiciel,
  LOGICIELS,
  type FicheProposee,
} from "@/config/onboarding-fiches";

/**
 * Paramétrage assisté : conversation + dépôt de fichiers.
 *
 * ── Trois temps, jamais mélangés ────────────────────────────────────────────
 *
 *   1. le client dépose un fichier ou pose une question ;
 *   2. l'assistant PROPOSE des fiches ;
 *   3. le client relit, décoche ce qui ne va pas, puis crée.
 *
 * L'étape 3 n'est pas une formalité. Un modèle qui lit un tableur confond une
 * colonne « contact » avec une raison sociale et prend une ligne d'en-tête pour
 * un client. Créer sans relecture remplirait la base de scories dès la première
 * heure — l'inverse exact de l'effet recherché.
 */

interface Tour {
  role: "user" | "assistant";
  contenu: string;
}

export function AssistantParametrage({
  secteur = "Services",
  demonstration = false,
}: {
  secteur?: string;
  /**
   * Avant toute création de compte : l'assistant montre ce qu'il ferait, mais
   * n'écrit rien. Les fiches sont mises de côté et reprises à l'inscription.
   */
  demonstration?: boolean;
}) {
  const routeAssistant = demonstration
    ? "/api/onboarding/demo"
    : "/api/onboarding/assistant";
  const [essaisRestants, setEssaisRestants] = useState<number | null>(null);
  const [tours, setTours] = useState<Tour[]>([
    {
      role: "assistant",
      contenu:
        "Bonjour. Je peux paramétrer vos logiciels avec vous. Déposez un fichier — " +
        "un export Excel de vos clients, un catalogue en PDF, une sauvegarde SQL — " +
        "et je vous proposerai les fiches à créer. Vous pouvez aussi simplement me " +
        "poser une question.",
    },
  ]);
  const [question, setQuestion] = useState("");
  const [fichier, setFichier] = useState<File | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const [fiches, setFiches] = useState<FicheProposee[]>([]);
  const [retenues, setRetenues] = useState<Set<number>>(new Set());
  const [lecture, setLecture] = useState<{
    lignesLues: number;
    lignesTotales: number;
    tronque: boolean;
  } | null>(null);

  const [creation, setCreation] = useState(false);
  const [bilan, setBilan] = useState<{
    crees: number;
    echecs: { nom: string; raison: string }[];
    reserves: { nom: string; raison: string }[];
  } | null>(null);

  const champFichier = useRef<HTMLInputElement>(null);

  const envoyer = useCallback(async () => {
    if (!question.trim() && !fichier) return;
    setEnvoi(true);
    setErreur(null);
    setBilan(null);

    const resume = fichier
      ? `${question.trim() || "Analyse ce fichier."} (fichier : ${fichier.name})`
      : question.trim();
    setTours((p) => [...p, { role: "user", contenu: resume }]);

    try {
      let res: Response;
      if (fichier) {
        const form = new FormData();
        form.append("fichier", fichier);
        form.append("question", question);
        form.append("secteur", secteur);
        res = await fetch(routeAssistant, { method: "POST", body: form });
      } else {
        res = await fetch(routeAssistant, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question,
            secteur,
            // On n'envoie que les échanges, jamais les fiches : elles ont déjà
            // coûté leur analyse, les repayer à chaque tour serait absurde.
            historique: tours.slice(-6),
          }),
        });
      }
      if (!res.ok) throw await toApiError(res);

      const d = (await res.json()) as {
        message: string;
        fiches: FicheProposee[];
        lecture: { lignesLues: number; lignesTotales: number; tronque: boolean } | null;
        essaisRestants?: number;
      };
      if (typeof d.essaisRestants === "number") setEssaisRestants(d.essaisRestants);

      setTours((p) => [...p, { role: "assistant", contenu: d.message }]);
      if (d.fiches.length > 0) {
        setFiches(d.fiches);
        // Tout est coché au départ : le geste attendu est de DÉCOCHER les
        // erreurs, pas de cocher cinquante lignes une à une.
        setRetenues(new Set(d.fiches.map((_, i) => i)));
      }
      setLecture(d.lecture);
      setQuestion("");
      setFichier(null);
      if (champFichier.current) champFichier.current.value = "";
    } catch (err) {
      setErreur(errorMessage(err));
    } finally {
      setEnvoi(false);
    }
  }, [fichier, question, routeAssistant, secteur, tours]);

  const creer = useCallback(async () => {
    const choisies = fiches.filter((_, i) => retenues.has(i));
    if (choisies.length === 0) return;
    setCreation(true);
    setErreur(null);
    try {
      const res = await fetch("/api/onboarding/importer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fiches: choisies }),
      });
      if (!res.ok) throw await toApiError(res);
      const d = (await res.json()) as {
        crees: number;
        echecs: { nom: string; raison: string }[];
        reserves?: { nom: string; raison: string }[];
      };
      setBilan({ ...d, reserves: d.reserves ?? [] });
      setFiches([]);
      setRetenues(new Set());
    } catch (err) {
      setErreur(errorMessage(err));
    } finally {
      setCreation(false);
    }
  }, [fiches, retenues]);

  // Regroupement par LOGICIEL et non par type de document : le dirigeant se
  // demande « qu'est-ce qui arrive dans mon CRM ? », pas « combien de Customer ».
  const destinations = grouperParLogiciel(fiches);

  return (
    <div className="space-y-5">
      {erreur ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-danger/25 bg-danger-soft px-4 py-3">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-danger" />
          <p className="text-sm leading-relaxed text-danger">{erreur}</p>
        </div>
      ) : null}

      {bilan ? (
        <div className="rounded-xl border border-[var(--color-ok)]/25 bg-[var(--color-ok)]/10 px-4 py-3">
          <p className="flex items-center gap-2 text-sm font-medium text-[var(--color-ok)]">
            <Check className="size-4" />
            {bilan.crees} fiche{bilan.crees > 1 ? "s" : ""} créée
            {bilan.crees > 1 ? "s" : ""}.
          </p>
          {bilan.echecs.length > 0 ? (
            <div className="mt-2 space-y-1">
              <p className="text-xs font-medium text-ink">
                {bilan.echecs.length} refusée{bilan.echecs.length > 1 ? "s" : ""} :
              </p>
              {bilan.echecs.slice(0, 8).map((e, i) => (
                <p key={i} className="text-xs text-ink-muted">
                  <span className="font-medium text-ink">{e.nom}</span> — {e.raison}
                </p>
              ))}
            </div>
          ) : null}
          {/* Créées, mais à reprendre : un poste non rattaché, des dates posées
              d'office. Dit ici, pour que la fiche ne passe pas pour complète. */}
          {bilan.reserves.length > 0 ? (
            <div className="mt-2 space-y-1 rounded-lg border border-[var(--color-warn)]/30 bg-[var(--color-warn)]/10 px-3 py-2">
              <p className="text-xs font-medium text-ink">
                {bilan.reserves.length} fiche{bilan.reserves.length > 1 ? "s" : ""} à compléter :
              </p>
              {bilan.reserves.slice(0, 8).map((r, i) => (
                <p key={i} className="text-xs text-ink-muted">
                  <span className="font-medium text-ink">{r.nom}</span> — {r.raison}
                </p>
              ))}
              {bilan.reserves.length > 8 ? (
                <p className="text-xs text-ink-muted">… et {bilan.reserves.length - 8} autre{bilan.reserves.length - 8 > 1 ? "s" : ""}, de la même façon.</p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* ── Conversation ──────────────────────────────────────────────────── */}
      <Section title="Paramétrage assisté">
        <div className="max-h-80 space-y-3 overflow-y-auto">
          {tours.map((t, i) => (
            <div
              key={i}
              className={`flex gap-2.5 ${t.role === "user" ? "justify-end" : ""}`}
            >
              {t.role === "assistant" ? (
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
                  <Sparkles className="size-3.5" />
                </span>
              ) : null}
              <p
                className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                  t.role === "user"
                    ? "bg-accent text-white"
                    : "bg-surface-2 text-ink"
                }`}
              >
                {t.contenu}
              </p>
            </div>
          ))}
          {envoi ? (
            <div className="flex items-center gap-2 text-sm text-ink-muted">
              <Loader2 className="size-4 animate-spin text-accent" />
              {fichier ? "Lecture du fichier…" : "Réflexion…"}
            </div>
          ) : null}
        </div>

        <div className="mt-4 space-y-2.5 border-t border-line pt-4">
          {fichier ? (
            <div className="flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2">
              <FileSpreadsheet className="size-4 shrink-0 text-ink-muted" />
              <span className="min-w-0 flex-1 truncate text-xs text-ink">
                {fichier.name}
              </span>
              <button
                type="button"
                onClick={() => {
                  setFichier(null);
                  if (champFichier.current) champFichier.current.value = "";
                }}
                aria-label="Retirer le fichier"
                className="text-ink-faint transition-colors hover:text-danger"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ) : null}

          <div className="flex items-end gap-2">
            <label className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-line text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink">
              <Paperclip className="size-4" />
              <input
                ref={champFichier}
                type="file"
                accept=".xlsx,.xls,.csv,.sql,.pdf,.txt"
                className="hidden"
                onChange={(e) => setFichier(e.target.files?.[0] ?? null)}
              />
            </label>

            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                // Entrée envoie, Maj+Entrée passe à la ligne : la convention
                // d'une messagerie, que tout le monde connaît.
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void envoyer();
                }
              }}
              rows={1}
              placeholder="Déposez un fichier, ou posez votre question…"
              className="min-h-9 flex-1 resize-none rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />

            <button
              type="button"
              onClick={() => void envoyer()}
              disabled={envoi || (!question.trim() && !fichier)}
              className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-white transition-colors hover:bg-accent-strong disabled:opacity-40"
              aria-label="Envoyer"
            >
              <Send className="size-4" />
            </button>
          </div>

          {demonstration && essaisRestants !== null ? (
            <p className="text-[11px] font-medium text-ink-muted">
              Démonstration : {essaisRestants} essai
              {essaisRestants > 1 ? "s" : ""} restant
              {essaisRestants > 1 ? "s" : ""}.
            </p>
          ) : null}
          <p className="text-[11px] leading-relaxed text-ink-faint">
            Excel, CSV, PDF, SQL — {demonstration ? "5" : "15"} Mo maximum. Le contenu est envoyé à notre
            prestataire d&apos;IA pour être lu ; les e-mails et téléphones sont
            masqués avant l&apos;envoi.
          </p>
        </div>
      </Section>

      {/* ── Relecture ─────────────────────────────────────────────────────── */}
      {fiches.length > 0 ? (
        <Section
          title={`${fiches.length} fiche${fiches.length > 1 ? "s" : ""} proposée${fiches.length > 1 ? "s" : ""}`}
          description="Décochez ce qui ne convient pas, puis créez. Rien n'est enregistré avant."
        >
          {lecture?.tronque ? (
            <p className="mb-3 rounded-lg border border-[var(--color-warn)]/25 bg-[var(--color-warn)]/10 px-3 py-2 text-xs text-ink">
              Fichier lu partiellement : {lecture.lignesLues} lignes sur{" "}
              {lecture.lignesTotales}. Découpez-le pour importer le reste.
            </p>
          ) : null}

          {/* ── Où va quoi ─────────────────────────────────────────────────
              La question qu'un dirigeant se pose avant de valider. « 42 fiches
              créées » ne lui apprend rien ; « 42 clients dans votre CRM, où vous
              les retrouverez pour suivre vos affaires » lui apprend tout. */}
          <div className="mb-4 space-y-2">
            {destinations.map((d) => {
              const l = LOGICIELS[d.logiciel];
              return (
                <div
                  key={d.logiciel}
                  className={`rounded-xl border px-3.5 py-3 ${l.couleur}`}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-semibold">{l.nom}</p>
                    <p className="text-xs font-medium tabular-nums">
                      {d.total} fiche{d.total > 1 ? "s" : ""}
                    </p>
                  </div>
                  <div className="mt-1.5 space-y-1">
                    {d.natures.map(({ nature, nombre }) => {
                      const def = definitionDe(nature);
                      if (!def) return null;
                      return (
                        <p key={nature} className="text-xs leading-relaxed opacity-90">
                          <span className="font-medium">
                            {nombre} {nombre > 1 ? def.pluriel.toLowerCase() : def.singulier.toLowerCase()}
                          </span>{" "}
                          → <span className="font-medium">{def.ecran}</span>. {def.usage}
                        </p>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="max-h-96 space-y-1.5 overflow-y-auto">
            {fiches.map((f, i) => {
              const coche = retenues.has(i);
              const cols = champsDe(f.nature);
              return (
                <label
                  key={i}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 transition-colors ${
                    coche ? "border-line bg-surface" : "border-line/50 bg-surface-2 opacity-60"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={coche}
                    onChange={() =>
                      setRetenues((p) => {
                        const s = new Set(p);
                        if (coche) s.delete(i);
                        else s.add(i);
                        return s;
                      })
                    }
                    className="mt-0.5 size-4 shrink-0 rounded border-line accent-accent"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-ink">
                      {f.champs.nom || `${f.champs.prenom ?? ""} ${f.champs.nom ?? ""}`}
                      <span className="ml-2 text-xs font-normal text-ink-faint">
                        {definitionDe(f.nature)?.singulier ?? f.nature}
                        {" · "}
                        {LOGICIELS[definitionDe(f.nature)?.logiciel ?? "erp"]?.nom}
                      </span>
                    </p>
                    <p className="truncate text-xs text-ink-muted">
                      {cols
                        .filter((c) => c.cle !== "nom" && f.champs[c.cle])
                        .map((c) => `${c.libelle} : ${f.champs[c.cle]}`)
                        .join(" · ") || "Aucun autre champ renseigné"}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>

          <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-3">
            <p className="text-xs text-ink-muted">
              {retenues.size} sur {fiches.length} retenue{retenues.size > 1 ? "s" : ""}
            </p>
            <div className="flex gap-2">
              {!demonstration ? (
                <Button variant="ghost" onClick={() => setFiches([])} disabled={creation}>
                  Abandonner
                </Button>
              ) : null}
              {/*
                En démonstration, rien n'est créé : il n'y a pas encore d'espace
                où écrire. Le bouton dirait donc faux. On annonce ce qui va se
                passer réellement — les fiches sont gardées et reprises à
                l'inscription.
              */}
              {demonstration ? (
                <p className="max-w-xs text-right text-xs leading-relaxed text-ink-muted">
                  Ces {retenues.size} fiche{retenues.size > 1 ? "s" : ""} seront
                  créée{retenues.size > 1 ? "s" : ""} dans vos logiciels{" "}
                  <strong className="text-ink">dès votre espace créé</strong>.
                  Continuez l&apos;inscription ci-dessous.
                </p>
              ) : (
                <Button
                  variant="primary"
                  onClick={() => void creer()}
                  disabled={creation || retenues.size === 0}
                >
                  {creation ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Création…
                    </>
                  ) : (
                    `Créer ${retenues.size} fiche${retenues.size > 1 ? "s" : ""}`
                  )}
                </Button>
              )}
            </div>
          </div>
        </Section>
      ) : null}
    </div>
  );
}
