/**
 * La carte des pistes — ce qui se calcule sans écran : quelles pistes y
 * figurent, de quelle couleur, et combien n'y sont pas.
 *
 * ⚠️  Une piste absente de la carte doit se COMPTER. Une carte qui montre 312
 *     points sur 455 pistes sans le dire laisse croire que tout y est : les
 *     143 autres — sans adresse, ou que le service n'a pas su placer — sont
 *     dites, avec leur raison.
 */

import { CHAMP_ADRESSE, CHAMP_CODE_POSTAL, CHAMP_COULEUR, CHAMP_VILLE, teinteDe } from "@/config/crm-champs";
import { situable, type AdresseDePiste, type PositionDAdresse } from "@/lib/crm/position";

/** Une piste telle que la carte la lit chez Frappe. */
export type PisteDeCarte = { name: string } & Record<string, unknown>;

export const adresseDe = (piste: PisteDeCarte): AdresseDePiste => ({
  adresse: piste[CHAMP_ADRESSE],
  codePostal: piste[CHAMP_CODE_POSTAL],
  ville: piste[CHAMP_VILLE],
});

/**
 * La couleur d'un état sur la carte. Les états sont des documents chez Frappe :
 * l'entreprise peut en ajouter — un état inconnu d'ici reste visible, en gris.
 */
export const ETATS_SUR_CARTE = [
  { valeur: "New", libelle: "Nouvelle", teinte: "#3e63dd" },
  { valeur: "Contacted", libelle: "Contactée", teinte: "#f76b15" },
  { valeur: "Nurture", libelle: "À entretenir", teinte: "#e0a100" },
  { valeur: "Qualified", libelle: "Qualifiée", teinte: "#30a46c" },
  { valeur: "Converted", libelle: "Convertie", teinte: "#8e4ec6" },
  { valeur: "Unqualified", libelle: "Non qualifiée", teinte: "#98a2b3" },
  { valeur: "Junk", libelle: "Sans suite", teinte: "#667085" },
] as const;

export const TEINTE_NEUTRE = "#475467";
/** Une piste sans couleur, quand la carte est colorée par couleur. */
export const TEINTE_SANS_COULEUR = "#98a2b3";
export const SANS_COULEUR = "";

export function teinteDEtat(etat: unknown): string {
  return ETATS_SUR_CARTE.find((e) => e.valeur === etat)?.teinte ?? TEINTE_NEUTRE;
}

export type ModeDeCarte = "etat" | "couleur";

export interface PointDePiste {
  id: string;
  lat: number;
  lon: number;
  teinte: string;
  titre: string;
  /** « commune » : placée au centre de sa ville, faute d'adresse reconnue. */
  precision: "adresse" | "commune";
}

/** Le nom qu'on lit sur la carte : la personne, puis son entreprise. */
export function titreDePiste(piste: PisteDeCarte): string {
  const nom = String(piste.lead_name ?? "").trim();
  const entreprise = String(piste.organization ?? "").trim();
  if (nom && entreprise && nom !== entreprise) return `${nom} — ${entreprise}`;
  return nom || entreprise || piste.name;
}

/** La valeur de la piste dans le mode courant : son état, ou sa couleur (vide = aucune). */
export function valeurDeFiltre(piste: PisteDeCarte, mode: ModeDeCarte): string {
  if (mode === "etat") return String(piste.status ?? "");
  const couleur = piste[CHAMP_COULEUR];
  return teinteDe(couleur) ? String(couleur) : SANS_COULEUR;
}

/**
 * Les points à dessiner : les pistes situées, moins celles que le filtre masque.
 *
 * `positions` associe le nom d'une piste à ce que `/api/crm/positions` a rendu
 * pour son adresse.
 */
export function pointsDeCarte(
  pistes: readonly PisteDeCarte[],
  positions: ReadonlyMap<string, PositionDAdresse>,
  mode: ModeDeCarte,
  masques: ReadonlySet<string>,
): PointDePiste[] {
  const points: PointDePiste[] = [];
  for (const piste of pistes) {
    const position = positions.get(piste.name);
    if (!position || position.etat !== "trouvee") continue;
    const valeur = valeurDeFiltre(piste, mode);
    if (masques.has(valeur)) continue;
    points.push({
      id: piste.name,
      lat: position.lat,
      lon: position.lon,
      teinte: mode === "etat" ? teinteDEtat(valeur) : (teinteDe(valeur) ?? TEINTE_SANS_COULEUR),
      titre: titreDePiste(piste),
      precision: position.precision,
    });
  }
  return points;
}

export interface ResumeDeCarte {
  /** Toutes les pistes lues. */
  pistes: number;
  /** Celles qui ont un point. */
  situees: number;
  /** Dont celles posées au centre de leur commune. */
  aLaCommune: number;
  /** Sans ville ni code postal : rien à chercher. */
  sansAdresse: number;
  /** Une adresse, et rien de sûr rendu par le service. */
  introuvables: number;
  /** Pas encore demandées. */
  enAttente: number;
}

/** Le compte de TOUTES les pistes, filtre ou pas : ce que la carte montre, et ce qu'elle ne montre pas. */
export function resumeDeCarte(pistes: readonly PisteDeCarte[], positions: ReadonlyMap<string, PositionDAdresse>): ResumeDeCarte {
  const r: ResumeDeCarte = { pistes: pistes.length, situees: 0, aLaCommune: 0, sansAdresse: 0, introuvables: 0, enAttente: 0 };
  for (const piste of pistes) {
    if (!situable(adresseDe(piste))) {
      r.sansAdresse += 1;
      continue;
    }
    const position = positions.get(piste.name);
    if (!position || position.etat === "reportee") r.enAttente += 1;
    else if (position.etat === "introuvable") r.introuvables += 1;
    else {
      r.situees += 1;
      if (position.precision === "commune") r.aLaCommune += 1;
    }
  }
  return r;
}

/**
 * La légende : chaque valeur présente parmi les pistes SITUÉES, avec son nombre.
 *
 * En mode « état », dans l'ordre du processus, puis les états ajoutés par
 * l'entreprise ; en mode « couleur », les six couleurs puis « sans couleur ».
 * Une valeur que personne ne porte n'encombre pas la légende.
 */
export function legendeDeCarte(
  pistes: readonly PisteDeCarte[],
  positions: ReadonlyMap<string, PositionDAdresse>,
  mode: ModeDeCarte,
  couleurs: readonly { valeur: string; libelle: string; teinte: string }[],
): { valeur: string; libelle: string; teinte: string; nombre: number }[] {
  const nombres = new Map<string, number>();
  for (const piste of pistes) {
    if (positions.get(piste.name)?.etat !== "trouvee") continue;
    const v = valeurDeFiltre(piste, mode);
    nombres.set(v, (nombres.get(v) ?? 0) + 1);
  }
  const connues =
    mode === "etat"
      ? ETATS_SUR_CARTE.map((e) => ({ valeur: e.valeur as string, libelle: e.libelle as string, teinte: e.teinte as string }))
      : [...couleurs, { valeur: SANS_COULEUR, libelle: "Sans couleur", teinte: TEINTE_SANS_COULEUR }];
  const sortie = connues.filter((c) => nombres.has(c.valeur)).map((c) => ({ ...c, nombre: nombres.get(c.valeur) ?? 0 }));
  for (const [valeur, nombre] of nombres) {
    if (!connues.some((c) => c.valeur === valeur)) sortie.push({ valeur, libelle: valeur || "Sans état", teinte: TEINTE_NEUTRE, nombre });
  }
  return sortie;
}
