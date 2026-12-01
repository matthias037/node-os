import "server-only";

import { withAdminRead } from "@/lib/db/admin";
import { LIBELLES_CHEMINS } from "@/lib/audience/chemins";
import { completerJours, jourISO, listeJours, type PointSerie } from "@/lib/admin/jours";
import { visiteursDeLaPeriode, type VisiteursDeLaPeriode } from "@/lib/audience/passages";

/**
 * Fréquentation des pages publiques, pour l'espace d'exploitation.
 *
 * ── Ce que ces chiffres valent, et ce qu'ils ne valent pas ──────────────────
 *
 * Ils comptent TOUS les visiteurs, y compris ceux qui refusent les cookies.
 * C'est leur principal mérite face à Google Analytics, qui ne voit que les
 * consentants et sous-évalue donc l'audience d'une part inconnue.
 *
 * En revanche ils ne disent rien de l'ORIGINE du trafic : ni moteur de
 * recherche, ni réseau social, ni campagne. Pour cela, l'interface de Google
 * reste l'outil.
 *
 * ── Par jour, sans trou (16/09/2026) ────────────────────────────────────────
 *
 * La série couvre CHAQUE jour de la fenêtre, à zéro quand personne n'est
 * venu : une courbe qui saute les jours vides paraît continue à tort, et la
 * moyenne se calcule sur les jours réellement écoulés depuis la première
 * mesure — pas sur les seuls jours où quelqu'un est venu.
 */

export const FENETRES_AUDIENCE = [7, 30, 90, 365] as const;
export type FenetreAudience = (typeof FENETRES_AUDIENCE)[number];

export interface LignePage {
  chemin: string;
  libelle: string;
  vues: number;
  visitesEntrantes: number;
}

export interface PointJour {
  jour: string;
  vues: number;
  visites: number;
}

export interface PointJourPage {
  jour: string;
  chemin: string;
  libelle: string;
  vues: number;
  entrees: number;
}

export interface Audience {
  jours: number;
  /** Somme des visites sur la période. */
  visites: number;
  vues: number;
  /** La même fenêtre juste avant, pour dire si ça monte ou si ça descend. */
  precedent: { visites: number; vues: number } | null;
  /** Visites du jour le plus fréquenté, pour situer un pic. */
  meilleurJour: PointJour | null;
  /** Moyenne de visites par jour, arrondie, sur les jours réellement mesurés. */
  moyenneJour: number;
  /** Un point par jour de la fenêtre, jours vides compris. */
  parJour: PointJour[];
  /** Le détail par page ET par jour, pour la ligne « entrée principale ». */
  parJourPage: PointJourPage[];
  parPage: LignePage[];
  /** Le premier jour jamais compté ; `null` tant que rien n'a été vu. */
  depuis: string | null;
  /** Le jour d'aujourd'hui, en cours : à lire comme partiel. */
  aujourdhui: string;
  /** Vrai tant qu'aucune visite n'a été enregistrée. */
  vide: boolean;
  /**
   * Visiteurs différents et visiteurs qui reviennent (migration 102), avec le
   * premier jour mesuré : avant lui, tout le monde paraît « nouveau ». `null`
   * tant que la migration n'est pas passée.
   */
  visiteurs: (VisiteursDeLaPeriode & { depuis: string | null }) | null;
}

export async function chargerAudience(jours: number): Promise<Audience> {
  return withAdminRead(async (tx) => {
    const n = (v: string | null | undefined) => Number(v ?? 0) || 0;

    const { rows: parPageRows } = await tx.query<{
      chemin: string;
      vues: string;
      visites_entrantes: string;
    }>(
      `SELECT chemin,
              sum(vues)::bigint              AS vues,
              sum(visites_entrantes)::bigint AS visites_entrantes
         FROM audience_publique
        WHERE jour > current_date - $1::int
        GROUP BY chemin
        ORDER BY sum(vues) DESC`,
      [jours],
    );

    const { rows: parJourPageRows } = await tx.query<{
      jour: string;
      chemin: string;
      vues: string;
      visites_entrantes: string;
    }>(
      `SELECT jour::text AS jour, chemin, vues::text AS vues,
              visites_entrantes::text AS visites_entrantes
         FROM audience_publique
        WHERE jour > current_date - $1::int
        ORDER BY jour, vues DESC`,
      [jours],
    );

    // La fenêtre juste avant, de même longueur : c'est la seule comparaison
    // honnête — « ce mois contre le mois d'avant », pas « contre la moyenne ».
    const { rows: precedentRows } = await tx.query<{ vues: string; visites: string; lignes: string }>(
      `SELECT coalesce(sum(vues), 0)::bigint              AS vues,
              coalesce(sum(visites_entrantes), 0)::bigint AS visites,
              count(*)::bigint                            AS lignes
         FROM audience_publique
        WHERE jour > current_date - ($1::int * 2)
          AND jour <= current_date - $1::int`,
      [jours],
    );

    // ── Visiteurs différents et visiteurs qui reviennent (migration 102) ────
    //
    // ⚠️  Lu seulement si la table existe : livrer le code avant la migration
    //     ne doit pas faire tomber toute la page Audience avec elle.
    const { rows: tableVisiteurs } = await tx.query<{ existe: boolean }>(
      "SELECT to_regclass('public.audience_visiteurs') IS NOT NULL AS existe",
    );
    let visiteurs: Audience["visiteurs"] = null;
    if (tableVisiteurs[0]?.existe) {
      const { rows } = await tx.query<{ jour: string; rang: number; ecart: number; visites: string }>(
        `SELECT jour::text AS jour, rang, ecart, visites::text AS visites
           FROM audience_visiteurs
          WHERE jour > current_date - $1::int`,
        [jours],
      );
      const { rows: premier } = await tx.query<{ premier: string | null; aujourdhui: string }>(
        "SELECT min(jour)::text AS premier, current_date::text AS aujourdhui FROM audience_visiteurs",
      );
      const debut = listeJours(jours, premier[0]?.aujourdhui ?? jourISO(new Date()))[0];
      visiteurs = {
        ...visiteursDeLaPeriode(
          rows.map((r) => ({ jour: r.jour, rang: Number(r.rang), ecart: Number(r.ecart), visites: n(r.visites) })),
          debut,
        ),
        depuis: premier[0]?.premier ?? null,
      };
    }

    const { rows: bornes } = await tx.query<{ premier: string | null; aujourdhui: string }>(
      `SELECT min(jour)::text AS premier, current_date::text AS aujourdhui FROM audience_publique`,
    );
    const depuis = bornes[0]?.premier ?? null;
    const aujourdhui = bornes[0]?.aujourdhui ?? jourISO(new Date());

    const parJourPage: PointJourPage[] = parJourPageRows.map((r) => ({
      jour: r.jour,
      chemin: r.chemin,
      libelle: LIBELLES_CHEMINS[r.chemin] ?? r.chemin,
      vues: n(r.vues),
      entrees: n(r.visites_entrantes),
    }));

    // Sommes par jour, puis chaque jour de la fenêtre — à zéro s'il le faut.
    const sommes = new Map<string, PointSerie>();
    for (const p of parJourPage) {
      const s = sommes.get(p.jour) ?? { jour: p.jour, valeur: 0, secondaire: 0 };
      s.valeur += p.entrees;
      s.secondaire = (s.secondaire ?? 0) + p.vues;
      sommes.set(p.jour, s);
    }
    const complets = completerJours([...sommes.values()], jours, aujourdhui);
    const parJour: PointJour[] = complets.map((p) => ({
      jour: p.jour,
      visites: p.valeur,
      vues: p.secondaire ?? 0,
    }));

    const parPage: LignePage[] = parPageRows.map((r) => ({
      chemin: r.chemin,
      // Le libellé vient d'une table connue : un chemin inconnu s'affiche tel
      // quel plutôt que d'être masqué — c'est le signe qu'une page a été
      // ajoutée à la liste sans son libellé.
      libelle: LIBELLES_CHEMINS[r.chemin] ?? r.chemin,
      vues: n(r.vues),
      visitesEntrantes: n(r.visites_entrantes),
    }));

    const visites = parJour.reduce((s, p) => s + p.visites, 0);
    const vues = parJour.reduce((s, p) => s + p.vues, 0);

    // Le meilleur jour se juge sur les VISITES, pas sur les vues : une page
    // rechargée cent fois ne fait pas une journée exceptionnelle.
    const meilleurJour =
      visites > 0 ? parJour.reduce((a, b) => (b.visites > a.visites ? b : a)) : null;

    // Les jours réellement écoulés depuis la première mesure, bornés à la
    // fenêtre : ni la fenêtre entière (trop basse sur un historique court), ni
    // les seuls jours fréquentés (trop haute, et flatteuse).
    const joursMesures = depuis
      ? Math.min(jours, parJour.filter((p) => p.jour >= depuis).length)
      : 0;

    return {
      jours,
      visites,
      vues,
      precedent:
        n(precedentRows[0]?.lignes) > 0
          ? { visites: n(precedentRows[0]?.visites), vues: n(precedentRows[0]?.vues) }
          : null,
      meilleurJour,
      moyenneJour: joursMesures > 0 ? Math.round(visites / joursMesures) : 0,
      parJour,
      parJourPage,
      parPage,
      depuis,
      aujourdhui,
      vide: depuis === null,
      visiteurs,
    };
  });
}
