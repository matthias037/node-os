import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { etatDuCompte, etatDuService, logicielInitial, tuilesLogiciels, type EntreeLogiciels } from "@/lib/connecteurs/logiciels";
import type { Canal } from "@/lib/connecteurs/depot";
import type { EtatsDesComptes } from "@/lib/agenda/etat-comptes";
import type { Fournisseur } from "@/lib/comptes-relies/fournisseurs";

/**
 * « Dans connecteurs, au lieu de dire pour quoi connecter, mets directement les
 * logiciels à connecter » — Matthias, 23/10/2026.
 *
 * Ce que ces tests protègent : une tuile par logiciel, un mot d'état VRAI pour
 * chacun, rien de l'entreprise montré à un salarié, et WhatsApp seulement là où
 * il est ouvert.
 */

const ferme = (fournisseur: Fournisseur) => ({ fournisseur, ouvert: true, compte: null, agendaAccorde: false, miroir: null, enEssai: false, approuveLe: null, lienDApprobation: null });
const comptes = (g: Partial<ReturnType<typeof ferme>> = {}): EtatsDesComptes => ({ microsoft: ferme("microsoft"), google: { ...ferme("google"), ...g } }) as EtatsDesComptes;
const agenda = { abonnement: null, liens: null } as unknown as EntreeLogiciels["agenda"];
const canal = (genre: Canal["genre"], o: Partial<Canal> = {}): Canal => ({
  id: Math.random().toString(36),
  genre,
  libelle: "x",
  apercu: "…",
  evenements: [],
  actif: true,
  coupeMotif: null,
  creeLe: "2026-10-01T00:00:00Z",
  dernierEnvoiLe: null,
  dernierSuccesLe: null,
  dernierDetail: null,
  echecsDeSuite: 0,
  ...o,
});
const base = (o: Partial<EntreeLogiciels> = {}): EntreeLogiciels => ({ agenda, comptes: comptes(), canaux: [], estDirigeant: true, ...o });
const ids = (o: EntreeLogiciels) => tuilesLogiciels(o).map((t) => t.id);

describe("les tuiles sont des logiciels", () => {
  test("le Dirigeant voit les agendas, les salons et les automatisations", () => {
    assert.deepEqual(ids(base()), ["microsoft", "google", "apple", "teams", "slack", "discord", "google_chat", "automatisations"]);
  });

  test("un salarié ne voit que ce qui est à lui : ses agendas", () => {
    assert.deepEqual(ids(base({ estDirigeant: false })), ["microsoft", "google", "apple"]);
  });

  test("WhatsApp seulement là où il est ouvert à l'espace", () => {
    assert.ok(!ids(base()).includes("whatsapp"));
    assert.ok(ids(base({ whatsappOuvert: true })).includes("whatsapp"));
    assert.ok(!ids(base({ whatsappOuvert: true, estDirigeant: false })).includes("whatsapp"));
  });

  test("Dropbox n'existe plus", () => {
    assert.ok(!ids(base({ whatsappOuvert: true })).some((id) => /dropbox/i.test(id)));
  });

  test("le panneau de Google réunit ce que Google fait — et seulement ce qui lui est ouvert", () => {
    const tuile = (o: Partial<EntreeLogiciels>) => tuilesLogiciels(base(o)).find((t) => t.id === "google")!.fonctions;
    assert.deepEqual(tuile({}), ["agenda"]);
    const ouvert = {
      rendezvous: { fournisseurs: ["google"], comptes: {}, enEssai: [], lienDApprobation: null },
      contacts: { fournisseurs: ["google"], enAttente: [], approuveLe: null, lienDApprobation: null },
      dossiers: { fournisseurs: ["google"] },
      rangement: { fournisseurs: ["google"], comptes: {}, rangement: null },
    } as unknown as Partial<EntreeLogiciels>;
    assert.deepEqual(tuile(ouvert), ["agenda", "rendezvous", "contacts", "dossiers", "documents"]);
    // Le rangement est à l'entreprise : pas dans le panneau d'un salarié.
    assert.ok(!tuilesLogiciels(base({ ...ouvert, estDirigeant: false })).find((t) => t.id === "google")!.fonctions.includes("documents"));
    // Ce qui n'est ouvert que chez Microsoft n'entre pas chez Google.
    assert.deepEqual(tuilesLogiciels(base(ouvert)).find((t) => t.id === "microsoft")!.fonctions, ["agenda"]);
  });
});

describe("le mot de chaque tuile est vrai", () => {
  test("Google : à relier, relié, à vérifier", () => {
    assert.deepEqual(etatDuCompte("google", base()), { ton: "neutre", libelle: "À relier" });
    const relie = { compte: { compte: "a@b.fr", rompue: false } } as never;
    assert.deepEqual(etatDuCompte("google", base({ comptes: comptes(relie) })), { ton: "ok", libelle: "Relié" });
    const rompu = { compte: { compte: "a@b.fr", rompue: true } } as never;
    assert.deepEqual(etatDuCompte("google", base({ comptes: comptes(rompu) })), { ton: "attention", libelle: "À vérifier" });
  });

  test("un carnet de contacts qui attend passe avant « Relié »", () => {
    const relie = { compte: { compte: "a@b.fr", rompue: false } } as never;
    const contacts = { fournisseurs: ["google"], enAttente: [{ fournisseur: "google", nombre: 12 }], approuveLe: null, lienDApprobation: null } as never;
    assert.deepEqual(etatDuCompte("google", base({ comptes: comptes(relie), contacts })), { ton: "info", libelle: "12 à trier" });
  });

  test("un service : compté sur SES canaux seulement", () => {
    const canaux = [canal("slack"), canal("slack"), canal("teams", { echecsDeSuite: 2 })];
    assert.deepEqual(etatDuService(canaux, "slack"), { ton: "ok", libelle: "2 branchés" });
    assert.deepEqual(etatDuService(canaux, "teams"), { ton: "attention", libelle: "1 à vérifier" });
    assert.deepEqual(etatDuService(canaux, "discord"), { ton: "neutre", libelle: "À brancher" });
  });
});

describe("le logiciel ouvert à l'arrivée", () => {
  test("qui revient de chez Google revient sur Google ; sinon rien n'est ouvert", () => {
    assert.equal(logicielInitial({ retours: { google: "relie" } }), "google");
    assert.equal(logicielInitial({ retours: { microsoft: "annule" } }), "microsoft");
    assert.equal(logicielInitial({ retours: {} }), null);
  });

  test("un carnet qui attend ouvre son logiciel", () => {
    const contacts = { fournisseurs: [], enAttente: [{ fournisseur: "microsoft", nombre: 3 }], approuveLe: null, lienDApprobation: null } as never;
    assert.equal(logicielInitial({ retours: {}, contacts }), "microsoft");
  });
});
