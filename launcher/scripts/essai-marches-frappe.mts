/**
 * Essai de « Suivre un marché public », d'« Ajouter à mes interlocuteurs » et de
 * « Compléter » une fiche depuis le registre — contre un VRAI Frappe : celui du
 * poste de développement, et lui seul.
 *
 * ── Pourquoi il existe ──────────────────────────────────────────────────────
 *
 * `npm test` éprouve « Suivre » contre un CRM de papier. Or ce que « Suivre »
 * écrit, il l'écrit chez Frappe : une affaire, sa note, et une relance par
 * étape de la réponse. Un champ que Frappe ignore en silence, une date qu'il
 * refuse, une priorité qui n'est pas dans sa liste ne se voient que là. Il en
 * va de même du contact de l'avis recopié au carnet : Frappe refuse en entier
 * un contact dont le téléphone ou un champ de texte sort de ses bornes. Et de
 * « Compléter » : l'effectif est un CHOIX dont Frappe tient la liste, l'adresse
 * va dans des champs que le site peut ne pas porter, la note revient dans le
 * HTML que Frappe a bien voulu garder.
 *
 * Ici, les VRAIES fonctions (`creerLAffaire`, `lib/marches/suivre.ts` ;
 * `inscrireAuCarnet`, `lib/marches/carnet.ts` ; `ajouterALaFiche`,
 * `lib/registre/gestes.ts`) écrivent dans un vrai site par la vraie API ; puis
 * tout est relu comme l'écran le relira (`PanneauRelances`, `PanneauNotes`,
 * `PanneauInterlocuteurs`).
 *
 * Et la VEILLE (`lib/marches/veille`) : quand l'acheteur rectifie l'avis, la
 * tâche de fond recale l'affaire et ses relances. Sa passe tourne ici avec ses
 * vrais gestes sur le CRM (`gestesDuCrm`) — c'est le chemin même de la
 * production, compte de service compris. Seuls le BOAMP et la base sont de
 * papier : les suites sont inventées, et ce que la passe « retient » est gardé
 * en mémoire.
 *
 * ── Ce qu'il ne prouve pas ──────────────────────────────────────────────────
 *
 * Il écrit avec le compte de SERVICE. À l'écran, c'est la session de la
 * personne qui écrit : ses droits à elle (créer une affaire, une relance) ne
 * sont pas éprouvés ici. Ce qui l'est : ce que Frappe accepte, et ce qu'il en
 * garde.
 *
 * ── Lancement ───────────────────────────────────────────────────────────────
 *
 *     cd "chemin/vers/node-os" && ./ops/essai-marches-frappe.sh
 *
 * ⚠️  Il REFUSE toute adresse qui n'est pas celle du poste. Tout ce qu'il crée
 *     porte sa marque dans le nom de l'acheteur, et il le retire en finissant —
 *     que l'essai réussisse ou non.
 */

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { RESSOURCES_CRM } from "@/config/crm";
import { CHAMP_ADRESSE, CHAMP_CODE_POSTAL, CHAMP_VILLE } from "@/config/crm-champs";
import { activitesDeNote } from "@/lib/atelier/activite";
import { callMethodOnTarget, createDocOnTarget, deleteDocOnTarget, getDocOnTarget, listDocsOnTarget, updateDocOnTarget } from "@/lib/frappe-sync/frappe-writer";
import { lireAnnonce } from "@/lib/marches/annonce";
import { inscrireAuCarnet, type Carnet } from "@/lib/marches/carnet";
import { lireDossier } from "@/lib/marches/dossier";
import { ACTIONS, cleDeLaRelance, echeancesDuPlan, etapesDeReponse, type CleDEtape } from "@/lib/marches/etapes";
import type { Suite } from "@/lib/marches/suites";
import { creerLAffaire, type Ecritures } from "@/lib/marches/suivre";
import type { MotifDeSuite, SuiviVeille } from "@/lib/marches/suivis";
import { veillerSurLEspace, type Atelier } from "@/lib/marches/veille/passe";
import { gestesDuCrm } from "@/lib/marches/veille/service";
import { lireCandidat } from "@/lib/registre/candidat";
import { TITRE_DE_LA_NOTE, sirenDesNotes } from "@/lib/registre/completer";
import { ajouterALaFiche, sirenConnu, type Ecritures as EcrituresDuRegistre } from "@/lib/registre/gestes";
import { ACTIVITES } from "@/lib/registre/nomenclatures";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";

function variable(nom: string): string {
  const valeur = process.env[nom];
  if (!valeur) throw new Error(`${nom} manquant`);
  return valeur;
}

const baseUrl = variable("ESSAI_FRAPPE_URL");
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(baseUrl)) {
  throw new Error("Cet essai n'écrit que dans le Frappe du poste de développement (http://127.0.0.1:… ou http://localhost:…).");
}
const target: FrappeTarget = { baseUrl, site: variable("ESSAI_FRAPPE_SITE"), apiKey: variable("ESSAI_FRAPPE_CLE"), apiSecret: variable("ESSAI_FRAPPE_SECRET"), dedicated: true };

let reussies = 0;
async function verifier(libelle: string, essai: () => Promise<void> | void): Promise<void> {
  await essai();
  reussies += 1;
  console.log(`   ✔ ${libelle}`);
}

const MARQUE = `essai-marches-${randomBytes(4).toString("hex")}`;
const ACHETEUR = `Commune d'Essai (${MARQUE})`;

// Un avis national inventé, dans la forme réelle : une visite obligatoire, donc huit étapes.
const annonce = lireAnnonce({
  idweb: "26-90001",
  objet: "Entretien des espaces <verts> & des stades",
  nomacheteur: ACHETEUR,
  dateparution: "2026-10-09",
  datelimitereponse: "2026-11-06T12:00:00+00:00",
  code_departement: ["14"],
  descripteur_code: ["222"],
  type_marche: ["SERVICES"],
  famille: "FNS",
  url_avis: "https://www.boamp.fr/pages/avis/?q=idweb:26-90001",
})!;
const dossier = lireDossier({
  FNSimple: {
    organisme: { nomOfficiel: ACHETEUR, ville: "Port-Inventé", cp: "14000" },
    initial: {
      communication: { urlDocConsul: "https://marches.example/consultation/22", nomContact: "ESSAIMARCHES Camille", adresseMailContact: `${MARQUE}@agent.example`, telContact: "02 61 91 00 22 / 02 61 91 00 23" },
      procedure: { capaciteTech: "Références de moins de trois ans", dateReceptionOffres: "2026-11-06T12:00:00", variantes: { non: "" }, criteresAttrib: "Prix 60 %, valeur <technique> 40 %" },
      natureMarche: { intitule: "Entretien des espaces verts", dureeMois: "36" },
      informComplementaire: { oui: { visiteDetail: "Visite des sites le mardi, sur rendez-vous." } },
    },
  },
});
const etapes = etapesDeReponse({ dossier, annonce, aujourdHui: "2026-10-12" });

/** Ce que l'écran fait par le navigateur, fait ici par la vraie API : mêmes documents, mêmes champs. */
const crees: Array<[string, string]> = [];
const ecritures: Ecritures = {
  creer: async (doctype, doc) => {
    const name = await createDocOnTarget(target, doctype, doc);
    crees.push([doctype, name]);
    return { name };
  },
  lister: (doctype, options) => listDocsOnTarget<{ name: string }>(target, doctype, { fields: options.champs, filters: options.filtres, limit: options.limite }),
};

/** Le carnet, par la vraie API : mêmes documents, et la même méthode du CRM pour rattacher (`ajouterInterlocuteur`, `lib/erp/api.ts`). */
const carnet: Carnet = {
  creer: ecritures.creer,
  lister: ecritures.lister,
  lire: async (doctype, nom) => (await getDocOnTarget<Record<string, unknown>>(target, doctype, nom)) ?? {},
  rattacher: async (affaire, contact) => {
    await callMethodOnTarget(target, "crm.fcrm.doctype.crm_deal.crm_deal.add_contact", { deal: affaire, contact });
  },
};

/* ───────────── « Compléter » depuis le registre (`lib/registre`) ───────────── */

/** Ce que l'écran fait par le navigateur (`lib/registre/gestes.ts`), fait ici par la vraie API. */
const gestes: EcrituresDuRegistre = {
  creer: ecritures.creer,
  lister: (doctype, o) => listDocsOnTarget<{ name: string } & Record<string, unknown>>(target, doctype, { fields: o.champs, filters: o.filtres, orderBy: o.triPar ? `${o.triPar} ${o.sens ?? "desc"}` : undefined, limit: o.limite }),
  mettreAJour: (doctype, nom, doc) => updateDocOnTarget(target, doctype, nom, doc),
};

/** Les six choix d'« Effectif » que NOS écrans proposent : Frappe doit les accepter tous. */
const TAILLES = RESSOURCES_CRM.find((r) => r.slug === "pistes")!.champsOptionnels!.find((c) => c.nom === "no_of_employees")!.choix!.map((c) => c.valeur);

// Une entreprise inventée, dans la forme que rend le registre. La marque est dans sa RUE : elle se retrouve ainsi dans
// l'adresse de la piste et dans la note, et le ménage sait les reconnaître.
const RUE = `3 RUE DE L'ESSAI ${MARQUE.toUpperCase()}`;
const entreprise = lireCandidat({
  siren: "900000001",
  nom_complet: "MENUISERIE D'ESSAI",
  nature_juridique: "5499",
  activite_principale: "43.32A",
  // « 20 à 49 salariés » : PAS la case que Frappe pose d'office sur une fiche neuve (« 1-10 »).
  tranche_effectif_salarie: "12",
  annee_tranche_effectif_salarie: "2023",
  date_creation: "1998-04-01",
  etat_administratif: "A",
  statut_diffusion: "O",
  nombre_etablissements_ouverts: 2,
  siege: { siret: "90000000100012", adresse: `${RUE} 14400 BOURG-TEMOIN`, numero_voie: "3", type_voie: "RUE", libelle_voie: `DE L'ESSAI ${MARQUE.toUpperCase()}`, code_postal: "14400", libelle_commune: "BOURG-TEMOIN", departement: "14" },
  dirigeants: [{ prenoms: "CAMILLE", nom: "ESSAIMARCHES", qualite: "Gérant", type_dirigeant: "personne physique" }],
  finances: { "2023": { ca: 397597, resultat_net: 1 } },
})!;
const PISTE = `Menuiserie d'Essai (${MARQUE})`;
const notesDe = (piste: string) => listDocsOnTarget<{ name: string; title: string; content: string }>(target, "FCRM Note", { fields: ["name", "title", "content"], filters: [["reference_doctype", "=", "CRM Lead"], ["reference_docname", "=", piste]], limit: 10 });
const lire = async (doctype: string, nom: string) => (await getDocOnTarget<Record<string, unknown>>(target, doctype, nom)) ?? {};

/* ───────────── La veille : l'affaire suit les rectificatifs (`lib/marches/veille`) ───────────── */

const suite = (id: string, s: Partial<Suite> = {}): Suite => ({ id, genre: "rectificatif", parution: "2026-10-13", cibles: [annonce.id], echeance: null, instant: null, republie: false, url: `https://www.boamp.fr/pages/avis/?q=idweb:${id}`, ...s });
/** Ce que la base garderait : le suivi, et ce que chaque passe retient. Les gestes sur le CRM, eux, sont les vrais. */
const memoire: { suivi: SuiviVeille | null; suites: Suite[]; retenus: Array<{ suites: string[]; limite?: string | null; motif?: MotifDeSuite | null }> } = { suivi: null, suites: [], retenus: [] };
const atelier: Atelier = {
  ...gestesDuCrm(target),
  suivis: async () => (memoire.suivi ? [{ ...memoire.suivi, suites: [...memoire.suivi.suites] }] : []),
  suites: async () => new Map([[annonce.id, memoire.suites]]),
  retenir: async (_annonce, n) => {
    memoire.retenus.push({ suites: [...n.suites], ...("limite" in n ? { limite: n.limite } : {}), ...("motif" in n ? { motif: n.motif } : {}) });
    memoire.suivi = { ...memoire.suivi!, suites: [...n.suites], limite: n.limite ?? memoire.suivi!.limite };
  },
};
type RelanceLue = { name: string; title: string; status: string; due_date: string; description: string | null; modified: string };
const relancesDe = (affaire: string) =>
  listDocsOnTarget<RelanceLue>(target, "CRM Task", { fields: ["name", "title", "status", "due_date", "description", "modified"], filters: [["reference_doctype", "=", "CRM Deal"], ["reference_docname", "=", affaire]], orderBy: "creation asc", limit: 50 });
const notesDeLAffaire = (affaire: string) => listDocsOnTarget<{ name: string; title: string; content: string }>(target, "FCRM Note", { fields: ["name", "title", "content"], filters: [["reference_doctype", "=", "CRM Deal"], ["reference_docname", "=", affaire]], orderBy: "creation asc", limit: 20 });
const joursDes = (relances: RelanceLue[]) => Object.fromEntries(relances.map((r) => [cleDeLaRelance(r.title)!, String(r.due_date).slice(0, 10)])) as Record<CleDEtape, string>;

console.log(`\nSite ${target.site} — marque ${MARQUE}`);
let code = 0;
// L'affaire de l'essai, gardée hors du bloc : le ménage en retire aussi les notes que la VEILLE y a posées.
let affaireDeLEssai = "";
try {
  const cree = await creerLAffaire(annonce, etapes, ecritures);
  affaireDeLEssai = cree.affaire;

  await verifier("« Suivre » a tout écrit : l'affaire, sa note, et une relance par étape", () => {
    assert.equal(etapes.length, 8, "une visite obligatoire : huit étapes");
    assert.deepEqual({ ...cree, affaire: "" }, { affaire: "", noteRefusee: false, etapesCreees: 8, etapesRefusees: 0 });
    assert.match(cree.affaire, /^CRM-DEAL-\d{4}-\d+$/, "le nom d'une affaire, tel que la page y renvoie");
  });

  await verifier("l'affaire : son acheteur, son état, son échéance au jour limite de l'avis", async () => {
    const affaire = await getDocOnTarget<Record<string, unknown>>(target, "CRM Deal", cree.affaire);
    assert.deepEqual([affaire?.organization, affaire?.status, affaire?.next_step, affaire?.expected_closure_date], [ACHETEUR, "Qualification", "Répondre à l'appel d'offres avant le 6 nov.", "2026-11-06"]);
  });

  await verifier("la note : l'heure telle que l'acheteur l'a écrite, le texte échappé, un seul lien", async () => {
    const notes = await listDocsOnTarget<{ name: string; title: string; content: string }>(target, "FCRM Note", { fields: ["name", "title", "content"], filters: [["reference_doctype", "=", "CRM Deal"], ["reference_docname", "=", cree.affaire]], limit: 5 });
    assert.equal(notes.length, 1);
    assert.ok(notes[0].content.includes("Date limite de réponse : 6 novembre 2026 à 12:00"), notes[0].content);
    assert.ok(notes[0].content.includes("&lt;verts&gt;") && !notes[0].content.includes("<verts>"));
    assert.equal(notes[0].content.match(/<a /g)?.length, 1);
  });

  await verifier("les relances : relues comme la fiche de l'affaire les relit, dans l'ordre de leurs dates", async () => {
    const relances = await listDocsOnTarget<{ name: string; title: string; status: string; due_date: string; priority: string }>(target, "CRM Task", {
      fields: ["name", "title", "status", "due_date", "priority"],
      filters: [["reference_doctype", "=", "CRM Deal"], ["reference_docname", "=", cree.affaire]],
      orderBy: "due_date asc, creation asc",
      limit: 50,
    });
    assert.equal(relances.length, 8);
    // Frappe garde une date ET une heure : c'est le jour qui compte, et c'est lui que l'écran affiche.
    assert.deepEqual(relances.map((r) => [r.title, String(r.due_date).slice(0, 10), r.priority, r.status]), etapes.map((e) => [e.titre, e.echeance, e.priorite, "Todo"]));
    console.log(`     ${relances.map((r) => `${String(r.due_date).slice(5, 10)} ${r.title.split(" — ")[0]}`).join("\n     ")}`);
  });

  await verifier("le détail d'une étape : gardé par Frappe, échappé", async () => {
    const offre = await listDocsOnTarget<{ name: string; description: string }>(target, "CRM Task", { fields: ["name", "description"], filters: [["reference_docname", "=", cree.affaire], ["title", "like", "Mémoire technique%"]], limit: 1 });
    assert.ok(offre[0].description.includes("Prix 60 %, valeur &lt;technique&gt; 40 %"), offre[0].description);
    assert.ok(!offre[0].description.includes("<technique>"));
  });

  await verifier("un second marché du même acheteur ne l'inscrit pas deux fois au carnet", async () => {
    const autre = await creerLAffaire({ ...annonce, id: "26-90002" }, [], ecritures);
    assert.notEqual(autre.affaire, cree.affaire);
    const entreprises = await listDocsOnTarget<{ name: string }>(target, "CRM Organization", { fields: ["name"], filters: [["organization_name", "=", ACHETEUR]], limit: 5 });
    assert.equal(entreprises.length, 1);
  });

  await verifier("le contact de l'avis : au carnet avec ce que Frappe accepte, puis rattaché à l'affaire", async () => {
    const inscrit = await inscrireAuCarnet(dossier.contact!, ACHETEUR, cree.affaire, carnet);
    assert.deepEqual([inscrit.existait, inscrit.rattache], [false, true]);
    const relu = await getDocOnTarget<Record<string, unknown>>(target, "Contact", inscrit.contact);
    // Le NOM en capitales est reconnu ; le second numéro, que Frappe aurait refusé avec le premier, est laissé.
    assert.deepEqual([relu?.first_name, relu?.last_name, relu?.full_name, relu?.company_name], ["Camille", "ESSAIMARCHES", "Camille ESSAIMARCHES", ACHETEUR]);
    // `email_id` et `mobile_no` sont recopiés par Frappe depuis ses deux tables : c'est là qu'on les a écrits.
    assert.deepEqual([relu?.email_id, relu?.mobile_no], [`${MARQUE}@agent.example`, "02 61 91 00 22"]);
    const affaire = await getDocOnTarget<{ contacts?: { contact: string; is_primary?: number }[]; email?: string }>(target, "CRM Deal", cree.affaire);
    assert.deepEqual((affaire?.contacts ?? []).map((c) => c.contact), [inscrit.contact]);
  });

  await verifier("⚠️  une seconde fois : ni seconde fiche, ni second rattachement", async () => {
    const encore = await inscrireAuCarnet(dossier.contact!, ACHETEUR, cree.affaire, carnet);
    assert.deepEqual([encore.existait, encore.rattache], [true, true]);
    const fiches = await listDocsOnTarget<{ name: string }>(target, "Contact", { fields: ["name"], filters: [["email_id", "=", `${MARQUE}@agent.example`]], limit: 5 });
    assert.deepEqual(fiches.map((f) => f.name), [encore.contact]);
    const affaire = await getDocOnTarget<{ contacts?: { contact: string }[] }>(target, "CRM Deal", cree.affaire);
    assert.equal(affaire?.contacts?.length, 1);
  });

  await verifier("⚠️  un service au libellé interminable, une fonction à rallonge : mis aux bornes, Frappe l'accepte", async () => {
    const service = await inscrireAuCarnet(
      { nom: `Service ${"des affaires générales et juridiques ".repeat(6)}`, fonction: "Responsable de la commande publique ".repeat(8), courriel: `service-${MARQUE}@agent.example ; autre-${MARQUE}@agent.example`, telephone: "+33 (0)2 61 91 00 22 poste 14" },
      ACHETEUR,
      null,
      carnet,
    );
    assert.deepEqual([service.existait, service.rattache], [false, null]);
    const relu = await getDocOnTarget<Record<string, unknown>>(target, "Contact", service.contact);
    assert.ok(String(relu?.first_name).startsWith("Service des affaires générales") && String(relu?.first_name).length <= 140 && !relu?.last_name);
    assert.deepEqual([relu?.email_id, relu?.mobile_no], [`service-${MARQUE}@agent.example`, "+33 (0)2 61 91 00 22"]);
    assert.ok(String(relu?.designation).length <= 140);
  });

  // ── La veille ──────────────────────────────────────────────────────────────
  // Le marché a été suivi le 12 octobre, limite au 6 novembre à 12 h. Le 13, l'acheteur la repousse au 20 novembre, 17 h.
  memoire.suivi = { annonce: annonce.id, affaire: cree.affaire, limite: annonce.limite, suites: [], le: "2026-10-12T08:00:00.000Z" };
  const LE_13 = new Date("2026-10-13T08:00:00Z");
  const planDu13 = echeancesDuPlan({ aujourdHui: "2026-10-13", limite: "2026-11-20", visite: false });
  const avantVeille = joursDes(await relancesDe(cree.affaire));

  await verifier("⚠️  un rectificatif repousse la date : Frappe ACCEPTE les écritures de la veille — l'affaire, cinq relances, une note", async () => {
    memoire.suites = [suite("26-91001", { echeance: { jour: "2026-11-20", heure: "17:00" }, instant: "2026-11-20T17:00:00.000Z" })];
    assert.deepEqual(await veillerSurLEspace(atelier, LE_13), { suivis: 1, bouges: 1, recales: 1, erreurs: 0 });
    const affaire = await lire("CRM Deal", cree.affaire);
    assert.deepEqual([affaire.expected_closure_date, affaire.next_step, affaire.status], ["2026-11-20", "Répondre à l'appel d'offres avant le 20 nov.", "Qualification"]);
    const apres = joursDes(await relancesDe(cree.affaire));
    // Les étapes datées d'après la date limite ont rejoint le nouveau plan ; les trois premières n'ont pas bougé.
    for (const cle of ["questions", "pieces", "offre", "depot", "resultat"] as const) assert.equal(apres[cle], planDu13[cle], cle);
    for (const cle of ["dossier", "decision", "visite"] as const) assert.equal(apres[cle], avantVeille[cle], cle);
    assert.deepEqual(memoire.retenus, [{ suites: ["26-91001"], limite: "2026-11-20T17:00:00.000Z", motif: "rectifie" }]);
    console.log(`     ${(["questions", "pieces", "offre", "depot", "resultat"] as const).map((cle) => `${ACTIONS[cle].split(" ")[0]} ${avantVeille[cle].slice(5)} → ${apres[cle].slice(5)}`).join(" · ")}`);
  });

  await verifier("la note de la veille, telle que Frappe la garde : avant → après, ce qui a suivi, un seul lien — vers le BOAMP", async () => {
    const notes = await notesDeLAffaire(cree.affaire);
    assert.deepEqual(notes.map((n) => n.title), [`Marché public — avis n° ${annonce.id}`, "Avis rectifié (n° 26-91001) — date limite : 20/11/2026 à 17:00"]);
    const note = notes[1].content;
    assert.ok(note.includes("Date limite de réponse : 06/11/2026 → 20/11/2026 à 17:00."), note);
    assert.ok(note.includes("échéance de l") && note.includes("a suivi.") && note.includes("Relances recalées :"), note);
    assert.deepEqual(note.match(/href="[^"]*"/g), ['href="https://www.boamp.fr/pages/avis/?q=idweb:26-91001"']);
    assert.ok(!/<(?!\/?(p|a|br)\b)/i.test(note), note);
  });

  await verifier("le détail du dépôt dit la nouvelle date en tête, et garde ce qu'il disait", async () => {
    const depot = (await relancesDe(cree.affaire)).find((r) => cleDeLaRelance(r.title) === "depot")!;
    assert.match(String(depot.description), /^<p>Date limite rectifiée : 20\/11\/2026 à 17:00 \(heure écrite dans l(?:'|&#39;)avis\), d(?:'|&#39;)après l(?:'|&#39;)avis rectificatif du 13\/10\/2026\.<\/p>/);
    assert.ok(String(depot.description).length > 120, "le détail d'origine est toujours là");
  });

  await verifier("⚠️  une seconde passe ne touche à RIEN : ni l'affaire, ni une relance, ni une note de plus", async () => {
    const avant = { affaire: (await lire("CRM Deal", cree.affaire)).modified, relances: (await relancesDe(cree.affaire)).map((r) => r.modified) };
    assert.deepEqual(await veillerSurLEspace(atelier, LE_13), { suivis: 1, bouges: 0, recales: 0, erreurs: 0 });
    assert.equal((await lire("CRM Deal", cree.affaire)).modified, avant.affaire);
    assert.deepEqual((await relancesDe(cree.affaire)).map((r) => r.modified), avant.relances);
    assert.equal((await notesDeLAffaire(cree.affaire)).length, 2);
  });

  await verifier("⚠️  rejouée de zéro (la base n'avait rien retenu) : rien n'est décalé deux fois, la note n'est pas redoublée", async () => {
    const jours = joursDes(await relancesDe(cree.affaire));
    memoire.suivi = { ...memoire.suivi!, suites: [], limite: annonce.limite };
    await veillerSurLEspace(atelier, LE_13);
    assert.deepEqual(joursDes(await relancesDe(cree.affaire)), jours);
    assert.equal((await notesDeLAffaire(cree.affaire)).length, 2);
    assert.equal((await lire("CRM Deal", cree.affaire)).expected_closure_date, "2026-11-20");
  });

  await verifier("un second report : une relance FAITE ne bouge pas, une relance déplacée à la main garde son écart", async () => {
    const relances = await relancesDe(cree.affaire);
    const pieces = relances.find((r) => cleDeLaRelance(r.title) === "pieces")!;
    const offre = relances.find((r) => cleDeLaRelance(r.title) === "offre")!;
    await updateDocOnTarget(target, "CRM Task", pieces.name, { status: "Done" });
    // L'équipe avance le mémoire de deux jours : le plan disait le 17, elle le veut le 15.
    await updateDocOnTarget(target, "CRM Task", offre.name, { due_date: "2026-11-15" });
    memoire.suites = [...memoire.suites, suite("26-91002", { parution: "2026-10-20", echeance: { jour: "2026-11-27", heure: null }, instant: "2026-11-27T23:59:00.000Z" })];
    assert.deepEqual(await veillerSurLEspace(atelier, new Date("2026-10-20T08:00:00Z")), { suivis: 1, bouges: 1, recales: 1, erreurs: 0 });
    const apres = joursDes(await relancesDe(cree.affaire));
    assert.equal(apres.pieces, planDu13.pieces, "faite : laissée où elle était");
    assert.equal(apres.offre, "2026-11-22", "déplacée à la main : sept jours de report, sept jours plus tard");
    assert.equal(apres.depot, "2026-11-26");
    assert.equal((await lire("CRM Deal", cree.affaire)).expected_closure_date, "2026-11-27");
    const notes = await notesDeLAffaire(cree.affaire);
    assert.equal(notes.at(-1)?.title, "Avis rectifié (n° 26-91002) — date limite : 27/11/2026");
    // Sans heure sûre, la note et le détail du dépôt le DISENT — et la ligne d'avant n'est pas empilée.
    assert.ok(notes.at(-1)!.content.includes("heure exacte est sur l"), notes.at(-1)!.content);
    const depot = (await relancesDe(cree.affaire)).find((r) => cleDeLaRelance(r.title) === "depot")!;
    assert.equal(String(depot.description).match(/Date limite rectifiée/g)?.length, 1);
    assert.ok(String(depot.description).includes("27/11/2026") && !String(depot.description).includes("20/11/2026"));
  });

  await verifier("une annulation : une note, et rien ne bouge", async () => {
    const avant = { affaire: (await lire("CRM Deal", cree.affaire)).modified, relances: (await relancesDe(cree.affaire)).map((r) => r.modified) };
    memoire.suites = [...memoire.suites, suite("26-91003", { genre: "annulation", parution: "2026-10-22" })];
    assert.deepEqual(await veillerSurLEspace(atelier, new Date("2026-10-22T08:00:00Z")), { suivis: 1, bouges: 1, recales: 0, erreurs: 0 });
    assert.equal((await notesDeLAffaire(cree.affaire)).at(-1)?.title, "Avis annulé (n° 26-91003)");
    assert.equal(memoire.retenus.at(-1)?.motif, "annule");
    assert.equal((await lire("CRM Deal", cree.affaire)).modified, avant.affaire);
    assert.deepEqual((await relancesDe(cree.affaire)).map((r) => r.modified), avant.relances);
  });

  await verifier("⚠️  une affaire PERDUE ne bouge plus — mais le résultat du marché s'y note encore", async () => {
    // « Lost », et non « Won » : gagnée, Frappe inscrit de lui-même l'acheteur comme CLIENT dans la gestion commerciale
    // (vu le 12/10/2026 : un `Customer` de plus sur le site). C'est le produit qui le veut, pas la veille — et l'essai
    // n'a pas à semer un client. Frappe exige un motif de perte : on prend un de ceux que le site tient déjà.
    const motif = (await listDocsOnTarget<{ name: string }>(target, "CRM Lost Reason", { fields: ["name"], limit: 20 })).map((m) => m.name).find((m) => m !== "Other");
    assert.ok(motif, "le site n'a aucun motif de perte : l'essai ne sait pas clore une affaire");
    await updateDocOnTarget(target, "CRM Deal", cree.affaire, { status: "Lost", lost_reason: motif });
    assert.equal((await lire("CRM Deal", cree.affaire)).status, "Lost");
    const avant = { affaire: (await lire("CRM Deal", cree.affaire)).modified, relances: (await relancesDe(cree.affaire)).map((r) => r.modified), notes: (await notesDeLAffaire(cree.affaire)).length };
    memoire.suites = [...memoire.suites, suite("26-91004", { parution: "2026-10-25", echeance: { jour: "2026-12-04", heure: "12:00" }, instant: "2026-12-04T12:00:00.000Z" })];
    assert.deepEqual(await veillerSurLEspace(atelier, new Date("2026-10-25T08:00:00Z")), { suivis: 1, bouges: 0, recales: 0, erreurs: 0 });
    assert.equal((await lire("CRM Deal", cree.affaire)).modified, avant.affaire);
    assert.deepEqual((await relancesDe(cree.affaire)).map((r) => r.modified), avant.relances);
    assert.equal((await notesDeLAffaire(cree.affaire)).length, avant.notes);
    memoire.suites = [...memoire.suites, suite("26-91005", { genre: "resultat", parution: "2026-12-20" })];
    assert.deepEqual(await veillerSurLEspace(atelier, new Date("2026-12-21T08:00:00Z")), { suivis: 1, bouges: 1, recales: 0, erreurs: 0 });
    assert.equal((await notesDeLAffaire(cree.affaire)).at(-1)?.title, "Résultat publié (n° 26-91005)");
    assert.equal((await lire("CRM Deal", cree.affaire)).expected_closure_date, "2026-11-27");
  });

  // ── « Compléter » ──────────────────────────────────────────────────────────
  const piste = (await ecritures.creer("CRM Lead", { first_name: "Essai", organization: PISTE })).name;
  const neuve = await lire("CRM Lead", piste);
  // Les champs d'adresse sont posés par le launcher à la première ouverture du CRM : un site peut ne pas les porter.
  // ⚠️  Une fiche lue par l'API ne rend PAS ses champs vides : c'est en les DEMANDANT qu'on sait s'ils existent
  //     (Frappe refuse la requête entière pour un champ qu'il ne connaît pas).
  const avecAdresse = await listDocsOnTarget(target, "CRM Lead", { fields: ["name", CHAMP_ADRESSE, CHAMP_CODE_POSTAL, CHAMP_VILLE], limit: 1 }).then(
    () => true,
    () => false,
  );
  console.log(avecAdresse ? "     (le site porte les champs d'adresse des pistes)" : "     ⚠️  le site ne porte PAS les champs d'adresse des pistes : l'adresse n'est pas éprouvée ici");

  await verifier("⚠️  une piste neuve porte déjà « 1-10 », que personne n'a choisi — et ses champs vides ne sont pas rendus", () => {
    assert.equal(neuve.no_of_employees, "1-10");
    assert.deepEqual([Object.hasOwn(neuve, CHAMP_ADRESSE), Number(neuve.annual_revenue) || 0], [false, 0]);
  });

  await verifier("« Compléter » une piste neuve : l'effectif, le chiffre d'affaires, l'adresse — et une note", async () => {
    const ajout = await ajouterALaFiche({ cible: "piste", nom: piste, doc: neuve, candidat: entreprise, avecAdresse, jour: "12/10/2026" }, gestes);
    assert.deepEqual(ajout, { remplis: ["l'effectif", "le chiffre d'affaires", ...(avecAdresse ? ["l'adresse"] : [])], gardes: [], note: "creee", refusDesChamps: null });
    const relue = await lire("CRM Lead", piste);
    assert.deepEqual([relue.no_of_employees, Number(relue.annual_revenue)], ["11-50", 397597]);
    if (avecAdresse) assert.deepEqual([relue[CHAMP_ADRESSE], relue[CHAMP_CODE_POSTAL], relue[CHAMP_VILLE]], [RUE, "14400", "BOURG-TEMOIN"]);
    // Ce que le geste ne touche pas : le contact, l'entreprise, le secteur.
    assert.deepEqual([relue.first_name, relue.organization, relue.industry ?? null, relue.status], ["Essai", PISTE, neuve.industry ?? null, neuve.status]);
    console.log(`     dernière modification de la piste : ${String(neuve.modified).slice(11, 19)} → ${String(relue.modified).slice(11, 19)}`);
  });

  await verifier("la note, telle que Frappe la garde : son SIREN et son activité se relisent", async () => {
    const notes = await notesDe(piste);
    assert.deepEqual(notes.map((n) => n.title), [TITRE_DE_LA_NOTE]);
    assert.equal(sirenDesNotes([notes[0].content]), "900000001");
    assert.deepEqual(activitesDeNote(notes[0].content), [ACTIVITES["43.32A"]]);
    assert.ok(notes[0].content.includes("lu le 12/10/2026") && notes[0].content.includes("Camille ESSAIMARCHES (Gérant)"), notes[0].content);
    // L'apostrophe du registre est gardée comme du texte, pas comme une balise.
    assert.ok(!/<(?!\/?(p|br)\b)/i.test(notes[0].content), notes[0].content);
    // …et le prochain « Compléter » la retrouve par la même lecture que l'écran.
    assert.equal(await sirenConnu(piste, gestes), "900000001");
  });

  await verifier("⚠️  un second clic : la note est mise à jour, pas redoublée ; la piste n'est pas réécrite", async () => {
    const avant = await lire("CRM Lead", piste);
    const ajout = await ajouterALaFiche({ cible: "piste", nom: piste, doc: avant, candidat: entreprise, avecAdresse, jour: "13/10/2026" }, gestes);
    assert.deepEqual(ajout, { remplis: [], gardes: [], note: "mise-a-jour", refusDesChamps: null });
    const notes = await notesDe(piste);
    assert.equal(notes.length, 1);
    assert.ok(notes[0].content.includes("lu le 13/10/2026") && !notes[0].content.includes("12/10/2026"));
    assert.equal((await lire("CRM Lead", piste)).modified, avant.modified, "rien à écrire : la date de dernier échange ne bouge pas");
  });

  await verifier("⚠️  ce que la personne a saisi n'est pas écrasé", async () => {
    const saisie = { first_name: "Essai", organization: `${PISTE} bis`, no_of_employees: "51-200", annual_revenue: 1200000, ...(avecAdresse ? { [CHAMP_ADRESSE]: `8 rue du Port ${MARQUE}`, [CHAMP_CODE_POSTAL]: "50100", [CHAMP_VILLE]: "Port-Témoin" } : {}) };
    const autre = (await ecritures.creer("CRM Lead", saisie)).name;
    const ajout = await ajouterALaFiche({ cible: "piste", nom: autre, doc: await lire("CRM Lead", autre), candidat: entreprise, avecAdresse, jour: "12/10/2026" }, gestes);
    assert.deepEqual(ajout, { remplis: [], gardes: ["l'effectif", "le chiffre d'affaires", ...(avecAdresse ? ["l'adresse"] : [])], note: "creee", refusDesChamps: null });
    const relue = await lire("CRM Lead", autre);
    assert.deepEqual([relue.no_of_employees, Number(relue.annual_revenue)], ["51-200", 1200000]);
    if (avecAdresse) assert.deepEqual([relue[CHAMP_ADRESSE], relue[CHAMP_CODE_POSTAL], relue[CHAMP_VILLE]], [`8 rue du Port ${MARQUE}`, "50100", "Port-Témoin"]);
  });

  await verifier("les six choix d'effectif de nos écrans : Frappe les accepte tous, sur une piste comme sur une entreprise", async () => {
    assert.deepEqual(TAILLES, ["1-10", "11-50", "51-200", "201-500", "501-1000", "1000+"]);
    for (const taille of TAILLES) {
      await updateDocOnTarget(target, "CRM Lead", piste, { no_of_employees: taille });
      await updateDocOnTarget(target, "CRM Organization", ACHETEUR, { no_of_employees: taille });
      assert.deepEqual([(await lire("CRM Lead", piste)).no_of_employees, (await lire("CRM Organization", ACHETEUR)).no_of_employees], [taille, taille], taille);
    }
    // Un choix hors de sa liste, lui, est refusé : c'est bien une liste que Frappe tient.
    await assert.rejects(updateDocOnTarget(target, "CRM Lead", piste, { no_of_employees: "10 à 19 salariés" }));
    // On remet l'entreprise telle qu'une entreprise neuve : avec le « 1-10 » d'office.
    await updateDocOnTarget(target, "CRM Organization", ACHETEUR, { no_of_employees: "1-10" });
  });

  await verifier("« Compléter » une entreprise du carnet : ses champs, et aucune note", async () => {
    const ajout = await ajouterALaFiche({ cible: "entreprise", nom: ACHETEUR, doc: await lire("CRM Organization", ACHETEUR), candidat: entreprise, avecAdresse: false, jour: "12/10/2026" }, gestes);
    assert.deepEqual(ajout, { remplis: ["l'effectif", "le chiffre d'affaires"], gardes: [], note: null, refusDesChamps: null });
    const relue = await lire("CRM Organization", ACHETEUR);
    assert.deepEqual([relue.no_of_employees, Number(relue.annual_revenue)], ["11-50", 397597]);
    const notes = await listDocsOnTarget<{ name: string }>(target, "FCRM Note", { fields: ["name"], filters: [["reference_docname", "=", ACHETEUR]], limit: 5 });
    assert.equal(notes.length, 0);
  });

  console.log(`\n${reussies} vérifications réussies contre le Frappe du poste.`);
} catch (err) {
  code = 1;
  console.error(`\n✘ ${err instanceof Error ? err.message : String(err)}`);
} finally {
  // Un essai laisse des traces : on retire ce qu'on a créé — les relances et les notes avant l'affaire et les pistes,
  // l'affaire avant le contact qu'elle porte (Frappe refuse de supprimer une fiche encore liée), l'acheteur en dernier.
  const ORDRE = ["CRM Task", "FCRM Note", "CRM Deal", "Customer", "CRM Lead", "Contact", "CRM Organization"];
  // Les notes que la veille a posées sur l'affaire ne sont pas passées par `ecritures.creer` : on les retrouve par l'affaire.
  if (affaireDeLEssai) {
    const connues = new Set(crees.filter(([d]) => d === "FCRM Note").map(([, n]) => n));
    for (const n of await notesDeLAffaire(affaireDeLEssai).catch(() => [])) if (!connues.has(n.name)) crees.push(["FCRM Note", n.name]);
  }
  // Et si une affaire a tout de même été gagnée en route, le client que Frappe en a tiré : reconnu à la marque de l'acheteur.
  for (const c of await listDocsOnTarget<{ name: string }>(target, "Customer", { fields: ["name"], filters: [["customer_name", "like", `%${MARQUE}%`]], limit: 10 }).catch(() => [])) crees.push(["Customer", c.name]);
  for (const [doctype, nom] of [...crees].sort((a, b) => ORDRE.indexOf(a[0]) - ORDRE.indexOf(b[0]))) {
    try {
      await deleteDocOnTarget(target, doctype, nom);
    } catch (e) {
      console.log(`   ⚠️  resté sur le site : ${doctype} ${nom} — ${e instanceof Error ? e.message.slice(0, 140) : e}`);
    }
  }
}
process.exit(code);
