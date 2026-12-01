import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  PAR_PAGE,
  PLAFOND,
  TRANCHE,
  avisDePlafond,
  bornerPage,
  enNombre,
  etendueDePage,
  lireParTranches,
  nombreDePages,
  ordreStable,
  pageDe,
  pagesProposees,
} from "@/lib/erp/pages";
import { propositionDEtendre } from "@/lib/selection";

/**
 * Les pages des listes (12/10/2026).
 *
 * Le défaut d'origine : un espace de 458 pistes n'en voyait que 100, et la
 * recherche — faite en mémoire — ne cherchait que dans ces cent-là. Ces essais
 * fixent ce qui le ferme : la liste est lue EN ENTIER, par tranches, dans un
 * ordre total ; ce qui dépasse le plafond est DIT ; le tableau montre une page
 * et cherche dans toutes.
 */

const lire = (chemin: string) => readFileSync(new URL(`../src/${chemin}`, import.meta.url), "utf8");

/** Une liste Frappe factice : `n` documents, servis par décalage et limite. */
function fauxFrappe(n: number) {
  const tous = Array.from({ length: n }, (_, i) => ({ name: `DOC-${String(i + 1).padStart(5, "0")}` }));
  const appels: { depart: number; limite: number }[] = [];
  return {
    appels,
    lire: async (depart: number, limite: number) => {
      appels.push({ depart, limite });
      return tous.slice(depart, depart + limite);
    },
  };
}

describe("lire une liste en entier", () => {
  test("458 pistes : toutes, en un aller-retour", async () => {
    const f = fauxFrappe(458);
    const lu = await lireParTranches(f.lire);
    assert.equal(lu?.documents.length, 458);
    assert.equal(lu?.complet, true);
    assert.deepEqual(f.appels, [{ depart: 0, limite: TRANCHE }]);
  });

  test("une liste vide est complète", async () => {
    const lu = await lireParTranches(fauxFrappe(0).lire);
    assert.deepEqual(lu, { documents: [], complet: true });
  });

  test("1 234 documents : trois tranches, dans l'ordre, sans trou ni doublon", async () => {
    const f = fauxFrappe(1234);
    const lu = await lireParTranches(f.lire);
    assert.equal(lu?.documents.length, 1234);
    assert.equal(lu?.complet, true);
    assert.deepEqual(
      f.appels.map((a) => a.depart),
      [0, 500, 1000],
    );
    assert.equal(lu?.documents[0].name, "DOC-00001");
    assert.equal(lu?.documents[1233].name, "DOC-01234");
    assert.equal(new Set(lu?.documents.map((d) => d.name)).size, 1234);
  });

  test("un multiple exact de la tranche demande une tranche de plus, vide", async () => {
    const f = fauxFrappe(1000);
    const lu = await lireParTranches(f.lire);
    assert.equal(lu?.documents.length, 1000);
    assert.equal(lu?.complet, true);
    assert.deepEqual(
      f.appels.map((a) => a.depart),
      [0, 500, 1000],
    );
  });

  test("au-delà du plafond, la lecture s'arrête et le dit", async () => {
    const f = fauxFrappe(PLAFOND + 300);
    const lu = await lireParTranches(f.lire);
    assert.equal(lu?.documents.length, PLAFOND);
    assert.equal(lu?.complet, false, "une liste tronquée ne doit jamais s'annoncer complète");
    // Jamais un document demandé au-delà du plafond, hormis la sonde d'une ligne.
    const sonde = f.appels.at(-1)!;
    assert.deepEqual(sonde, { depart: PLAFOND, limite: 1 });
    assert.ok(f.appels.slice(0, -1).every((a) => a.depart + a.limite <= PLAFOND));
  });

  test("exactement le plafond : la liste est complète, pas tronquée", async () => {
    const lu = await lireParTranches(fauxFrappe(PLAFOND).lire);
    assert.equal(lu?.documents.length, PLAFOND);
    assert.equal(lu?.complet, true);
  });

  test("le plafond se règle, et la dernière tranche ne le dépasse pas", async () => {
    const f = fauxFrappe(100);
    const lu = await lireParTranches(f.lire, { tranche: 30, plafond: 70 });
    assert.equal(lu?.documents.length, 70);
    assert.equal(lu?.complet, false);
    assert.deepEqual(f.appels, [
      { depart: 0, limite: 30 },
      { depart: 30, limite: 30 },
      { depart: 60, limite: 10 },
      { depart: 70, limite: 1 },
    ]);
  });

  test("un document servi deux fois n'est compté qu'une fois", async () => {
    // Il a été modifié pendant la lecture : il remonte en tête, et tout glisse d'un rang.
    const tranches = [
      [{ name: "A" }, { name: "B" }],
      [{ name: "B" }, { name: "C" }],
      [{ name: "D" }],
    ];
    let i = 0;
    const lu = await lireParTranches(async () => tranches[i++] ?? [], { tranche: 2, plafond: 100 });
    assert.deepEqual(
      lu?.documents.map((d) => d.name),
      ["A", "B", "C", "D"],
    );
  });

  test("chaque tranche intermédiaire est montrée, la dernière non", async () => {
    const vus: number[] = [];
    const lu = await lireParTranches(fauxFrappe(1234).lire, {
      surTranche: (documents) => {
        vus.push(documents.length);
      },
    });
    // 500, puis 1 000 ; les 1 234 arrivent par le résultat, pas par l'avis.
    assert.deepEqual(vus, [500, 1000]);
    assert.equal(lu?.documents.length, 1234);
  });

  test("ce qui est montré en cours de route est une copie", async () => {
    const montres: { name: string }[][] = [];
    await lireParTranches(fauxFrappe(1100).lire, {
      surTranche: (documents) => {
        montres.push(documents);
      },
    });
    // React ne redessine que si la liste change d'identité, et la première
    // montrée ne doit pas grossir derrière son dos.
    assert.equal(montres[0].length, 500);
    assert.notEqual(montres[0], montres[1]);
  });

  test("une lecture dépassée s'arrête et ne rend rien", async () => {
    const f = fauxFrappe(3000);
    const lu = await lireParTranches(f.lire, { surTranche: () => false });
    assert.equal(lu, null);
    assert.equal(f.appels.length, 1, "aucune tranche n'est demandée après l'arrêt");
  });

  test("une tranche qui échoue fait échouer la lecture, sans rien rendre de partiel", async () => {
    let i = 0;
    await assert.rejects(
      lireParTranches(async () => {
        i += 1;
        if (i === 2) throw new Error("panne");
        return Array.from({ length: 500 }, (_, k) => ({ name: `X-${k}` }));
      }),
      /panne/,
    );
  });
});

describe("un ordre total", () => {
  test("le nom départage deux documents de même date", () => {
    assert.equal(ordreStable("modified", "desc"), "modified desc, name desc");
    assert.equal(ordreStable("posting_date", "asc"), "posting_date asc, name asc");
  });

  test("sans tri déclaré, c'est la date de modification, la plus récente d'abord", () => {
    assert.equal(ordreStable(undefined), "modified desc, name desc");
    assert.equal(ordreStable("  "), "modified desc, name desc");
  });

  test("trié sur le nom, le nom n'est pas répété", () => {
    assert.equal(ordreStable("name", "asc"), "name asc");
  });
});

describe("les pages", () => {
  test("458 lignes font cinq pages de cent", () => {
    assert.equal(PAR_PAGE, 100);
    assert.equal(nombreDePages(458), 5);
    assert.equal(nombreDePages(100), 1);
    assert.equal(nombreDePages(101), 2);
  });

  test("une liste vide a une page, pas zéro", () => {
    assert.equal(nombreDePages(0), 1);
    assert.equal(nombreDePages(-3), 1);
  });

  test("la dernière page porte le reste", () => {
    const lignes = Array.from({ length: 458 }, (_, i) => i);
    assert.equal(pageDe(lignes, 0).length, 100);
    assert.equal(pageDe(lignes, 4).length, 58);
    assert.equal(pageDe(lignes, 0)[0], 0);
    assert.equal(pageDe(lignes, 1)[0], 100);
    assert.equal(pageDe(lignes, 4).at(-1), 457);
  });

  test("une page qui n'existe plus ramène à la dernière", () => {
    // On était page 4, la recherche ne laisse que 37 lignes.
    assert.equal(bornerPage(4, 37), 0);
    assert.equal(bornerPage(9, 458), 4);
    assert.equal(bornerPage(-1, 458), 0);
    assert.equal(bornerPage(Number.NaN, 458), 0);
    assert.equal(pageDe(Array.from({ length: 37 }, (_, i) => i), 4).length, 37);
  });

  test("« 101–200 sur 458 »", () => {
    assert.deepEqual(etendueDePage(0, 458), { de: 1, a: 100 });
    assert.deepEqual(etendueDePage(1, 458), { de: 101, a: 200 });
    assert.deepEqual(etendueDePage(4, 458), { de: 401, a: 458 });
    assert.deepEqual(etendueDePage(0, 0), { de: 0, a: 0 });
  });

  test("jusqu'à sept pages, toutes sont proposées", () => {
    assert.deepEqual(pagesProposees(0, 5), [0, 1, 2, 3, 4]);
    assert.deepEqual(pagesProposees(3, 7), [0, 1, 2, 3, 4, 5, 6]);
    assert.deepEqual(pagesProposees(0, 1), [0]);
  });

  test("au-delà : la première, la dernière, la courante et ses voisines", () => {
    assert.deepEqual(pagesProposees(5, 12), [0, null, 4, 5, 6, null, 11]);
    assert.deepEqual(pagesProposees(0, 12), [0, 1, null, 11]);
    assert.deepEqual(pagesProposees(11, 12), [0, null, 10, 11]);
  });

  test("une coupure qui ne cacherait qu'une page est remplacée par cette page", () => {
    assert.deepEqual(pagesProposees(2, 12), [0, 1, 2, 3, null, 11]);
    assert.deepEqual(pagesProposees(9, 12), [0, null, 8, 9, 10, 11]);
    assert.deepEqual(pagesProposees(3, 12), [0, 1, 2, 3, 4, null, 11]);
  });

  test("la page courante figure toujours, une seule fois, et les numéros montent", () => {
    for (const pages of [8, 9, 20, 50]) {
      for (let p = 0; p < pages; p += 1) {
        const numeros = pagesProposees(p, pages).filter((n): n is number => n !== null);
        assert.equal(numeros.filter((n) => n === p).length, 1, `page ${p} sur ${pages}`);
        assert.deepEqual(numeros, [...numeros].sort((a, b) => a - b));
        assert.equal(numeros[0], 0);
        assert.equal(numeros.at(-1), pages - 1);
      }
    }
  });
});

describe("ce que l'écran dit d'une liste trop longue", () => {
  test("le nombre chargé, le total, et ce que couvre la recherche", () => {
    const avis = avisDePlafond(5000, 12340);
    assert.match(avis, /5\s000 premiers documents/);
    assert.match(avis, /sur 12\s340/);
    assert.match(avis, /recherche ne porte que sur eux/);
  });

  test("sans total connu, la phrase tient debout", () => {
    const avis = avisDePlafond(5000, null);
    assert.doesNotMatch(avis, /sur \d/);
    assert.match(avis, /recherche ne porte que sur eux/);
  });

  test("un total qui n'apprend rien n'est pas écrit", () => {
    assert.doesNotMatch(avisDePlafond(5000, 5000), /, sur/);
  });

  test("les nombres s'écrivent à la française", () => {
    assert.match(enNombre(12340), /^12\s340$/);
    assert.equal(enNombre(458), "458");
  });
});

describe("étendre la sélection aux autres pages", () => {
  const page = ["a", "b"];
  const toutes = ["a", "b", "c", "d"];

  test("rien tant que la page n'est pas entièrement cochée", () => {
    assert.equal(propositionDEtendre(new Set(["a"]), page, toutes), null);
    assert.equal(propositionDEtendre(new Set(), page, toutes), null);
  });

  test("la page cochée, il y en a d'autres : étendre se propose", () => {
    assert.equal(propositionDEtendre(new Set(["a", "b"]), page, toutes), "etendre");
    assert.equal(propositionDEtendre(new Set(["a", "b", "c"]), page, toutes), "etendre");
  });

  test("tout est coché : on le dit", () => {
    assert.equal(propositionDEtendre(new Set(toutes), page, toutes), "tout");
  });

  test("une seule page : rien à étendre", () => {
    assert.equal(propositionDEtendre(new Set(page), page, page), null);
    assert.equal(propositionDEtendre(new Set(), [], []), null);
  });
});

describe("l'écran s'en sert", () => {
  const liste = lire("components/erp/liste-view.tsx");
  const tableau = lire("components/erp/data-table.tsx");
  const kanban = lire("components/erp/kanban-view.tsx");

  test("la liste est lue par tranches, dans un ordre total", () => {
    assert.match(liste, /lireParTranches\(/);
    assert.match(liste, /ordreStable\(ressource\.triDefaut, ressource\.sensDefaut \?\? "desc"\)/);
    assert.match(liste, /listerDocuments\(ressource\.doctype, \{ champs, filtres, ordre, limite, depart \}\)/);
  });

  test("plus aucun plafond de cent lignes, ni de renvoi vers une recherche qui n'y voyait pas", () => {
    assert.doesNotMatch(liste, /limite: ressource\.limite/);
    assert.doesNotMatch(liste, /Utilisez la recherche pour trouver ce qui manque/);
    assert.doesNotMatch(lire("config/erp.ts"), /^\s+limite\??:/m);
  });

  test("une liste plafonnée l'écrit, avec son total", () => {
    assert.match(liste, /lecture === "plafonnee" \? avisDePlafond\(documents\.length, total\)/);
    assert.match(liste, /if \(!resultat\.complet\) \{\s+const compte = await compter\(/);
  });

  test("une lecture dépassée n'écrit plus rien à l'écran", () => {
    assert.match(liste, /if \(moi !== tour\.current\) return false;/);
    assert.match(liste, /if \(!resultat \|\| moi !== tour\.current\) return;/);
    assert.match(liste, /\} catch \(e\) \{\s+if \(moi !== tour\.current\) return;/);
  });

  test("actualiser ne fait pas rétrécir la liste : seul le premier affichage est progressif", () => {
    assert.match(liste, /void lire\(true\);/);
    assert.match(liste, /const charger = useCallback\(\(\) => lire\(false\), \[lire\]\);/);
    assert.match(liste, /if \(progressif\) \{\s+setDocuments\(lus\);/);
  });

  test("une lecture qui échoue ne laisse pas un morceau de liste", () => {
    assert.match(liste, /Rien plutôt qu'un morceau[^\n]*\n\s+setDocuments\(\[\]\);/);
  });

  test("le tableau montre une page et cherche dans toutes", () => {
    assert.match(tableau, /const visibles = useMemo\(\s+\(\) => pageDe\(lignes, pageCourante, parPage\)/);
    assert.match(tableau, /\{visibles\.map\(\(row\) => \{/);
    assert.doesNotMatch(tableau, /\{lignes\.map\(\(row\) => \{/);
    // La recherche filtre `rows` — tout —, et la page est prise APRÈS.
    assert.match(tableau, /resultat = rows\.filter\(/);
  });

  test("la case d'en-tête ne porte que sur la page affichée", () => {
    assert.match(tableau, /const ordre = visibles\.map\(\(l\) => l\.name\);/);
    assert.match(tableau, /toutOuRien\(selection\.choisis, ordre\)/);
  });

  test("étendre aux autres pages écrit leur nombre sur le bouton", () => {
    assert.match(tableau, /Cocher les \{enNombre\(toutes\.length\)\}/);
    assert.match(tableau, /new Set\(\[\.\.\.selection\.choisis, \.\.\.toutes\]\)/);
  });

  test("chercher ou trier ramène à la première page", () => {
    assert.match(tableau, /setRecherche\(e\.target\.value\);[^}]*setPage\(0\);/);
    assert.match(tableau, /function basculerTri[\s\S]{0,400}setPage\(0\);\s+\}/);
  });

  test("la page est bornée à chaque rendu", () => {
    assert.match(tableau, /const pageCourante = bornerPage\(page, lignes\.length, parPage\);/);
    assert.match(tableau, /<Pagination page=\{pageCourante\} total=\{lignes\.length\}/);
  });

  test("le tableau en colonnes compte tout, et n'en montre que cinquante par colonne", () => {
    assert.match(kanban, /export const CARTES_PAR_COLONNE = 50;/);
    assert.match(kanban, /colonne\.cartes\.slice\(0, limite\)\.map\(/);
    // L'en-tête et le montant portent sur TOUTES les cartes de la colonne.
    assert.match(kanban, /\{colonne\.cartes\.length\}/);
    assert.match(kanban, /colonne\.cartes\.reduce\(\(s, c\) => s \+ \(c\.montant \?\? 0\), 0\)/);
    assert.match(kanban, /Afficher la suite · \{reste\} de plus/);
  });

  test("les pages ne s'affichent que s'il y en a plusieurs", () => {
    const pagination = lire("components/erp/pagination.tsx");
    assert.match(pagination, /if \(pages <= 1\) return null;/);
    assert.match(pagination, /aria-current=\{numero === courante \? "page" : undefined\}/);
    assert.match(pagination, /disabled=\{courante === 0\}/);
    assert.match(pagination, /disabled=\{courante >= pages - 1\}/);
  });
});

describe("la liste des clients de l'API", () => {
  const api = lire("lib/erp/api.ts");

  test("l'ordre écrit en entier passe devant le tri simple", () => {
    assert.match(
      api,
      /if \(options\.ordre\) \{\s+params\.set\("order_by", options\.ordre\);\s+\} else if \(options\.triPar\) \{/,
    );
  });

  test("le décalage part bien dans la requête", () => {
    assert.match(api, /if \(options\.depart\) params\.set\("limit_start", String\(options\.depart\)\);/);
  });
});
