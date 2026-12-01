/**
 * Essai de NØDE Discussions contre une VRAIE base, hors session.
 *
 * ── Pourquoi ce script existe ───────────────────────────────────────────────
 *
 * Les écrans du produit ne s'ouvrent qu'avec une session Frappe, que ce poste
 * ne peut pas fabriquer. Mais tout ce qui peut trahir un client — un salon qui
 * fuit, un droit qui s'élève, un message perdu entre la relecture et le direct
 * — vit sous les routes : dans `lib/discussions`. Ce script l'exerce contre
 * PostgreSQL, RLS forcée comprise, avec la vraie passerelle LISTEN/NOTIFY.
 *
 * Il écrit dans deux entreprises de la base de DÉVELOPPEMENT, puis efface tout
 * ce qu'il a créé — succès ou échec.
 *
 * Lancement : voir le message du commit qui l'introduit. Il attend
 * `DATABASE_URL` (rôle applicatif) et les identifiants `ESSAI_*`.
 */

import assert from "node:assert/strict";
import { Client } from "pg";
import { withTenant } from "@/lib/db/tenant";
import { PERMISSIONS as P } from "@/lib/discussions/permissions";
import {
  DiscussionRefusee,
  attribuerRoles,
  creerRole,
  creerSalon,
  definirExceptions,
  etatInitial,
  evenementsDepuis,
  listerMessages,
  modifierMessage,
  preparerDiffusion,
  publierMessage,
  supprimerMessage,
  type Acteur,
  type EvenementDiffuse,
} from "@/lib/discussions/depot";
import { abonner, assurerEcoute, type MessagePasserelle } from "@/lib/discussions/passerelle";

function variable(nom: string): string {
  const valeur = process.env[nom];
  if (!valeur) throw new Error(`${nom} manquant`);
  return valeur;
}

const A = variable("ESSAI_TENANT_A");
const B = variable("ESSAI_TENANT_B");
const dirigeant: Acteur = { tenantId: A, userId: variable("ESSAI_DIRIGEANT_A"), isManager: true };
const salarie: Acteur = { tenantId: A, userId: variable("ESSAI_SALARIE_A"), isManager: false };
const direction: Acteur = { tenantId: A, userId: variable("ESSAI_SALARIE2_A"), isManager: false };
const autreEntreprise: Acteur = { tenantId: B, userId: variable("ESSAI_DIRIGEANT_B"), isManager: true };

let reussies = 0;

async function verifier(libelle: string, essai: () => Promise<void> | void): Promise<void> {
  await essai();
  reussies += 1;
  console.log(`  ✔ ${libelle}`);
}

async function refuse(statut: number, action: () => Promise<unknown>): Promise<void> {
  try {
    await action();
  } catch (err) {
    if (!(err instanceof DiscussionRefusee)) throw err;
    assert.equal(err.statut, statut, `refus ${err.statut} (« ${err.message} ») au lieu de ${statut}`);
    return;
  }
  assert.fail(`l'action a été acceptée, alors qu'un refus ${statut} était attendu`);
}

async function attendre(condition: () => boolean, delai = 5000): Promise<boolean> {
  const fin = Date.now() + delai;
  while (Date.now() < fin) {
    if (condition()) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return condition();
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function collecteur(acteur: Acteur) {
  const recus: EvenementDiffuse[] = [];
  const autres: MessagePasserelle[] = [];
  const fin = abonner({
    tenantId: acteur.tenantId,
    userId: acteur.userId,
    pousser: (message) => {
      if (message.op === "evenement") recus.push(message.evenement);
      else autres.push(message);
    },
  });
  assert.ok(fin, "abonnement refusé");
  return { recus, autres, fin };
}

async function nettoyer(tenantId: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    for (const table of [
      "discussion_evenements",
      "discussion_sequences",
      "discussion_messages",
      "discussion_exceptions",
      "discussion_attributions",
      "discussion_salons",
      "discussion_roles",
    ]) {
      await tx.query(`DELETE FROM ${table}`);
    }
  });
}

async function principal(): Promise<void> {
  await nettoyer(A);
  await nettoyer(B);

  console.log("\n1. L'espace se crée à la première ouverture");

  await verifier("un salon #general et le seul rôle « tout le monde »", async () => {
    const etat = await etatInitial(dirigeant);
    assert.deepEqual(etat.salons.map((s) => s.nom), ["general"]);
    assert.equal(etat.roles.length, 1);
    assert.ok(etat.roles[0].parDefaut);
  });

  await verifier("trois premières ouvertures simultanées ne créent qu'un seul espace", async () => {
    await nettoyer(A);
    await Promise.all([etatInitial(dirigeant), etatInitial(salarie), etatInitial(direction)]);
    const etat = await etatInitial(dirigeant);
    assert.equal(etat.salons.length, 1);
    assert.equal(etat.roles.length, 1);
  });

  const general = (await etatInitial(salarie)).salons[0];

  console.log("\n2. Les droits de Discord, sur une vraie base");

  const salonDirection = await creerSalon(dirigeant, { nom: "Direction", sujet: "Réservé" });
  const roleDirection = await creerRole(dirigeant, { nom: "Direction", permissions: 0 });
  const toutLeMonde = (await etatInitial(dirigeant)).roles.find((r) => r.parDefaut);
  assert.ok(toutLeMonde);
  await definirExceptions(dirigeant, salonDirection.id, [
    { roleId: toutLeMonde.id, autorise: 0, refuse: P.VOIR_SALON },
    { roleId: roleDirection.id, autorise: P.VOIR_SALON, refuse: 0 },
  ]);
  await attribuerRoles(dirigeant, direction.userId, [roleDirection.id]);

  await verifier("le nom saisi est normalisé à la manière de Discord", () => {
    assert.equal(salonDirection.nom, "direction");
  });

  await verifier("un salarié sans le rôle ne voit pas #direction", async () => {
    const etat = await etatInitial(salarie);
    assert.ok(!etat.salons.some((s) => s.id === salonDirection.id));
  });

  await verifier("…et l'API lui répond « introuvable », pas « interdit »", async () => {
    await refuse(404, () => listerMessages(salarie, salonDirection.id, null));
    await refuse(404, () => publierMessage(salarie, salonDirection.id, "je passe"));
  });

  await verifier("le rôle Direction y lit et y écrit", async () => {
    const etat = await etatInitial(direction);
    assert.ok(etat.salons.some((s) => s.id === salonDirection.id));
    await publierMessage(direction, salonDirection.id, "Point budget jeudi.");
  });

  await verifier("le Dirigeant voit un salon fermé à tous", async () => {
    const etat = await etatInitial(dirigeant);
    assert.ok(etat.salons.some((s) => s.id === salonDirection.id));
  });

  console.log("\n3. L'élévation de privilèges");

  const gestion = await creerRole(dirigeant, {
    nom: "Gestion",
    permissions: P.GERER_ROLES | P.VOIR_SALON | P.ENVOYER_MESSAGES,
  });
  const admins = await creerRole(dirigeant, { nom: "Admins", permissions: P.ADMINISTRATEUR });
  await attribuerRoles(dirigeant, salarie.userId, [gestion.id]);

  await verifier("gérer les rôles ne permet pas de créer un rôle administrateur", async () => {
    await refuse(403, () => creerRole(salarie, { nom: "Pirate", permissions: P.ADMINISTRATEUR }));
  });

  await verifier("…ni de s'attribuer un rôle plus puissant que soi", async () => {
    await refuse(403, () => attribuerRoles(salarie, salarie.userId, [gestion.id, admins.id]));
  });

  await verifier("…ni de retirer à quelqu'un un rôle plus puissant que soi", async () => {
    await attribuerRoles(dirigeant, direction.userId, [roleDirection.id, admins.id]);
    await refuse(403, () => attribuerRoles(salarie, direction.userId, [roleDirection.id]));
    await attribuerRoles(dirigeant, direction.userId, [roleDirection.id]);
  });

  await verifier("une exception de salon ne peut pas accorder ADMINISTRATEUR", async () => {
    await refuse(400, () =>
      definirExceptions(dirigeant, general.id, [{ userId: salarie.userId, autorise: P.ADMINISTRATEUR, refuse: 0 }]),
    );
  });

  console.log("\n4. Les messages");

  const bonjour = await publierMessage(salarie, general.id, "Bonjour à tous");

  await verifier("seul l'auteur modifie son message, Dirigeant compris", async () => {
    await refuse(403, () => modifierMessage(dirigeant, bonjour.id, "réécrit"));
    const modifie = await modifierMessage(salarie, bonjour.id, "Bonjour à toutes et tous");
    assert.ok(modifie.modifieLe);
  });

  await verifier("sans « gérer les messages », on ne supprime que les siens", async () => {
    const duDirigeant = await publierMessage(dirigeant, general.id, "Réunion à 10 h");
    await refuse(403, () => supprimerMessage(direction, duDirigeant.id));
    await supprimerMessage(dirigeant, bonjour.id);
  });

  console.log("\n5. La passerelle, avec la vraie écoute PostgreSQL");

  await etatInitial(autreEntreprise);
  await assurerEcoute();
  const chezSalarie = collecteur(salarie);
  const chezDirection = collecteur(direction);
  const chezAutre = collecteur(autreEntreprise);

  // La charge BRUTE d'une notification, lue par une écoute indépendante — ce
  // que n'importe quelle session PostgreSQL pourrait lire.
  const espion = new Client({ connectionString: process.env.DATABASE_URL });
  const charges: string[] = [];
  await espion.connect();
  espion.on("notification", (n) => {
    if (n.payload) charges.push(n.payload);
  });
  await espion.query("LISTEN discussions");

  const pourTous = await publierMessage(dirigeant, general.id, "Pour tout le monde");
  const confidentiel = await publierMessage(dirigeant, salonDirection.id, "Confidentiel direction");

  await verifier("le rôle Direction reçoit les deux messages", async () => {
    assert.ok(
      await attendre(
        () =>
          chezDirection.recus.some((e) => e.refId === confidentiel.id) &&
          chezDirection.recus.some((e) => e.refId === pourTous.id),
      ),
    );
  });

  await verifier("le salarié ne reçoit QUE celui de #general", async () => {
    assert.ok(await attendre(() => chezSalarie.recus.some((e) => e.refId === pourTous.id)));
    await pause(400);
    assert.ok(
      !chezSalarie.recus.some((e) => e.salonId === salonDirection.id),
      "un événement de #direction a atteint un salarié qui ne voit pas le salon",
    );
  });

  await verifier("une autre entreprise ne reçoit rien", () => {
    assert.equal(chezAutre.recus.length, 0);
  });

  await verifier("le message voyage dans le flux, jamais dans la notification", async () => {
    assert.ok(await attendre(() => charges.length >= 2));
    for (const charge of charges) {
      assert.deepEqual(Object.keys(JSON.parse(charge)).sort(), ["s", "t"]);
      assert.ok(!charge.includes("Confidentiel"), "le contenu a voyagé dans NOTIFY");
    }
    assert.equal(chezDirection.recus.find((e) => e.refId === confidentiel.id)?.message?.contenu, "Confidentiel direction");
  });

  await verifier("vingt messages simultanés arrivent dans l'ordre, sans doublon", async () => {
    const avant = chezSalarie.recus.length;
    const auteurs = [dirigeant, salarie, direction];
    await Promise.all(
      Array.from({ length: 20 }, (_, i) => publierMessage(auteurs[i % 3], general.id, `rafale ${i}`)),
    );
    assert.ok(await attendre(() => chezSalarie.recus.length >= avant + 20), "des messages ne sont pas arrivés");
    const numeros = chezSalarie.recus.slice(avant).map((e) => e.seq);
    for (let i = 1; i < numeros.length; i += 1) {
      assert.ok(numeros[i] > numeros[i - 1], `désordre : ${numeros[i - 1]} puis ${numeros[i]}`);
    }
    assert.equal(new Set(numeros).size, numeros.length);
  });

  await verifier("un rôle retiré cesse de recevoir dès l'événement suivant", async () => {
    await attribuerRoles(dirigeant, direction.userId, []);
    const apres = await publierMessage(dirigeant, salonDirection.id, "Après le retrait");
    await pause(500);
    assert.ok(!chezDirection.recus.some((e) => e.refId === apres.id));
    await attribuerRoles(dirigeant, direction.userId, [roleDirection.id]);
  });

  await verifier("un compte désactivé est écarté de la diffusion", async () => {
    await withTenant(A, (tx) => tx.query("UPDATE users SET deactivated_at = now() WHERE id = $1", [salarie.userId]));
    try {
      const pendant = await publierMessage(dirigeant, general.id, "Pendant la désactivation");
      const { rows } = await withTenant(A, (tx) =>
        tx.query<{ seq: string }>("SELECT seq FROM discussion_evenements WHERE ref_id = $1", [pendant.id]),
      );
      const diffusion = await preparerDiffusion(A, Number(rows[0].seq), [salarie.userId, dirigeant.userId]);
      assert.ok(diffusion);
      assert.ok(!diffusion.destinataires.includes(salarie.userId));
      assert.ok(diffusion.destinataires.includes(dirigeant.userId));
    } finally {
      await withTenant(A, (tx) => tx.query("UPDATE users SET deactivated_at = NULL WHERE id = $1", [salarie.userId]));
    }
  });

  console.log("\n6. La reprise après coupure");

  await verifier("la reprise rend le visible, et avance jusqu'au dernier numéro LU", async () => {
    const { dernierSeq } = await etatInitial(salarie);
    const invisible = await publierMessage(dirigeant, salonDirection.id, "Invisible pour le salarié");
    const visible = await publierMessage(dirigeant, general.id, "Visible");
    const reprise = await evenementsDepuis(salarie, dernierSeq);
    assert.equal(reprise.resynchroniser, false);
    assert.ok(reprise.evenements.some((e) => e.refId === visible.id));
    assert.ok(!reprise.evenements.some((e) => e.refId === invisible.id));
    const { rows } = await withTenant(A, (tx) =>
      tx.query<{ seq: string }>("SELECT max(seq)::text AS seq FROM discussion_evenements"),
    );
    assert.equal(reprise.jusqua, Number(rows[0].seq));
  });

  await verifier("un numéro venu d'ailleurs impose de tout relire", async () => {
    assert.equal((await evenementsDepuis(salarie, 1_000_000_000)).resynchroniser, true);
  });

  console.log("\n7. Le cloisonnement entre entreprises");

  await verifier("une entreprise ne lit pas le salon d'une autre", async () => {
    await refuse(404, () => listerMessages(autreEntreprise, general.id, null));
  });

  await verifier("…ni ne vise un rôle d'une autre dans ses exceptions", async () => {
    const leSien = (await etatInitial(autreEntreprise)).salons[0];
    await refuse(400, () =>
      definirExceptions(autreEntreprise, leSien.id, [{ roleId: roleDirection.id, autorise: P.VOIR_SALON, refuse: 0 }]),
    );
  });

  chezSalarie.fin();
  chezDirection.fin();
  chezAutre.fin();
  await espion.end();
}

principal()
  .then(async () => {
    await nettoyer(A);
    await nettoyer(B);
    console.log(`\n${reussies} vérifications réussies. Base de développement nettoyée.`);
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("\n✘ ÉCHEC :", err);
    try {
      await nettoyer(A);
      await nettoyer(B);
    } catch {
      // La base est peut-être elle-même la cause de l'échec.
    }
    process.exit(1);
  });
