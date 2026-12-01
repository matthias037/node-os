import "server-only";

import { porteesDemandees as porteesMicrosoft } from "@/config/microsoft365";
import type { Renouvellement } from "@/lib/comptes-relies/erreurs";
import type { FournisseurDeCompte } from "@/lib/comptes-relies/fournisseurs";
import { renouveler as renouvelerGoogle } from "@/lib/google-agenda/oauth";
import {
  estUnComptePersonnel,
  identifiantsComptesPersonnels,
  renouveler as renouvelerMicrosoft,
} from "@/lib/microsoft365/oauth";
import { getGoogleCredentials } from "@/lib/oauth/google";
import { getMicrosoftCredentials } from "@/lib/oauth/microsoft";

/**
 * Ce que la garde des jetons doit savoir de chaque fournisseur — et rien de
 * plus : où sont nos identifiants, comment renouveler, quoi dire à la personne
 * quand sa liaison ne vaut plus.
 */
export interface RaccordDeJetons {
  /**
   * Les identifiants de NOTRE application chez ce fournisseur, ou `null` s'ils
   * ne sont pas posés.
   *
   * `compte.annuaire` : celui du compte relié, quand on le connaît. Chez
   * Microsoft, un compte PERSONNEL (outlook.com) est relié par une autre
   * application que les comptes professionnels — et c'est son annuaire qui le
   * dit. Sans lui : l'application des comptes professionnels.
   */
  identifiants: (compte?: { annuaire?: string | null }) => Promise<{ clientId: string; clientSecret: string } | null>;
  renouveler: Renouvellement;
  /** Les autorisations à présenter au renouvellement, d'après celles qui ont été accordées. */
  porteesDeRenouvellement: (accordees: readonly string[]) => string[];
  /** Ce que la personne lit quand sa liaison ne vaut plus. Jamais le texte du fournisseur, qui cite des identifiants. */
  messages: Record<"rompue" | "accord", string>;
}

export const JETONS: Record<FournisseurDeCompte, RaccordDeJetons> = {
  microsoft: {
    // ⚠️  Jamais l'une pour l'autre : un jeton se renouvelle auprès de
    //     l'application qui l'a obtenu, et Microsoft refuse tout le reste.
    identifiants: async (compte) => (estUnComptePersonnel(compte?.annuaire) ? identifiantsComptesPersonnels() : getMicrosoftCredentials()),
    renouveler: renouvelerMicrosoft,
    // ⚠️  Microsoft refuse « offline_access » seul (relevé le 06/10/2026 :
    //     AADSTS70011) : les autorisations accordées sont redemandées, jamais
    //     plus — en demander une que la personne n'a pas donnée ferait refuser
    //     le tout. Une liste vide (réponse sans `scope`) retombe sur la demande
    //     d'origine.
    porteesDeRenouvellement: (accordees) => (accordees.length === 0 ? porteesMicrosoft() : [...new Set([...accordees, "offline_access"])]),
    messages: {
      rompue:
        "Microsoft ne reconnaît plus cette liaison : mot de passe changé, accès retiré, ou trois mois sans usage. Reliez de nouveau votre compte.",
      accord:
        "L'accord donné à NØDE OS dans votre Microsoft 365 n'est plus là, ou ne couvre pas ce qui est demandé : son administrateur doit l'approuver, puis vous pourrez relier de nouveau votre compte.",
    },
  },
  google: {
    identifiants: getGoogleCredentials,
    renouveler: renouvelerGoogle,
    // Google ne redemande rien au renouvellement.
    porteesDeRenouvellement: () => [],
    messages: {
      rompue:
        "Google ne reconnaît plus cette liaison : l'accès a été retiré depuis votre compte Google, ou il n'a pas servi depuis six mois. Reliez de nouveau votre compte.",
      accord:
        "Google refuse l'accès à NØDE OS pour ce compte : l'autorisation de l'agenda n'a pas été donnée, ou l'administrateur de votre Google Workspace bloque l'application.",
    },
  },
};
