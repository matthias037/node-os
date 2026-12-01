/**
 * Essai de la réception des messages d'une boîte Microsoft 365 contre une
 * VRAIE base, hors session.
 *
 * `npm test` rejoue la copie avec des doubles : il ne voit ni une contrainte
 * qui manque, ni une requête qui oublie de filtrer sur la personne, ni un
 * drapeau « boîte relevée » resté vrai après un arrêt. Ici c'est le vrai code
 * (`lib/mail/releve-depot`, `lib/mail/releve-service`, `lib/comptes-relies`)
 * qui écrit dans PostgreSQL, sous les vrais rôles et la RLS forcée.
 *
 * Restent des doubles : Microsoft (Graph) et Frappe. Ce que Frappe fait d'un
 * vrai message s'éprouve à part (`./ops/essai-reception-frappe.sh`) ; ce que
 * Microsoft rend d'une vraie boîte ne se constate que sur une vraie boîte
 * (`ops/RECEPTION-MICROSOFT-365.md`).
 *
 * Lancement — avec les autres essais, sur la même base jetable :
 *
 *     cd "chemin/vers/node-os" && ESSAIS=reception ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

import { MOTIFS_D_ARRET, PASSES_MANQUEES } from "@/config/reception-microsoft";
import { delierCompte, enregistrerCompte, marquerRompue } from "@/lib/comptes-relies/depot";
import { RefusDeJeton, type Jetons } from "@/lib/comptes-relies/erreurs";
import { consommerLiaison, ouvrirLiaison } from "@/lib/comptes-relies/etats";
import { withAdminRead } from "@/lib/db/admin";
import { withTenant } from "@/lib/db/tenant";
import { FrappeWriteError } from "@/lib/frappe-sync/frappe-writer";
import { relierBoiteMicrosoft, type AncrageFrappe } from "@/lib/mail/boite-microsoft";
import { boitesRelevees, retirerBoite } from "@/lib/mail/depot";
import { offreMicrosoft } from "@/lib/mail/offre-microsoft";
import { SANS_RECEPTION, etatDeMaReception } from "@/lib/mail/reception-etat";
import { momentDeReception } from "@/lib/mail/reception-vue";
import { activerReleve, arreterReleve, maReleve, noterPasse, prendreLaPasse, relevesAFaire, relevesArretees } from "@/lib/mail/releve-depot";
import { dernierBilanGlobal, lancerReleveGlobale, mettreEnService, passeDeReleve, type MoyensDePasse } from "@/lib/mail/releve-service";
import { clientGraph } from "@/lib/microsoft365/graph";
import { fauxFrappeDeReleve } from "../tests/donnees/faux-frappe-releve";
import { ACCES_REFUSE, JETON_REFUSE, SANS_BOITE, fauxGraph, messageRecu } from "../tests/donnees/faux-graph";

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
const MARIE = randomUUID();
const PAUL = randomUUID();
const LEA = randomUUID();
const KARIM = randomUUID();
const MARQUE = `essai-reception-${A.slice(0, 8)}`;
const SITE_A = `${MARQUE}-a.node-os.fr`;

process.env.MICROSOFT_OAUTH_CLIENT_ID = "00000000-0000-4000-8000-00000000e55a";
process.env.MICROSOFT_OAUTH_CLIENT_SECRET = "secret-d-essai-qui-ne-vaut-rien";
// L'envoi est ouvert aux deux entreprises ; la réception, à A seulement.
process.env.MICROSOFT365_ESPACES = "";
process.env.MICROSOFT365_COURRIER_ESPACES = `${A},${B}`;
process.env.MICROSOFT365_RECEPTION_ESPACES = A;

const BASE = ["openid", "profile", "email", "offline_access"];
const POUR_ENVOYER = [...BASE, "https://graph.microsoft.com/User.Read", "https://graph.microsoft.com/Mail.Send"];
const POUR_RECEVOIR = [...POUR_ENVOYER, "https://graph.microsoft.com/Mail.Read"];
const BOITE_DE_PAUL = "paul.henry@atelier-essai.fr";
const BOITE_DE_LEA = "lea.martin@atelier-essai.fr";

/** L'instant de réception du n-ième message des boîtes d'essai (`messageRecu`). */
const T = (n: number) => Date.parse("2026-10-06T07:00:00Z") + n * 60_000;
/** « Maintenant », pour la passe : peu après le dernier message, pour que les trois jours du rattrapage les couvrent. */
const MAINTENANT = new Date(T(400));

const jetons = (acces: string, portees: string[] = POUR_RECEVOIR): Jetons => ({ acces, rafraichissement: "RENOUVELLEMENT", dureeSecondes: 3600, portees });
const identite = (identifiant: string, compte: string) => ({ compte, nom: null, identifiant, annuaire: "ae01a323-3934-4475-a32d-af1274312bb0" });
const relier = (tenantId: string, userId: string, identifiant: string, portees: string[] = POUR_RECEVOIR) =>
  enregistrerCompte({ tenantId, userId, fournisseur: "microsoft", identite: identite(identifiant, `${identifiant}@atelier-essai.onmicrosoft.com`), jetons: jetons("ACCES", portees), maintenant: MAINTENANT });

/** Le Frappe de poche pour la mise en place d'une boîte : ses comptes de messagerie. */
function ancrageDePoche(): AncrageFrappe {
  const comptes: Array<{ name: string; email_id: string; enable_incoming: 0 | 1; enable_outgoing: 0 | 1 }> = [];
  return {
    comptesA: async (adresse) => comptes.filter((c) => c.email_id === adresse),
    creer: async (adresse, nom) => {
      comptes.push({ name: nom, email_id: adresse, enable_incoming: 0, enable_outgoing: 0 });
      return nom;
    },
  };
}

/** Une boîte Microsoft d'essai, et de quoi la relever : le faux Graph, le faux Frappe, les moyens de la passe. */
function banc(adresse: string) {
  const graph = fauxGraph({ jeton: "ACCES", boite: adresse, pageDe: 10 });
  const frappe = fauxFrappeDeReleve();
  let renouvellements = 0;
  let refusDeRenouveler: RefusDeJeton | null = null;
  const moyens = (plus: Partial<MoyensDePasse> = {}): MoyensDePasse => ({
    graph: (jeton) => clientGraph(jeton, graph.transport),
    frappe: async (_tenantId, compte) => frappe.pour(compte),
    renouvellement: async () => {
      renouvellements++;
      if (refusDeRenouveler) throw refusDeRenouveler;
      return jetons("ACCES");
    },
    maintenant: MAINTENANT,
    budget: 20,
    tours: 6,
    tempsMaxMs: 150_000,
    rattrapage: "du",
    ...plus,
  });
  return {
    graph,
    frappe,
    moyens,
    renouvellements: () => renouvellements,
    refuserDeRenouveler: (refus: RefusDeJeton | null) => void (refusDeRenouveler = refus),
    copies: () => frappe.messages.filter((m) => m.compte === adresse),
  };
}

interface LigneDeReleve {
  boite_id: string;
  entrant: boolean;
  depuis: Date;
  curseur: Date;
  copies: number;
  arret_motif: string | null;
  derniere_passe_le: Date | null;
  dernier_succes_le: Date | null;
  dernier_detail: string | null;
  echecs_de_suite: number;
  passe_debutee_le: Date | null;
  rattrapage_le: Date | null;
}

/** L'état d'une boîte, lu par le superutilisateur : ce qui est VRAIMENT en base. */
async function etat(boiteId: string): Promise<LigneDeReleve | null> {
  const { rows } = await racine.query<LigneDeReleve>(
    `SELECT b.id AS boite_id, b.entrant, r.depuis, r.curseur, r.copies, r.arret_motif, r.derniere_passe_le, r.dernier_succes_le,
            r.dernier_detail, r.echecs_de_suite, r.passe_debutee_le, r.rattrapage_le
       FROM mail_boites b LEFT JOIN mail_releves_microsoft r ON r.boite_id = b.id
      WHERE b.id = $1`,
    [boiteId],
  );
  return rows[0] ?? null;
}
const aUneReleve = async (boiteId: string) => (await racine.query("SELECT 1 FROM mail_releves_microsoft WHERE boite_id = $1", [boiteId])).rows.length > 0;

const refuseParLaBase = (fragment: string | RegExp) => (err: unknown) => err instanceof Error && (typeof fragment === "string" ? err.message.includes(fragment) : fragment.test(err.message));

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
       ($3, $5, $9, 'Léa Martin', 'employee'),  ($4, $6, $10, 'Karim Autre', 'manager')`,
    [MARIE, PAUL, LEA, KARIM, A, B, `marie@${MARQUE}.example`, `paul@${MARQUE}.example`, `lea@${MARQUE}.example`, `karim@${MARQUE}.example`],
  );

  const paul = banc(BOITE_DE_PAUL);
  const lea = banc(BOITE_DE_LEA);
  const ancrage = ancrageDePoche();
  let boiteDePaul = "";
  let boiteDeLea = "";

  try {
    console.log("   — ce que la base tient");

    await verifier("⚠️  une boîte Microsoft 365 peut être relevée — personnelle, à son titulaire, et pas autrement", async () => {
      const inserer = (portee: string, proprietaire: string | null, entrant: boolean) =>
        racine.query(
          `INSERT INTO mail_boites (tenant_id, adresse, libelle, portee, proprietaire, entrant, sortant, compte_frappe, transport)
           VALUES ($1, $2, 'x', $3, $4, $5, true, 'x', 'microsoft') RETURNING id`,
          [A, `${randomUUID()}@exemple.fr`, portee, proprietaire, entrant],
        );
      await assert.rejects(inserer("partagee", null, true), refuseParLaBase("mail_boites_microsoft_coherent"));
      await assert.rejects(inserer("personnelle", null, true), refuseParLaBase("mail_boites_microsoft_coherent"));
      const { rows } = await inserer("personnelle", LEA, true);
      await racine.query("DELETE FROM mail_boites WHERE id = $1", [rows[0].id]);
    });

    await verifier("« reception » est un usage que la base admet, et qui voyage avec l'état de la liaison", async () => {
      const l = await ouvrirLiaison({ fournisseur: "microsoft", tenantId: A, userId: PAUL, site: SITE_A, portees: POUR_RECEVOIR, usage: "reception" });
      const lu = await consommerLiaison("microsoft", l.etat, l.temoin);
      assert.ok(lu.ok && lu.liaison.usage === "reception" && lu.liaison.userId === PAUL);
      assert.deepEqual(lu.ok && [...lu.liaison.portees].sort(), [...POUR_RECEVOIR].sort());
    });

    console.log("   — à qui c'est proposé");

    await verifier("⚠️  fermée par défaut : l'envoi ouvert à un espace ne lui ouvre pas la réception", async () => {
      assert.deepEqual([(await offreMicrosoft(A)).reception, (await offreMicrosoft(B)).ouvert, (await offreMicrosoft(B)).reception], [true, true, false]);
      assert.deepEqual(await etatDeMaReception(B, KARIM), SANS_RECEPTION);
      assert.deepEqual(await mettreEnService(B, KARIM, paul.moyens()), { issue: "ferme" });
      const aVide = await etatDeMaReception(A, PAUL);
      assert.deepEqual([aVide.ouverte, aVide.enEssai, aVide.autorisee, aVide.releve], [true, true, false, null]);
      assert.equal(momentDeReception(aVide), "a_demander");
    });

    console.log("   — la mise en service");

    await verifier("sans compte relié, ou relié sans le droit de LIRE : rien n'est mis en service", async () => {
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "liaison" });
      await relier(A, PAUL, "id-paul", POUR_ENVOYER);
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "accord_requis" });
      assert.equal((await etatDeMaReception(A, PAUL)).autorisee, false);
      // Lire sans pouvoir ENVOYER ne suffit pas non plus : une boîte qu'on relève est une boîte d'où l'on répond.
      await relier(A, PAUL, "id-paul", [...BASE, "https://graph.microsoft.com/User.Read", "https://graph.microsoft.com/Mail.Read"]);
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "accord_requis" });
      assert.equal((await etatDeMaReception(A, PAUL)).autorisee, false);
    });

    await verifier("le compte lit, mais aucune boîte n'est en place dans la messagerie : il faut d'abord la relier", async () => {
      await relier(A, PAUL, "id-paul");
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "sans_boite" });
      assert.equal((await etatDeMaReception(A, PAUL)).autorisee, true, "un clic suffira : rien à redemander à Microsoft");
    });

    await verifier("la relève est mise en service sur SA boîte, et part du centième message le plus récent", async () => {
      const r = await relierBoiteMicrosoft({ tenantId: A, userId: PAUL, graph: clientGraph("ACCES", paul.graph.transport), ancrage });
      assert.ok(r.issue === "reliee");
      boiteDePaul = r.boiteId;
      assert.deepEqual([(await etat(boiteDePaul))?.entrant, await aUneReleve(boiteDePaul)], [false, false], "reliée pour l'envoi : rien n'est relevé");

      for (let n = 1; n <= 130; n++) paul.graph.recus.push(messageRecu(n));
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "en_service", boiteId: boiteDePaul });
      const e = (await etat(boiteDePaul))!;
      assert.equal(e.entrant, true);
      assert.deepEqual([e.depuis.getTime(), e.curseur.getTime(), e.copies, e.arret_motif, e.derniere_passe_le, e.rattrapage_le], [T(31), T(31), 0, null, null, null]);
      assert.equal(momentDeReception(await etatDeMaReception(A, PAUL)), "premiere");
      // Le reste du produit voit désormais une boîte relevée — par son titulaire seulement.
      assert.deepEqual((await boitesRelevees(A, { userId: PAUL, isManager: false })).map((b) => b.id), [boiteDePaul]);
      assert.deepEqual(await boitesRelevees(A, { userId: MARIE, isManager: true }), [], "la Dirigeante ne relève pas la boîte personnelle de Paul");
    });

    await verifier("⚠️  personne ne met en service la réception d'un AUTRE — pas même la Dirigeante", async () => {
      await arreterReleve(A, PAUL);
      assert.equal(await activerReleve(A, MARIE, boiteDePaul, new Date(T(31))), false);
      assert.equal(await activerReleve(B, KARIM, boiteDePaul, new Date(T(31))), false, "ni depuis une autre entreprise");
      assert.deepEqual([(await etat(boiteDePaul))?.entrant, await aUneReleve(boiteDePaul)], [false, false]);
      assert.deepEqual(await mettreEnService(A, MARIE, paul.moyens()), { issue: "liaison" });
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "en_service", boiteId: boiteDePaul });
    });

    await verifier("⚠️  le compte relié n'est pas celui de la boîte : la relever copierait le courrier d'une AUTRE boîte dans celle-ci", async () => {
      await arreterReleve(A, PAUL);
      const ailleurs = fauxGraph({ jeton: "ACCES", boite: "paul.perso@autre-domaine.fr" });
      assert.deepEqual(await mettreEnService(A, PAUL, { ...paul.moyens(), graph: (jeton) => clientGraph(jeton, ailleurs.transport) }), { issue: "autre_boite" });
      assert.deepEqual([(await etat(boiteDePaul))?.entrant, await aUneReleve(boiteDePaul)], [false, false]);
      const sansBoite = fauxGraph({ jeton: "ACCES", boite: null });
      assert.deepEqual(await mettreEnService(A, PAUL, { ...paul.moyens(), graph: (jeton) => clientGraph(jeton, sansBoite.transport) }), { issue: "sans_boite" });
      // Microsoft refuse la lecture au moment de chercher d'où partir : rien n'est mis en service à moitié.
      paul.graph.forcer(ACCES_REFUSE, (appel) => appel.includes("/mailFolders/inbox/messages"));
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "accord_requis" });
      paul.graph.forcer({ statut: 503, corps: null, attendreS: null }, (appel) => appel.includes("/mailFolders/inbox/messages"));
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "indisponible" });
      assert.deepEqual([(await etat(boiteDePaul))?.entrant, await aUneReleve(boiteDePaul)], [false, false]);
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "en_service", boiteId: boiteDePaul });
    });

    console.log("   — la relève");

    await verifier("une passe d'un seul tour : vingt messages, le curseur avance, et l'écran sait qu'il en reste", async () => {
      assert.deepEqual((await passeDeReleve(A, boiteDePaul, paul.moyens({ tours: 1 }))).issue, "faite");
      const e = (await etat(boiteDePaul))!;
      assert.deepEqual([e.copies, e.curseur.getTime(), e.dernier_detail, e.echecs_de_suite, e.passe_debutee_le, e.rattrapage_le], [20, T(50), "20 messages copiés ; la relève continue.", 0, null, null]);
      assert.ok(e.derniere_passe_le && e.dernier_succes_le);
      assert.equal(paul.copies().length, 20);
      assert.equal(paul.copies()[0].recuLe, T(31), "rien d'antérieur au centième message");
      assert.equal(momentDeReception(await etatDeMaReception(A, PAUL)), "en_service");
    });

    await verifier("la passe de fond enchaîne les tours : les cent derniers messages sont là sans attendre vingt-cinq minutes", async () => {
      const r = await passeDeReleve(A, boiteDePaul, paul.moyens());
      assert.ok(r.issue === "faite" && r.bilan.copies === 80 && !r.bilan.encore);
      const e = (await etat(boiteDePaul))!;
      assert.deepEqual([e.copies, e.curseur.getTime(), e.dernier_detail], [100, T(130), "80 messages copiés."]);
      assert.equal(paul.copies().length, 100);
      // À jour : le premier rattrapage a tourné, et n'a rien trouvé qui manque.
      assert.ok(e.rattrapage_le, "le rattrapage est daté");
      const vue = await etatDeMaReception(A, PAUL);
      assert.deepEqual([vue.releve?.copies, vue.releve?.dernierDetail, vue.releve?.arretMotif], [100, "80 messages copiés.", null]);
      assert.equal("curseur" in (vue.releve ?? {}), false, "le curseur ne sort pas vers l'écran");
    });

    await verifier("⚠️  la rejouer ne recopie rien, et ne recompte rien", async () => {
      const r = await passeDeReleve(A, boiteDePaul, paul.moyens());
      assert.ok(r.issue === "faite" && r.bilan.copies === 0);
      const e = (await etat(boiteDePaul))!;
      assert.deepEqual([e.copies, e.curseur.getTime(), e.dernier_detail], [100, T(130), "Aucun nouveau message."]);
      assert.equal(paul.copies().length, 100);
    });

    await verifier("⚠️  deux passes qui se croisent : la plus lente ne fait pas reculer le curseur de l'autre", async () => {
      await noterPasse(A, boiteDePaul, { succes: true, detail: "Aucun nouveau message.", curseur: T(40), copies: 0 });
      assert.equal((await etat(boiteDePaul))?.curseur.getTime(), T(130));
      // Sans curseur du tout (une passe qui n'a rien pu lire), il reste où il est.
      await noterPasse(A, boiteDePaul, { succes: true, detail: "Aucun nouveau message." });
      assert.deepEqual([(await etat(boiteDePaul))?.curseur.getTime(), (await etat(boiteDePaul))?.copies], [T(130), 100]);
    });

    await verifier("un nouveau message arrive : il est copié à la passe suivante, et le total suit", async () => {
      paul.graph.recus.push(messageRecu(140));
      const r = await passeDeReleve(A, boiteDePaul, paul.moyens());
      assert.ok(r.issue === "faite" && r.bilan.copies === 1);
      assert.deepEqual([(await etat(boiteDePaul))?.copies, (await etat(boiteDePaul))?.curseur.getTime()], [101, T(140)]);
    });

    await verifier("⚠️  le rattrapage : un message repêché dans les indésirables n'est vu qu'une fois l'heure passée — ou au clic", async () => {
      // Reçu il y a une heure et demie, il vient d'être remis dans la boîte de réception.
      paul.graph.recus.push(messageRecu(60.5));
      await racine.query("UPDATE mail_releves_microsoft SET rattrapage_le = $2 WHERE boite_id = $1", [boiteDePaul, new Date(MAINTENANT.getTime() - 59 * 60_000)]);
      assert.equal((await passeDeReleve(A, boiteDePaul, paul.moyens())).issue, "faite");
      assert.equal(paul.copies().length, 101, "cinquante-neuf minutes : pas encore");

      await racine.query("UPDATE mail_releves_microsoft SET rattrapage_le = $2 WHERE boite_id = $1", [boiteDePaul, new Date(MAINTENANT.getTime() - 61 * 60_000)]);
      const r = await passeDeReleve(A, boiteDePaul, paul.moyens());
      assert.ok(r.issue === "faite" && r.bilan.copies === 1);
      const e = (await etat(boiteDePaul))!;
      assert.deepEqual([e.copies, e.curseur.getTime(), e.dernier_detail], [102, T(140), "1 message copié."], "le curseur n'a pas bougé : ce message était derrière lui");
      assert.ok(Math.abs(e.rattrapage_le!.getTime() - Date.now()) < 60_000, "le rattrapage est daté de maintenant");

      // Un rattrapage qui n'est pas allé au bout ne se date PAS : le prochain passage continue, sans attendre une heure.
      paul.graph.recus.push(messageRecu(62.5), messageRecu(63.5));
      const ilYAUneHeure = new Date(MAINTENANT.getTime() - 61 * 60_000);
      await racine.query("UPDATE mail_releves_microsoft SET rattrapage_le = $2 WHERE boite_id = $1", [boiteDePaul, ilYAUneHeure]);
      const serre = await passeDeReleve(A, boiteDePaul, paul.moyens({ budget: 1 }));
      assert.ok(serre.issue === "faite" && serre.bilan.copies === 1 && serre.bilan.encore);
      assert.equal((await etat(boiteDePaul))?.rattrapage_le?.getTime(), ilYAUneHeure.getTime());
      assert.equal((await etat(boiteDePaul))?.dernier_detail, "1 message copié ; la relève continue.");
      const fin = await passeDeReleve(A, boiteDePaul, paul.moyens());
      assert.ok(fin.issue === "faite" && fin.bilan.copies === 1 && !fin.bilan.encore);

      // « Relever maintenant » n'attend pas l'heure.
      paul.graph.recus.push(messageRecu(70.5));
      const clic = await passeDeReleve(A, boiteDePaul, paul.moyens({ tours: 1, budget: 8, rattrapage: "toujours" }));
      assert.ok(clic.issue === "faite" && clic.bilan.copies === 1);
      // Et la toute première relève ne s'en occupe pas.
      paul.graph.recus.push(messageRecu(80.5));
      await racine.query("UPDATE mail_releves_microsoft SET rattrapage_le = NULL WHERE boite_id = $1", [boiteDePaul]);
      const premiere = await passeDeReleve(A, boiteDePaul, paul.moyens({ rattrapage: "jamais" }));
      assert.ok(premiere.issue === "faite" && premiere.bilan.copies === 0);
      assert.equal((await etat(boiteDePaul))?.rattrapage_le, null);
      assert.ok((await passeDeReleve(A, boiteDePaul, paul.moyens())).issue === "faite");
      assert.equal(paul.copies().length, 106);
    });

    await verifier("⚠️  une seule passe à la fois par boîte — et une passe morte en route ne la bloque pas pour toujours", async () => {
      assert.equal(await prendreLaPasse(A, boiteDePaul), true);
      assert.equal(await prendreLaPasse(A, boiteDePaul), false);
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "ignoree" });
      assert.equal(await prendreLaPasse(B, boiteDePaul), false, "ni depuis une autre entreprise");
      await racine.query("UPDATE mail_releves_microsoft SET passe_debutee_le = now() - interval '16 minutes' WHERE boite_id = $1", [boiteDePaul]);
      assert.equal((await passeDeReleve(A, boiteDePaul, paul.moyens())).issue, "faite");
      assert.equal((await etat(boiteDePaul))?.passe_debutee_le, null);
    });

    console.log("   — ce qui casse, et qui doit agir");

    await verifier("Microsoft ne répond pas : reporté, compté — et la boîte reste relevée", async () => {
      const dernierSucces = (await etat(boiteDePaul))!.dernier_succes_le!.getTime();
      paul.graph.forcer({ statut: 503, corps: null, attendreS: null });
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "passagere" });
      let e = (await etat(boiteDePaul))!;
      assert.deepEqual([e.dernier_detail, e.echecs_de_suite, e.arret_motif, e.entrant, e.curseur.getTime()], [PASSES_MANQUEES.microsoft, 1, null, true, T(140)]);
      assert.equal(e.dernier_succes_le!.getTime(), dernierSucces, "une relève manquée ne se date pas comme une réussie");
      assert.ok(e.derniere_passe_le!.getTime() > dernierSucces);
      paul.graph.forcer({ statut: 429, corps: { error: { code: "ApplicationThrottled" } }, attendreS: 30 });
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "passagere" });
      paul.graph.forcer({ statut: 0, corps: null, attendreS: null });
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "passagere" });
      e = (await etat(boiteDePaul))!;
      assert.equal(e.echecs_de_suite, 3);
      assert.equal(momentDeReception(await etatDeMaReception(A, PAUL)), "en_difficulte", "trois de suite : l'écran cesse de dire « en service »");
      // La suivante aboutit : le compte repart de zéro.
      assert.equal((await passeDeReleve(A, boiteDePaul, paul.moyens())).issue, "faite");
      assert.equal((await etat(boiteDePaul))?.echecs_de_suite, 0);
    });

    await verifier("⚠️  Frappe tombe au milieu : ce qui était copié le reste, le curseur le sait, et la suite reprend là", async () => {
      for (const n of [150, 151, 152, 153]) paul.graph.recus.push(messageRecu(n));
      paul.frappe.panne("creer", new FrappeWriteError("Frappe a répondu 502", 502, true), (id) => id.startsWith("message-152@"));
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "passagere" });
      let e = (await etat(boiteDePaul))!;
      assert.deepEqual([e.copies, e.curseur.getTime(), e.dernier_detail, e.echecs_de_suite], [108, T(151), PASSES_MANQUEES.frappe, 1]);
      const r = await passeDeReleve(A, boiteDePaul, paul.moyens());
      assert.ok(r.issue === "faite" && r.bilan.copies === 2);
      e = (await etat(boiteDePaul))!;
      assert.deepEqual([e.copies, e.curseur.getTime()], [110, T(153)]);
      assert.equal(new Set(paul.copies().map((m) => m.identifiant)).size, paul.copies().length, "aucun doublon");
    });

    await verifier("⚠️  ce qui casse CHEZ NOUS est un défaut — pas une attente, et jamais « reliez de nouveau »", async () => {
      paul.graph.recus.push(messageRecu(160));
      // Frappe refuse l'écriture au compte de service.
      paul.frappe.panne("creer", new FrappeWriteError("Frappe a répondu 403", 403, false));
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "defaut" });
      // Frappe refuse le message, puis jusqu'à la fiche de renvoi : c'est le site.
      paul.frappe.refuseLeMessage.add("message-160@menuiserie-martin.fr");
      paul.frappe.refuseLeRenvoi = true;
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "defaut" });
      paul.frappe.refuseLeRenvoi = false;
      paul.frappe.refuseLeMessage.clear();
      // Microsoft juge notre requête mal formée.
      paul.graph.forcer({ statut: 400, corps: { error: { code: "BadRequest" } }, attendreS: null });
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "defaut" });
      const e = (await etat(boiteDePaul))!;
      assert.deepEqual([e.dernier_detail, e.echecs_de_suite, e.arret_motif, e.entrant, e.curseur.getTime()], [PASSES_MANQUEES.defaut, 3, null, true, T(153)], "rien n'est demandé à la personne, et le curseur attend devant le message");
      assert.equal((await passeDeReleve(A, boiteDePaul, paul.moyens())).issue, "faite");
      assert.equal((await etat(boiteDePaul))?.curseur.getTime(), T(160));
    });

    await verifier("⚠️  Microsoft refuse le jeton : on en demande un neuf TOUT DE SUITE — et la relève ne s'arrête que si la liaison est vraiment rompue", async () => {
      const avant = paul.renouvellements();
      paul.graph.forcer(JETON_REFUSE);
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "passagere" });
      assert.equal(paul.renouvellements(), avant + 1, "un renouvellement forcé, sans attendre l'échéance du jeton");
      assert.deepEqual([(await etat(boiteDePaul))?.arret_motif, (await etat(boiteDePaul))?.entrant], [null, true]);
      assert.equal((await passeDeReleve(A, boiteDePaul, paul.moyens())).issue, "faite");
    });

    console.log("   — la relève s'arrête d'elle-même, et le dit");

    /** Remet la relève de Paul en service, et vérifie qu'elle repart où elle en était — plancher compris. */
    const remettre = async (curseurAttendu: number) => {
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "en_service", boiteId: boiteDePaul });
      const e = (await etat(boiteDePaul))!;
      assert.deepEqual([e.entrant, e.arret_motif, e.echecs_de_suite, e.curseur.getTime(), e.rattrapage_le], [true, null, 0, curseurAttendu, null]);
      assert.equal(e.depuis.getTime(), T(31), "un arrêt court ne déplace pas le plancher");
      assert.deepEqual([...(await relevesArretees(A, [boiteDePaul]))], [], "elle n'est plus dite « arrêtée » dans la liste");
    };
    /** Ce qu'on attend d'une relève arrêtée d'office. */
    const arretee = async (motif: string) => {
      const e = (await etat(boiteDePaul))!;
      assert.deepEqual([e.entrant, e.arret_motif, e.passe_debutee_le], [false, motif, null]);
      // Le reste du produit ne voit plus une boîte relevée : une séquence qui compte sur elle s'arrêtera.
      assert.deepEqual(await boitesRelevees(A, { userId: PAUL, isManager: false }), []);
      assert.equal((await relevesAFaire()).some((r) => r.boiteId === boiteDePaul), false, "la passe de fond ne s'y présente plus");
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "ignoree" });
      const vue = await etatDeMaReception(A, PAUL);
      assert.deepEqual([momentDeReception(vue), vue.releve?.arretMotif], ["arretee", motif]);
      assert.deepEqual([...(await relevesArretees(A, [boiteDePaul, randomUUID()]))], [[boiteDePaul, motif]]);
    };

    await verifier("l'autorisation de lire a été retirée (403) : arrêt d'office, motif écrit, boîte plus « relevée »", async () => {
      paul.graph.forcer(ACCES_REFUSE);
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "a_la_personne" });
      await arretee(MOTIFS_D_ARRET.accord);
      await remettre(T(160));
    });

    await verifier("le compte relié ne porte plus de quoi lire : arrêt AVANT tout appel à Microsoft", async () => {
      await relier(A, PAUL, "id-paul", POUR_ENVOYER);
      const appels = paul.graph.journal.length;
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "a_la_personne" });
      assert.equal(paul.graph.journal.length, appels);
      await arretee(MOTIFS_D_ARRET.accord);
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "accord_requis" }, "il faut repasser chez Microsoft");
      await relier(A, PAUL, "id-paul");
      await remettre(T(160));
    });

    await verifier("le compte n'a plus de boîte Exchange Online : arrêt d'office", async () => {
      paul.graph.forcer(SANS_BOITE);
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "a_la_personne" });
      await arretee(MOTIFS_D_ARRET.sansBoite);
      await remettre(T(160));
    });

    await verifier("⚠️  la liaison est ROMPUE (le renouvellement est refusé) : arrêt d'office, et le compte est marqué", async () => {
      paul.refuserDeRenouveler(new RefusDeJeton("rompue", "invalid_grant", [700082]));
      paul.graph.forcer(JETON_REFUSE);
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "a_la_personne" });
      await arretee(MOTIFS_D_ARRET.liaison);
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "liaison" });
      // Le compte porte toujours « Mail.Read » sur le papier : l'écran ne propose pas pour autant le bouton d'un clic.
      assert.equal((await etatDeMaReception(A, PAUL)).autorisee, false);
      paul.refuserDeRenouveler(null);
      await relier(A, PAUL, "id-paul");
      await remettre(T(160));
    });

    await verifier("⚠️  la liaison a été constatée rompue AILLEURS (par l'agenda) : la passe suivante arrête la relève sans appeler Microsoft", async () => {
      await marquerRompue(A, PAUL, "microsoft", "Microsoft ne reconnaît plus cette liaison.");
      assert.equal((await etat(boiteDePaul))?.entrant, true, "rien ne l'a encore dit à la relève");
      const appels = paul.graph.journal.length;
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "a_la_personne" });
      assert.equal(paul.graph.journal.length, appels);
      await arretee(MOTIFS_D_ARRET.liaison);
      await relier(A, PAUL, "id-paul");
      await remettre(T(160));
    });

    await verifier("⚠️  l'autorisation est retirée AU MILIEU d'une passe : ce qui venait d'être copié est noté, et le curseur le sait", async () => {
      const avant = (await etat(boiteDePaul))!;
      paul.graph.recus.push(
        messageRecu(170),
        messageRecu(171, { hasAttachments: true, pieces: [{ id: "p1", name: "a.pdf", size: 10, contentBytes: "QQ==" }] }),
        messageRecu(172),
      );
      // Microsoft répond pour la liste des messages, puis refuse les pièces du second : l'accord vient d'être retiré.
      paul.graph.forcer(ACCES_REFUSE, (appel) => appel.endsWith("/attachments"));
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "a_la_personne" });
      const e = (await etat(boiteDePaul))!;
      assert.deepEqual([e.copies, e.curseur.getTime(), e.dernier_detail, e.arret_motif, e.entrant], [avant.copies + 1, T(170), MOTIFS_D_ARRET.accord, MOTIFS_D_ARRET.accord, false]);
      assert.ok(e.derniere_passe_le!.getTime() >= avant.derniere_passe_le!.getTime());
      // Remise en service : elle reprend au message qu'elle n'avait pas fini, sans rien recopier.
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "en_service", boiteId: boiteDePaul });
      const r = await passeDeReleve(A, boiteDePaul, paul.moyens());
      assert.ok(r.issue === "faite" && r.bilan.copies === 2 && r.bilan.pieces === 1);
      assert.deepEqual([(await etat(boiteDePaul))?.copies, (await etat(boiteDePaul))?.curseur.getTime()], [avant.copies + 3, T(172)]);
    });

    await verifier("⚠️  notre application refusée par Microsoft n'arrête AUCUNE relève : ce n'est pas au client d'agir", async () => {
      paul.refuserDeRenouveler(new RefusDeJeton("application", "invalid_client", [7000215]));
      paul.graph.forcer(JETON_REFUSE);
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "passagere" });
      assert.deepEqual([(await etat(boiteDePaul))?.arret_motif, (await etat(boiteDePaul))?.entrant], [null, true]);
      paul.refuserDeRenouveler(null);
    });

    await verifier("le titulaire n'a plus de compte actif ici : son courrier cesse d'arriver dans NØDE OS", async () => {
      await racine.query("UPDATE users SET deactivated_at = now() WHERE id = $1", [PAUL]);
      const appels = paul.graph.journal.length;
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "a_la_personne" });
      assert.equal(paul.graph.journal.length, appels, "sa boîte n'est même pas lue");
      const e = (await etat(boiteDePaul))!;
      assert.deepEqual([e.entrant, e.arret_motif], [false, MOTIFS_D_ARRET.titulaire]);
      await racine.query("UPDATE users SET deactivated_at = NULL WHERE id = $1", [PAUL]);
      await remettre(T(172));
    });

    await verifier("⚠️  relier un AUTRE compte Microsoft arrête la relève au même instant — un compte Google, non", async () => {
      await enregistrerCompte({ tenantId: A, userId: PAUL, fournisseur: "google", identite: identite("google-paul", "paul@gmail.example"), jetons: jetons("G", ["openid"]), maintenant: MAINTENANT });
      await enregistrerCompte({ tenantId: A, userId: PAUL, fournisseur: "google", identite: identite("google-paul-2", "paul2@gmail.example"), jetons: jetons("G", ["openid"]), maintenant: MAINTENANT });
      assert.deepEqual([(await etat(boiteDePaul))?.entrant, (await etat(boiteDePaul))?.arret_motif], [true, null]);
      await relier(A, PAUL, "id-paul");
      assert.deepEqual([(await etat(boiteDePaul))?.entrant, (await etat(boiteDePaul))?.arret_motif], [true, null], "le MÊME compte, relié de nouveau : rien ne s'arrête");
      await relier(A, PAUL, "id-un-autre-compte");
      await arretee(MOTIFS_D_ARRET.compte);
      await relier(A, PAUL, "id-paul");
      await remettre(T(172));
    });

    await verifier("⚠️  délier son compte arrête la relève dans la même transaction — pas cinq minutes plus tard", async () => {
      await delierCompte(A, PAUL, "microsoft");
      const e = (await etat(boiteDePaul))!;
      assert.deepEqual([e.entrant, e.arret_motif], [false, MOTIFS_D_ARRET.delie]);
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "liaison" });
      await relier(A, PAUL, "id-paul");
      await remettre(T(172));
    });

    await verifier("une relève remise en service ne remonte pas plus loin que les cent derniers messages", async () => {
      // Arrêtée longtemps : cent trente messages sont arrivés depuis.
      paul.graph.forcer(ACCES_REFUSE);
      await passeDeReleve(A, boiteDePaul, paul.moyens());
      for (let n = 200; n < 330; n++) paul.graph.recus.push(messageRecu(n));
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "en_service", boiteId: boiteDePaul });
      const e = (await etat(boiteDePaul))!;
      assert.deepEqual([e.curseur.getTime(), e.depuis.getTime()], [T(230), T(230)], "le curseur saute au centième, et le plancher avec lui");
      // Ni la passe, ni le rattrapage ne vont chercher ce qui est arrivé pendant l'arrêt au-delà des cent derniers.
      const r = await passeDeReleve(A, boiteDePaul, paul.moyens({ rattrapage: "toujours" }));
      assert.ok(r.issue === "faite" && r.bilan.copies === 100);
      assert.equal(paul.copies().some((m) => m.recuLe > T(172) && m.recuLe < T(230)), false);
      assert.deepEqual([(await etat(boiteDePaul))?.curseur.getTime(), (await etat(boiteDePaul))?.copies], [T(329), 214]);
    });

    console.log("   — à chacun la sienne");

    await verifier("deux personnes, deux relèves : l'état de l'une ne dit rien de l'autre, et arrêter la sienne ne touche pas l'autre", async () => {
      await relier(A, LEA, "id-lea");
      const r = await relierBoiteMicrosoft({ tenantId: A, userId: LEA, graph: clientGraph("ACCES", lea.graph.transport), ancrage });
      assert.ok(r.issue === "reliee");
      boiteDeLea = r.boiteId;
      for (let n = 1; n <= 3; n++) lea.graph.recus.push(messageRecu(n));
      assert.deepEqual(await mettreEnService(A, LEA, lea.moyens()), { issue: "en_service", boiteId: boiteDeLea });
      assert.equal((await etat(boiteDeLea))?.depuis.getTime(), 0, "moins de cent messages : tout est copié");
      assert.ok((await passeDeReleve(A, boiteDeLea, lea.moyens())).issue === "faite");
      assert.deepEqual([lea.copies().length, (await maReleve(A, LEA))?.copies, (await maReleve(A, LEA))?.boiteId], [3, 3, boiteDeLea]);
      assert.equal((await maReleve(A, PAUL))?.boiteId, boiteDePaul);
      assert.equal(await maReleve(A, MARIE), null);
      assert.equal(await maReleve(B, LEA), null, "ni depuis une autre entreprise");

      assert.equal(await arreterReleve(A, LEA), true);
      assert.deepEqual([(await etat(boiteDeLea))?.entrant, await aUneReleve(boiteDeLea)], [false, false]);
      assert.deepEqual([(await etat(boiteDePaul))?.entrant, await aUneReleve(boiteDePaul)], [true, true], "celle de Paul tourne toujours");
      assert.equal(await arreterReleve(A, LEA), false, "rien à arrêter une seconde fois");
      assert.equal(lea.copies().length, 3, "ce qui était copié reste chez Frappe");
      assert.equal(momentDeReception(await etatDeMaReception(A, LEA)), "a_demander");
      assert.deepEqual(await mettreEnService(A, LEA, lea.moyens()), { issue: "en_service", boiteId: boiteDeLea });

      // ⚠️  Paul relie un autre compte, puis délie le sien : SA relève s'arrête — celle de Léa ne bouge pas.
      await relier(A, PAUL, "id-encore-un-autre");
      assert.deepEqual([(await etat(boiteDePaul))?.arret_motif, (await etat(boiteDeLea))?.arret_motif, (await etat(boiteDeLea))?.entrant], [MOTIFS_D_ARRET.compte, null, true]);
      await relier(A, PAUL, "id-paul");
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "en_service", boiteId: boiteDePaul });
      await delierCompte(A, PAUL, "microsoft");
      assert.deepEqual([(await etat(boiteDePaul))?.arret_motif, (await etat(boiteDeLea))?.arret_motif, (await etat(boiteDeLea))?.entrant], [MOTIFS_D_ARRET.delie, null, true]);
      await relier(A, PAUL, "id-paul");
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "en_service", boiteId: boiteDePaul });
    });

    await verifier("⚠️  le cloisonnement : une autre entreprise ne voit, ne prend ni n'écrit la relève de celle-ci", async () => {
      const vues = await withTenant(B, (tx) => tx.query("SELECT boite_id FROM mail_releves_microsoft"));
      assert.equal(vues.rows.length, 0);
      await assert.rejects(
        withTenant(B, (tx) => tx.query("INSERT INTO mail_releves_microsoft (boite_id, tenant_id, depuis, curseur) VALUES ($1, $2, now(), now())", [boiteDeLea, A])),
        refuseParLaBase("row-level security"),
      );
      const touchees = await withTenant(B, (tx) => tx.query("UPDATE mail_releves_microsoft SET arret_motif = 'x' RETURNING boite_id"));
      assert.equal(touchees.rows.length, 0);
      assert.deepEqual([...(await relevesArretees(B, [boiteDePaul, boiteDeLea]))], []);
      assert.deepEqual(await passeDeReleve(B, boiteDePaul, paul.moyens()), { issue: "ignoree" });
    });

    await verifier("⚠️  le rôle d'exploitation sait QUELLES boîtes relever — ni où elles en sont, ni ce que la dernière passe a dit", async () => {
      const aFaire = await relevesAFaire();
      assert.deepEqual(aFaire.filter((r) => r.tenantId === A).map((r) => r.boiteId).sort(), [boiteDePaul, boiteDeLea].sort());
      // Jamais relevée d'abord : celle de Léa vient d'être remise en service, sa trace date d'avant.
      for (const colonne of ["curseur", "dernier_detail", "copies", "depuis", "demande_le", "rattrapage_le", "dernier_succes_le"]) {
        await assert.rejects(withAdminRead((tx) => tx.query(`SELECT ${colonne} FROM mail_releves_microsoft`)), refuseParLaBase("permission denied"), colonne);
      }
      await assert.rejects(withAdminRead((tx) => tx.query("SELECT * FROM mail_releves_microsoft")), refuseParLaBase("permission denied"));
      const lisibles = await withAdminRead((tx) => tx.query("SELECT boite_id, tenant_id, arret_motif, derniere_passe_le, echecs_de_suite FROM mail_releves_microsoft WHERE tenant_id = $1", [A]));
      assert.equal(lisibles.rows.length, 2);
    });

    console.log("   — la passe de fond, et ce qui est refermé");

    await verifier("la passe de fond : toutes les boîtes en service, l'une après l'autre — une seule à la fois", async () => {
      paul.graph.recus.push(messageRecu(340));
      lea.graph.recus.push(messageRecu(4));
      const bancDe = (boiteId: string) => (boiteId === boiteDePaul ? paul : lea);
      const passe = lancerReleveGlobale((tenantId, boiteId) => passeDeReleve(tenantId, boiteId, bancDe(boiteId).moyens()));
      assert.ok(passe);
      assert.equal(lancerReleveGlobale(), null, "une passe tourne déjà");
      const bilan = await passe;
      assert.deepEqual([bilan.boites >= 2, bilan.erreurs, bilan.aLaPersonne], [true, 0, 0]);
      assert.ok(bilan.copies >= 2, "le message de chacun est arrivé");
      assert.deepEqual(dernierBilanGlobal(), bilan);
      assert.equal(lea.copies().some((m) => m.identifiant === "message-4@menuiserie-martin.fr"), true);

      // Une boîte dont la passe casse ne prive pas l'autre de la sienne, et c'est compté.
      paul.graph.forcer({ statut: 400, corps: { error: { code: "BadRequest" } }, attendreS: null });
      lea.graph.recus.push(messageRecu(5));
      const suivante = await lancerReleveGlobale((tenantId, boiteId) => passeDeReleve(tenantId, boiteId, bancDe(boiteId).moyens()))!;
      assert.equal(suivante.erreurs, 1);
      assert.equal(lea.copies().some((m) => m.identifiant === "message-5@menuiserie-martin.fr"), true);
      // Même si elle LÈVE au lieu de rendre une issue.
      lea.graph.recus.push(messageRecu(6));
      const levee = await lancerReleveGlobale(async (tenantId, boiteId) => {
        if (boiteId === boiteDePaul) throw new Error("la passe de cette boîte s'écroule");
        return passeDeReleve(tenantId, boiteId, bancDe(boiteId).moyens());
      })!;
      assert.equal(levee.erreurs, 1);
      assert.equal(lea.copies().some((m) => m.identifiant === "message-6@menuiserie-martin.fr"), true);
    });

    await verifier("⚠️  refermée après coup : plus rien ne tourne, rien n'est défait — et la personne peut toujours arrêter", async () => {
      process.env.MICROSOFT365_RECEPTION_ESPACES = "";
      paul.graph.recus.push(messageRecu(350));
      const avant = paul.copies().length;
      assert.deepEqual(await passeDeReleve(A, boiteDePaul, paul.moyens()), { issue: "ignoree" });
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "ferme" });
      assert.equal(paul.copies().length, avant);
      const e = (await etat(boiteDePaul))!;
      assert.deepEqual([e.entrant, e.arret_motif], [true, null], "elle repartira telle quelle");
      const vue = await etatDeMaReception(A, PAUL);
      assert.deepEqual([vue.ouverte, momentDeReception(vue)], [false, "suspendue"]);
      assert.equal(await arreterReleve(A, PAUL), true);
      assert.deepEqual(await etatDeMaReception(A, PAUL), SANS_RECEPTION, "plus rien en place, et rien d'ouvert : l'écran ne dit plus rien");
      // Fermer l'ENVOI ferme aussi la réception : la boîte n'existe que par lui.
      process.env.MICROSOFT365_RECEPTION_ESPACES = A;
      process.env.MICROSOFT365_COURRIER_ESPACES = B;
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "ferme" });
      process.env.MICROSOFT365_COURRIER_ESPACES = `${A},${B}`;
      assert.deepEqual(await mettreEnService(A, PAUL, paul.moyens()), { issue: "en_service", boiteId: boiteDePaul });
    });

    await verifier("⚠️  le retour arrière de la migration, sous le vrai rôle de migration : il ÉCHOUE tant qu'une boîte est relevée, et tient une fois qu'elles sont éteintes", async () => {
      const descente = readFileSync(path.join(import.meta.dirname, "../migrations/067_reception_microsoft.down.sql"), "utf8");
      await ouvrirLiaison({ fournisseur: "microsoft", tenantId: A, userId: PAUL, site: SITE_A, portees: POUR_RECEVOIR, usage: "reception" });
      assert.equal((await etat(boiteDePaul))?.entrant, true);

      // ── 1. Avec des relèves en service : le rôle de migration ne voit aucune boîte, et la contrainte refuse ──
      await racine.query("BEGIN");
      try {
        await racine.query("SET LOCAL ROLE nodeos_owner");
        await assert.rejects(racine.query(descente), refuseParLaBase("mail_boites_microsoft_coherent"));
      } finally {
        await racine.query("ROLLBACK");
      }
      assert.deepEqual([(await etat(boiteDePaul))?.entrant, await aUneReleve(boiteDePaul)], [true, true], "rien n'a bougé : le retour arrière a échoué EN ENTIER");

      // ── 2. Les boîtes éteintes sous le rôle d'amorçage (ce que dit le fichier) : il passe ──
      await racine.query("BEGIN");
      try {
        await racine.query("UPDATE mail_boites SET entrant = false WHERE transport = 'microsoft' AND entrant");
        await racine.query("SET LOCAL ROLE nodeos_owner");
        await racine.query(descente);
        await racine.query("RESET ROLE");
        const { rows } = await racine.query(
          `SELECT to_regclass('mail_releves_microsoft') AS table_des_releves,
                  (SELECT count(*)::int FROM comptes_relies_etats WHERE usage = 'reception') AS liaisons,
                  (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'mail_boites_microsoft_coherent') AS contrainte,
                  (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'comptes_relies_etats_usage_check') AS usages`,
        );
        assert.deepEqual([rows[0].table_des_releves, rows[0].liaisons], [null, 0]);
        assert.match(rows[0].contrainte, /NOT entrant/, "une boîte Microsoft 365 ne peut de nouveau plus être relevée");
        assert.equal(/reception/.test(rows[0].usages), false);
      } finally {
        await racine.query("ROLLBACK");
      }
      // L'essai continue sur la base telle qu'elle était.
      assert.deepEqual([(await etat(boiteDePaul))?.entrant, await aUneReleve(boiteDePaul)], [true, true]);
    });

    await verifier("retirer la boîte de la messagerie emporte sa relève", async () => {
      assert.equal(await aUneReleve(boiteDeLea), true);
      assert.notEqual(await retirerBoite(A, { userId: LEA, isManager: false }, boiteDeLea), false);
      assert.equal(await aUneReleve(boiteDeLea), false);
      assert.equal(await maReleve(A, LEA), null);
    });
  } finally {
    await racine.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [[A, B]]);
    const { rows } = await racine.query(
      `SELECT (SELECT count(*)::int FROM mail_boites WHERE tenant_id = ANY($1::uuid[])) AS boites,
              (SELECT count(*)::int FROM mail_releves_microsoft WHERE tenant_id = ANY($1::uuid[])) AS releves,
              (SELECT count(*)::int FROM comptes_relies WHERE tenant_id = ANY($1::uuid[])) AS comptes`,
      [[A, B]],
    );
    await racine.end();
    assert.deepEqual(rows[0], { boites: 0, releves: 0, comptes: 0 }, "tout part avec l'entreprise");
    console.log("   ✔ une entreprise supprimée emporte ses boîtes, leurs relèves et ses comptes reliés");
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
