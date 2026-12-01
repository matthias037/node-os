"use client";

import { phraseDesNouveaux, texteDeLaPastille } from "@/lib/mail/nouveautes-calcul";
import { useNouveautesDuMail } from "@/lib/mail/use-nouveautes";
import { PastilleNombre } from "@/components/mail/pastille-nombre";

/**
 * La pastille sur la tuile NØDE Mail du launcher.
 *
 * ── Pourquoi côté NAVIGATEUR, et pas dans la page ───────────────────────────
 *
 * `/apps` est la page d'arrivée après la connexion. Y compter les messages
 * demanderait une requête en base et un décompte par boîte chez Frappe AVANT
 * d'afficher quoi que ce soit : tout le monde attendrait son hub pour une
 * pastille. Elle arrive donc un instant plus tard, et le hub ne ralentit pas.
 *
 * Discipline d'origine conservée ici (contrairement à l'écran `/mail`) : rien
 * n'est demandé quand l'onglet est caché. Une tuile qu'on ne regarde pas n'a
 * pas besoin d'être à jour.
 */
export function PastilleMail({ actif = true }: { actif?: boolean }) {
  const nouveautes = useNouveautesDuMail(actif);
  const total = nouveautes?.total ?? 0;
  return (
    <PastilleNombre texte={texteDeLaPastille(total)} dit={phraseDesNouveaux(total)} />
  );
}
