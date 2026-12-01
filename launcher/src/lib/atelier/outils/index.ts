import "server-only";

/**
 * Le point d'entrée du registre des outils.
 *
 * ⚠️  Chaque outil s'enregistre en s'important. Un fichier oublié ici n'existe
 *     donc pas pour l'agent : il ne serait pas déclaré au modèle, et le modèle
 *     ne pourrait ni l'appeler ni savoir qu'il manque. Tout nouvel outil s'ajoute
 *     à cette liste, et à elle seule.
 */
import "@/lib/atelier/outils/champs";
import "@/lib/atelier/outils/recherche";
import "@/lib/atelier/outils/activite";
import "@/lib/atelier/outils/documents";
import "@/lib/atelier/outils/email";
import "@/lib/atelier/outils/ecrans";
import "@/lib/atelier/outils/tableaux";
import "@/lib/atelier/outils/messagerie";
import "@/lib/atelier/outils/sessions";
import "@/lib/atelier/outils/crm";
import "@/lib/atelier/outils/web";
import "@/lib/atelier/outils/pistes";
import "@/lib/atelier/outils/dossiers";
import "@/lib/atelier/outils/documents-entreprise";
import "@/lib/atelier/outils/carte";
import "@/lib/atelier/outils/registre-autour";
import "@/lib/atelier/outils/marches";
import "@/lib/atelier/outils/agenda";

export {
  outilParNom,
  tousLesOutils,
  outilsPour,
  outilsDeclares,
  OutilRefuseError,
} from "@/lib/atelier/registre";
