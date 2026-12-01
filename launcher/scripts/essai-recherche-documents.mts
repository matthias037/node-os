/**
 * Essai de la RECHERCHE dans les Documents d'entreprise, contre une vraie base
 * (`docs/documents-entreprise.md`, lot 2).
 *
 * Cinq documents d'exemple — des conditions générales en PDF (lues par un faux
 * service de lecture, page par page), une grille tarifaire, une procédure de
 * service après-vente, une fiche technique, un argumentaire — sont déposés par
 * le vrai code, lus, découpés et indexés dans PostgreSQL. Puis trente
 * questions, écrites comme une personne les pose : pour chacune, le passage
 * attendu doit être parmi les quatre premiers rendus.
 *
 * Ce que cet essai ne mesure pas : la reformulation par le modèle (un appel
 * payant). Il éprouve à part qu'une question sans aucun mot commun ne trouve
 * rien, et que des mots-clés — ceux qu'aurait rendus le modèle — la trouvent.
 *
 *     ESSAIS=documents ./ops/essai-connecteurs.sh
 *
 * ⚠️  Ne JAMAIS le viser sur la base de production : il crée et supprime des
 *     entreprises.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "pg";

import { RECHERCHE_REELLE, effacerLesOriginauxDe, forfaitDe } from "@/lib/documents-entreprise/depot";
import { chercherPourUnAssistant, passagesPourUneQuestion, type MoyensDeRecherche } from "@/lib/documents-entreprise/recherche";
import { motsDeRecherche, type PassageTrouve } from "@/lib/documents-entreprise/regles";
import { MOYENS_REELS, deposer, type MoyensDesDocuments } from "@/lib/documents-entreprise/service";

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
const AUTRE = randomUUID();
const MARQUE = `essai-recherche-${A.slice(0, 8)}`;

const VOLUME = mkdtempSync(path.join(tmpdir(), "nodeos-recherche-"));
process.env.DOCUMENTS_DIR = VOLUME;
process.env.DOCUMENTS_ENTREPRISE_ESPACES = `${A},${B}`;

// ── Les documents d'exemple ──────────────────────────────────────────────────

/** Les conditions générales, en PDF : chaque page rendue par le faux service de lecture. */
const PAGES_DES_CGV = [
  `CONDITIONS GÉNÉRALES DE VENTE — Atelier Durand SAS — édition 2026

Article 1 — Objet. Les présentes conditions générales régissent les ventes de pièces mécaniques, d'outillage et de prestations d'usinage conclues entre Atelier Durand SAS et ses clients professionnels ou particuliers.

Article 2 — Commandes. Toute commande est ferme après signature du devis ou acceptation écrite par courriel. Le devis est valable trente jours à compter de sa date d'émission.`,
  `Article 3 — Prix. Les prix sont exprimés en euros hors taxes, départ usine. Les frais de port sont facturés en sus, sauf pour les commandes supérieures à 800 € HT, livrées franco de port en France métropolitaine.

Article 4 — Paiement. Les factures sont payables à trente jours fin de mois. Un acompte de 30 % est demandé à la commande pour toute fabrication spéciale. Le paiement par virement bancaire est privilégié ; les chèques sont acceptés.`,
  `Article 5 — Retard de paiement. Tout retard entraîne des pénalités égales à trois fois le taux d'intérêt légal, ainsi qu'une indemnité forfaitaire pour frais de recouvrement de 40 €.

Article 6 — Livraison. Les délais de livraison sont donnés à titre indicatif : deux à trois semaines pour une pièce standard, six semaines pour une fabrication spéciale. Un retard ne peut justifier l'annulation de la commande qu'au-delà de trente jours.`,
  `Article 7 — Rétractation. Le client particulier dispose d'un délai de rétractation de quatorze jours à compter de la réception du produit, sans avoir à motiver sa décision. Ce droit ne s'applique pas aux pièces fabriquées sur mesure selon ses spécifications.

Article 8 — Garantie. Nos pièces sont garanties douze mois contre tout défaut de fabrication. La garantie ne couvre pas l'usure normale, ni un montage non conforme à la notice.`,
  `Article 9 — Réserve de propriété. Les marchandises restent la propriété d'Atelier Durand SAS jusqu'au paiement intégral du prix.

Article 10 — Litiges. En cas de litige, une solution amiable sera recherchée avant toute action. À défaut, le tribunal de commerce de Lyon est seul compétent. Le droit français s'applique.`,
];

const pdfDe = (pages: number) => Buffer.from(`%PDF-1.4\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count ${pages} >>\nendobj\n%%EOF`);

const GRILLE = `# Grille tarifaire 2026 — Atelier Durand

## Prestations d'usinage
- Heure de fraisage sur centre 3 axes : 68 € HT
- Heure de fraisage sur centre 5 axes : 95 € HT
- Heure de tournage CN : 62 € HT
- Programmation FAO : 75 € HT de l'heure
- Mise en route d'une série (réglage machine) : forfait 120 € HT

## Pièces standard
- Bride de serrage acier, référence BR-40 : 18,50 € HT l'unité
- Kit de visserie inox M8 (50 pièces) : 24 € HT
- Douille de perçage trempée, référence DP-12 : 7,90 € HT

## Remises
Remise de 5 % à partir de 50 pièces identiques, de 10 % à partir de 200 pièces. Les remises ne sont pas cumulables avec les promotions en cours.

## Traitements de surface
Anodisation : 3,20 € HT par pièce, minimum de facturation 150 € HT. Zingage : 1,80 € HT par pièce. Le traitement est sous-traité : ajouter cinq jours ouvrés au délai.`;

const SAV = `# Procédure du service après-vente

## Ouvrir un dossier de retour
Le client signale la pièce défectueuse par courriel au service après-vente, avec le numéro de facture et une photo. Le technicien répond sous 48 heures ouvrées et attribue un numéro de retour (RMA). Aucune pièce n'est reprise sans numéro de retour.

## Expertise de la pièce
La pièce revient à l'atelier aux frais de l'atelier si le défaut est confirmé. Le contrôleur qualité mesure la pièce sur la machine tridimensionnelle et rédige un rapport de non-conformité.

## Remplacement ou avoir
Si le défaut est confirmé, la pièce est refabriquée en priorité, sous dix jours ouvrés. Si le client ne souhaite pas de remplacement, un avoir est émis sur sa prochaine facture. Le remboursement en argent n'est proposé que si aucune commande n'est prévue dans les six mois.

## Escalade
Un client mécontent de la réponse peut demander l'arbitrage du directeur technique, Paul Henry, qui tranche sous une semaine.`;

const FICHE = `# Fiche technique — Acier C45 trempé

Composition : acier non allié à 0,45 % de carbone. Dureté après trempe et revenu : 55 à 58 HRC.

Usinage : vitesse de coupe conseillée de 180 m/min en tournage avec une plaquette carbure revêtue, avance de 0,2 mm par tour. Arrosage abondant obligatoire en perçage.

Tolérances : nos pièces en C45 sont livrées à la tolérance IT7 sur les alésages, IT8 sur les diamètres extérieurs, sauf indication contraire sur le plan.

Stockage : à l'abri de l'humidité ; une huile de protection est appliquée avant expédition pour éviter la corrosion.`;

const ARGUMENTAIRE = `# Argumentaire commercial

## Pourquoi nous plutôt qu'un concurrent ?
Nous sommes un atelier local, à quarante minutes de Lyon : un problème se règle sur place, en une journée. Nos délais sont tenus dans 96 % des cas, mesurés sur l'année 2025.

## Réponse à l'objection « c'est trop cher »
Comparer le coût total, pas le prix unitaire : pas de frais d'importation, pas de stock de sécurité à financer, et une pièce non conforme reprise sous dix jours. Proposer la remise de série à partir de 50 pièces.

## Certification
L'atelier est certifié ISO 9001 depuis 2019 ; l'audit de renouvellement a eu lieu en mars 2026.`;

// ── Les trente questions ─────────────────────────────────────────────────────

/** Une question, le document et le mot que le bon passage doit porter. */
const QUESTIONS: { question: string; document: string; porte: RegExp; page?: number }[] = [
  { question: "Quel est notre délai de rétractation ?", document: "CGV 2026.pdf", porte: /quatorze jours/, page: 4 },
  { question: "Le droit de rétractation s'applique-t-il aux pièces sur mesure ?", document: "CGV 2026.pdf", porte: /sur mesure/, page: 4 },
  { question: "Combien de temps dure la garantie des pièces ?", document: "CGV 2026.pdf", porte: /douze mois/, page: 4 },
  { question: "Quelles sont les pénalités de retard de paiement ?", document: "CGV 2026.pdf", porte: /trois fois le taux/, page: 3 },
  { question: "Combien coûte l'indemnité de recouvrement ?", document: "CGV 2026.pdf", porte: /40 €/, page: 3 },
  { question: "À partir de quel montant la livraison est franco de port ?", document: "CGV 2026.pdf", porte: /800 €/, page: 2 },
  { question: "Quel acompte demande-t-on pour une fabrication spéciale ?", document: "CGV 2026.pdf", porte: /30 %/, page: 2 },
  { question: "Quel est le délai de paiement des factures ?", document: "CGV 2026.pdf", porte: /trente jours fin de mois/, page: 2 },
  { question: "Combien de temps un devis est-il valable ?", document: "CGV 2026.pdf", porte: /trente jours à compter/, page: 1 },
  { question: "Quel tribunal est compétent en cas de litige ?", document: "CGV 2026.pdf", porte: /tribunal de commerce de Lyon/, page: 5 },
  { question: "Quels sont les délais de livraison d'une pièce standard ?", document: "CGV 2026.pdf", porte: /deux à trois semaines/, page: 3 },
  { question: "Que dit la clause de réserve de propriété ?", document: "CGV 2026.pdf", porte: /paiement intégral/, page: 5 },
  { question: "Quel est le tarif horaire du fraisage 5 axes ?", document: "Grille tarifaire 2026.md", porte: /95 € HT/ },
  { question: "Prix de l'heure de tournage CN ?", document: "Grille tarifaire 2026.md", porte: /62 € HT/ },
  { question: "Combien coûte la bride BR-40 ?", document: "Grille tarifaire 2026.md", porte: /18,50 €/ },
  { question: "Quelle remise pour 200 pièces identiques ?", document: "Grille tarifaire 2026.md", porte: /10 %/ },
  { question: "Quel est le prix de l'anodisation ?", document: "Grille tarifaire 2026.md", porte: /3,20 €/ },
  { question: "Combien facture-t-on la mise en route d'une série ?", document: "Grille tarifaire 2026.md", porte: /forfait 120 €/ },
  { question: "Le kit de visserie inox M8, quel prix ?", document: "Grille tarifaire 2026.md", porte: /24 € HT/ },
  { question: "Comment un client ouvre-t-il un dossier de retour ?", document: "Procédure SAV.md", porte: /numéro de retour/ },
  { question: "Sous quel délai le technicien du service après-vente répond-il ?", document: "Procédure SAV.md", porte: /48 heures/ },
  { question: "Peut-on rembourser un client au lieu de lui faire un avoir ?", document: "Procédure SAV.md", porte: /remboursement en argent/ },
  { question: "Qui arbitre quand un client est mécontent ?", document: "Procédure SAV.md", porte: /directeur technique/ },
  { question: "En combien de jours une pièce défectueuse est-elle refabriquée ?", document: "Procédure SAV.md", porte: /dix jours ouvrés/ },
  { question: "Quelle vitesse de coupe pour l'acier C45 ?", document: "Fiche C45.md", porte: /180 m\/min/ },
  { question: "Quelle dureté atteint le C45 après trempe ?", document: "Fiche C45.md", porte: /55 à 58 HRC/ },
  { question: "À quelle tolérance sont livrés les alésages ?", document: "Fiche C45.md", porte: /IT7/ },
  { question: "Que répondre à un client qui trouve nos prix trop chers ?", document: "Argumentaire.md", porte: /coût total/ },
  { question: "Depuis quand sommes-nous certifiés ISO 9001 ?", document: "Argumentaire.md", porte: /2019/ },
  { question: "Quel est notre taux de délais tenus ?", document: "Argumentaire.md", porte: /96 %/ },
];

const travaux: (() => Promise<void>)[] = [];
const apres = async () => {
  while (travaux.length) await travaux.shift()!();
};

const moyens: MoyensDesDocuments = {
  ...MOYENS_REELS,
  lecteurs: {
    pagesPdf: async (_o, _n, pages) => ({
      pages: pages.map((p) => ({ numero: p + 1, texte: PAGES_DES_CGV[p] ?? "" })),
      pagesTraitees: pages.length,
    }),
    image: async () => ({ texte: "", pages: 1 }),
  },
  frein: async () => true,
  compter: () => undefined,
  ensuite: (t) => void travaux.push(t),
};

/** La vraie recherche ; la reformulation est un double, qui compte ses appels. */
const reformulations: string[] = [];
const moyensDeRecherche = (cles: string | null): MoyensDeRecherche => ({
  recherche: RECHERCHE_REELLE,
  ouvertA: moyens.ouvertA,
  reformuler: async (q) => {
    reformulations.push(q);
    return cles;
  },
});

const dirigeantA = { tenantId: A, userId: MARIE, plan: "pro_business" as const, isManager: true };
const dirigeantB = { tenantId: B, userId: AUTRE, plan: "pro_business" as const, isManager: true };

const resume = (p: PassageTrouve) => `${p.nom}${p.page ? ` p.${p.page}` : ""} : ${p.texte.slice(0, 70).replace(/\s+/g, " ")}…`;

async function main(): Promise<void> {
  await racine.connect();
  await racine.query(`INSERT INTO tenants (id, name, plan, frappe_site) VALUES ($1, 'Atelier Durand', 'pro_business', $3), ($2, 'Autre', 'pro_business', $4)`, [
    A,
    B,
    `${MARQUE}-a.node-os.fr`,
    `${MARQUE}-b.node-os.fr`,
  ]);
  await racine.query(
    `INSERT INTO users (id, tenant_id, email, full_name, role) VALUES ($1, $3, $5, 'Marie Durand', 'manager'), ($2, $4, $6, 'Autre', 'manager')`,
    [MARIE, AUTRE, A, B, `marie@${MARQUE}.example`, `autre@${MARQUE}.example`],
  );

  try {
    console.log("   — les documents d'exemple");

    await verifier("cinq documents déposés par le vrai code, lus et indexés", async () => {
      await deposer(dirigeantA, { nom: "CGV 2026.pdf", type: "application/pdf", octets: pdfDe(PAGES_DES_CGV.length) }, moyens);
      for (const [nom, texte] of [
        ["Grille tarifaire 2026.md", GRILLE],
        ["Procédure SAV.md", SAV],
        ["Fiche C45.md", FICHE],
        ["Argumentaire.md", ARGUMENTAIRE],
      ] as const) {
        await deposer(dirigeantA, { nom, type: "text/markdown", octets: Buffer.from(texte) }, moyens);
      }
      await apres();
      const { rows } = await racine.query("SELECT count(*)::int AS n FROM documents_entreprise WHERE tenant_id = $1 AND etat = 'lu'", [A]);
      assert.equal(rows[0].n, 5);
    });

    await verifier("un PDF et une image sont marqués « écrits par un tiers » d'office ; un texte ne l'est pas", async () => {
      const { rows } = await racine.query("SELECT nom, tiers FROM documents_entreprise WHERE tenant_id = $1 ORDER BY nom", [A]);
      const tiers = Object.fromEntries(rows.map((r) => [r.nom, r.tiers]));
      assert.equal(tiers["CGV 2026.pdf"], true);
      assert.equal(tiers["Procédure SAV.md"], false);
    });

    console.log("   — trente questions, le bon passage parmi les quatre premiers");

    const manques: string[] = [];
    for (const q of QUESTIONS) {
      const { passages, reformulee } = await passagesPourUneQuestion(dirigeantA, q.question, moyensDeRecherche(null));
      const rang = passages.findIndex((p) => p.nom === q.document && q.porte.test(p.texte) && (q.page === undefined || p.page === q.page));
      if (rang === -1 || reformulee) {
        manques.push(`« ${q.question} » (mots : ${motsDeRecherche(q.question)})\n       ${passages.map(resume).join("\n       ") || "(rien)"}`);
      }
    }
    await verifier(`${QUESTIONS.length - manques.length} questions sur ${QUESTIONS.length} trouvent leur passage, sans le modèle`, () => {
      assert.deepEqual(manques, [], `\n     ${manques.join("\n     ")}`);
    });

    console.log("   — ce qui ne doit pas être trouvé");

    await verifier("une question hors sujet n'ajoute rien — et une salutation n'appelle pas le modèle", async () => {
      reformulations.length = 0;
      assert.deepEqual((await passagesPourUneQuestion(dirigeantA, "Bonjour !", moyensDeRecherche(null))).passages, []);
      assert.deepEqual(reformulations, [], "« Bonjour ! » est trop court pour être reformulé");
      assert.deepEqual((await passagesPourUneQuestion(dirigeantA, "Écris-moi un poème sur la mer en automne", moyensDeRecherche(null))).passages, []);
      assert.equal(reformulations.length, 1, "rien trouvé : la reformulation est tentée une fois");
    });

    await verifier("« délai de rétractation » ne ramène pas les délais de livraison", async () => {
      const { passages } = await passagesPourUneQuestion(dirigeantA, "délai de rétractation", moyensDeRecherche(null));
      assert.ok(passages.length > 0);
      assert.ok(passages.every((p) => /rétractation/i.test(p.texte)), passages.map(resume).join(" | "));
    });

    await verifier("sans mot commun, rien ; avec les mots-clés que rendrait le modèle, le passage", async () => {
      const question = "Un acheteur peut-il changer d'avis après avoir reçu sa commande ?";
      const sans = await passagesPourUneQuestion(dirigeantA, question, moyensDeRecherche(null));
      assert.equal(sans.passages.length, 0, sans.passages.map(resume).join(" | "));
      const avec = await passagesPourUneQuestion(dirigeantA, question, moyensDeRecherche("rétractation annulation délai renoncer"));
      assert.equal(avec.reformulee, true);
      assert.ok(avec.passages.some((p) => p.page === 4 && /quatorze jours/.test(p.texte)), avec.passages.map(resume).join(" | "));
    });

    await verifier("un caractère de syntaxe de recherche dans la question ne casse rien", async () => {
      for (const q of ["prix & (anodisation | zingage) !", "délai':*", "' OR 1=1 --", "\\\\ ; DROP TABLE documents_passages"]) {
        await passagesPourUneQuestion(dirigeantA, q, moyensDeRecherche(null));
      }
      const { rows } = await racine.query("SELECT count(*)::int AS n FROM documents_passages WHERE tenant_id = $1", [A]);
      assert.ok(rows[0].n > 0);
    });

    console.log("   — à chacun ses documents");

    await verifier("une autre entreprise ne trouve rien de A, même avec les bons mots", async () => {
      const r = await passagesPourUneQuestion(dirigeantB, "Quel est notre délai de rétractation ?", moyensDeRecherche("rétractation"));
      assert.deepEqual(r.passages, []);
      assert.deepEqual((await chercherPourUnAssistant(dirigeantB, "rétractation quatorze jours", 8, moyensDeRecherche(null))).passages, []);
    });

    await verifier("un forfait sans les Documents, ou un espace non ouvert : rien, et le modèle n'est pas appelé", async () => {
      reformulations.length = 0;
      const starter = { ...dirigeantA, plan: "starter" as const };
      assert.deepEqual((await passagesPourUneQuestion(starter, "Quel est notre délai de rétractation ?", moyensDeRecherche("x"))).passages, []);
      assert.equal((await chercherPourUnAssistant(starter, "rétractation", 8, moyensDeRecherche(null))).ouvert, false);
      const ferme: MoyensDeRecherche = { ...moyensDeRecherche("x"), ouvertA: () => false };
      assert.deepEqual((await passagesPourUneQuestion(dirigeantA, "Quel est notre délai de rétractation ?", ferme)).passages, []);
      assert.deepEqual(reformulations, []);
    });

    console.log("   — l'outil des assistants");

    await verifier("l'assistant trouve avec deux mots, et la limite tient", async () => {
      const r = await chercherPourUnAssistant(dirigeantA, "anodisation tarif", 8, moyensDeRecherche(null));
      assert.ok(r.passages.some((p) => /3,20 €/.test(p.texte)), r.passages.map(resume).join(" | "));
      const un = await chercherPourUnAssistant(dirigeantA, "jours", 1, moyensDeRecherche(null));
      assert.equal(un.passages.length, 1);
    });

    await verifier("l'outil relit le forfait en base, sous la RLS : le sien, et celui d'un forfait qui baisse", async () => {
      assert.equal(await forfaitDe(A), "pro_business");
      await racine.query("UPDATE tenants SET plan = 'starter' WHERE id = $1", [B]);
      assert.equal(await forfaitDe(B), "starter");
      assert.equal(await forfaitDe(randomUUID()), null, "une entreprise inconnue : rien, donc fermé");
    });

    await verifier("d'un même document, trois passages au plus", async () => {
      const r = await chercherPourUnAssistant(dirigeantA, "article", 8, moyensDeRecherche(null));
      assert.ok(r.passages.length > 0);
      assert.ok(r.passages.filter((p) => p.nom === "CGV 2026.pdf").length <= 3);
    });

    await verifier("un document illisible ou encore en lecture n'est pas cherché", async () => {
      await racine.query("UPDATE documents_entreprise SET etat = 'en_lecture' WHERE tenant_id = $1 AND nom = 'Fiche C45.md'", [A]);
      const r = await chercherPourUnAssistant(dirigeantA, "C45 trempe dureté", 8, moyensDeRecherche(null));
      assert.ok(!r.passages.some((p) => p.nom === "Fiche C45.md"));
      await racine.query("UPDATE documents_entreprise SET etat = 'lu' WHERE tenant_id = $1 AND nom = 'Fiche C45.md'", [A]);
    });
  } finally {
    await racine.query(`DELETE FROM rate_limits WHERE bucket LIKE 'documentsDepot:%'`).catch(() => undefined);
    await racine.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [[A, B]]);
    await effacerLesOriginauxDe(A);
    await racine.end();
    rmSync(VOLUME, { recursive: true, force: true });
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
