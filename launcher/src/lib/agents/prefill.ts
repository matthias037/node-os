import type { ChampErp, RessourceErp } from "@/config/erp";

/**
 * Ce qu'un assistant a le droit de porter dans un formulaire, et ce qu'il n'a pas.
 *
 * ── Le geste, et sa limite ──────────────────────────────────────────────────
 *
 * L'assistant n'écrit RIEN. Il ouvre l'écran de création avec quelques champs
 * déjà remplis ; l'utilisateur relit et enregistre lui-même. Le préremplissage
 * voyage donc en paramètres d'URL — visible dans la barre d'adresse, conservé au
 * rechargement, inspectable après coup. Une action produite par un modèle de
 * langage qui laisse une trace lisible, c'est ce que « vérifiable » veut dire ici.
 *
 * ── Pourquoi une liste BLANCHE, et pas un filtre de champs interdits ─────────
 *
 * Le registre ne déclare QUE les 2 à 5 champs qu'ERPNext ne sait pas deviner.
 * Tout le reste — `naming_series`, `currency`, `conversion_rate`,
 * `selling_price_list`, `debit_to`, `company` — est calculé par `set_missing_
 * values()` à partir de la fiche client et de la société.
 *
 * Poser l'un d'eux depuis une URL introduirait une valeur CONCURRENTE de celle
 * d'ERPNext, et le premier écart entre les deux produirait un document faux
 * SANS message d'erreur. N'accepter que ce que le registre déclare ferme cette
 * porte par construction, y compris pour les champs qui n'existent pas encore.
 */

export interface ResultatPrefill {
  /** Valeurs acceptées, prêtes à être posées dans le formulaire. */
  retenus: Record<string, string>;
  /** Valeurs écartées, et pourquoi — destinées à être MONTRÉES, pas tues. */
  ignores: { cle: string; motif: string }[];
  /** Champs de type lien, dont l'existence reste à confirmer auprès d'ERPNext. */
  liens: { cle: string; doctype: string; valeur: string }[];
}

/**
 * Clés d'URL qui ne sont pas des champs de formulaire.
 *
 * `affaire` porte déjà son propre mécanisme, côté serveur : il rapatrie le
 * client ET les lignes du devis depuis une opportunité du CRM. Le traiter ici
 * comme un champ inconnu le ferait apparaître comme « ignoré » sous les yeux de
 * l'utilisateur, alors qu'il fonctionne.
 */
const CLES_RESERVEES = new Set(["affaire", "depuis"]);

/**
 * `depuis=fiche` : le formulaire a été ouvert par un bouton d'une fiche
 * (« Nouveau devis » sur un client, « Lancer une fabrication » sur une
 * nomenclature), pas par un assistant.
 *
 * ⚠️  Sans cette marque, l'écran annonçait « node IA a prérempli 2 champs »
 *     pour un client qu'on venait soi-même de choisir : faux, et de quoi faire
 *     croire qu'un assistant avait travaillé — et coûté (relevé le 13/10/2026).
 *     Elle ne change RIEN au tri : les mêmes contrôles s'appliquent aux valeurs,
 *     d'où qu'elles viennent.
 */
export const reprisDUneFiche = (parametres: URLSearchParams): boolean => parametres.get("depuis") === "fiche";

const FORMAT_DATE = /^\d{4}-\d{2}-\d{2}$/;

function champDuRegistre(
  ressource: RessourceErp,
  nom: string,
): ChampErp | undefined {
  return [...(ressource.champs ?? []), ...(ressource.champsOptionnels ?? [])].find(
    (c) => c.nom === nom,
  );
}

/**
 * Trie les paramètres d'URL entre ce qu'on pose, ce qu'on refuse, et ce qu'on
 * doit encore vérifier.
 *
 * Fonction PURE : aucun appel réseau, aucun état. La vérification des liens est
 * rendue en liste à part, pour que l'appelant décide quand la faire.
 */
export function trierPrefill(
  ressource: RessourceErp,
  parametres: URLSearchParams,
): ResultatPrefill {
  const retenus: Record<string, string> = {};
  const ignores: { cle: string; motif: string }[] = [];
  const liens: { cle: string; doctype: string; valeur: string }[] = [];

  for (const [cle, valeur] of parametres.entries()) {
    if (CLES_RESERVEES.has(cle)) continue;
    if (valeur === "") continue;

    const champ = champDuRegistre(ressource, cle);
    if (!champ) {
      // Soit le modèle a inventé un nom, soit c'est un champ qu'ERPNext calcule.
      // Dans les deux cas on refuse — et on le dit.
      ignores.push({ cle, motif: "champ absent de cet écran" });
      continue;
    }

    // ── Les deux refus qui protègent la TVA ────────────────────────────────
    //
    // `lignesTaxe` marque le modèle de taxes. Le lien SEUL ne déclenche aucune
    // TVA : c'est le JavaScript du Desk d'ERPNext qui recopie les lignes, et
    // l'API ne passe pas par lui. Un devis part alors à 1 620 € HT = 1 620 €
    // TTC, sans un mot. La valeur légitime est résolue par le formulaire
    // lui-même, avec sa recopie de lignes.
    if (champ.lignesTaxe) {
      ignores.push({ cle, motif: "la TVA est déterminée par le logiciel" });
      continue;
    }
    // `defautServeur` : valeur résolue auprès d'ERPNext à l'ouverture, parce
    // qu'elle diffère d'une entreprise à l'autre (« TVA 20 % - NT »). Une
    // constante venue d'ailleurs serait fausse chez le client suivant.
    if (champ.defautServeur) {
      ignores.push({ cle, motif: "valeur déterminée par votre paramétrage" });
      continue;
    }

    switch (champ.type) {
      case "liste": {
        const permis = (champ.choix ?? []).some((c) => c.valeur === valeur);
        if (!permis) {
          ignores.push({ cle, motif: "valeur hors des choix possibles" });
          continue;
        }
        break;
      }
      case "date":
        if (!FORMAT_DATE.test(valeur)) {
          ignores.push({ cle, motif: "date non reconnue" });
          continue;
        }
        break;
      case "nombre":
      case "montant":
        if (!Number.isFinite(Number(valeur.replace(",", ".")))) {
          ignores.push({ cle, motif: "nombre non reconnu" });
          continue;
        }
        break;
      case "case":
        if (valeur !== "0" && valeur !== "1") {
          ignores.push({ cle, motif: "valeur oui/non non reconnue" });
          continue;
        }
        break;
      case "lien":
        // Retenu, mais à confirmer : un nom inventé passerait tous les tests
        // ci-dessus et n'échouerait qu'à l'enregistrement, une fois que
        // l'utilisateur aura relu le formulaire et le croira juste.
        //
        // `lienDepuis` désigne un champ dont la VALEUR donne le doctype cible
        // (le tiers d'un paiement, client ou fournisseur). On le résout depuis
        // les valeurs déjà retenues ; sans lui, on ne sait pas où chercher.
        {
          const doctype =
            champ.lien ??
            (champ.lienDepuis ? retenus[champ.lienDepuis] : undefined);
          if (!doctype) {
            ignores.push({ cle, motif: "cible du lien indéterminable" });
            continue;
          }
          liens.push({ cle, doctype, valeur });
        }
        break;
      default:
        // texte, zone : rien à valider au-delà de l'appartenance au registre.
        break;
    }

    retenus[cle] = valeur;
  }

  return { retenus, ignores, liens };
}
