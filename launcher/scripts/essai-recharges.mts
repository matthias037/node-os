/**
 * Essai des recharges vendues contre une VRAIE base, hors session.
 *
 * `npm test` vérifie la lecture d'un paiement (`montantsPayes`). Il ne voit pas
 * ce que PostgreSQL fait d'une vente rejouée, ni si une entreprise lit celles
 * d'une autre, ni — surtout — si la REPRISE des achats d'avant, écrite dans la
 * migration 073, reprend quoi que ce soit : elle tourne sous le propriétaire
 * des tables, que la RLS forcée rend aveugle sans entreprise courante.
 *
 * Ici c'est le vrai code (`lib/billing/ventes-recharges.ts`,
 * `lib/admin/recharges.ts`, `lib/admin/overview.ts`) et le vrai texte de la
 * migration, sous les vrais rôles.
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     cd "chemin/vers/node-os" && ESSAIS=recharges ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";

import { addCredits } from "@/lib/credits/credits-service";
import { enregistrerVenteRecharge } from "@/lib/billing/ventes-recharges";
import { withAdminRead } from "@/lib/db/admin";
import { lireRecharges } from "@/lib/admin/recharges";
import { loadAdminOverview } from "@/lib/admin/overview";

function variable(nom: string): string {
  const valeur = process.env[nom];
  if (!valeur) throw new Error(`${nom} manquant : lancez cet essai par ops/essai-connecteurs.sh.`);
  return valeur;
}

let reussies = 0;
async function verifier(libelle: string, essai: () => Promise<void> | void): Promise<void> {
  await essai();
  reussies += 1;
  console.log(`   ✔ ${libelle}`);
}

const racine = new Client({ connectionString: variable("ESSAI_DATABASE_URL_SUPER") });
const application = new Client({ connectionString: variable("DATABASE_URL") });
const exploitation = new Client({ connectionString: variable("DATABASE_URL_ADMIN") });
// Le rôle des migrations : propriétaire des tables, et soumis à la RLS forcée.
const proprietaire = new Client({ connectionString: variable("ESSAI_DATABASE_URL_OWNER") });

const A = randomUUID();
const B = randomUUID();
const MARIE = randomUUID();
const MARQUE = `essai-recharges-${A.slice(0, 8)}`;
const HIER = new Date(Date.now() - 86_400_000);

/** La reprise, telle que la migration l'écrit — lue dans son fichier, pas recopiée. */
const REPRISE = (() => {
  const sql = readFileSync(new URL("../migrations/073_ventes_recharges.up.sql", import.meta.url), "utf8");
  const bloc = /-- <reprise>\n([\s\S]+?)\n-- <\/reprise>/.exec(sql);
  if (!bloc) throw new Error("La reprise n'est plus balisée dans la migration 073.");
  return bloc[1];
})();

const ventes = async (tenant: string) =>
  (
    await racine.query(
      `SELECT pack, credits, montant_ht_cents AS ht, montant_ttc_cents AS ttc, devise, origine, ref, le
         FROM ventes_recharges WHERE tenant_id = $1 ORDER BY le, ref`,
      [tenant],
    )
  ).rows as { pack: string; credits: number; ht: number; ttc: number; devise: string; origine: string; ref: string; le: Date }[];

/** Un paiement abouti, tel que le webhook le laisse : l'événement, puis les crédits. */
async function achatDAvant(tenant: string, evenement: string, pack: string, credits: number): Promise<void> {
  await racine.query(
    `INSERT INTO stripe_events (event_id, type, tenant_id, status) VALUES ($1, 'checkout.session.completed', $2, 'done')`,
    [evenement, tenant],
  );
  await addCredits({
    tenantId: tenant,
    userId: tenant === A ? MARIE : undefined,
    amount: credits,
    // Le libellé exact du webhook, espace insécable compris.
    reason: `Achat recharge Stripe (${pack}: +${credits.toLocaleString("fr-FR")} crédits)`,
    ref: `stripe_event:${evenement}`,
  });
}

async function main(): Promise<void> {
  await Promise.all([racine.connect(), application.connect(), exploitation.connect(), proprietaire.connect()]);
  await racine.query(
    `INSERT INTO tenants (id, name, plan, frappe_site) VALUES ($1, 'Atelier Essai', 'starter', $3), ($2, 'Autre Essai', 'freemium', $4)`,
    [A, B, `${MARQUE}-a.node-os.fr`, `${MARQUE}-b.node-os.fr`],
  );
  await racine.query(`INSERT INTO users (id, tenant_id, email, full_name, role) VALUES ($1, $2, $3, 'Marie Durand', 'manager')`, [
    MARIE,
    A,
    `marie@${MARQUE}.example`,
  ]);

  try {
    // ── La reprise des achats d'avant ─────────────────────────────────────
    await achatDAvant(A, `evt_${MARQUE}_1k`, "pack_1k", 1000);
    await achatDAvant(B, `evt_${MARQUE}_10k`, "pack_10k", 10000);

    await verifier("⚠️  sans entreprise courante, le rôle des migrations ne voit AUCUNE ligne de crédits", async () => {
      const vues = (await proprietaire.query("SELECT count(*)::int AS n FROM credit_transactions")).rows[0].n;
      const reelles = (await racine.query("SELECT count(*)::int AS n FROM credit_transactions WHERE tenant_id = ANY($1::uuid[])", [[A, B]])).rows[0].n;
      assert.equal(vues, 0, "c'est le piège : une reprise d'un seul INSERT … SELECT ne reprendrait rien");
      assert.equal(reelles, 2);
    });

    await verifier("la reprise de la migration reprend pourtant chaque achat, chez la bonne entreprise", async () => {
      await proprietaire.query(REPRISE);
      const a = await ventes(A);
      const b = await ventes(B);
      assert.equal(a.length, 1);
      assert.deepEqual(
        { pack: a[0].pack, credits: a[0].credits, ht: a[0].ht, ttc: a[0].ttc, devise: a[0].devise, origine: a[0].origine, ref: a[0].ref },
        { pack: "pack_1k", credits: 1000, ht: 1000, ttc: 1000, devise: "eur", origine: "catalogue", ref: `stripe_event:evt_${MARQUE}_1k` },
      );
      assert.deepEqual({ pack: b[0].pack, ht: b[0].ht, origine: b[0].origine }, { pack: "pack_10k", ht: 8000, origine: "catalogue" });
    });

    await verifier("la vente reprise porte la date de l'achat, pas celle de la migration", async () => {
      const credit = (await racine.query("SELECT created_at FROM credit_transactions WHERE tenant_id = $1 AND ref = $2", [A, `stripe_event:evt_${MARQUE}_1k`]))
        .rows[0].created_at as Date;
      await racine.query("UPDATE credit_transactions SET created_at = $3 WHERE tenant_id = $1 AND ref = $2", [A, `stripe_event:evt_${MARQUE}_1k`, HIER]);
      await racine.query("DELETE FROM ventes_recharges WHERE tenant_id = $1", [A]);
      await proprietaire.query(REPRISE);
      assert.notEqual(credit.getTime(), HIER.getTime());
      assert.equal((await ventes(A))[0].le.getTime(), HIER.getTime());
    });

    await verifier("rejouée, la reprise n'ajoute rien", async () => {
      await proprietaire.query(REPRISE);
      await proprietaire.query(REPRISE);
      assert.equal((await ventes(A)).length, 1);
      assert.equal((await ventes(B)).length, 1);
    });

    await verifier("la reprise ne laisse pas d'entreprise courante derrière elle", async () => {
      const { rows } = await proprietaire.query("SELECT current_setting('app.current_tenant_id', true) AS courant");
      assert.ok(!rows[0].courant, "une migration suivante écrirait chez la dernière entreprise reprise");
    });

    await verifier("ce qui n'est pas une recharge n'est pas repris : un forfait, un nom inconnu, un nombre de crédits qui ne colle pas", async () => {
      const autres: [string, string, number][] = [
        [`evt_${MARQUE}_forfait`, "stripe:starter", 3000],
        [`evt_${MARQUE}_inconnu`, "Achat recharge Stripe (pack_99k: +99 000 crédits)", 99000],
        [`evt_${MARQUE}_ecart`, "Achat recharge Stripe (pack_4k: +1 000 crédits)", 1000],
      ];
      for (const [evenement, raison, credits] of autres) {
        await racine.query(`INSERT INTO stripe_events (event_id, type, tenant_id, status) VALUES ($1, 'checkout.session.completed', $2, 'done')`, [evenement, A]);
        await addCredits({ tenantId: A, amount: credits, reason: raison, ref: `stripe_event:${evenement}` });
      }
      // Un paiement resté en cours de traitement, et un autre type d'événement.
      await racine.query(
        `INSERT INTO stripe_events (event_id, type, tenant_id, status) VALUES ($1, 'checkout.session.completed', $3, 'processing'), ($2, 'invoice.paid', $3, 'done')`,
        [`evt_${MARQUE}_encours`, `evt_${MARQUE}_facture`, A],
      );
      await addCredits({ tenantId: A, amount: 4000, reason: "Achat recharge Stripe (pack_4k: +4 000 crédits)", ref: `stripe_event:evt_${MARQUE}_encours` });
      await addCredits({ tenantId: A, amount: 4000, reason: "Achat recharge Stripe (pack_4k: +4 000 crédits)", ref: `stripe_event:evt_${MARQUE}_facture` });
      await proprietaire.query(REPRISE);
      assert.deepEqual(
        (await ventes(A)).map((v) => v.pack),
        ["pack_1k"],
        "mieux vaut un trou qu'un montant inventé",
      );
    });

    // ── Le vrai code, au moment du paiement ───────────────────────────────
    const REF = `stripe_event:evt_${MARQUE}_neuf`;
    // L'instant du PAIEMENT, une heure avant son traitement. Pris « maintenant »,
    // il tombait dans la même milliseconde que l'écriture : une vente datée de
    // son écriture passait l'essai, par coïncidence.
    const PAIEMENT = new Date(Date.now() - 3_600_000);

    await verifier("une vente payée s'écrit avec ce qui a été réglé", async () => {
      const ecrite = await enregistrerVenteRecharge({
        tenantId: A,
        pack: "pack_4k",
        credits: 4000,
        montants: { htCents: 3500, ttcCents: 4200, devise: "eur" },
        ref: REF,
        le: PAIEMENT,
      });
      assert.equal(ecrite, true);
      const v = (await ventes(A)).find((x) => x.ref === REF)!;
      assert.deepEqual(
        { pack: v.pack, credits: v.credits, ht: v.ht, ttc: v.ttc, devise: v.devise, origine: v.origine },
        { pack: "pack_4k", credits: 4000, ht: 3500, ttc: 4200, devise: "eur", origine: "stripe" },
      );
      assert.equal(v.le.getTime(), PAIEMENT.getTime(), "l'instant du paiement, pas celui de l'écriture");
    });

    await verifier("⚠️  Stripe rejoue l'événement : la vente n'est pas comptée deux fois, et son montant ne change pas", async () => {
      const ecrite = await enregistrerVenteRecharge({
        tenantId: A,
        pack: "pack_4k",
        credits: 4000,
        montants: { htCents: 9999, ttcCents: 9999, devise: "eur" },
        ref: REF,
        le: new Date(),
      });
      assert.equal(ecrite, false);
      const memes = (await ventes(A)).filter((x) => x.ref === REF);
      assert.equal(memes.length, 1);
      assert.equal(memes[0].ht, 3500);
      assert.equal(memes[0].le.getTime(), PAIEMENT.getTime(), "ni sa date");
    });

    await verifier("un nom de recharge que la base refuserait est écrit « inconnu », la vente n'est pas perdue", async () => {
      await enregistrerVenteRecharge({
        tenantId: A,
        pack: "Pack Bizarre !",
        credits: 500,
        montants: { htCents: 500, ttcCents: 500, devise: "eur" },
        ref: `${REF}_bizarre`,
        le: PAIEMENT,
      });
      assert.equal((await ventes(A)).find((x) => x.ref === `${REF}_bizarre`)?.pack, "inconnu");
    });

    await verifier("une entreprise ne lit pas les ventes d'une autre, et n'écrit pas chez elle", async () => {
      await application.query("BEGIN");
      // ⚠️  Le ROLLBACK est garanti : une écriture qui PASSERAIT à tort resterait
      //     en suspens, et le ménage final attendrait son verrou sans fin.
      try {
        await application.query("SELECT set_config('app.current_tenant_id', $1, true)", [B]);
        const lues = (await application.query("SELECT tenant_id FROM ventes_recharges")).rows;
        assert.ok(lues.length > 0 && lues.every((l) => l.tenant_id === B));
        await assert.rejects(
          application.query(
            `INSERT INTO ventes_recharges (tenant_id, pack, credits, montant_ht_cents, montant_ttc_cents, devise, origine, ref)
             VALUES ($1, 'pack_1k', 1000, 1000, 1000, 'eur', 'stripe', 'chez-le-voisin')`,
            [A],
          ),
          /row-level security/,
        );
      } finally {
        await application.query("ROLLBACK");
      }
    });

    await verifier("l'application écrit une vente et ne la retouche jamais ; sans entreprise courante elle ne voit rien", async () => {
      assert.equal((await application.query("SELECT count(*)::int AS n FROM ventes_recharges")).rows[0].n, 0);
      await assert.rejects(application.query("UPDATE ventes_recharges SET montant_ht_cents = 0"), /permission denied/);
      await assert.rejects(application.query("DELETE FROM ventes_recharges"), /permission denied/);
      await assert.rejects(application.query("TRUNCATE ventes_recharges"), /permission denied/);
      const { rows } = await racine.query("SELECT relrowsecurity AS active, relforcerowsecurity AS force FROM pg_class WHERE relname = 'ventes_recharges'");
      assert.deepEqual(rows[0], { active: true, force: true });
    });

    await verifier("la base refuse ce que le code n'écrirait jamais", async () => {
      const ecrire = (c: Partial<Record<"pack" | "devise" | "origine" | "ref", string>> & { credits?: number; ht?: number; ttc?: number }) =>
        racine.query(
          `INSERT INTO ventes_recharges (tenant_id, pack, credits, montant_ht_cents, montant_ttc_cents, devise, origine, ref)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [B, c.pack ?? "pack_1k", c.credits ?? 1000, c.ht ?? 1000, c.ttc ?? 1000, c.devise ?? "eur", c.origine ?? "stripe", c.ref ?? randomUUID()],
        );
      await assert.rejects(ecrire({ ht: -1 }), /violates check constraint/);
      await assert.rejects(ecrire({ ht: 1200, ttc: 1000 }), /violates check constraint/, "un hors-taxes plus grand que le toutes-taxes");
      await assert.rejects(ecrire({ credits: 0 }), /violates check constraint/);
      await assert.rejects(ecrire({ devise: "EUR" }), /violates check constraint/);
      await assert.rejects(ecrire({ origine: "estimation" }), /violates check constraint/);
      await assert.rejects(ecrire({ pack: "Pack Bizarre !" }), /violates check constraint/);
      await assert.rejects(ecrire({ ref: "" }), /violates check constraint/);
      await assert.rejects(ecrire({ ref: `stripe_event:evt_${MARQUE}_10k` }), /duplicate key/, "une vente par paiement");
    });

    // ── Ce que l'exploitation en lit ──────────────────────────────────────
    await verifier("l'exploitation additionne les euros, sépare les trente derniers jours, et met à part les autres monnaies", async () => {
      // Une vente de quarante jours, et une en dollars.
      await racine.query(
        `INSERT INTO ventes_recharges (tenant_id, pack, credits, montant_ht_cents, montant_ttc_cents, devise, origine, ref, le)
         VALUES ($1, 'pack_30k', 30000, 20000, 20000, 'eur', 'stripe', 'ancienne', now() - interval '40 days'),
                ($1, 'pack_1k', 1000, 1100, 1100, 'usd', 'stripe', 'en-dollars', now())`,
        [B],
      );
      const avant = await withAdminRead((tx) => lireRecharges(tx));
      // La base jetable peut porter d'autres ventes : on raisonne en écart.
      await racine.query("DELETE FROM ventes_recharges WHERE tenant_id = ANY($1::uuid[])", [[A, B]]);
      const vide = await withAdminRead((tx) => lireRecharges(tx));
      assert.equal(avant.nature, "mesuré");
      // A : 1 000 (reprise) + 3 500 + 500 ; B : 8 000 (reprise) + 20 000 (ancienne).
      assert.equal(avant.total.htCents - vide.total.htCents, 1000 + 3500 + 500 + 8000 + 20000);
      assert.equal(avant.total.nombre - vide.total.nombre, 5);
      assert.equal(avant.trenteJours.htCents - vide.trenteJours.htCents, 1000 + 3500 + 500 + 8000, "la vente de quarante jours n'y est pas");
      assert.equal(avant.trenteJours.nombre - vide.trenteJours.nombre, 4);
      assert.equal(avant.horsEuro - vide.horsEuro, 1);
      assert.ok(!avant.dernieres.some((v) => v.htCents === 1100), "une vente en dollars ne se glisse pas dans la liste en euros");
    });

    await verifier("la liste nomme l'entreprise et la recharge, la plus récente d'abord, et signale un montant repris du catalogue", async () => {
      await racine.query(
        `INSERT INTO ventes_recharges (tenant_id, pack, credits, montant_ht_cents, montant_ttc_cents, devise, origine, ref, le)
         VALUES ($1, 'pack_1k', 1000, 1000, 1000, 'eur', 'catalogue', 'reprise', now() - interval '1 day'),
                ($1, 'pack_4k', 4000, 3500, 4200, 'eur', 'stripe', 'recente', now() + interval '1 minute'),
                ($2, 'inconnu', 500, 500, 500, 'eur', 'stripe', 'sans-nom', now() - interval '2 days')`,
        [A, B],
      );
      const { dernieres } = await withAdminRead((tx) => lireRecharges(tx));
      const miennes = dernieres.filter((v) => ["Atelier Essai", "Autre Essai"].includes(v.entreprise));
      assert.deepEqual(
        miennes.map((v) => [v.entreprise, v.pack, v.credits, v.htCents, v.reconstitue]),
        [
          // 35 € hors taxes, 42 € réglés : c'est le hors-taxes que l'écran montre.
          ["Atelier Essai", "Pack Croissance", 4000, 3500, false],
          ["Atelier Essai", "Pack Découverte", 1000, 1000, true],
          ["Autre Essai", "inconnu", 500, 500, false],
        ],
      );
      assert.ok(dernieres.length <= 10);
    });

    await verifier("la vue d'ensemble de l'exploitation les porte, à côté du revenu des abonnements", async () => {
      const vue = await loadAdminOverview();
      assert.equal(vue.recharges.nature, "mesuré");
      assert.ok(vue.recharges.total.htCents >= 1000 + 3500 + 500);
      assert.equal(vue.revenus.nature, "théorique");
      // Une recharge n'est pas un abonnement : elle ne gonfle pas le revenu mensuel.
      assert.equal(vue.revenus.mrrCents, 0);
    });

    await verifier("l'exploitation lit sans pouvoir écrire, la sauvegarde lit la table", async () => {
      await assert.rejects(exploitation.query("DELETE FROM ventes_recharges"), /permission denied/);
      await assert.rejects(exploitation.query("UPDATE ventes_recharges SET montant_ht_cents = 0"), /permission denied/);
      const droit = await racine.query("SELECT has_table_privilege('nodeos_backup', 'ventes_recharges', 'SELECT') AS lit");
      assert.equal(droit.rows[0].lit, true);
    });

    await verifier("quand l'entreprise ferme, ses ventes partent avec elle — et pas celles des autres", async () => {
      await racine.query("DELETE FROM tenants WHERE id = $1", [A]);
      assert.equal((await ventes(A)).length, 0);
      assert.equal((await ventes(B)).length, 1);
    });
  } finally {
    await racine.query("DELETE FROM stripe_events WHERE event_id LIKE $1", [`evt_${MARQUE}%`]);
    await racine.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [[A, B]]);
    await Promise.all([racine.end(), application.end(), exploitation.end(), proprietaire.end()]);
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
