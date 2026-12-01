/**
 * Essai du métier de l'entreprise contre une VRAIE base, hors session.
 *
 * `npm test` vérifie le catalogue et la composition. Il ne voit pas ce que
 * PostgreSQL fait d'un réglage posé deux fois, ni si la politique laisse une
 * entreprise lire le métier d'une autre, ni ce que la liste des écrans non
 * proposés rend réellement à un Dirigeant et à un salarié. Ici c'est le vrai
 * code (`lib/metier/depot.ts`, `lib/tenancy/acces-pages.ts`) qui lit et écrit,
 * sous les vrais rôles et la RLS forcée.
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     cd "chemin/vers/node-os" && ESSAIS=metier ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

import { RESSOURCES_ERP } from "@/config/erp";
import { IDS_DES_METIERS } from "@/config/metiers";
import { ecransCaches, ecransDuMetier, normaliserReglage, reglageDepuisLesCoches } from "@/lib/metier/composition";
import { ecransCachesPourLEntreprise, enregistrerLeReglage, reglageDeLEntreprise } from "@/lib/metier/depot";
import { apercuAcces, ecransRetiresPour, remplacerRefus } from "@/lib/tenancy/acces-pages";

function variable(nom: string): string {
  const valeur = process.env[nom];
  if (!valeur) throw new Error(`${nom} manquant : lancez cet essai par ops/essai-connecteurs.sh.`);
  return valeur;
}

/** Un métier qu'aucun catalogue n'a jamais connu (et que la base admet). */
const INCONNU = "metier-disparu";

let reussies = 0;
async function verifier(libelle: string, essai: () => Promise<void> | void): Promise<void> {
  await essai();
  reussies += 1;
  console.log(`   ✔ ${libelle}`);
}

const racine = new Client({ connectionString: variable("ESSAI_DATABASE_URL_SUPER") });
const application = new Client({ connectionString: variable("DATABASE_URL") });
const exploitation = new Client({ connectionString: variable("DATABASE_URL_ADMIN") });

const A = randomUUID();
const B = randomUUID();
const MARIE = randomUUID();
const PAUL = randomUUID();
const AUTRE = randomUUID();
const MARQUE = `essai-metier-${A.slice(0, 8)}`;

const TOUS = RESSOURCES_ERP.map((r) => `erp/${r.slug}`);
const HORS_CONSEIL = TOUS.filter((e) => !ecransDuMetier("conseil").includes(e));
/** Les écrans de l'ERP dans une liste : la réserve réglementaire en ajoute d'autres, qui ne sont pas le sujet. */
const deLErp = (liste: readonly string[]) => liste.filter((e) => e.startsWith("erp/")).sort();

const ligne = async (tenantId: string) =>
  (await racine.query("SELECT metier, ajoutes, retires, modifie_le FROM erp_metiers WHERE tenant_id = $1", [tenantId])).rows[0] as
    | { metier: string; ajoutes: string[]; retires: string[]; modifie_le: Date }
    | undefined;

async function main(): Promise<void> {
  await Promise.all([racine.connect(), application.connect(), exploitation.connect()]);
  await racine.query(`INSERT INTO tenants (id, name, plan, frappe_site) VALUES ($1, 'Cabinet Essai', 'starter', $3), ($2, 'Atelier Essai', 'starter', $4)`, [
    A,
    B,
    `${MARQUE}-a.node-os.fr`,
    `${MARQUE}-b.node-os.fr`,
  ]);
  await racine.query(
    `INSERT INTO users (id, tenant_id, email, full_name, role) VALUES
       ($1, $4, $6, 'Marie Durand', 'manager'), ($2, $4, $7, 'Paul Henry', 'employee'), ($3, $5, $8, 'Autre Dirigeant', 'manager')`,
    [MARIE, PAUL, AUTRE, A, B, `marie@${MARQUE}.example`, `paul@${MARQUE}.example`, `autre@${MARQUE}.example`],
  );
  const dirigeante = { tenantId: A, userId: MARIE, isManager: true };
  const salarie = { tenantId: A, userId: PAUL, isManager: false };

  try {
    await verifier("une entreprise qui n'a rien choisi n'a pas de réglage : tout l'ERP, pour tous", async () => {
      assert.equal(await reglageDeLEntreprise(A), null);
      assert.deepEqual(await ecransCachesPourLEntreprise(A), []);
      assert.deepEqual(deLErp(await ecransRetiresPour(dirigeante)), []);
      assert.deepEqual(deLErp(await ecransRetiresPour(salarie)), []);
      assert.equal(await ligne(A), undefined, "rien n'est écrit sans choix");
    });

    await verifier("le Dirigeant choisit « conseil » : une ligne, pour SON entreprise", async () => {
      const ecrit = await enregistrerLeReglage(A, normaliserReglage({ metier: "conseil" }));
      assert.deepEqual(ecrit, { metier: "conseil", ajoutes: [], retires: [] });
      const l = await ligne(A);
      assert.deepEqual([l?.metier, l?.ajoutes, l?.retires], ["conseil", [], []]);
      assert.deepEqual(await reglageDeLEntreprise(A), { metier: "conseil", ajoutes: [], retires: [] });
    });

    await verifier("⚠️  ce que le métier n'affiche pas n'est plus proposé à PERSONNE — Dirigeant compris", async () => {
      assert.deepEqual((await ecransCachesPourLEntreprise(A)).sort(), [...HORS_CONSEIL].sort());
      assert.deepEqual(deLErp(await ecransRetiresPour(dirigeante)), [...HORS_CONSEIL].sort());
      assert.deepEqual(deLErp(await ecransRetiresPour(salarie)), [...HORS_CONSEIL].sort());
      assert.ok(HORS_CONSEIL.includes("erp/ordres-fabrication") && HORS_CONSEIL.includes("erp/entrepots"));
    });

    await verifier("les refus par personne s'y AJOUTENT, sans doublon, et n'atteignent toujours pas le Dirigeant", async () => {
      // Paul n'a plus les devis ; et un écran hors métier lui est aussi retiré en propre.
      await remplacerRefus(A, PAUL, [{ base: "erp", slug: "devis" }, { base: "erp", slug: "entrepots" }, { base: "rh", slug: "salaries" }], MARIE);
      const pourPaul = await ecransRetiresPour(salarie);
      assert.deepEqual(deLErp(pourPaul), [...HORS_CONSEIL, "erp/devis"].sort());
      assert.equal(pourPaul.filter((e) => e === "erp/entrepots").length, 1, "un écran retiré deux fois n'est qu'un écran");
      assert.ok(pourPaul.includes("rh/salaries"));
      const pourMarie = await ecransRetiresPour(dirigeante);
      assert.ok(!pourMarie.includes("erp/devis") && !pourMarie.includes("rh/salaries"));
    });

    await verifier("⚠️  des refus restés au nom d'une personne devenue Dirigeante ne s'appliquent pas à elle", async () => {
      // Ce que laisse une promotion : des lignes posées quand elle était salariée.
      await remplacerRefus(A, MARIE, [{ base: "erp", slug: "clients" }, { base: "gantt", slug: "projets" }], MARIE);
      const pourMarie = await ecransRetiresPour(dirigeante);
      assert.ok(!pourMarie.includes("erp/clients") && !pourMarie.includes("gantt/projets"));
      // Le métier, lui, la concerne toujours.
      assert.deepEqual(deLErp(pourMarie), [...HORS_CONSEIL].sort());
      await remplacerRefus(A, MARIE, [], MARIE);
    });

    await verifier("l'écran des accès par salarié ne propose plus les écrans hors métier", async () => {
      const cles = (await apercuAcces(A)).ecrans.map((e) => e.cle);
      for (const e of HORS_CONSEIL) assert.ok(!cles.includes(e), e);
      for (const e of ecransDuMetier("conseil")) assert.ok(cles.includes(e), e);
      assert.ok(cles.includes("rh/salaries") && cles.includes("gantt/projets"), "les autres logiciels ne sont pas touchés");
    });

    await verifier("ce que le Dirigeant coche est gardé comme un ÉCART au métier, et relu tel quel", async () => {
      const coches = [...ecransDuMetier("conseil").filter((e) => e !== "erp/fournisseurs"), "erp/commandes"];
      await enregistrerLeReglage(A, reglageDepuisLesCoches("conseil", coches));
      const l = await ligne(A);
      assert.deepEqual([l?.metier, l?.ajoutes, l?.retires], ["conseil", ["erp/commandes"], ["erp/fournisseurs"]]);
      const caches = await ecransCachesPourLEntreprise(A);
      assert.ok(caches.includes("erp/fournisseurs") && !caches.includes("erp/commandes"));
      assert.deepEqual(caches.sort(), ecransCaches(await reglageDeLEntreprise(A)).sort());
    });

    await verifier("changer de métier REMPLACE le réglage : une seule ligne, les anciens écarts partis", async () => {
      const avant = await ligne(A);
      await enregistrerLeReglage(A, normaliserReglage({ metier: "negoce" }));
      const apres = await ligne(A);
      assert.deepEqual([apres?.metier, apres?.ajoutes, apres?.retires], ["negoce", [], []]);
      assert.equal((await racine.query("SELECT count(*)::int AS n FROM erp_metiers WHERE tenant_id = $1", [A])).rows[0].n, 1);
      assert.ok(apres!.modifie_le.getTime() >= avant!.modifie_le.getTime());
      assert.ok(!(await ecransCachesPourLEntreprise(A)).includes("erp/entrepots"), "un négociant a ses entrepôts");
    });

    await verifier("« tout l'ERP » est un choix comme un autre : la ligne reste, plus rien n'est caché", async () => {
      await enregistrerLeReglage(A, normaliserReglage({ metier: "tout" }));
      assert.equal((await ligne(A))?.metier, "tout");
      assert.deepEqual(await ecransCachesPourLEntreprise(A), []);
      assert.deepEqual(await reglageDeLEntreprise(A), { metier: "tout", ajoutes: [], retires: [] });
    });

    await verifier("ce que le dépôt écrit est relu contre le catalogue : ni métier inventé, ni écran inconnu en base", async () => {
      // Un nom que le catalogue ne connaît pas — « usinage » l'était ici avant
      // de devenir un vrai métier (16/10/2026) : on le vérifie, pour ne plus
      // éprouver par mégarde un métier connu.
      assert.equal((IDS_DES_METIERS as readonly string[]).includes(INCONNU), false);
      await enregistrerLeReglage(A, { metier: INCONNU as never, ajoutes: ["erp/nexiste-pas"], retires: ["rh/salaries", "erp/devis"] });
      const l = await ligne(A);
      assert.deepEqual([l?.metier, l?.ajoutes, l?.retires], ["tout", [], ["erp/devis"]]);
    });

    await verifier("⚠️  un métier que le code ne connaît PLUS se lit comme « tout l'ERP », pas comme une panne", async () => {
      // Écrit sous le rôle des migrations, comme le laisserait un catalogue plus ancien.
      assert.equal((IDS_DES_METIERS as readonly string[]).includes(INCONNU), false);
      await racine.query("UPDATE erp_metiers SET metier = $2, ajoutes = '{erp/ancien-ecran}', retires = '{erp/devis,erp/disparu}' WHERE tenant_id = $1", [A, INCONNU]);
      assert.deepEqual(await reglageDeLEntreprise(A), { metier: "tout", ajoutes: [], retires: ["erp/devis"] });
      assert.deepEqual(await ecransCachesPourLEntreprise(A), ["erp/devis"]);
    });

    await enregistrerLeReglage(A, normaliserReglage({ metier: "conseil" }));

    await verifier("⚠️  une autre entreprise ne lit rien de celle-ci, et son choix ne touche pas le sien", async () => {
      assert.equal(await reglageDeLEntreprise(B), null);
      assert.deepEqual(await ecransCachesPourLEntreprise(B), []);
      assert.deepEqual(deLErp(await ecransRetiresPour({ tenantId: B, userId: AUTRE, isManager: true })), []);
      await enregistrerLeReglage(B, normaliserReglage({ metier: "atelier" }));
      assert.equal((await ligne(B))?.metier, "atelier");
      assert.equal((await ligne(A))?.metier, "conseil");
      assert.deepEqual((await ecransCachesPourLEntreprise(A)).sort(), [...HORS_CONSEIL].sort());
    });

    await verifier("⚠️  ni n'écrit chez elle : depuis une entreprise, la ligne d'une autre est refusée par la politique", async () => {
      await application.query("BEGIN");
      // Le ROLLBACK est garanti : une écriture qui PASSERAIT à tort resterait
      // en suspens, et le ménage final attendrait son verrou sans fin.
      try {
        await application.query("SELECT set_config('app.current_tenant_id', $1, true)", [A]);
        // Elle ne VOIT que la sienne.
        const vues = await application.query("SELECT tenant_id FROM erp_metiers");
        assert.deepEqual(vues.rows, [{ tenant_id: A }]);
        // Une mise à jour hors de sa portée ne touche AUCUNE ligne — sans erreur.
        const touchees = await application.query("UPDATE erp_metiers SET metier = 'tout' WHERE tenant_id = $1", [B]);
        assert.equal(touchees.rowCount, 0);
        // Et l'écriture d'une ligne au nom d'une autre est refusée par la politique.
        // En DERNIER : ce refus annule la transaction, plus rien ne s'y lit ensuite.
        await assert.rejects(
          application.query("INSERT INTO erp_metiers (tenant_id, metier) VALUES ($1, 'tout') ON CONFLICT (tenant_id) DO UPDATE SET metier = 'tout'", [B]),
          /row-level security/,
        );
      } finally {
        await application.query("ROLLBACK");
      }
      assert.equal((await ligne(B))?.metier, "atelier");
    });

    await verifier("la base refuse ce que le code n'écrirait jamais", async () => {
      const ecrire = (metier: string, ajoutes: string[], retires: string[] = []) =>
        racine.query("UPDATE erp_metiers SET metier = $2, ajoutes = $3, retires = $4 WHERE tenant_id = $1", [B, metier, ajoutes, retires]);
      for (const metier of ["Atelier", "a", "", "atelier 2", "atelier_2", "x".repeat(25), "-atelier"]) {
        await assert.rejects(ecrire(metier, []), /violates check constraint|value too long/, JSON.stringify(metier));
      }
      for (const cle of ["devis", "erp/Devis", "erp/", "/devis", "erp devis", "erp/devis;", "ERP/devis"]) {
        await assert.rejects(ecrire("atelier", [cle]), /violates check constraint/, cle);
        await assert.rejects(ecrire("atelier", [], [cle]), /violates check constraint/, cle);
      }
      await assert.rejects(ecrire("atelier", Array.from({ length: 101 }, (_, i) => `erp/ecran-${i}`)), /violates check constraint/);
      await ecrire("atelier", ["erp/devis"], ["erp/clients"]);
      await assert.rejects(racine.query("INSERT INTO erp_metiers (tenant_id, metier) VALUES ($1, 'tout')", [B]), /duplicate key/, "une ligne par entreprise");
      await ecrire("atelier", []);
    });

    await verifier("l'application lit et pose, mais ne supprime pas ; sans entreprise courante elle ne voit rien", async () => {
      assert.equal((await application.query("SELECT count(*)::int AS n FROM erp_metiers")).rows[0].n, 0);
      await assert.rejects(application.query("DELETE FROM erp_metiers"), /permission denied/);
      await assert.rejects(application.query("TRUNCATE erp_metiers"), /permission denied/);
      // Forcé : même le propriétaire de la table (le rôle des migrations) y est soumis.
      const { rows } = await racine.query("SELECT relrowsecurity AS active, relforcerowsecurity AS force FROM pg_class WHERE relname = 'erp_metiers'");
      assert.deepEqual(rows[0], { active: true, force: true });
    });

    await verifier("l'exploitation compte les métiers choisis, sans lire le détail des écrans ni rien écrire ; la sauvegarde lit la table", async () => {
      const { rows } = await exploitation.query("SELECT metier, count(*)::int AS n FROM erp_metiers WHERE tenant_id = ANY($1::uuid[]) GROUP BY metier ORDER BY metier", [[A, B]]);
      assert.deepEqual(rows, [
        { metier: "atelier", n: 1 },
        { metier: "conseil", n: 1 },
      ]);
      await assert.rejects(exploitation.query("SELECT ajoutes FROM erp_metiers"), /permission denied/);
      await assert.rejects(exploitation.query("SELECT retires FROM erp_metiers"), /permission denied/);
      await assert.rejects(exploitation.query("SELECT * FROM erp_metiers"), /permission denied/);
      await assert.rejects(exploitation.query("UPDATE erp_metiers SET metier = 'tout'"), /permission denied/);
      await assert.rejects(exploitation.query("DELETE FROM erp_metiers"), /permission denied/);
      const droit = await racine.query("SELECT has_table_privilege('nodeos_backup', 'erp_metiers', 'SELECT') AS lit");
      assert.equal(droit.rows[0].lit, true);
    });

    await verifier("quand l'entreprise ferme, son réglage part avec elle — et pas celui des autres", async () => {
      await racine.query("DELETE FROM tenants WHERE id = $1", [A]);
      assert.equal(await ligne(A), undefined);
      assert.equal((await ligne(B))?.metier, "atelier");
    });
  } finally {
    await racine.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [[A, B]]);
    await Promise.all([racine.end(), application.end(), exploitation.end()]);
  }
}

main().then(
  () => {
    console.log(`\n${reussies} vérifications réussies contre PostgreSQL.`);
    process.exit(0);
  },
  (err) => {
    console.error(`\n✘ ÉCHEC après ${reussies} vérification(s) réussie(s) :`);
    console.error(err);
    process.exit(1);
  },
);
