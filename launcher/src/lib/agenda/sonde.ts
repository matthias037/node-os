import "server-only";

import type { AgendaComplet } from "@/lib/agenda/fournisseurs-agenda";
import type { ElementAgenda } from "@/lib/agenda/ics";
import { ErreurDeFournisseur } from "@/lib/comptes-relies/erreurs";

/**
 * L'essai de la liaison sur un VRAI compte : dix gestes dans un calendrier
 * d'essai, créé pour l'occasion puis supprimé.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CET ESSAI EXISTE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le miroir d'agenda a été écrit contre la DOCUMENTATION de chaque fournisseur,
 * et éprouvé contre des doubles qui disent ce que nous en avons compris. Or ce
 * dépôt a déjà payé cette méthode : sept connecteurs « vérifiés dans le code »,
 * dont aucun ne pouvait fonctionner. Avant d'ouvrir la liaison à un client,
 * chaque hypothèse sur laquelle le miroir repose est donc rejouée ici, sur le
 * vrai service, par le vrai code (`agendaOutlook`, `agendaGoogle`) :
 *
 *   • un calendrier se crée, et se supprime ;
 *   • une création rejouée avec le même numéro ne crée PAS de second événement ;
 *   • un événement se retrouve par notre marque, seul et dans une liste ;
 *   • une journée entière devient un rendez-vous à heure dite, et garde sa marque ;
 *   • supprimer deux fois n'est pas une erreur ; modifier ce qui n'existe plus se dit.
 *
 * ⚠️  Il n'écrit QUE dans le calendrier d'essai qu'il crée, et le supprime à la
 *     fin — y compris quand une étape échoue. Il ne lit aucun autre calendrier.
 */

export interface EtapeDeSonde {
  nom: string;
  ok: boolean;
  /** Ce qui a été constaté — ou la réponse du fournisseur, par son code. Jamais un contenu de l'agenda. */
  detail: string;
}

const refusDe = (nom: string, err: unknown): string =>
  err instanceof ErreurDeFournisseur
    ? `${nom} a répondu ${err.statut || "sans réponse"}${err.code ? ` (${err.code})` : ""}.`
    : err instanceof Error
      ? `${err.name} : ${err.message}`.slice(0, 200)
      : "Échec sans explication.";

/**
 * @param agenda Le vrai agenda de la personne, chez son fournisseur.
 * @param fournisseur Son nom, pour dire qui a répondu quoi (« Microsoft », « Google »).
 */
export async function sonderLAgenda(agenda: AgendaComplet, fournisseur: string, maintenant: Date): Promise<EtapeDeSonde[]> {
  const etapes: EtapeDeSonde[] = [];
  const horodatage = maintenant.toISOString().slice(11, 19).replace(/:/g, "");
  const nom = `NØDE OS — essai ${horodatage}`;
  const uid = `essai-${horodatage}@node-os.fr`;
  const transaction = `essai${horodatage}${Math.abs(maintenant.getTime() % 1_000_000)}`;
  const jour = maintenant.toISOString().slice(0, 10);

  const journee: ElementAgenda = {
    uid,
    titre: "Essai NØDE OS — à ignorer",
    detail: "Événement d'essai, créé puis supprimé par NØDE OS.",
    categorie: "Essai",
    modifie: maintenant,
    jourEntier: true,
    premierJour: jour,
    dernierJour: jour,
  };
  const aHeureDite: ElementAgenda = {
    uid,
    titre: "Essai NØDE OS — à ignorer",
    detail: "Événement d'essai, créé puis supprimé par NØDE OS.",
    categorie: "Essai",
    modifie: maintenant,
    jourEntier: false,
    debut: new Date(maintenant.getTime() + 3600_000),
    fin: new Date(maintenant.getTime() + 5400_000),
  };

  /** Une étape : elle réussit avec une phrase, ou échoue avec la réponse de Microsoft. Rend `false` si elle a échoué. */
  const etape = async (libelle: string, travail: () => Promise<string | { echec: string }>): Promise<boolean> => {
    try {
      const issue = await travail();
      if (typeof issue === "string") {
        etapes.push({ nom: libelle, ok: true, detail: issue });
        return true;
      }
      etapes.push({ nom: libelle, ok: false, detail: issue.echec });
      return false;
    } catch (err) {
      etapes.push({ nom: libelle, ok: false, detail: refusDe(fournisseur, err) });
      return false;
    }
  };

  let calendrier: string | null = null;
  let evenement: string | null = null;
  let doublon: string | null = null;

  try {
    const cree = await etape("Créer un calendrier d'essai", async () => {
      const c = await agenda.calendrier(nom);
      calendrier = c.id;
      return c.retrouve ? "Un calendrier de ce nom existait déjà : il est repris." : `« ${nom} » est créé.`;
    });
    if (!cree || !calendrier) return etapes;
    const cal: string = calendrier;

    const ecrit = await etape("Y écrire une échéance d'une journée entière", async () => {
      evenement = await agenda.creer(cal, journee, transaction);
      return "L'événement est créé, avec notre marque.";
    });

    if (ecrit && evenement) {
      const id: string = evenement;

      await etape("Rejouer la même création : le fournisseur doit reconnaître la répétition", async () => {
        const second = await agenda.creer(cal, journee, transaction);
        if (second === id) return "Même événement rendu : aucun doublon.";
        doublon = second;
        return { echec: `${fournisseur} a créé un SECOND événement : la protection contre les doublons ne repose alors que sur la marque.` };
      });

      await etape("Retrouver l'échéance par sa marque", async () => {
        const trouve = await agenda.trouver(cal, uid);
        if (trouve === id || (doublon !== null && trouve === doublon)) return "Retrouvée.";
        return { echec: trouve ? "Un autre événement a été rendu." : `${fournisseur} ne l'a pas retrouvée.` };
      });

      await etape("Lister ce qui porte notre marque dans le calendrier", async () => {
        const marques = await agenda.marques(cal);
        const attendues = doublon ? 2 : 1;
        if (marques.length === attendues && marques.every((m) => m.uid === uid)) return `${marques.length} événement marqué, le nôtre.`;
        return { echec: `${marques.length} événement(s) marqué(s) rendus, ${attendues} attendu(s).` };
      });

      await etape("La changer en rendez-vous à heure dite", async () => {
        if (!(await agenda.modifier(id, aHeureDite))) return { echec: `${fournisseur} dit que l'événement n'existe plus.` };
        return (await agenda.trouver(cal, uid)) ? "Modifiée, et la marque est toujours là." : { echec: "Modifiée, mais la marque a disparu." };
      });

      await etape("La retirer — deux fois : la seconde ne doit pas être une erreur", async () => {
        await agenda.supprimer(id);
        await agenda.supprimer(id);
        if (doublon) await agenda.supprimer(doublon);
        return (await agenda.modifier(id, aHeureDite))
          ? { echec: "L'événement supprimé se laisse encore modifier." }
          : `Retirée ; ${fournisseur} dit bien qu'elle n'existe plus.`;
      });
    }

    await etape("Constater que le calendrier d'essai existe", async () =>
      (await agenda.existe(cal)) ? "Il existe." : { echec: `${fournisseur} dit qu'il n'existe pas.` },
    );
  } finally {
    // Le ménage, quoi qu'il soit arrivé plus haut.
    if (calendrier) {
      const cal: string = calendrier;
      const supprime = await etape("Supprimer le calendrier d'essai", async () => {
        await agenda.supprimerCalendrier(cal);
        return "Supprimé.";
      });
      if (supprime) {
        await etape("Constater qu'il n'existe plus", async () =>
          (await agenda.existe(cal)) ? { echec: `${fournisseur} dit qu'il existe encore.` } : "Il n'existe plus : votre agenda est comme avant l'essai.",
        );
      } else {
        etapes.push({
          nom: "À faire de votre côté",
          ok: false,
          detail: `Le calendrier « ${nom} » est resté dans votre agenda : supprimez-le à la main.`,
        });
      }
    }
  }
  return etapes;
}
