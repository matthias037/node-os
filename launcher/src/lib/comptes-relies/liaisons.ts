import "server-only";

import { porteesPour } from "@/config/microsoft365";
import type { IdentiteReliee, Jetons } from "@/lib/comptes-relies/erreurs";
import type { FournisseurDeCompte, UsageDeLiaison } from "@/lib/comptes-relies/fournisseurs";
import * as google from "@/lib/google-agenda/oauth";
import * as microsoft from "@/lib/microsoft365/oauth";

/**
 * Le parcours de liaison, fournisseur par fournisseur : ce qu'on demande, où
 * l'on envoie la personne, comment on échange le code, et ce que veut dire un
 * retour sans code.
 *
 * Le reste — l'état, le témoin, la garde des jetons, le retour — est commun
 * (`etats.ts`, `depot.ts`, `retour.ts`).
 */
export type MotifDeRetour = "annule" | "accord_requis" | "indisponible" | "refuse";

export interface Liaison {
  /**
   * Tout ce qui part dans la demande : l'usage voulu, et ce que la personne
   * avait déjà accordé — pour qu'une nouvelle liaison ne le lui fasse pas perdre.
   */
  portees: (o?: { usage?: UsageDeLiaison; dejaAccordees?: readonly string[] }) => string[];
  /**
   * `portees` : celles que `portees()` a rendues, et que l'état de la liaison
   * garde. `usage` : pour un carnet de contacts, la demande est PONCTUELLE —
   * rien n'y est demandé qui permette de renouveler l'accès.
   */
  adresse: (o: {
    clientId: string;
    retour: string;
    etat: string;
    defi: string;
    indice?: string;
    portees: readonly string[];
    usage?: UsageDeLiaison;
    /** Microsoft seulement : un compte PERSONNEL (outlook.com), relié par son autre porte. */
    personnel?: boolean;
  }) => string;
  /** `ponctuel` : l'accès ne servira qu'une fois ; ne pas exiger de quoi le renouveler. */
  echanger: (o: {
    clientId: string;
    clientSecret: string;
    code: string;
    retour: string;
    verificateur: string;
    ponctuel?: boolean;
    /** Pour quoi la liaison a été demandée : ce qui doit avoir été accordé pour qu'elle vaille. */
    usage?: UsageDeLiaison;
    /** Microsoft seulement : la liaison est partie par la porte des comptes personnels. */
    personnel?: boolean;
  }) => Promise<{ jetons: Jetons; identite: IdentiteReliee }>;
  /** Pourquoi le parcours est revenu sans code, d'après les paramètres du retour. */
  motif: (q: URLSearchParams, personnel?: boolean) => MotifDeRetour;
  /** Révoque la liaison chez le fournisseur, quand il le permet. */
  revoquer?: (rafraichissement: string) => Promise<boolean>;
}

export const LIAISONS: Record<FournisseurDeCompte, Liaison> = {
  microsoft: {
    portees: (o) => {
      const deja = o?.dejaAccordees ?? [];
      // Recevoir emporte ENVOYER : la boîte de la messagerie n'existe que par
      // l'envoi (c'est lui qui la met en place), et une boîte qu'on relève
      // sans pouvoir y répondre serait une demi-messagerie. Les deux
      // autorisations partent donc ensemble, en une seule demande.
      if (o?.usage === "reception") return [...new Set([...porteesPour("courrier", deja), ...porteesPour("reception", deja)])];
      return porteesPour(o?.usage ?? "agenda", deja);
    },
    adresse: (o) => microsoft.adresseDAutorisation(o),
    echanger: (o) => microsoft.echangerCode(o, undefined, o.ponctuel ? "ponctuel" : "durable"),
    motif: (q, personnel) =>
      microsoft.motifDuRetour(q.get("error") ?? "", q.get("error_subcode"), q.get("error_description"), personnel),
    // Microsoft n'offre pas de quoi révoquer un jeton de renouvellement isolé.
  },
  google: {
    portees: (o) =>
      o?.usage === "contacts"
        ? google.porteesContacts()
        : google.porteesPour(google.usageDurable(o?.usage), o?.dejaAccordees ?? []),
    // ⚠️  `portees` part TELLE QUELLE dans la demande (elle est dans `o`) : c'est
    //     elle que l'état de la liaison garde, et c'est d'elle que dépend ce que
    //     le nouveau jeton saura faire (`google.porteesPour`).
    adresse: (o) => google.adresseDAutorisation(o.usage === "contacts" ? { ...o, ponctuelle: { portees: o.portees } } : o),
    echanger: (o) => google.echangerCode(o, undefined, o.ponctuel ? "ponctuel" : "durable", google.usageDurable(o.usage)),
    motif: (q) => google.motifDuRetour(q.get("error") ?? ""),
    revoquer: (rafraichissement) => google.revoquer(rafraichissement),
  },
};
