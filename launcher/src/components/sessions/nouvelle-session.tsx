"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Info, Loader2 } from "lucide-react";
import { Section, SectionLabel } from "@/components/erp/section";
import { Field, Input, Select } from "@/components/erp/field";
import { Enregistreur } from "@/components/sessions/enregistreur";
import { TYPES_SESSION, type TypeSession } from "@/config/sessions";
import { toApiError, errorMessage } from "@/lib/api-errors";

/**
 * Création d'une session : choix du type, titre, consentement, capture.
 *
 * ── Pourquoi tout se fait sur un seul écran ─────────────────────────────────
 *
 * Un assistant en trois étapes aurait été plus « propre ». Mais on démarre un
 * enregistrement au moment où la réunion commence, souvent en retard : chaque
 * clic supplémentaire est du temps de parole perdu. Le formulaire tient donc en
 * un écran, et le bouton d'enregistrement est atteignable dès l'ouverture.
 *
 * ── L'enchaînement après la capture ─────────────────────────────────────────
 *
 *   1. création de la session (obtient un identifiant) ;
 *   2. envoi de l'audio ;
 *   3. redirection vers la fiche, qui lance le traitement.
 *
 * Le traitement n'est PAS déclenché ici : il dure des minutes, et l'utilisateur
 * doit pouvoir suivre son avancement sur une page qui lui appartient plutôt que
 * de rester bloqué sur un formulaire.
 */

export function NouvelleSession() {
  const router = useRouter();

  const [type, setType] = useState<TypeSession>("reunion");
  const [titre, setTitre] = useState("");
  const [consentement, setConsentement] = useState(false);
  const [envoi, setEnvoi] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  // Le défaut suit le TYPE : un entretien est privé, une réunion est partagée.
  // Le serveur a le dernier mot — il applique la règle de l'entreprise, et
  // ignore ce souhait si le Dirigeant l'a imposée.
  const [visibilite, setVisibilite] = useState<"privee" | "entreprise">(
    type === "entretien" ? "privee" : "entreprise",
  );
  // Le SUJET d'un entretien : de qui la séance parle. C'est lui qui distingue
  // le salarié qui enregistre son propre entretien — séance qui reste hors
  // d'atteinte de la direction — de son manager qui enregistre le même.
  const [sujetUserId, setSujetUserId] = useState<string>("");
  const [collegues, setCollegues] = useState<{ id: string; nom: string }[]>([]);
  // Les réglages de l'entreprise, tels que le serveur les APPLIQUERA.
  const [reglages, setReglages] = useState<{
    parType: Record<string, "privee" | "entreprise">;
    imposee: boolean;
  } | null>(null);

  useEffect(() => {
    let annule = false;
    void (async () => {
      try {
        const r = await fetch("/api/sessions/collegues", { cache: "no-store" });
        if (!r.ok || annule) return;
        const d = (await r.json()) as {
          collegues: { id: string; nom: string }[];
          reglages: {
            parType: Record<string, "privee" | "entreprise">;
            imposee: boolean;
          };
        };
        if (annule) return;
        setCollegues(d.collegues);
        setReglages(d.reglages);
        // ⚠️  Le défaut vient de l'ENTREPRISE, pas d'une constante. Il était
        //     calculé en dur ici, ce qui rendait INERTES les réglages que le
        //     Dirigeant venait de poser — sauf s'il cochait « imposer ».
        setVisibilite(d.reglages.parType[type] ?? "entreprise");
      } catch {
        // Sans réponse, on garde le défaut prudent déjà en place.
      }
    })();
    return () => {
      annule = true;
    };
  }, [type]);

  // Ce que le serveur appliquera vraiment. Quand la règle est imposée, le choix
  // de la personne est ignoré — et l'écran doit le MONTRER, pas le taire.
  const imposee = reglages?.imposee ?? false;
  const visibiliteEffective = imposee
    ? (reglages?.parType[type] ?? visibilite)
    : visibilite;

  const modele = TYPES_SESSION.find((t) => t.id === type)!;

  const traiter = useCallback(
    async (blob: Blob, mime: string) => {
      setErreur(null);

      // ⚠️  Repli DATÉ, jamais l'exemple du registre. Sans titre, toutes les
      //     sessions s'appelaient « Réunion de cadrage — projet Atelier » — un
      //     projet qui n'existe pas — et la liste devenait illisible dès la
      //     troisième réunion.
      const titreFinal =
        titre.trim() ||
        `${modele.libelleSingulier.charAt(0).toUpperCase()}${modele.libelleSingulier.slice(1)} du ${new Date().toLocaleDateString(
          "fr-FR",
          { day: "numeric", month: "long" },
        )}, ${new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;

      try {
        setEnvoi("Création de la session…");
        const creation = await fetch("/api/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            titre: titreFinal,
            type,
            consentement,
            visibilite: visibiliteEffective,
            sujetUserId: type === "entretien" ? sujetUserId || null : null,
          }),
        });
        if (!creation.ok) throw await toApiError(creation);
        const { id } = (await creation.json()) as { id: string };

        setEnvoi("Envoi de l'enregistrement…");
        const form = new FormData();
        // Le nom est indicatif : le serveur retire l'extension réelle du type
        // MIME et tire lui-même le nom du fichier stocké.
        form.append("audio", blob, `session.${mime.split("/")[1] ?? "webm"}`);

        const depot = await fetch(`/api/sessions/${id}/audio`, {
          method: "POST",
          body: form,
        });
        if (!depot.ok) throw await toApiError(depot);

        // `?traiter=1` : la fiche lance la transcription d'elle-même. Sans ce
        // signal, l'utilisateur devrait cliquer une fois de plus sans savoir
        // pourquoi rien ne se passe.
        router.push(`/sessions/${id}?traiter=1`);
      } catch (err) {
        setEnvoi(null);
        setErreur(errorMessage(err));
      }
    },
    [consentement, modele.libelleSingulier, router, sujetUserId, titre, type, visibiliteEffective],
  );

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-1.5">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">
          Nouvel enregistrement
        </h1>
        <p className="text-sm text-ink-muted">
          Choisissez le type de session : le compte-rendu produit en dépend.
        </p>
      </header>

      {erreur ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-danger/25 bg-danger-soft px-4 py-3">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-danger" />
          <p className="text-sm leading-relaxed text-danger">{erreur}</p>
        </div>
      ) : null}

      <Section title="Consentement des participants" visite="sessions-consentement">
        {/*
          Ce n'est pas une formalité. Enregistrer une conversation sans que les
          participants le sachent est un délit (art. 226-1 du Code pénal), et
          la case est donc BLOQUANTE — le serveur refuse la création sans elle.
        */}
        <div className="flex items-start gap-2.5 rounded-xl border border-line bg-surface-2 px-3.5 py-3">
          <Info className="mt-0.5 size-3.5 shrink-0 text-ink-faint" />
          <p className="text-xs leading-relaxed text-ink-muted">
            Enregistrer une conversation à l&apos;insu des participants est puni par
            la loi. L&apos;audio est envoyé à notre prestataire d&apos;IA (Mistral,
            en Europe) pour être transcrit, puis analysé. Prévenez les personnes
            présentes avant de démarrer.
          </p>
        </div>

        <label className="mt-3 flex cursor-pointer items-start gap-2.5">
          <input
            type="checkbox"
            checked={consentement}
            onChange={(e) => setConsentement(e.target.checked)}
            className="mt-0.5 size-4 shrink-0 rounded border-line accent-accent"
          />
          <span className="text-sm text-ink">
            J&apos;atteste avoir informé les participants de cet enregistrement et
            de son analyse automatique.
          </span>
        </label>
      </Section>

      {/* Le type, en segmenté DISCRET. Il était en trois grandes cartes qui
          occupaient tout le premier écran et repoussaient le bouton
          d'enregistrement en bas de page — or on démarre au moment où la
          réunion commence, souvent en retard. Le choix reste visible, il cesse
          d'être un passage obligé. */}
      <div className="flex flex-wrap gap-2">
        {TYPES_SESSION.map((t) => {
          const actif = t.id === type;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setType(t.id);
                setVisibilite(t.id === "entretien" ? "privee" : "entreprise");
              }}
              aria-pressed={actif}
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-sm transition-colors ${
                actif
                  ? "border-accent bg-accent-soft font-medium text-accent-strong"
                  : "border-line bg-surface text-ink-muted hover:border-accent/40 hover:text-ink"
              }`}
            >
              <t.icone className="size-4" />
              {t.libelleSingulier.charAt(0).toUpperCase() + t.libelleSingulier.slice(1)}
            </button>
          );
        })}
      </div>
      <p className="-mt-1 text-xs text-ink-muted">{modele.description}</p>

      {type === "entretien" ? (
        <Section
          title="De qui parle cet entretien"
          description="Nécessaire pour protéger la bonne personne."
        >
          <Field label="Personne concernée">
            {({ id, invalid }) => (
              <Select
                id={id}
                invalid={invalid}
                value={sujetUserId}
                onChange={(e) => setSujetUserId(e.target.value)}
              >
                <option value="">— À préciser —</option>
                {collegues.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nom}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {/* La règle, écrite là où elle s'applique. Un salarié qui enregistre
              son propre entretien détient une pièce qui peut lui servir de
              preuve : la direction ne doit pas y accéder en silence. */}
          <p className="mt-2 text-xs leading-relaxed text-ink-muted">
            Si vous enregistrez votre PROPRE entretien et le gardez privé, la
            direction n&apos;y aura pas accès — elle en verra l&apos;existence,
            et pourra le supprimer à votre demande, sans pouvoir l&apos;écouter.
          </p>
        </Section>
      ) : null}

      <Section
        title="Qui pourra lire le compte-rendu"
        description="Vous pourrez toujours le lire. Ce choix vaut aussi pour l'enregistrement audio et la transcription."
      >
        <div className="flex flex-wrap gap-2">
          {(
            [
              {
                id: "entreprise" as const,
                libelle: "Toute l'entreprise",
                aide: "Vos collègues peuvent le lire et l'écouter.",
              },
              {
                id: "privee" as const,
                libelle: "Moi seul",
                aide: "Vos collègues n'y ont pas accès.",
              },
            ]
          ).map((v) => {
            const actif = v.id === visibiliteEffective;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => !imposee && setVisibilite(v.id)}
                disabled={imposee}
                aria-pressed={actif}
                className={`flex-1 min-w-[13rem] rounded-xl border px-3.5 py-3 text-left transition-colors ${
                  actif
                    ? "border-accent bg-accent-soft"
                    : "border-line bg-surface hover:border-accent/40"
                }`}
              >
                <span
                  className={`block text-sm font-medium ${
                    actif ? "text-accent-strong" : "text-ink"
                  }`}
                >
                  {v.libelle}
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">
                  {v.aide}
                </span>
              </button>
            );
          })}
        </div>
        {/* Ce que le Dirigeant voit, dit sans détour. Une promesse de
            confidentialité qui omettrait l'accès de la direction serait une
            promesse fausse — et c'est celle-là que l'utilisateur retiendrait. */}
        {imposee ? (
          <p className="mt-2 text-xs text-ink-muted">
            Ce réglage est fixé par la direction pour toutes les séances de ce
            type. Vous ne pouvez pas le modifier.
          </p>
        ) : null}
        {/* ⚠️  Quand une personne est désignée comme SUJET, elle a accès à la
            séance : c'est son droit d'accès à des données la concernant. Le
            dire est indispensable — l'étiquette « Vos collègues n'y ont pas
            accès » était fausse dans ce cas précis, et c'est justement celui
            d'une évaluation. */}
        {type === "entretien" && sujetUserId && sujetUserId !== "" ? (
          <p className="mt-2 text-xs leading-relaxed text-[var(--color-warn)]">
            La personne concernée pourra lire ce compte-rendu et écouter
            l&apos;enregistrement : il porte sur elle.
          </p>
        ) : null}
        <p className="mt-3 text-xs leading-relaxed text-ink-muted">
          {visibiliteEffective === "privee"
            ? type === "entretien"
              ? "Un entretien vous concernant que vous enregistrez vous-même reste hors d'atteinte de la direction. Elle en voit l'existence et peut le supprimer sur demande, sans pouvoir le lire."
              : "La direction peut y accéder : elle est responsable des données de l'entreprise."
            : "Tous les salariés de votre espace pourront le lire et l'écouter."}
        </p>
      </Section>

      <SectionLabel>Enregistrement</SectionLabel>
      {envoi ? (
        <div className="flex items-center justify-center gap-2.5 rounded-2xl border border-line bg-surface px-6 py-10">
          <Loader2 className="size-4 animate-spin text-accent" />
          <p className="text-sm text-ink-muted">{envoi}</p>
        </div>
      ) : (
        <>
          <div data-visite="sessions-capture">
            <Enregistreur onCapture={traiter} desactive={!consentement} />
          </div>
          {!consentement ? (
            <p className="text-center text-xs text-ink-faint">
              Cochez l&apos;attestation ci-dessus pour activer l&apos;enregistrement.
            </p>
          ) : null}

          {/* Le titre est DIFFÉRÉ, et facultatif. Il occupait auparavant le
              milieu de l'écran, entre le choix du type et le bouton
              d'enregistrement, alors qu'on ne sait pas encore de quoi la
              réunion aura parlé. Laissé vide, la session prend un nom daté. */}
          <Section
            title="Intitulé"
            description="Facultatif. Sans titre, la session prend la date du jour."
          >
            <Field label="Titre de la session">
              {({ id, invalid }) => (
                <Input
                  id={id}
                  invalid={invalid}
                  value={titre}
                  maxLength={200}
                  placeholder={modele.exempleTitre}
                  onChange={(e) => setTitre(e.target.value)}
                />
              )}
            </Field>
          </Section>
        </>
      )}
    </div>
  );
}
