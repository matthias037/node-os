import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { ETAPES_INSCRIPTION } from "@/lib/admin/mesure";

/**
 * L'entonnoir de `/admin` doit décrire le parcours d'inscription RÉEL.
 *
 * ── Le défaut constaté le 10/09/2026 ────────────────────────────────────────
 *
 * Il décrivait encore l'ancien onboarding en huit écrans — « Découverte (dépôt
 * de fichiers) », « Choix du forfait », « Taille de l'équipe »… — alors que
 * l'inscription refondue n'en a que trois. Deux conséquences, toutes deux
 * silencieuses :
 *
 *   • En production, 17 visiteurs se sont arrêtés à l'étape 0. L'écran
 *     d'exploitation les attribuait à un dépôt de fichiers qui n'existe plus,
 *     alors qu'ils abandonnaient sur la SAISIE DE L'ADRESSE. Cette page existe
 *     pour désigner l'écran à corriger, et elle en désignait un autre.
 *
 *   • Les étapes 4 à 7 étaient inatteignables : quatre lignes à zéro, qui
 *     donnaient l'impression d'un tunnel abandonné en masse à mi-parcours.
 *
 * Ce test compare la liste au SEUL composant qui rapporte une étape. Il échoue
 * dès que l'un des deux bouge sans l'autre.
 */

const RACINE = path.resolve(import.meta.dirname, "..");
const lire = (relatif: string) => readFileSync(path.join(RACINE, relatif), "utf8");

describe("le tunnel d'inscription de /admin", () => {
  const inscription = lire("src/components/auth/inscription.tsx");

  /** Les écrans déclarés par le formulaire, dans l'ordre de leur numéro. */
  const ecransReels = (() => {
    // `const NUMERO: Record<Ecran, number> = useMemo(() => ({ adresse: 0, … }))`
    const bloc = /NUMERO:\s*Record<Ecran,\s*number>[\s\S]*?\{([^}]*)\}/.exec(inscription);
    assert.ok(bloc, "impossible de relire la table des écrans de l'inscription");
    return [...bloc[1].matchAll(/(\w+)\s*:\s*(\d+)/g)]
      .map((m) => ({ nom: m[1], numero: Number(m[2]) }))
      .sort((a, b) => a.numero - b.numero);
  })();

  test("il y a autant d'étapes que d'écrans réellement rapportés", () => {
    assert.equal(
      ETAPES_INSCRIPTION.length,
      ecransReels.length,
      `le formulaire rapporte ${ecransReels.length} écrans (${ecransReels
        .map((e) => e.nom)
        .join(", ")}), le tableau de bord en affiche ${ETAPES_INSCRIPTION.length}`,
    );
  });

  test("les numéros se suivent, et commencent à zéro", () => {
    ETAPES_INSCRIPTION.forEach((e, i) => {
      assert.equal(e.numero, i, `étape ${i} numérotée ${e.numero}`);
      assert.equal(e.numero, ecransReels[i].numero, `décalage sur « ${e.libelle} »`);
    });
  });

  test("aucune étape n'est inatteignable", () => {
    // L'aboutissement est rapporté à `NUMERO.espace + 1`, et compté par
    // `aboutis` — ce n'est pas un écran, il n'a rien à faire dans la liste.
    const dernierEcran = ecransReels[ecransReels.length - 1].numero;
    for (const e of ETAPES_INSCRIPTION) {
      assert.ok(
        e.numero <= dernierEcran,
        `« ${e.libelle} » (étape ${e.numero}) ne peut jamais être atteinte : le formulaire s'arrête à ${dernierEcran}`,
      );
    }
  });

  test("les libellés ne décrivent plus l'onboarding supprimé", () => {
    const disparus = ["dépôt de fichiers", "Choix du forfait", "Taille de l'équipe", "Invitations"];
    for (const mort of disparus) {
      assert.ok(
        !ETAPES_INSCRIPTION.some((e) => e.libelle.includes(mort)),
        `« ${mort} » désigne un écran qui n'existe plus`,
      );
    }
  });

  test("la source des libellés désignée est un fichier qui existe", () => {
    const mesure = lire("src/lib/admin/mesure.ts");
    // Le commentaire d'origine disait « L'ordre et les libellés viennent de
    // `onboarding-qcm-wizard.tsx` » — un fichier supprimé depuis la refonte.
    // Le nom peut rester au titre de l'historique ; ce qui ne doit pas
    // revenir, c'est de le désigner comme la référence à suivre.
    assert.ok(
      !/viennent de\s*`?onboarding-qcm-wizard/.test(mesure),
      "les libellés sont de nouveau rattachés à un fichier supprimé",
    );
    assert.match(mesure, /components\/auth\/inscription\.tsx/);
  });
});

describe("la liste des entreprises de /admin/entreprises", () => {
  const overview = lire("src/lib/admin/overview.ts");
  // La liste vit sur sa propre page depuis le 16/09/2026 (l'espace
  // d'exploitation est en plusieurs pages) ; c'est elle qui porte le type.
  const ecran = lire("src/components/admin/entreprises-panneau.tsx");

  test("les sièges sont comptés en UNE requête, pas une par entreprise", () => {
    // Une boucle sur les tenants ferait N+1 requêtes sur un écran qui charge
    // déjà une douzaine d'agrégats.
    assert.match(overview, /LEFT JOIN \(\s*SELECT tenant_id, count\(\*\)/);
  });

  test("un compte désactivé n'occupe pas de siège", () => {
    // Sinon l'écran d'exploitation et la facture Stripe se contredisent.
    const jointure = /LEFT JOIN \(([\s\S]*?)\) AS u/.exec(overview);
    assert.ok(jointure, "jointure des sièges introuvable");
    assert.match(jointure[1], /deactivated_at IS NULL/);
  });

  test("aucune donnée personnelle n'est listée", () => {
    // ⚠️  Des entreprises, jamais des personnes. Cet écran sert à exploiter un
    //     parc, pas à regarder qui travaille chez qui.
    const requete = /SELECT t\.id, t\.name[\s\S]*?ORDER BY t\.created_at DESC/.exec(overview);
    assert.ok(requete, "requête de la liste introuvable");
    for (const champ of ["u.email", "u.full_name", "users.email", "u.role"]) {
      assert.ok(!requete[0].includes(champ), `« ${champ} » n'a rien à faire dans cette liste`);
    }
  });

  test("l'écran redéclare-t-il le type du serveur ?", () => {
    // Deux copies d'une même forme divergent toujours : celle-ci le faisait
    // déjà (`parPlan.plan` en `string` contre un `PlanId` côté serveur).
    assert.match(ecran, /import type \{ AdminOverview \}/);
    assert.ok(
      !/interface Overview \{/.test(ecran),
      "le type du tableau de bord est de nouveau recopié à la main",
    );
  });
});
