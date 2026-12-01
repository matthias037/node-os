import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { calendrier, echapper, instantIcs, jourIcs, lendemain, plier, type ElementAgenda } from "@/lib/agenda/ics";

/**
 * Le calendrier auquel Google Agenda, Outlook et Apple s'abonnent.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Un agenda qui ne comprend pas un fichier ne dit rien : il affiche un
 * calendrier vide, ou garde sa dernière copie. Personne n'écrit au support pour
 * dire « ma ligne fait 76 octets ». Chaque règle du format qui casse un
 * abonnement en silence est donc tenue ici, et le fichier complet est relu par
 * un lecteur écrit à part (`relire`), qui ne partage rien avec le code qui
 * l'écrit.
 */

const MODIFIE = new Date("2026-10-01T08:00:00Z");

const relance: ElementAgenda = {
  uid: "relance-CRM-TASK-0001@atelier.node-os.fr",
  titre: "Relance : rappeler Mme Lefèvre, devis cuisine; portes",
  detail: "Priorité haute\nOuvrir dans NØDE OS : https://atelier.node-os.fr/crm/relances/CRM-TASK-0001",
  lien: "https://atelier.node-os.fr/crm/relances/CRM-TASK-0001",
  categorie: "Relance",
  modifie: MODIFIE,
  jourEntier: false,
  debut: new Date("2026-10-07T07:00:00Z"),
  fin: new Date("2026-10-07T07:30:00Z"),
};

const conge: ElementAgenda = {
  uid: "conge-HR-LAP-2026-00003@atelier.node-os.fr",
  titre: "Congé",
  modifie: MODIFIE,
  occupe: true,
  jourEntier: true,
  premierJour: "2026-10-12",
  dernierJour: "2026-10-16",
};

/**
 * Un lecteur du format, écrit sans regarder l'écrivain.
 *
 * Il refuse ce qu'un agenda strict refuse : une fin de ligne nue, une ligne de
 * plus de 75 octets, une suite sans son espace. Puis il déplie et range les
 * propriétés par bloc.
 */
function relire(texte: string): { calendrier: Map<string, string>; evenements: Array<Map<string, string>> } {
  assert.ok(texte.endsWith("\r\n"), "le fichier finit par CR LF");
  assert.equal(texte.replace(/\r\n/g, "").includes("\n"), false, "aucun LF sans son CR");
  assert.equal(texte.replace(/\r\n/g, "").includes("\r"), false, "aucun CR sans son LF");

  const physiques = texte.split("\r\n").slice(0, -1);
  for (const l of physiques) {
    assert.ok(Buffer.byteLength(l, "utf8") <= 75, `ligne de ${Buffer.byteLength(l, "utf8")} octets : « ${l} »`);
    assert.notEqual(l, "", "aucune ligne vide");
  }

  const logiques: string[] = [];
  for (const l of physiques) {
    if (l.startsWith(" ")) {
      assert.ok(logiques.length > 0, "une suite ne peut pas ouvrir le fichier");
      logiques[logiques.length - 1] += l.slice(1);
    } else {
      logiques.push(l);
    }
  }

  const cal = new Map<string, string>();
  const evenements: Array<Map<string, string>> = [];
  let courant: Map<string, string> | null = null;
  for (const l of logiques) {
    const deuxPoints = l.indexOf(":");
    assert.ok(deuxPoints > 0, `propriété sans valeur : « ${l} »`);
    const nom = l.slice(0, deuxPoints);
    const valeur = l.slice(deuxPoints + 1);
    if (nom === "BEGIN" && valeur === "VEVENT") {
      assert.equal(courant, null, "pas d'événement dans un événement");
      courant = new Map();
    } else if (nom === "END" && valeur === "VEVENT") {
      assert.ok(courant, "END:VEVENT sans BEGIN");
      evenements.push(courant);
      courant = null;
    } else {
      (courant ?? cal).set(nom, valeur);
    }
  }
  assert.equal(courant, null, "chaque événement est refermé");
  return { calendrier: cal, evenements };
}

/** Défait l'échappement d'un texte, comme le fait un agenda. */
const lu = (t: string) => t.replace(/\\n/g, "\n").replace(/\\([\\;,])/g, "$1");

describe("les quatre règles qui cassent un abonnement en silence", () => {
  test("⚠️  le texte : barre, point-virgule et virgule s'échappent, le retour à la ligne s'écrit", () => {
    assert.equal(echapper("a;b,c\\d"), "a\\;b\\,c\\\\d");
    assert.equal(echapper("ligne 1\nligne 2\r\nligne 3"), "ligne 1\\nligne 2\\nligne 3");
    // Les deux-points ne s'échappent PAS dans un texte : « Relance : … » reste lisible.
    assert.equal(echapper("Relance : devis"), "Relance : devis");
    assert.equal(lu(echapper("a;b,c\\d\ne")), "a;b,c\\d\ne");
  });

  test("⚠️  75 OCTETS, pas 75 caractères : « é » en compte deux, un emoji quatre", () => {
    const longue = `SUMMARY:${"é".repeat(60)}`;
    assert.equal(longue.length, 68, "68 caractères : sous la limite si l'on comptait mal");
    assert.equal(Buffer.byteLength(longue), 128);
    const pliee = plier(longue);
    for (const l of pliee.split("\r\n")) assert.ok(Buffer.byteLength(l, "utf8") <= 75, l);
    assert.equal(pliee.split("\r\n").map((l, i) => (i === 0 ? l : l.slice(1))).join(""), longue, "rien n'est perdu");
    assert.ok(pliee.split("\r\n").slice(1).every((l) => l.startsWith(" ")), "chaque suite commence par une espace");
  });

  test("⚠️  jamais au milieu d'un caractère — ni d'un accent, ni d'un emoji", () => {
    for (const debut of ["", "a", "ab", "abc"]) {
      const pliee = plier(`X:${debut}${"🎉é€".repeat(30)}`);
      for (const l of pliee.split("\r\n")) {
        assert.equal(Buffer.from(l, "utf8").toString("utf8"), l);
        assert.equal(l.includes("�"), false, "aucun caractère de remplacement");
        // Une paire de substitution coupée laisserait une moitié isolée.
        assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(l), false);
      }
    }
    assert.equal(plier("COURTE:ligne"), "COURTE:ligne", "une ligne courte n'est pas touchée");
    assert.equal(Buffer.byteLength(plier("X".repeat(75))), 75, "75 octets tout juste tiennent sur une ligne");
    assert.equal(plier("X".repeat(76)), `${"X".repeat(75)}\r\n X`);
  });

  test("⚠️  la fin d'un jour entier est EXCLUE : un congé du 12 au 16 s'écrit « du 12 au 17 »", () => {
    const { evenements } = relire(calendrier({ nom: "Essai", elements: [conge] }));
    assert.equal(evenements[0].get("DTSTART;VALUE=DATE"), "20261012");
    assert.equal(evenements[0].get("DTEND;VALUE=DATE"), "20261017");
    // Un seul jour : il finit le lendemain.
    const unJour = relire(calendrier({ nom: "Essai", elements: [{ ...conge, dernierJour: "2026-10-12" }] }));
    assert.equal(unJour.evenements[0].get("DTEND;VALUE=DATE"), "20261013");
  });
});

describe("les dates", () => {
  test("un instant s'écrit en temps universel, un jour sans heure", () => {
    assert.equal(instantIcs(new Date("2026-10-07T07:05:09Z")), "20261007T070509Z");
    assert.equal(jourIcs("2026-10-07"), "20261007");
    assert.equal(jourIcs("2026-10-07 00:00:00"), "20261007");
  });

  test("ce qui a la forme d'un jour sans en être un n'entre pas dans le fichier", () => {
    assert.equal(jourIcs("2026-02-30"), null);
    assert.equal(jourIcs("07/10/2026"), null);
    assert.equal(jourIcs(""), null);
  });

  test("le lendemain passe les mois, les années et les 29 février", () => {
    assert.equal(lendemain("2026-10-31"), "2026-11-01");
    assert.equal(lendemain("2026-12-31"), "2027-01-01");
    assert.equal(lendemain("2028-02-28"), "2028-02-29");
    assert.equal(lendemain("2027-02-28"), "2027-03-01");
  });
});

describe("le fichier complet, relu par un lecteur strict", () => {
  const texte = calendrier({
    nom: "NØDE OS — Menuiserie Lefèvre, père & fils",
    description: "Vos échéances NØDE OS.",
    elements: [conge, relance],
  });
  const { calendrier: cal, evenements } = relire(texte);

  test("l'en-tête porte ce qu'un agenda exige, et le nom sous ses deux formes", () => {
    assert.ok(texte.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:"));
    assert.ok(texte.endsWith("END:VCALENDAR\r\n"));
    assert.equal(cal.get("VERSION"), "2.0");
    assert.equal(cal.get("METHOD"), "PUBLISH");
    assert.equal(lu(cal.get("X-WR-CALNAME") ?? ""), "NØDE OS — Menuiserie Lefèvre, père & fils");
    assert.equal(cal.get("NAME"), cal.get("X-WR-CALNAME"));
  });

  test("chaque événement a une identité, une date de pose et un début", () => {
    assert.equal(evenements.length, 2);
    for (const e of evenements) {
      assert.ok(e.get("UID"), "UID");
      assert.match(e.get("DTSTAMP") ?? "", /^\d{8}T\d{6}Z$/);
      assert.ok(e.get("DTSTART") ?? e.get("DTSTART;VALUE=DATE"), "DTSTART");
      assert.ok(e.get("SUMMARY"), "SUMMARY");
    }
  });

  test("la relance : à l'heure dite, en temps universel, et le titre se relit intact", () => {
    const e = evenements.find((x) => x.get("UID")?.startsWith("relance-"))!;
    assert.equal(e.get("DTSTART"), "20261007T070000Z");
    assert.equal(e.get("DTEND"), "20261007T073000Z");
    assert.equal(lu(e.get("SUMMARY") ?? ""), "Relance : rappeler Mme Lefèvre, devis cuisine; portes");
    assert.equal(
      lu(e.get("DESCRIPTION") ?? ""),
      "Priorité haute\nOuvrir dans NØDE OS : https://atelier.node-os.fr/crm/relances/CRM-TASK-0001",
    );
    assert.equal(e.get("URL"), "https://atelier.node-os.fr/crm/relances/CRM-TASK-0001");
  });

  test("⚠️  une échéance ne rend pas la personne « occupée » ; son congé, si", () => {
    assert.equal(evenements.find((x) => x.get("UID")?.startsWith("relance-"))!.get("TRANSP"), "TRANSPARENT");
    assert.equal(evenements.find((x) => x.get("UID")?.startsWith("conge-"))!.get("TRANSP"), "OPAQUE");
  });
});

describe("ce qui permet de répondre « rien n'a changé »", () => {
  test("⚠️  deux lectures du même état rendent le MÊME texte, quel que soit l'ordre des lignes de Frappe", () => {
    const a = calendrier({ nom: "N", elements: [conge, relance] });
    const b = calendrier({ nom: "N", elements: [relance, conge] });
    assert.equal(a, b);
    // Et rien n'y dépend de l'heure courante : aucune date du jour dans le texte.
    assert.equal(a.includes(String(new Date().getUTCFullYear() + 1)), false);
  });

  test("une modification du document, elle, change le texte", () => {
    const avant = calendrier({ nom: "N", elements: [relance] });
    const apres = calendrier({ nom: "N", elements: [{ ...relance, modifie: new Date("2026-10-02T08:00:00Z") }] });
    assert.notEqual(avant, apres);
  });
});

describe("ce qui ne doit pas emporter le fichier entier", () => {
  test("un élément sans date valable est laissé de côté, les autres restent", () => {
    const casse: ElementAgenda = { ...conge, uid: "casse", premierJour: "pas une date", dernierJour: "non plus" };
    const { evenements } = relire(calendrier({ nom: "N", elements: [casse, relance] }));
    assert.deepEqual(evenements.map((e) => e.get("UID")), ["relance-CRM-TASK-0001@atelier.node-os.fr"]);
  });

  test("⚠️  une fin avant le début est ramenée au début — une durée négative fait refuser le fichier par Outlook", () => {
    const { evenements } = relire(
      calendrier({ nom: "N", elements: [{ ...conge, premierJour: "2026-10-16", dernierJour: "2026-10-12" }] }),
    );
    assert.equal(evenements[0].get("DTSTART;VALUE=DATE"), "20261016");
    assert.equal(evenements[0].get("DTEND;VALUE=DATE"), "20261017");

    const horaire = relire(calendrier({ nom: "N", elements: [{ ...relance, fin: new Date("2026-10-07T06:00:00Z") }] }));
    assert.equal(horaire.evenements[0].get("DTEND"), "20261007T073000Z", "une demi-heure, à défaut d'une fin valable");
  });

  test("un identifiant exotique devient un identifiant sûr, et reste distinct", () => {
    const { evenements } = relire(
      calendrier({
        nom: "N",
        elements: [
          { ...conge, uid: "conge-Congé d'été/2026 #1@atelier.node-os.fr" },
          { ...conge, uid: "conge-Congé d'été/2026 #2@atelier.node-os.fr" },
        ],
      }),
    );
    const uids = evenements.map((e) => e.get("UID"));
    assert.equal(new Set(uids).size, 2);
    for (const u of uids) assert.match(u ?? "", /^[A-Za-z0-9@._-]+$/);
  });

  test("un calendrier sans aucun élément reste un calendrier valable", () => {
    const { evenements, calendrier: cal } = relire(calendrier({ nom: "Vide", elements: [] }));
    assert.equal(evenements.length, 0);
    assert.equal(cal.get("VERSION"), "2.0");
  });
});
