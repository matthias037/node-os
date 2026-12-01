import type { Annonce } from "@/lib/marches/annonce";
import { plat } from "@/lib/marches/metiers";
import { DESCRIPTEURS, REGIONS, libelleDuDescripteur, nomDuDepartement } from "@/lib/marches/referentiel";

/**
 * Ce que l'écran des marchés publics ÉCRIT : les échéances, la zone, la note
 * laissée sur l'affaire. Sorti du composant pour être essayé sans navigateur.
 *
 * ⚠️  PUR.
 */

export type Ton = "ok" | "warn" | "danger" | "neutral";

/** L'échéance en un mot, et sa couleur : rouge quand il reste moins d'une semaine pour monter un dossier. */
export function echeance(jours: number | null): { texte: string; ton: Ton } {
  if (jours === null) return { texte: "Sans date", ton: "neutral" };
  if (jours < 0) return { texte: "Clos", ton: "neutral" };
  if (jours === 0) return { texte: "Aujourd'hui", ton: "danger" };
  if (jours === 1) return { texte: "Demain", ton: "danger" };
  return { texte: `J-${jours}`, ton: jours <= 6 ? "danger" : jours <= 14 ? "warn" : "ok" };
}

// Un JOUR (« AAAA-MM-JJ ») n'a pas de fuseau : on le pose à midi en temps universel et on l'écrit en temps universel.
const JOUR_COURT = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", day: "numeric", month: "short" });
const JOUR_LONG = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
const HEURE = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });
const leJour = (jour: string | null): Date | null => (jour && /^\d{4}-\d{2}-\d{2}$/.test(jour) && !Number.isNaN(Date.parse(`${jour}T12:00:00Z`)) ? new Date(`${jour}T12:00:00Z`) : null);

/** « 13 nov. » — le jour limite sous l'échéance. Vide si le jour ne se lit pas. */
export function jourCourt(jour: string | null): string {
  const d = leJour(jour);
  return d ? JOUR_COURT.format(d) : "";
}

/** « 13 novembre 2026 ». */
export function jourLong(jour: string | null): string {
  const d = leJour(jour);
  return d ? JOUR_LONG.format(d) : "";
}

/**
 * L'échéance comme on l'écrit : « 13 novembre 2026 à 12:00 » quand l'heure est
 * sûre, « 13 novembre 2026 » sinon (`echeanceDe`, dans `annonce.ts`).
 */
export function echeanceEnClair(echeance: { jour: string | null; heure: string | null }): string {
  const jour = jourLong(echeance.jour);
  return jour && echeance.heure && /^\d{2}:\d{2}$/.test(echeance.heure) ? `${jour} à ${echeance.heure}` : jour;
}

export const heureDeLecture = (ms: number): string => HEURE.format(new Date(ms));

/** La catégorie du BOAMP, en trois mots. */
export function familleCourte(famille: string): string {
  const f = plat(famille);
  if (f.includes("<90") || f.includes("mapa")) return "Moins de 90 k€";
  if (f.includes("entre 90")) return "De 90 k€ aux seuils européens";
  if (f.includes("europeen")) return "Marché européen";
  return famille;
}

/* ───────────── Ce qu'un avis est devenu, et ce qui est nouveau ───────────── */

/** Une marque sur une annonce : un mot et sa couleur (celles de `Pastille`). */
export interface Marque {
  texte: string;
  ton: "attention" | "info" | "neutre";
}

/**
 * Ce qui est arrivé à un avis depuis sa parution, en marques courtes — la plus
 * grave d'abord. Vide pour un avis que rien n'a suivi.
 *
 * ⚠️  « Repoussé » ou « Avancé » ne se dit que si la date affichée est bien la
 *     nouvelle (`ancienJour` connu) : le mot dit le sens, la marque dit le jour
 *     d'avant. Un rectificatif dont la date ne se lit pas dit seulement « Avis
 *     rectifié » : l'échéance à côté est alors celle de l'avis d'origine, et
 *     c'est sur l'avis qu'il faut la vérifier.
 *
 * ⚠️  Courtes : sur un téléphone, une marque tient sur 200 points. « Date limite
 *     rectifiée · avant : 30 oct. » y perdait justement le jour.
 */
export function marquesDeLAnnonce(annonce: Pick<Annonce, "rectificatif" | "evolution" | "jourLimite">): Marque[] {
  const e = annonce.evolution;
  const marques: Marque[] = [];
  if (e?.annule) marques.push({ texte: "Avis annulé", ton: "attention" });
  if (e?.resultat) marques.push({ texte: "Résultat publié", ton: "neutre" });
  if (e?.relance) marques.push({ texte: "Nouvel avis paru", ton: "info" });
  if (e?.rectifie && e.ancienJour && annonce.jourLimite) {
    marques.push({ texte: `${annonce.jourLimite > e.ancienJour ? "Repoussé" : "Avancé"} · avant : ${jourCourt(e.ancienJour)}`, ton: "attention" });
  } else if (e?.rectifie || annonce.rectificatif) marques.push({ texte: "Avis rectifié", ton: "attention" });
  return marques;
}

/** Une ligne du bandeau « ce qui a changé » d'un dossier : la phrase, et où aller lire l'avis qui le dit. */
export interface LigneDEvolution {
  cle: "annule" | "rectifie" | "resultat" | "relance";
  texte: string;
  lien: { href: string; libelle: string; /** Vrai : un dossier de NØDE OS ; faux : l'avis au BOAMP. */ interne: boolean };
}

/**
 * Ce qui est arrivé à un avis, phrase par phrase — la plus grave d'abord.
 * `echeance` : la date limite EN VIGUEUR, telle que le dossier l'affiche.
 *
 * ⚠️  Aucune phrase ne reprend le texte de l'acheteur : des dates, et un lien.
 */
export function lignesDeLEvolution(evolution: Annonce["evolution"], echeance: { jour: string | null; heure: string | null }): LigneDEvolution[] {
  if (!evolution) return [];
  const lignes: LigneDEvolution[] = [];
  const { annule, rectifie, resultat, relance, ancienJour } = evolution;
  if (annule) lignes.push({ cle: "annule", texte: `Avis annulé le ${jourLong(annule.le)}.`, lien: { href: annule.url, libelle: "Voir l'avis d'annulation", interne: false } });
  if (rectifie) {
    const texte =
      ancienJour && echeance.jour
        ? `Date limite rectifiée : ${echeanceEnClair(echeance)}, au lieu du ${jourLong(ancienJour)}.${echeance.heure ? "" : " L'heure exacte est sur l'avis."}`
        : `Avis rectifié le ${jourLong(rectifie.le)} : vérifiez ce qui change.`;
    // La consultation republiée a son propre dossier, à jour : on y mène, plutôt qu'au BOAMP.
    lignes.push({ cle: "rectifie", texte, lien: rectifie.complet ? { href: `/crm/marches/${encodeURIComponent(rectifie.id)}`, libelle: "Ouvrir la nouvelle version", interne: true } : { href: rectifie.url, libelle: "Voir l'avis rectificatif", interne: false } });
  }
  if (resultat) lignes.push({ cle: "resultat", texte: `Résultat publié le ${jourLong(resultat.le)}.`, lien: { href: resultat.url, libelle: "Voir le résultat", interne: false } });
  if (relance) {
    lignes.push({
      cle: "relance",
      texte: `Nouvel avis de cette consultation, paru le ${jourLong(relance.le)} après la date limite : elle a pu être rouverte.`,
      lien: { href: `/crm/marches/${encodeURIComponent(relance.id)}`, libelle: "Ouvrir ce nouvel avis", interne: true },
    });
  }
  return lignes;
}

const sansBlancs = (t: string): string => t.replace(/\s+/g, " ").trim();
const borne = (t: string, max: number): string => (t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, "")}…` : t);

// La liste du BOAMP finit parfois l'objet qu'elle coupe par des points de suspension : ils ne sont pas de l'acheteur.
const sansSuspension = (t: string): string => t.replace(/\s*(?:\.{3,}|…)\s*$/, "");
const pourComparer = (t: string): string => sansBlancs(t).toLowerCase();

/**
 * L'objet d'un avis, ENTIER quand on peut le lire.
 *
 * ── Le défaut que cette fonction ferme (13/10/2026) ─────────────────────────
 *
 * La liste du BOAMP coupe l'objet vers deux cents caractères, en plein mot et
 * sans le dire : « … ses processus d'état des li ». Le vrai modèle a complété
 * — « le suivi des liaisons » — quand l'avis, lu en entier, dit « états des
 * lieux sur l'espace portuaire ». Une explication fausse, montrée à toutes les
 * entreprises pendant des mois.
 *
 * L'avis lui-même porte son intitulé entier (`Dossier.intitule`). Quand il
 * COMMENCE par l'objet de la liste, c'est le même texte, non coupé : c'est lui
 * qui part au modèle, et que la page du marché affiche.
 *
 * ⚠️  Seulement s'il commence par lui. Un intitulé qui dit autre chose (un
 *     avis rectifié, une relance) ne remplace pas l'objet : on ne sait pas
 *     lequel des deux la liste a montré.
 *
 * ⚠️  Sans intitulé à lire, un objet coupé le reste. Son dernier mot — peut-être
 *     un morceau de mot — est alors ôté et remplacé par « […] » : le modèle ne
 *     peut pas compléter ce qu'il ne voit pas. On ne le sait coupé que si la
 *     liste l'a dit elle-même, par ses points de suspension.
 */
export function objetEntier(objet: string, intitule: string): string {
  const court = sansBlancs(objet);
  const entier = sansBlancs(intitule);
  const debut = pourComparer(sansSuspension(court));
  if (debut.length >= 20 && entier.length > debut.length && pourComparer(entier).startsWith(debut)) return borne(entier, 900);
  return sansSuspension(court) === court ? court : `${sansSuspension(court).replace(/\s+\S*$/, "")} […]`;
}

/**
 * Le lieu d'une carte de marché : ses départements qui sont dans la zone du profil — et, quand l'avis en nomme
 * d'autres, combien il en nomme en tout.
 *
 * ⚠️  Les départements d'un avis sont ceux où il est PUBLIÉ, pas l'adresse de l'acheteur. « Université de Strasbourg
 *     · Seine-Maritime » se lisait comme un marché en Seine-Maritime : c'est un avis publié dans sept départements,
 *     dont celui-là (relevé le 13/10/2026, dans un espace réglé sur la Normandie).
 */
export function lieuDeLaCarte(lieux: readonly string[], publies: number): string {
  if (lieux.length === 0) return "";
  const montres = lieux.slice(0, 2).join(", ") + (lieux.length > 2 ? "…" : "");
  return publies > lieux.length ? `${publies} départements, dont ${montres}` : montres;
}

/**
 * La zone du profil, comme on la dirait : « Normandie », « Calvados, Manche »,
 * « 12 départements », « France entière ».
 */
export function zoneEnClair(departements: readonly string[]): string {
  if (departements.length === 0) return "France entière";
  const choisis = new Set(departements);
  // Des régions entières, et rien d'autre : on les nomme.
  const regions = REGIONS.filter((r) => r.departements.every((d) => choisis.has(d.code)));
  const couverts = regions.reduce((n, r) => n + r.departements.length, 0);
  if (regions.length > 0 && regions.length <= 3 && couverts === choisis.size) return regions.map((r) => r.nom).join(", ");
  if (departements.length <= 3) return departements.map(nomDuDepartement).join(", ");
  return `${departements.length} départements`;
}

/** Les métiers du profil, nommés — les quatre premiers, puis « et N autres ». */
export function metiersEnClair(codes: readonly number[], montres = 4): string {
  if (codes.length === 0) return "Aucun métier";
  const noms = codes.slice(0, montres).map(libelleDuDescripteur);
  const reste = codes.length - noms.length;
  return reste > 0 ? `${noms.join(", ")} et ${reste} autre${reste > 1 ? "s" : ""}` : noms.join(", ");
}

/** Les descripteurs que propose la saisie : ceux qui commencent par le texte d'abord, puis ceux qui le contiennent. */
export function chercherDescripteurs(saisie: string, deja: readonly number[], combien = 8): Array<{ code: number; libelle: string }> {
  const q = plat(saisie).trim();
  if (q.length < 2) return [];
  const exclus = new Set(deja);
  const candidats = DESCRIPTEURS.filter(([code]) => !exclus.has(code)).map(([code, libelle]) => ({ code, libelle, p: plat(libelle) }));
  const debut = candidats.filter((c) => c.p.startsWith(q));
  const dedans = candidats.filter((c) => !c.p.startsWith(q) && c.p.includes(q));
  return [...debut, ...dedans].slice(0, combien).map(({ code, libelle }) => ({ code, libelle }));
}

const ENTITES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const echapper = (t: string): string => t.replace(/[&<>"']/g, (c) => ENTITES[c]);

/** Ce que l'affaire dit qu'il reste à faire : c'est le sous-titre de sa carte au tableau. */
export function prochaineEtape(annonce: Pick<Annonce, "jourLimite">): string {
  const jour = jourCourt(annonce.jourLimite);
  return jour ? `Répondre à l'appel d'offres avant le ${jour}` : "Répondre à l'appel d'offres";
}

/**
 * La note posée sur l'affaire quand on suit un marché : de quoi retrouver
 * l'avis, sans recopier son texte.
 *
 * ⚠️  Le contenu d'une note du CRM est du HTML. Tout ce qui vient de l'annonce
 *     est ÉCHAPPÉ, et le seul lien posé mène au site du BOAMP — l'adresse a
 *     déjà été refusée à la lecture si elle n'en venait pas (`lireAnnonce`).
 */
export function noteDeSuivi(annonce: Annonce): { titre: string; contenu: string } {
  const lignes = [
    `Objet : ${annonce.objet}`,
    `Acheteur : ${annonce.acheteur}`,
    // Sans heure sûre, on le DIT : une note qui se tait laisserait croire que le jour suffit.
    annonce.jourLimite ? `Date limite de réponse : ${echeanceEnClair({ jour: annonce.jourLimite, heure: annonce.heureLimite })}${annonce.heureLimite ? "" : " — l'heure exacte est sur l'avis officiel"}` : "",
    annonce.departements.length > 0 ? `Lieu : ${annonce.departements.map(nomDuDepartement).join(", ")}` : "",
    annonce.descripteurs.length > 0 ? `Métiers cités : ${annonce.descripteurs.map((d) => d.libelle).join(", ")}` : "",
  ].filter(Boolean);
  const lien = /^https:\/\/www\.boamp\.fr\//.test(annonce.url) ? `<p><a href="${echapper(annonce.url)}" target="_blank" rel="noopener noreferrer">Voir l'avis officiel au BOAMP</a></p>` : "";
  return {
    titre: `Marché public — avis n° ${annonce.id}`,
    contenu: lignes.map((l) => `<p>${echapper(l)}</p>`).join("") + lien,
  };
}
