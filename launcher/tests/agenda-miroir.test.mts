import { test, describe } from "node:test";
import assert from "node:assert/strict";

import type { ElementAgenda } from "@/lib/agenda/ics";
import {
  CalendrierAbsent,
  empreinteDe,
  executerMiroir,
  phraseDuBilan,
  viderMiroir,
  type AgendaDistant,
  type DepotMiroir,
  type LigneMiroir,
} from "@/lib/agenda/miroir";

/**
 * Le miroir d'agenda : la copie des échéances d'une personne dans un calendrier
 * de son compte.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Ce code écrit dans l'agenda de quelqu'un — l'endroit où il a aussi ses
 * rendez-vous de médecin et ses réunions de chantier. Trois fautes y seraient
 * impardonnables, et chacune se produit toute seule si rien ne l'empêche :
 *
 *   • DOUBLER une échéance parce qu'une coupure est tombée au mauvais moment ;
 *   • EFFACER un événement que la personne a créé elle-même ;
 *   • ÉCRIRE SANS FIN — réécrire chaque événement à chaque passe, cinq cents
 *     appels toutes les cinq minutes, jusqu'à ce que Microsoft coupe l'accès.
 *
 * Chaque test ci-dessous est l'un de ces accidents, provoqué exprès.
 */

const AUJOURDHUI = "2026-10-06";

const jour = (uid: string, premierJour: string, o: Partial<{ titre: string; dernierJour: string; occupe: boolean; detail: string }> = {}): ElementAgenda => ({
  uid,
  titre: o.titre ?? `Échéance ${uid}`,
  detail: o.detail ?? `Ouvrir dans NØDE OS : https://atelier.node-os.fr/x/${uid}`,
  categorie: "Tâche",
  modifie: new Date("2026-10-01T08:00:00Z"),
  occupe: o.occupe,
  jourEntier: true,
  premierJour,
  dernierJour: o.dernierJour ?? premierJour,
});

const heure = (uid: string, debut: string, titre = `Relance ${uid}`): ElementAgenda => ({
  uid,
  titre,
  categorie: "Relance",
  modifie: new Date("2026-10-01T08:00:00Z"),
  jourEntier: false,
  debut: new Date(debut),
  fin: new Date(new Date(debut).getTime() + 30 * 60_000),
});

/** Un agenda distant en mémoire, qui note chaque appel qu'on lui fait. */
function fauxAgenda() {
  const calendriers = new Map<string, string>();
  const evenements = new Map<string, { calendrier: string; uid: string | null; e: ElementAgenda | null; transaction: string | null }>();
  const appels: string[] = [];
  let n = 0;
  const distant: AgendaDistant = {
    async calendrier(nom) {
      appels.push("calendrier");
      for (const [id, nomConnu] of calendriers) if (nomConnu === nom) return { id, retrouve: true };
      const id = `cal-${++n}`;
      calendriers.set(id, nom);
      return { id, retrouve: false };
    },
    async existe(calendrier) {
      appels.push("existe");
      return calendriers.has(calendrier);
    },
    async marques(calendrier) {
      appels.push("marques");
      if (!calendriers.has(calendrier)) throw new CalendrierAbsent();
      return [...evenements].filter(([, v]) => v.calendrier === calendrier && v.uid).map(([id, v]) => ({ id, uid: v.uid! }));
    },
    async trouver(calendrier, uid) {
      appels.push(`trouver ${uid}`);
      if (!calendriers.has(calendrier)) throw new CalendrierAbsent();
      for (const [id, v] of evenements) if (v.calendrier === calendrier && v.uid === uid) return id;
      return null;
    },
    async creer(calendrier, e, transaction) {
      appels.push(`creer ${e.uid}`);
      if (!calendriers.has(calendrier)) throw new CalendrierAbsent();
      for (const [id, v] of evenements) if (v.transaction === transaction) return id;
      const id = `evt-${++n}`;
      evenements.set(id, { calendrier, uid: e.uid, e, transaction });
      return id;
    },
    async modifier(id, e) {
      appels.push(`modifier ${e.uid}`);
      const v = evenements.get(id);
      if (!v) return false;
      v.e = e;
      return true;
    },
    async supprimer(id) {
      appels.push(`supprimer ${id}`);
      evenements.delete(id);
    },
  };
  return { distant, calendriers, evenements, appels };
}

/** La mémoire du miroir, en mémoire. `panne` fait échouer UNE écriture, pour jouer une coupure. */
function fauxDepot() {
  const lignes = new Map<string, LigneMiroir>();
  const etat = { calendrier: null as string | null, panne: null as null | "confirmer" | "preparer" };
  const peutEtre = (quoi: "confirmer" | "preparer") => {
    if (etat.panne === quoi) {
      etat.panne = null;
      throw new Error(`coupure pendant « ${quoi} »`);
    }
  };
  const depot: DepotMiroir = {
    async lignes() {
      return [...lignes.values()].map((l) => ({ ...l }));
    },
    async poserCalendrier(id) {
      etat.calendrier = id;
    },
    async adopter(marques) {
      lignes.clear();
      for (const m of marques) lignes.set(m.uid, { uid: m.uid, evenement: m.evenement, transaction: m.transaction, empreinte: "" });
    },
    async preparer(uid, transaction) {
      peutEtre("preparer");
      lignes.set(uid, { uid, evenement: null, transaction, empreinte: "" });
    },
    async confirmer(uid, evenement, empreinte) {
      peutEtre("confirmer");
      const l = lignes.get(uid);
      if (l) Object.assign(l, { evenement, empreinte });
    },
    async oublier(uid) {
      lignes.delete(uid);
    },
  };
  return { depot, lignes, etat };
}

function banc() {
  const a = fauxAgenda();
  const d = fauxDepot();
  let t = 0;
  const passe = (elements: ElementAgenda[], budget = 100) =>
    executerMiroir({
      distant: a.distant,
      depot: d.depot,
      nom: "NØDE OS",
      calendrier: d.etat.calendrier,
      elements,
      budget,
      transaction: () => `tx-${++t}`,
      aujourdhui: AUJOURDHUI,
    });
  /** Les échéances réellement présentes dans l'agenda, par identité. */
  const presentes = () => [...a.evenements.values()].map((v) => v.uid).sort();
  return { ...a, ...d, passe, presentes };
}

describe("la première passe", () => {
  test("crée le calendrier, y écrit chaque échéance, et retient ce qu'elle a écrit", async () => {
    const b = banc();
    const bilan = await b.passe([jour("tache-1", "2026-10-08"), heure("relance-2", "2026-10-07T08:30:00Z")]);

    assert.deepEqual([...b.calendriers.values()], ["NØDE OS"]);
    assert.deepEqual(b.presentes(), ["relance-2", "tache-1"]);
    assert.deepEqual({ ...bilan, calendrier: "" }, { crees: 2, modifies: 0, supprimes: 0, restants: 0, aJour: 2, calendrier: "" });
    assert.equal(b.etat.calendrier, bilan.calendrier);
    for (const l of b.lignes.values()) {
      assert.ok(l.evenement, `${l.uid} : l'identifiant de l'événement est noté`);
      assert.equal(l.empreinte.length, 64);
    }
  });

  test("sans rien à écrire, le calendrier est quand même posé — la personne voit qu'il existe", async () => {
    const b = banc();
    const bilan = await b.passe([]);
    assert.equal(b.calendriers.size, 1);
    assert.equal(bilan.aJour, 0);
  });
});

describe("⚠️  ne pas écrire sans fin", () => {
  test("une passe où rien n'a changé ne fait qu'UN appel : le calendrier existe-t-il encore ?", async () => {
    const b = banc();
    const elements = [jour("tache-1", "2026-10-08"), jour("conge-3", "2026-10-12", { dernierJour: "2026-10-16", occupe: true })];
    await b.passe(elements);
    b.appels.length = 0;

    const bilan = await b.passe(elements);
    assert.deepEqual(b.appels, ["existe"], "cinq cents échéances inchangées ne doivent pas coûter cinq cents appels");
    assert.deepEqual([bilan.crees, bilan.modifies, bilan.supprimes, bilan.aJour], [0, 0, 0, 2]);
  });

  test("une fiche réenregistrée sans rien changer d'utile ne provoque aucune écriture", async () => {
    const b = banc();
    const e = jour("tache-1", "2026-10-08");
    await b.passe([e]);
    b.appels.length = 0;
    await b.passe([{ ...e, modifie: new Date("2026-10-06T09:00:00Z") }]);
    assert.deepEqual(b.appels, ["existe"]);
  });

  test("seul ce qui a changé est réécrit", async () => {
    const b = banc();
    const fixe = jour("tache-1", "2026-10-08");
    await b.passe([fixe, jour("tache-2", "2026-10-09")]);
    b.appels.length = 0;

    const bilan = await b.passe([fixe, jour("tache-2", "2026-10-15")]);
    assert.deepEqual(b.appels, ["existe", "modifier tache-2"]);
    assert.deepEqual([bilan.modifies, bilan.aJour], [1, 2]);
  });

  test("le budget borne la passe : le reste attend, les échéances les plus proches d'abord", async () => {
    const b = banc();
    const elements = [
      jour("lointaine", "2027-03-01"),
      jour("passee-ancienne", "2026-09-10"),
      jour("demain", "2026-10-07"),
      jour("passee-recente", "2026-10-05"),
      jour("aujourdhui", "2026-10-06"),
    ];
    // Deux écritures seulement : ce sont aujourd'hui et demain qui passent, PAS
    // l'échéance de l'an prochain — sans quoi « les plus récentes d'abord »
    // suffirait à tromper ce test.
    const premiere = await b.passe(elements, 2);
    assert.deepEqual(b.presentes(), ["aujourdhui", "demain"]);
    assert.deepEqual([premiere.crees, premiere.restants, premiere.aJour], [2, 3, 2]);

    // Trois appels : vérifier le calendrier, puis la lointaine, puis — les
    // échéances à venir épuisées — la plus récente des passées.
    const seconde = await b.passe(elements, 3);
    assert.deepEqual(b.presentes(), ["aujourdhui", "demain", "lointaine", "passee-recente"]);
    assert.equal(seconde.restants, 1);

    const troisieme = await b.passe(elements, 50);
    assert.deepEqual([troisieme.restants, troisieme.aJour], [0, 5]);
    assert.equal(b.evenements.size, 5, "aucune n'a été écrite deux fois en trois passes");
  });
});

describe("ce qui n'a plus lieu d'être est retiré", () => {
  test("une relance faite disparaît de l'agenda, et de la mémoire", async () => {
    const b = banc();
    await b.passe([jour("tache-1", "2026-10-08"), jour("tache-2", "2026-10-09")]);
    const bilan = await b.passe([jour("tache-2", "2026-10-09")]);
    assert.deepEqual(b.presentes(), ["tache-2"]);
    assert.deepEqual([bilan.supprimes, bilan.aJour], [1, 1]);
    assert.deepEqual([...b.lignes.keys()], ["tache-2"]);
  });

  test("les retraits passent AVANT les ajouts quand le budget manque : une échéance faite qui reste affichée ment", async () => {
    const b = banc();
    await b.passe([jour("faite", "2026-10-08")]);
    await b.passe([jour("nouvelle-1", "2026-10-09"), jour("nouvelle-2", "2026-10-10")], 2);
    assert.deepEqual(b.presentes(), [], "la seule écriture permise a servi à retirer");
  });
});

describe("⚠️  ne pas doubler : la coupure au mauvais moment", () => {
  test("coupée APRÈS la création, AVANT de la noter : la passe suivante retrouve l'événement, elle ne le recrée pas", async () => {
    const b = banc();
    b.etat.panne = "confirmer";
    await assert.rejects(b.passe([jour("tache-1", "2026-10-08")]), /coupure/);
    assert.equal(b.evenements.size, 1, "l'événement existe bel et bien chez le fournisseur");
    assert.equal(b.lignes.get("tache-1")?.evenement, null, "et nous n'en savons rien");

    b.appels.length = 0;
    const bilan = await b.passe([jour("tache-1", "2026-10-08")]);
    assert.equal(b.evenements.size, 1, "⚠️  toujours UN seul événement");
    assert.deepEqual(b.appels, ["existe", "trouver tache-1", "modifier tache-1"]);
    assert.equal(bilan.aJour, 1);
    assert.ok(b.lignes.get("tache-1")?.evenement);
  });

  test("coupée AVANT la création : la passe suivante crée, avec le MÊME numéro", async () => {
    const b = banc();
    // La ligne a été préparée, puis plus rien : ni événement, ni réponse.
    b.lignes.set("tache-1", { uid: "tache-1", evenement: null, transaction: "tx-d-origine", empreinte: "" });
    b.etat.calendrier = (await b.distant.calendrier("NØDE OS")).id;
    b.appels.length = 0;

    await b.passe([jour("tache-1", "2026-10-08")]);
    assert.deepEqual(b.appels, ["existe", "trouver tache-1", "creer tache-1"]);
    assert.equal([...b.evenements.values()][0].transaction, "tx-d-origine", "le fournisseur peut reconnaître la répétition");
  });

  test("une échéance abandonnée pendant la coupure : l'événement orphelin est cherché, puis retiré", async () => {
    const b = banc();
    b.etat.panne = "confirmer";
    await assert.rejects(b.passe([jour("tache-1", "2026-10-08")]));
    // Entre-temps, la tâche a été terminée dans NØDE OS.
    const bilan = await b.passe([]);
    assert.equal(b.evenements.size, 0, "il ne reste rien dans l'agenda");
    assert.equal(b.lignes.size, 0);
    assert.equal(bilan.supprimes, 1);
  });

  test("deux échéances de même identité dans la lecture n'en font qu'une dans l'agenda", async () => {
    const b = banc();
    await b.passe([jour("tache-1", "2026-10-08"), jour("tache-1", "2026-10-09")]);
    assert.equal(b.evenements.size, 1);
  });
});

describe("⚠️  ne pas effacer ce qui n'est pas à nous", () => {
  test("un calendrier retrouvé : nos événements sont repris, celui de la personne n'est jamais touché", async () => {
    const b = banc();
    // L'état laissé par une liaison précédente, dont nous n'avons plus la mémoire.
    b.calendriers.set("cal-ancien", "NØDE OS");
    b.evenements.set("evt-a", { calendrier: "cal-ancien", uid: "tache-1", e: null, transaction: null });
    b.evenements.set("evt-b", { calendrier: "cal-ancien", uid: "tache-perimee", e: null, transaction: null });
    // Ajouté à la main par la personne, dans ce calendrier : aucune marque.
    b.evenements.set("evt-perso", { calendrier: "cal-ancien", uid: null, e: null, transaction: null });

    const bilan = await b.passe([jour("tache-1", "2026-10-08"), jour("tache-9", "2026-10-20")]);

    assert.equal(b.calendriers.size, 1, "pas de second calendrier « NØDE OS »");
    assert.ok(b.evenements.has("evt-perso"), "⚠️  l'événement de la personne est toujours là");
    assert.equal(b.evenements.has("evt-b"), false, "notre échéance périmée est retirée");
    assert.ok(b.evenements.get("evt-a")?.e, "notre échéance retrouvée est réécrite, pas doublée");
    assert.deepEqual(b.presentes().filter(Boolean), ["tache-1", "tache-9"]);
    assert.deepEqual([bilan.crees, bilan.modifies, bilan.supprimes, bilan.aJour], [1, 1, 1, 2]);
    assert.equal(b.appels.some((a) => a.includes("evt-perso")), false);
  });

  test("deux événements retrouvés pour la même échéance : le second est un doublon, il part", async () => {
    const b = banc();
    b.calendriers.set("cal-ancien", "NØDE OS");
    b.evenements.set("evt-a", { calendrier: "cal-ancien", uid: "tache-1", e: null, transaction: null });
    b.evenements.set("evt-a-bis", { calendrier: "cal-ancien", uid: "tache-1", e: null, transaction: null });
    await b.passe([jour("tache-1", "2026-10-08")]);
    assert.deepEqual([...b.evenements.keys()], ["evt-a"]);
  });

  test("arrêter le miroir retire nos échéances, et rien d'autre", async () => {
    const b = banc();
    await b.passe([jour("tache-1", "2026-10-08"), jour("tache-2", "2026-10-09")]);
    b.evenements.set("evt-perso", { calendrier: b.etat.calendrier!, uid: null, e: null, transaction: null });

    const restants = await viderMiroir({ distant: b.distant, depot: b.depot, calendrier: b.etat.calendrier, budget: 50 });
    assert.equal(restants, 0);
    assert.deepEqual([...b.evenements.keys()], ["evt-perso"]);
    assert.equal(b.lignes.size, 0);
    assert.equal(b.calendriers.size, 1, "le calendrier reste : la personne a pu y mettre les siens");
  });

  test("le retrait aussi a un budget : ce qui reste est dit", async () => {
    const b = banc();
    await b.passe([jour("a", "2026-10-08"), jour("b", "2026-10-09"), jour("c", "2026-10-10")]);
    assert.equal(await viderMiroir({ distant: b.distant, depot: b.depot, calendrier: b.etat.calendrier, budget: 2 }), 1);
    assert.equal(b.evenements.size, 1);
  });
});

describe("ce que la personne fait dans son agenda", () => {
  test("elle supprime une échéance : rien ne la remet tant que rien ne change dans NØDE OS", async () => {
    const b = banc();
    const e = jour("tache-1", "2026-10-08");
    await b.passe([e]);
    b.evenements.clear();
    b.appels.length = 0;
    await b.passe([e]);
    assert.deepEqual(b.appels, ["existe"], "on ne vérifie pas à chaque passe que chaque événement existe encore");
  });

  test("… mais si l'échéance change, elle est toujours due : elle revient", async () => {
    const b = banc();
    await b.passe([jour("tache-1", "2026-10-08")]);
    b.evenements.clear();
    const bilan = await b.passe([jour("tache-1", "2026-10-12")]);
    assert.deepEqual(b.presentes(), ["tache-1"]);
    assert.equal(bilan.crees, 1);
  });

  test("⚠️  elle supprime le CALENDRIER : la passe s'arrête, elle ne le recrée pas dans son dos", async () => {
    const b = banc();
    await b.passe([jour("tache-1", "2026-10-08")]);
    b.calendriers.clear();
    b.evenements.clear();
    await assert.rejects(b.passe([jour("tache-1", "2026-10-08"), jour("tache-2", "2026-10-09")]), CalendrierAbsent);
    assert.equal(b.calendriers.size, 0);
  });

  test("⚠️  … et cela se sait MÊME quand rien n'a changé : l'écran ne dira pas « à jour » d'un calendrier disparu", async () => {
    const b = banc();
    const e = jour("tache-1", "2026-10-08");
    await b.passe([e]);
    b.calendriers.clear();
    b.evenements.clear();
    // Aucune écriture à faire : sans la vérification, cette passe réussirait sans parler à personne.
    await assert.rejects(b.passe([e]), CalendrierAbsent);
  });
});

describe("l'empreinte de ce qui s'écrit", () => {
  test("elle change avec tout ce qui se voit dans l'agenda", () => {
    const base = jour("tache-1", "2026-10-08");
    const e = empreinteDe(base);
    assert.notEqual(empreinteDe({ ...base, titre: "Autre" }), e);
    assert.notEqual(empreinteDe({ ...base, detail: "Autre" }), e);
    assert.notEqual(empreinteDe({ ...base, categorie: "Congé" }), e);
    assert.notEqual(empreinteDe({ ...base, occupe: true }), e);
    assert.notEqual(empreinteDe(jour("tache-1", "2026-10-09")), e);
    assert.notEqual(empreinteDe(jour("tache-1", "2026-10-08", { dernierJour: "2026-10-09" })), e);
  });

  test("⚠️  et PAS avec la date de modification de la fiche", () => {
    const base = jour("tache-1", "2026-10-08");
    assert.equal(empreinteDe({ ...base, modifie: new Date("2030-01-01T00:00:00Z") }), empreinteDe(base));
  });

  test("une journée entière et une heure précise ne se confondent pas", () => {
    const j = jour("x", "2026-10-08", { titre: "T", detail: "" });
    const h: ElementAgenda = { ...heure("x", "2026-10-08T00:00:00Z", "T"), detail: "", categorie: "Tâche" };
    assert.notEqual(empreinteDe(j), empreinteDe(h));
    assert.notEqual(empreinteDe(heure("x", "2026-10-08T08:00:00Z")), empreinteDe(heure("x", "2026-10-08T09:00:00Z")));
  });
});

describe("la phrase d'une passe", () => {
  const b = (o: Partial<{ crees: number; modifies: number; supprimes: number; restants: number; aJour: number }>) =>
    phraseDuBilan({ crees: 0, modifies: 0, supprimes: 0, restants: 0, aJour: 0, calendrier: "c", ...o });

  test("ce qu'il y a dans le calendrier, et ce que la passe vient d'y faire", () => {
    assert.equal(b({ aJour: 12 }), "12 échéances à jour dans votre calendrier.");
    assert.equal(b({ aJour: 1 }), "1 échéance à jour dans votre calendrier.");
    assert.equal(b({ aJour: 12, crees: 3, supprimes: 1 }), "12 échéances à jour dans votre calendrier (3 ajoutées, 1 retirée).");
    assert.equal(b({ aJour: 4, modifies: 1 }), "4 échéances à jour dans votre calendrier (1 corrigée).");
  });

  test("rien à afficher n'est pas une panne, et se dit autrement", () => {
    assert.equal(b({}), "Aucune échéance à afficher pour l'instant.");
    assert.equal(b({ supprimes: 2 }), "Aucune échéance à afficher pour l'instant (2 retirées).");
  });

  test("ce qui reste à écrire est annoncé : la personne ne doit pas croire qu'il en manque", () => {
    assert.equal(
      b({ aJour: 120, crees: 120, restants: 40 }),
      "120 échéances à jour dans votre calendrier (120 ajoutées). 40 restent à écrire : elles suivent dans les minutes qui viennent.",
    );
  });
});
