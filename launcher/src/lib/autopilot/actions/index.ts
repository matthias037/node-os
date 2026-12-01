import "server-only";

/**
 * Le point d'entrée du registre.
 *
 * ⚠️  Chaque handler s'enregistre en s'important. Un fichier oublié ici n'existe
 *     donc pas pour le produit — l'action serait refusée à l'enregistrement avec
 *     « action inconnue », sans que rien n'indique qu'il ne manque qu'un import.
 *     Tout nouveau handler s'ajoute à cette liste, et à elle seule.
 */
import "@/lib/autopilot/actions/envoyer-resume";
import "@/lib/autopilot/actions/executer-consigne";
import "@/lib/autopilot/actions/factures-en-retard";
import "@/lib/autopilot/actions/veille";

export {
  actionParCle,
  toutesLesActions,
  validerParametres,
  ParametresInvalidesError,
} from "@/lib/autopilot/registre";
