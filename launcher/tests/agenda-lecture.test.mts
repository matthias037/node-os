import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { sourcesOuvertes, sourcesValides, type SourceAgendaId } from "@/config/connecteurs";
import { jetonAgenda, lireJetonAgenda } from "@/lib/agenda/jeton";
import {
  congeEnElement,
  decaler,
  lireAgenda,
  relanceEnElement,
  tacheEnElement,
  type Contexte,
  type Lire,
} from "@/lib/agenda/lecture";
import { familleDuLecteur, liensAgenda } from "@/lib/agenda/liens";

/**
 * Ce qui entre dans l'agenda d'une personne, et qui peut le lire.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Un agenda relit son lien sans session : la lecture se fait avec la clé de
 * l'espace, qui voit TOUT. La seule frontière entre les échéances d'une
 * personne et celles de ses collègues est le filtre de chaque requête. Un
 * filtre oublié ne casse rien de visible — il met les relances de toute
 * l'entreprise dans l'agenda de chacun. Ces tests lisent donc les filtres
 * réellement envoyés à Frappe, source par source.
 */

process.env.LAUNCHER_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";

const CONTEXTE: Contexte = {
  domaine: "atelier.node-os.fr",
  lienDe: (chemin) => `https://atelier.node-os.fr${chemin}`,
};
const MOI = "marie@atelier-durand.fr";
const AUJOURDHUI = "2026-10-06";

// ─────────────────────────────────────────────────────────────────────────────

describe("une relance devient un événement", () => {
  test("⚠️  sans heure choisie (minuit), c'est une JOURNÉE — pas un rendez-vous à 0 h 00", () => {
    const e = relanceEnElement(
      { name: "CRM-TASK-0001", title: "Rappeler Mme Lefèvre", due_date: "2026-10-07 00:00:00", modified: "2026-10-01 10:00:00.123456" },
      CONTEXTE,
    );
    assert.ok(e?.jourEntier);
    assert.equal(e.premierJour, "2026-10-07");
    assert.equal(e.dernierJour, "2026-10-07");
    assert.equal(e.titre, "Relance : Rappeler Mme Lefèvre");
    assert.equal(e.uid, "relance-CRM-TASK-0001@atelier.node-os.fr");
  });

  test("⚠️  avec une heure, elle est celle du SITE : 9 h à Paris est 7 h en temps universel l'été, 8 h l'hiver", () => {
    const ete = relanceEnElement({ name: "T1", title: "A", due_date: "2026-10-07 09:00:00", modified: "2026-10-01 10:00:00" }, CONTEXTE);
    assert.ok(ete && !ete.jourEntier);
    assert.equal(ete.debut.toISOString(), "2026-10-07T07:00:00.000Z");
    assert.equal(ete.fin.toISOString(), "2026-10-07T07:30:00.000Z");

    const hiver = relanceEnElement({ name: "T2", title: "A", due_date: "2026-12-07 09:00:00", modified: "2026-10-01 10:00:00" }, CONTEXTE);
    assert.ok(hiver && !hiver.jourEntier);
    assert.equal(hiver.debut.toISOString(), "2026-12-07T08:00:00.000Z");
  });

  test("⚠️  le lien est RÉPÉTÉ dans la description : Google Agenda n'affiche pas la propriété URL", () => {
    const e = relanceEnElement({ name: "CRM TASK/1", title: "A", priority: "High", due_date: "2026-10-07", modified: "2026-10-01 10:00:00" }, CONTEXTE);
    assert.equal(e?.lien, "https://atelier.node-os.fr/crm/relances/CRM%20TASK%2F1");
    assert.equal(e?.detail, "Priorité haute\nOuvrir dans NØDE OS : https://atelier.node-os.fr/crm/relances/CRM%20TASK%2F1");
  });

  test("sans échéance, pas d'événement ; sans intitulé, un titre qui le dit", () => {
    assert.equal(relanceEnElement({ name: "T", title: "A", due_date: null, modified: "2026-10-01 10:00:00" }, CONTEXTE), null);
    assert.equal(relanceEnElement({ name: "T", title: "  ", due_date: "2026-10-07", modified: "2026-10-01 10:00:00" }, CONTEXTE)?.titre, "Relance : sans intitulé");
  });

  test("⚠️  la date de modification ne vaut JAMAIS « maintenant » : le fichier changerait à chaque lecture", () => {
    const e = relanceEnElement({ name: "T", title: "A", due_date: "2026-10-07", modified: "illisible" }, CONTEXTE);
    assert.equal(e?.modifie.getTime(), 0);
    const bon = relanceEnElement({ name: "T", title: "A", due_date: "2026-10-07", modified: "2026-10-01 10:00:00" }, CONTEXTE);
    assert.equal(bon?.modifie.toISOString(), "2026-10-01T08:00:00.000Z");
  });
});

describe("une tâche, un congé", () => {
  test("la tâche se pose le jour où elle doit être rendue, avec le nom de son projet", () => {
    const e = tacheEnElement(
      { name: "TASK-2026-00002", subject: "Commander les vitrages", exp_end_date: "2026-10-14", project: "PROJ-0001", priority: "Urgent", modified: "2026-10-01 10:00:00" },
      CONTEXTE,
      new Map([["PROJ-0001", "Rénovation Dupont"]]),
    );
    assert.ok(e?.jourEntier);
    assert.equal(e.premierJour, "2026-10-14");
    assert.equal(e.titre, "Échéance : Commander les vitrages");
    assert.match(e.detail ?? "", /^Projet : Rénovation Dupont\nPriorité haute\nOuvrir dans NØDE OS : /);
    assert.equal(e.occupe, undefined, "une échéance n'occupe pas la journée");
  });

  test("⚠️  le congé ne porte AUCUN motif — ni dans le titre, ni dans la description", () => {
    const ligne = {
      name: "HR-LAP-2026-00003",
      employee: "HR-EMP-00002",
      employee_name: "Paul Henry",
      from_date: "2026-10-12",
      to_date: "2026-10-16",
      half_day: 0,
      modified: "2026-10-01 10:00:00",
      // Si Frappe le rendait quand même, il ne doit pas ressortir.
      leave_type: "Congé maladie",
      description: "Opération du genou",
    };
    const mien = congeEnElement(ligne, CONTEXTE, true);
    const sien = congeEnElement(ligne, CONTEXTE, false);
    assert.equal(mien?.titre, "Congé");
    assert.equal(sien?.titre, "Absent : Paul Henry");
    for (const e of [mien, sien]) {
      assert.equal(JSON.stringify(e).includes("maladie"), false);
      assert.equal(JSON.stringify(e).includes("genou"), false);
    }
    assert.equal(mien?.occupe, true, "son propre congé rend la personne indisponible");
    assert.equal(sien?.occupe, false, "l'absence d'un collègue, non");
    assert.notEqual(mien?.uid, sien?.uid);
  });

  test("une demi-journée est dite ; un congé de plusieurs jours avec le drapeau ne l'est pas", () => {
    const base = { name: "L", employee_name: "Paul Henry", modified: "2026-10-01 10:00:00" };
    assert.equal(congeEnElement({ ...base, from_date: "2026-10-12", to_date: "2026-10-12", half_day: 1 }, CONTEXTE, true)?.titre, "Congé (demi-journée)");
    assert.equal(congeEnElement({ ...base, from_date: "2026-10-12", to_date: "2026-10-14", half_day: 1 }, CONTEXTE, true)?.titre, "Congé");
  });
});

// ─────────────────────────────────────────────────────────────────────────────

/** Un Frappe de poche : il note chaque lecture, et rend ce qu'on lui a confié. */
function frappe(donnees: Record<string, unknown[]> = {}, pannes: Record<string, number> = {}) {
  const appels: Array<{ doctype: string; filters: unknown[][]; fields: string[] }> = [];
  const lire: Lire = async <T,>(doctype: string, params: { fields: string[]; filters?: unknown }) => {
    appels.push({ doctype, filters: (params.filters ?? []) as unknown[][], fields: params.fields });
    if (pannes[doctype]) throw Object.assign(new Error(`Frappe ${pannes[doctype]}`), { status: pannes[doctype] });
    return (donnees[doctype] ?? []) as T[];
  };
  return { lire, appels };
}

const filtre = (appel: { filters: unknown[][] } | undefined, champ: string) => appel?.filters.find((f) => f[0] === champ);

describe("⚠️  chaque lecture porte le filtre de LA PERSONNE", () => {
  const toutes: SourceAgendaId[] = ["relances", "taches", "conges"];

  test("les relances : « assignée à » elle, et à faire", async () => {
    const f = frappe();
    await lireAgenda({ lire: f.lire, courriel: MOI, sources: toutes, contexte: CONTEXTE, aujourdhui: AUJOURDHUI });
    const appel = f.appels.find((a) => a.doctype === "CRM Task");
    assert.deepEqual(filtre(appel, "assigned_to"), ["assigned_to", "=", MOI]);
    assert.deepEqual(filtre(appel, "status"), ["status", "in", ["Backlog", "Todo", "In Progress"]]);
  });

  test("les tâches : son adresse ENTRE GUILLEMETS — « ann@ » ne doit pas trouver celles de « joann@ »", async () => {
    const f = frappe();
    await lireAgenda({ lire: f.lire, courriel: "ann@x.fr", sources: toutes, contexte: CONTEXTE, aujourdhui: AUJOURDHUI });
    const motif = filtre(f.appels.find((a) => a.doctype === "Task"), "_assign")?.[2] as string;
    assert.equal(motif, '%"ann@x.fr"%');
    assert.equal(/joann@x\.fr/.test(motif.replace(/%/g, "")), false);
    // Frappe range la liste ainsi : la forme cherchée s'y trouve pour l'une, pas pour l'autre.
    const cherche = motif.slice(1, -1);
    assert.ok('["ann@x.fr", "paul@x.fr"]'.includes(cherche));
    assert.equal('["joann@x.fr"]'.includes(cherche), false);
  });

  test("un tiret bas dans l'adresse n'est pas un joker", async () => {
    const f = frappe();
    await lireAgenda({ lire: f.lire, courriel: "marie_d@x.fr", sources: ["taches"], contexte: CONTEXTE, aujourdhui: AUJOURDHUI });
    assert.equal(filtre(f.appels[0], "_assign")?.[2], '%"marie\\_d@x.fr"%');
  });

  test("les congés : ceux de SA fiche salarié, validés", async () => {
    const f = frappe({ Employee: [{ name: "HR-EMP-00001" }] });
    await lireAgenda({ lire: f.lire, courriel: MOI, sources: ["conges"], contexte: CONTEXTE, aujourdhui: AUJOURDHUI });
    assert.deepEqual(filtre(f.appels.find((a) => a.doctype === "Employee"), "user_id"), ["user_id", "=", MOI]);
    const conges = f.appels.find((a) => a.doctype === "Leave Application");
    assert.deepEqual(filtre(conges, "employee"), ["employee", "in", ["HR-EMP-00001"]]);
    assert.deepEqual(filtre(conges, "status"), ["status", "=", "Approved"]);
    assert.deepEqual(filtre(conges, "docstatus"), ["docstatus", "=", 1]);
  });

  test("⚠️  sans fiche salarié, les congés ne sont PAS lus — un filtre vide rendrait ceux de tous", async () => {
    const f = frappe({ Employee: [], "Leave Application": [{ name: "L", employee_name: "Un collègue", from_date: "2026-10-12", to_date: "2026-10-13", modified: "2026-10-01 10:00:00" }] });
    const r = await lireAgenda({ lire: f.lire, courriel: MOI, sources: ["conges"], contexte: CONTEXTE, aujourdhui: AUJOURDHUI });
    assert.deepEqual(r.elements, []);
    assert.equal(f.appels.some((a) => a.doctype === "Leave Application"), false);
  });

  test("⚠️  le motif du congé n'est même pas DEMANDÉ à Frappe", async () => {
    const f = frappe({ Employee: [{ name: "E1" }] });
    await lireAgenda({ lire: f.lire, courriel: MOI, sources: ["conges", "absences"], contexte: CONTEXTE, aujourdhui: AUJOURDHUI });
    for (const a of f.appels.filter((x) => x.doctype === "Leave Application")) {
      assert.equal(a.fields.includes("leave_type"), false);
      assert.equal(a.fields.includes("description"), false);
    }
  });

  test("les absences de l'équipe excluent ses propres congés : pas deux fois le même jour", async () => {
    const f = frappe({ Employee: [{ name: "E1" }] });
    await lireAgenda({ lire: f.lire, courriel: MOI, sources: ["conges", "absences"], contexte: CONTEXTE, aujourdhui: AUJOURDHUI });
    const lectures = f.appels.filter((a) => a.doctype === "Leave Application");
    assert.equal(lectures.length, 2);
    assert.deepEqual(filtre(lectures[0], "employee"), ["employee", "in", ["E1"]]);
    assert.deepEqual(filtre(lectures[1], "employee"), ["employee", "not in", ["E1"]]);
    assert.equal(f.appels.filter((a) => a.doctype === "Employee").length, 1, "la fiche salarié n'est lue qu'une fois");
  });

  test("une source non demandée n'est pas lue du tout", async () => {
    const f = frappe();
    await lireAgenda({ lire: f.lire, courriel: MOI, sources: ["relances"], contexte: CONTEXTE, aujourdhui: AUJOURDHUI });
    assert.deepEqual(f.appels.map((a) => a.doctype), ["CRM Task"]);
  });
});

describe("la fenêtre de dates", () => {
  test("un mois en arrière, treize en avant", async () => {
    const f = frappe();
    await lireAgenda({ lire: f.lire, courriel: MOI, sources: ["relances", "taches"], contexte: CONTEXTE, aujourdhui: AUJOURDHUI });
    const relances = f.appels.find((a) => a.doctype === "CRM Task")!.filters.filter((x) => x[0] === "due_date");
    assert.deepEqual(relances, [
      ["due_date", ">=", "2026-09-05"],
      ["due_date", "<=", "2027-11-10 23:59:59"],
    ]);
    assert.equal(decaler("2026-03-01", -1), "2026-02-28");
    assert.equal(decaler("2026-12-31", 1), "2027-01-01");
  });
});

describe("⚠️  une panne n'est PAS un agenda vide", () => {
  test("Frappe ne répond pas (5xx) : l'erreur remonte — la route répondra 503 et l'agenda gardera sa copie", async () => {
    const f = frappe({}, { "CRM Task": 502 });
    await assert.rejects(lireAgenda({ lire: f.lire, courriel: MOI, sources: ["relances", "taches"], contexte: CONTEXTE, aujourdhui: AUJOURDHUI }));
  });

  test("une erreur sans statut (réseau coupé) remonte aussi", async () => {
    const lire: Lire = async () => {
      throw new Error("ECONNREFUSED");
    };
    await assert.rejects(lireAgenda({ lire, courriel: MOI, sources: ["relances"], contexte: CONTEXTE, aujourdhui: AUJOURDHUI }));
  });

  test("un refus DURABLE (doctype absent, droit manquant) écarte la source sans emporter les autres", async () => {
    const f = frappe(
      { "CRM Task": [{ name: "T1", title: "A", due_date: "2026-10-07", modified: "2026-10-01 10:00:00" }] },
      { Task: 404 },
    );
    const r = await lireAgenda({ lire: f.lire, courriel: MOI, sources: ["relances", "taches"], contexte: CONTEXTE, aujourdhui: AUJOURDHUI });
    assert.deepEqual(r.ecartees, ["taches"]);
    assert.equal(r.elements.length, 1);
  });

  test("⚠️  TOUTES les sources refusées : ce n'est plus une source fermée, c'est une panne — l'agenda ne se vide pas", async () => {
    // Le site introuvable (404 partout), ou le compte de service sans aucun droit (403 partout).
    for (const statut of [403, 404]) {
      const f = frappe({}, { "CRM Task": statut, Task: statut, Employee: statut });
      await assert.rejects(lireAgenda({ lire: f.lire, courriel: MOI, sources: ["relances", "taches", "conges"], contexte: CONTEXTE, aujourdhui: AUJOURDHUI }), `statut ${statut}`);
    }
    // Une seule source demandée, et refusée : même chose.
    const seule = frappe({}, { Task: 403 });
    await assert.rejects(lireAgenda({ lire: seule.lire, courriel: MOI, sources: ["taches"], contexte: CONTEXTE, aujourdhui: AUJOURDHUI }));
  });

  test("⚠️  une clé refusée (401) ou une requête jugée fausse (400, 417) ne sont jamais « une source fermée »", async () => {
    for (const statut of [400, 401, 417]) {
      const f = frappe({ "CRM Task": [{ name: 1, title: "A", due_date: "2026-10-07", modified: "2026-10-01 10:00:00" }] }, { Task: statut });
      await assert.rejects(lireAgenda({ lire: f.lire, courriel: MOI, sources: ["relances", "taches"], contexte: CONTEXTE, aujourdhui: AUJOURDHUI }), `statut ${statut}`);
    }
  });

  test("trop de requêtes (429) ou délai dépassé (408) ne sont PAS des refus durables", async () => {
    for (const statut of [408, 429]) {
      const f = frappe({}, { "CRM Task": statut });
      await assert.rejects(lireAgenda({ lire: f.lire, courriel: MOI, sources: ["relances"], contexte: CONTEXTE, aujourdhui: AUJOURDHUI }));
    }
  });
});

describe("ce qui sort de la lecture complète", () => {
  test("les trois sources ensemble, avec le projet nommé", async () => {
    const f = frappe({
      "CRM Task": [{ name: "T1", title: "Rappeler", due_date: "2026-10-07 14:30:00", modified: "2026-10-01 10:00:00" }],
      Task: [{ name: "TASK-1", subject: "Poser", exp_end_date: "2026-10-09", project: "PROJ-0001", modified: "2026-10-01 10:00:00" }],
      Project: [{ name: "PROJ-0001", project_name: "Rénovation Dupont" }],
      Employee: [{ name: "E1" }],
      "Leave Application": [{ name: "L1", employee: "E1", employee_name: "Marie Durand", from_date: "2026-10-19", to_date: "2026-10-23", modified: "2026-10-01 10:00:00" }],
    });
    const r = await lireAgenda({ lire: f.lire, courriel: MOI, sources: ["relances", "taches", "conges"], contexte: CONTEXTE, aujourdhui: AUJOURDHUI });
    assert.deepEqual(r.elements.map((e) => e.titre), ["Relance : Rappeler", "Échéance : Poser", "Congé"]);
    assert.match(r.elements[1].detail ?? "", /Projet : Rénovation Dupont/);
    assert.deepEqual(filtre(f.appels.find((a) => a.doctype === "Project"), "name"), ["name", "in", ["PROJ-0001"]]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────

describe("ce qu'une personne a le droit de mettre dans son agenda", () => {
  test("le forfait : sans le module, la source n'est pas proposée", () => {
    const cles = (plan: "freemium" | "starter") => sourcesOuvertes({ plan, estDirigeant: false, ecransRetires: [] }).map((s) => s.cle);
    assert.deepEqual(cles("freemium"), ["relances"]);
    // « Mes rendez-vous » suit la messagerie, qui n'est pas dans l'offre gratuite.
    // « Mon planning » suit les Projets, où vit le planning d'équipe.
    assert.deepEqual(cles("starter"), ["rendezvous", "planning", "relances", "taches", "conges"]);
  });

  test("⚠️  les absences de l'équipe sont réservées au Dirigeant", () => {
    const pour = (estDirigeant: boolean) => sourcesOuvertes({ plan: "starter", estDirigeant, ecransRetires: [] }).map((s) => s.cle);
    assert.equal(pour(false).includes("absences"), false);
    assert.equal(pour(true).includes("absences"), true);
  });

  test("⚠️  un écran retiré à la personne retire la source avec lui", () => {
    const cles = sourcesOuvertes({ plan: "starter", estDirigeant: false, ecransRetires: ["crm/relances", "rh/conges"] }).map((s) => s.cle);
    // Ses propres rendez-vous et son planning ne dépendent d'aucun écran : ils restent.
    assert.deepEqual(cles, ["rendezvous", "planning", "taches"]);
  });

  test("seules des clés connues sont gardées, sans doublon, dans l'ordre du registre", () => {
    assert.deepEqual(sourcesValides(["taches", "relances", "taches", "salaires", 4]), ["relances", "taches"]);
    assert.deepEqual(sourcesValides("relances"), []);
    assert.deepEqual(sourcesValides(null), []);
  });
});

// ─────────────────────────────────────────────────────────────────────────────

describe("le lien d'agenda", () => {
  const ENTREPRISE = "11111111-2222-4333-8444-555555555555";
  const PERSONNE = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

  test("il se relit, et rend exactement ce qu'il porte", () => {
    const jeton = jetonAgenda(ENTREPRISE, PERSONNE, 3);
    assert.deepEqual(lireJetonAgenda(jeton), { tenantId: ENTREPRISE, userId: PERSONNE, version: 3 });
    assert.match(jeton, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{32}$/, "que des caractères qui tiennent dans une adresse");
    assert.ok(jeton.length < 100);
  });

  test("⚠️  un caractère changé, n'importe où, et il ne vaut plus rien", () => {
    const jeton = jetonAgenda(ENTREPRISE, PERSONNE, 1);
    for (let i = 0; i < jeton.length; i++) {
      if (jeton[i] === ".") continue;
      const autre = jeton[i] === "A" ? "B" : "A";
      assert.equal(lireJetonAgenda(jeton.slice(0, i) + autre + jeton.slice(i + 1)), null, `position ${i}`);
    }
  });

  test("⚠️  le sceau d'un lien ne vaut pas pour une autre personne, ni pour une autre version", () => {
    const [, sceau] = jetonAgenda(ENTREPRISE, PERSONNE, 1).split(".");
    const [corpsAutre] = jetonAgenda(ENTREPRISE, "ffffffff-bbbb-4ccc-8ddd-eeeeeeeeeeee", 1).split(".");
    const [corpsV2] = jetonAgenda(ENTREPRISE, PERSONNE, 2).split(".");
    assert.equal(lireJetonAgenda(`${corpsAutre}.${sceau}`), null);
    assert.equal(lireJetonAgenda(`${corpsV2}.${sceau}`), null);
  });

  test("un lien signé avec une autre clé est refusé", () => {
    const jeton = jetonAgenda(ENTREPRISE, PERSONNE, 1);
    process.env.LAUNCHER_ENCRYPTION_KEY = "ffffffffffffffffffffffffffffffff";
    try {
      assert.equal(lireJetonAgenda(jeton), null);
    } finally {
      process.env.LAUNCHER_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef";
    }
  });

  test("n'importe quoi d'autre qu'un lien est refusé sans lever", () => {
    for (const faux of ["", ".", "abc", "abc.def", "a".repeat(500), `${"A".repeat(48)}.${"A".repeat(32)}`]) {
      assert.equal(lireJetonAgenda(faux), null, faux.slice(0, 20));
    }
  });

  test("des identifiants qui n'en sont pas ne produisent pas de lien", () => {
    assert.throws(() => jetonAgenda("pas-un-uuid", PERSONNE, 1));
    assert.throws(() => jetonAgenda(ENTREPRISE, PERSONNE, 0));
  });
});

describe("les liens « ajouter à mon agenda »", () => {
  const adresse = "https://atelier.node-os.fr/api/agenda/AbC-_123.xyz/agenda.ics";
  const liens = liensAgenda(adresse, "NØDE OS — Atelier Durand & fils");

  test("Google : l'adresse en webcal, telle quelle", () => {
    assert.equal(liens.google, "https://calendar.google.com/calendar/r?cid=webcal://atelier.node-os.fr/api/agenda/AbC-_123.xyz/agenda.ics");
    // La forme est une adresse valable : elle se relit, et rend l'adresse d'abonnement.
    assert.equal(new URL(liens.google).searchParams.get("cid"), liens.webcal);
  });

  test("Outlook : deux liens, l'adresse et le nom encodés", () => {
    for (const [lien, hote] of [[liens.outlookPersonnel, "outlook.live.com"], [liens.outlookProfessionnel, "outlook.office.com"]] as const) {
      const u = new URL(lien);
      assert.equal(u.hostname, hote);
      assert.equal(u.pathname, "/calendar/0/addfromweb");
      assert.equal(u.searchParams.get("url"), adresse);
      assert.equal(u.searchParams.get("name"), "NØDE OS — Atelier Durand & fils", "l'esperluette du nom ne coupe pas l'adresse");
    }
  });

  test("Apple et les autres : le protocole que les applications d'agenda ouvrent", () => {
    assert.equal(liens.webcal, "webcal://atelier.node-os.fr/api/agenda/AbC-_123.xyz/agenda.ics");
    assert.equal(liens.https, adresse);
  });
});

describe("qui vient de lire le lien", () => {
  test("la famille de l'agenda, et rien de plus précis", () => {
    assert.equal(familleDuLecteur("Google-Calendar-Importer"), "Google Agenda");
    assert.equal(familleDuLecteur("Microsoft Office/16.0 (Microsoft Outlook 16.0.17328; Pro)"), "Outlook");
    assert.equal(familleDuLecteur("iOS/17.5.1 (21F90) dataaccessd/1.0"), "Calendrier d'Apple");
    assert.equal(familleDuLecteur("macOS/14.5 (23F79) CalendarAgent/1250"), "Calendrier d'Apple");
    assert.equal(familleDuLecteur("Mozilla/5.0 (X11; Linux) Thunderbird/128.0"), "Thunderbird");
  });

  test("⚠️  un navigateur est dit comme tel — ouvrir son lien pour voir n'est pas « mon agenda est passé »", () => {
    assert.equal(familleDuLecteur("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15"), "un navigateur");
  });

  test("un client inconnu ou muet reste une application d'agenda", () => {
    assert.equal(familleDuLecteur("curl/8.7.1"), "une application d'agenda");
    assert.equal(familleDuLecteur(null), "une application d'agenda");
  });
});
