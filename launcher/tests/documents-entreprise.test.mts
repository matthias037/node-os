import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { LectureImpossible } from "@/lib/dossiers/lecture";
import { lireDocument, type LecteursPayants } from "@/lib/documents-entreprise/lecture";
import {
  DOCUMENTS_MAX,
  LECTURE_INTERROMPUE_MS,
  PAGES_OCR_PAR_MOIS,
  PAGES_PAR_APPEL,
  PAGES_PAR_FICHIER_MAX,
  PASSAGE_CIBLE,
  TAILLE_MAX,
  decouperEnPassages,
  etatAffiche,
  moisDe,
  natureDuDocument,
  nomPropre,
  refusDeFormat,
  sansAccents,
  tiersParDefaut,
} from "@/lib/documents-entreprise/regles";
import type { DepotDesDocuments, DocumentEntreprise, VolumeDesOriginaux } from "@/lib/documents-entreprise/depot";
import {
  RefusDeDocument,
  deposer,
  etatDesDocuments,
  marquerTiers,
  original,
  retirer,
  type Lecteur,
  type MoyensDesDocuments,
} from "@/lib/documents-entreprise/service";

/**
 * Les Documents d'entreprise, lot 1 : le dépôt, la lecture, le quota
 * (`docs/documents-entreprise.md`).
 */

const racine = path.resolve(import.meta.dirname, "..");
const TENANT = "11111111-1111-4111-8111-111111111111";
const DIRIGEANT: Lecteur = { tenantId: TENANT, userId: "22222222-2222-4222-8222-222222222222", plan: "pro_business", isManager: true };
const SALARIE: Lecteur = { ...DIRIGEANT, userId: "33333333-3333-4333-8333-333333333333", isManager: false };

/** Un PDF minimal dont la structure annonce `pages` pages. */
const pdf = (pages: number, marque = "") =>
  Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Type /Pages /Kids [] /Count ${pages} >>\nendobj\n%${marque}\n%%EOF`);

// ── Des moyens en mémoire ────────────────────────────────────────────────────

function moyensEnMemoire(o: { ouvert?: boolean; frein?: boolean; panne?: boolean; pagesDejaLues?: number } = {}) {
  const documents = new Map<string, DocumentEntreprise & { empreinte: string; passages: unknown[] }>();
  const fichiers = new Map<string, Buffer>();
  const ocrMois = new Map<string, number>();
  if (o.pagesDejaLues) ocrMois.set(moisDe(new Date("2026-10-20T08:00:00Z")), o.pagesDejaLues);
  const travaux: (() => Promise<void>)[] = [];
  const depenses: number[] = [];
  const appelsOcr: number[][] = [];
  let horloge = new Date("2026-10-20T08:00:00Z");

  const depot: DepotDesDocuments = {
    lister: async () => [...documents.values()],
    un: async (_t, id) => documents.get(id) ?? null,
    compter: async () => documents.size,
    parEmpreinte: async (_t, e) => {
      const d = [...documents.values()].find((x) => x.empreinte === e);
      return d ? { id: d.id, nom: d.nom } : null;
    },
    parNom: async (_t, nom) => [...documents.values()].filter((d) => d.nom.toLowerCase() === nom.toLowerCase()).map((d) => d.id),
    pagesDuMois: async (_t, mois) => ocrMois.get(mois) ?? 0,
    ajouterPagesDuMois: async (_t, mois, pages) => void ocrMois.set(mois, (ocrMois.get(mois) ?? 0) + pages),
    creer: async (_t, d) => {
      documents.set(d.id, {
        ...d, etat: "en_lecture", motif: null, pagesLues: 0, caracteres: 0, deposePar: "Dirigeant",
        deposeLe: horloge, majLe: horloge, passages: [],
      });
    },
    terminer: async (_t, id, r) => {
      const d = documents.get(id);
      if (!d || d.etat !== "en_lecture") return false;
      Object.assign(d, { etat: "lu", motif: r.motif, pages: r.pages ?? d.pages, pagesLues: r.pagesLues, passages: [...r.passages] });
      d.caracteres = r.passages.reduce((n, p) => n + p.texte.length, 0);
      return true;
    },
    echouer: async (_t, id, motif) => {
      const d = documents.get(id);
      if (d) Object.assign(d, { etat: "illisible", motif });
    },
    supprimer: async (_t, id) => {
      const d = documents.get(id);
      documents.delete(id);
      return d?.chemin ?? null;
    },
    marquerTiers: async (_t, id, tiers) => {
      const d = documents.get(id);
      if (d) d.tiers = tiers;
      return Boolean(d);
    },
  };
  const volume: VolumeDesOriginaux = {
    ecrire: async (c, b) => void fichiers.set(c, b),
    lire: async (c) => {
      const b = fichiers.get(c);
      if (!b) throw new Error("absent");
      return b;
    },
    effacer: async (c) => void fichiers.delete(c),
  };
  const lecteurs: LecteursPayants = {
    pagesPdf: async (_o, _n, pages) => {
      appelsOcr.push([...pages]);
      if (o.panne) throw new LectureImpossible("service", "Le service de lecture est saturé.");
      return { pages: pages.map((p) => ({ numero: p + 1, texte: `Page ${p + 1}. Le délai de rétractation est de 14 jours.` })), pagesTraitees: pages.length };
    },
    image: async () => ({ texte: "TARIF 2026 — Vis inox : 0,10 €", pages: 1 }),
  };
  const moyens: MoyensDesDocuments = {
    depot,
    volume,
    lecteurs,
    ouvertA: () => o.ouvert ?? true,
    frein: async () => o.frein ?? true,
    compter: (_t, _u, pages) => void depenses.push(pages),
    ensuite: (t) => void travaux.push(t),
    maintenant: () => horloge,
  };
  return {
    moyens, documents, fichiers, ocrMois, depenses, appelsOcr,
    /** Fait ce qui devait se faire après la réponse. */
    async apres() {
      while (travaux.length) await travaux.shift()!();
    },
    avancer(ms: number) {
      horloge = new Date(horloge.getTime() + ms);
    },
  };
}

const refus = (motif: RegExp, status?: number) => (e: unknown) =>
  e instanceof RefusDeDocument && motif.test(e.message) && (status === undefined || e.status === status);

// ── Les règles ───────────────────────────────────────────────────────────────

describe("documents d'entreprise — les règles", () => {
  test("les formats déposables, et ce qu'on dit des autres", () => {
    assert.equal(natureDuDocument("CGV 2026.PDF"), "pdf");
    assert.equal(natureDuDocument("tarifs.xlsx"), "tableur");
    assert.equal(natureDuDocument("photo.jpeg"), "image");
    assert.equal(natureDuDocument("archive.zip"), null);
    assert.equal(natureDuDocument(".pdf"), null);
    assert.match(refusDeFormat("vieux.doc"), /enregistrez-le en \.docx ou en PDF/);
    assert.match(refusDeFormat("x.zip"), /Formats acceptés : PDF/);
  });

  test("un nom propre : sans chemin ni guillemets, et l'extension survit à la coupe", () => {
    assert.equal(nomPropre("../../etc/«passwd».txt"), ".. .. etc passwd .txt");
    const long = nomPropre(`${"a".repeat(300)}.pdf`);
    assert.equal(long.length, 200);
    assert.ok(long.endsWith(".pdf"));
    assert.equal(nomPropre(""), "document");
  });

  test("sans accents : « Délai » et « delai » se rejoignent", () => {
    assert.equal(sansAccents("Délai de RÉTRACTATION, ça"), "delai de retractation, ca");
  });

  test("le mois du compteur", () => {
    assert.equal(moisDe(new Date("2026-10-31T23:59:59Z")), "2026-10-01");
    assert.equal(moisDe(new Date("2026-01-01T00:00:00Z")), "2026-01-01");
  });

  test("les passages : bornés, page par page, et tout le texte s'y retrouve", () => {
    const phrase = (i: number) => `Article ${i}. Le client dispose d'un délai de quatorze jours pour se rétracter.`;
    const page1 = Array.from({ length: 60 }, (_, i) => phrase(i)).join(" ");
    const passages = decouperEnPassages([
      { page: 1, texte: page1 },
      { page: 2, texte: "Court." },
      { page: 3, texte: "   " },
    ]);
    assert.ok(passages.length > 2);
    assert.ok(passages.every((p) => p.texte.length <= PASSAGE_CIBLE && p.texte.length > 0));
    assert.deepEqual(passages.map((p) => p.rang), passages.map((_, i) => i));
    // Un passage ne chevauche pas deux pages ; une page vide n'en donne aucun.
    assert.equal(passages.at(-1)?.page, 2);
    assert.equal(passages.at(-1)?.texte, "Court.");
    assert.ok(!passages.some((p) => p.page === 3));
    // Chaque article se lit entier dans au moins un passage.
    for (let i = 0; i < 60; i++) assert.ok(passages.some((p) => p.texte.includes(phrase(i))), `article ${i}`);
  });

  test("un texte sans espace se coupe quand même, sans boucler", () => {
    const passages = decouperEnPassages([{ page: null, texte: "x".repeat(5000) }]);
    assert.ok(passages.length >= 4);
    assert.ok(passages.every((p) => p.texte.length <= PASSAGE_CIBLE));
  });

  test("une lecture commencée il y a plus de trente minutes est dite interrompue", () => {
    const debut = new Date("2026-10-20T08:00:00Z");
    assert.equal(etatAffiche("en_lecture", null, debut, new Date(debut.getTime() + 60_000)).etat, "en_lecture");
    const tard = etatAffiche("en_lecture", null, debut, new Date(debut.getTime() + LECTURE_INTERROMPUE_MS + 1));
    assert.equal(tard.etat, "illisible");
    assert.match(tard.motif ?? "", /interrompue/);
    assert.equal(etatAffiche("lu", null, debut, new Date(debut.getTime() + 10 * LECTURE_INTERROMPUE_MS)).etat, "lu");
  });
});

// ── La lecture ───────────────────────────────────────────────────────────────

describe("documents d'entreprise — la lecture d'un document entier", () => {
  const lecteurs = (appels: number[][], total = Infinity): LecteursPayants => ({
    pagesPdf: async (_o, _n, pages) => {
      appels.push([...pages]);
      const lues = pages.filter((p) => p < total);
      return { pages: lues.map((p) => ({ numero: p + 1, texte: `texte ${p + 1}` })), pagesTraitees: lues.length };
    },
    image: async () => ({ texte: "écrit sur la photo", pages: 1 }),
  });

  test("un PDF : par tranches, chaque page avec son numéro", async () => {
    const appels: number[][] = [];
    const lu = await lireDocument({ nom: "a.pdf", nature: "pdf", octets: pdf(60) }, lecteurs(appels));
    assert.deepEqual(appels.map((a) => a.length), [PAGES_PAR_APPEL, PAGES_PAR_APPEL, 10]);
    assert.equal(lu.pages.length, 60);
    assert.deepEqual(lu.pages[59], { page: 60, texte: "texte 60" });
    assert.equal(lu.pagesPayees, 60);
    assert.equal(lu.note, null);
  });

  test("au-delà de 400 pages : les 400 premières, et la note le dit", async () => {
    const appels: number[][] = [];
    const lu = await lireDocument({ nom: "a.pdf", nature: "pdf", octets: pdf(520) }, lecteurs(appels));
    assert.equal(lu.pagesPayees, PAGES_PAR_FICHIER_MAX);
    assert.equal(lu.note, `Seules les pages 1 à ${PAGES_PAR_FICHIER_MAX} sur 520 ont été lues.`);
  });

  test("un PDF qui ne dit pas son nombre de pages : on s'arrête à la tranche incomplète", async () => {
    const appels: number[][] = [];
    const sansCompte = Buffer.from("%PDF-1.4\n%%EOF");
    const lu = await lireDocument({ nom: "a.pdf", nature: "pdf", octets: sansCompte }, lecteurs(appels, 30));
    assert.equal(appels.length, 2);
    assert.equal(lu.pages.length, 30);
  });

  test("un faux PDF, une image, un texte, un fichier vide", async () => {
    await assert.rejects(lireDocument({ nom: "a.pdf", nature: "pdf", octets: Buffer.from("bonjour") }, lecteurs([])), LectureImpossible);
    const image = await lireDocument({ nom: "a.png", nature: "image", octets: Buffer.from("png") }, lecteurs([]));
    assert.equal(image.pagesPayees, 1);
    const texte = await lireDocument({ nom: "a.md", nature: "texte", octets: Buffer.from("# Procédure\nÉtape 1") }, lecteurs([]));
    assert.equal(texte.pagesPayees, 0);
    assert.match(texte.pages[0].texte, /Procédure/);
    await assert.rejects(lireDocument({ nom: "a.txt", nature: "texte", octets: Buffer.from("   ") }, lecteurs([])), LectureImpossible);
  });
});

// ── Le service ───────────────────────────────────────────────────────────────

describe("documents d'entreprise — qui peut quoi", () => {
  test("fermé hors Pro Business, ou tant que le réglage ne couvre pas l'espace", async () => {
    const m = moyensEnMemoire();
    await assert.rejects(etatDesDocuments({ ...DIRIGEANT, plan: "starter" }, m.moyens), refus(/forfait Pro Business/, 403));
    const fermee = moyensEnMemoire({ ouvert: false });
    await assert.rejects(etatDesDocuments(DIRIGEANT, fermee.moyens), refus(/pas encore ouverts/, 403));
    await assert.rejects(deposer(DIRIGEANT, { nom: "a.txt", type: "text/plain", octets: Buffer.from("a") }, fermee.moyens), refus(/pas encore ouverts/));
  });

  test("un salarié voit la liste et retélécharge, mais ne dépose ni ne retire", async () => {
    const m = moyensEnMemoire();
    const d = await deposer(DIRIGEANT, { nom: "cgv.txt", type: "text/plain", octets: Buffer.from("Conditions") }, m.moyens);
    const vue = await etatDesDocuments(SALARIE, m.moyens);
    assert.equal(vue.peutDeposer, false);
    assert.equal(vue.documents.length, 1);
    assert.equal((await original(SALARIE, d.id, m.moyens)).octets.toString(), "Conditions");
    await assert.rejects(deposer(SALARIE, { nom: "b.txt", type: "text/plain", octets: Buffer.from("b") }, m.moyens), refus(/Seul le Dirigeant/, 403));
    await assert.rejects(retirer(SALARIE, d.id, m.moyens), refus(/Seul le Dirigeant/, 403));
    assert.equal((await etatDesDocuments(DIRIGEANT, m.moyens)).peutDeposer, true);
  });

  test("l'écran ne reçoit jamais le chemin de l'original", async () => {
    const m = moyensEnMemoire();
    const d = await deposer(DIRIGEANT, { nom: "cgv.txt", type: "text/plain", octets: Buffer.from("Conditions") }, m.moyens);
    assert.ok(!("chemin" in d));
    assert.ok(!JSON.stringify(await etatDesDocuments(DIRIGEANT, m.moyens)).includes(TENANT + "/"));
  });
});

describe("documents d'entreprise — le dépôt", () => {
  test("un PDF : rangé, lu après la réponse, découpé, compté", async () => {
    const m = moyensEnMemoire();
    const d = await deposer(DIRIGEANT, { nom: "CGV 2026.pdf", type: "application/pdf", octets: pdf(30) }, m.moyens);
    assert.equal(d.etat, "en_lecture");
    assert.equal(d.pages, 30);
    assert.equal(m.fichiers.size, 1);
    assert.ok([...m.fichiers.keys()][0].startsWith(`${TENANT}/`));
    // Rien n'est lu — donc payé — avant la réponse.
    assert.equal(m.appelsOcr.length, 0);

    await m.apres();
    const lu = m.documents.get(d.id)!;
    assert.equal(lu.etat, "lu");
    assert.equal(lu.pagesLues, 30);
    assert.ok(lu.passages.length >= 30);
    assert.equal(m.ocrMois.get("2026-10-01"), 30);
    assert.deepEqual(m.depenses, [30]);
  });

  test("format, vide, trop lourd : refusés avant d'écrire quoi que ce soit", async () => {
    const m = moyensEnMemoire();
    await assert.rejects(deposer(DIRIGEANT, { nom: "a.zip", type: "", octets: Buffer.from("PK") }, m.moyens), refus(/ce format n'est pas lu/));
    await assert.rejects(deposer(DIRIGEANT, { nom: "a.txt", type: "", octets: Buffer.alloc(0) }, m.moyens), refus(/est vide/));
    await assert.rejects(deposer(DIRIGEANT, { nom: "a.txt", type: "", octets: Buffer.alloc(TAILLE_MAX + 1, 97) }, m.moyens), refus(/dépasse 20 Mo/));
    assert.equal(m.fichiers.size, 0);
    assert.equal(m.documents.size, 0);
  });

  test("le même fichier deux fois : refusé, en nommant le premier", async () => {
    const m = moyensEnMemoire();
    await deposer(DIRIGEANT, { nom: "cgv.txt", type: "text/plain", octets: Buffer.from("Conditions") }, m.moyens);
    await assert.rejects(
      deposer(DIRIGEANT, { nom: "copie.txt", type: "text/plain", octets: Buffer.from("Conditions") }, m.moyens),
      refus(/déjà déposé, sous le nom « cgv\.txt »/, 409),
    );
  });

  test("le même nom : le nouveau remplace l'ancien — une fois lu seulement", async () => {
    const m = moyensEnMemoire();
    const ancien = await deposer(DIRIGEANT, { nom: "tarifs.txt", type: "text/plain", octets: Buffer.from("Vis : 0,10 €") }, m.moyens);
    await m.apres();
    const nouveau = await deposer(DIRIGEANT, { nom: "Tarifs.txt", type: "text/plain", octets: Buffer.from("Vis : 0,12 €") }, m.moyens);
    // Pendant la lecture du nouveau, l'ancien sert toujours.
    assert.equal(m.documents.size, 2);
    await m.apres();
    assert.deepEqual([...m.documents.keys()], [nouveau.id]);
    assert.ok(![...m.fichiers.keys()].some((c) => c.endsWith(ancien.id)));
  });

  test("un nouveau illisible ne retire pas l'ancien", async () => {
    const m = moyensEnMemoire();
    await deposer(DIRIGEANT, { nom: "cgv.pdf", type: "application/pdf", octets: pdf(2, "a") }, m.moyens);
    await m.apres();
    const panne = moyensEnMemoire({ panne: true });
    // Même état de départ, mais le service de lecture tombe.
    Object.assign(panne.moyens, { depot: m.moyens.depot, volume: m.moyens.volume });
    const nouveau = await deposer(DIRIGEANT, { nom: "cgv.pdf", type: "application/pdf", octets: pdf(2, "b") }, panne.moyens);
    await panne.apres();
    assert.equal(m.documents.size, 2);
    assert.equal(m.documents.get(nouveau.id)?.etat, "illisible");
    assert.match(m.documents.get(nouveau.id)?.motif ?? "", /saturé/);
  });

  test("le nombre de documents est plafonné — sauf pour remplacer", async () => {
    const m = moyensEnMemoire();
    for (let i = 0; i < DOCUMENTS_MAX; i++) {
      m.documents.set(`id-${i}`, { ...({} as DocumentEntreprise), id: `id-${i}`, nom: `doc-${i}.txt`, empreinte: `e${i}`, passages: [] } as never);
    }
    await assert.rejects(deposer(DIRIGEANT, { nom: "neuf.txt", type: "", octets: Buffer.from("neuf") }, m.moyens), refus(/1 000 documents|1 000 documents/, 409));
    // Remplacer un document existant ne change pas leur nombre.
    await deposer(DIRIGEANT, { nom: "doc-7.txt", type: "", octets: Buffer.from("nouvelle version") }, m.moyens);
  });

  test("le quota de pages du mois : jugé avant de payer, avec les chiffres", async () => {
    const m = moyensEnMemoire({ pagesDejaLues: PAGES_OCR_PAR_MOIS - 10 });
    await assert.rejects(
      deposer(DIRIGEANT, { nom: "gros.pdf", type: "application/pdf", octets: pdf(11) }, m.moyens),
      refus(/4\s990 pages ont déjà été lues sur 5\s000, et « gros\.pdf » en demande 11/, 409),
    );
    assert.equal(m.appelsOcr.length, 0);
    // Un fichier texte ne consomme pas de pages : il passe.
    await deposer(DIRIGEANT, { nom: "note.txt", type: "", octets: Buffer.from("note") }, m.moyens);
    // Un PDF qui tient encore : il passe.
    await deposer(DIRIGEANT, { nom: "petit.pdf", type: "application/pdf", octets: pdf(10) }, m.moyens);
  });

  test("un type annoncé trop long ou mal formé est remplacé, pas refusé par la base", async () => {
    const m = moyensEnMemoire();
    const d = await deposer(DIRIGEANT, { nom: "a.txt", type: `text/${"x".repeat(200)}`, octets: Buffer.from("a") }, m.moyens);
    assert.equal(m.documents.get(d.id)?.type, "application/octet-stream");
    const e = await deposer(DIRIGEANT, { nom: "b.txt", type: "text/plain; charset=utf-8\r\nX: y", octets: Buffer.from("b") }, m.moyens);
    assert.equal(m.documents.get(e.id)?.type, "application/octet-stream");
  });

  test("le frein du jour", async () => {
    const m = moyensEnMemoire({ frein: false });
    await assert.rejects(deposer(DIRIGEANT, { nom: "a.txt", type: "", octets: Buffer.from("a") }, m.moyens), refus(/Réessayez demain/, 429));
  });

  test("des pages payées puis une panne : comptées quand même", async () => {
    const m = moyensEnMemoire();
    let appels = 0;
    m.moyens.lecteurs.pagesPdf = async (_o, _n, pages) => {
      if (++appels > 1) throw new LectureImpossible("service", "Le service de lecture est saturé.");
      return { pages: pages.map((p) => ({ numero: p + 1, texte: "x" })), pagesTraitees: pages.length };
    };
    const d = await deposer(DIRIGEANT, { nom: "long.pdf", type: "application/pdf", octets: pdf(60) }, m.moyens);
    await m.apres();
    assert.equal(m.documents.get(d.id)?.etat, "illisible");
    assert.equal(m.ocrMois.get("2026-10-01"), PAGES_PAR_APPEL);
    assert.deepEqual(m.depenses, [PAGES_PAR_APPEL]);
  });

  test("retirer : le document, ses passages et son original", async () => {
    const m = moyensEnMemoire();
    const d = await deposer(DIRIGEANT, { nom: "cgv.txt", type: "", octets: Buffer.from("Conditions") }, m.moyens);
    await m.apres();
    await retirer(DIRIGEANT, d.id, m.moyens);
    assert.equal(m.documents.size, 0);
    assert.equal(m.fichiers.size, 0);
    await assert.rejects(retirer(DIRIGEANT, d.id, m.moyens), refus(/n'existe plus/, 404));
  });

  test("une lecture interrompue se montre comme telle", async () => {
    const m = moyensEnMemoire();
    await deposer(DIRIGEANT, { nom: "cgv.txt", type: "", octets: Buffer.from("Conditions") }, m.moyens);
    m.avancer(LECTURE_INTERROMPUE_MS + 1000);
    const [d] = (await etatDesDocuments(DIRIGEANT, m.moyens)).documents;
    assert.equal(d.etat, "illisible");
    assert.match(d.motif ?? "", /interrompue/);
  });
});

// ── Écrit par un tiers (lot 4) ───────────────────────────────────────────────

describe("documents d'entreprise — écrit par un tiers", () => {
  test("coché d'office pour un PDF ou une image, pas pour un texte, un Word, un tableur", () => {
    assert.deepEqual(
      (["pdf", "image", "word", "tableur", "csv", "texte"] as const).map((n) => [n, tiersParDefaut(n)]),
      [["pdf", true], ["image", true], ["word", false], ["tableur", false], ["csv", false], ["texte", false]],
    );
  });

  test("au dépôt : le choix de la personne l'emporte sur le défaut, dans les deux sens", async () => {
    const m = moyensEnMemoire();
    const a = await deposer(DIRIGEANT, { nom: "offre.pdf", type: "application/pdf", octets: pdf(1, "a") }, m.moyens);
    const b = await deposer(DIRIGEANT, { nom: "nos-cgv.pdf", type: "application/pdf", octets: pdf(1, "b"), tiers: false }, m.moyens);
    const c = await deposer(DIRIGEANT, { nom: "catalogue.txt", type: "", octets: Buffer.from("x"), tiers: true }, m.moyens);
    assert.deepEqual([a.tiers, b.tiers, c.tiers], [true, false, true]);
  });

  test("le Dirigeant change le drapeau ; un salarié non, et un document disparu se dit", async () => {
    const m = moyensEnMemoire();
    const d = await deposer(DIRIGEANT, { nom: "cgv.txt", type: "", octets: Buffer.from("Conditions") }, m.moyens);
    await marquerTiers(DIRIGEANT, d.id, true, m.moyens);
    assert.equal((await etatDesDocuments(DIRIGEANT, m.moyens)).documents[0].tiers, true);
    await assert.rejects(marquerTiers(SALARIE, d.id, false, m.moyens), refus(/Seul le Dirigeant/, 403));
    await assert.rejects(marquerTiers(DIRIGEANT, "44444444-4444-4444-8444-444444444444", false, m.moyens), refus(/n'existe plus/, 404));
    await assert.rejects(marquerTiers(DIRIGEANT, d.id, false, moyensEnMemoire({ ouvert: false }).moyens), refus(/pas encore ouverts/, 403));
  });

  test("la route lit la case « oui » / « non », et rien d'autre", () => {
    const route = readFileSync(path.join(racine, "src/app/api/ia/documents/route.ts"), "utf8");
    assert.match(route, /coche === "oui" \? true : coche === "non" \? false : undefined/);
    const migration = readFileSync(path.join(racine, "migrations/093_documents_tiers.up.sql"), "utf8");
    assert.match(migration, /ADD COLUMN IF NOT EXISTS tiers boolean NOT NULL DEFAULT false/);
  });
});

// ── Ce que le code ne peut pas éprouver sans base : relu ─────────────────────

describe("documents d'entreprise — la migration et les routes, relues", () => {
  const up = readFileSync(path.join(racine, "migrations/092_documents_entreprise.up.sql"), "utf8");
  const down = readFileSync(path.join(racine, "migrations/092_documents_entreprise.down.sql"), "utf8");

  test("les trois tables : cloisonnées, RLS forcée, et effacées avec l'entreprise", () => {
    for (const table of ["documents_entreprise", "documents_passages", "documents_ocr_mois"]) {
      assert.match(up, new RegExp(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`));
      assert.match(up, new RegExp(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`));
      assert.match(up, new RegExp(`CREATE POLICY tenant_isolation ON ${table}`));
      assert.match(down, new RegExp(`DROP TABLE IF EXISTS ${table}`));
    }
    assert.equal(up.match(/REFERENCES tenants\(id\) ON DELETE CASCADE/g)?.length, 3);
  });

  test("le rôle d'exploitation ne lit ni le nom ni le texte d'un document", () => {
    assert.match(up, /REVOKE ALL ON documents_passages FROM nodeos_admin/);
    const grant = up.match(/GRANT SELECT \(([^)]*)\) ON documents_entreprise TO nodeos_admin/);
    assert.ok(grant);
    assert.ok(!/\bnom\b|\bchemin\b/.test(grant[1]), grant[1]);
  });

  test("l'original est téléchargé, jamais affiché", () => {
    const route = readFileSync(path.join(racine, "src/app/api/ia/documents/[id]/original/route.ts"), "utf8");
    assert.match(route, /"Content-Type": "application\/octet-stream"/);
    assert.match(route, /dispositionPieceJointe/);
    assert.match(route, /"X-Content-Type-Options": "nosniff"/);
  });

  test("la suppression d'un espace efface ses originaux", () => {
    const route = readFileSync(path.join(racine, "src/app/api/tenant/route.ts"), "utf8");
    assert.ok(route.indexOf("effacerLesOriginauxDe(") > route.indexOf("DELETE FROM tenants"));
  });
});
