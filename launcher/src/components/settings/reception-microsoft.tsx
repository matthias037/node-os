"use client";

import { useState } from "react";
import { AlertTriangle, Copy, FileText, Inbox, Link2, Paperclip, Power, RefreshCw, ShieldCheck, User, type LucideIcon } from "lucide-react";

import { Button } from "@/components/erp/button";
import { ChampACopier, Message, Pastille, Repli, TuileDegrade, type Retour } from "@/components/ia/connecteurs-kit";
import { POINTS_DE_RECEPTION, TEXTES_RECEPTION, type PointDeReception } from "@/config/reception-microsoft";
import { errorMessage, toApiError } from "@/lib/api-errors";
import { quand } from "@/lib/connecteurs/affichage";
import type { EtatDeMaReception } from "@/lib/mail/reception-etat";
import { PASTILLES_DE_RECEPTION, PHRASES_DE_RECEPTION, momentDeReception, preuveDeReception, totalDeReception } from "@/lib/mail/reception-vue";

/**
 * La carte « Recevoir vos messages ici », dans le bloc de la boîte
 * Microsoft 365.
 *
 * ── Un geste, et la preuve ──────────────────────────────────────────────────
 *
 * Tant que rien n'est demandé : ce que NØDE OS copiera et ce qu'il ne touchera
 * pas, en quatre lignes, puis UN bouton. Une fois en service, la carte ne dit
 * pas « Activé » : elle dit ce que la dernière relève a fait, et quand —
 * « Dernière relève le 08/10/2026 à 14:05 — 3 messages copiés. » Sa pastille
 * n'est verte que si une relève a abouti (`lib/mail/reception-vue.ts`).
 *
 * L'état est tenu par l'écran (`ReglagesMessagerie`), pas ici : la liste des
 * boîtes, juste dessous, doit changer au moment même où cette carte change.
 */

const RELIER_POUR_RECEVOIR = "/api/settings/messagerie/microsoft/relier?pour=reception";

/** Écrit en entier : Tailwind ne produit que les classes qu'il lit. */
const DEGRADE = "bg-gradient-to-br from-cyan-400 to-blue-600";

const ICONES: Record<PointDeReception["cle"], LucideIcon> = { copie: Copy, boite: Inbox, fiche: User, pieces: Paperclip };

export function CarteReception({
  reception,
  surReception,
  lienDApprobation,
}: {
  reception: EtatDeMaReception;
  surReception: (etat: EtatDeMaReception) => void;
  /** Le lien à transmettre à l'administrateur Microsoft 365, quand la lecture reste à approuver. */
  lienDApprobation: string | null;
}) {
  const [occupe, setOccupe] = useState<string | null>(null);
  const [dit, setDit] = useState<Retour | undefined>(undefined);

  const moment = momentDeReception(reception);
  if (moment === "fermee") return null;

  const t = TEXTES_RECEPTION;
  const pastille = PASTILLES_DE_RECEPTION[moment];
  const releve = reception.releve;
  const preuve = preuveDeReception(reception);
  const total = totalDeReception(reception);
  const approuve = quand(reception.approuveLe);
  const enPlace = moment === "premiere" || moment === "en_service" || moment === "en_difficulte";
  const aDemander = moment === "a_demander" || moment === "arretee";

  const geste = async (action: "activer" | "maintenant" | "arreter") => {
    setOccupe(action);
    setDit(undefined);
    try {
      const res = await fetch("/api/settings/messagerie/microsoft/reception", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) throw await toApiError(res);
      const lu = (await res.json()) as { reception: EtatDeMaReception; message?: string; ton?: "ok" | "erreur" };
      surReception(lu.reception);
      if (lu.message) setDit({ ton: lu.ton === "erreur" ? "erreur" : "ok", texte: lu.message });
    } catch (err) {
      setDit({ ton: "erreur", texte: errorMessage(err) });
    } finally {
      setOccupe(null);
    }
  };

  // Une navigation, pas un appel : le navigateur part chez Microsoft.
  const partir = () => {
    setOccupe("partir");
    window.location.assign(RELIER_POUR_RECEVOIR);
  };

  const points = (
    <ul className="grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-2">
      {POINTS_DE_RECEPTION.map((p) => {
        const Icone = ICONES[p.cle];
        return (
          <li key={p.cle} className="flex items-start gap-2.5 text-[13px] leading-relaxed text-ink-muted">
            <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg bg-cyan-50 text-cyan-700">
              <Icone className="size-3.5" />
            </span>
            <span>
              <strong className="font-medium text-ink">{p.titre}</strong>
              {p.texte}
            </span>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div id="reception-microsoft" className="space-y-4 rounded-2xl border border-line bg-surface px-4 py-4 sm:px-5">
      <div className="flex items-start gap-3">
        <TuileDegrade degrade={DEGRADE} icone={Inbox} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h3 className="text-sm font-semibold text-ink">{t.titre}</h3>
            <Pastille ton={pastille.ton}>{pastille.libelle}</Pastille>
          </div>
          {moment === "arretee" ? (
            <p className="flex items-start gap-1.5 text-[13px] leading-relaxed text-[var(--color-danger)]">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>{releve?.arretMotif}</span>
            </p>
          ) : (
            <p className="text-[13px] leading-relaxed text-ink-muted">{PHRASES_DE_RECEPTION[moment]}</p>
          )}
        </div>
      </div>

      {/* ── La preuve : ce que la dernière relève a fait, et quand ──────────── */}
      {enPlace && preuve ? (
        <p className="flex items-start gap-2 rounded-xl bg-surface-2 px-3.5 py-2.5 text-[13px] leading-relaxed text-ink">
          <FileText className="mt-0.5 size-3.5 shrink-0 text-ink-muted" />
          <span>
            {preuve}
            {total ? <span className="text-ink-muted"> {total}</span> : null}
          </span>
        </p>
      ) : null}

      {/* ── Avant de demander : ce qui sera copié, et ce qui ne sera pas touché ──
          En clair la première fois. Qui remet en service une réception arrêtée
          l'a déjà lu : pour lui, c'est replié — le motif de l'arrêt passe devant. */}
      {moment === "a_demander" ? points : null}

      <Message retour={dit} />

      <div className="flex flex-wrap items-center gap-2">
        {aDemander && reception.ouverte ? (
          // Le compte porte déjà de quoi lire : un clic suffit. Sinon le
          // navigateur part chez Microsoft, qui demande la lecture — le même
          // bouton, et la personne n'a pas à savoir lequel des deux se produit.
          <Button
            variant="primary"
            icon={reception.autorisee ? Inbox : Link2}
            onClick={() => (reception.autorisee ? void geste("activer") : partir())}
            disabled={occupe !== null}
          >
            {occupe === "activer" ? "Mise en service…" : occupe === "partir" ? "Vers Microsoft…" : moment === "arretee" ? t.remettre : t.demander}
          </Button>
        ) : null}
        {enPlace ? (
          <Button icon={RefreshCw} onClick={() => void geste("maintenant")} disabled={occupe !== null}>
            {occupe === "maintenant" ? "Relève en cours…" : t.maintenant}
          </Button>
        ) : null}
        {releve ? (
          <Button variant="ghost" icon={Power} onClick={() => void geste("arreter")} disabled={occupe !== null}>
            {occupe === "arreter" ? "Arrêt…" : t.arreter}
          </Button>
        ) : null}
      </div>

      {/* ── Ce qu'il faut pouvoir relire, sans que cela encombre ───────────── */}
      {enPlace || moment === "suspendue" || moment === "arretee" ? (
        <Repli titre="Ce qui est copié, et ce qui ne l'est pas">
          <div className="space-y-3">
            {points}
            <p className="text-xs leading-relaxed text-ink-muted">
              <strong className="font-medium text-ink">Si vous arrêtez. </strong>
              {t.arret}
            </p>
          </div>
        </Repli>
      ) : null}

      {/* ── L'accord de l'administrateur : dit AVANT le clic ─────────────────
          Lire une boîte est une autorisation que Microsoft réserve souvent à
          l'administrateur. Mieux vaut le lire ici que sur son écran en anglais. */}
      {aDemander && reception.ouverte && !reception.autorisee ? (
        approuve ? (
          <p className="flex items-start gap-2 text-xs leading-relaxed text-ink-muted">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-[var(--color-ok)]" />
            <span>L&apos;administrateur de votre Microsoft 365 a approuvé la lecture de votre boîte par NØDE OS {approuve}.</span>
          </p>
        ) : lienDApprobation ? (
          <Repli titre="Si Microsoft demande l'accord de votre administrateur">
            <div className="space-y-2">
              <p className="text-xs leading-relaxed text-ink-muted">
                Lire une boîte est une autorisation que Microsoft réserve souvent à l&apos;administrateur du Microsoft 365 de
                l&apos;entreprise. Transmettez-lui ce lien : il approuve une fois pour tous, sans compte NØDE OS, et le lien reste
                valable trente jours.
              </p>
              <ChampACopier valeur={lienDApprobation} libelle="Lien d'approbation pour l'administrateur Microsoft 365" />
            </div>
          </Repli>
        ) : null
      ) : null}
    </div>
  );
}
