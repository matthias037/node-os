"use client";

import { useCallback, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/erp/button";
import { Field } from "@/components/erp/field";
import { CorpsMessage } from "@/components/mail/corps-message";
import { toApiError, errorMessage } from "@/lib/api-errors";

/**
 * L'éditeur de signature — des champs, jamais du HTML.
 *
 * ── Pourquoi pas un éditeur riche ───────────────────────────────────────────
 *
 * ⚠️  Mesuré sur notre propre instance : le `sanitize_html` de Frappe retire les
 *     scripts mais laisse passer `<style>`, `@import url(…)`,
 *     `position:fixed;z-index:99999` et `<form action="https://evil.test">`.
 *     Une signature suffirait donc à recouvrir cet écran d'un faux formulaire de
 *     connexion, SANS UNE LIGNE DE JAVASCRIPT. Et `frappe.db.set_value`
 *     contourne l'assainissement en entier.
 *
 *     Écrire notre propre désinfecteur nous ferait entrer dans une course
 *     d'armements dont nous n'avons aucun besoin : une signature de PME est une
 *     carte de visite, pas une page web.
 *
 * Le prix, assumé : pas de mise en forme libre. En contrepartie, ce qu'un client
 * collerait comme balise devient du texte littéral — visible, inerte, et
 * corrigeable par lui.
 *
 * ── L'aperçu vient du SERVEUR ───────────────────────────────────────────────
 *
 * Et il est affiché dans le même bac à sable que les messages reçus. Le
 * reconstruire ici donnerait deux vérités qui divergeraient à la première
 * correction de mise en forme — et un second composant d'aperçu finirait par
 * être écrit sans bac à sable, « parce que c'est notre propre client qui l'a
 * saisi ».
 */

export interface Signature {
  nom?: string;
  fonction?: string;
  societe?: string;
  telephone?: string;
  mobile?: string;
  siteWeb?: string;
  adresse?: string;
  mentions?: string;
  logo?: string;
}

const CHAMP =
  "w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-accent";

export function EditeurSignature({
  boiteId,
  niveau,
  initiale,
  activeInitiale,
  titre,
  description,
}: {
  boiteId: string;
  niveau: "boite" | "moi";
  initiale: Signature | null;
  activeInitiale?: boolean;
  titre: string;
  description: string;
}) {
  const [v, setV] = useState<Signature>(initiale ?? {});
  const [active, setActive] = useState(activeInitiale ?? false);
  const [apercu, setApercu] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  const maj = (p: Partial<Signature>) => {
    setV({ ...v, ...p });
    setOk(false);
  };

  const enregistrer = useCallback(async () => {
    setEnvoi(true);
    setErreur(null);
    try {
      const res = await fetch(`/api/settings/messagerie/${boiteId}/signature`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ niveau, signature: v, active }),
      });
      if (!res.ok) throw await toApiError(res);
      const d = (await res.json()) as { apercu: string };
      setApercu(d.apercu);
      setOk(true);
    } catch (err) {
      setErreur(errorMessage(err));
    } finally {
      setEnvoi(false);
    }
  }, [boiteId, niveau, v, active]);

  return (
    <div className="space-y-4 rounded-xl border border-line bg-surface-2 px-4 py-4">
      <div className="space-y-0.5">
        <p className="text-sm font-medium text-ink">{titre}</p>
        <p className="text-xs leading-relaxed text-ink-muted">{description}</p>
      </div>

      {erreur ? (
        <p className="rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger">
          {erreur}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        {niveau === "moi" ? (
          <>
            <Field label="Nom">
              {({ id }) => (
                <input
                  id={id}
                  value={v.nom ?? ""}
                  onChange={(e) => maj({ nom: e.target.value })}
                  placeholder="Marie Durand"
                  className={CHAMP}
                />
              )}
            </Field>
            <Field label="Fonction">
              {({ id }) => (
                <input
                  id={id}
                  value={v.fonction ?? ""}
                  onChange={(e) => maj({ fonction: e.target.value })}
                  placeholder="Responsable commerciale"
                  className={CHAMP}
                />
              )}
            </Field>
            <Field label="Téléphone">
              {({ id }) => (
                <input
                  id={id}
                  value={v.telephone ?? ""}
                  onChange={(e) => maj({ telephone: e.target.value })}
                  className={CHAMP}
                />
              )}
            </Field>
            <Field label="Mobile">
              {({ id }) => (
                <input
                  id={id}
                  value={v.mobile ?? ""}
                  onChange={(e) => maj({ mobile: e.target.value })}
                  className={CHAMP}
                />
              )}
            </Field>
          </>
        ) : (
          <>
            <Field label="Raison sociale">
              {({ id }) => (
                <input
                  id={id}
                  value={v.societe ?? ""}
                  onChange={(e) => maj({ societe: e.target.value })}
                  className={CHAMP}
                />
              )}
            </Field>
            <Field label="Téléphone de l'entreprise">
              {({ id }) => (
                <input
                  id={id}
                  value={v.telephone ?? ""}
                  onChange={(e) => maj({ telephone: e.target.value })}
                  className={CHAMP}
                />
              )}
            </Field>
            <Field label="Adresse">
              {({ id }) => (
                <input
                  id={id}
                  value={v.adresse ?? ""}
                  onChange={(e) => maj({ adresse: e.target.value })}
                  placeholder="12 rue des Ateliers, 59000 Lille"
                  className={CHAMP}
                />
              )}
            </Field>
            <Field label="Site web">
              {({ id }) => (
                <input
                  id={id}
                  value={v.siteWeb ?? ""}
                  onChange={(e) => maj({ siteWeb: e.target.value })}
                  placeholder="votre-entreprise.fr"
                  className={CHAMP}
                />
              )}
            </Field>
            <div className="sm:col-span-2">
              <Field
                label="Logo"
                hint="Adresse https d'une image déjà en ligne. Un fichier téléversé alourdirait chaque message envoyé."
              >
                {({ id }) => (
                  <input
                    id={id}
                    value={v.logo ?? ""}
                    onChange={(e) => maj({ logo: e.target.value })}
                    placeholder="https://votre-entreprise.fr/logo.png"
                    className={CHAMP}
                  />
                )}
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field
                label="Mentions"
                hint="RCS, capital, mention de confidentialité. Affichées en petits caractères."
              >
                {({ id }) => (
                  <textarea
                    id={id}
                    rows={2}
                    value={v.mentions ?? ""}
                    onChange={(e) => maj({ mentions: e.target.value })}
                    className={`${CHAMP} resize-y`}
                  />
                )}
              </Field>
            </div>
          </>
        )}
      </div>

      {niveau === "boite" ? (
        <label className="flex cursor-pointer items-start gap-2.5">
          <input
            type="checkbox"
            checked={active}
            onChange={(e) => {
              setActive(e.target.checked);
              setOk(false);
            }}
            className="mt-0.5 size-4 shrink-0 rounded border-line accent-accent"
          />
          <span className="text-sm text-ink">
            Ajouter ce bloc aux messages de cette boîte
          </span>
        </label>
      ) : null}

      {apercu ? (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-ink">Aperçu</p>
          <CorpsMessage html={apercu} hauteur="h-40" />
          {v.logo ? (
            <p className="text-xs text-ink-muted">
              Le logo est masqué dans cet aperçu — les images distantes y sont
              bloquées — mais il partira bien dans vos messages.
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center gap-3">
        <Button variant="secondary" onClick={() => void enregistrer()} disabled={envoi}>
          {envoi ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
          Enregistrer
        </Button>
        {ok ? <span className="text-xs text-[var(--color-ok)]">Signature enregistrée.</span> : null}
      </div>
    </div>
  );
}
