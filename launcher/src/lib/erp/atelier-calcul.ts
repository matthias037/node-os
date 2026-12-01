import { CHAMP_MAINTENANCE } from "@/config/erp-champs";
import type { DonneesAtelier } from "@/lib/erp/gpao-api";
import { heuresDepuisMarche } from "@/lib/erp/marche";
import {
  chargeDesPostes,
  ordreDepuisDocument,
  placerOrdre,
  posteDepuisDocument,
  retardDe,
  syntheseAtelier,
  type ChargePoste,
  type OrdrePlanifie,
  type Placement,
  type Poste,
  type Retard,
} from "@/lib/erp/gpao";
import { ordonnancer, type Indisponibilite, type PlacementFini } from "@/lib/erp/ordonnancement";
import { echeances, etatDeMachine, indisponibilitesDeMaintenance, lireCarnet, panneEnCours, type EtatDeMachine } from "@/lib/erp/maintenance";

/**
 * L'atelier calculé une fois, pour le pilotage ET l'atelier en 3D (17/10/2026) :
 * les deux écrans doivent dire les mêmes dates, les mêmes retards, le même
 * état des machines. Pur : il reçoit ce que `chargerAtelier` a lu.
 */

export const SEMAINES_DE_PILOTAGE = 6;

export interface Ligne {
  ordre: OrdrePlanifie;
  placement: PlacementFini;
  retard: Retard;
  client: string;
}

export interface Calcul {
  postes: Poste[];
  parNom: Map<string, Poste>;
  ordres: OrdrePlanifie[];
  indisponibilites: Indisponibilite[];
  fini: Map<string, PlacementFini>;
  lignes: Ligne[];
  charge: ChargePoste[];
  infinis: Placement[];
  etats: Map<string, { etat: EtatDeMachine; depuis: string | null; aEntretenir: number }>;
  synthese: ReturnType<typeof syntheseAtelier>;
  goulot: { poste: string; taux: number; numero: number } | null;
}

export function calculerAtelier(donnees: DonneesAtelier, aujourdhui: string): Calcul {
  const postes = donnees.postes.map(posteDepuisDocument);
  const parNom = new Map(postes.map((p) => [p.nom, p]));
  const ordres = donnees.ordres.map((doc) => ordreDepuisDocument(doc, donnees.reglages.get(String(doc.bom_no ?? ""))));

  // La maintenance prend ses heures aux postes, et une panne arrête le sien.
  const carnets = donnees.postes.map((d) => {
    const carnet = lireCarnet(d[CHAMP_MAINTENANCE]);
    const depuis = new Map(carnet.taches.map((t) => [t.id, heuresDepuisMarche(donnees.marche, d.name, t.derniereFois)]));
    return { nom: d.name, statut: String(d.status ?? ""), carnet, heuresDepuis: depuis };
  });
  const indisponibilites = donnees.maison ? indisponibilitesDeMaintenance(carnets, aujourdhui, SEMAINES_DE_PILOTAGE * 7) : [];
  const etats = new Map(
    carnets.map((c) => {
      const ech = echeances(c.carnet.taches, c.heuresDepuis, aujourdhui);
      return [
        c.nom,
        {
          etat: etatDeMachine(c.statut, c.carnet, ech),
          depuis: panneEnCours(c.carnet)?.debut ?? null,
          aEntretenir: ech.filter((e) => e.etat === "en-retard").length,
        },
      ];
    }),
  );

  const fini = ordonnancer(ordres, parNom, { aujourdhui, indisponibilites });
  const infinis = ordres.map((o) => placerOrdre(o, parNom, aujourdhui));
  const lignes: Ligne[] = ordres.map((ordre, i) => {
    const placement = fini.get(ordre.nom) ?? { ...infinis[i], operations: [], goulot: null };
    return { ordre, placement, retard: retardDe(ordre, placement, aujourdhui), client: donnees.clients.get(ordre.commande) ?? "" };
  });
  lignes.sort((a, b) => a.placement.debut.localeCompare(b.placement.debut) || a.ordre.nom.localeCompare(b.ordre.nom));
  const charge = chargeDesPostes(infinis, postes, aujourdhui, SEMAINES_DE_PILOTAGE);
  let goulot: Calcul["goulot"] = null;
  for (const c of charge) {
    for (const s of c.semaines.slice(0, 2)) {
      if (s.capacite > 0 && s.taux > (goulot?.taux ?? 0)) goulot = { poste: c.poste, taux: s.taux, numero: s.numero };
    }
  }
  return { postes, parNom, ordres, indisponibilites, fini, lignes, charge, infinis, etats, synthese: syntheseAtelier(lignes, charge), goulot };
}

