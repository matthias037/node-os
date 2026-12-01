import { Suspense } from "react";

import { CarteRendezVous } from "@/components/mail/rendez-vous-propose";
import type { MessageComplet } from "@/lib/mail/messages";
import { cartesDuMessage } from "@/lib/mail/propositions";

/**
 * Ce que l'IA propose de faire de ce message — rendu par le serveur, mais
 * APRÈS le message.
 *
 * ── Pourquoi une frontière d'attente ────────────────────────────────────────
 *
 * La lecture par le modèle prend une à quelques secondes. Le message, lui,
 * s'affiche tout de suite : la page part sans attendre, et les cartes arrivent
 * dans le même flux quand le modèle a répondu (`<Suspense>`). Pas de route
 * d'API de plus — le droit sur le message a déjà été vérifié par
 * `lireMessage`, dans le rendu même de la page.
 *
 * ⚠️  La `key` est l'identifiant du message, et elle est INDISPENSABLE. Passer
 *     d'un message à l'autre est une transition : sans clé neuve, React garde
 *     la frontière déjà affichée et fait attendre TOUTE la navigation la
 *     réponse du modèle — cliquer un message ne ferait plus rien pendant des
 *     secondes. Une frontière nouvelle, elle, montre son attente (rien) et
 *     laisse le message s'afficher.
 */
export function PropositionsIa({
  tenantId,
  userId,
  message,
}: {
  tenantId: string;
  userId: string;
  message: MessageComplet;
}) {
  return (
    <Suspense key={message.id} fallback={null}>
      <Cartes tenantId={tenantId} userId={userId} message={message} />
    </Suspense>
  );
}

async function Cartes(params: { tenantId: string; userId: string; message: MessageComplet }) {
  const cartes = await cartesDuMessage(params);
  if (cartes.length === 0) return null;
  return (
    <div className="space-y-2">
      {cartes.map(({ cle, ...carte }) => (
        <CarteRendezVous key={cle} {...carte} />
      ))}
    </div>
  );
}
