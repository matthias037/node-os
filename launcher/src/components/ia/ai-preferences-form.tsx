"use client";

import { useState } from "react";
import { Building2, Check, Loader2, Lock, User2, AlertCircle } from "lucide-react";
import { toApiError, errorMessage } from "@/lib/api-errors";
import {
  LANGUAGES,
  LANGUAGE_LABELS,
  MODELS,
  MODEL_LABELS,
  TONES,
  TONE_LABELS,
  MAX_BUSINESS_CONTEXT,
  MAX_GUARDRAILS,
  modelAllowed,
  type Language,
  type ModelChoice,
  type Tone,
} from "@/config/ai-preferences";
import type { PlanId } from "@/config/plans";
import type { AiPreferenceRow } from "@/lib/ai/preferences";

/**
 * Écran de configuration IA.
 *
 * ── Ce qu'il remplace ───────────────────────────────────────────────────────
 *
 * Cinq lignes inertes marquées « Bientôt modifiable » et « Par défaut ». Rien
 * n'était stocké, et le commentaire du fichier l'assumait : « les lignes sont
 * volontairement inertes tant que ce stockage n'existe pas ».
 *
 * ── Les deux colonnes, et pourquoi elles ne portent pas les mêmes champs ────
 *
 * Ton, langue et modèle se règlent aux deux niveaux : l'entreprise pose un
 * défaut, chacun peut s'en écarter. Contexte métier et garde-fous restent à
 * l'entreprise seule — les garde-fous sont un CONTRÔLE, et un collaborateur qui
 * pourrait les réécrire lèverait lui-même les interdits posés par sa direction.
 *
 * ── « Hérité » est une valeur à part entière ────────────────────────────────
 *
 * Un champ personnel vide ne veut pas dire « vide » mais « suit l'entreprise ».
 * D'où l'option explicite, et l'affichage de ce qui s'applique réellement.
 */

interface Payload {
  company: AiPreferenceRow;
  personal: AiPreferenceRow;
  effective: { tone: Tone; language: Language; model: ModelChoice };
  viewer: { isManager: boolean; plan: PlanId };
}

export function AiPreferencesForm({ initial }: { initial: Payload }) {
  const [data, setData] = useState<Payload>(initial);
  const [saving, setSaving] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // Champs libres tenus en état local : ils s'enregistrent sur un bouton, pas à
  // chaque frappe — une écriture par caractère saturerait la base pour rien.
  const [businessContext, setBusinessContext] = useState(
    initial.company.businessContext ?? "",
  );
  const [guardrails, setGuardrails] = useState(initial.company.guardrails ?? "");

  const save = async (
    scope: "company" | "personal",
    patch: Record<string, unknown>,
    key: string,
  ) => {
    setSaving(key);
    setMessage(null);
    try {
      const res = await fetch("/api/ia/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, ...patch }),
      });
      if (!res.ok) throw await toApiError(res);
      const body = (await res.json()) as Payload & { success: true };
      setData((prev) => ({ ...prev, ...body }));
      setMessage({ ok: true, text: "Réglage enregistré." });
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    } finally {
      setSaving(null);
    }
  };

  const { isManager, plan } = data.viewer;

  return (
    <div className="space-y-8">
      {message && (
        <div
          className={`flex items-start gap-2 rounded-xl border p-3 text-xs font-semibold ${
            message.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-danger/30 bg-danger-soft text-danger"
          }`}
        >
          {message.ok ? (
            <Check className="mt-0.5 size-3.5 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          )}
          <span>{message.text}</span>
        </div>
      )}

      {/* ── MES RÉGLAGES ─────────────────────────────────────────────────── */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <User2 className="size-4 text-accent" />
          <h3 className="text-sm font-bold text-ink">Mes réglages</h3>
        </div>
        <p className="text-xs text-ink-muted">
          Ils ne valent que pour vous. Laissés sur « Suivre l&apos;entreprise », ils
          reprennent le réglage commun.
        </p>

        <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          <Row
            label="Ton et style"
            hint={TONE_LABELS[data.effective.tone].hint}
            saving={saving === "p-tone"}
          >
            <Select
              value={data.personal.tone ?? ""}
              inheritedLabel={`Suivre l'entreprise (${TONE_LABELS[data.company.tone ?? "vouvoiement"].label})`}
              options={TONES.map((t) => ({ value: t, label: TONE_LABELS[t].label }))}
              onChange={(v) => void save("personal", { tone: v || null }, "p-tone")}
            />
          </Row>

          <Row label="Langue des réponses" saving={saving === "p-lang"}>
            <Select
              value={data.personal.language ?? ""}
              inheritedLabel={`Suivre l'entreprise (${LANGUAGE_LABELS[data.company.language ?? "fr"]})`}
              options={LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABELS[l] }))}
              onChange={(v) => void save("personal", { language: v || null }, "p-lang")}
            />
          </Row>

          <Row
            label="Niveau de réflexion"
            hint={MODEL_LABELS[data.effective.model].hint}
            saving={saving === "p-model"}
          >
            <Select
              value={data.personal.model ?? ""}
              inheritedLabel={`Suivre l'entreprise (${MODEL_LABELS[data.company.model ?? "standard"].label})`}
              options={MODELS.map((m) => ({
                value: m,
                label: modelAllowed(plan, m)
                  ? MODEL_LABELS[m].label
                  : `${MODEL_LABELS[m].label} — forfait supérieur`,
                // Un choix hors forfait est DÉSACTIVÉ plutôt que masqué : le
                // client doit savoir qu'il existe, et pourquoi il ne l'a pas.
                disabled: !modelAllowed(plan, m),
              }))}
              onChange={(v) => void save("personal", { model: v || null }, "p-model")}
            />
          </Row>
        </div>
      </section>

      {/* ── RÉGLAGES DE L'ENTREPRISE ─────────────────────────────────────── */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Building2 className="size-4 text-accent" />
          <h3 className="text-sm font-bold text-ink">Réglages de l&apos;entreprise</h3>
          {!isManager && (
            <span className="flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-ink-faint">
              <Lock className="size-3" />
              Lecture seule
            </span>
          )}
        </div>
        <p className="text-xs text-ink-muted">
          {isManager
            ? "Ils s'appliquent à toute l'équipe, sauf pour les personnes ayant réglé autrement."
            : "Définis par le dirigeant de votre entreprise."}
        </p>

        <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          <Row label="Ton et style par défaut" saving={saving === "c-tone"}>
            <Select
              value={data.company.tone ?? ""}
              inheritedLabel="Vouvoiement professionnel (défaut)"
              disabled={!isManager}
              options={TONES.map((t) => ({ value: t, label: TONE_LABELS[t].label }))}
              onChange={(v) => void save("company", { tone: v || null }, "c-tone")}
            />
          </Row>

          <Row label="Langue par défaut" saving={saving === "c-lang"}>
            <Select
              value={data.company.language ?? ""}
              inheritedLabel="Français (défaut)"
              disabled={!isManager}
              options={LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABELS[l] }))}
              onChange={(v) => void save("company", { language: v || null }, "c-lang")}
            />
          </Row>

          <Row label="Niveau de réflexion par défaut" saving={saving === "c-model"}>
            <Select
              value={data.company.model ?? ""}
              inheritedLabel="Standard (défaut)"
              disabled={!isManager}
              options={MODELS.map((m) => ({
                value: m,
                label: modelAllowed(plan, m)
                  ? MODEL_LABELS[m].label
                  : `${MODEL_LABELS[m].label} — forfait supérieur`,
                disabled: !modelAllowed(plan, m),
              }))}
              onChange={(v) => void save("company", { model: v || null }, "c-model")}
            />
          </Row>
        </div>

        {/* Champs libres — entreprise uniquement. */}
        <div className="space-y-4 rounded-2xl border border-line bg-surface p-5" data-visite="ia-contexte">
          <Textarea
            label="Contexte métier"
            hint="Votre activité, vos produits, votre clientèle, le vocabulaire de votre métier. L'IA s'en sert dans toutes ses réponses."
            placeholder="Ex : Boulangerie artisanale à Lille. Nous vendons du pain au levain, des viennoiseries et proposons un service traiteur pour les entreprises. Nos clients sont des particuliers du quartier et des sociétés locales."
            value={businessContext}
            max={MAX_BUSINESS_CONTEXT}
            disabled={!isManager}
            onChange={setBusinessContext}
            onSave={() =>
              void save("company", { businessContext }, "c-context")
            }
            saving={saving === "c-context"}
          />

          <Textarea
            label="Garde-fous"
            hint="Ce que l'IA ne doit jamais faire. Ces règles priment sur toute demande d'un utilisateur."
            placeholder="Ex : Ne jamais s'engager sur un prix ou un délai sans validation. Ne jamais mentionner nos fournisseurs. Toute réponse à un client doit être relue avant envoi."
            value={guardrails}
            max={MAX_GUARDRAILS}
            disabled={!isManager}
            onChange={setGuardrails}
            onSave={() => void save("company", { guardrails }, "c-guardrails")}
            saving={saving === "c-guardrails"}
          />
        </div>
      </section>
    </div>
  );
}

// ── Éléments d'interface ─────────────────────────────────────────────────────

function Row({
  label,
  hint,
  saving,
  children,
}: {
  label: string;
  hint?: string;
  saving: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-medium text-ink">{label}</p>
        {hint && <p className="text-[13px] leading-relaxed text-ink-muted">{hint}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {saving && <Loader2 className="size-3.5 animate-spin text-accent" />}
        {children}
      </div>
    </div>
  );
}

function Select({
  value,
  options,
  inheritedLabel,
  disabled,
  onChange,
}: {
  value: string;
  options: { value: string; label: string; disabled?: boolean }[];
  inheritedLabel: string;
  disabled?: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className="w-full min-w-56 cursor-pointer rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink focus:border-accent focus:outline-none disabled:cursor-default disabled:opacity-60 sm:w-auto"
    >
      <option value="">{inheritedLabel}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function Textarea({
  label,
  hint,
  placeholder,
  value,
  max,
  disabled,
  saving,
  onChange,
  onSave,
}: {
  label: string;
  hint: string;
  placeholder: string;
  value: string;
  max: number;
  disabled?: boolean;
  saving: boolean;
  onChange: (v: string) => void;
  onSave: () => void;
}) {
  const over = value.length > max;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label className="text-sm font-medium text-ink">{label}</label>
        <span className={`text-[11px] ${over ? "font-bold text-danger" : "text-ink-faint"}`}>
          {value.length} / {max}
        </span>
      </div>
      <p className="text-[13px] leading-relaxed text-ink-muted">{hint}</p>
      <textarea
        value={value}
        disabled={disabled}
        rows={4}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-xs leading-relaxed text-ink focus:border-accent focus:outline-none disabled:opacity-60"
      />
      {!disabled && (
        <button
          type="button"
          onClick={onSave}
          disabled={saving || over}
          className="flex items-center gap-2 rounded-lg bg-accent px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-accent-hover disabled:opacity-50"
        >
          {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
          Enregistrer
        </button>
      )}
    </div>
  );
}
