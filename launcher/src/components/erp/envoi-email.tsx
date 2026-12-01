"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Mail, TriangleAlert, X } from "lucide-react";

import { Button } from "@/components/erp/button";
import { Field, Input, inputClasses } from "@/components/erp/field";
import {
  ChoixPiecesJointes,
  type FichierJoint,
} from "@/components/mail/choix-pieces-jointes";
import { adresseTiers, FrappeError, type DocumentFrappe } from "@/lib/erp/api";
import type { EnvoiEmailErp } from "@/config/erp";

/**
 * Envoi d'un document au tiers, PDF joint.
 *
 * ── Ce que l'écran promet, et ce qu'il ne promet pas ────────────────────────
 *
 * Le message part de l'adresse du client — celle qu'il a branchée dans ses
 * connecteurs — et non d'une adresse NØDE OS. C'est délibéré : la réponse du
 * destinataire doit arriver chez le commercial, le message doit se retrouver
 * dans ses « Envoyés », et un devis expédié depuis un domaine tiers finit en
 * indésirable.
 *
 * Conséquence directe : sans connecteur de messagerie, l'envoi est IMPOSSIBLE.
 * L'écran le dit dans les mots du client et le renvoie vers le bon réglage,
 * plutôt que de relayer « OutgoingEmailError ».
 */

function remplir(gabarit: string, doc: DocumentFrappe, tiers: string): string {
  return gabarit
    .replaceAll("{numero}", doc.name)
    .replaceAll("{tiers}", tiers || "");
}

/** Reformule les refus de Frappe dans les mots du client. */
function messageDErreur(e: unknown): string {
  const brut = e instanceof FrappeError ? e.message : "";
  // Frappe renvoie déjà un français correct, mais il désigne « Paramètres >
  // Compte de messagerie » — un écran du Desk que le client ne verra jamais.
  if (/compte de messagerie|outgoing.?email|email account/i.test(brut)) {
    return "Aucune messagerie n'est raccordée à votre espace. Ouvrez Paramètres → Boîtes mail et raccordez votre adresse : le message partira alors de celle-ci.";
  }
  return brut || "L'envoi a échoué. Réessayez.";
}

export function EnvoiEmailDialogue({
  config,
  doc,
  doctype,
  onFerme,
  onEnvoye,
}: {
  config: EnvoiEmailErp;
  doc: DocumentFrappe;
  doctype: string;
  onFerme: () => void;
  onEnvoye: () => void;
}) {
  const tiers = String(doc[config.champTiers] ?? "");

  const [destinataires, setDestinataires] = useState("");
  const [objet, setObjet] = useState(() => remplir(config.objet, doc, tiers));
  const [message, setMessage] = useState(() => remplir(config.message, doc, tiers));
  const [copie, setCopie] = useState(true);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [adresseIntrouvable, setAdresseIntrouvable] = useState(false);
  /**
   * Les boîtes depuis lesquelles cette personne a le droit d'expédier.
   *
   * `null` = pas encore chargées. Distinct du tableau vide, qui veut dire
   * « aucune boîte à elle » : l'envoi est alors IMPOSSIBLE, et l'écran le dit
   * avant le clic, avec le chemin du réglage.
   *
   * ⚠️  Il annonçait « le message partira de l'adresse générale de votre
   *     espace », puis refusait à l'envoi : cette adresse n'existe pas (voir
   *     l'en-tête — sans messagerie raccordée, rien ne part).
   */
  const [expediteurs, setExpediteurs] = useState<
    { id: string; adresse: string; libelle: string; portee: string }[] | null
  >(null);
  const [expediteur, setExpediteur] = useState<string>("");
  const [fichiers, setFichiers] = useState<FichierJoint[]>([]);

  // Adresse du tiers, cherchée une fois à l'ouverture. Le champ reste
  // saisissable : une fiche sans contact est fréquente, et bloquer l'envoi
  // pour cette raison obligerait à quitter l'écran pour créer un contact.
  useEffect(() => {
    if (!tiers) return;
    let annule = false;
    void adresseTiers(config.doctypeTiers, tiers).then((adresse) => {
      if (annule) return;
      if (adresse) setDestinataires(adresse);
      else setAdresseIntrouvable(true);
    });
    return () => {
      annule = true;
    };
  }, [config.doctypeTiers, tiers]);

  /**
   * Les expéditeurs possibles, demandés à NØDE OS et non à Frappe.
   *
   * ⚠️  L'appel précédent — `boiteSortanteDe` — interrogeait `Email Account`
   *     depuis le navigateur. Frappe réserve ce doctype au System Manager :
   *     il répondait 403 à tout salarié, le `catch` rendait `null`, et le devis
   *     partait de la boîte par défaut de l'entreprise SANS que rien ne le
   *     signale. Invisible en test, parce qu'un Dirigeant est System Manager et
   *     obtenait, lui, la bonne réponse.
   */
  useEffect(() => {
    let annule = false;
    void fetch("/api/mail/expediteurs", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { adresses: [] }))
      .then(
        (d: {
          adresses?: { id: string; adresse: string; libelle: string; portee: string }[];
        }) => {
          if (annule) return;
          const liste = d.adresses ?? [];
          setExpediteurs(liste);
          // La boîte personnelle d'abord : `adressesExpedition` trie
          // « personnelle » avant « partagee ». Envoyer par défaut depuis
          // `compta@` alors que l'utilisateur a sa propre adresse serait le
          // mauvais choix silencieux.
          setExpediteur(liste[0]?.id ?? "");
        },
      )
      .catch(() => {
        if (!annule) setExpediteurs([]);
      });
    return () => {
      annule = true;
    };
  }, []);

  /**
   * L'envoi passe par NOTRE route, plus par `email.make` depuis le navigateur.
   *
   * ── Ce que le passage au serveur apporte, et qui manquait ──────────────────
   *
   *   • LA SIGNATURE. Composée ici, elle serait falsifiable : un POST forgé
   *     enverrait un message signé du bloc d'une autre boîte.
   *   • LE DROIT D'EXPÉDIER. Il vit dans notre PostgreSQL ; le navigateur ne
   *     peut pas le consulter, et Frappe retombe SILENCIEUSEMENT sur la boîte
   *     par défaut de l'entreprise quand l'adresse ne correspond à aucun compte.
   *   • LA CONFIRMATION. Un site en sourdine répond 200 sans rien expédier. Seule
   *     la ligne d'`Email Queue`, relue après coup, distingue « parti » de
   *     « accepté puis avalé » — et c'est le serveur qui peut la lire.
   */
  async function envoyer() {
    const propre = destinataires.trim();
    if (!propre) {
      setErreur("Indiquez au moins un destinataire.");
      return;
    }
    if (!expediteur) {
      setErreur("Aucune adresse d'expédition n'est raccordée à votre compte.");
      return;
    }
    setEnvoi(true);
    setErreur(null);
    try {
      const reponse = await fetch("/api/mail/envoi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          forme: "document",
          doctype,
          nom: doc.name,
          boite: expediteur,
          destinataires: propre,
          objet,
          message,
          copieAExpediteur: copie,
          piecesJointes: fichiers.filter((f) => f.nomFrappe).map((f) => f.nomFrappe),
        }),
      });
      if (!reponse.ok) {
        const corps = (await reponse.json().catch(() => null)) as { error?: string } | null;
        throw new Error(corps?.error ?? "L'envoi a échoué.");
      }
      const r = (await reponse.json()) as { etat: string; detail: string | null };

      // ⚠️  On n'annonce « envoyé » que si la file le dit. Le cas contraire
      //     n'est pas une erreur d'affichage : c'est un message qui n'est
      //     jamais parti, et le client doit le savoir tout de suite.
      if (r.etat === "echec") {
        throw new Error(
          `Votre serveur a refusé l'envoi${r.detail ? ` : ${r.detail}` : "."}`,
        );
      }
      if (r.etat === "inconnu") {
        throw new Error(
          "Le message a été créé, mais son expédition n'a pas pu être confirmée. Vérifiez dans NØDE Mail avant de renvoyer.",
        );
      }
      onEnvoye();
    } catch (e) {
      setErreur(messageDErreur(e));
      setEnvoi(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={config.libelle}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-0 sm:items-center sm:p-6"
      onMouseDown={(e) => {
        // Fermeture au clic sur le fond, jamais sur un glissement parti de
        // l'intérieur : sélectionner le texte du message fermait la fenêtre.
        if (e.target === e.currentTarget && !envoi) onFerme();
      }}
    >
      <div className="animate-rise flex max-h-full w-full max-w-lg flex-col overflow-y-auto rounded-t-2xl border border-line bg-surface p-5 sm:rounded-2xl">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[15px] font-semibold text-ink">{config.libelle}</h2>
            <p className="mt-0.5 text-[13px] text-ink-muted">
              {/* La phrase change dès la première annexe : « le PDF sera joint »
                  deviendrait faux, et c'est exactement le genre de petit
                  mensonge qui fait douter du reste. */}
              Le PDF de {doc.name}
              {fichiers.filter((f) => f.etat === "joint").length > 0
                ? ` et ${fichiers.filter((f) => f.etat === "joint").length} pièce${
                    fichiers.filter((f) => f.etat === "joint").length > 1 ? "s" : ""
                  } jointe${
                    fichiers.filter((f) => f.etat === "joint").length > 1 ? "s" : ""
                  } seront joints`
                : " sera joint"}{" "}
              automatiquement.
            </p>
          </div>
          <button
            type="button"
            onClick={onFerme}
            disabled={envoi}
            aria-label="Fermer"
            className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-surface-2 hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </div>

        {erreur ? (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-line bg-[var(--color-danger-soft)] px-4 py-3">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-danger)]" />
            <p className="text-[13px] text-ink">{erreur}</p>
          </div>
        ) : null}

        <div className="space-y-4">
          {/* ── L'expéditeur, montré et non deviné ─────────────────────────
              Avant, l'écran promettait « part de votre adresse » et retombait
              en silence sur la boîte par défaut de l'entreprise. Maintenant il
              affiche ce qui partira, et laisse choisir quand plusieurs boîtes
              sont ouvertes à cette personne — répondre à un client depuis
              `compta@` plutôt que depuis son adresse personnelle est un cas
              courant, pas une exception. */}
          {expediteurs === null ? null : expediteurs.length === 0 ? (
            <div className="rounded-xl border border-line bg-[var(--color-danger-soft)] px-3.5 py-3 text-[13px] text-ink">
              <p className="font-medium">Aucune boîte d&apos;envoi n&apos;est raccordée : ce message ne peut pas partir d&apos;ici.</p>
              <p className="mt-1 text-ink-muted">
                Il part de votre propre adresse, pour que la réponse vous revienne. Raccordez-la une fois, et revenez.
              </p>
              <Link
                href="/settings/messagerie"
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-surface px-3 py-1.5 font-medium text-ink ring-1 ring-line transition-colors hover:bg-surface-2"
              >
                <Mail className="size-3.5" />
                Raccorder une boîte
              </Link>
            </div>
          ) : expediteurs.length === 1 ? (
            <p className="rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-[13px] text-ink-muted">
              De : <span className="text-ink">{expediteurs[0].adresse}</span>
            </p>
          ) : (
            <Field label="Expéditeur">
              {({ id }) => (
                <select
                  id={id}
                  value={expediteur}
                  onChange={(e) => setExpediteur(e.target.value)}
                  className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none transition-colors focus:border-accent"
                >
                  {expediteurs.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.libelle} — {x.adresse}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}

          <Field
            label="Destinataires"
            hint={
              adresseIntrouvable
                ? `Aucune adresse n'est enregistrée pour ${tiers}. Saisissez-la ici — séparez plusieurs adresses par une virgule.`
                : "Séparez plusieurs adresses par une virgule."
            }
          >
            {({ id, invalid }) => (
              <Input
                id={id}
                invalid={invalid}
                type="email"
                multiple
                value={destinataires}
                onChange={(e) => setDestinataires(e.target.value)}
                placeholder="client@exemple.fr"
              />
            )}
          </Field>

          <Field label="Objet">
            {({ id, invalid }) => (
              <Input
                id={id}
                invalid={invalid}
                value={objet}
                onChange={(e) => setObjet(e.target.value)}
              />
            )}
          </Field>

          <Field label="Message">
            {({ id, invalid }) => (
              <textarea
                id={id}
                rows={7}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className={`${inputClasses(invalid)} resize-y`}
              />
            )}
          </Field>

          {/* Les annexes s'ajoutent AU PDF généré, elles ne le remplacent pas.
              `store_attached_pdf_document` valant 1 sur l'instance, le PDF est
              lui aussi compté dans les pièces jointes du message final — c'est
              pourquoi le décompte affiché après envoi vient du serveur. */}
          <ChoixPiecesJointes fichiers={fichiers} onChange={setFichiers} />

          <label className="flex items-center gap-2.5 text-[13px] text-ink">
            <input
              type="checkbox"
              checked={copie}
              onChange={(e) => setCopie(e.target.checked)}
              className="size-4 rounded border-line accent-[var(--color-accent)]"
            />
            M&apos;envoyer une copie
          </label>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={onFerme} disabled={envoi}>
            Annuler
          </Button>
          {/* Sans boîte, le bouton ne promet rien : l'encadré du haut dit quoi faire. */}
          <Button variant="primary" icon={Mail} onClick={envoyer} disabled={envoi || expediteurs?.length === 0}>
            {envoi ? "Envoi…" : "Envoyer"}
          </Button>
        </div>
      </div>
    </div>
  );
}
