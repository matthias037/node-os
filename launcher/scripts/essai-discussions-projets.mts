/**
 * Essai des discussions « à quelques personnes » contre une VRAIE base.
 *
 * Ce que l'écran promet depuis le 23/10/2026 — « choisir les personnes
 * dedans » — repose sur les exceptions de salon. Ce script le vérifie avec la
 * RLS forcée : qui voit, qui écrit, qui règle, et qu'aucune personne d'une
 * autre entreprise ne peut être ajoutée.
 *
 * Il écrit dans la base de DÉVELOPPEMENT, puis efface ce qu'il a créé.
 *
 *     docker run --rm --network crm_default -v "$PWD":/app -w /app \
 *       --env-file essai.env -e DATABASE_URL="$DSN" node:24-alpine \
 *       node --import ./tests/resolution.mjs scripts/essai-discussions-projets.mts
 *
 * (essai.env : ESSAI_TENANT_A/B, ESSAI_DIRIGEANT_A/B, ESSAI_SALARIE_A, ESSAI_SALARIE2_A.)
 */

import assert from "node:assert/strict";
import { withTenant } from "@/lib/db/tenant";
import { DiscussionRefusee, creerSalon, etatInitial, listerMessages, modifierSalon, publierMessage, type Acteur } from "@/lib/discussions/depot";

function variable(nom: string): string {
  const valeur = process.env[nom];
  if (!valeur) throw new Error(`${nom} manquant`);
  return valeur;
}

const A = variable("ESSAI_TENANT_A");
const dirigeant: Acteur = { tenantId: A, userId: variable("ESSAI_DIRIGEANT_A"), isManager: true };
const salarie: Acteur = { tenantId: A, userId: variable("ESSAI_SALARIE_A"), isManager: false };
const salarie2: Acteur = { tenantId: A, userId: variable("ESSAI_SALARIE2_A"), isManager: false };
const etranger = variable("ESSAI_DIRIGEANT_B");

const crees: string[] = [];
let ok = 0;
async function essai(nom: string, f: () => Promise<void>) {
  await f();
  ok++;
  console.log(`✔ ${nom}`);
}
async function refus(promesse: Promise<unknown>, statut: number) {
  await assert.rejects(promesse, (e: unknown) => e instanceof DiscussionRefusee && e.statut === statut);
}
const voit = async (a: Acteur, id: string) => (await etatInitial(a)).salons.some((s) => s.id === id);

try {
  let id = "";

  await essai("un salarié ouvre une discussion à deux, rattachée à un projet", async () => {
    const s = await creerSalon(salarie, {
      titre: "Chantier Dupont — toiture",
      projet: { id: "PROJ-0001", libelle: "Chantier Dupont" },
      participants: [salarie2.userId],
    });
    id = s.id;
    crees.push(id);
    assert.equal(s.titre, "Chantier Dupont — toiture");
    assert.deepEqual(s.projet, { id: "PROJ-0001", libelle: "Chantier Dupont" });
    // Le créateur est TOUJOURS dedans.
    assert.deepEqual([...(s.participants ?? [])].sort(), [salarie.userId, salarie2.userId].sort());
  });

  await essai("les deux la voient ; le Dirigeant aussi ; elle porte son titre et son projet", async () => {
    assert.equal(await voit(salarie, id), true);
    assert.equal(await voit(salarie2, id), true);
    assert.equal(await voit(dirigeant, id), true);
    const lue = (await etatInitial(salarie2)).salons.find((s) => s.id === id)!;
    assert.equal(lue.projet?.libelle, "Chantier Dupont");
  });

  await essai("le participant écrit, le message se relit", async () => {
    await publierMessage(salarie2, id, "On passe demain à 8 h.");
    const fil = await listerMessages(salarie, id, null);
    assert.equal(fil.messages.at(-1)?.contenu, "On passe demain à 8 h.");
  });

  await essai("un participant qui ne l'a pas ouverte ne peut pas la régler (403)", async () => {
    await refus(modifierSalon(salarie2, id, { participants: [salarie2.userId] }), 403);
  });

  await essai("le créateur retire la seconde personne : elle ne la voit plus, ni ne la lit (404)", async () => {
    const s = await modifierSalon(salarie, id, { participants: [] });
    assert.deepEqual(s.participants, [salarie.userId]);
    assert.equal(await voit(salarie2, id), false);
    await refus(listerMessages(salarie2, id, null), 404);
    await refus(publierMessage(salarie2, id, "encore là ?"), 404);
  });

  await essai("une personne d'une AUTRE entreprise ne peut pas être ajoutée (400)", async () => {
    await refus(modifierSalon(salarie, id, { participants: [etranger] }), 400);
  });

  await essai("« toute l'équipe » rouvre la discussion à tous", async () => {
    const s = await modifierSalon(salarie, id, { participants: null });
    assert.equal(s.participants, null);
    assert.equal(await voit(salarie2, id), true);
  });

  await essai("deux discussions du même nom ont chacune leur nom court", async () => {
    const s = await creerSalon(salarie, { titre: "Chantier Dupont — toiture" });
    crees.push(s.id);
    assert.notEqual(s.nom, (await etatInitial(salarie)).salons.find((x) => x.id === id)!.nom);
  });

  console.log(`\n${ok}/8 vérifiés contre une vraie base.`);
} catch (err) {
  console.error("✖", err);
} finally {
  if (crees.length > 0) {
    await withTenant(A, async (tx) => {
      await tx.query("DELETE FROM discussion_salons WHERE id = ANY($1::uuid[])", [crees]);
    });
  }
  process.exit(ok === 8 ? 0 : 1);
}
