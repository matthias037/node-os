import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Ce que Google relit pour valider l'application « Node OS ».
 *
 * ── Pourquoi ces tests ──────────────────────────────────────────────────────
 *
 * Tant que Google n'a pas validé l'application, relier un agenda ou un carnet
 * affiche « Google n'a pas validé cette application ». Sa validation repose
 * sur trois choses qui vivent dans ce dépôt, et qu'un changement anodin peut
 * défaire sans que rien ne casse à l'écran :
 *
 *   • la balise de propriété sur la page d'accueil (épinglée dans
 *     `vitrine.test.mts`) ;
 *   • la politique de confidentialité, qui doit dire ce que nous faisons des
 *     données de Google, fonction par fonction, et s'engager sur ses règles ;
 *   • la liste des autorisations que le code demande, qui doit être celle
 *     déclarée chez Google (console → Accès aux données). Une autorisation de
 *     plus dans le code, et l'écran d'avertissement revient pour tout le monde.
 *
 * Procédure et état : `ops/VALIDATION-GOOGLE.md`.
 */

const SRC = path.resolve(import.meta.dirname, "..", "src");

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((nom) => {
    const chemin = path.join(dossier, nom);
    if (statSync(chemin).isDirectory()) return fichiers(chemin);
    return /\.(ts|tsx)$/.test(nom) ? [chemin] : [];
  });
}

/** Chaque autorisation Google demandée quelque part dans le code. */
const demandees = new Set(
  fichiers(SRC).flatMap((f) => readFileSync(f, "utf8").match(/https:\/\/www\.googleapis\.com\/auth\/[a-z._]+/g) ?? []),
);

/**
 * Ce que chacune est chez Google (relevé dans sa console le 11/10/2026), et les
 * mots par lesquels la politique de confidentialité doit la décrire.
 */
const CONNUES: Record<string, { classe: "libre" | "sensible" | "restreinte"; declaree: boolean; dite: RegExp }> = {
  // La connexion elle-même : `email`, sous le nom long que Google lui donne
  // quand il rend la liste de ce qui a été accordé (le témoin du banc de
  // dessin la cite ainsi).
  "https://www.googleapis.com/auth/userinfo.email": {
    classe: "libre",
    declaree: true,
    dite: /votre adresse et votre nom pour vous\s+connecter/,
  },
  "https://www.googleapis.com/auth/calendar.app.created": {
    classe: "libre",
    declaree: true,
    dite: /les seuls agendas et fichiers que\s+NØDE OS crée lui-même/,
  },
  "https://www.googleapis.com/auth/drive.file": {
    classe: "libre",
    declaree: true,
    dite: /les seuls agendas et fichiers que\s+NØDE OS crée lui-même/,
  },
  "https://www.googleapis.com/auth/calendar.events.readonly": {
    classe: "sensible",
    declaree: true,
    dite: /vos rendez-vous d&apos;aujourd&apos;hui et de demain/,
  },
  "https://www.googleapis.com/auth/contacts.readonly": {
    classe: "sensible",
    declaree: true,
    dite: /votre carnet de contacts/,
  },
  // « Restreinte » : sa validation exige un audit de sécurité annuel payant.
  // Volontairement NON déclarée chez Google (décision de Matthias, 11/10/2026) :
  // la lecture des dossiers reste fermée par défaut, et garde l'avertissement.
  "https://www.googleapis.com/auth/drive.readonly": {
    classe: "restreinte",
    declaree: false,
    dite: /la lecture des dossiers que\s+vous cochez pour votre assistant/,
  },
};

describe("les autorisations demandées à Google", () => {
  test("le code ne demande que des autorisations connues de cette liste", () => {
    // Une autorisation de plus doit d'abord être décrite dans la politique de
    // confidentialité et déclarée chez Google — sinon l'écran « Google n'a pas
    // validé cette application » revient pour tous ceux qui la rencontrent.
    assert.deepEqual([...demandees].sort(), Object.keys(CONNUES).sort());
  });

  test("une seule est « restreinte », et elle n'est pas déclarée", () => {
    const restreintes = Object.entries(CONNUES).filter(([, a]) => a.classe === "restreinte");
    assert.deepEqual(
      restreintes.map(([nom]) => nom),
      ["https://www.googleapis.com/auth/drive.readonly"],
    );
    assert.ok(restreintes.every(([, a]) => !a.declaree));
    // Tout le reste est déclaré : c'est ce que Google valide.
    assert.ok(Object.values(CONNUES).filter((a) => a.classe !== "restreinte").every((a) => a.declaree));
  });
});

describe("la politique de confidentialité, telle que Google la relit", () => {
  const politique = readFileSync(path.join(SRC, "app/(legal)/politique-confidentialite/page.tsx"), "utf8");
  const section = /<Section titre="Les données reçues de Google">([\s\S]*?)<\/Section>/.exec(politique)?.[1] ?? "";

  test("elle a sa section sur les données reçues de Google", () => {
    assert.ok(section.length > 0, "la section « Les données reçues de Google » a disparu");
  });

  test("chaque autorisation demandée y est dite avec ses mots", () => {
    for (const [nom, a] of Object.entries(CONNUES)) assert.match(section, a.dite, nom);
  });

  test("elle dit ce qui est gardé, et pour combien de temps", () => {
    assert.match(section, /Vos rendez-vous sont affichés sans être conservés/);
    assert.match(section, /vingt-quatre heures au plus/);
    assert.match(section, /Délier votre\s+compte[\s\S]*efface l&apos;autorisation/);
  });

  test("elle dit ce qui ne sera jamais fait de ces données", () => {
    assert.match(section, /ni vendues, ni cédées, ni utilisées pour de la publicité/);
    assert.match(section, /ni\s+pour entraîner un modèle d&apos;intelligence artificielle/);
    assert.match(section, /personne chez\s+NØDE ne les lit, sauf/);
  });

  test("elle porte l'engagement que Google demande, avec le nom de ses règles", () => {
    assert.match(section, /Google API Services User\s+Data Policy/);
    assert.match(section, /Limited\s+Use requirements/);
    assert.match(section, /respectent les règles de\s+Google/);
  });

  test("ce qu'elle dit des rendez-vous et du carnet tient dans le code", () => {
    // « Sans être conservés » : la table des demandes ne porte ni intitulé, ni
    // horaire — rien de ce que Google renvoie.
    const migration = readFileSync(path.join(SRC, "..", "migrations/066_rendezvous_lus.up.sql"), "utf8");
    const table = /CREATE TABLE[^(]*rendezvous_lectures\s*\(([\s\S]*?)\n\);/.exec(migration)?.[1] ?? "";
    assert.ok(table.length > 0, "table des demandes de rendez-vous introuvable");
    for (const interdit of ["titre", "intitule", "debut", "fin ", "lieu", "participants"]) {
      assert.ok(!new RegExp(`^\\s*${interdit}`, "m").test(table), `« ${interdit} » serait gardé`);
    }
  });
});
