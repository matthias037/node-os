/**
 * Essai de l'import des contacts contre une VRAIE base, hors session.
 *
 * `npm test` rejoue la logique avec des doubles : il ne voit ni une politique de
 * cloisonnement trop large, ni un droit laissé au rôle d'exploitation, ni une
 * requête qui oublie de filtrer sur la personne. Ici c'est le vrai code
 * (`lib/contacts`) qui écrit dans PostgreSQL, sous les vrais rôles et la RLS
 * forcée.
 *
 * Ce qu'il tient, et qui ne se voit nulle part ailleurs : un carnet d'adresses
 * n'est lu QUE par la personne qui l'a demandé, jamais après son échéance, et
 * l'importer ne touche pas à son compte relié.
 *
 * Restent des doubles : Google (People API) et Microsoft (Graph). Ce que les
 * vrais rendent d'un vrai carnet se constate sur un vrai compte
 * (`ops/IMPORT-CONTACTS.md`).
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     cd "chemin/vers/node-os" && ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

import { compteDe, enregistrerCompte, jetonValide, noterApprobation } from "@/lib/comptes-relies/depot";
import { consommerLiaison, ouvrirLiaison } from "@/lib/comptes-relies/etats";
import type { ContactDeCarnet } from "@/lib/contacts/carnet";
import { carnetDe, carnetsEnAttente, deposerCarnet, purgerCarnetsExpires, retirerCarnet } from "@/lib/contacts/depot";
import { SANS_CONTACTS, etatDesContacts } from "@/lib/contacts/etat";
import { lireEtDeposerLeCarnet } from "@/lib/contacts/import";
import { lireCarnetGoogle, lireCarnetOutlook } from "@/lib/contacts/lecture";
import { contactsOuverts, fournisseursDeContactsPour, pistesOuvertesA } from "@/lib/contacts/ouverture";
import { withTenant } from "@/lib/db/tenant";
import { PORTEE_AGENDA, PORTEE_CONTACTS } from "@/lib/google-agenda/oauth";
import { lireEtatDApprobation } from "@/lib/microsoft365/approbation";
import { clientGraph } from "@/lib/microsoft365/graph";
import { fauxCarnetGoogle, fauxCarnetOutlook, personneGoogle } from "../tests/donnees/faux-carnets";

function variable(nom: string): string {
  const valeur = process.env[nom];
  if (!valeur) throw new Error(`${nom} manquant`);
  return valeur;
}

let reussies = 0;
async function verifier(libelle: string, essai: () => Promise<void> | void): Promise<void> {
  await essai();
  reussies += 1;
  console.log(`   ✔ ${libelle}`);
}

const racine = new Client({ connectionString: variable("ESSAI_DATABASE_URL_SUPER") });
const exploitation = new Client({ connectionString: variable("DATABASE_URL_ADMIN") });
const fond = new Client({ connectionString: variable("DATABASE_URL_WORKER") });

const A = randomUUID();
const B = randomUUID();
const DIRIGEANTE = randomUUID();
const PAUL = randomUUID();
const LEA = randomUUID();
const DIRIGEANT_B = randomUUID();
const MARQUE = `essai-contacts-${A.slice(0, 8)}`;
const SITE_A = `${MARQUE}-a.node-os.fr`;

process.env.GOOGLE_OAUTH_CLIENT_ID = "essai.apps.googleusercontent.com";
process.env.GOOGLE_OAUTH_CLIENT_SECRET = "secret-d-essai-qui-ne-vaut-rien";
process.env.MICROSOFT_OAUTH_CLIENT_ID = "00000000-0000-4000-8000-00000000e55a";
process.env.MICROSOFT_OAUTH_CLIENT_SECRET = "secret-d-essai-qui-ne-vaut-rien";
// ⚠️  Tout le RESTE est ouvert à tous : l'agenda des deux fournisseurs, l'envoi
//     d'e-mails. L'import, lui, n'est ouvert qu'à A, et chez Google seulement.
process.env.MICROSOFT365_ESPACES = "*";
process.env.MICROSOFT365_COURRIER_ESPACES = "*";
process.env.GOOGLE_AGENDA_ESPACES = "*";
process.env.GOOGLE_CONTACTS_ESPACES = A;
process.env.MICROSOFT365_CONTACTS_ESPACES = "";

const personne = (userId: string, o: { tenantId?: string; isManager?: boolean } = {}) => ({
  tenantId: o.tenantId ?? A,
  userId,
  isManager: o.isManager ?? false,
  plan: "starter" as const,
});

const c = (prenom: string, email: string, o: Partial<ContactDeCarnet> = {}): ContactDeCarnet => ({
  prenom,
  nom: "",
  organisation: "",
  fonction: "",
  email,
  telephone: "",
  ...o,
});

const deposer = (userId: string, fournisseur: "google" | "microsoft", contacts: ContactDeCarnet[], tenantId = A) =>
  deposerCarnet({ tenantId, userId, fournisseur, compte: `${userId.slice(0, 6)}@exemple.fr`, contacts, tronque: false });

async function lignes(tenantId: string) {
  const { rows } = await racine.query(
    `SELECT user_id, fournisseur, compte, nombre, tronque, contacts, cree_le, expire_le FROM contacts_imports WHERE tenant_id = $1 ORDER BY cree_le, fournisseur`,
    [tenantId],
  );
  return rows as Array<{ user_id: string; fournisseur: string; compte: string; nombre: number; tronque: boolean; contacts: ContactDeCarnet[]; cree_le: Date; expire_le: Date }>;
}

const perimer = (userId: string, fournisseur: string) =>
  racine.query(`UPDATE contacts_imports SET expire_le = now() - interval '1 minute' WHERE user_id = $1 AND fournisseur = $2`, [userId, fournisseur]);

const refuseParLaBase = (motif: string | RegExp) => (err: unknown) =>
  err instanceof Error && (typeof motif === "string" ? err.message.includes(motif) : motif.test(err.message));

async function main(): Promise<void> {
  await racine.connect();
  await exploitation.connect();
  await fond.connect();
  await racine.query(`INSERT INTO tenants (id, name, plan, frappe_site) VALUES ($1, 'Atelier Essai', 'starter', $3), ($2, 'Autre Essai', 'starter', $4)`, [
    A,
    B,
    SITE_A,
    `${MARQUE}-b.node-os.fr`,
  ]);
  await racine.query(
    `INSERT INTO users (id, tenant_id, email, full_name, role) VALUES
       ($1, $5, $7, 'Marie Durand', 'manager'), ($2, $5, $8, 'Paul Henry', 'employee'),
       ($3, $5, $9, 'Léa Martin', 'employee'),  ($4, $6, $10, 'Autre Dirigeant', 'manager')`,
    [DIRIGEANTE, PAUL, LEA, DIRIGEANT_B, A, B, `marie@${MARQUE}.example`, `paul@${MARQUE}.example`, `lea@${MARQUE}.example`, `autre@${MARQUE}.example`],
  );

  try {
    console.log("   — ce que la base tient");

    await verifier("un carnet par personne et par fournisseur : relire remplace, deux fournisseurs cohabitent", async () => {
      await deposer(PAUL, "google", [c("Ancien", "ancien@x.fr"), c("Autre", "autre@x.fr")]);
      // Dès la première lecture : vingt-quatre heures, tenues par la base elle-même.
      const neuf = (await lignes(A))[0];
      assert.ok(Math.abs(neuf.expire_le.getTime() - neuf.cree_le.getTime() - 86_400_000) < 1000, "l'échéance d'un carnet neuf");
      // Le premier carnet a déjà vécu : il lui reste une heure.
      await racine.query(`UPDATE contacts_imports SET cree_le = now() - interval '23 hours', expire_le = now() + interval '1 hour' WHERE user_id = $1`, [PAUL]);
      const premier = (await lignes(A))[0];
      assert.equal(premier.nombre, 2);
      await deposer(PAUL, "google", [c("Nouveau", "nouveau@x.fr")]);
      await deposer(PAUL, "microsoft", [c("Outlook", "outlook@x.fr")]);
      const apres = await lignes(A);
      assert.equal(apres.length, 2);
      const google = apres.find((l) => l.fournisseur === "google")!;
      assert.deepEqual(google.contacts.map((x) => x.prenom), ["Nouveau"], "le précédent n'est plus nulle part");
      assert.equal(google.nombre, 1);
      // Relire repart de MAINTENANT, pour vingt-quatre heures — ni l'ancienne date, ni l'ancienne échéance.
      assert.ok(google.cree_le.getTime() - premier.cree_le.getTime() > 22 * 3_600_000, "la date de lecture est celle de la relecture");
      const duree = google.expire_le.getTime() - google.cree_le.getTime();
      assert.ok(Math.abs(duree - 86_400_000) < 60_000, `durée de ${duree} ms`);
      assert.ok(Math.abs(google.expire_le.getTime() - Date.now() - 86_400_000) < 120_000, "vingt-quatre heures à compter de la relecture");
    });

    await verifier("la base n'admet ni un autre fournisseur, ni un compte négatif, ni la personne d'une autre entreprise", async () => {
      const inserer = (fournisseur: string, nombre: number, userId: string, tenantId: string) =>
        racine.query(`INSERT INTO contacts_imports (tenant_id, user_id, fournisseur, compte, contacts, nombre) VALUES ($1, $2, $3, 'x@x.fr', '[]', $4)`, [
          tenantId,
          userId,
          fournisseur,
          nombre,
        ]);
      await assert.rejects(inserer("yahoo", 0, LEA, A), refuseParLaBase("contacts_imports_fournisseur_check"));
      await assert.rejects(inserer("google", -1, LEA, A), refuseParLaBase("contacts_imports_nombre_check"));
      await assert.rejects(inserer("google", 0, LEA, B), refuseParLaBase("foreign key"), "Léa n'est pas de B");
    });

    console.log("   — à qui est un carnet");

    await verifier("⚠️  il n'est lu que par la personne qui l'a demandé — ni un collègue, ni son Dirigeant", async () => {
      assert.equal((await carnetDe(A, PAUL, "google"))?.contacts[0].prenom, "Nouveau");
      assert.equal(await carnetDe(A, LEA, "google"), null);
      assert.equal(await carnetDe(A, DIRIGEANTE, "google"), null);
      assert.deepEqual(await carnetsEnAttente(A, DIRIGEANTE), []);
      assert.deepEqual(await carnetsEnAttente(A, LEA), []);
      // Ni retiré par un autre : seul son propriétaire l'efface.
      assert.equal(await retirerCarnet(A, LEA, "google"), false);
      assert.equal(await retirerCarnet(A, DIRIGEANTE, "google"), false);
      assert.equal((await lignes(A)).length, 2);
    });

    await verifier("ce que l'écran des connecteurs en reçoit : un nombre et des dates, jamais un contact", async () => {
      const attente = await carnetsEnAttente(A, PAUL);
      assert.deepEqual(attente.map((x) => [x.fournisseur, x.nombre, x.tronque]).sort(), [
        ["google", 1, false],
        ["microsoft", 1, false],
      ]);
      for (const x of attente) {
        assert.deepEqual(Object.keys(x).sort(), ["compte", "creeLe", "expireLe", "fournisseur", "nombre", "tronque"]);
        assert.equal(JSON.stringify(x).includes("nouveau@x.fr"), false);
      }
    });

    await verifier("⚠️  cloisonné entre entreprises : B ne voit, ne retire ni ne remplace rien de A", async () => {
      assert.equal(await carnetDe(B, PAUL, "google"), null);
      assert.deepEqual(await carnetsEnAttente(B, PAUL), []);
      assert.equal(await retirerCarnet(B, PAUL, "google"), false);
      const vus = await withTenant(B, (tx) => tx.query(`SELECT count(*)::int AS n FROM contacts_imports`));
      assert.equal(vus.rows[0].n, 0);
      // Déposer « pour Paul » depuis B : la base le refuse, quel que soit le chemin.
      await assert.rejects(deposer(PAUL, "google", [c("Intrus", "intrus@x.fr")], B), refuseParLaBase(/foreign key|row-level security/));
      // Et écrire une ligne de A sous le cloisonnement de B est refusé par la politique.
      await assert.rejects(
        withTenant(B, (tx) =>
          tx.query(`INSERT INTO contacts_imports (tenant_id, user_id, fournisseur, compte, contacts, nombre) VALUES ($1, $2, 'google', 'x@x.fr', '[]', 0)`, [A, LEA]),
        ),
        refuseParLaBase("row-level security"),
      );
      assert.equal((await carnetDe(A, PAUL, "google"))?.contacts[0].prenom, "Nouveau", "le carnet de Paul n'a pas bougé");
    });

    await verifier("⚠️  le rôle d'exploitation ne lit d'un carnet que de quoi le purger ; le rôle de fond n'en lit rien", async () => {
      const ok = await exploitation.query(`SELECT tenant_id, expire_le FROM contacts_imports WHERE tenant_id = $1`, [A]);
      assert.equal(ok.rows.length, 2);
      for (const colonne of ["contacts", "compte", "user_id", "nombre", "fournisseur", "id", "*"]) {
        await assert.rejects(exploitation.query(`SELECT ${colonne} FROM contacts_imports`), /permission denied/, colonne);
      }
      await assert.rejects(exploitation.query(`DELETE FROM contacts_imports`), /permission denied/);
      await assert.rejects(exploitation.query(`UPDATE contacts_imports SET expire_le = now() + interval '10 years'`), /permission denied/);
      await assert.rejects(fond.query(`SELECT tenant_id FROM contacts_imports`), /permission denied/);
    });

    console.log("   — vingt-quatre heures, et pas une de plus");

    await verifier("⚠️  un carnet périmé n'est plus servi, même s'il traîne encore en base", async () => {
      await perimer(PAUL, "microsoft");
      assert.equal(await carnetDe(A, PAUL, "microsoft"), null);
      assert.deepEqual((await carnetsEnAttente(A, PAUL)).map((x) => x.fournisseur), ["google"]);
      assert.equal((await lignes(A)).length, 2, "la ligne est encore là : c'est la lecture qui la refuse");
    });

    await verifier("la purge retire ce qui a expiré, chez toutes les entreprises — et rien d'autre", async () => {
      await deposer(DIRIGEANT_B, "google", [c("Chez B", "b@x.fr")], B);
      await perimer(DIRIGEANT_B, "google");
      // Un carnet frais chez A, écrit sans passer par un dépôt : déposer ferait
      // lui-même le ménage de l'entreprise (vérifié juste après), et l'on ne
      // saurait plus ce que la purge a retiré.
      await racine.query(`INSERT INTO contacts_imports (tenant_id, user_id, fournisseur, compte, contacts, nombre) VALUES ($1, $2, 'google', 'lea@x.fr', '[]', 0)`, [A, LEA]);
      assert.equal(await purgerCarnetsExpires(), 2, "celui de Paul chez Microsoft, celui de B");
      assert.deepEqual((await lignes(A)).map((l) => [l.user_id, l.fournisseur]).sort(), [[LEA, "google"], [PAUL, "google"]].sort());
      assert.deepEqual(await lignes(B), []);
      assert.equal(await purgerCarnetsExpires(), 0, "rien à retirer : rien n'est retiré");
    });

    await verifier("déposer un carnet fait aussi le ménage des carnets périmés de l'entreprise", async () => {
      await perimer(LEA, "google");
      await deposer(PAUL, "microsoft", [c("Outlook", "outlook@x.fr")]);
      assert.deepEqual((await lignes(A)).map((l) => [l.user_id, l.fournisseur]).sort(), [[PAUL, "google"], [PAUL, "microsoft"]].sort());
    });

    await verifier("la personne efface son carnet quand elle a fini — et seulement celui-là", async () => {
      assert.equal(await retirerCarnet(A, PAUL, "microsoft"), true);
      assert.equal(await retirerCarnet(A, PAUL, "microsoft"), false, "une seconde fois : il n'y a plus rien");
      assert.deepEqual((await lignes(A)).map((l) => l.fournisseur), ["google"]);
      assert.equal(await retirerCarnet(A, PAUL, "google"), true);
      assert.deepEqual(await lignes(A), []);
    });

    console.log("   — relire son carnet ne touche pas à son compte relié");

    await verifier("l'usage « contacts » voyage avec l'état de la liaison, et le mauvais navigateur revient sur l'écran de relecture", async () => {
      const portees = ["openid", "email", PORTEE_CONTACTS];
      const depart = await ouvrirLiaison({ fournisseur: "google", tenantId: A, userId: PAUL, site: SITE_A, portees, usage: "contacts" });
      assert.ok(depart.etat.startsWith("gagenda."), "le même préfixe que l'agenda : c'est l'usage, noté en base, qui les distingue");
      const lu = await consommerLiaison("google", depart.etat, depart.temoin);
      assert.ok(lu.ok && lu.liaison.usage === "contacts" && lu.liaison.userId === PAUL && lu.liaison.tenantId === A);
      // À usage unique, comme toute liaison.
      assert.equal((await consommerLiaison("google", depart.etat, depart.temoin)).ok, false);
      const autre = await ouvrirLiaison({ fournisseur: "google", tenantId: A, userId: PAUL, site: SITE_A, portees, usage: "contacts" });
      assert.deepEqual(await consommerLiaison("google", autre.etat, "un-autre-temoin"), { ok: false, refus: "temoin", site: SITE_A, usage: "contacts", personnel: false });
    });

    await verifier("⚠️  le carnet est lu et déposé ; le compte relié pour l'agenda et son jeton restent tels quels", async () => {
      // Paul a relié son compte Google pour son agenda, avec de quoi renouveler.
      await enregistrerCompte({
        tenantId: A,
        userId: PAUL,
        fournisseur: "google",
        identite: { compte: "paul.henry@gmail.com", nom: "Paul Henry", identifiant: "108000000000000000001", annuaire: "" },
        jetons: { acces: "ACCES-AGENDA", rafraichissement: "RENOUVELLEMENT-AGENDA", dureeSecondes: 3600, portees: ["openid", "email", PORTEE_AGENDA] },
        maintenant: new Date(),
      });
      const avant = (await racine.query(`SELECT * FROM comptes_relies WHERE tenant_id = $1`, [A])).rows;
      assert.equal(avant.length, 1);

      const carnet = fauxCarnetGoogle(
        [
          personneGoogle({ prenom: "Hélène", nom: "Martin", emails: [{ valeur: "helene@menuiserie-martin.fr" }], organisations: [{ nom: "Menuiserie Martin", titre: "Gérante" }] }),
          personneGoogle({ prenom: "Sans", nom: "Moyen" }),
          personneGoogle({ affiche: "Atelier du Bois", telephones: [{ valeur: "02 31 00 00 00" }] }),
        ],
        { jeton: "JETON-PONCTUEL" },
      );
      const issue = await lireEtDeposerLeCarnet(
        { tenantId: A, userId: PAUL, fournisseur: "google", jeton: "JETON-PONCTUEL", portees: ["openid", PORTEE_CONTACTS], compte: "paul.henry@gmail.com" },
        { lire: { google: (jeton) => lireCarnetGoogle(jeton, carnet.transport), microsoft: (jeton) => lireCarnetOutlook(clientGraph(jeton, fauxCarnetOutlook([]).transport)) }, deposer: deposerCarnet },
      );
      assert.equal(issue, "pret");

      const depose = await carnetDe(A, PAUL, "google");
      assert.equal(depose?.compte, "paul.henry@gmail.com");
      assert.deepEqual(depose?.contacts.map((x) => x.prenom), ["Atelier du Bois", "Hélène"]);
      // Six champs par contact, pas un de plus, jusque dans la base.
      for (const contact of (await lignes(A))[0].contacts) {
        assert.deepEqual(Object.keys(contact).sort(), ["email", "fonction", "nom", "organisation", "prenom", "telephone"]);
      }

      // Le compte relié : la même ligne, au bit près.
      assert.deepEqual((await racine.query(`SELECT * FROM comptes_relies WHERE tenant_id = $1`, [A])).rows, avant);
      assert.equal((await jetonValide(A, PAUL, "google")).jeton, "ACCES-AGENDA");
      assert.deepEqual((await compteDe(A, PAUL, "google"))?.portees, ["openid", "email", PORTEE_AGENDA], "il n'a pas « gagné » la lecture des contacts");
      // Et le jeton ponctuel n'est écrit nulle part.
      const tout = await racine.query(
        `SELECT (SELECT coalesce(string_agg(t::text, ' '), '') FROM contacts_imports t) || (SELECT coalesce(string_agg(t::text, ' '), '') FROM comptes_relies t)
              || (SELECT coalesce(string_agg(t::text, ' '), '') FROM comptes_relies_etats t) AS texte`,
      );
      assert.equal(String(tout.rows[0].texte).includes("JETON-PONCTUEL"), false);
    });

    await verifier("autorisation décochée, ou carnet vide : rien n'est déposé à la place du carnet déjà là", async () => {
      const vide = fauxCarnetGoogle([personneGoogle({ prenom: "Sans", nom: "Moyen" })], { jeton: "J" });
      const moyens = { lire: { google: (jeton: string) => lireCarnetGoogle(jeton, vide.transport), microsoft: (jeton: string) => lireCarnetOutlook(clientGraph(jeton, fauxCarnetOutlook([]).transport)) }, deposer: deposerCarnet };
      const demande = { tenantId: A, userId: PAUL, fournisseur: "google" as const, jeton: "J", compte: "paul.henry@gmail.com" };
      assert.equal(await lireEtDeposerLeCarnet({ ...demande, portees: ["openid", "email"] }, moyens), "contacts_refuses");
      assert.equal(vide.appels.length, 0, "rien n'a même été demandé à Google");
      assert.equal(await lireEtDeposerLeCarnet({ ...demande, portees: [PORTEE_CONTACTS] }, moyens), "vide");
      assert.equal((await carnetDe(A, PAUL, "google"))?.nombre, 2, "le carnet lu juste avant attend toujours");
    });

    console.log("   — à qui l'import est proposé");

    await verifier("⚠️  fermé par défaut : ouvert à l'espace nommé, chez le fournisseur nommé — le reste ouvert à tous n'y change rien", async () => {
      assert.equal(await contactsOuverts("google", A), true);
      assert.equal(await contactsOuverts("google", B), false);
      assert.equal(await contactsOuverts("microsoft", A), false, "l'agenda et l'envoi Microsoft sont ouverts à tous : pas le carnet");
      assert.deepEqual(await fournisseursDeContactsPour(personne(DIRIGEANTE, { isManager: true })), ["google"]);
      assert.deepEqual(await fournisseursDeContactsPour(personne(PAUL)), ["google"]);
      assert.deepEqual(await fournisseursDeContactsPour(personne(DIRIGEANT_B, { tenantId: B, isManager: true })), []);
      // Sans les clés de la connexion Google, il n'y a rien à proposer.
      const cle = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
      process.env.GOOGLE_OAUTH_CLIENT_SECRET = "";
      try {
        assert.equal(await contactsOuverts("google", A), false);
      } finally {
        process.env.GOOGLE_OAUTH_CLIENT_SECRET = cle;
      }
    });

    await verifier("sans l'écran des pistes, ni bouton ni carnet : il n'y aurait nulle part où mettre ces contacts", async () => {
      await racine.query(`INSERT INTO user_page_access (tenant_id, user_id, base, slug, refuse_par) VALUES ($1, $2, 'crm', 'pistes', $3)`, [A, LEA, DIRIGEANTE]);
      await deposer(LEA, "google", [c("De Léa", "lea@x.fr")]);
      assert.equal(await pistesOuvertesA(personne(LEA)), false);
      assert.deepEqual(await fournisseursDeContactsPour(personne(LEA)), []);
      assert.deepEqual(await etatDesContacts(personne(LEA)), SANS_CONTACTS);
      // Un autre écran retiré ne retire pas l'import.
      await racine.query(`INSERT INTO user_page_access (tenant_id, user_id, base, slug, refuse_par) VALUES ($1, $2, 'crm', 'affaires', $3)`, [A, PAUL, DIRIGEANTE]);
      assert.equal(await pistesOuvertesA(personne(PAUL)), true);
      // Le Dirigeant n'est jamais restreint, et un forfait sans CRM ne propose rien.
      await racine.query(`INSERT INTO user_page_access (tenant_id, user_id, base, slug, refuse_par) VALUES ($1, $2, 'crm', 'pistes', $2)`, [A, DIRIGEANTE]);
      assert.equal(await pistesOuvertesA(personne(DIRIGEANTE, { isManager: true })), true);
      await retirerCarnet(A, LEA, "google");
    });

    await verifier("ce que l'écran reçoit : le fournisseur ouvert, le carnet en attente — et pas un contact", async () => {
      const etat = await etatDesContacts(personne(PAUL));
      assert.deepEqual(etat.fournisseurs, ["google"]);
      assert.deepEqual(etat.enAttente.map((x) => [x.fournisseur, x.nombre, x.compte]), [["google", 2, "paul.henry@gmail.com"]]);
      assert.equal(etat.lienDApprobation, null, "Google : chacun consent pour soi");
      assert.equal(etat.approuveLe, null);
      assert.equal(JSON.stringify(etat).includes("helene@"), false);
      // Celui qui n'a rien lu ne voit pas le carnet d'un autre en attente.
      assert.deepEqual((await etatDesContacts(personne(DIRIGEANTE, { isManager: true }))).enAttente, []);
    });

    await verifier("Microsoft ouvert : le lien d'approbation est là, signé pour CETTE entreprise ; l'accord de l'agenda ne vaut pas pour les contacts", async () => {
      process.env.MICROSOFT365_CONTACTS_ESPACES = A;
      try {
        const etat = await etatDesContacts(personne(PAUL));
        assert.deepEqual(etat.fournisseurs, ["microsoft", "google"]);
        const jeton = new URL(etat.lienDApprobation!).searchParams.get("e");
        assert.ok(etat.lienDApprobation!.startsWith("https://node-os.fr/api/microsoft365/approbation?e="));
        assert.equal(lireEtatDApprobation(jeton, new Date()), A);
        assert.equal(etat.approuveLe, null);

        await noterApprobation(A, null, ["agenda", "courrier"]);
        assert.equal((await etatDesContacts(personne(PAUL))).approuveLe, null, "approuvé pour autre chose");
        await noterApprobation(A, null, ["contacts"]);
        assert.ok((await etatDesContacts(personne(PAUL))).approuveLe);
        // L'approbation de A ne dit rien de B.
        process.env.MICROSOFT365_CONTACTS_ESPACES = `${A},${B}`;
        assert.equal((await etatDesContacts(personne(DIRIGEANT_B, { tenantId: B, isManager: true }))).approuveLe, null);
      } finally {
        process.env.MICROSOFT365_CONTACTS_ESPACES = "";
      }
    });

    await verifier("l'import refermé à l'espace : plus de bouton, mais le carnet déjà lu reste à relire — et à effacer", async () => {
      process.env.GOOGLE_CONTACTS_ESPACES = "";
      try {
        const etat = await etatDesContacts(personne(PAUL));
        assert.deepEqual(etat.fournisseurs, []);
        assert.deepEqual(etat.enAttente.map((x) => x.fournisseur), ["google"]);
        assert.equal((await carnetDe(A, PAUL, "google"))?.nombre, 2);
        assert.equal(await retirerCarnet(A, PAUL, "google"), true);
        assert.deepEqual(await etatDesContacts(personne(PAUL)), { ...SANS_CONTACTS });
      } finally {
        process.env.GOOGLE_CONTACTS_ESPACES = A;
      }
    });

    await verifier("une personne qui part emporte son carnet", async () => {
      await deposer(LEA, "google", [c("De Léa", "lea@x.fr")]);
      await deposer(PAUL, "google", [c("De Paul", "paul@x.fr")]);
      await racine.query(`DELETE FROM users WHERE id = $1`, [LEA]);
      assert.deepEqual((await lignes(A)).map((l) => l.user_id), [PAUL]);
    });
  } finally {
    await racine.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [[A, B]]);
    const { rows } = await racine.query(
      `SELECT (SELECT count(*)::int FROM contacts_imports WHERE tenant_id = ANY($1::uuid[])) AS carnets,
              (SELECT count(*)::int FROM comptes_relies WHERE tenant_id = ANY($1::uuid[])) AS comptes,
              (SELECT count(*)::int FROM comptes_relies_etats WHERE tenant_id = ANY($1::uuid[])) AS etats`,
      [[A, B]],
    );
    await racine.end();
    await exploitation.end();
    await fond.end();
    assert.deepEqual(rows[0], { carnets: 0, comptes: 0, etats: 0 }, "tout part avec l'entreprise");
    console.log("   ✔ une entreprise supprimée emporte ses carnets en attente");
    reussies += 1;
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
