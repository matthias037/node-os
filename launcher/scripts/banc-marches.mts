/**
 * Le banc d'essai du résumé d'un avis de marché public — le vrai code, de vrais
 * avis du BOAMP, et, sauf `--estimer`, le vrai modèle.
 *
 *   ./ops/banc-marches.sh --choisir                     des avis ouverts à essayer (GRATUIT)
 *   ./ops/banc-marches.sh --estimer 26-93116 26-98464   ce qui partirait et ce que ça coûterait (GRATUIT)
 *   ./ops/banc-marches.sh --estimer --texte 26-93116    … avec le texte préparé, tel qu'il part
 *   ./ops/banc-marches.sh 26-93116 26-98464             un appel au modèle par avis (PAYANT)
 *
 *   ./ops/banc-marches.sh --courrier --estimer 26-93116             les six brouillons d'e-mail : ce qui partirait (GRATUIT)
 *   ./ops/banc-marches.sh --courrier 26-93116                       un appel par genre de message (PAYANT)
 *   ./ops/banc-marches.sh --courrier --genre=question 26-93116      un seul genre ; `--precision="…"` pour le texte de la personne
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QU'IL MESURE, ET CE QU'IL NE TOUCHE PAS
 * ════════════════════════════════════════════════════════════════════════════
 *
 * La lecture de l'avis (`lib/marches/boamp.ts`), sa mise à plat
 * (`texte-annonce.ts`), la consigne, l'appel, la relecture et le contrôle
 * contre l'avis (`resume.ts`) sont ceux du produit. Rien n'est lu chez un
 * client, rien n'est écrit en base, aucun crédit n'est débité.
 *
 * Ce que les tests ne peuvent pas dire — et que ce banc a dit, le 12/10/2026 :
 * que le modèle rend des objets là où on attend des phrases ; qu'un code sans
 * le nom de sa liste lui fait écrire « remise physique obligatoire » pour un
 * dépôt en ligne ; qu'il invente un critère quand l'avis n'en écrit aucun ; et
 * qu'il met de 10 à 40 secondes à répondre.
 *
 * ⚠️  UN AVIS = UN APPEL = DE L'ARGENT : de l'ordre de 0,05 à 0,12 centime sur
 *     le modèle qui sert le niveau « moyen ». L'estimation est dite avant chaque
 *     appel, et le banc s'arrête à `PLAFOND_MICROS` quoi qu'il arrive.
 *
 * Prendre au moins un avis de chaque formulaire : européen (« Marchés
 * européens »), national (« entre 90 k€ et seuils »), adapté (« <90 k€ »).
 * Leurs corps n'ont rien de commun.
 */
import { computeCost } from "@/config/llm-pricing";
import { candidats } from "@/config/modeles-ia";
import { annonceEntiere, annoncesDuProfil } from "@/lib/marches/boamp";
import { CONSIGNE as CONSIGNE_DU_COURRIER, demandeDuCourrier, faitsDuMarche, precisionPropre, redigerCourrier } from "@/lib/marches/courrier";
import { GENRES, genreDe } from "@/lib/marches/courrier-genres";
import { lireDossier } from "@/lib/marches/dossier";
import { deduireProfil } from "@/lib/marches/profil";
import { enTete, resumerAvis } from "@/lib/marches/resume";
import type { ResumeDAvis } from "@/lib/marches/resume-type";
import { echeanceEcrite, preparerLeCorps } from "@/lib/marches/texte-annonce";
import { noter, trier } from "@/lib/marches/tri";
import { PiiShield, findResidualPii } from "@/lib/privacy/pii";

/** Le banc s'arrête là, toutes demandes confondues : 3 centimes d'euro. */
const PLAFOND_MICROS = 30_000;

const arguments_ = process.argv.slice(2);
const drapeau = (nom: string) => arguments_.includes(nom);
const ids = arguments_.filter((a) => !a.startsWith("--"));
const centimes = (micros: number) => `${(micros / 10_000).toFixed(3).replace(".", ",")} centime`;
const modeleDeTete = candidats("moyen", false)[0]?.id ?? "";

if (drapeau("--choisir")) {
  const profils: Record<string, { naf: string; nom: string }> = {
    "informatique (62.01Z), Calvados": { naf: "62.01Z", nom: "Atelier logiciel" },
    "menuiserie (43.32A), Calvados": { naf: "43.32A", nom: "Menuiserie" },
  };
  for (const [nom, indices] of Object.entries(profils)) {
    const { profil } = deduireProfil({ ...indices, departement: "14" });
    const lot = await annoncesDuProfil(profil);
    const notees = trier(lot.annonces.map((a) => noter(a, profil, new Date())));
    console.log(`\n== ${nom} : ${notees.length} avis ouverts`);
    for (const a of notees.slice(0, 10)) console.log(`  ${a.id.padEnd(9)} J-${String(a.joursRestants).padEnd(3)} ${(a.famille || "?").padEnd(42)} ${a.objet.slice(0, 80)}`);
  }
  process.exit(0);
}

if (ids.length === 0) {
  console.error("Donnez au moins un identifiant d'avis (« 26-93116 »), ou --choisir pour en trouver.");
  process.exit(1);
}
const payant = !drapeau("--estimer");
if (payant && !process.env.MISTRAL_API_KEY) {
  console.error("Aucune clé de fournisseur : lancez ./ops/banc-marches.sh, qui la lit sans l'afficher.");
  process.exit(1);
}

// ── Ce que le fournisseur facture vraiment : relevé sur SA réponse, sans toucher au code du produit ──
interface Appel {
  modele: string;
  envoyes: number;
  recus: number;
  statut: number;
  ms: number;
}
const appels: Appel[] = [];
/** Ce que le modèle a rendu, TEL QUEL — avant toute relecture. Leçon du 12/10/2026 : sans lui, un défaut de relecture coûte un second appel pour être compris. */
const bruts: string[] = [];
const fetchDOrigine = globalThis.fetch;
globalThis.fetch = (async (adresse: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
  const parti = Date.now();
  const reponse = await fetchDOrigine(adresse, init);
  if (!String(adresse instanceof Request ? adresse.url : adresse).includes("api.mistral.ai")) return reponse;
  let mesure: { model?: string; usage?: { prompt_tokens?: number; completion_tokens?: number }; choices?: { message?: { content?: string } }[] } = {};
  try {
    if (reponse.ok) mesure = (await reponse.clone().json()) as typeof mesure;
  } catch {
    /* réponse illisible : l'appel est compté sans ses jetons */
  }
  bruts.push(mesure.choices?.[0]?.message?.content ?? "");
  appels.push({ modele: mesure.model ?? "?", envoyes: mesure.usage?.prompt_tokens ?? 0, recus: mesure.usage?.completion_tokens ?? 0, statut: reponse.status, ms: Date.now() - parti });
  return reponse;
}) as typeof fetch;

const sansEspaces = (t: string) => t.replace(/[\s  ]/g, "");
const RUBRIQUES: [keyof ResumeDAvis, string][] = [
  ["enBref", "En bref"],
  ["lots", "Lots"],
  ["criteres", "Comment l'offre est jugée"],
  ["aRemettre", "À remettre"],
  ["dates", "Dates"],
  ["montant", "Montant"],
  ["duree", "Durée"],
  ["aSurveiller", "À surveiller"],
];

let depense = 0;

// ── Les brouillons d'e-mail : `--courrier` ──────────────────────────────────
if (drapeau("--courrier")) {
  const valeur = (nom: string) => arguments_.find((a) => a.startsWith(`${nom}=`))?.slice(nom.length + 1);
  const voulus = arguments_.filter((a) => a.startsWith("--genre=")).map((a) => genreDe(a.slice("--genre=".length))).filter((g) => g !== null);
  const genres = voulus.length > 0 ? voulus : [...GENRES];
  // Ce qu'une personne taperait, pour chaque genre. Tout est inventé ; l'adresse et le téléphone éprouvent le bouclier.
  const PRECISIONS: Record<string, string> = {
    question: "Le marché comprend-il la dépose et l'évacuation de l'existant, ou est-ce un autre lot ? Répondre à contact@atelier-essai.example",
    visite: "Disponibles le mardi ou le jeudi matin, au 02 61 91 00 77",
    devis: "La fourniture et la livraison sur site du matériel décrit dans l'objet du marché",
    groupement: "Nous prenons la partie qui relève de notre métier, vous le reste",
    motifs: "",
    relance: "Notre question posée il y a dix jours sur la plateforme, restée sans réponse",
  };
  for (const id of ids) {
    const entiere = await annonceEntiere(id);
    if (!entiere) {
      console.log(`\n══ ${id} : introuvable au BOAMP`);
      continue;
    }
    const dossier = lireDossier(entiere.corps);
    const faits = faitsDuMarche(entiere.annonce, dossier);
    console.log(`\n══ ${id} — ${entiere.annonce.famille || "?"} — ${entiere.annonce.objet.slice(0, 100)}`);
    console.log(`   les faits donnés au modèle (${faits.length} caractères) :\n${faits.split("\n").map((l) => `      ${l}`).join("\n")}`);
    for (const genre of genres) {
      const precision = precisionPropre(valeur("--precision") ?? PRECISIONS[genre.cle]);
      const demande = demandeDuCourrier({ genre: genre.cle, faits, entreprise: "Atelier d'Essai", precision });
      const bouclier = new PiiShield();
      const masque = bouclier.maskMessages([{ role: "user", content: demande }])[0].content;
      const estime = computeCost(modeleDeTete, Math.round((CONSIGNE_DU_COURRIER.length + masque.length) / 3.2), 350).costMicros;
      console.log(`\n   ── ${genre.libelle} — ${CONSIGNE_DU_COURRIER.length + masque.length} caractères envoyés ; masqué par le bouclier : ${bouclier.size} ; envoi ${findResidualPii(masque).length > 0 ? "BLOQUÉ par le garde-fou" : "admis"}`);
      if (drapeau("--texte")) console.log(`\n${masque}\n`);
      if (!payant) {
        console.log(`      estimation : ~${centimes(estime)} sur ${modeleDeTete} — rien n'a été appelé.`);
        continue;
      }
      if (depense + estime > PLAFOND_MICROS) {
        console.log(`      ✋ plafond : ${centimes(depense)} dépensé + ~${centimes(estime)} dépasserait ${centimes(PLAFOND_MICROS)} — brouillon non demandé.`);
        continue;
      }
      const avant = appels.length;
      const debut = Date.now();
      const cout = () => appels.slice(avant).reduce((s, a) => s + computeCost(a.modele, a.envoyes, a.recus).costMicros, 0);
      try {
        const brouillon = await redigerCourrier({ genre: genre.cle, annonce: entiere.annonce, dossier, precision, entreprise: "Atelier d'Essai", personne: "Camille Banc", tenantId: "banc", userId: "banc" });
        depense += cout();
        console.log(`      ✔ ${Date.now() - debut} ms — ${appels.slice(avant).map((a) => `${a.modele} (${a.statut}) ${a.envoyes}+${a.recus} jetons`).join(" ; ")} — ${centimes(cout())}`);
        console.log(`      Objet : ${brouillon.objet}`);
        console.log(brouillon.corps.split("\n").map((l) => `      │ ${l}`).join("\n"));
        console.log(`      ${brouillon.corps.split(/\s+/).length} mots — à relire : ${brouillon.aVerifier.join(" | ") || "rien"}`);
      } catch (err) {
        depense += cout();
        const e = err as Error & { transitoire?: boolean };
        console.log(`      ✖ ${e.name} : ${e.message}${e.transitoire ? " (un nouvel essai peut réussir)" : ""} — ${Date.now() - debut} ms, ${centimes(cout())}`);
      }
      // Ce que le modèle a rendu avant toute relecture : gardé dès le premier appel.
      for (const brut of bruts.slice(avant)) console.log(`      brut : ${brut.replace(/\n/g, "⏎").slice(0, 1400)}`);
    }
  }
  if (payant) console.log(`\nDépense mesurée : ${centimes(depense)} (${appels.length} appel(s) au fournisseur).`);
  process.exit(0);
}

for (const id of ids) {
  const entiere = await annonceEntiere(id);
  if (!entiere) {
    console.log(`\n══ ${id} : introuvable au BOAMP`);
    continue;
  }
  const { annonce, corps } = entiere;
  const { texte, coupe } = preparerLeCorps(corps);
  const ecrite = echeanceEcrite(corps);
  const tete = enTete(annonce, ecrite);
  const bouclier = new PiiShield();
  const masque = bouclier.maskMessages([{ role: "user", content: `${tete}\n\n${texte}` }])[0].content;

  console.log(`\n══ ${id} — ${annonce.famille || "?"} — ${annonce.objet.slice(0, 100)}`);
  console.log(
    `   corps : ${JSON.stringify(corps ?? "").length} caractères → texte préparé : ${texte.length}${coupe ? " (COUPÉ)" : ""} ; ` +
      `masqué par le bouclier : ${bouclier.size} ; envoi ${findResidualPii(masque).length > 0 ? "BLOQUÉ par le garde-fou" : "admis par le garde-fou"}`,
  );
  console.log(`   la liste en sait : ${annonce.jourLimite ?? "—"} ${annonce.heureLimite ?? "(heure non affichée)"} ; l'avis écrit : ${ecrite ? `${ecrite.jour} ${ecrite.heure ?? ""}` : "rien"}`);
  if (drapeau("--texte")) console.log(`\n${masque}\n`);

  const estime = computeCost(modeleDeTete, Math.round((masque.length + 3_000) / 3.2), 900).costMicros;
  if (!payant) {
    console.log(`   estimation : ~${centimes(estime)} sur ${modeleDeTete} — rien n'a été appelé.`);
    continue;
  }
  if (depense + estime > PLAFOND_MICROS) {
    console.log(`   ✋ plafond : ${centimes(depense)} dépensé + ~${centimes(estime)} dépasserait ${centimes(PLAFOND_MICROS)} — avis non résumé.`);
    continue;
  }
  console.log(`   estimation : ~${centimes(estime)} — appel en cours…`);

  const avant = appels.length;
  const debut = Date.now();
  const cout = () => appels.slice(avant).reduce((s, a) => s + computeCost(a.modele, a.envoyes, a.recus).costMicros, 0);
  try {
    const resume = await resumerAvis({ annonce, corps, tenantId: "banc", userId: "banc" });
    depense += cout();
    console.log(`   ✔ ${Date.now() - debut} ms — ${appels.slice(avant).map((a) => `${a.modele} (${a.statut}) ${a.envoyes}+${a.recus} jetons`).join(" ; ")} — ${centimes(cout())}`);
    for (const [cle, titre] of RUBRIQUES) {
      const v = resume[cle];
      if (Array.isArray(v)) {
        console.log(`   ${titre} (${v.length})`);
        for (const ligne of v) console.log(`      • ${ligne}`);
      } else console.log(`   ${titre} : ${v || "—"}`);
    }
    // Ce qui se vérifie sans relire : les nombres du résumé sont-ils tous dans ce qui est parti ?
    const source = sansEspaces(`${tete}\n${texte}`);
    const tout = RUBRIQUES.flatMap(([cle]) => resume[cle]).join(" | ");
    const absents = [...new Set(sansEspaces(tout).match(/\d{3,}/g) ?? [])].filter((n) => !source.includes(n));
    console.log(`   nombres de trois chiffres ou plus absents de l'avis : ${absents.join(", ") || "aucun"}`);
  } catch (err) {
    depense += cout();
    const e = err as Error & { transitoire?: boolean };
    console.log(`   ✖ ${e.name} : ${e.message}${e.transitoire ? " (un nouvel essai peut réussir)" : ""} — ${Date.now() - debut} ms, ${centimes(cout())}`);
  }
}
if (payant) console.log(`\nDépense mesurée : ${centimes(depense)} (${appels.length} appel(s) au fournisseur).`);
