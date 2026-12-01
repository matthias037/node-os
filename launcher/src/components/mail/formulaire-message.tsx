"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Loader2, Send } from "lucide-react";
import { Button } from "@/components/erp/button";
import { Field } from "@/components/erp/field";
import { errorMessage, toApiError } from "@/lib/api-errors";
import { ChoixPiecesJointes, type FichierJoint } from "@/components/mail/choix-pieces-jointes";

/**
 * Le formulaire d'envoi — écrit UNE FOIS, pour les quatre formes.
 *
 * Nouveau message, réponse, réponse à tous, transfert, envoi d'un document :
 * cinq gestes, un seul formulaire. Le dupliquer aurait donné une cinquième
 * copie d'un même écran dans ce dépôt — il en compte déjà quatre du copilote —
 * et surtout deux endroits où oublier la règle ci-dessous.
 *
 * ── « ENVOYÉ » N'EST PAS UN 200 HTTP ────────────────────────────────────────
 *
 * ⚠️  C'est la règle que ce composant existe pour porter. Un site dont l'envoi
 *     est en sourdine répond 200 sans rien expédier : la ligne de file reste
 *     « Not Sent », et `email_account` demeure vide sur le message — qui
 *     n'apparaît alors dans aucune boîte, pas même celle de son auteur.
 *
 *     Le message affiché suit donc l'état que le SERVEUR a relu dans la file
 *     d'expédition de Frappe, jamais le succès de notre requête.
 *
 * ── La programmation ────────────────────────────────────────────────────────
 *
 * ⚠️  Un envoi différé ne peut pas porter `now`. La route le sait et retire
 *     l'un dès que l'autre est là ; ici, on se contente de ne jamais promettre
 *     « programmé » avant que la file ait confirmé une date.
 */

export type FormeEnvoi = "nouveau" | "reponse" | "transfert" | "document";

export interface Expediteur {
  id: string;
  adresse: string;
  libelle: string;
}

const CHAMP =
  "w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-accent";

export function FormulaireMessage({
  forme,
  expediteurs,
  boiteParDefaut,
  destinatairesInitiaux = "",
  copieInitiale = "",
  objetImpose,
  texteInitial = "",
  origine,
  document,
  reprendrePiecesJointes,
  libelleEnvoi = "Envoyer",
  onEnvoye,
  onAnnuler,
}: {
  forme: FormeEnvoi;
  expediteurs: Expediteur[];
  boiteParDefaut?: string | null;
  destinatairesInitiaux?: string;
  copieInitiale?: string;
  /** Pour un nouveau message : l'objet est saisi. Sinon il est composé au serveur. */
  objetImpose?: string;
  /**
   * Corps proposé par l'assistant, modifiable.
   *
   * ⚠️  PRÉ-REMPLI, jamais figé. C'est une proposition qu'on relit et qu'on
   *     corrige avant d'envoyer — la règle du produit, et la seule tenable :
   *     un e-mail parti ne se rattrape pas.
   */
  texteInitial?: string;
  /** Message d'origine, pour une réponse ou un transfert. */
  origine?: string;
  /** Document ERP/CRM, pour la forme « document ». */
  document?: { doctype: string; nom: string };
  /** Proposer de reprendre les pièces du message d'origine (transfert). */
  reprendrePiecesJointes?: boolean;
  libelleEnvoi?: string;
  onEnvoye?: () => void;
  onAnnuler?: () => void;
}) {
  const router = useRouter();
  const [boite, setBoite] = useState(boiteParDefaut ?? expediteurs[0]?.id ?? "");
  const [destinataires, setDestinataires] = useState(destinatairesInitiaux);
  const [copie, setCopie] = useState(copieInitiale);
  const [objet, setObjet] = useState(objetImpose ?? "");
  const [texte, setTexte] = useState(texteInitial);
  const [fichiers, setFichiers] = useState<FichierJoint[]>([]);
  const [reprendrePJ, setReprendrePJ] = useState(true);
  const [differer, setDifferer] = useState(false);
  const [envoyerLe, setEnvoyerLe] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const enCours = fichiers.some((f) => f.etat === "en_cours");

  const envoyer = useCallback(async () => {
    setEnvoi(true);
    setErreur(null);
    try {
      const res = await fetch("/api/mail/envoi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          forme,
          boite,
          destinataires,
          copie,
          objet: forme === "nouveau" ? objet : objet || undefined,
          message: texte,
          origine,
          doctype: document?.doctype,
          nom: document?.nom,
          piecesJointes: fichiers.filter((f) => f.nomFrappe).map((f) => f.nomFrappe),
          reprendrePiecesJointes: forme === "transfert" && reprendrePJ,
          envoyerLe: differer && envoyerLe ? envoyerLe : undefined,
        }),
      });
      if (!res.ok) throw await toApiError(res);
      const r = (await res.json()) as {
        etat: string;
        detail: string | null;
        programmePour?: string | null;
        piecesJointes: number;
      };

      // ── L'état vient de la FILE, jamais du 200 ────────────────────────────
      if (r.etat === "echec") {
        throw new Error(`Votre serveur a refusé l'envoi${r.detail ? ` : ${r.detail}` : "."}`);
      }
      if (r.etat === "inconnu") {
        throw new Error(
          "Le message a été créé, mais son expédition n'a pas pu être confirmée. Vérifiez dans NØDE Mail avant de renvoyer.",
        );
      }

      onEnvoye?.();
      router.refresh();
    } catch (err) {
      setErreur(errorMessage(err));
      setEnvoi(false);
    }
  }, [
    forme,
    boite,
    destinataires,
    copie,
    objet,
    texte,
    origine,
    document,
    fichiers,
    reprendrePJ,
    differer,
    envoyerLe,
    onEnvoye,
    router,
  ]);

  if (expediteurs.length === 0) {
    return (
      <p className="rounded-xl border border-line bg-surface-2 px-4 py-3 text-[13px] text-ink-muted">
        Aucune adresse d&apos;expédition n&apos;est raccordée à votre compte.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {erreur ? (
        <p className="rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger">
          {erreur}
        </p>
      ) : null}

      {expediteurs.length > 1 ? (
        <Field label="Depuis">
          {({ id }) => (
            <select id={id} value={boite} onChange={(e) => setBoite(e.target.value)} className={CHAMP}>
              {expediteurs.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.libelle} — {x.adresse}
                </option>
              ))}
            </select>
          )}
        </Field>
      ) : (
        <p className="rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-[13px] text-ink-muted">
          De : <span className="text-ink">{expediteurs[0].adresse}</span>
        </p>
      )}

      <Field label="Destinataires" hint="Séparez plusieurs adresses par une virgule." required>
        {({ id }) => (
          <input
            id={id}
            value={destinataires}
            onChange={(e) => setDestinataires(e.target.value)}
            placeholder="client@exemple.fr"
            className={CHAMP}
          />
        )}
      </Field>

      <Field label="Copie" hint="Facultatif.">
        {({ id }) => (
          <input id={id} value={copie} onChange={(e) => setCopie(e.target.value)} className={CHAMP} />
        )}
      </Field>

      {/* L'objet n'est saisi que pour un message neuf. Pour une réponse ou un
          transfert, il est composé au SERVEUR à partir du message d'origine —
          préfixé sans empilement — parce que c'est là que le message d'origine
          est relu, et qu'un objet reçu du navigateur pourrait ne pas être le
          sien. */}
      {forme === "nouveau" ? (
        <Field label="Objet" required>
          {({ id }) => (
            <input
              id={id}
              value={objet}
              onChange={(e) => setObjet(e.target.value)}
              className={CHAMP}
            />
          )}
        </Field>
      ) : null}

      <Field label="Votre message">
        {({ id }) => (
          <textarea
            id={id}
            rows={forme === "nouveau" ? 10 : 8}
            value={texte}
            onChange={(e) => setTexte(e.target.value)}
            className={`${CHAMP} resize-y`}
            placeholder="Bonjour,"
          />
        )}
      </Field>

      {forme === "transfert" && reprendrePiecesJointes ? (
        <label className="flex cursor-pointer items-start gap-2.5">
          <input
            type="checkbox"
            checked={reprendrePJ}
            onChange={(e) => setReprendrePJ(e.target.checked)}
            className="mt-0.5 size-4 shrink-0 rounded border-line accent-accent"
          />
          <span className="text-sm text-ink">Joindre les pièces du message d&apos;origine</span>
        </label>
      ) : null}

      <ChoixPiecesJointes fichiers={fichiers} onChange={setFichiers} />

      <div className="space-y-2 rounded-xl border border-line bg-surface-2 px-4 py-3">
        <label className="flex cursor-pointer items-start gap-2.5">
          <input
            type="checkbox"
            checked={differer}
            onChange={(e) => setDifferer(e.target.checked)}
            className="mt-0.5 size-4 shrink-0 rounded border-line accent-accent"
          />
          <span className="text-sm text-ink">
            Envoyer plus tard
            <span className="mt-0.5 block text-xs text-ink-muted">
              Le message part à l&apos;heure indiquée, sans que vous ayez à
              revenir. Il reste modifiable jusque-là depuis votre serveur, pas
              depuis cet écran.
            </span>
          </span>
        </label>
        {differer ? (
          <Field label="Date et heure d'envoi">
            {({ id }) => (
              <input
                id={id}
                type="datetime-local"
                value={envoyerLe}
                onChange={(e) => setEnvoyerLe(e.target.value)}
                className={CHAMP}
              />
            )}
          </Field>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          onClick={() => void envoyer()}
          disabled={envoi || enCours || !destinataires.trim() || (forme === "nouveau" && !objet.trim())}
        >
          {envoi ? (
            <>
              <Loader2 className="size-3.5 animate-spin" />
              Envoi…
            </>
          ) : differer ? (
            <>
              <CalendarClock className="size-3.5" />
              Programmer
            </>
          ) : (
            <>
              <Send className="size-3.5" />
              {libelleEnvoi}
            </>
          )}
        </Button>
        {onAnnuler ? (
          <Button variant="ghost" onClick={onAnnuler} disabled={envoi}>
            Annuler
          </Button>
        ) : null}
        {/* Dit avant le clic : un téléversement en cours ferait partir le
            message sans son annexe, et le bouton est désactivé pour ça. */}
        {enCours ? (
          <span className="text-xs text-ink-muted">Téléversement en cours…</span>
        ) : (
          <span className="text-xs text-ink-muted">
            Votre signature est ajoutée automatiquement.
          </span>
        )}
      </div>
    </div>
  );
}
