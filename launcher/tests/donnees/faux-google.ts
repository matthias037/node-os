import type { ReponseBrute, Transport } from "@/lib/google-agenda/api";

/**
 * Un faux Google Agenda, en mémoire : les agendas et les événements d'UN
 * compte, derrière les mêmes adresses que le vrai.
 *
 * ⚠️  CE N'EST PAS UNE PREUVE QUE LE VRAI RÉPOND AINSI. Il dit ce que nous avons
 *     compris de la documentation de Google (relevée le 07/10/2026), et sert à
 *     éprouver NOTRE logique. Ce que le vrai fait se constate sur un vrai
 *     compte, par l'essai technique de l'écran des connecteurs.
 *
 * Les formes des refus, elles, sont les vraies : relevées sur le service le
 * même jour, avec un jeton inventé.
 */

export interface EvenementFaux {
  id: string;
  calendrier: string;
  corps: Record<string, unknown>;
  /** Supprimé : Google le garde un temps, « annulé », et son identifiant reste pris. */
  annule: boolean;
}

export interface FauxGoogle {
  transport: Transport;
  calendriers: Map<string, { summary: string }>;
  evenements: Map<string, EvenementFaux>;
  /** Chaque appel reçu, dans l'ordre : « POST /calendars ». */
  journal: string[];
  /** La prochaine réponse est celle-ci, quoi qu'on demande. S'empile. */
  forcer: (reponse: ReponseBrute, si?: (appel: string) => boolean) => void;
  /** Les événements encore visibles (non annulés), par leur marque. */
  marques: () => string[];
}

const refus = (statut: number, raison: string, message: string, etat = "INVALID_ARGUMENT"): ReponseBrute => ({
  statut,
  corps: { error: { code: statut, message, errors: [{ message, domain: "global", reason: raison }], status: etat } },
  attendreS: null,
});

/** La réponse RÉELLE de Google à un jeton qu'il ne reconnaît pas (relevée le 07/10/2026). */
export const JETON_REFUSE = refus(401, "authError", "Invalid Credentials", "UNAUTHENTICATED");
export const INTROUVABLE = refus(404, "notFound", "Not Found", "NOT_FOUND");
export const DEJA_SUPPRIME = refus(410, "deleted", "Resource has been deleted", "GONE");
export const TROP_VITE = refus(403, "rateLimitExceeded", "Rate Limit Exceeded", "PERMISSION_DENIED");
export const PORTEE_INSUFFISANTE = refus(403, "insufficientPermissions", "Request had insufficient authentication scopes.", "PERMISSION_DENIED");
/** L'API n'est pas activée pour notre application, dans la console de Google. */
export const API_NON_ACTIVEE = refus(403, "accessNotConfigured", "Google Calendar API has not been used in project 123 before or it is disabled.", "PERMISSION_DENIED");

export function fauxGoogle(o: { jeton?: string; pageDe?: number } = {}): FauxGoogle {
  const jeton = o.jeton ?? "jeton-valide";
  const pageDe = o.pageDe ?? 250;
  const calendriers = new Map<string, { summary: string }>();
  const evenements = new Map<string, EvenementFaux>();
  const journal: string[] = [];
  const forces: Array<{ reponse: ReponseBrute; si?: (appel: string) => boolean }> = [];
  let compteur = 0;
  const cle = (calendrier: string, id: string) => `${calendrier} ${id}`;
  const marqueDe = (e: EvenementFaux): string | null => {
    const prive = (e.corps.extendedProperties as { private?: Record<string, string> } | undefined)?.private ?? {};
    return Object.values(prive)[0] ?? null;
  };

  /** Une journée entière porte deux dates ; une heure dite, deux instants. Jamais un mélange. */
  const datesValides = (c: Record<string, unknown>): boolean => {
    const d = c.start as Record<string, unknown> | undefined;
    const f = c.end as Record<string, unknown> | undefined;
    if (!d || !f) return false;
    const jour = (x: Record<string, unknown>) => typeof x.date === "string" && x.dateTime === undefined;
    const heure = (x: Record<string, unknown>) => typeof x.dateTime === "string" && x.date === undefined;
    return (jour(d) && jour(f) && String(d.date) < String(f.date)) || (heure(d) && heure(f));
  };

  const transport: Transport = async ({ methode, adresse, enTetes, corps }) => {
    const url = new URL(adresse);
    const chemin = decodeURIComponent(url.pathname.replace(/^\/calendar\/v3/, ""));
    const appel = `${methode} ${chemin}`;
    journal.push(appel);

    const force = forces.findIndex((f) => !f.si || f.si(appel));
    if (force >= 0) return forces.splice(force, 1)[0].reponse;

    if (enTetes.Authorization !== `Bearer ${jeton}`) return JETON_REFUSE;
    const lu = corps ? (JSON.parse(corps) as Record<string, unknown>) : {};
    const ok = (statut: number, c: unknown): ReponseBrute => ({ statut, corps: c, attendreS: null });

    if (chemin === "/calendars" && methode === "POST") {
      // Google accepte autant d'agendas du même nom qu'on lui en demande.
      const id = `cal${++compteur}@group.calendar.google.com`;
      calendriers.set(id, { summary: String(lu.summary ?? "") });
      return ok(200, { id, summary: lu.summary });
    }

    const unCalendrier = /^\/calendars\/([^/]+)$/.exec(chemin);
    if (unCalendrier) {
      if (!calendriers.has(unCalendrier[1])) return INTROUVABLE;
      if (methode === "GET") return ok(200, { id: unCalendrier[1] });
      if (methode === "DELETE") {
        calendriers.delete(unCalendrier[1]);
        for (const [k, e] of evenements) if (e.calendrier === unCalendrier[1]) evenements.delete(k);
        return ok(204, null);
      }
    }

    const liste = /^\/calendars\/([^/]+)\/events$/.exec(chemin);
    if (liste) {
      const calendrier = liste[1];
      if (!calendriers.has(calendrier)) return INTROUVABLE;

      if (methode === "POST") {
        const id = String(lu.id ?? "");
        // Les seuls caractères que Google admet dans un identifiant d'événement.
        if (!/^[a-v0-9]{5,1024}$/.test(id)) return refus(400, "invalid", "Invalid resource id value.");
        if (!datesValides(lu)) return refus(400, "invalid", "Invalid start or end time.");
        // Pris — même par un événement supprimé depuis : Google ne rend pas un identifiant.
        if (evenements.has(cle(calendrier, id))) return refus(409, "duplicate", "The requested identifier already exists.", "ALREADY_EXISTS");
        evenements.set(cle(calendrier, id), { id, calendrier, corps: lu, annule: false });
        return ok(200, { ...lu, status: "confirmed" });
      }

      if (methode === "GET") {
        // Par défaut, Google tait ce qui a été supprimé ; `showDeleted=true` le rend, marqué « cancelled ».
        const avecSupprimes = url.searchParams.get("showDeleted") === "true";
        let tous = [...evenements.values()].filter((e) => e.calendrier === calendrier && (avecSupprimes || !e.annule));
        const filtre = url.searchParams.get("privateExtendedProperty");
        if (filtre) {
          const coupe = filtre.indexOf("=");
          const [nom, valeur] = [filtre.slice(0, coupe), filtre.slice(coupe + 1)];
          tous = tous.filter(
            (e) => (e.corps.extendedProperties as { private?: Record<string, string> } | undefined)?.private?.[nom] === valeur,
          );
        }
        const saut = Number(url.searchParams.get("pageToken") ?? 0);
        const haut = Math.min(Number(url.searchParams.get("maxResults") ?? pageDe), pageDe);
        const items = tous.slice(saut, saut + haut).map((e) => ({ id: e.id, extendedProperties: e.corps.extendedProperties }));
        return ok(200, saut + haut < tous.length ? { items, nextPageToken: String(saut + haut) } : { items });
      }
    }

    const un = /^\/calendars\/([^/]+)\/events\/([^/]+)$/.exec(chemin);
    if (un) {
      if (!calendriers.has(un[1])) return INTROUVABLE;
      const e = evenements.get(cle(un[1], un[2]));
      if (!e) return INTROUVABLE;
      if (methode === "PUT") {
        if (!datesValides(lu)) return refus(400, "invalid", "Invalid start or end time.");
        // Un remplacement entier : rien ne survit de l'ancien contenu.
        e.corps = lu;
        // Un événement supprimé se laisse encore écrire, et reste « annulé ».
        return ok(200, { id: e.id, ...lu, status: e.annule ? "cancelled" : "confirmed" });
      }
      if (methode === "DELETE") {
        if (e.annule) return DEJA_SUPPRIME;
        e.annule = true;
        return ok(204, null);
      }
    }

    return refus(400, "invalid", `Appel non prévu par cet essai : ${appel}`);
  };

  return {
    transport,
    calendriers,
    evenements,
    journal,
    forcer: (reponse, si) => void forces.push({ reponse, si }),
    marques: () =>
      [...evenements.values()]
        .filter((e) => !e.annule)
        .map((e) => marqueDe(e) ?? "(sans marque)")
        .sort(),
  };
}
