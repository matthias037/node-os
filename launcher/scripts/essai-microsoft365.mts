/**
 * Essai de la liaison Microsoft 365 et du miroir d'agenda contre une VRAIE
 * base, hors session.
 *
 * ── Pourquoi ce script existe ───────────────────────────────────────────────
 *
 * `npm test` rejoue la logique avec des doubles de poche : il ne voit ni une
 * faute de SQL, ni un droit manquant, ni un verrou qui ne verrouille rien. Ici,
 * c'est le vrai code (`lib/microsoft365`, `lib/agenda/miroir-depot`) qui écrit
 * dans PostgreSQL, sous les vrais rôles et la RLS forcée.
 *
 * Deux choses restent des doubles, parce qu'une base ne les remplace pas :
 * Frappe (les fiches) et Microsoft (le point de jeton et Graph). Ce que
 * Microsoft fait VRAIMENT ne se constate que sur un vrai compte — c'est l'essai
 * que porte l'écran des connecteurs tant que la liaison n'est pas ouverte à
 * tous (`lib/microsoft365/sonde.ts`).
 *
 * Lancement — avec les connecteurs, sur la même base jetable :
 *
 *     cd "chemin/vers/node-os" && ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";

import { etatDuCompte } from "@/lib/agenda/etat-comptes";
import { AGENDAS } from "@/lib/agenda/fournisseurs-agenda";
import type { Lire } from "@/lib/agenda/lecture";
import { activerMiroir, couperMiroir, miroirDe, miroirsARelever, prendreLaPasse } from "@/lib/agenda/miroir-depot";
import { passeDuMiroir, retirerLesEcheances, type MoyensDePasse } from "@/lib/agenda/miroir-service";
import {
  LiaisonInutilisable,
  approbationDe,
  compteDe,
  delierCompte,
  enregistrerCompte,
  jetonValide,
  liaisonsRompues,
  noterApprobation,
} from "@/lib/comptes-relies/depot";
import { RefusDeJeton, type Jetons } from "@/lib/comptes-relies/erreurs";
import { consommerLiaison, ouvrirLiaison } from "@/lib/comptes-relies/etats";
import { agendaOutlook } from "@/lib/microsoft365/agenda-outlook";
import { lireEtatDApprobation } from "@/lib/microsoft365/approbation";
import { clientGraph } from "@/lib/microsoft365/graph";
import { agendaGoogle } from "@/lib/google-agenda/agenda-google";
import { clientGoogle } from "@/lib/google-agenda/api";
import { PORTEE_AGENDA } from "@/lib/google-agenda/oauth";
import { reglerSourcesDuMiroir } from "@/lib/agenda/miroir-depot";
import { API_NON_ACTIVEE, fauxGoogle } from "../tests/donnees/faux-google";
import { SANS_BOITE, fauxGraph } from "../tests/donnees/faux-graph";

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

const A = randomUUID();
const B = randomUUID();
const DIRIGEANT_A = randomUUID();
const SALARIE_A = randomUUID();
const DIRIGEANT_B = randomUUID();
const MARQUE_ESSAI = `essai-m365-${A.slice(0, 8)}`;
const SITE_A = `${MARQUE_ESSAI}-a.node-os.fr`;
const COURRIEL_SALARIE = `paul@${MARQUE_ESSAI}.example`;

// L'application est « configurée » et l'espace A est ouvert — par des valeurs
// d'essai, qui ne joignent personne : le point de jeton et Graph sont des doubles.
process.env.MICROSOFT_OAUTH_CLIENT_ID = "00000000-0000-4000-8000-00000000e55a";
process.env.MICROSOFT_OAUTH_CLIENT_SECRET = "secret-d-essai-qui-ne-vaut-rien";
process.env.MICROSOFT365_ESPACES = A;
process.env.GOOGLE_OAUTH_CLIENT_ID = "essai.apps.googleusercontent.com";
process.env.GOOGLE_OAUTH_CLIENT_SECRET = "secret-d-essai-qui-ne-vaut-rien";
process.env.GOOGLE_AGENDA_ESPACES = A;

const ANNUAIRE = "ae01a323-3934-4475-a32d-af1274312bb0";
const PORTEES = ["openid", "profile", "email", "https://graph.microsoft.com/Calendars.ReadWrite"];
const T0 = new Date("2026-10-06T10:00:00.000Z");
const plusTard = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

const jetons = (acces: string, rafraichissement: string | null = "RENOUVELLEMENT-1"): Jetons => ({
  acces,
  rafraichissement,
  dureeSecondes: 3600,
  portees: PORTEES,
});
const identite = (identifiant = "266efe5a-0fd7-4edd-877b-b2d1e561f193") => ({
  compte: "paul.durand@atelier-essai.fr",
  nom: "Paul Durand",
  identifiant,
  annuaire: ANNUAIRE,
});

async function poser(): Promise<void> {
  await racine.query(
    `INSERT INTO tenants (id, name, plan, frappe_site) VALUES
       ($1, 'Atelier Essai', 'starter',  $3),
       ($2, 'Autre Essai',   'starter', $4)`,
    [A, B, SITE_A, `${MARQUE_ESSAI}-b.node-os.fr`],
  );
  await racine.query(
    `INSERT INTO users (id, tenant_id, email, full_name, role) VALUES
       ($1, $4, $6, 'Marie Durand', 'manager'),
       ($2, $4, $7, 'Paul Henry',   'employee'),
       ($3, $5, $8, 'Autre Dirigeant', 'manager')`,
    [DIRIGEANT_A, SALARIE_A, DIRIGEANT_B, A, B, `marie@${MARQUE_ESSAI}.example`, COURRIEL_SALARIE, `autre@${MARQUE_ESSAI}.example`],
  );
}

async function retirer(): Promise<void> {
  await racine.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [[A, B]]);
}

// ── Un Frappe de poche : les quatre doctypes que lit l'agenda ───────────────
type Ligne = Record<string, unknown>;

function frappe(tables: Record<string, Ligne[]>) {
  const etat = { panne: false };
  const lire: Lire = async <T,>(doctype: string, params: { fields: string[]; filters?: unknown; limit?: number; orderBy?: string }) => {
    if (etat.panne) throw Object.assign(new Error("Frappe ne répond pas"), { status: 503 });
    const filtres = (params.filters ?? []) as unknown[][];
    const lignes = (tables[doctype] ?? []).filter((l) =>
      filtres.every(([champ, op, valeur]) => {
        const v = l[champ as string];
        const texte = v === null || v === undefined ? "" : String(v);
        switch (op) {
          case "=":
            return v === valeur;
          case ">=":
            return texte !== "" && texte >= String(valeur);
          case "<=":
            return texte !== "" && texte <= String(valeur);
          case "in":
            return (valeur as unknown[]).includes(v);
          case "not in":
            return !(valeur as unknown[]).includes(v);
          case "like":
            return texte.includes(String(valeur).replace(/%/g, "").replace(/\\(.)/g, "$1"));
          default:
            throw new Error(`opérateur non simulé : ${String(op)}`);
        }
      }),
    );
    return lignes.slice(0, params.limit ?? 100).map((l) => Object.fromEntries(params.fields.map((c) => [c, l[c]]))) as T[];
  };
  return { lire, tables, etat };
}

const relance = (name: number, title: string, due_date: string, assigned_to = COURRIEL_SALARIE): Ligne => ({
  name,
  title,
  priority: "Medium",
  due_date,
  status: "Todo",
  assigned_to,
  modified: "2026-10-01 09:00:00.000000",
});

async function main(): Promise<void> {
  await racine.connect();
  await exploitation.connect();
  await poser();

  try {
    // ═══════════════════════ les consentements en cours ═════════════════════
    console.log("   — les consentements en cours");

    await verifier("un consentement ouvert ne garde du témoin que son empreinte, et du vérificateur rien qui voyage", async () => {
      const o = await ouvrirLiaison({ fournisseur: "microsoft", tenantId: A, userId: SALARIE_A, site: SITE_A, portees: PORTEES });
      assert.match(o.etat, /^m365\.[\w-]{40,}$/);
      const { rows } = await racine.query(`SELECT * FROM comptes_relies_etats WHERE etat = $1`, [o.etat]);
      assert.equal(rows.length, 1);
      assert.notEqual(rows[0].empreinte_navigateur, o.temoin, "la base ne garde pas le témoin");
      assert.equal(JSON.stringify(rows[0]).includes(o.temoin), false);
      assert.notEqual(rows[0].verificateur, o.defi, "seul le condensé part chez Microsoft");
      assert.deepEqual(rows[0].portees, PORTEES);
    });

    await verifier("⚠️  le bon état avec le MAUVAIS témoin est refusé — et l'état est détruit quand même", async () => {
      const o = await ouvrirLiaison({ fournisseur: "microsoft", tenantId: A, userId: SALARIE_A, site: SITE_A, portees: PORTEES });
      assert.deepEqual(await consommerLiaison("microsoft", o.etat, "un-autre-navigateur"), { ok: false, refus: "temoin", site: SITE_A, usage: "agenda", personnel: false });
      assert.deepEqual(await consommerLiaison("microsoft", o.etat, null), { ok: false, refus: "inconnu" }, "il a déjà servi");
      assert.deepEqual(await consommerLiaison("microsoft", o.etat, o.temoin), { ok: false, refus: "inconnu" }, "même avec le bon témoin ensuite");
    });

    await verifier("le bon état avec le bon témoin rend la personne — une seule fois", async () => {
      const o = await ouvrirLiaison({ fournisseur: "microsoft", tenantId: A, userId: SALARIE_A, site: SITE_A, portees: PORTEES });
      const issue = await consommerLiaison("microsoft", o.etat, o.temoin);
      assert.equal(issue.ok, true);
      if (issue.ok) {
        assert.deepEqual(
          { ...issue.liaison, verificateur: "" },
          { tenantId: A, userId: SALARIE_A, site: SITE_A, verificateur: "", portees: PORTEES, usage: "agenda", personnel: false },
        );
        assert.ok(issue.liaison.verificateur.length >= 43, "un vérificateur PKCE de longueur admise");
      }
      assert.deepEqual(await consommerLiaison("microsoft", o.etat, o.temoin), { ok: false, refus: "inconnu" });
    });

    await verifier("rouvrir un consentement périme le précédent ; un état expiré ne vaut plus rien", async () => {
      const premier = await ouvrirLiaison({ fournisseur: "microsoft", tenantId: A, userId: SALARIE_A, site: SITE_A, portees: PORTEES });
      const second = await ouvrirLiaison({ fournisseur: "microsoft", tenantId: A, userId: SALARIE_A, site: SITE_A, portees: PORTEES });
      assert.deepEqual(await consommerLiaison("microsoft", premier.etat, premier.temoin), { ok: false, refus: "inconnu" });
      await racine.query(`UPDATE comptes_relies_etats SET expire_le = now() - interval '1 second' WHERE etat = $1`, [second.etat]);
      assert.deepEqual(await consommerLiaison("microsoft", second.etat, second.temoin), { ok: false, refus: "inconnu" });
      // Celui d'un collègue n'est pas touché quand j'en ouvre un.
      const collegue = await ouvrirLiaison({ fournisseur: "microsoft", tenantId: A, userId: DIRIGEANT_A, site: SITE_A, portees: PORTEES });
      await ouvrirLiaison({ fournisseur: "microsoft", tenantId: A, userId: SALARIE_A, site: SITE_A, portees: PORTEES });
      assert.equal((await consommerLiaison("microsoft", collegue.etat, collegue.temoin)).ok, true);
    });

    // ═══════════════════════════ le compte relié ════════════════════════════
    console.log("   — le compte relié");

    await verifier("relier : le compte est à la personne, et les jetons ne sont PAS en clair dans la base", async () => {
      const compte = await enregistrerCompte({ tenantId: A, userId: SALARIE_A, fournisseur: "microsoft", identite: identite(), jetons: jetons("ACCES-1"), maintenant: T0 });
      assert.deepEqual([compte.compte, compte.nom, compte.rompue], ["paul.durand@atelier-essai.fr", "Paul Durand", false]);
      const { rows } = await racine.query(`SELECT jeton_acces, jeton_rafraichissement FROM comptes_relies WHERE user_id = $1`, [SALARIE_A]);
      assert.equal(JSON.stringify(rows).includes("ACCES-1"), false);
      assert.equal(JSON.stringify(rows).includes("RENOUVELLEMENT-1"), false);
      assert.equal((await compteDe(A, SALARIE_A, "microsoft"))?.compte, "paul.durand@atelier-essai.fr");
    });

    await verifier("⚠️  ni un collègue, ni une autre entreprise ne voient ce compte", async () => {
      assert.equal(await compteDe(A, DIRIGEANT_A, "microsoft"), null, "le Dirigeant ne lit pas le compte de son salarié");
      assert.equal(await compteDe(B, SALARIE_A, "microsoft"), null, "RLS : l'autre entreprise ne voit aucune ligne");
      assert.equal(await compteDe(B, DIRIGEANT_B, "microsoft"), null);
      await assert.rejects(jetonValide(B, SALARIE_A, "microsoft", T0), (err: unknown) => err instanceof LiaisonInutilisable && err.nature === "absente");
    });

    await verifier("⚠️  le rôle d'exploitation ne lit NI jeton, NI adresse de compte, NI consentement en cours", async () => {
      const ok = await exploitation.query(`SELECT tenant_id, user_id, fournisseur, rompue_le FROM comptes_relies WHERE tenant_id = $1`, [A]);
      assert.equal(ok.rows.length, 1);
      for (const colonne of ["jeton_acces", "jeton_rafraichissement", "compte", "identifiant", "portees", "*"]) {
        await assert.rejects(exploitation.query(`SELECT ${colonne} FROM comptes_relies`), /permission denied/, colonne);
      }
      await assert.rejects(exploitation.query(`SELECT etat FROM comptes_relies_etats`), /permission denied/);
      await assert.rejects(exploitation.query(`SELECT * FROM agenda_miroir_elements`), /permission denied/);
      await assert.rejects(exploitation.query(`SELECT calendrier FROM agenda_miroirs`), /permission denied/);
      await assert.rejects(exploitation.query(`SELECT * FROM comptes_relies_approbations`), /permission denied/);
    });

    await verifier("un jeton encore valable est rendu tel quel, sans rien demander à Microsoft", async () => {
      const r = await jetonValide(A, SALARIE_A, "microsoft", plusTard(30), {
        renouvellement: async () => {
          throw new Error("Microsoft ne devait pas être appelé");
        },
      });
      assert.deepEqual([r.jeton, r.portees], ["ACCES-1", PORTEES]);
    });

    await verifier("un jeton expiré est renouvelé chez l'annuaire de la personne, et le nouveau couple est gardé chiffré", async () => {
      const demandes: Array<{ annuaire: string; rafraichissement: string; portees: readonly string[] }> = [];
      const r = await jetonValide(A, SALARIE_A, "microsoft", plusTard(59), {
        renouvellement: async (o) => {
          demandes.push({ annuaire: o.annuaire, rafraichissement: o.rafraichissement, portees: o.portees });
          return jetons("ACCES-2", "RENOUVELLEMENT-2");
        },
      });
      assert.equal(r.jeton, "ACCES-2");
      assert.deepEqual(demandes, [{ annuaire: ANNUAIRE, rafraichissement: "RENOUVELLEMENT-1", portees: [...PORTEES, "offline_access"] }]);
      // Le suivant part avec le jeton de renouvellement NEUF.
      await jetonValide(A, SALARIE_A, "microsoft", plusTard(59 + 61), {
        renouvellement: async (o) => {
          assert.equal(o.rafraichissement, "RENOUVELLEMENT-2");
          return jetons("ACCES-3", null);
        },
      });
      const { rows } = await racine.query(`SELECT jeton_acces FROM comptes_relies WHERE user_id = $1`, [SALARIE_A]);
      assert.equal(String(rows[0].jeton_acces).includes("ACCES-3"), false);
      // Microsoft n'a pas rendu de nouveau jeton de renouvellement : l'ancien est gardé.
      await jetonValide(A, SALARIE_A, "microsoft", plusTard(59 + 61 + 61), {
        renouvellement: async (o) => {
          assert.equal(o.rafraichissement, "RENOUVELLEMENT-2");
          return jetons("ACCES-4", "RENOUVELLEMENT-4");
        },
      });
    });

    await verifier("⚠️  deux renouvellements en même temps ne font qu'UN appel à Microsoft : le second attend, puis lit un jeton frais", async () => {
      let appels = 0;
      const lent = async () => {
        appels++;
        await new Promise((r) => setTimeout(r, 250));
        return jetons(`ACCES-CONCURRENT-${appels}`, "RENOUVELLEMENT-5");
      };
      const tard = plusTard(600);
      const [x, y] = await Promise.all([
        jetonValide(A, SALARIE_A, "microsoft", tard, { renouvellement: lent }),
        jetonValide(A, SALARIE_A, "microsoft", tard, { renouvellement: lent }),
      ]);
      assert.equal(appels, 1);
      assert.deepEqual([x.jeton, y.jeton], ["ACCES-CONCURRENT-1", "ACCES-CONCURRENT-1"]);
    });

    await verifier("⚠️  notre application refusée, ou Microsoft en panne : la liaison n'est PAS marquée rompue", async () => {
      for (const refus of [new RefusDeJeton("application", "invalid_client", [7000222]), new RefusDeJeton("passager", "http_503")]) {
        await assert.rejects(
          jetonValide(A, SALARIE_A, "microsoft", plusTard(2000), {
            renouvellement: async () => {
              throw refus;
            },
          }),
          (err: unknown) => err === refus,
        );
        assert.equal((await compteDe(A, SALARIE_A, "microsoft"))?.rompue, false, refus.code);
      }
      assert.equal(await liaisonsRompues(), 0);
    });

    await verifier("Microsoft refuse le renouvellement : la liaison est marquée rompue, et plus rien n'est tenté", async () => {
      await assert.rejects(
        jetonValide(A, SALARIE_A, "microsoft", plusTard(2000), {
          renouvellement: async () => {
            throw new RefusDeJeton("rompue", "invalid_grant", [700082]);
          },
        }),
        (err: unknown) => err instanceof LiaisonInutilisable && err.nature === "rompue",
      );
      const compte = await compteDe(A, SALARIE_A, "microsoft");
      assert.equal(compte?.rompue, true);
      assert.match(compte?.erreur ?? "", /Reliez de nouveau votre compte/);
      assert.equal(await liaisonsRompues(), 1);

      let appele = false;
      await assert.rejects(
        jetonValide(A, SALARIE_A, "microsoft", plusTard(2001), {
          renouvellement: async () => {
            appele = true;
            return jetons("X");
          },
        }),
        LiaisonInutilisable,
      );
      assert.equal(appele, false, "un jeton mort n'est pas retenté toutes les cinq minutes");
    });

    await verifier("relier de nouveau répare la liaison", async () => {
      const compte = await enregistrerCompte({ tenantId: A, userId: SALARIE_A, fournisseur: "microsoft", identite: identite(), jetons: jetons("ACCES-NEUF"), maintenant: T0 });
      assert.deepEqual([compte.rompue, compte.erreur], [false, null]);
      assert.equal((await jetonValide(A, SALARIE_A, "microsoft", T0)).jeton, "ACCES-NEUF");
      const { rows } = await racine.query(`SELECT count(*)::int AS n FROM comptes_relies WHERE user_id = $1`, [SALARIE_A]);
      assert.equal(rows[0].n, 1, "une seule ligne par personne et par fournisseur");
    });

    await verifier("l'approbation de l'administrateur est notée pour l'entreprise, et pour elle seule", async () => {
      assert.equal(await approbationDe(A), null);
      await noterApprobation(A, ANNUAIRE, ["agenda"]);
      await noterApprobation(A, null, ["agenda"]);
      assert.ok((await approbationDe(A))?.approuveLe);
      assert.deepEqual((await approbationDe(A))?.usages, ["agenda"]);
      assert.equal(await approbationDe(B), null);
    });

    await verifier("⚠️  l'approbation dit POUR QUOI : approuvé pour l'envoi d'e-mails ne vaut pas pour l'agenda, et les deux s'ajoutent", async () => {
      // Une entreprise où seul l'envoi est ouvert : son administrateur n'a approuvé que cela.
      await noterApprobation(B, ANNUAIRE, ["courrier"]);
      assert.deepEqual((await approbationDe(B))?.usages, ["courrier"]);
      process.env.MICROSOFT365_ESPACES = `${A},${B}`;
      assert.equal((await etatDuCompte({ tenantId: B, userId: DIRIGEANT_B }, "microsoft")).approuveLe, null, "l'écran de l'agenda ne dit pas « approuvé »");
      // Plus tard, il approuve aussi l'agenda : chez Microsoft, cela ne retire pas l'envoi.
      await noterApprobation(B, ANNUAIRE, ["agenda"]);
      assert.deepEqual((await approbationDe(B))?.usages, ["agenda", "courrier"]);
      assert.ok((await etatDuCompte({ tenantId: B, userId: DIRIGEANT_B }, "microsoft")).approuveLe);
      process.env.MICROSOFT365_ESPACES = A;
      // La suite du scénario tient à ce que B n'ait rien approuvé.
      await racine.query("DELETE FROM comptes_relies_approbations WHERE tenant_id = $1", [B]);
    });

    // ═══════════════════════════════ le miroir ══════════════════════════════
    console.log("   — le miroir d'agenda");

    const graph = fauxGraph({ jeton: "ACCES-NEUF" });
    const f = frappe({
      "CRM Task": [
        relance(1, "Rappeler Mme Martin", "2026-10-07 09:30:00"),
        relance(2, "Envoyer le devis", "2026-10-09 00:00:00"),
        relance(3, "La relance d'un collègue", "2026-10-08 00:00:00", `marie@${MARQUE_ESSAI}.example`),
      ],
      Task: [],
      Project: [],
      Employee: [],
      "Leave Application": [],
    });
    const moyens = (maintenant = T0): MoyensDePasse => ({
      distant: (jeton) => agendaOutlook(clientGraph(jeton, graph.transport)),
      lecteur: async () => f.lire,
      renouvellement: async () => {
        throw new Error("le jeton est encore valable : Microsoft ne devait pas être appelé");
      },
      maintenant,
    });
    const marques = () => [...graph.evenements.keys()].map((id) => graph.marqueDe(id)).sort();

    await verifier("sans compte relié, pas de miroir ; avec, il est à la personne", async () => {
      assert.equal(await activerMiroir(A, DIRIGEANT_A, "microsoft"), null);
      const m = await activerMiroir(A, SALARIE_A, "microsoft", ["relances", "conges"]);
      assert.deepEqual([m?.actif, m?.sources, m?.aJour], [true, ["relances", "conges"], 0]);
      assert.equal(await miroirDe(A, DIRIGEANT_A, "microsoft"), null);
      assert.equal(await miroirDe(B, SALARIE_A, "microsoft"), null);
    });

    await verifier("la première passe écrit les échéances de LA personne dans son calendrier, et le dit", async () => {
      const r = await passeDuMiroir(A, SALARIE_A, "microsoft", moyens());
      assert.equal(r.issue, "faite");
      assert.deepEqual([...graph.calendriers.values()], [{ name: "NØDE OS", canEdit: true }]);
      assert.deepEqual(marques(), [`relance-1@${SITE_A}`, `relance-2@${SITE_A}`], "pas la relance du collègue");
      const m = await miroirDe(A, SALARIE_A, "microsoft");
      assert.deepEqual([m?.aJour, m?.echecsDeSuite, m?.dernierDetail], [2, 0, "2 échéances à jour dans votre calendrier (2 ajoutées)."]);
      assert.ok(m?.dernierSuccesLe && m.dernierePasseLe);
      const { rows } = await racine.query(`SELECT uid, evenement, empreinte FROM agenda_miroir_elements WHERE tenant_id = $1 ORDER BY uid`, [A]);
      assert.equal(rows.length, 2);
      assert.ok(rows.every((l) => l.evenement && String(l.empreinte).length === 64));
    });

    await verifier("la passe suivante ne fait qu'un appel à Microsoft, et suit ce qui bouge dans NØDE OS", async () => {
      const avant = graph.journal.length;
      await passeDuMiroir(A, SALARIE_A, "microsoft", moyens());
      assert.equal(graph.journal.length - avant, 1, "le calendrier existe-t-il encore ? — et rien d'autre");

      f.tables["CRM Task"][0].due_date = "2026-10-08 14:00:00";
      f.tables["CRM Task"][1].status = "Done";
      f.tables["CRM Task"] = f.tables["CRM Task"].filter((l) => l.status !== "Done");
      const r = await passeDuMiroir(A, SALARIE_A, "microsoft", moyens());
      assert.equal(r.issue, "faite");
      if (r.issue === "faite") assert.deepEqual([r.bilan.crees, r.bilan.modifies, r.bilan.supprimes, r.bilan.aJour], [0, 1, 1, 1]);
      assert.deepEqual(marques(), [`relance-1@${SITE_A}`]);
    });

    await verifier("⚠️  une source que le Dirigeant ferme à la personne quitte son agenda à la passe suivante", async () => {
      await racine.query(`INSERT INTO user_page_access (tenant_id, user_id, base, slug) VALUES ($1, $2, 'crm', 'relances')`, [A, SALARIE_A]);
      await passeDuMiroir(A, SALARIE_A, "microsoft", moyens());
      assert.deepEqual(marques(), []);
      assert.equal((await miroirDe(A, SALARIE_A, "microsoft"))?.dernierDetail, "Aucune échéance à afficher pour l'instant (1 retirée).");
      await racine.query(`DELETE FROM user_page_access WHERE tenant_id = $1`, [A]);
      await passeDuMiroir(A, SALARIE_A, "microsoft", moyens());
      assert.deepEqual(marques(), [`relance-1@${SITE_A}`]);
    });

    await verifier("⚠️  Frappe en panne : la passe s'arrête AVANT de toucher à l'agenda — rien n'est effacé", async () => {
      f.etat.panne = true;
      const avant = graph.journal.length;
      const r = await passeDuMiroir(A, SALARIE_A, "microsoft", moyens());
      f.etat.panne = false;
      assert.equal(r.issue, "defaut");
      assert.deepEqual(marques(), [`relance-1@${SITE_A}`], "l'échéance est toujours dans l'agenda");
      assert.equal(graph.journal.length, avant, "Microsoft n'a même pas été appelé");
      const m = await miroirDe(A, SALARIE_A, "microsoft");
      assert.deepEqual([m?.actif, m?.echecsDeSuite, m?.aJour], [true, 1, 1]);
      assert.match(m?.dernierDetail ?? "", /n'a pas pu lire vos échéances/);
    });

    await verifier("une passe déjà en cours ne se double pas ; la suivante reprend la main", async () => {
      const m = await miroirDe(A, SALARIE_A, "microsoft");
      assert.equal(await prendreLaPasse(A, m!.compteId), true);
      assert.equal(await prendreLaPasse(A, m!.compteId), false);
      assert.deepEqual(await passeDuMiroir(A, SALARIE_A, "microsoft", moyens()), { issue: "ignoree" });
      // Un processus mort en route : la prise se périme d'elle-même.
      await racine.query(`UPDATE agenda_miroirs SET passe_debutee_le = now() - interval '11 minutes' WHERE compte_id = $1`, [m!.compteId]);
      assert.equal((await passeDuMiroir(A, SALARIE_A, "microsoft", moyens())).issue, "faite");
      assert.equal((await miroirDe(A, SALARIE_A, "microsoft"))?.echecsDeSuite, 0, "une passe réussie remet le compteur à zéro");
    });

    await verifier("la passe de fond trouve ce miroir par le rôle d'exploitation — et lui seul", async () => {
      assert.deepEqual(await miroirsARelever(), [{ tenantId: A, userId: SALARIE_A, fournisseur: "microsoft" }]);
    });

    await verifier("un espace refermé n'est plus relevé, et son écran ne propose plus rien", async () => {
      process.env.MICROSOFT365_ESPACES = B;
      assert.deepEqual(await passeDuMiroir(A, SALARIE_A, "microsoft", moyens()), { issue: "ignoree" });
      assert.equal((await etatDuCompte({ tenantId: A, userId: SALARIE_A }, "microsoft")).ouvert, false);
      process.env.MICROSOFT365_ESPACES = `${A},${B}`;
    });

    await verifier("l'écran reçoit le compte, la dernière passe et un lien d'approbation valable — jamais un jeton", async () => {
      const etat = await etatDuCompte({ tenantId: A, userId: SALARIE_A }, "microsoft", T0);
      assert.deepEqual([etat.ouvert, etat.agendaAccorde, etat.compte?.compte, etat.miroir?.aJour], [true, true, "paul.durand@atelier-essai.fr", 1]);
      assert.ok(etat.approuveLe);
      const lien = new URL(etat.lienDApprobation!);
      assert.equal(`${lien.origin}${lien.pathname}`, "https://node-os.fr/api/microsoft365/approbation");
      assert.equal(lireEtatDApprobation(lien.searchParams.get("e"), T0), A);
      assert.equal(/ACCES|RENOUVELLEMENT/.test(JSON.stringify(etat)), false);
      // Le collègue, lui, n'a rien relié.
      assert.deepEqual([(await etatDuCompte({ tenantId: A, userId: DIRIGEANT_A }, "microsoft")).compte, (await etatDuCompte({ tenantId: B, userId: DIRIGEANT_B }, "microsoft")).approuveLe], [null, null]);
    });

    await verifier("⚠️  la personne supprime le calendrier dans Outlook : le miroir s'arrête et le dit, il ne le recrée pas", async () => {
      graph.calendriers.clear();
      graph.evenements.clear();
      assert.deepEqual(await passeDuMiroir(A, SALARIE_A, "microsoft", moyens()), { issue: "a_la_personne" });
      const m = await miroirDe(A, SALARIE_A, "microsoft");
      assert.deepEqual([m?.actif, m?.arretMotif, m?.aJour], [false, AGENDAS.microsoft.motifs.calendrier, 0]);
      assert.equal(graph.calendriers.size, 0);
      const { rows } = await racine.query(`SELECT calendrier, (SELECT count(*)::int FROM agenda_miroir_elements e WHERE e.compte_id = m.compte_id) AS n FROM agenda_miroirs m WHERE user_id = $1`, [SALARIE_A]);
      assert.deepEqual(rows[0], { calendrier: null, n: 0 }, "ce qu'on croyait savoir du calendrier est oublié");
      assert.deepEqual(await miroirsARelever(), [], "arrêté : la passe de fond ne le relève plus");
      assert.deepEqual(await passeDuMiroir(A, SALARIE_A, "microsoft", moyens()), { issue: "ignoree" });
    });

    await verifier("rallumé par la personne, il recrée le calendrier et y remet ses échéances", async () => {
      await activerMiroir(A, SALARIE_A, "microsoft");
      assert.equal((await passeDuMiroir(A, SALARIE_A, "microsoft", moyens())).issue, "faite");
      assert.deepEqual(marques(), [`relance-1@${SITE_A}`]);
      assert.equal((await miroirDe(A, SALARIE_A, "microsoft"))?.arretMotif, null);
    });

    await verifier("⚠️  « ce compte n'a pas de boîte » arrête le miroir — il ne recrée pas tout à chaque passe", async () => {
      graph.forcer(SANS_BOITE);
      assert.deepEqual(await passeDuMiroir(A, SALARIE_A, "microsoft", moyens()), { issue: "a_la_personne" });
      assert.equal((await miroirDe(A, SALARIE_A, "microsoft"))?.arretMotif, AGENDAS.microsoft.motifs.boite);
      await activerMiroir(A, SALARIE_A, "microsoft");
      await passeDuMiroir(A, SALARIE_A, "microsoft", moyens());
    });

    await verifier("la liaison rompue pendant une passe : dit à la personne, sans rien effacer de son agenda", async () => {
      const present = graph.evenements.size;
      const r = await passeDuMiroir(A, SALARIE_A, "microsoft", {
        ...moyens(plusTard(600)),
        renouvellement: async () => {
          throw new RefusDeJeton("rompue", "invalid_grant", [50173]);
        },
      });
      assert.deepEqual(r, { issue: "a_la_personne" });
      assert.equal(graph.evenements.size, present);
      assert.match((await miroirDe(A, SALARIE_A, "microsoft"))?.dernierDetail ?? "", /Reliez de nouveau votre compte/);
      assert.deepEqual(await miroirsARelever(), [], "une liaison rompue n'est plus relevée");
    });

    await verifier("⚠️  relier un AUTRE compte Microsoft repart d'un calendrier neuf : rien de l'ancienne boîte n'est présenté à la nouvelle", async () => {
      await enregistrerCompte({ tenantId: A, userId: SALARIE_A, fournisseur: "microsoft", identite: identite("99999999-0fd7-4edd-877b-b2d1e561f193"), jetons: jetons("ACCES-NEUF"), maintenant: T0 });
      const { rows } = await racine.query(`SELECT calendrier, (SELECT count(*)::int FROM agenda_miroir_elements e WHERE e.compte_id = m.compte_id) AS n FROM agenda_miroirs m WHERE user_id = $1`, [SALARIE_A]);
      assert.deepEqual(rows[0], { calendrier: null, n: 0 });
      // Le même compte, lui, garde sa mémoire.
      await passeDuMiroir(A, SALARIE_A, "microsoft", moyens());
      await enregistrerCompte({ tenantId: A, userId: SALARIE_A, fournisseur: "microsoft", identite: identite("99999999-0fd7-4edd-877b-b2d1e561f193"), jetons: jetons("ACCES-NEUF"), maintenant: T0 });
      const apres = await racine.query(`SELECT calendrier FROM agenda_miroirs WHERE user_id = $1`, [SALARIE_A]);
      assert.ok(apres.rows[0].calendrier);
    });

    await verifier("une personne désactivée ne reçoit plus rien dans son agenda", async () => {
      await racine.query(`UPDATE users SET deactivated_at = now() WHERE id = $1`, [SALARIE_A]);
      assert.deepEqual(await passeDuMiroir(A, SALARIE_A, "microsoft", moyens()), { issue: "ignoree" });
      await racine.query(`UPDATE users SET deactivated_at = NULL WHERE id = $1`, [SALARIE_A]);
    });

    await verifier("arrêter retire de l'agenda ce que NØDE OS y a écrit, et garde le calendrier", async () => {
      await passeDuMiroir(A, SALARIE_A, "microsoft", moyens());
      assert.ok(graph.evenements.size > 0);
      graph.evenements.set("evt-perso", { id: "evt-perso", calendrier: [...graph.calendriers.keys()][0], corps: { subject: "Dentiste" } });
      await couperMiroir(A, SALARIE_A, "microsoft");
      assert.equal(await retirerLesEcheances(A, SALARIE_A, "microsoft", moyens()), true);
      assert.deepEqual([...graph.evenements.keys()], ["evt-perso"], "le rendez-vous de la personne reste");
      assert.equal(graph.calendriers.size, 1);
      assert.deepEqual(await passeDuMiroir(A, SALARIE_A, "microsoft", moyens()), { issue: "ignoree" });
    });

    await verifier("délier emporte les jetons et le miroir", async () => {
      // Le jeton de renouvellement est rendu à l'appelant, pour le faire révoquer chez qui le permet.
      assert.deepEqual(await delierCompte(A, SALARIE_A, "microsoft"), { rafraichissement: "RENOUVELLEMENT-1" });
      assert.equal(await delierCompte(A, SALARIE_A, "microsoft"), null);
      const { rows } = await racine.query(
        `SELECT (SELECT count(*)::int FROM comptes_relies WHERE tenant_id = $1) AS comptes,
                (SELECT count(*)::int FROM agenda_miroirs WHERE tenant_id = $1) AS miroirs,
                (SELECT count(*)::int FROM agenda_miroir_elements WHERE tenant_id = $1) AS elements`,
        [A],
      );
      assert.deepEqual(rows[0], { comptes: 0, miroirs: 0, elements: 0 });
      assert.equal(await retirerLesEcheances(A, SALARIE_A, "microsoft", moyens()), true, "plus rien à retirer n'est pas un échec");
    });

    // ═══════════════════ Google Agenda, pour la même personne ════════════════
    console.log("   — Google Agenda, à côté d'Outlook");

    const google = fauxGoogle({ jeton: "ACCES-GOOGLE" });
    const PORTEES_GOOGLE = ["openid", "https://www.googleapis.com/auth/userinfo.email", PORTEE_AGENDA];
    // Un compte Google personnel n'a pas d'annuaire.
    const IDENTITE_GOOGLE = { compte: "paul.durand@gmail.com", nom: "Paul Durand", identifiant: "108204268033311374519", annuaire: "" };
    const jetonsGoogle = (): Jetons => ({ acces: "ACCES-GOOGLE", rafraichissement: "RENOUVELLEMENT-GOOGLE", dureeSecondes: 3600, portees: PORTEES_GOOGLE });
    const moyensGoogle = (maintenant = T0): MoyensDePasse => ({
      distant: (jeton) => agendaGoogle(clientGoogle(jeton, google.transport)),
      lecteur: async () => f.lire,
      renouvellement: async () => {
        throw new Error("le jeton est encore valable : Google ne devait pas être appelé");
      },
      maintenant,
    });

    await verifier("la même personne relie ses DEUX comptes : chacun a sa ligne, ses jetons, son miroir", async () => {
      await enregistrerCompte({ tenantId: A, userId: SALARIE_A, fournisseur: "microsoft", identite: identite(), jetons: jetons("ACCES-NEUF"), maintenant: T0 });
      await enregistrerCompte({
        tenantId: A,
        userId: SALARIE_A,
        fournisseur: "google",
        identite: IDENTITE_GOOGLE,
        jetons: jetonsGoogle(),
        maintenant: T0,
      });
      assert.equal((await compteDe(A, SALARIE_A, "google"))?.compte, "paul.durand@gmail.com");
      assert.equal((await compteDe(A, SALARIE_A, "microsoft"))?.compte, "paul.durand@atelier-essai.fr");
      assert.equal((await jetonValide(A, SALARIE_A, "google", T0)).jeton, "ACCES-GOOGLE");
      assert.equal((await jetonValide(A, SALARIE_A, "microsoft", T0)).jeton, "ACCES-NEUF");

      await activerMiroir(A, SALARIE_A, "microsoft", ["relances"]);
      await activerMiroir(A, SALARIE_A, "google", ["relances"]);
      assert.notEqual((await miroirDe(A, SALARIE_A, "google"))?.compteId, (await miroirDe(A, SALARIE_A, "microsoft"))?.compteId);
      assert.deepEqual(
        (await miroirsARelever()).map((m) => m.fournisseur).sort(),
        ["google", "microsoft"],
        "la passe de fond relève les deux, chacun chez son fournisseur",
      );
    });

    await verifier("⚠️  un état de liaison ne vaut que chez SON fournisseur", async () => {
      const o = await ouvrirLiaison({ fournisseur: "google", tenantId: A, userId: SALARIE_A, site: SITE_A, portees: PORTEES_GOOGLE });
      assert.match(o.etat, /^gagenda\./);
      assert.deepEqual(await consommerLiaison("microsoft", o.etat, o.temoin), { ok: false, refus: "inconnu" }, "présenté au retour de Microsoft");
      assert.equal((await consommerLiaison("google", o.etat, o.temoin)).ok, true);
      // Ouvrir une liaison Google ne périme pas une liaison Microsoft en cours.
      const ms = await ouvrirLiaison({ fournisseur: "microsoft", tenantId: A, userId: SALARIE_A, site: SITE_A, portees: PORTEES });
      await ouvrirLiaison({ fournisseur: "google", tenantId: A, userId: SALARIE_A, site: SITE_A, portees: PORTEES_GOOGLE });
      assert.equal((await consommerLiaison("microsoft", ms.etat, ms.temoin)).ok, true);
    });

    await verifier("les échéances s'écrivent dans Google Agenda sans toucher à Outlook, et chacun le dit pour soi", async () => {
      const avantOutlook = graph.journal.length;
      const r = await passeDuMiroir(A, SALARIE_A, "google", moyensGoogle());
      assert.equal(r.issue, "faite");
      assert.deepEqual(google.marques(), [`relance-1@${SITE_A}`]);
      assert.equal(graph.journal.length, avantOutlook, "la passe de Google n'appelle pas Microsoft");
      assert.equal((await miroirDe(A, SALARIE_A, "google"))?.dernierDetail, "1 échéance à jour dans votre calendrier (1 ajoutée).");
      assert.equal((await miroirDe(A, SALARIE_A, "microsoft"))?.dernierePasseLe ?? null, null, "Outlook n'a pas encore été relevé depuis sa remise en service");
      const etat = await etatDuCompte({ tenantId: A, userId: SALARIE_A }, "google", T0);
      assert.deepEqual([etat.ouvert, etat.agendaAccorde, etat.compte?.compte, etat.lienDApprobation, etat.approuveLe], [true, true, "paul.durand@gmail.com", null, null]);
    });

    await verifier("les cases « ce qui s'y affiche » valent pour les DEUX agendas de la personne — et pour eux seuls", async () => {
      // Sa Dirigeante a relié le sien, avec d'autres cases : elles ne doivent pas bouger.
      await enregistrerCompte({
        tenantId: A,
        userId: DIRIGEANT_A,
        fournisseur: "microsoft",
        identite: identite("9d2a7c1e-3b44-4f0a-8c55-0a1b2c3d4e5f"),
        jetons: jetons("ACCES-DIRIGEANTE", "RENOUVELLEMENT-DIRIGEANTE"),
        maintenant: T0,
      });
      await activerMiroir(A, DIRIGEANT_A, "microsoft", ["taches"]);

      await reglerSourcesDuMiroir(A, SALARIE_A, ["conges"]);
      assert.deepEqual((await miroirDe(A, SALARIE_A, "google"))?.sources, ["conges"]);
      assert.deepEqual((await miroirDe(A, SALARIE_A, "microsoft"))?.sources, ["conges"]);
      assert.deepEqual((await miroirDe(A, DIRIGEANT_A, "microsoft"))?.sources, ["taches"], "les cases d'un salarié ne règlent pas l'agenda de sa Dirigeante");
      await delierCompte(A, DIRIGEANT_A, "microsoft");
      await passeDuMiroir(A, SALARIE_A, "google", moyensGoogle());
      assert.deepEqual(google.marques(), [], "plus de relance dans Google Agenda");
      await reglerSourcesDuMiroir(A, SALARIE_A, ["relances"]);
      await passeDuMiroir(A, SALARIE_A, "google", moyensGoogle());
    });

    await verifier("⚠️  « l'API n'est pas activée chez nous » n'arrête PAS le miroir de la personne : c'est notre réglage", async () => {
      google.forcer(API_NON_ACTIVEE);
      assert.deepEqual(await passeDuMiroir(A, SALARIE_A, "google", moyensGoogle()), { issue: "defaut" });
      const m = await miroirDe(A, SALARIE_A, "google");
      assert.deepEqual([m?.actif, m?.arretMotif], [true, null]);
      assert.match(m?.dernierDetail ?? "", /Google a refusé une écriture de NØDE OS/);
    });

    await verifier("un espace où Google n'est pas ouvert n'est pas relevé chez Google — Microsoft, lui, continue", async () => {
      process.env.GOOGLE_AGENDA_ESPACES = "";
      assert.deepEqual(await passeDuMiroir(A, SALARIE_A, "google", moyensGoogle()), { issue: "ignoree" });
      assert.equal((await etatDuCompte({ tenantId: A, userId: SALARIE_A }, "google")).ouvert, false);
      assert.equal((await passeDuMiroir(A, SALARIE_A, "microsoft", moyens())).issue, "faite");
      process.env.GOOGLE_AGENDA_ESPACES = A;
    });

    await verifier("⚠️  relier de nouveau l'un des deux comptes ne touche ni au compte, ni au miroir de l'autre", async () => {
      await passeDuMiroir(A, SALARIE_A, "google", moyensGoogle());
      const miroir = async (fournisseur: "microsoft" | "google") =>
        (
          await racine.query(
            `SELECT m.calendrier, m.actif,
                    (SELECT count(*)::int FROM agenda_miroir_elements e WHERE e.compte_id = m.compte_id) AS lignes
               FROM agenda_miroirs m JOIN comptes_relies c ON c.id = m.compte_id
              WHERE m.user_id = $1 AND c.fournisseur = $2`,
            [SALARIE_A, fournisseur],
          )
        ).rows[0];
      const avant = { microsoft: await miroir("microsoft"), google: await miroir("google") };
      for (const m of [avant.microsoft, avant.google]) {
        assert.ok(m.calendrier && m.lignes > 0, "chacun a son calendrier et ses échéances");
      }

      // La même personne refait la liaison (autre navigateur, jeton perdu) : même compte.
      // Rien ne doit repartir de zéro — ni chez celui qu'elle relie, ni chez l'autre :
      // un miroir remis à zéro réécrit tout, et l'agenda se remplit de doublons.
      await enregistrerCompte({ tenantId: A, userId: SALARIE_A, fournisseur: "google", identite: IDENTITE_GOOGLE, jetons: jetonsGoogle(), maintenant: T0 });
      assert.deepEqual({ microsoft: await miroir("microsoft"), google: await miroir("google") }, avant, "après avoir relié Google de nouveau");
      await enregistrerCompte({ tenantId: A, userId: SALARIE_A, fournisseur: "microsoft", identite: identite(), jetons: jetons("ACCES-NEUF"), maintenant: T0 });
      assert.deepEqual({ microsoft: await miroir("microsoft"), google: await miroir("google") }, avant, "après avoir relié Microsoft de nouveau");
    });

    await verifier("⚠️  arrêter chez Google supprime l'agenda — SAUF si la personne y a écrit", async () => {
      await passeDuMiroir(A, SALARIE_A, "google", moyensGoogle());
      const agenda = [...google.calendriers.keys()][0];
      google.evenements.set(`${agenda} perso`, { id: "perso", calendrier: agenda, corps: { summary: "Dentiste" }, annule: false });
      await couperMiroir(A, SALARIE_A, "google");
      assert.equal((await miroirDe(A, SALARIE_A, "google"))?.actif, false);
      assert.equal((await miroirDe(A, SALARIE_A, "microsoft"))?.actif, true, "arrêter Google Agenda n'arrête pas Outlook");
      assert.equal(await retirerLesEcheances(A, SALARIE_A, "google", moyensGoogle()), true);
      assert.deepEqual(google.marques(), ["(sans marque)"], "nos échéances sont parties, son rendez-vous reste");
      assert.equal(google.calendriers.size, 1, "son agenda n'est pas supprimé : elle y a écrit");

      // Sans rien d'elle dedans, l'agenda part : Google ne nous laisserait pas le retrouver.
      google.evenements.clear();
      await activerMiroir(A, SALARIE_A, "google");
      await passeDuMiroir(A, SALARIE_A, "google", moyensGoogle());
      await couperMiroir(A, SALARIE_A, "google");
      assert.equal(await retirerLesEcheances(A, SALARIE_A, "google", moyensGoogle()), true);
      assert.equal(google.calendriers.size, 0);
      const { rows } = await racine.query(
        `SELECT m.calendrier FROM agenda_miroirs m JOIN comptes_relies c ON c.id = m.compte_id WHERE m.user_id = $1 AND c.fournisseur = 'google'`,
        [SALARIE_A],
      );
      assert.equal(rows[0].calendrier, null, "le miroir a oublié l'agenda qu'il vient de supprimer");
    });

    await verifier("⚠️  Google ne rend PAS de nouveau jeton de renouvellement : l'ancien est gardé, et resservi", async () => {
      // Microsoft remplace le jeton de renouvellement à chaque usage ; Google garde
      // le même. Écraser l'ancien par « rien » couperait la liaison au bout d'une heure.
      const presentes: string[] = [];
      const sansNouveau = async (d: { rafraichissement: string }): Promise<Jetons> => {
        presentes.push(d.rafraichissement);
        return { acces: `ACCES-GOOGLE-${presentes.length + 1}`, rafraichissement: null, dureeSecondes: 3600, portees: [] };
      };
      assert.equal((await jetonValide(A, SALARIE_A, "google", T0, { forcer: true, renouvellement: sansNouveau })).jeton, "ACCES-GOOGLE-2");
      const second = await jetonValide(A, SALARIE_A, "google", T0, { forcer: true, renouvellement: sansNouveau });
      assert.equal(second.jeton, "ACCES-GOOGLE-3");
      assert.deepEqual(presentes, ["RENOUVELLEMENT-GOOGLE", "RENOUVELLEMENT-GOOGLE"]);
      assert.deepEqual(second.portees, PORTEES_GOOGLE, "une réponse sans portées ne fait pas oublier celles qui ont été accordées");
    });

    await verifier("⚠️  Google ne reconnaît plus la liaison : elle seule est marquée rompue — celle de Microsoft tient", async () => {
      await assert.rejects(
        jetonValide(A, SALARIE_A, "google", T0, {
          forcer: true,
          renouvellement: async () => {
            throw new RefusDeJeton("rompue", "invalid_grant");
          },
        }),
        (err: unknown) => err instanceof LiaisonInutilisable && err.nature === "rompue" && /Google/.test(err.message) && !/Microsoft/.test(err.message),
      );
      assert.equal((await compteDe(A, SALARIE_A, "google"))?.rompue, true);
      assert.equal((await compteDe(A, SALARIE_A, "microsoft"))?.rompue, false, "le compte Microsoft n'a rien à voir avec ce refus");
      assert.equal((await jetonValide(A, SALARIE_A, "microsoft", T0)).jeton, "ACCES-NEUF", "et son jeton sert toujours");
    });

    await verifier("délier Google rend de quoi le faire révoquer, et laisse Microsoft intact", async () => {
      assert.deepEqual(await delierCompte(A, SALARIE_A, "google"), { rafraichissement: "RENOUVELLEMENT-GOOGLE" });
      assert.equal(await compteDe(A, SALARIE_A, "google"), null);
      await assert.rejects(
        jetonValide(A, SALARIE_A, "google", T0),
        (err: unknown) => err instanceof LiaisonInutilisable && err.nature === "absente" && /Google/.test(err.message) && !/Microsoft/.test(err.message),
        "le refus nomme le compte qui manque, pas l'autre",
      );
      assert.equal(await miroirDe(A, SALARIE_A, "google"), null);
      assert.equal((await compteDe(A, SALARIE_A, "microsoft"))?.compte, "paul.durand@atelier-essai.fr");
      assert.ok(await miroirDe(A, SALARIE_A, "microsoft"));
      assert.ok(await delierCompte(A, SALARIE_A, "microsoft"));
    });

    // De quoi vérifier, au ménage, que tout part avec l'entreprise.
    await enregistrerCompte({ tenantId: A, userId: SALARIE_A, fournisseur: "microsoft", identite: identite(), jetons: jetons("ACCES-NEUF"), maintenant: T0 });
    await activerMiroir(A, SALARIE_A, "microsoft");
    await passeDuMiroir(A, SALARIE_A, "microsoft", moyens());
    await ouvrirLiaison({ fournisseur: "microsoft", tenantId: A, userId: DIRIGEANT_A, site: SITE_A, portees: PORTEES });
  } finally {
    // ═══════════════════════════════ le ménage ══════════════════════════════
    await retirer();
    const { rows } = await racine.query(
      `SELECT (SELECT count(*)::int FROM comptes_relies              WHERE tenant_id = ANY($1::uuid[])) AS comptes,
              (SELECT count(*)::int FROM comptes_relies_etats        WHERE tenant_id = ANY($1::uuid[])) AS etats,
              (SELECT count(*)::int FROM comptes_relies_approbations WHERE tenant_id = ANY($1::uuid[])) AS approbations,
              (SELECT count(*)::int FROM agenda_miroirs              WHERE tenant_id = ANY($1::uuid[])) AS miroirs,
              (SELECT count(*)::int FROM agenda_miroir_elements      WHERE tenant_id = ANY($1::uuid[])) AS elements`,
      [[A, B]],
    );
    await racine.end();
    await exploitation.end();
    assert.deepEqual(rows[0], { comptes: 0, etats: 0, approbations: 0, miroirs: 0, elements: 0 }, "tout part avec l'entreprise");
    console.log("   ✔ une entreprise supprimée emporte tout : comptes, jetons, consentements, approbation, miroirs");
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
