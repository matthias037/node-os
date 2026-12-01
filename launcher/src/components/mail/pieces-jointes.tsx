import { Download, FileWarning, Paperclip } from "lucide-react";
import type { PieceJointe } from "@/lib/mail/piece-jointe";

/**
 * Les pièces jointes d'un message reçu.
 *
 * ── Pourquoi un lien de téléchargement et pas un aperçu ─────────────────────
 *
 * ⚠️  Un aperçu intégré réintroduirait exactement le risque que
 *     `corps-message.tsx` vient d'écarter : un `.svg` ou un `.html` reçu par
 *     e-mail s'exécuterait dans notre origine, avec le cookie de session du
 *     client à portée. Frappe sert d'ailleurs `inline` par défaut, sur une liste
 *     NOIRE d'extensions et sans jamais émettre `X-Content-Type-Options`.
 *
 *     Le téléchargement forcé est la seule forme qui n'a pas besoin d'avoir
 *     raison sur le type MIME d'un fichier venu de l'extérieur.
 *
 * ── Le cas « annoncée mais absente » ────────────────────────────────────────
 *
 * Frappe pose `has_attachment = 1` AVANT d'enregistrer les fichiers, et avale
 * silencieusement un dépassement de taille. Un message peut donc annoncer une
 * pièce jointe qui n'existe pas. Le dire vaut mieux qu'une liste vide, qui
 * laisserait croire à un défaut d'affichage.
 */
export function PiecesJointes({ pieces }: { pieces: PieceJointe[] }) {
  if (pieces.length === 0) {
    return (
      <div className="flex items-start gap-2.5 py-2 text-sm text-ink-muted">
        <FileWarning className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
        <p className="leading-relaxed">
          Ce message annonce une pièce jointe, mais aucun fichier n&apos;a été
          conservé. C&apos;est le cas quand la pièce dépasse la taille acceptée
          par votre serveur — elle reste consultable depuis votre messagerie
          habituelle.
        </p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-line">
      {pieces.map((p) => (
        <li key={p.id} className="flex items-center gap-3 py-2.5">
          <Paperclip className="size-4 shrink-0 text-ink-faint" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm text-ink">{p.nom}</span>
            <span className="text-xs text-ink-faint tabular-nums">{taille(p.taille)}</span>
          </span>
          {/*
            `download` ET une route qui pose `Content-Disposition: attachment` :
            l'attribut seul est ignoré dès que la réponse vient d'une autre
            origine ou porte un en-tête contraire. C'est la route qui décide, le
            navigateur ne fait que suivre.
          */}
          <a
            href={`/api/mail/piece-jointe/${encodeURIComponent(p.id)}`}
            download={p.nom}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-2"
          >
            <Download className="size-3.5" />
            Télécharger
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Taille lisible. Base 1000 : c'est ce qu'affichent les systèmes du client. */
function taille(octets: number): string {
  if (!octets) return "";
  if (octets < 1000) return `${octets} o`;
  if (octets < 1_000_000) return `${(octets / 1000).toFixed(0)} ko`;
  return `${(octets / 1_000_000).toFixed(1)} Mo`;
}
