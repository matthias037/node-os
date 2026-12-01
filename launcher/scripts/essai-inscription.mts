/**
 * Essai de la preuve d'adresse à l'inscription contre une VRAIE base, hors
 * session.
 *
 * `npm test` épingle le code ; il ne voit pas ce que PostgreSQL fait d'une
 * ligne en conflit, d'une preuve périmée ou de deux consommations au même
 * instant. Ici c'est le vrai code (`lib/auth/verification-email`) qui écrit et
 * relit `email_verifications`, sous le rôle de l'application.
 *
 * Ce que l'essai tient, et pourquoi cela compte : depuis le 11/10/2026, une
 * adresse prouvée par Google ou Microsoft dispense de composer un mot de passe.
 * Il faut donc que la base dise JUSTE d'où vient la preuve — et qu'une preuve
 * ne serve qu'une fois.
 *
 * La seconde moitié appelle la VRAIE route `/api/auth/register`, comme le
 * ferait un navigateur : avec ou sans le témoin signé, avec ou sans mot de
 * passe. Elle crée réellement l'entreprise, la personne et l'opération en
 * file — c'est dans la file qu'on lit si un mot de passe partirait chez Frappe.
 * Rien ne sort de la machine : ni e-mail (aucune invitation), ni Frappe (son
 * adresse n'est pas réglée, le contrôle du mot de passe laisse alors passer).
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     cd "chemin/vers/node-os" && ESSAIS=inscription ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

import { NextRequest } from "next/server";

import { COOKIE_PREUVE, porteurDePreuve } from "@/lib/auth/porteur-preuve";
import {
  consommerPreuve,
  emettreCode,
  marquerVerifieeParFournisseur,
  natureDeLaPreuve,
  verifierCode,
} from "@/lib/auth/verification-email";

// La messagerie doit paraître réglée : sans elle, l'inscription n'exige aucune
// preuve (c'est un autre chemin, et pas celui de la production). Rien ne part :
// la route n'écrit à personne quand aucune invitation n'est demandée.
process.env.MAIL_TRANSPORT = "smtp";
process.env.MAIL_FROM = "essai@exemple.fr";
process.env.SMTP_HOST = "127.0.0.1";
process.env.SMTP_USER = "essai@exemple.fr";
// Frappe n'est pas là : son contrôle du mot de passe laisse passer, à dessein.
delete process.env.FRAPPE_SERVER_URL;
delete process.env.FRAPPE_INTERNAL_URL;

const { POST: inscrire } = await import("@/app/api/auth/register/route");

const SUPER = process.env.ESSAI_DATABASE_URL_SUPER;
if (!SUPER) throw new Error("ESSAI_DATABASE_URL_SUPER manque : lancez cet essai par ops/essai-connecteurs.sh.");

let reussies = 0;
async function verifier(libelle: string, essai: () => Promise<void> | void): Promise<void> {
  await essai();
  console.log(`   ✔ ${libelle}`);
  reussies += 1;
}

/** Une adresse neuve par vérification : aucune ne dépend de la précédente. */
const adresse = () => `essai-${randomUUID().slice(0, 8)}@exemple.fr`;

const MOT_DE_PASSE = "Tracteur-Violet-27-Peupliers";
let appels = 0;

/** Un appel à la vraie route, depuis une adresse réseau neuve (la bride est par adresse). */
async function appeler(
  corps: Record<string, unknown>,
  temoin: string | null,
): Promise<{ statut: number; corps: Record<string, unknown>; cookie: string | null }> {
  appels += 1;
  const requete = new NextRequest("https://node-os.fr/api/auth/register", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": `198.51.100.${appels}`,
      ...(temoin ? { cookie: `${COOKIE_PREUVE}=${temoin}` } : {}),
    },
    body: JSON.stringify(corps),
  });
  const reponse = await inscrire(requete);
  return {
    statut: reponse.status,
    corps: (await reponse.json()) as Record<string, unknown>,
    cookie: reponse.headers.get("set-cookie"),
  };
}

const fiche = (email: string) => ({ fullName: "Marie Durand", email, companyName: `Essai ${email.slice(6, 14)}` });

async function main(): Promise<void> {
  const racine = new Client({ connectionString: SUPER });
  await racine.connect();
  const adresses: string[] = [];
  /** Les entreprises que la vraie route a créées : retirées à la fin. */
  const entreprises: string[] = [];
  const neuve = () => {
    const a = adresse();
    adresses.push(a);
    return a;
  };

  try {
    await verifier("un code demandé ne prouve rien tant qu'il n'est pas recopié", async () => {
      const a = neuve();
      await emettreCode(a);
      assert.equal(await natureDeLaPreuve(a), null);
      assert.equal(await consommerPreuve(a), null, "une ligne non vérifiée ne se consomme pas");
      const { rows } = await racine.query("SELECT count(*)::int AS n FROM email_verifications WHERE email = $1", [a]);
      assert.equal(rows[0].n, 1, "et elle n'est pas détruite pour autant : le code reste à recopier");
    });

    await verifier("le code recopié donne une preuve « code » — lue sans être consommée", async () => {
      const a = neuve();
      const { code } = await emettreCode(a);
      assert.deepEqual(await verifierCode(a, code), { ok: true });
      assert.equal(await natureDeLaPreuve(a), "code");
      assert.equal(await natureDeLaPreuve(a), "code", "la lire ne la consomme pas");
    });

    await verifier("une preuve ne sert qu'UNE fois, et dit d'où elle venait", async () => {
      const a = neuve();
      const { code } = await emettreCode(a);
      await verifierCode(a, code);
      assert.equal(await consommerPreuve(a), "code");
      assert.equal(await consommerPreuve(a), null);
      assert.equal(await natureDeLaPreuve(a), null);
    });

    await verifier("Google ou Microsoft donne une preuve « fournisseur »", async () => {
      const a = neuve();
      await marquerVerifieeParFournisseur(a);
      assert.equal(await natureDeLaPreuve(a), "fournisseur");
      assert.equal(await consommerPreuve(a), "fournisseur");
      assert.equal(await consommerPreuve(a), null);
    });

    await verifier("un code demandé AVANT de passer par le fournisseur est effacé : la preuve est bien « fournisseur »", async () => {
      // Sans cela, la personne revenue de Google — à qui l'écran ne montre plus
      // de champ — se verrait réclamer un mot de passe.
      const a = neuve();
      const { code } = await emettreCode(a);
      await marquerVerifieeParFournisseur(a);
      assert.equal(await natureDeLaPreuve(a), "fournisseur");
      // Et l'ancien code n'ouvre plus rien.
      const apres = await verifierCode(a, code);
      assert.equal(apres.ok, false);
      assert.equal(await consommerPreuve(a), "fournisseur");
    });

    await verifier("un code redemandé APRÈS le fournisseur retire la preuve : il faut le recopier", async () => {
      // Sinon une preuve « fournisseur » survivrait à un changement d'avis, et
      // dispenserait de mot de passe quelqu'un qui a choisi l'autre chemin.
      const a = neuve();
      await marquerVerifieeParFournisseur(a);
      const { code } = await emettreCode(a);
      assert.equal(await natureDeLaPreuve(a), null);
      assert.equal(await consommerPreuve(a), null);
      await verifierCode(a, code);
      assert.equal(await natureDeLaPreuve(a), "code");
    });

    await verifier("une preuve de plus d'une heure ne vaut plus rien", async () => {
      const a = neuve();
      await marquerVerifieeParFournisseur(a);
      await racine.query("UPDATE email_verifications SET verifie_le = now() - interval '61 minutes' WHERE email = $1", [a]);
      assert.equal(await natureDeLaPreuve(a), null);
      assert.equal(await consommerPreuve(a), null);
      // À 59 minutes, elle vaut encore.
      await racine.query("UPDATE email_verifications SET verifie_le = now() - interval '59 minutes' WHERE email = $1", [a]);
      assert.equal(await natureDeLaPreuve(a), "fournisseur");
    });

    await verifier("deux inscriptions au même instant sur la même adresse : une seule obtient la preuve", async () => {
      const a = neuve();
      await marquerVerifieeParFournisseur(a);
      const obtenues = await Promise.all(Array.from({ length: 6 }, () => consommerPreuve(a)));
      assert.equal(obtenues.filter((o) => o !== null).length, 1, JSON.stringify(obtenues));
    });

    await verifier("l'adresse est comparée sans sa casse ni ses espaces", async () => {
      const a = neuve();
      await marquerVerifieeParFournisseur(`  ${a.toUpperCase()} `);
      assert.equal(await natureDeLaPreuve(a), "fournisseur");
      // Lue, elle aussi, quelle que soit l'écriture reçue du formulaire.
      assert.equal(await natureDeLaPreuve(` ${a.toUpperCase()}  `), "fournisseur");
      assert.equal(await consommerPreuve(` ${a.replace("essai", "ESSAI")}`), "fournisseur");
    });

    await verifier("la preuve d'une adresse n'est pas celle d'une autre", async () => {
      const a = neuve();
      const b = neuve();
      await marquerVerifieeParFournisseur(a);
      assert.equal(await natureDeLaPreuve(b), null);
      assert.equal(await consommerPreuve(b), null);
      assert.equal(await natureDeLaPreuve(a), "fournisseur", "et celle de la première est intacte");
    });
    // ── La vraie route, comme le ferait un navigateur ───────────────────────

    /** La charge de l'opération de création, telle qu'elle partirait chez Frappe. */
    const chargeEnFile = async (tenantId: unknown) => {
      const { rows } = await racine.query<{ payload: { manager?: Record<string, unknown> } }>(
        "SELECT payload FROM frappe_sync_queue WHERE tenant_id = $1 AND operation = 'provision_tenant'",
        [tenantId],
      );
      assert.equal(rows.length, 1, "une seule opération de création en file");
      return rows[0].payload;
    };

    await verifier("après Google : l'espace est créé SANS mot de passe, et rien n'en part chez Frappe", async () => {
      const a = neuve();
      await marquerVerifieeParFournisseur(a);
      const r = await appeler(fiche(a), porteurDePreuve(a, new Date()));
      assert.equal(r.statut, 201, JSON.stringify(r.corps));
      assert.equal(r.corps.sansMotDePasse, true);
      entreprises.push(String(r.corps.tenantId));
      const charge = await chargeEnFile(r.corps.tenantId);
      assert.equal(charge.manager?.email, a);
      assert.ok(!("password" in (charge.manager ?? {})), "aucune clé de mot de passe, même vide");
      // La preuve a servi, et le témoin est retiré.
      assert.equal(await natureDeLaPreuve(a), null);
      assert.match(r.cookie ?? "", /nodeos_preuve=;.*Max-Age=0/i);
    });

    await verifier("⚠️  après Google, un mot de passe envoyé quand même n'est PAS posé", async () => {
      // Un autre navigateur qui connaîtrait l'adresse ne doit pas pouvoir
      // glisser le sien dans le compte de la personne.
      const a = neuve();
      await marquerVerifieeParFournisseur(a);
      const r = await appeler({ ...fiche(a), password: MOT_DE_PASSE }, porteurDePreuve(a, new Date()));
      assert.equal(r.statut, 201, JSON.stringify(r.corps));
      assert.equal(r.corps.sansMotDePasse, true);
      entreprises.push(String(r.corps.tenantId));
      assert.ok(!("password" in ((await chargeEnFile(r.corps.tenantId)).manager ?? {})));
    });

    await verifier("⚠️  sans le témoin du navigateur, rien n'est créé — et la preuve de la personne reste intacte", async () => {
      const a = neuve();
      await marquerVerifieeParFournisseur(a);
      const sans = await appeler(fiche(a), null);
      assert.equal(sans.statut, 403);
      assert.equal(sans.corps.error, "email_non_verifie");
      // Le témoin d'une AUTRE adresse, pourtant signé par nous, ne vaut pas mieux.
      const autre = await appeler(fiche(a), porteurDePreuve(neuve(), new Date()));
      assert.equal(autre.statut, 403);
      // Ni un témoin périmé.
      const perime = await appeler(fiche(a), porteurDePreuve(a, new Date(Date.now() - 61 * 60_000)));
      assert.equal(perime.statut, 403);
      assert.equal(await natureDeLaPreuve(a), "fournisseur", "trois tentatives, et la preuve est toujours là");
      const { rows } = await racine.query("SELECT count(*)::int AS n FROM user_directory WHERE email = $1", [a]);
      assert.equal(rows[0].n, 0, "aucun compte n'a été créé");
      // La personne, elle, aboutit encore.
      const elle = await appeler(fiche(a), porteurDePreuve(a, new Date()));
      assert.equal(elle.statut, 201, JSON.stringify(elle.corps));
      entreprises.push(String(elle.corps.tenantId));
    });

    await verifier("après un code : le mot de passe reste exigé, et il part bien avec le compte", async () => {
      const a = neuve();
      const { code } = await emettreCode(a);
      await verifierCode(a, code);
      const temoin = porteurDePreuve(a, new Date());

      const sans = await appeler(fiche(a), temoin);
      assert.equal(sans.statut, 400);
      assert.equal(sans.corps.error, "mot_de_passe_requis");
      const faible = await appeler({ ...fiche(a), password: "court" }, temoin);
      assert.equal(faible.statut, 400);
      assert.equal(faible.corps.error, "weak_password");
      assert.equal(await natureDeLaPreuve(a), "code", "un refus de mot de passe ne brûle pas la preuve");

      const avec = await appeler({ ...fiche(a), password: MOT_DE_PASSE }, temoin);
      assert.equal(avec.statut, 201, JSON.stringify(avec.corps));
      assert.equal(avec.corps.sansMotDePasse, false);
      entreprises.push(String(avec.corps.tenantId));
      assert.equal((await chargeEnFile(avec.corps.tenantId)).manager?.password, MOT_DE_PASSE);
    });

    await verifier("écrire « via google » dans la requête ne dispense de rien", async () => {
      // Une adresse seulement prouvée par un code, ou pas prouvée du tout.
      const a = neuve();
      const { code } = await emettreCode(a);
      await verifierCode(a, code);
      const r = await appeler({ ...fiche(a), via: "google", sansMotDePasse: true }, porteurDePreuve(a, new Date()));
      assert.equal(r.statut, 400);
      assert.equal(r.corps.error, "mot_de_passe_requis");

      const b = neuve();
      const nue = await appeler({ ...fiche(b), via: "google" }, porteurDePreuve(b, new Date()));
      assert.equal(nue.statut, 400, "sans preuve : un mot de passe est d'abord réclamé");
      const forte = await appeler({ ...fiche(b), via: "google", password: MOT_DE_PASSE }, porteurDePreuve(b, new Date()));
      assert.equal(forte.statut, 403, "et avec un mot de passe : l'adresse n'est pas vérifiée");
      assert.equal(forte.corps.error, "email_non_verifie");
    });

    await verifier("une preuve ne crée qu'UN espace, même demandé deux fois de suite", async () => {
      const a = neuve();
      await marquerVerifieeParFournisseur(a);
      const temoin = porteurDePreuve(a, new Date());
      const [x, y] = await Promise.all([appeler(fiche(a), temoin), appeler(fiche(a), temoin)]);
      const statuts = [x.statut, y.statut].sort();
      assert.equal(statuts[0], 201, JSON.stringify([x.corps, y.corps]));
      // Selon l'instant où elle arrive : la preuve n'est plus là (400, un mot
      // de passe est alors réclamé ; ou 403), ou l'adresse est déjà prise (409).
      assert.ok([400, 403, 409].includes(statuts[1]), `la seconde est refusée (${statuts[1]})`);
      for (const r of [x, y]) if (r.statut === 201) entreprises.push(String(r.corps.tenantId));
      const { rows } = await racine.query("SELECT count(*)::int AS n FROM user_directory WHERE email = $1", [a]);
      assert.equal(rows[0].n, 1);
    });
  } finally {
    await racine.query("DELETE FROM email_verifications WHERE email = ANY($1::text[])", [adresses]);
    await racine.query("DELETE FROM tenants WHERE id = ANY($1::uuid[])", [entreprises]);
    await racine.query("DELETE FROM rate_limits WHERE bucket LIKE 'register:198.51.100.%'");
    await racine.end();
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
