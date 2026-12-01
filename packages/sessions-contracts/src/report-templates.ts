import { z } from "zod";

// Template 1: Réunion Report Schema
export const ReunionReportSchema = z.object({
  titre: z.string(),
  resume_executif: z.string().describe("5 lignes max"),
  participants: z.array(
    z.object({
      nom: z.string(),
      role: z.string().nullable(),
      temps_de_parole_pct: z.number(),
    })
  ),
  ordre_du_jour_traite: z.array(z.string()),
  points_cles: z.array(
    z.object({
      sujet: z.string(),
      synthese: z.string(),
      timestamps: z.array(z.number()),
    })
  ),
  decisions: z.array(
    z.object({
      decision: z.string(),
      porteur: z.string().nullable(),
      timestamp: z.number(),
    })
  ),
  actions: z.array(
    z.object({
      intitule: z.string(),
      responsable: z.string().nullable(),
      echeance: z.string().nullable(),
      priorite: z.enum(["haute", "moyenne", "basse"]),
      timestamp: z.number(),
    })
  ),
  points_en_suspens: z.array(z.string()),
  prochaine_etape: z.string().nullable(),
  risques_signales: z.array(z.string()),
});

export type ReunionReportJSON = z.infer<typeof ReunionReportSchema>;

// Template 2: Entretien Report Schema
export const EntretienReportSchema = z.object({
  sous_type: z.enum(["commercial", "recrutement", "annuel"]),
  interlocuteur: z.object({
    nom: z.string(),
    fonction: z.string().nullable(),
    societe: z.string().nullable(),
  }),
  contexte: z.string(),
  besoins_exprimes: z.array(
    z.object({
      besoin: z.string(),
      verbatim: z.string(),
      timestamp: z.number(),
    })
  ),
  objections: z.array(
    z.object({
      objection: z.string(),
      reponse_apportee: z.string().nullable(),
      traitee: z.boolean(),
    })
  ),
  budget_evoque: z.string().nullable(),
  decideurs_identifies: z.array(z.string()),
  echeance_projet: z.string().nullable(),
  signaux_positifs: z.array(z.string()),
  signaux_negatifs: z.array(z.string()),
  score_qualification: z.object({
    valeur: z.number().min(0).max(100),
    sur: z.literal(100),
    justification: z.string(),
  }),
  engagements_pris: z.array(
    z.object({
      par: z.string(),
      quoi: z.string(),
      quand: z.string().nullable(),
    })
  ),
  recommandation: z.string(),
  prochaine_action_conseillee: z.string(),

  // Specialized optional sections for Recrutement & Annuel
  competences_evaluees: z.array(z.string()).optional(),
  points_de_vigilance: z.array(z.string()).optional(),
  avis_recrutement: z.enum(["favorable", "reserve", "defavorable"]).optional(),

  objectifs_precedents: z.array(z.string()).optional(),
  realisations: z.array(z.string()).optional(),
  objectifs_suivants: z.array(z.string()).optional(),
  besoins_formation: z.array(z.string()).optional(),
  souhaits_evolution: z.array(z.string()).optional(),
});

export type EntretienReportJSON = z.infer<typeof EntretienReportSchema>;

// Template 3: Audit Report Schema
export const AuditReportSchema = z.object({
  perimetre: z.string(),
  referentiel: z.string().nullable(),
  audite: z.object({
    entite: z.string(),
    interlocuteurs: z.array(z.string()),
  }),
  constats: z.array(
    z.object({
      reference: z.string(),
      constat: z.string(),
      preuve: z.string(),
      timestamp: z.number(),
      conformite: z.enum(["conforme", "non_conforme", "observation"]),
    })
  ),
  non_conformites: z.array(
    z.object({
      reference: z.string(),
      description: z.string(),
      gravite: z.enum(["majeure", "mineure"]),
      exigence_concernee: z.string().nullable(),
      action_corrective_proposee: z.string().nullable(),
      delai_propose: z.string().nullable(),
    })
  ),
  points_forts: z.array(z.string()),
  pistes_amelioration: z.array(z.string()),
  conclusion: z.string(),
  avis_global: z.enum(["favorable", "favorable_sous_reserve", "defavorable"]),
});

export type AuditReportJSON = z.infer<typeof AuditReportSchema>;

export interface AnalysisTemplate {
  id: string;
  orgId: string;
  nom: string;
  type: "reunion" | "entretien" | "audit";
  promptSysteme: string;
  schemaJson: object;
  sections: string[];
  actif: boolean;
  createdAt: string;
}
