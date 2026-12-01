import {
  AUDIENCES,
  DELAI_JOURS_MAX,
  ETAPES_MAX,
  FENETRE_DEFAUT,
  PLAFOND_JOUR_DEFAUT,
  PLAFOND_JOUR_MAX,
  audienceParCle,
  type AudienceCle,
} from "@/config/growth";
import { champsInconnus } from "@/lib/growth/fusion";
import type { Audience, Etape, Regles } from "@/lib/growth/types";

/**
 * Ce qu'une séquence accepte — vérifié à l'ENREGISTREMENT, devant la personne.
 *
 * ⚠️  Comme pour Autopilot : une séquence aux réglages mauvais échouerait à
 *     chaque passe pendant des semaines, et le client ne le verrait qu'en
 *     ouvrant le journal. Un refus immédiat coûte moins.
 *
 * Sans `server-only` : le formulaire s'en sert avant d'envoyer.
 */

export class SequenceInvalideError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SequenceInvalideError";
  }
}

const entier = (v: unknown, defaut: number, min: number, max: number): number => {
  const n = Number.parseInt(String(v ?? "").trim(), 10);
  if (!Number.isFinite(n)) return defaut;
  return Math.min(max, Math.max(min, n));
};

export function normaliserAudience(brut: unknown): Audience {
  const b = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const type = String(b.type ?? "");
  if (!audienceParCle(type)) {
    throw new SequenceInvalideError("Choisissez une audience dans la liste.");
  }
  const statuts = Array.isArray(b.statuts)
    ? b.statuts.map((s) => String(s).trim()).filter(Boolean).slice(0, 12)
    : [];
  const a: Audience = { type: type as AudienceCle };
  if (statuts.length) a.statuts = statuts;
  if (type === "crm_pistes") a.joursMax = entier(b.joursMax, 90, 1, 365);
  if (type === "crm_affaires") a.joursSansActivite = entier(b.joursSansActivite, 14, 1, 365);
  if (type === "erp_devis") a.joursSansActivite = entier(b.joursSansActivite, 7, 1, 180);
  if (type === "erp_clients_dormants") a.moisSansCommande = entier(b.moisSansCommande, 6, 1, 36);
  return a;
}

export function normaliserEtapes(brut: unknown, audience: Audience): Etape[] {
  if (!Array.isArray(brut) || brut.length === 0) {
    throw new SequenceInvalideError("Écrivez au moins un message.");
  }
  if (brut.length > ETAPES_MAX) {
    throw new SequenceInvalideError(`${ETAPES_MAX} messages au maximum : au-delà, c'est du harcèlement.`);
  }
  const connus = (audienceParCle(audience.type)?.champs ?? []).map((c) => c.cle);
  return brut.map((e, i) => {
    const x = (e && typeof e === "object" ? e : {}) as Record<string, unknown>;
    const objet = String(x.objet ?? "").trim().replace(/\s+/g, " ").slice(0, 150);
    const corps = String(x.corps ?? "").replace(/\r\n/g, "\n").trim().slice(0, 3000);
    if (!objet) throw new SequenceInvalideError(`Message ${i + 1} : l'objet est vide.`);
    if (corps.length < 20) throw new SequenceInvalideError(`Message ${i + 1} : le texte est trop court.`);
    const inconnus = champsInconnus(`${objet}\n${corps}`, connus);
    if (inconnus.length) {
      throw new SequenceInvalideError(
        `Message ${i + 1} : le champ {{${inconnus[0]}}} n'existe pas pour cette audience.`,
      );
    }
    const delaiJours = i === 0 ? 0 : entier(x.delaiJours, 3, 1, DELAI_JOURS_MAX);
    return { delaiJours, objet, corps };
  });
}

export function normaliserRegles(brut: unknown): Regles {
  const b = (brut && typeof brut === "object" ? brut : {}) as Record<string, unknown>;
  const fenetre = (b.fenetre && typeof b.fenetre === "object" ? b.fenetre : {}) as Record<string, unknown>;
  const debut = entier(fenetre.debut, FENETRE_DEFAUT.debut, 6, 20);
  const fin = entier(fenetre.fin, FENETRE_DEFAUT.fin, debut + 1, 22);
  return {
    arretSiReponse: b.arretSiReponse !== false,
    plafondJour: entier(b.plafondJour, PLAFOND_JOUR_DEFAUT, 1, PLAFOND_JOUR_MAX),
    fenetre: { debut, fin },
    joursOuvres: b.joursOuvres !== false,
  };
}

export function normaliserNom(brut: unknown): string {
  const nom = String(brut ?? "").trim().replace(/\s+/g, " ").slice(0, 160);
  if (nom.length < 3) throw new SequenceInvalideError("Donnez un nom à la séquence.");
  return nom;
}

export function normaliserBoite(brut: unknown): string | null {
  const id = String(brut ?? "").trim();
  if (!id) return null;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new SequenceInvalideError("Choisissez une boîte d'envoi dans la liste.");
  }
  return id;
}

/** Les audiences proposables selon le forfait : sans ERP, pas de devis. */
export function audiencesProposables(bases: { crm: boolean; erp: boolean }) {
  return AUDIENCES.filter((a) => bases[a.base]);
}
