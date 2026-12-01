/**
 * Essai du POINTAGE contre un VRAI ERPNext : celui du poste, et lui seul.
 *
 * ── Pourquoi il existe (19/10/2026) ──────────────────────────────────────────
 *
 * « L'écran Pointage n'a pas l'air de bien marcher » (Matthias). `npm test` fige
 * ce que l'écran dit ; ce qu'ERPNext et HRMS font de nos charges ne se voit que
 * chez eux — et c'est là que le pointage a toujours surpris (05/09/2026 : repère
 * de relève jamais avancé, absences soumises, heures murales sans fuseau).
 *
 * Ici tourne le VRAI code serveur du pointage, sans une ligne changée :
 * `lib/pointage/salaries.ts`, `horaires.ts` (horaire, jours de repos,
 * rattachement, conversion), la charge exacte d'un pointage de `service.ts`, et
 * `production.ts` (feuille de temps sur un projet). Seul `fetch` est doublé :
 * chaque requête est rejouée dans le bench (`scripts/pont-frappe.py`), avec les
 * droits du Dirigeant.
 *
 * ── Ce qu'il laisse sur le site : rien ───────────────────────────────────────
 *
 * UNE transaction, annulée en sortant. ⚠️ HRMS valide la transaction en plein
 * calcul d'assiduité (`ShiftType._process` → `frappe.db.commit()`) : le pont
 * rend ce `commit` muet le temps de l'essai (`sans_commit`).
 * `ops/essai-pointage-frappe.sh` compare la taille de chaque table avant/après.
 *
 * ── Ce qu'il ne prouve pas ───────────────────────────────────────────────────
 *
 * Ni le réseau, ni la borne (jeton, codes scellés : PostgreSQL), ni l'écran. Le
 * passage de fin de production s'arrête à la déclaration des pièces, écrite dans
 * PostgreSQL : l'essai vérifie la feuille de temps refermée chez ERPNext, et
 * tolère ce seul refus-là.
 *
 *     ./ops/essai-pointage-frappe.sh
 */

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.TZ = "UTC"; // comme les conteneurs : voir lib/pointage/horloge.ts

import { createDocOnTarget, getDocOnTarget, listDocsOnTarget } from "@/lib/frappe-sync/frappe-writer";
import type { FrappeTarget } from "@/lib/tenancy/frappe-target";
import { horodatageFrappe } from "@/lib/pointage/horloge";
import {
  convertirMaintenant,
  dernieresJournees,
  detacher,
  lireHoraire,
  NOM_HORAIRE,
  NOM_REPOS,
  poserHoraire,
  rattacher,
} from "@/lib/pointage/horaires";
import { lirePersonnel } from "@/lib/pointage/salaries";
import { pointerProduction } from "@/lib/pointage/production";

import { administrer, diagnostic, etape, fermer, reussites, SITE } from "./pont-navigateur";

const DIRIGEANT = process.env.ESSAI_DIRIGEANT ?? "test@gmail.com";
const MARQUE = `ESSAI-PT-${randomBytes(3).toString("hex").toUpperCase()}`;

const cible: FrappeTarget = { baseUrl: "http://poste", site: SITE, apiKey: "pont", apiSecret: "pont", dedicated: true };

/** Le dernier jour ouvré AVANT aujourd'hui, à Paris — un quart déjà terminé. */
function dernierJourOuvre(): string {
  const t = new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date())}T12:00:00Z`);
  do t.setUTCDate(t.getUTCDate() - 1);
  while (t.getUTCDay() === 0 || t.getUTCDay() === 6);
  return t.toISOString().slice(0, 10);
}

let code = 0;
try {
  console.log(`Essai du pointage contre ${SITE}, en tant que ${DIRIGEANT} (marque ${MARQUE})\n`);
  await administrer({ c: "sans_commit" });

  // ── 0. Le décor, posé par l'administrateur ─────────────────────────────────
  await administrer({ c: "utilisateur", email: "Administrator" });
  assert.ok(await administrer<boolean>({ c: "existe", doctype: "User", nom: DIRIGEANT }), `le compte ${DIRIGEANT} existe sur ${SITE}`);
  const roles = await administrer<string[]>({ c: "roles", email: DIRIGEANT, rendre: true });
  assert.ok(roles.includes("HR Manager") && roles.includes("Projects Manager"), `le Dirigeant porte HR Manager et Projects Manager (${roles.join(", ")})`);
  const [societe] = await administrer<Array<{ name: string }>>({ c: "lister", doctype: "Company", args: { fields: ["name"], limit_page_length: 1 } });
  const [genre] = await administrer<Array<{ name: string }>>({ c: "lister", doctype: "Gender", args: { fields: ["name"], limit_page_length: 1 } });
  const salarie = async (prenom: string, statut: string) =>
    (await administrer<{ name: string }>({
      c: "creer",
      doctype: "Employee",
      donnees: {
        first_name: `${MARQUE} ${prenom}`,
        gender: genre.name,
        date_of_birth: "1990-01-01",
        date_of_joining: "2020-01-01",
        company: societe.name,
        status: statut,
        ...(statut === "Left" ? { relieving_date: "2026-01-01" } : {}),
      },
    })).name;
  const pointeur = await salarie("Pointeur", "Active");
  const parti = await salarie("Parti", "Left");
  const fantome = `HR-EMP-${MARQUE}-FANTOME`;
  const projet = (await administrer<{ name: string }>({
    c: "creer",
    doctype: "Project",
    donnees: { project_name: `${MARQUE} Fiche suiveuse`, status: "Open", company: societe.name },
  })).name;

  await administrer({ c: "utilisateur", email: DIRIGEANT });

  // ── 1. Le personnel et l'état des codes (le défaut du 19/10/2026) ─────────
  await etape("le personnel se lit avec son statut, et chaque code dit si la borne l'accepte", async () => {
    const lu = await lirePersonnel(cible, [{ employe: pointeur }, { employe: parti }, { employe: fantome }]);
    assert.equal(lu.lu, true);
    assert.equal(lu.salaries.find((s) => s.id === parti)?.statut, "Left", "une fiche « Partie » reste dans la liste");
    assert.deepEqual(
      { a: lu.etats[pointeur], b: lu.etats[parti], c: lu.etats[fantome] },
      { a: "actif", b: "inactif", c: "supprime" },
    );
  });

  // ── 2. L'horaire, et l'heure que l'écran relit ─────────────────────────────
  await etape("l'horaire se pose (jours de repos compris) et se relit en « 09:00 », pas en « 9:00: »", async () => {
    await poserHoraire(cible, "09:00", "17:00");
    const brut = await getDocOnTarget<{ start_time: string; holiday_list: string }>(cible, "Shift Type", NOM_HORAIRE);
    assert.equal(brut?.start_time, "9:00:00", "Frappe sérialise l'heure sans zéro de tête");
    assert.equal(brut?.holiday_list, NOM_REPOS);
    const h = await lireHoraire(cible);
    assert.equal(h?.debut, "09:00");
    assert.equal(h?.fin, "17:00");
    assert.equal(h?.actif, true);
  });

  await etape("rattacher puis détacher un salarié se compte", async () => {
    await rattacher(cible, pointeur);
    assert.equal((await lireHoraire(cible))?.salariesRattaches, 1);
    const lu = await lirePersonnel(cible, [{ employe: pointeur }]);
    assert.equal(lu.salaries.find((s) => s.id === pointeur)?.rattache, true);
    await detacher(cible, pointeur);
    assert.equal((await lireHoraire(cible))?.salariesRattaches, 0);
    await rattacher(cible, pointeur);
  });

  // ── 3. Pointages → assiduité ───────────────────────────────────────────────
  const jour = dernierJourOuvre();
  await etape(`deux pointages du ${jour}, convertis maintenant, deviennent une journée « Present » de 9 h`, async () => {
    // L'assiduité est calculée depuis le jour de la pose : on la fait partir de
    // la veille ouvrée, pour avoir un quart déjà terminé à convertir.
    await administrer({ c: "utilisateur", email: "Administrator" });
    await administrer({ c: "modifier", doctype: "Shift Type", nom: NOM_HORAIRE, donnees: { process_attendance_after: jour } });
    await administrer({ c: "utilisateur", email: DIRIGEANT });

    // La charge EXACTE de `pointer()` (service.ts).
    for (const [log_type, heure] of [["IN", "08:30:00"], ["OUT", "17:30:00"]]) {
      await createDocOnTarget(cible, "Employee Checkin", {
        employee: pointeur,
        log_type,
        time: `${jour} ${heure}`,
        device_id: `NODEOS-${MARQUE}`,
      });
    }
    const [checkin] = await listDocsOnTarget<{ shift: string }>(cible, "Employee Checkin", {
      fields: ["shift"],
      filters: { employee: pointeur },
      limit: 1,
    });
    assert.equal(checkin.shift, NOM_HORAIRE, "ERPNext rattache le pointage au quart par défaut du salarié");

    await convertirMaintenant(cible);
    const journee = (await dernieresJournees(cible, 50)).find((j) => j.salarie.includes(MARQUE) && j.date === jour);
    assert.ok(journee, "une journée d'assiduité est créée");
    assert.equal(journee.statut, "Present");
    assert.equal(journee.entree, "08:30");
    assert.equal(journee.sortie, "17:30");
    assert.equal(journee.heures, 9);
  });

  // ── 4. La production : une feuille de temps brouillon sur un projet ────────
  await etape("la production s'ouvre sur le numéro du projet, dans une feuille de temps brouillon", async () => {
    const ctx = { cible, tenantId: "00000000-0000-0000-0000-000000000000", employe: pointeur, employeNom: "Pointeur", borneNom: MARQUE, maintenant: horodatageFrappe() };
    const r = await pointerProduction(ctx, { action: "identifier", numero: projet });
    assert.equal(r.etat, "demarree", JSON.stringify(r));
    const again = await pointerProduction(ctx, { action: "identifier", numero: projet });
    assert.equal(again.etat, "a_finir", "le même geste annonce qu'il faut refermer");

    const [feuille] = await listDocsOnTarget<{ name: string; docstatus: number }>(cible, "Timesheet", {
      fields: ["name", "docstatus"],
      filters: { employee: pointeur },
      limit: 1,
    });
    assert.equal(feuille.docstatus, 0, "la feuille reste un brouillon");

    // Refermer deux heures plus tard. La déclaration des pièces part ensuite
    // dans PostgreSQL, absent de cet essai : seul ce refus-là est toléré.
    const plusTard = horodatageFrappe(new Date(Date.now() + 2 * 3_600_000));
    try {
      await pointerProduction({ ...ctx, maintenant: plusTard }, { action: "terminer", numero: projet, bonnes: 10, rebutees: 1 });
    } catch (e) {
      if (!/DATABASE_URL|ECONNREFUSED|connect|database|pool/i.test(String((e as Error)?.message ?? e))) throw e;
    }
    const doc = await getDocOnTarget<{ time_logs: Array<{ project?: string; to_time?: string; hours?: number }> }>(cible, "Timesheet", feuille.name);
    const ligne = doc?.time_logs.find((l) => l.project === projet);
    assert.ok(ligne?.to_time, "la ligne est refermée chez ERPNext");
    assert.equal(Math.round((ligne?.hours ?? 0) * 100) / 100, 2);
  });

  console.log(`\n${reussites()} vérifications réussies contre l'ERPNext du poste.`);
} catch (err) {
  code = 1;
  console.error(`\n✘ ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  console.error(diagnostic());
} finally {
  if (!(await fermer())) {
    code = 1;
    console.error("✘ Le pont n'a pas confirmé l'annulation de la transaction.");
  } else {
    console.log("Transaction annulée : rien n'est enregistré sur le site.");
  }
}
process.exit(code);
