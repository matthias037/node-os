import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { RESSOURCES_CRM, AFFAIRE_EN_COURS, PISTE_PERDUE, prenomNom } from "@/config/crm";
import {
  ECRAN_DES_EXECUTIONS,
  cheminDeValidation,
  decrireProposition,
  libelleProposition,
  libelleToutConfirmer,
  natureProposition,
  verdictProposition,
} from "@/lib/agents/proposition";
import { donneesConversion, donneesRelance } from "@/lib/agents/donnees-execution";
import { traduireTerme } from "@/lib/erp/lexique";
import { enHtml, cheminFiche } from "@/lib/crm/fiche";

/**
 * Le CRM revu le 16/09/2026 : les liens entre fiches, et les gestes qui
 * manquaient.
 *
 * Ce que ces tests fixent, sans réseau : le registre reste cohérent avec les
 * états de Frappe CRM ; ce qu'un champ « sérialisé » envoie ; ce qu'une relance
 * ou une conversion proposée par l'assistant écrit vraiment.
 */

const par = (slug: string) => RESSOURCES_CRM.find((r) => r.slug === slug)!;
const proposition = (p: Record<string, unknown>) => p as Parameters<typeof natureProposition>[0];

describe("le registre du CRM", () => {
  test("chaque fiche se nomme par un champ lisible, jamais par son identifiant seul", () => {
    for (const r of RESSOURCES_CRM) {
      if (r.slug === "appels") continue; // un appel n'a pas de nom
      assert.ok(r.champTitre, `${r.slug} sans champTitre`);
    }
    assert.equal(par("pistes").champTitre, "lead_name");
    assert.equal(par("affaires").champTitre, "organization");
  });

  test("les onglets filtrent sur des états que le tableau connaît", () => {
    for (const slug of ["pistes", "affaires", "relances"]) {
      const r = par(slug);
      const connus = new Set(r.kanban!.colonnes.map((c) => c.valeur));
      for (const onglet of r.filtreEtat!.onglets) {
        for (const v of onglet.valeurs ?? []) assert.ok(connus.has(v), `${slug} : onglet ${onglet.cle} → ${v}`);
      }
    }
  });

  test("⚠️  les états de perte exigent un motif — pistes ET affaires", () => {
    assert.deepEqual(par("pistes").motifDePerte?.etats, PISTE_PERDUE);
    assert.deepEqual(par("affaires").motifDePerte?.etats, ["Lost"]);
    assert.equal(par("affaires").motifDePerte?.champ, "lost_reason");
    // Frappe nomme les motifs en anglais ; le client les lit en français.
    assert.equal(traduireTerme("Unresponsive Prospect"), "Prospect injoignable");
    assert.equal(traduireTerme("Other"), "Autre");
  });

  test("« Convertie » se voit au tableau mais ne se saisit pas", () => {
    const pistes = par("pistes");
    assert.ok(pistes.kanban!.colonnes.some((c) => c.valeur === "Converted"));
    const statut = pistes.champs.find((c) => c.nom === "status")!;
    assert.ok(!statut.choix!.some((c) => c.valeur === "Converted"));
  });

  test("⚠️  l'entreprise d'une affaire se crée depuis le champ, avec celles des pistes", () => {
    const champ = par("affaires").champs.find((c) => c.nom === "organization")!;
    assert.equal(champ.creationRapide?.champNom, "organization_name");
    assert.deepEqual(champ.creationRapide?.suggererDepuis, {
      doctype: "CRM Lead",
      champ: "organization",
      libelle: "Depuis vos pistes",
    });
  });

  test("les affaires en cours sont tous les états ni gagnés ni perdus", () => {
    const etats = par("affaires").kanban!.colonnes.map((c) => c.valeur);
    assert.deepEqual(
      etats.filter((e) => !["Won", "Lost"].includes(e)),
      AFFAIRE_EN_COURS,
    );
  });
});

describe("⚠️  ce qu'un champ sérialisé envoie à Frappe", () => {
  test("l'e-mail et le téléphone d'un interlocuteur vont dans leurs tables", () => {
    const contact = par("interlocuteurs");
    const email = contact.champs.find((c) => c.nom === "email_id")!;
    const tel = contact.champs.find((c) => c.nom === "mobile_no")!;
    assert.deepEqual(email.serialiser!(" anne@fabrex.example "), {
      email_ids: [{ email_id: "anne@fabrex.example", is_primary: 1 }],
    });
    assert.deepEqual(email.serialiser!(""), { email_ids: [] });
    assert.deepEqual(tel.serialiser!("02 31 51 27 51"), {
      phone_nos: [{ phone: "02 31 51 27 51", is_primary_mobile_no: 1 }],
    });
  });

  test("l'interlocuteur principal d'une affaire est une ligne de sa table", () => {
    const champ = par("affaires").champsOptionnels!.find((c) => c.nom === "contact")!;
    assert.deepEqual(champ.serialiser!("Anne Martin-c1"), {
      contacts: [{ contact: "Anne Martin-c1", is_primary: 1 }],
    });
    assert.deepEqual(champ.serialiser!(""), { contacts: [] });
  });

  test("« Jean Dupont » tapé dans un champ devient prénom + nom", () => {
    assert.deepEqual(prenomNom("Jean Dupont"), { first_name: "Jean", last_name: "Dupont" });
    assert.deepEqual(prenomNom("  Anne  "), { first_name: "Anne" });
    assert.deepEqual(prenomNom("Marie de la Tour"), { first_name: "Marie", last_name: "de la Tour" });
  });
});

describe("relances et conversions proposées par l'assistant", () => {
  test("ce sont des exécutions, validées contre l'écran où elles écrivent", () => {
    assert.equal(natureProposition(proposition({ type: "CreerRelance" })), "execution");
    assert.equal(natureProposition(proposition({ type: "ConvertirPiste" })), "execution");
    assert.equal(cheminDeValidation(proposition({ type: "CreerRelance" })), "/crm/relances");
    assert.equal(cheminDeValidation(proposition({ type: "ConvertirPiste" })), "/crm/affaires");
    assert.equal(ECRAN_DES_EXECUTIONS.ConvertirPiste, "/crm/affaires");
    // Hors forfait CRM, ni l'une ni l'autre ne s'exécute.
    const v = verdictProposition(
      { type: "CreerRelance", path: cheminDeValidation(proposition({ type: "CreerRelance" })) },
      [],
      ["erp"],
    );
    assert.equal(v.ouvrable, false);
  });

  test("les boutons disent ce qu'ils écrivent", () => {
    assert.equal(libelleProposition(proposition({ type: "CreerRelance" })), "Créer la relance");
    assert.equal(libelleProposition(proposition({ type: "ConvertirPiste" })), "Convertir en affaire");
    assert.equal(libelleToutConfirmer([proposition({ type: "CreerRelance" }), proposition({ type: "CreerRelance" })], 2), "Créer les 2 relances");
  });

  test("la carte montre l'échéance et la fiche d'une relance", () => {
    const d = decrireProposition(
      proposition({ type: "CreerRelance", subject: "Rappeler FABREX", defaults: { echeance: "2026-09-18", fiche: "CRM-LEAD-2026-00003" } }),
    );
    assert.equal(d.icone, "relance");
    assert.equal(d.titre, "Rappeler FABREX");
    assert.ok(d.details.some((x) => x.libelle === "Échéance" && x.valeur === "18/09/2026"));
    assert.ok(d.details.some((x) => x.libelle === "Rattachée à" && x.valeur === "CRM-LEAD-2026-00003"));
  });

  test("⚠️  une relance s'écrit avec une date valide et un rattachement vérifié", () => {
    const r = donneesRelance(
      proposition({
        type: "CreerRelance",
        subject: "Rappeler FABREX",
        defaults: { echeance: "2026-09-18", priorite: "High", fiche: "CRM-LEAD-2026-00003", type_fiche: "CRM Lead" },
      }),
    );
    assert.ok(r.ok);
    if (r.ok) {
      assert.deepEqual(r.donnees, {
        title: "Rappeler FABREX",
        status: "Todo",
        due_date: "2026-09-18",
        priority: "High",
        reference_doctype: "CRM Lead",
        reference_docname: "CRM-LEAD-2026-00003",
      });
    }
  });

  test("« vendredi » et un nom lisible sont écartés, et dits", () => {
    const r = donneesRelance(
      proposition({ type: "CreerRelance", subject: "Rappeler", defaults: { echeance: "vendredi", fiche: "FABREX", type_fiche: "CRM Lead", priorite: "Urgent" } }),
    );
    assert.ok(r.ok);
    if (r.ok) {
      assert.equal(r.donnees.due_date, undefined);
      assert.equal(r.donnees.reference_docname, undefined);
      assert.equal(r.donnees.priority, undefined);
      assert.match(r.avertissement ?? "", /vendredi/);
      assert.match(r.avertissement ?? "", /FABREX/);
    }
  });

  test("un rattachement à autre chose qu'une piste ou une affaire est refusé", () => {
    const r = donneesRelance(
      proposition({ type: "CreerRelance", subject: "x", defaults: { fiche: "CRM-LEAD-2026-00003", type_fiche: "User" } }),
    );
    assert.ok(r.ok && r.donnees.reference_doctype === undefined);
  });

  test("sans intitulé, aucune relance", () => {
    assert.equal(donneesRelance(proposition({ type: "CreerRelance" })).ok, false);
  });

  test("⚠️  une conversion exige l'identifiant d'une piste, pas son nom", () => {
    assert.equal(donneesConversion(proposition({ type: "ConvertirPiste", defaults: { piste: "FABREX" } })).ok, false);
    const r = donneesConversion(
      proposition({ type: "ConvertirPiste", defaults: { piste: "CRM-LEAD-2026-00003", montant: 4500, echeance: "2026-10-01" } }),
    );
    assert.ok(r.ok);
    if (r.ok) {
      assert.equal(r.nom, "CRM-LEAD-2026-00003");
      assert.deepEqual(r.donnees, { expected_deal_value: 4500, expected_closure_date: "2026-10-01" });
    }
  });
});

describe("les panneaux de la fiche", () => {
  test("une note saisie en texte devient des paragraphes échappés", () => {
    assert.equal(enHtml("Bonjour <b>\n2e ligne\n\nSuite & fin"), "<p>Bonjour &lt;b&gt;<br>2e ligne</p><p>Suite &amp; fin</p>");
  });

  test("un document lié mène à sa fiche du CRM", () => {
    assert.equal(cheminFiche("CRM Deal", "CRM-DEAL-2026-00001"), "/crm/affaires/CRM-DEAL-2026-00001");
    assert.equal(cheminFiche("CRM Organization", "Voisin S.A"), "/crm/entreprises/Voisin%20S.A");
    assert.equal(cheminFiche("Quotation", "x"), null);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * Le pont CRM → ERP (13/10/2026) : sans lui, aucune affaire ne devient un devis
 * ══════════════════════════════════════════════════════════════════════════ */

describe("le pont CRM → ERP : allumé par le provisionneur, rattrapé sur les sites en service", () => {
  const depot = (chemin: string) => readFileSync(new URL(`../../${chemin}`, import.meta.url), "utf8");
  const provisionneur = depot("ops/site-provisioner/server.py");
  const invariants = provisionneur.slice(provisionneur.indexOf("def ensure_erpnext_ready"), provisionneur.indexOf("def set_public_host_name"));
  const rattrapage = depot("ops/allumer-pont-crm.sh");

  test("⚠️  le devis d'une affaire dépend de ce réglage : éteint, « Créer un devis » ouvrait un devis vide", () => {
    // L'écran demande à Frappe de préparer le devis ; Frappe refuse tant que le pont est éteint.
    const api = readFileSync(new URL("../src/lib/erp/api.ts", import.meta.url), "utf8");
    assert.match(api, /"\/api\/method\/crm\.fcrm\.doctype\.erpnext_crm_settings\.erpnext_crm_settings\.preparer_devis_nodeos"/);
    assert.match(invariants, /« Creer un devis » depuis une affaire\s+# ouvrait un devis VIDE/);
  });

  test("le provisionneur l'allume parmi ses invariants, avant d'enregistrer — sur tout site qui porte le CRM", () => {
    const pont = invariants.indexOf('if frappe.db.exists("DocType", "ERPNext CRM Settings"):');
    assert.ok(pont > 0, "le pont est allumé dans ensure_erpnext_ready");
    assert.ok(pont < invariants.indexOf("frappe.db.commit()"), "avant le commit");
    assert.match(invariants, /_pont = frappe\.get_single\("ERPNext CRM Settings"\)\n        if not _pont\.enabled or _pont\.is_erpnext_in_different_site:\n            _pont\.enabled = 1\n            _pont\.is_erpnext_in_different_site = 0\n            _pont\.flags\.ignore_permissions = True\n            _pont\.save\(\)/);
  });

  test("⚠️  par l'enregistrement du document, jamais par la case seule : c'est lui qui pose les champs et les droits", () => {
    assert.doesNotMatch(invariants, /set_single_value\("ERPNext CRM Settings"/);
    assert.doesNotMatch(rattrapage, /set_single_value\(/);
    assert.match(rattrapage, /pont = frappe\.get_single\("ERPNext CRM Settings"\)\n        pont\.enabled = 1\n        pont\.is_erpnext_in_different_site = 0\n        pont\.flags\.ignore_permissions = True\n        pont\.save\(\)/);
  });

  test("une panne du pont ne déclare pas le site non prêt — mais elle est dite au journal", () => {
    assert.match(invariants, /except Exception as _erreur:\n        frappe\.db\.rollback\(\)\n        print\("PONT_CRM_ERP_ECHEC " \+/);
    assert.match(invariants, /elif ligne\.startswith\("PONT_CRM_ERP_ECHEC"\):\n            print\(f"\[provisioner\] \{site\} : ⚠️  pont CRM → ERP NON allumé/);
    // Le site reste déclaré prêt par sa propre marque, posée après.
    assert.ok(invariants.indexOf("PONT_CRM_ERP_ECHEC") < invariants.indexOf('print("ERP_READY_OK")'));
  });

  test("le script de rattrapage ne fait que LIRE sans son drapeau, et n'écrit que ce document", () => {
    assert.match(rattrapage, /APPLIQUER=0/);
    assert.match(rattrapage, /--appliquer\) APPLIQUER=1 ;;/);
    assert.match(rattrapage, /if not appliquer or \(seuls and site not in seuls\):\s*\n\s*bilan\["a_allumer"\] \+= 1/);
    // « Un seul espace d'abord » : les autres sont lus, jamais écrits ; un nom faux n'écrit rien du tout.
    assert.match(rattrapage, /-e SITES="\$\{SITES:-\}"/);
    assert.match(rattrapage, /inconnus = sorted\(seuls - set\(sites\)\)\nif inconnus:\n    print\([^\n]+\)\n    raise SystemExit\(2\)/);
    assert.equal((rattrapage.match(/\.save\(\)/g) ?? []).length, 1);
    assert.doesNotMatch(rattrapage, /frappe\.(delete_doc|get_doc\(\{)|\.insert\(|\.delete\(/);
    // Un site sans ERPNext ou sans CRM est laissé ; un site en panne n'arrête pas les autres.
    assert.match(rattrapage, /if "erpnext" not in applis or not frappe\.db\.exists\("DocType", "ERPNext CRM Settings"\):/);
    assert.match(rattrapage, /except Exception as erreur:/);
    // Relu dans la base après l'écriture.
    assert.match(rattrapage, /frappe\.db\.commit\(\)\n\s+# Relu APRÈS l'écriture[^\n]*\n\s+if allume\(\):/);
  });

  test("il dit ce que l'allumage entraîne : des champs, un droit sur les articles, le rapprochement du catalogue", () => {
    for (const consequence of ["des champs ajoutés", "de créer et modifier les", "le rapprochement du catalogue", "Rien n'est supprimé"]) {
      assert.ok(rattrapage.includes(consequence), consequence);
    }
  });
});
