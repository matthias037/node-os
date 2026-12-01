/**
 * Essai de la boîte d'envoi Microsoft 365 contre une VRAIE base, hors session.
 *
 * `npm test` rejoue la logique avec des doubles : il ne voit ni une contrainte
 * qui manque, ni une requête qui oublie de filtrer sur la personne. Ici c'est le
 * vrai code (`lib/mail/boite-microsoft`, `lib/mail/depot`, `lib/comptes-relies`)
 * qui écrit dans PostgreSQL, sous les vrais rôles et la RLS forcée.
 *
 * Restent des doubles : Microsoft (Graph) et Frappe. Ce que le vrai Microsoft
 * fait d'un message ne se constate que sur une vraie boîte
 * (`ops/COURRIER-MICROSOFT-365.md`).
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

import { approbationDe, compteDe, delierCompte, enregistrerCompte, jetonValide, marquerRompue, noterApprobation } from "@/lib/comptes-relies/depot";
import { RefusDeJeton, type DemandeDeRenouvellement, type Jetons } from "@/lib/comptes-relies/erreurs";
import { consommerLiaison, ouvrirLiaison } from "@/lib/comptes-relies/etats";
import { boiteMicrosoftDe, etatDeLiaison, relierBoiteMicrosoft, type AncrageFrappe } from "@/lib/mail/boite-microsoft";
import { CompteMailError } from "@/lib/mail/comptes";
import { boiteExpeditrice, declarerBoite } from "@/lib/mail/depot";
import { expedierParMicrosoft, type EnvoiPrepare } from "@/lib/mail/envoi-microsoft";
import { offreMicrosoft } from "@/lib/mail/offre-microsoft";
import { lireEtatDApprobation } from "@/lib/microsoft365/approbation";
import { clientGraph } from "@/lib/microsoft365/graph";
import { fauxFrappe } from "../tests/donnees/faux-frappe-courrier";
import { fauxGraph } from "../tests/donnees/faux-graph";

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

const A = randomUUID();
const B = randomUUID();
const DIRIGEANTE = randomUUID();
const PAUL = randomUUID();
const LEA = randomUUID();
const ARTISAN = randomUUID();
const DIRIGEANT_B = randomUUID();
const MARQUE = `essai-courrier-${A.slice(0, 8)}`;
const SITE_A = `${MARQUE}-a.node-os.fr`;

process.env.MICROSOFT_OAUTH_CLIENT_ID = "00000000-0000-4000-8000-00000000e55a";
process.env.MICROSOFT_OAUTH_CLIENT_SECRET = "secret-d-essai-qui-ne-vaut-rien";
// L'application des boîtes outlook.com n'est PAS posée au départ : elle l'est plus bas, quand l'essai le dit.
delete process.env.MICROSOFT_OUTLOOK_CLIENT_ID;
delete process.env.MICROSOFT_OUTLOOK_CLIENT_SECRET;
const APPLICATION_OUTLOOK = "00000000-0000-4000-8000-0000000071c0";
/** L'annuaire que Microsoft donne à TOUS les comptes personnels. */
const ANNUAIRE_PERSONNEL = "9188040d-6c67-4c5b-b112-36a304b66dad";
const BOITE_DE_L_ARTISAN = "atelier.martin@hotmail.fr";
// L'agenda est FERMÉ partout, l'envoi ouvert à A seulement : les deux réglages ne se tiennent pas la main.
process.env.MICROSOFT365_ESPACES = "";
process.env.MICROSOFT365_COURRIER_ESPACES = A;

const T0 = new Date();
const POUR_ENVOYER = ["openid", "profile", "email", "offline_access", "https://graph.microsoft.com/User.Read", "https://graph.microsoft.com/Mail.Send"];
const POUR_L_AGENDA = ["openid", "profile", "email", "offline_access", "https://graph.microsoft.com/Calendars.ReadWrite"];
const BOITE_DE_PAUL = "paul.henry@atelier-essai.fr";

const jetons = (acces: string, portees: string[] = POUR_ENVOYER): Jetons => ({ acces, rafraichissement: "RENOUVELLEMENT", dureeSecondes: 3600, portees });
const identite = (identifiant: string, compte = "phenry@atelier-essai.onmicrosoft.com") => ({
  compte,
  nom: "Paul Henry",
  identifiant,
  annuaire: "ae01a323-3934-4475-a32d-af1274312bb0",
});

/** Le Frappe de poche : ses comptes de messagerie, et combien on en a créé. */
function ancrageDePoche() {
  const comptes: Array<{ name: string; email_id: string; enable_incoming: 0 | 1; enable_outgoing: 0 | 1 }> = [];
  const moyens: AncrageFrappe = {
    comptesA: async (adresse) => comptes.filter((c) => c.email_id === adresse),
    creer: async (adresse, nom) => {
      comptes.push({ name: nom, email_id: adresse, enable_incoming: 0, enable_outgoing: 0 });
      return nom;
    },
  };
  return { comptes, moyens };
}

const graphDe = (boite: string | null, identifiant?: string) => clientGraph("ACCES", fauxGraph({ jeton: "ACCES", boite, identifiant }).transport);

async function boites(tenantId: string) {
  const { rows } = await racine.query(
    `SELECT id, adresse, transport, portee, proprietaire, entrant, sortant, compte_frappe, etat
       FROM mail_boites WHERE tenant_id = $1 ORDER BY created_at`,
    [tenantId],
  );
  return rows as Array<{ id: string; adresse: string; transport: string; portee: string; proprietaire: string | null; entrant: boolean; sortant: boolean; compte_frappe: string | null; etat: string }>;
}

const refuseParLaBase = (contrainte: string) => (err: unknown) => err instanceof Error && err.message.includes(contrainte);

async function main(): Promise<void> {
  await racine.connect();
  await racine.query(`INSERT INTO tenants (id, name, plan, frappe_site) VALUES ($1, 'Atelier Essai', 'starter', $3), ($2, 'Autre Essai', 'starter', $4)`, [
    A,
    B,
    SITE_A,
    `${MARQUE}-b.node-os.fr`,
  ]);
  await racine.query(
    `INSERT INTO users (id, tenant_id, email, full_name, role) VALUES
       ($1, $5, $7, 'Marie Durand', 'manager'), ($2, $5, $8, 'Paul Henry', 'employee'),
       ($3, $5, $9, 'Léa Martin', 'employee'),  ($4, $6, $10, 'Autre Dirigeant', 'manager'),
       ($11, $5, $12, 'Jean Martin', 'employee')`,
    [
      DIRIGEANTE, PAUL, LEA, DIRIGEANT_B, A, B,
      `marie@${MARQUE}.example`, `paul@${MARQUE}.example`, `lea@${MARQUE}.example`, `autre@${MARQUE}.example`,
      ARTISAN, `jean@${MARQUE}.example`,
    ],
  );

  try {
    console.log("   — ce que la base tient");

    await verifier("⚠️  une boîte Microsoft 365 est personnelle, à son titulaire : la base refuse le reste", async () => {
      const inserer = (transport: string, portee: string, proprietaire: string | null, entrant: boolean) =>
        racine.query(
          `INSERT INTO mail_boites (tenant_id, adresse, libelle, portee, proprietaire, entrant, sortant, compte_frappe, transport)
           VALUES ($1, $2, 'x', $3, $4, $5, true, 'x', $6)`,
          [A, `${randomUUID()}@exemple.fr`, portee, proprietaire, entrant, transport],
        );
      // Relevée, elle peut l'être depuis la migration 067 — à la demande de son
      // titulaire (`scripts/essai-reception.mts`). Partagée ou sans titulaire, jamais.
      await assert.rejects(inserer("microsoft", "partagee", null, false), refuseParLaBase("mail_boites_microsoft_coherent"), "partagée");
      await assert.rejects(inserer("microsoft", "partagee", PAUL, true), refuseParLaBase("mail_boites_microsoft_coherent"), "partagée, même avec un titulaire");
      await assert.rejects(inserer("microsoft", "personnelle", null, false), refuseParLaBase("mail_boites_microsoft_coherent"), "sans titulaire");
      await assert.rejects(inserer("pigeon", "personnelle", PAUL, false), refuseParLaBase("mail_boites_transport_check"));
      assert.deepEqual(await boites(A), []);
    });

    await verifier("l'usage d'une liaison voyage avec son état — et vaut « agenda » quand rien n'est dit", async () => {
      const courrier = await ouvrirLiaison({ fournisseur: "microsoft", tenantId: A, userId: PAUL, site: SITE_A, portees: POUR_ENVOYER, usage: "courrier" });
      const lu = await consommerLiaison("microsoft", courrier.etat, courrier.temoin);
      assert.ok(lu.ok && lu.liaison.usage === "courrier" && lu.liaison.userId === PAUL);

      const sans = await ouvrirLiaison({ fournisseur: "microsoft", tenantId: A, userId: PAUL, site: SITE_A, portees: POUR_L_AGENDA });
      const defaut = await consommerLiaison("microsoft", sans.etat, sans.temoin);
      assert.ok(defaut.ok && defaut.liaison.usage === "agenda");

      // Le mauvais navigateur est ramené sur l'écran d'où la personne est partie — sans rien lui accorder.
      const autre = await ouvrirLiaison({ fournisseur: "microsoft", tenantId: A, userId: PAUL, site: SITE_A, portees: POUR_ENVOYER, usage: "courrier" });
      assert.deepEqual(await consommerLiaison("microsoft", autre.etat, "un-autre-temoin"), { ok: false, refus: "temoin", site: SITE_A, usage: "courrier", personnel: false });
      // Et la base n'admet que les usages que le code sait servir.
      await assert.rejects(
        racine.query(
          `INSERT INTO comptes_relies_etats (etat, fournisseur, tenant_id, user_id, frappe_site, verificateur, empreinte_navigateur, portees, expire_le, usage)
           VALUES ($1, 'microsoft', $2, $3, $4, 'v', 'e', '{}', now() + interval '5 minutes', 'autre')`,
          [`m365.${randomUUID()}`, A, PAUL, SITE_A],
        ),
        refuseParLaBase("comptes_relies_etats_usage_check"),
      );
    });

    console.log("   — à qui l'envoi est proposé");

    await verifier("⚠️  fermé par défaut ; ouvert à l'espace nommé, avec l'essai — et l'agenda fermé n'y change rien", async () => {
      assert.deepEqual(await offreMicrosoft(B), { ouvert: false, enEssai: false, approuveLe: null, lienDApprobation: null, reception: false, outlook: false });
      const offre = await offreMicrosoft(A);
      assert.deepEqual([offre.ouvert, offre.enEssai, offre.approuveLe], [true, true, null]);
      // ⚠️  L'envoi ouvert n'ouvre PAS la réception : elle a son réglage, que rien ne pose ici.
      assert.equal(offre.reception, false);
      const signe = new URL(offre.lienDApprobation!).searchParams.get("e");
      assert.equal(lireEtatDApprobation(signe, new Date()), A, "le lien d'approbation est signé pour CETTE entreprise");

      process.env.MICROSOFT365_COURRIER_ESPACES = "*";
      assert.deepEqual([(await offreMicrosoft(B)).ouvert, (await offreMicrosoft(B)).enEssai], [true, false], "l'étoile ouvre sans proposer l'essai");
      process.env.MICROSOFT365_COURRIER_ESPACES = A;
    });

    await verifier("⚠️  « approuvé » ne s'affiche que si l'approbation couvrait l'ENVOI", async () => {
      await noterApprobation(A, null, ["agenda"]);
      assert.equal((await offreMicrosoft(A)).approuveLe, null, "approuvé pour l'agenda ne dit rien de l'envoi");
      await noterApprobation(A, null, ["courrier"]);
      assert.ok((await offreMicrosoft(A)).approuveLe);
      assert.deepEqual((await approbationDe(A))?.usages, ["agenda", "courrier"]);
    });

    console.log("   — relier sa boîte");
    const frappeA = ancrageDePoche();

    await verifier("un compte sans boîte Exchange Online : rien n'est créé", async () => {
      await enregistrerCompte({ tenantId: A, userId: PAUL, fournisseur: "microsoft", identite: identite("id-paul"), jetons: jetons("ACCES"), maintenant: T0 });
      assert.deepEqual(await relierBoiteMicrosoft({ tenantId: A, userId: PAUL, graph: graphDe(null), ancrage: frappeA.moyens }), { issue: "sans_boite" });
      assert.deepEqual([await boites(A), frappeA.comptes], [[], []]);
    });

    let boiteDePaul = "";
    await verifier("la boîte est créée à l'adresse que MICROSOFT donne : personnelle, en envoi seul, ancrée chez Frappe", async () => {
      const r = await relierBoiteMicrosoft({ tenantId: A, userId: PAUL, graph: graphDe(BOITE_DE_PAUL, "phenry@atelier-essai.onmicrosoft.com"), ancrage: frappeA.moyens });
      assert.ok(r.issue === "reliee" && r.neuve && r.adresse === BOITE_DE_PAUL);
      boiteDePaul = r.boiteId;
      const [b] = await boites(A);
      assert.deepEqual(
        [b.adresse, b.transport, b.portee, b.proprietaire, b.entrant, b.sortant, b.compte_frappe, b.etat],
        [BOITE_DE_PAUL, "microsoft", "personnelle", PAUL, false, true, BOITE_DE_PAUL, "active"],
      );
      assert.deepEqual(frappeA.comptes, [{ name: BOITE_DE_PAUL, email_id: BOITE_DE_PAUL, enable_incoming: 0, enable_outgoing: 0 }], "un point d'ancrage éteint dans les deux sens");
      assert.deepEqual(await boiteMicrosoftDe(A, PAUL), { id: boiteDePaul, adresse: BOITE_DE_PAUL });
      assert.equal(await boiteMicrosoftDe(A, LEA), null);
    });

    await verifier("relier de nouveau ne crée ni seconde boîte, ni second point d'ancrage — et remet celui qui aurait disparu", async () => {
      const r = await relierBoiteMicrosoft({ tenantId: A, userId: PAUL, graph: graphDe(BOITE_DE_PAUL), ancrage: frappeA.moyens });
      assert.ok(r.issue === "reliee" && !r.neuve && r.boiteId === boiteDePaul);
      assert.deepEqual([(await boites(A)).length, frappeA.comptes.length], [1, 1]);

      frappeA.comptes.length = 0;
      await relierBoiteMicrosoft({ tenantId: A, userId: PAUL, graph: graphDe(BOITE_DE_PAUL), ancrage: frappeA.moyens });
      assert.deepEqual([(await boites(A))[0].compte_frappe, frappeA.comptes.length], [BOITE_DE_PAUL, 1]);
    });

    await verifier("⚠️  relier son compte ne donne la main sur AUCUNE boîte existante", async () => {
      // Léa relie un compte Microsoft dont la boîte est… celle de Paul.
      await enregistrerCompte({ tenantId: A, userId: LEA, fournisseur: "microsoft", identite: identite("id-lea", "lea@atelier-essai.onmicrosoft.com"), jetons: jetons("ACCES"), maintenant: T0 });
      assert.deepEqual(await relierBoiteMicrosoft({ tenantId: A, userId: LEA, graph: graphDe(BOITE_DE_PAUL), ancrage: frappeA.moyens }), { issue: "adresse_prise", adresse: BOITE_DE_PAUL });
      assert.equal((await boites(A))[0].proprietaire, PAUL, "la boîte est restée à Paul");

      // …ou une boîte que la Dirigeante a raccordée par mot de passe.
      const contact = "contact@atelier-essai.fr";
      await declarerBoite(
        A,
        { userId: DIRIGEANTE, isManager: true },
        { adresse: contact, libelle: "Contact", portee: "partagee", proprietaire: null, entrant: true, sortant: true, creerProspect: false, adressageDirect: false, suiviOuverture: false, membres: [] },
        "Contact",
      );
      assert.deepEqual(await relierBoiteMicrosoft({ tenantId: A, userId: LEA, graph: graphDe(contact), ancrage: frappeA.moyens }), { issue: "adresse_prise", adresse: contact });
      const restee = (await boites(A)).find((b) => b.adresse === contact)!;
      assert.deepEqual([restee.transport, restee.portee, restee.proprietaire, restee.entrant], ["frappe", "partagee", null, true]);

      // …ou un compte de Frappe EN SERVICE à cette adresse, que nos tables ne connaissent pas.
      const orphelin = "compta@atelier-essai.fr";
      frappeA.comptes.push({ name: "Compta", email_id: orphelin, enable_incoming: 1, enable_outgoing: 0 });
      assert.deepEqual(await relierBoiteMicrosoft({ tenantId: A, userId: LEA, graph: graphDe(orphelin), ancrage: frappeA.moyens }), { issue: "adresse_prise", adresse: orphelin });
      assert.equal((await boites(A)).some((b) => b.adresse === orphelin), false);
      assert.equal(await boiteMicrosoftDe(A, LEA), null);
    });

    await verifier("la même adresse dans une AUTRE entreprise ne gêne personne, et rien ne passe de l'une à l'autre", async () => {
      process.env.MICROSOFT365_COURRIER_ESPACES = `${A},${B}`;
      const frappeB = ancrageDePoche();
      await enregistrerCompte({ tenantId: B, userId: DIRIGEANT_B, fournisseur: "microsoft", identite: identite("id-b"), jetons: jetons("ACCES"), maintenant: T0 });
      const r = await relierBoiteMicrosoft({ tenantId: B, userId: DIRIGEANT_B, graph: graphDe(BOITE_DE_PAUL), ancrage: frappeB.moyens });
      assert.ok(r.issue === "reliee" && r.neuve);
      assert.equal((await boites(B)).length, 1);
      assert.equal(await boiteExpeditrice(B, { userId: DIRIGEANT_B, isManager: true }, boiteDePaul), null, "la boîte de Paul n'existe pas pour l'autre entreprise");
      process.env.MICROSOFT365_COURRIER_ESPACES = A;
    });

    console.log("   — envoyer");

    await verifier("⚠️  seul son titulaire envoie depuis une boîte Microsoft 365 — ni un collègue, ni la Dirigeante", async () => {
      const mienne = await boiteExpeditrice(A, { userId: PAUL, isManager: false }, boiteDePaul);
      assert.deepEqual([mienne?.transport, mienne?.proprietaire, mienne?.adresse, mienne?.entrant], ["microsoft", PAUL, BOITE_DE_PAUL, false]);
      assert.equal(await boiteExpeditrice(A, { userId: LEA, isManager: false }, boiteDePaul), null);
      assert.equal(await boiteExpeditrice(A, { userId: DIRIGEANTE, isManager: true }, boiteDePaul), null, "administrer n'est pas envoyer");
    });

    const envoi: EnvoiPrepare = {
      destinataires: ["client@menuiserie-martin.fr"],
      copies: [],
      objet: "Votre devis",
      html: "<p>Bonjour,</p>",
      document: null,
      repondA: null,
      piecesJointes: [],
      copieAExpediteur: false,
    };
    const microsoft = fauxGraph({ jeton: "ACCES", boite: BOITE_DE_PAUL });
    const moyens = (frappe = fauxFrappe()) => ({
      frappe,
      moyens: {
        // Le VRAI dépôt de jetons : c'est lui qui dit si la liaison vaut, et pour quoi.
        jeton: (userId: string) => jetonValide(A, userId, "microsoft", T0),
        graph: (jeton: string) => clientGraph(jeton, microsoft.transport),
        frappe,
        lienDuSite: (chemin: string) => `https://${SITE_A}${chemin}`,
      },
    });

    await verifier("un envoi de bout en bout : le jeton chiffré en base, relu, part chez Microsoft — depuis l'adresse de la boîte", async () => {
      const boite = (await boiteExpeditrice(A, { userId: PAUL, isManager: false }, boiteDePaul))!;
      const m = moyens();
      const r = await expedierParMicrosoft(A, boite, envoi, m.moyens);
      assert.equal(r.etat, "envoye");
      assert.deepEqual(microsoft.envoyes.at(-1)?.de, [BOITE_DE_PAUL]);
      assert.equal(m.frappe.de("Communication")[0].email_account, BOITE_DE_PAUL, "rattaché au point d'ancrage");
      assert.equal(await etatDeLiaison(A, PAUL), "active");
    });

    await verifier("⚠️  relié pour l'AGENDA seulement : la boîte le dit, et n'envoie pas", async () => {
      await enregistrerCompte({ tenantId: A, userId: PAUL, fournisseur: "microsoft", identite: identite("id-paul"), jetons: jetons("ACCES", POUR_L_AGENDA), maintenant: T0 });
      assert.equal(await etatDeLiaison(A, PAUL), "sans_envoi");
      const boite = (await boiteExpeditrice(A, { userId: PAUL, isManager: false }, boiteDePaul))!;
      const avant = microsoft.envoyes.length;
      await assert.rejects(expedierParMicrosoft(A, boite, envoi, moyens().moyens), (err: unknown) => err instanceof CompteMailError && /autorisation d'envoyer/.test(err.message));
      assert.equal(microsoft.envoyes.length, avant);
      await enregistrerCompte({ tenantId: A, userId: PAUL, fournisseur: "microsoft", identite: identite("id-paul"), jetons: jetons("ACCES"), maintenant: T0 });
      assert.equal(await etatDeLiaison(A, PAUL), "active");
    });

    await verifier("la liaison rompue, puis déliée : la boîte RESTE, dit ce qu'il en est, et n'envoie plus", async () => {
      const boite = (await boiteExpeditrice(A, { userId: PAUL, isManager: false }, boiteDePaul))!;
      await marquerRompue(A, PAUL, "microsoft", "Microsoft ne reconnaît plus cette liaison.");
      assert.equal(await etatDeLiaison(A, PAUL), "rompue");
      await assert.rejects(expedierParMicrosoft(A, boite, envoi, moyens().moyens), (err: unknown) => err instanceof CompteMailError && /ne reconnaît plus/.test(err.message));

      await delierCompte(A, PAUL, "microsoft");
      assert.equal(await etatDeLiaison(A, PAUL), "absente");
      assert.equal(await etatDeLiaison(A, null), "absente");
      await assert.rejects(expedierParMicrosoft(A, boite, envoi, moyens().moyens), (err: unknown) => err instanceof CompteMailError && /n'est plus reliée à un compte Microsoft 365/.test(err.message));
      assert.equal((await boites(A)).filter((b) => b.transport === "microsoft").length, 1, "ses messages envoyés gardent leur boîte");
      // Et l'état d'une personne ne dit rien de celui d'une autre.
      assert.equal(await etatDeLiaison(A, LEA), "active");
    });

    console.log("   — une boîte outlook.com, par un compte personnel");

    await verifier("⚠️  sans l'application des comptes personnels, aucun bouton ; posée, le bouton — et les mêmes réglages", async () => {
      assert.equal((await offreMicrosoft(A)).outlook, false);
      process.env.MICROSOFT_OUTLOOK_CLIENT_ID = APPLICATION_OUTLOOK;
      assert.equal((await offreMicrosoft(A)).outlook, false, "un demi-secret ne configure rien");
      process.env.MICROSOFT_OUTLOOK_CLIENT_SECRET = "secret-outlook-d-essai";
      assert.equal((await offreMicrosoft(A)).outlook, true);
      // Ouverte là où l'envoi l'est, et nulle part ailleurs : B n'a pas l'envoi.
      assert.deepEqual([(await offreMicrosoft(B)).ouvert, (await offreMicrosoft(B)).outlook], [false, false]);
    });

    await verifier("la marque du compte personnel voyage avec l'état — et seulement avec lui", async () => {
      const perso = await ouvrirLiaison({ fournisseur: "microsoft", personnel: true, tenantId: A, userId: ARTISAN, site: SITE_A, portees: POUR_ENVOYER, usage: "courrier" });
      assert.ok(perso.etat.startsWith("m365.p."));
      const lu = await consommerLiaison("microsoft", perso.etat, perso.temoin);
      assert.ok(lu.ok && lu.liaison.personnel && lu.liaison.usage === "courrier" && lu.liaison.userId === ARTISAN);

      // Le mauvais navigateur est ramené avec les phrases d'une boîte outlook.com.
      const ailleurs = await ouvrirLiaison({ fournisseur: "microsoft", personnel: true, tenantId: A, userId: ARTISAN, site: SITE_A, portees: POUR_ENVOYER, usage: "reception" });
      assert.deepEqual(await consommerLiaison("microsoft", ailleurs.etat, "un-autre-temoin"), { ok: false, refus: "temoin", site: SITE_A, usage: "reception", personnel: true });

      // ⚠️  Ôter la marque, c'est présenter un état que la base ne connaît pas.
      const marquee = await ouvrirLiaison({ fournisseur: "microsoft", personnel: true, tenantId: A, userId: ARTISAN, site: SITE_A, portees: POUR_ENVOYER, usage: "courrier" });
      assert.deepEqual(await consommerLiaison("microsoft", marquee.etat.replace("m365.p.", "m365."), marquee.temoin), { ok: false, refus: "inconnu" });
      // Une liaison sans marque reste une liaison professionnelle.
      const pro = await ouvrirLiaison({ fournisseur: "microsoft", tenantId: A, userId: ARTISAN, site: SITE_A, portees: POUR_ENVOYER, usage: "courrier" });
      const luPro = await consommerLiaison("microsoft", pro.etat, pro.temoin);
      assert.ok(luPro.ok && !luPro.liaison.personnel);
    });

    let boiteDeLArtisan = "";
    await verifier("la boîte outlook.com est créée à l'adresse que Microsoft donne pour le compte — comme une autre", async () => {
      await enregistrerCompte({
        tenantId: A,
        userId: ARTISAN,
        fournisseur: "microsoft",
        identite: { compte: BOITE_DE_L_ARTISAN, nom: "Jean Martin", identifiant: "00000000-0000-0000-4a1b-2c3d4e5f6a7b", annuaire: ANNUAIRE_PERSONNEL },
        jetons: jetons("ACCES-OUTLOOK"),
        maintenant: T0,
      });
      const compte = await compteDe(A, ARTISAN, "microsoft");
      assert.ok(compte?.personnel, "lu sur l'annuaire gardé en base");
      assert.equal((await compteDe(A, PAUL, "microsoft"))?.personnel ?? false, false);

      const graphe = clientGraph("ACCES-OUTLOOK", fauxGraph({ jeton: "ACCES-OUTLOOK", boite: BOITE_DE_L_ARTISAN, personnel: true }).transport);
      // Lue comme une boîte Microsoft 365, elle n'aurait pas d'adresse : c'est le repli des comptes personnels qui la trouve.
      assert.deepEqual(await relierBoiteMicrosoft({ tenantId: A, userId: ARTISAN, graph: graphe, ancrage: frappeA.moyens }), { issue: "sans_boite" });
      const r = await relierBoiteMicrosoft({ tenantId: A, userId: ARTISAN, graph: graphe, ancrage: frappeA.moyens, personnel: true });
      assert.ok(r.issue === "reliee" && r.neuve && r.adresse === BOITE_DE_L_ARTISAN);
      boiteDeLArtisan = r.boiteId;
      const b = (await boites(A)).find((x) => x.id === boiteDeLArtisan)!;
      assert.deepEqual([b.transport, b.portee, b.proprietaire, b.entrant, b.sortant], ["microsoft", "personnelle", ARTISAN, false, true]);
      assert.equal(await etatDeLiaison(A, ARTISAN), "active");
    });

    await verifier("⚠️  chaque compte se renouvelle avec SON application — et sans elle, la liaison n'est pas tenue pour rompue", async () => {
      const recus: DemandeDeRenouvellement[] = [];
      const renouvellement = async (d: DemandeDeRenouvellement) => {
        recus.push(d);
        return jetons("ACCES-NEUF");
      };
      await jetonValide(A, ARTISAN, "microsoft", T0, { renouvellement, forcer: true });
      await jetonValide(A, LEA, "microsoft", T0, { renouvellement, forcer: true });
      assert.deepEqual(
        recus.map((d) => [d.clientId, d.annuaire]),
        [
          [APPLICATION_OUTLOOK, ANNUAIRE_PERSONNEL],
          ["00000000-0000-4000-8000-00000000e55a", "ae01a323-3934-4475-a32d-af1274312bb0"],
        ],
      );

      // L'application des comptes personnels retirée du serveur : c'est NOTRE panne, pas celle du compte.
      delete process.env.MICROSOFT_OUTLOOK_CLIENT_SECRET;
      await assert.rejects(
        jetonValide(A, ARTISAN, "microsoft", T0, { renouvellement, forcer: true }),
        (err: unknown) => err instanceof RefusDeJeton && err.nature === "application",
      );
      assert.equal((await compteDe(A, ARTISAN, "microsoft"))?.rompue, false, "la liaison de l'artisan reste intacte");
      assert.equal(recus.length, 2, "et rien n'est parti chez Microsoft avec l'application d'un autre");
      process.env.MICROSOFT_OUTLOOK_CLIENT_SECRET = "secret-outlook-d-essai";
    });

    await verifier("un envoi de bout en bout depuis la boîte outlook.com : par le même chemin, depuis SON adresse", async () => {
      const outlook = fauxGraph({ jeton: "ACCES-NEUF", boite: BOITE_DE_L_ARTISAN, personnel: true });
      const frappe = fauxFrappe();
      const boite = (await boiteExpeditrice(A, { userId: ARTISAN, isManager: false }, boiteDeLArtisan))!;
      const r = await expedierParMicrosoft(A, boite, envoi, {
        jeton: (userId: string) => jetonValide(A, userId, "microsoft", T0),
        graph: (jeton: string) => clientGraph(jeton, outlook.transport),
        frappe,
        lienDuSite: (chemin: string) => `https://${SITE_A}${chemin}`,
      });
      assert.equal(r.etat, "envoye");
      assert.deepEqual(outlook.envoyes.at(-1)?.de, [BOITE_DE_L_ARTISAN]);
      assert.equal(await boiteExpeditrice(A, { userId: PAUL, isManager: false }, boiteDeLArtisan), null, "à son titulaire seul, comme les autres");
    });
  } finally {
    await racine.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [[A, B]]);
    const { rows } = await racine.query(
      `SELECT (SELECT count(*)::int FROM mail_boites WHERE tenant_id = ANY($1::uuid[])) AS boites,
              (SELECT count(*)::int FROM comptes_relies WHERE tenant_id = ANY($1::uuid[])) AS comptes,
              (SELECT count(*)::int FROM comptes_relies_etats WHERE tenant_id = ANY($1::uuid[])) AS etats`,
      [[A, B]],
    );
    await racine.end();
    assert.deepEqual(rows[0], { boites: 0, comptes: 0, etats: 0 }, "tout part avec l'entreprise");
    console.log("   ✔ une entreprise supprimée emporte ses boîtes, ses comptes reliés et ses liaisons en cours");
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
