import Link from "next/link";
import { ArrowLeft, ExternalLink, MailOpen } from "lucide-react";
import { lienDuMessage } from "@/lib/mail/lien-du-message";
import type { MessageComplet } from "@/lib/mail/messages";
import type { PieceJointe } from "@/lib/mail/piece-jointe";
import { CorpsMessage } from "@/components/mail/corps-message";
import { PiecesJointes } from "@/components/mail/pieces-jointes";
import { SignalOuverture } from "@/components/mail/signal-ouverture";
import { Repondre } from "@/components/mail/repondre";
import { ActionsProposees } from "@/components/mail/actions-proposees";
import { Avatar } from "@/components/mail/avatar";
import { apps } from "@/config/apps.config";

/** Le dégradé de NØDE Mail, celui de sa tuile dans « Applications ». */
const DEGRADE = apps.find((a) => a.id === "mail")?.accentGradient ?? "bg-accent";

/**
 * Le panneau de lecture, à droite.
 *
 * ── Pourquoi il vit dans la page de liste ───────────────────────────────────
 *
 * La première version ouvrait chaque message sur son propre écran. Revenir à la
 * liste demandait un retour arrière, et l'on perdait sa place à chaque message
 * consulté — insupportable au-delà de quelques dizaines de messages, et
 * personne ne travaille ainsi depuis vingt ans.
 *
 * Les deux panneaux sont rendus par le SERVEUR, pilotés par `?message=`. C'est
 * ce qui permet de garder la lecture là où elle doit être : `lireMessage`
 * vérifie le droit dans le FILTRE de sa requête, et rien de tout cela ne passe
 * par le navigateur. Un panneau chargé en client aurait exigé une route d'API
 * de plus, donc une seconde porte à garder.
 */
export function LectureMessage({
  message,
  pieces,
  boite,
  expediteurs,
  retour,
  prospect,
  propositions = null,
  origineImages,
}: {
  message: MessageComplet;
  pieces: PieceJointe[];
  boite: { id: string; peutEnvoyer: boolean; suiviActif: boolean } | null;
  expediteurs: { id: string; adresse: string; libelle: string }[];
  /** Adresse de la liste sans le message : le retour, sur petit écran. */
  retour: string;
  /** Expéditeur sans fiche CRM, s'il y a lieu de le proposer. */
  prospect: { adresse: string; nom: string; href: string } | null;
  /**
   * Ce que l'IA propose pour ce message (`PropositionsIa`), qui arrive après
   * lui. Une place, pas un composant : ce panneau se dessine aussi hors du
   * serveur, sur la planche de charte.
   */
  propositions?: React.ReactNode;
  /** L'origine du relais d'images, quand le HTML a été réécrit vers lui. */
  origineImages?: string;
}) {
  const lien = lienDuMessage(message.lienDoctype, message.lienNom);
  const date = new Date(message.date.replace(" ", "T"));

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <header className="space-y-3 border-b border-line p-5">
        <Link
          href={retour}
          className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted transition-colors hover:text-ink xl:hidden"
        >
          <ArrowLeft className="size-3.5" />
          Retour à la liste
        </Link>

        <h2 className="text-xl font-bold leading-snug tracking-tight text-ink">
          {message.objet}
        </h2>

        {/* L'expéditeur d'abord, à sa couleur — la même que sa ligne dans la liste. */}
        <div className="flex items-start gap-3">
          <Avatar nom={message.expediteurNom} adresse={message.expediteur} taille="lecture" />
          <div className="min-w-0 flex-1 space-y-0.5 text-[13px] text-ink/80">
          <p className="truncate">
            <span className="font-semibold text-ink">{message.expediteurNom || message.expediteur}</span>
            {message.expediteurNom ? <span className="text-ink-muted">{` <${message.expediteur}>`}</span> : null}
          </p>
          {message.destinataires ? (
            <p className="truncate">
              <span className="font-medium text-ink-muted">À :</span> {message.destinataires}
            </p>
          ) : null}
          {message.copie ? (
            <p className="truncate">
              <span className="font-medium text-ink-muted">Copie :</span> {message.copie}
            </p>
          ) : null}
          <p className="tabular-nums text-ink-muted">
            {Number.isNaN(date.getTime())
              ? message.date
              : date.toLocaleString("fr-FR", {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
          </p>
          </div>
        </div>

        {lien ? (
          <Link
            href={lien.href}
            className="inline-flex items-center gap-1.5 rounded-xl border border-accent/25 bg-accent-soft px-3.5 py-2 text-[13px] font-semibold text-accent-strong transition-colors hover:border-accent/40"
          >
            <ExternalLink className="size-3.5" />
            Ouvrir {lien.libelle}
          </Link>
        ) : null}

        {/* Le signal d'ouverture ne concerne QUE ce qu'on a envoyé : sur un
            message reçu, il n'aurait aucun sens — c'est nous qui l'ouvrons. */}
        {message.recu ? null : (
          <SignalOuverture
            signalee={message.ouvertureSignalee}
            le={message.ouvertureSignaleeLe}
            suiviActif={boite?.suiviActif ?? null}
          />
        )}

        {/* Les actions proposées, sous l'en-tête : là où on les voit sans
            faire défiler. Celle du CRM d'abord — elle est là tout de suite ;
            celles de l'IA arrivent après, sans rien déplacer au-dessus. */}
        <ActionsProposees prospect={prospect} />
        {propositions}
      </header>

      <div className="p-5">
        <CorpsMessage html={message.contenuHtml || texteEnHtml(message.texteBrut)} hauteur="h-[48vh] min-h-72" origineImages={origineImages} />
      </div>

      {/* ⚠️  Affiché d'après le NOMBRE DE FICHIERS, jamais d'après le drapeau
          `has_attachment` : Frappe le pose avant d'enregistrer les pièces et
          avale silencieusement un dépassement de taille. Le cas « annoncée mais
          absente » est nommé par `PiecesJointes` plutôt que tu. */}
      {message.piecesJointes ? (
        <div className="border-t border-line px-5 py-4">
          <p className="mb-2 text-[13px] font-semibold text-ink">
            {pieces.length > 0
              ? `Pièces jointes (${pieces.length})`
              : "Pièces jointes"}
          </p>
          <PiecesJointes pieces={pieces} />
        </div>
      ) : null}

      {expediteurs.length > 0 ? (
        <div className="border-t border-line px-5 py-4">
          <Repondre
            message={{
              id: message.id,
              objet: message.objet,
              expediteur: message.expediteur,
              destinataires: message.destinataires,
              copie: message.copie,
              aDesPiecesJointes: pieces.length > 0,
            }}
            expediteurs={expediteurs}
            boiteParDefaut={boite?.peutEnvoyer ? boite.id : null}
          />
        </div>
      ) : null}
    </div>
  );
}

/**
 * Un message en TEXTE BRUT, rendu comme du HTML échappé.
 *
 * `get_content()` de Frappe ne remplit `content` que pour la partie text/html.
 * Un e-mail en texte brut — encore courant en B2B, et systématique pour les
 * notifications automatiques — s'affichait « pas de contenu textuel ».
 */
function texteEnHtml(texte: string | null): string {
  if (!texte) return "";
  const echappe = texte
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<pre style="white-space:pre-wrap;font:inherit;margin:0">${echappe}</pre>`;
}

/** L'état vide du panneau : aucun message choisi. */
export function AucunMessageChoisi() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-10 text-center">
      <span className={`grid size-14 place-items-center rounded-2xl text-white shadow-md ${DEGRADE}`}>
        <MailOpen className="size-6" />
      </span>
      <p className="text-sm font-medium text-ink/80">
        Choisissez un message dans la liste pour le lire.
      </p>
    </div>
  );
}
