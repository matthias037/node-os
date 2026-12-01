import "server-only";

import { CAPACITES, capaciteAccordee } from "@/config/microsoft365";
import type { AgendaDistant } from "@/lib/agenda/miroir";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";
import { liaisonOuverteA } from "@/lib/comptes-relies/ouverture";
import { agendaGoogle } from "@/lib/google-agenda/agenda-google";
import { clientGoogle } from "@/lib/google-agenda/api";
import { agendaAccorde as agendaGoogleAccorde } from "@/lib/google-agenda/oauth";
import { agendaOutlook } from "@/lib/microsoft365/agenda-outlook";
import { clientGraph } from "@/lib/microsoft365/graph";
import { getGoogleCredentials } from "@/lib/oauth/google";
import { microsoftOAuthConfigured } from "@/lib/oauth/microsoft";

/**
 * Ce que le miroir d'agenda doit savoir de chaque fournisseur : comment parler
 * à son agenda, si l'autorisation a été donnée, et quoi dire à la personne
 * quand le miroir s'arrête de lui-même.
 */

/** L'agenda d'un fournisseur, avec les deux gestes que seul le ménage emploie. */
export type AgendaComplet = AgendaDistant & {
  supprimerCalendrier(calendrier: string): Promise<void>;
  /** Absent : le fournisseur sait retrouver son calendrier par son nom, on le laisse donc en place. */
  estVide?: (calendrier: string) => Promise<boolean>;
};

export interface FournisseurDAgenda {
  /** La liaison est-elle proposée à cet espace ? Le réglage d'ouverture ET nos identifiants. */
  ouvert: (tenantId: string) => Promise<boolean>;
  /** L'agenda de la personne, pour ce jeton. */
  distant: (jeton: string) => AgendaComplet;
  /** Le compte relié a-t-il l'autorisation d'écrire dans l'agenda ? */
  agendaAccorde: (portees: readonly string[]) => boolean;
  /** Ce que la personne lit quand son miroir a été arrêté d'office. */
  motifs: { calendrier: string; boite: string; accord: string };
}

export const AGENDAS: Record<Fournisseur, FournisseurDAgenda> = {
  microsoft: {
    ouvert: async (tenantId) => microsoftOAuthConfigured() && liaisonOuverteA("microsoft", tenantId),
    distant: (jeton) => agendaOutlook(clientGraph(jeton)),
    agendaAccorde: (portees) => capaciteAccordee(portees, CAPACITES.find((c) => c.id === "agenda")!),
    motifs: {
      calendrier:
        "Le calendrier « NØDE OS » a été supprimé de votre Outlook : la mise à jour s'est arrêtée. Rallumez-la pour le recréer.",
      boite:
        "Ce compte Microsoft n'a pas de boîte Exchange Online (licence sans messagerie, ou boîte hébergée ailleurs) : il n'a donc pas d'agenda où écrire.",
      accord:
        "Microsoft refuse l'accès à l'agenda de ce compte : l'accord donné à NØDE OS ne le couvre pas, ou a été retiré. Faites-le approuver par l'administrateur de votre Microsoft 365, puis reliez de nouveau votre compte.",
    },
  },
  google: {
    ouvert: async (tenantId) => (await getGoogleCredentials()) !== null && liaisonOuverteA("google", tenantId),
    distant: (jeton) => agendaGoogle(clientGoogle(jeton)),
    agendaAccorde: agendaGoogleAccorde,
    motifs: {
      calendrier:
        "L'agenda « NØDE OS » a été supprimé de votre Google Agenda : la mise à jour s'est arrêtée. Rallumez-la pour le recréer.",
      // Un compte Google a toujours un agenda : ce motif ne sert pas, mais le type l'exige pour tous.
      boite: "Ce compte Google n'a pas d'agenda où écrire.",
      accord:
        "Google refuse l'accès à l'agenda de ce compte : l'autorisation n'a pas été donnée, ou a été retirée. Reliez de nouveau votre compte, en laissant cochée l'autorisation de l'agenda.",
    },
  },
};
