import { Eye, EyeOff, MailQuestion } from "lucide-react";

/**
 * Ce que le suivi d'ouverture peut honnêtement dire.
 *
 * ── Pourquoi trois états et pas deux ────────────────────────────────────────
 *
 * ⚠️  Sans le troisième — « le suivi est éteint » — « aucun signal » et « pas
 *     de suivi » se confondent. Un dirigeant conclurait que son client ignore
 *     son devis alors que personne n'a jamais demandé à le savoir, et relancerait
 *     sur une information que NOUS avons fabriquée.
 *
 * ── Pourquoi « signalée » et jamais « lu » ──────────────────────────────────
 *
 * Le signal vient d'une image d'un pixel chargée depuis le serveur du client.
 * Il est faux dans LES DEUX SENS, et il faut le dire :
 *
 *   • FAUX POSITIF : la route est publique, en GET, non signée. Un antivirus de
 *     passerelle, un pré-chargeur de liens, une prévisualisation de sécurité ou
 *     un simple transfert du message posent un « lu » sans qu'aucun humain
 *     n'ait ouvert quoi que ce soit.
 *
 *   • FAUX NÉGATIF, et c'est le cas NORMAL : la plupart des messageries
 *     bloquent les images distantes par défaut. Y compris la nôtre — un client
 *     NØDE OS qui répond à un devis NØDE OS n'apparaîtra jamais comme l'ayant
 *     ouvert.
 *
 * Afficher « non ouvert » comme un fait serait donc l'affirmation la plus
 * tentante et la plus fausse du lot. Le préjudice commercial qui en découlerait
 * — relancer un client qui a lu, transféré et fait circuler le devis — serait
 * causé par notre interface, pas par le comportement du client.
 *
 * ── Et une seule date, jamais un compteur ───────────────────────────────────
 *
 * `_mark_email_as_seen` sort immédiatement si `read_by_recipient` est déjà posé
 * (email.py:298). La date enregistrée est celle de la PREMIÈRE ouverture, et
 * elle ne bouge plus. Construire là-dessus une « dernière ouverture » ou un
 * nombre d'ouvertures donnerait un chiffre faux, et faux en silence — il
 * resterait figé sans jamais lever d'erreur.
 */
export function SignalOuverture({
  signalee,
  le,
  suiviActif,
}: {
  signalee: boolean;
  le: string | null;
  /** `null` = on n'a pas pu savoir si le suivi est actif sur cette boîte. */
  suiviActif: boolean | null;
}) {
  if (suiviActif === false) {
    return (
      <p className="flex items-start gap-1.5 pt-1 text-xs text-ink-faint">
        <EyeOff className="mt-0.5 size-3.5 shrink-0" />
        Le suivi d&apos;ouverture est désactivé sur cette boîte.
      </p>
    );
  }

  if (signalee) {
    const d = le ? new Date(le.replace(" ", "T")) : null;
    const quand =
      d && !Number.isNaN(d.getTime())
        ? d.toLocaleString("fr-FR", {
            day: "numeric",
            month: "long",
            hour: "2-digit",
            minute: "2-digit",
          })
        : null;
    return (
      <p className="flex items-start gap-1.5 pt-1 text-xs text-ink-muted">
        <Eye className="mt-0.5 size-3.5 shrink-0 text-[var(--color-ok)]" />
        <span>
          Ouverture signalée{quand ? ` le ${quand}` : ""}. Ce signal vient
          d&apos;une image chargée depuis nos serveurs : il indique que le
          message a été <strong className="font-medium text-ink">affiché</strong>,
          pas qu&apos;il a été lu.
        </span>
      </p>
    );
  }

  return (
    <p className="flex items-start gap-1.5 pt-1 text-xs text-ink-muted">
      <MailQuestion className="mt-0.5 size-3.5 shrink-0" />
      <span>
        Aucun signal d&apos;ouverture. La plupart des messageries bloquent ces
        images — y compris la nôtre. L&apos;absence de signal ne veut pas dire
        que le message n&apos;a pas été lu.
      </span>
    </p>
  );
}
