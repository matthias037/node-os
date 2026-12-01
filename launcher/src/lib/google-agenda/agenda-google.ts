import "server-only";

import { createHash } from "node:crypto";

import type { ElementAgenda } from "@/lib/agenda/ics";
import { decaler } from "@/lib/agenda/lecture";
import { CalendrierAbsent, type AgendaDistant } from "@/lib/agenda/miroir";
import { ErreurDeFournisseur } from "@/lib/comptes-relies/erreurs";
import type { ApiGoogle } from "@/lib/google-agenda/api";

/**
 * Le Google Agenda d'une personne, vu comme un `AgendaDistant` : ce que le
 * miroir sait faire, dit dans les requêtes de l'API de Google.
 *
 * ── Ce qui diffère d'Outlook, et pourquoi le moteur n'en sait rien ──────────
 *
 *   • Google ne nous laisse PAS chercher notre agenda par son nom (voir
 *     `oauth.ts`) : `calendrier` en crée toujours un. C'est l'identifiant gardé
 *     par le miroir qui évite d'en créer deux.
 *   • Un événement ne se désigne qu'avec son agenda : l'identifiant rendu au
 *     moteur est donc composé — « agenda événement » — et redécoupé ici.
 *   • On choisit SOI-MÊME l'identifiant d'un événement. Le numéro de création
 *     du miroir en fait office : rejouée, la création est refusée par Google
 *     (« duplicate »), et c'est le même événement qu'on rend. Pas de doublon
 *     possible, par construction.
 *
 * ── La marque ───────────────────────────────────────────────────────────────
 *
 * ⚠️  NE JAMAIS CHANGER `MARQUE` : chaque événement déjà écrit chez les clients
 *     porte cette propriété privée. La changer les rendrait orphelins d'un coup.
 */
export const MARQUE = "nodeos_echeance";

/** Le fuseau du calendrier que nous créons : celui de nos clients (`lib/pointage/horloge.ts`). */
const FUSEAU = "Europe/Paris";

/** La description d'un événement Google est lue comme du HTML : ce que nous y écrivons est du texte. */
const texteSeul = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Ce qui s'écrit dans Google Agenda pour une échéance — les mêmes choix que
 * pour Outlook : une échéance ne bloque pas la journée, un congé si ; pas de
 * rappel sur une journée entière, un quart d'heure avant une relance à heure dite.
 */
export function evenementGoogle(e: ElementAgenda): Record<string, unknown> {
  const commun = {
    summary: e.titre.slice(0, 250),
    description: texteSeul(e.detail ?? ""),
    transparency: e.occupe ? "opaque" : "transparent",
    extendedProperties: { private: { [MARQUE]: e.uid } },
    // Le lien de retour vers NØDE OS, que Google affiche sous l'événement.
    ...(e.lien?.startsWith("https://") ? { source: { title: "NØDE OS", url: e.lien } } : {}),
  };
  if (e.jourEntier) {
    return {
      ...commun,
      // ⚠️  La fin est EXCLUE : un congé du 12 au 16 s'écrit « du 12 au 17 ».
      start: { date: e.premierJour },
      end: { date: decaler(e.dernierJour, 1) },
      reminders: { useDefault: false, overrides: [] },
    };
  }
  return {
    ...commun,
    start: { dateTime: e.debut.toISOString() },
    end: { dateTime: e.fin.toISOString() },
    reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 15 }] },
  };
}

/**
 * L'identifiant d'événement tiré du numéro de création.
 *
 * Google n'admet que les lettres de « a » à « v » et les chiffres, sur 5 à
 * 1 024 caractères. Le numéro du miroir (de l'hexadécimal) y entre tel quel ;
 * tout autre est condensé — de façon stable, pour qu'une création rejouée
 * retombe sur le même identifiant.
 */
export function identifiantDEvenement(transaction: string): string {
  return /^[a-v0-9]{5,1024}$/.test(transaction) ? transaction : createHash("sha256").update(transaction).digest("hex");
}

const SEPARATEUR = " ";
const compose = (calendrier: string, evenement: string) => `${calendrier}${SEPARATEUR}${evenement}`;
function decompose(id: string): { calendrier: string; evenement: string } | null {
  const coupe = id.indexOf(SEPARATEUR);
  if (coupe <= 0 || coupe === id.length - 1) return null;
  return { calendrier: id.slice(0, coupe), evenement: id.slice(coupe + 1) };
}

const cheminCalendrier = (id: string) => `/calendars/${encodeURIComponent(id)}`;
const cheminEvenement = (c: string, e: string) => `${cheminCalendrier(c)}/events/${encodeURIComponent(e)}`;

const absent = (err: unknown) => err instanceof ErreurDeFournisseur && err.nature === "absent";

/** Un 404 sur l'AGENDA : il n'existe plus. Tout autre refus remonte tel quel. */
async function surLeCalendrier<T>(travail: () => Promise<T>): Promise<T> {
  try {
    return await travail();
  } catch (err) {
    if (absent(err)) throw new CalendrierAbsent();
    throw err;
  }
}

export type AgendaGoogle = AgendaDistant & {
  /** Supprime l'agenda — celui que NOUS avons créé. */
  supprimerCalendrier(calendrier: string): Promise<void>;
  /** Vrai s'il ne reste aucun événement dans l'agenda : ni les nôtres, ni ceux de la personne. */
  estVide(calendrier: string): Promise<boolean>;
};

export function agendaGoogle(api: ApiGoogle): AgendaGoogle {
  /** Toutes les lignes d'une liste, page après page — Google rend un jeton de page, pas une adresse. */
  const lister = async <T>(calendrier: string, parametres: Record<string, string>, max: number): Promise<T[]> => {
    const lignes: T[] = [];
    let page: string | null = null;
    for (let tour = 0; tour < 200 && lignes.length < max; tour++) {
      const q = new URLSearchParams({ ...parametres, showDeleted: "false", ...(page ? { pageToken: page } : {}) });
      const lu: { items?: unknown; nextPageToken?: unknown } = await api.appeler("GET", `${cheminCalendrier(calendrier)}/events?${q.toString()}`);
      if (Array.isArray(lu?.items)) lignes.push(...(lu.items as T[]));
      page = typeof lu?.nextPageToken === "string" && lu.nextPageToken ? lu.nextPageToken : null;
      if (!page) break;
    }
    return lignes.slice(0, max);
  };

  return {
    async calendrier(nom) {
      const cree = await api.appeler<{ id?: string }>("POST", "/calendars", { summary: nom, timeZone: FUSEAU });
      if (typeof cree?.id !== "string" || !cree.id) throw new ErreurDeFournisseur("requete", 200, "calendrier_sans_identifiant");
      return { id: cree.id, retrouve: false };
    },

    async existe(calendrier) {
      try {
        await api.appeler("GET", `${cheminCalendrier(calendrier)}?fields=id`);
        return true;
      } catch (err) {
        if (absent(err)) return false;
        throw err;
      }
    },

    marques(calendrier) {
      return surLeCalendrier(async () => {
        const evenements = await lister<{ id?: string; extendedProperties?: { private?: Record<string, unknown> } }>(
          calendrier,
          { maxResults: "250", fields: "items(id,extendedProperties/private),nextPageToken" },
          5000,
        );
        const marques: Array<{ id: string; uid: string }> = [];
        for (const e of evenements) {
          // ⚠️  Sans la propriété, l'événement n'est pas à nous : celui que la
          //     personne a ajouté à la main dans cet agenda. On ne le rend pas.
          const uid = e.extendedProperties?.private?.[MARQUE];
          if (typeof e.id === "string" && typeof uid === "string" && uid) marques.push({ id: compose(calendrier, e.id), uid });
        }
        return marques;
      });
    },

    trouver(calendrier, uid) {
      return surLeCalendrier(async () => {
        const trouves = await lister<{ id?: string }>(
          calendrier,
          { maxResults: "2", fields: "items(id),nextPageToken", privateExtendedProperty: `${MARQUE}=${uid}` },
          2,
        );
        const id = trouves[0]?.id;
        return typeof id === "string" && id ? compose(calendrier, id) : null;
      });
    },

    creer(calendrier, e, transaction) {
      return surLeCalendrier(async () => {
        const id = identifiantDEvenement(transaction);
        try {
          await api.appeler("POST", `${cheminCalendrier(calendrier)}/events`, { id, ...evenementGoogle(e) });
        } catch (err) {
          // Déjà créé sous ce numéro : la création précédente avait abouti. C'est
          // exactement ce que la reprise après coupure cherche à savoir.
          if (!(err instanceof ErreurDeFournisseur && err.nature === "conflit")) throw err;
        }
        return compose(calendrier, id);
      });
    },

    async modifier(id, e) {
      const ou = decompose(id);
      if (!ou) return false;
      try {
        // Un remplacement entier, pas une retouche : passer d'une journée à une
        // heure dite par retouche laisserait les deux formes de date côte à côte,
        // et Google refuserait l'événement.
        const rendu = await api.appeler<{ status?: string }>("PUT", cheminEvenement(ou.calendrier, ou.evenement), evenementGoogle(e));
        // Un événement supprimé reste « annulé » chez Google un temps : s'il se
        // laisse encore écrire, il n'est pas revenu pour autant.
        return rendu?.status !== "cancelled";
      } catch (err) {
        if (absent(err)) return false;
        throw err;
      }
    },

    async supprimer(id) {
      const ou = decompose(id);
      if (!ou) return;
      try {
        await api.appeler("DELETE", cheminEvenement(ou.calendrier, ou.evenement));
      } catch (err) {
        // Déjà parti (404, ou 410 « deleted ») : c'est le résultat voulu.
        if (absent(err)) return;
        throw err;
      }
    },

    async supprimerCalendrier(calendrier) {
      try {
        await api.appeler("DELETE", cheminCalendrier(calendrier));
      } catch (err) {
        if (absent(err)) return;
        throw err;
      }
    },

    async estVide(calendrier) {
      try {
        return (await lister(calendrier, { maxResults: "1", fields: "items(id),nextPageToken" }, 1)).length === 0;
      } catch (err) {
        if (absent(err)) return true;
        throw err;
      }
    },
  };
}
