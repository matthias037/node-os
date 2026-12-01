import "server-only";

import type { ElementAgenda } from "@/lib/agenda/ics";
import { decaler } from "@/lib/agenda/lecture";
import { CalendrierAbsent, type AgendaDistant } from "@/lib/agenda/miroir";
import { ErreurDeFournisseur, litteral, type Graph } from "@/lib/microsoft365/graph";

/**
 * L'agenda Outlook d'une personne, vu comme un `AgendaDistant` : ce que le
 * miroir sait faire, dit dans les requêtes de Microsoft Graph.
 *
 * ── La marque ───────────────────────────────────────────────────────────────
 *
 * Chaque événement que nous créons porte une « propriété étendue » : un champ
 * invisible dans Outlook, nommé par un identifiant qui n'appartient qu'à
 * NØDE OS, et dont la valeur est l'identité de l'échéance (« relance-12@… »).
 * C'est elle, et non le titre ni la date, qui dit « cet événement est à nous ».
 *
 * ⚠️  NE JAMAIS CHANGER `MARQUE`. Tous les événements déjà écrits chez tous les
 *     clients la portent : la changer les rendrait orphelins d'un coup — plus
 *     reconnus, donc plus jamais mis à jour ni retirés, et recréés en double.
 */
export const MARQUE = "String {1c50dfb5-edc2-4da0-b28c-70ed09748c87} Name NodeOsEcheance";

/**
 * Le fuseau des journées entières.
 *
 * Frappe garde des dates « murales », sans fuseau, et nos clients sont en
 * France (`lib/pointage/horloge.ts`). Une journée entière s'écrit donc de
 * minuit à minuit, heure de Paris — Microsoft exige que les deux bornes soient
 * à minuit et dans le MÊME fuseau, faute de quoi il refuse l'événement.
 */
const FUSEAU = "Europe/Paris";

/** L'instant, tel que Graph l'attend à côté de `timeZone: "UTC"` : sans le « Z » final. */
const instantUtc = (d: Date) => d.toISOString().slice(0, 19);

/**
 * Ce qui s'écrit dans Outlook pour une échéance.
 *
 * ── Les choix qui ne se voient pas ──────────────────────────────────────────
 *
 *   • Une échéance ne BLOQUE pas la journée (`free`) : une tâche à rendre mardi
 *     ne doit pas faire refuser une réunion mardi. Un congé, si (`oof`,
 *     « absent du bureau ») : c'est ce que les collègues doivent voir en
 *     cherchant un créneau.
 *   • Pas de rappel sur une journée entière : Outlook le sonnerait la veille à
 *     18 h, pour chaque échéance. Un rappel un quart d'heure avant une relance
 *     qui porte une heure, oui.
 *   • Le texte est du texte, pas du HTML : rien de ce qu'un client a saisi dans
 *     un intitulé ne doit pouvoir devenir une mise en page ou un lien déguisé.
 */
export function evenementOutlook(e: ElementAgenda): Record<string, unknown> {
  const commun = {
    subject: e.titre.slice(0, 250),
    body: { contentType: "text", content: e.detail ?? "" },
    categories: e.categorie ? [e.categorie] : [],
    showAs: e.occupe ? "oof" : "free",
    sensitivity: "normal",
    singleValueExtendedProperties: [{ id: MARQUE, value: e.uid }],
  };
  if (e.jourEntier) {
    return {
      ...commun,
      isAllDay: true,
      // ⚠️  La fin est EXCLUE, comme dans un fichier d'agenda : un congé du 12
      //     au 16 s'écrit « du 12 à minuit au 17 à minuit ». Écrire le 16
      //     raccourcirait chaque congé d'un jour.
      start: { dateTime: `${e.premierJour}T00:00:00`, timeZone: FUSEAU },
      end: { dateTime: `${decaler(e.dernierJour, 1)}T00:00:00`, timeZone: FUSEAU },
      isReminderOn: false,
    };
  }
  return {
    ...commun,
    isAllDay: false,
    start: { dateTime: instantUtc(e.debut), timeZone: "UTC" },
    end: { dateTime: instantUtc(e.fin), timeZone: "UTC" },
    isReminderOn: true,
    reminderMinutesBeforeStart: 15,
  };
}

const calendrierDe = (id: string) => `/me/calendars/${encodeURIComponent(id)}`;
const evenementDe = (id: string) => `/me/events/${encodeURIComponent(id)}`;

/** Un 404 sur le CALENDRIER : il n'existe plus. Tout autre refus remonte tel quel. */
async function surLeCalendrier<T>(travail: () => Promise<T>): Promise<T> {
  try {
    return await travail();
  } catch (err) {
    if (err instanceof ErreurDeFournisseur && err.nature === "absent") throw new CalendrierAbsent();
    throw err;
  }
}

export type AgendaOutlook = AgendaDistant & {
  /** Supprime un calendrier — celui de l'essai technique, jamais un autre. */
  supprimerCalendrier(calendrier: string): Promise<void>;
};

export function agendaOutlook(graph: Graph): AgendaOutlook {
  return {
    async calendrier(nom) {
      const chercher = async () => {
        const tous = await graph.lister<{ id?: string; name?: string; canEdit?: boolean }>(
          "/me/calendars?$select=id,name,canEdit&$top=100",
          { max: 500 },
        );
        // Le nom exact, et un calendrier où l'on peut écrire : un calendrier
        // partagé en lecture seule qui porterait ce nom n'est pas le nôtre.
        return tous.find((c) => c.name === nom && c.canEdit !== false && typeof c.id === "string")?.id ?? null;
      };

      const existant = await chercher();
      if (existant) return { id: existant, retrouve: true };
      try {
        const cree = await graph.appeler<{ id?: string }>("POST", "/me/calendars", { name: nom });
        if (typeof cree?.id !== "string" || !cree.id) throw new ErreurDeFournisseur("requete", 201, "calendrier_sans_identifiant");
        return { id: cree.id, retrouve: false };
      } catch (err) {
        // Créé entre-temps par une autre passe, ou par la personne : on le reprend.
        if (err instanceof ErreurDeFournisseur && err.nature === "conflit") {
          const apres = await chercher();
          if (apres) return { id: apres, retrouve: true };
        }
        throw err;
      }
    },

    async existe(calendrier) {
      try {
        await graph.appeler("GET", `${calendrierDe(calendrier)}?$select=id`);
        return true;
      } catch (err) {
        if (err instanceof ErreurDeFournisseur && err.nature === "absent") return false;
        throw err;
      }
    },

    marques(calendrier) {
      return surLeCalendrier(async () => {
        const evenements = await graph.lister<{
          id?: string;
          singleValueExtendedProperties?: Array<{ id?: string; value?: string }>;
        }>(
          `${calendrierDe(calendrier)}/events?$select=id&$top=100` +
            `&$expand=${encodeURIComponent(`singleValueExtendedProperties($filter=id eq ${litteral(MARQUE)})`)}`,
          { max: 5000 },
        );
        const marques: Array<{ id: string; uid: string }> = [];
        for (const e of evenements) {
          // ⚠️  Sans la propriété, l'événement n'est pas à nous : celui que la
          //     personne a ajouté à la main dans ce calendrier. On ne le rend pas,
          //     donc rien ne pourra le modifier ni le supprimer.
          const uid = e.singleValueExtendedProperties?.find((p) => p.id === MARQUE)?.value;
          if (typeof e.id === "string" && typeof uid === "string" && uid) marques.push({ id: e.id, uid });
        }
        return marques;
      });
    },

    trouver(calendrier, uid) {
      return surLeCalendrier(async () => {
        const filtre = `singleValueExtendedProperties/Any(ep: ep/id eq ${litteral(MARQUE)} and ep/value eq ${litteral(uid)})`;
        const trouves = await graph.lister<{ id?: string }>(
          `${calendrierDe(calendrier)}/events?$select=id&$top=2&$filter=${encodeURIComponent(filtre)}`,
          { max: 2 },
        );
        const id = trouves[0]?.id;
        return typeof id === "string" && id ? id : null;
      });
    },

    creer(calendrier, e, transaction) {
      return surLeCalendrier(async () => {
        const cree = await graph.appeler<{ id?: string }>("POST", `${calendrierDe(calendrier)}/events`, {
          ...evenementOutlook(e),
          // Le numéro de création : rejouée avec le même, Microsoft reconnaît
          // la répétition au lieu de créer un second événement.
          transactionId: transaction,
        });
        if (typeof cree?.id !== "string" || !cree.id) throw new ErreurDeFournisseur("requete", 201, "evenement_sans_identifiant");
        return cree.id;
      });
    },

    async modifier(id, e) {
      try {
        await graph.appeler("PATCH", evenementDe(id), evenementOutlook(e));
        return true;
      } catch (err) {
        if (err instanceof ErreurDeFournisseur && err.nature === "absent") return false;
        throw err;
      }
    },

    async supprimer(id) {
      try {
        await graph.appeler("DELETE", evenementDe(id));
      } catch (err) {
        // Déjà parti : c'est le résultat voulu.
        if (err instanceof ErreurDeFournisseur && err.nature === "absent") return;
        throw err;
      }
    },

    async supprimerCalendrier(calendrier) {
      try {
        await graph.appeler("DELETE", calendrierDe(calendrier));
      } catch (err) {
        if (err instanceof ErreurDeFournisseur && err.nature === "absent") return;
        throw err;
      }
    },
  };
}
