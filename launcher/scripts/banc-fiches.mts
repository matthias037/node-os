/**
 * Le banc d'essai de l'assistant des marchés publics — le vrai code, de vrais
 * avis du BOAMP, et, sauf `--estimer`, le vrai modèle.
 *
 *   ./ops/banc-fiches.sh --estimer 26-93116 26-98464            ce qui partirait et ce que ça coûterait (GRATUIT)
 *   ./ops/banc-fiches.sh 26-93116 26-98464                      une fiche par avis : un appel chacun (PAYANT)
 *   ./ops/banc-fiches.sh --metier="Agence web…" 26-93116 …      les fiches, puis l'avis « votre métier ? » (PAYANT)
 *   ./ops/banc-fiches.sh --depense                              ce que le banc a dépensé depuis le début (GRATUIT)
 *
 * ═════════════════════════════════════════════════════════════════════
 * CE QU'IL MESURE, ET CE QU'IL NE TOUCHE PAS
 * ═════════════════════════════════════════════════════════════════════
 *
 * La lecture de l'avis (`boamp.ts`, `dossier.ts`), la demande, la consigne,
 * l'appel, la relecture et les garde-fous (`fiche.ts`, `fiche-ia.ts`) sont ceux
 * du produit. Rien n'est lu chez un client, rien n'est écrit en base.
 *
 * ⚠️  UN AVIS = UN APPEL = DE L'ARGENT. Le propriétaire a accordé, le
 *     13/10/2026, « jusqu'à 1 € » pour régler l'assistant sur de vrais avis :
 *     le banc tient son compte d'une fois sur l'autre (`LIVRE`), dit
 *     l'estimation avant chaque appel, et REFUSE tout appel qui ferait passer
 *     le total au-dessus de `PLAFOND_MICROS`. Pour continuer au-delà, il faut
 *     un nouvel accord — et changer ce nombre en le disant.
 *
 * Prendre au moins un avis de chaque formulaire : européen (« Marchés
 * européens »), national (« entre 90 k€ et seuils »), adapté (« <90 k€ »).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { computeCost } from "@/config/llm-pricing";
import { candidats } from "@/config/modeles-ia";
import { annonceEntiere } from "@/lib/marches/boamp";
import { sansLeContact } from "@/lib/marches/contact";
import { lireDossier } from "@/lib/marches/dossier";
import { CONSIGNE_DE_LA_FICHE, CONSIGNE_DE_LA_PERTINENCE, MARCHES_PAR_JUGEMENT, demandeDeLaFiche, demandeDePertinence, metierEnClairPropre, type MarcheAJuger } from "@/lib/marches/fiche";
import { ecrireLaFiche, jugerLesMarches } from "@/lib/marches/fiche-ia";
import { LIBELLES_DE_L_AVIS } from "@/lib/marches/fiche-type";
import { preparerLeCorps } from "@/lib/marches/texte-annonce";
import { PiiShield, findResidualPii } from "@/lib/privacy/pii";

/** Un euro, toutes les fois confondues : l'accord du 13/10/2026. */
const PLAFOND_MICROS = 1_000_000;
/** Le compte du banc, d'une fois sur l'autre. Hors du dépôt : il ne se livre pas. */
const LIVRE = path.join(homedir(), ".config", "nodeos", "banc-fiches.micros");

const lireLivre = (): number => {
  try {
    const n = Number(readFileSync(LIVRE, "utf8").trim());
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
};
const noterAuLivre = (micros: number): void => {
  mkdirSync(path.dirname(LIVRE), { recursive: true });
  writeFileSync(LIVRE, `${Math.round(micros)}\n`);
};

const arguments_ = process.argv.slice(2);
const drapeau = (nom: string) => arguments_.includes(nom);
const valeur = (nom: string) => arguments_.find((a) => a.startsWith(`${nom}=`))?.slice(nom.length + 1);
const ids = arguments_.filter((a) => !a.startsWith("--"));
const centimes = (micros: number) => `${(micros / 10_000).toFixed(3).replace(".", ",")} centime`;
const euros = (micros: number) => `${(micros / 1_000_000).toFixed(4).replace(".", ",")} €`;
const modeleDeTete = candidats("moyen", false)[0]?.id ?? "";

if (drapeau("--depense")) {
  console.log(`Dépensé par ce banc depuis le début : ${euros(lireLivre())} sur ${euros(PLAFOND_MICROS)} accordés.`);
  process.exit(0);
}
if (ids.length === 0) {
  console.error("Donnez au moins un identifiant d'avis (« 26-93116 »).");
  process.exit(1);
}
const payant = !drapeau("--estimer");
if (payant && !process.env.MISTRAL_API_KEY) {
  console.error("Aucune clé de fournisseur : lancez ./ops/banc-fiches.sh, qui la lit sans l'afficher.");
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
/** Ce que le modèle a rendu, TEL QUEL — avant toute relecture. */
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

let livre = lireLivre();
let depense = 0;
const coutDepuis = (rang: number) => appels.slice(rang).reduce((s, a) => s + computeCost(a.modele, a.envoyes, a.recus).costMicros, 0);
/** Compte ce qui vient d'être dépensé, et l'écrit AUSSITÔT : un banc interrompu ne perd pas son compte. */
const compter = (rang: number): number => {
  const cout = coutDepuis(rang);
  depense += cout;
  livre += cout;
  noterAuLivre(livre);
  return cout;
};
const permis = (estime: number): boolean => {
  if (livre + estime <= PLAFOND_MICROS) return true;
  console.log(`   ✋ plafond : ${euros(livre)} déjà dépensés + ~${centimes(estime)} dépasserait ${euros(PLAFOND_MICROS)} — rien n'est appelé.`);
  return false;
};

const fiches: (MarcheAJuger & { id: string })[] = [];

for (const id of ids) {
  // Le BOAMP refuse parfois une lecture : l'avis est passé, le banc continue — et son compte reste juste.
  const entiere = await annonceEntiere(id).catch((err: unknown) => {
    console.log(`\n══ ${id} : le BOAMP n'a pas répondu (${(err as Error).message})`);
    return undefined;
  });
  if (entiere === undefined) continue;
  if (!entiere) {
    console.log(`\n══ ${id} : introuvable au BOAMP`);
    continue;
  }
  const { annonce, corps } = entiere;
  const dossier = lireDossier(corps);
  const demande = sansLeContact(demandeDeLaFiche(annonce, dossier), dossier.contact);
  const bouclier = new PiiShield();
  const masque = bouclier.maskMessages([{ role: "user", content: demande }])[0].content;

  console.log(`\n══ ${id} — ${annonce.famille || "?"} — ${annonce.objet.slice(0, 110)}`);
  console.log(`   demande : ${demande.length} caractères (l'avis mis à plat en ferait ${preparerLeCorps(corps).texte.length}) ; masqué par le bouclier : ${bouclier.size} ; envoi ${findResidualPii(masque).length > 0 ? "BLOQUÉ par le garde-fou" : "admis par le garde-fou"}`);
  if (drapeau("--texte")) console.log(`\n${masque}\n`);

  const estime = computeCost(modeleDeTete, Math.round((CONSIGNE_DE_LA_FICHE.length + masque.length) / 3.2), 140).costMicros;
  if (!payant) {
    console.log(`   estimation : ~${centimes(estime)} sur ${modeleDeTete} — rien n'a été appelé.`);
    continue;
  }
  if (!permis(estime)) continue;

  const avant = appels.length;
  const debut = Date.now();
  try {
    const fiche = await ecrireLaFiche({ annonce, corps, tenantId: "banc" });
    const cout = compter(avant);
    console.log(`   ✔ ${Date.now() - debut} ms — ${appels.slice(avant).map((a) => `${a.modele} (${a.statut}) ${a.envoyes}+${a.recus} jetons`).join(" ; ")} — ${centimes(cout)}`);
    console.log(`   Titre    : ${fiche.titre}`);
    console.log(`   En clair : ${fiche.enClair}`);
    console.log(`   Pour qui : ${fiche.pourQui || "—"}`);
    console.log(`   Faits (lus par le code) : montant « ${fiche.faits.montant || "—"} », durée « ${fiche.faits.duree || "—"} », ${fiche.faits.lots} lot(s), jugement « ${fiche.faits.jugement.valeur || "—"} » ${fiche.faits.jugement.precision}${fiche.faits.visite ? ", VISITE obligatoire" : ""}`);
    fiches.push({ id, titre: fiche.titre, enClair: fiche.enClair, pourQui: fiche.pourQui, motsCles: annonce.descripteurs.map((d) => d.libelle) });
  } catch (err) {
    const cout = compter(avant);
    const e = err as Error & { transitoire?: boolean };
    console.log(`   ✖ ${e.name} : ${e.message}${e.transitoire ? " (un nouvel essai peut réussir)" : ""} — ${Date.now() - debut} ms, ${centimes(cout)}`);
    for (const brut of bruts.slice(avant)) console.log(`   brut : ${brut.replace(/\n/g, "⏎").slice(0, 900)}`);
  }
}

// ── « Votre métier ? » : `--metier="…"` ─────────────────────────────────────
const phrase = metierEnClairPropre(valeur("--metier") ?? "");
if (payant && phrase && fiches.length > 0) {
  const metier = { phrase, metiers: (valeur("--coches") ?? "").split(",").map((m) => m.trim()).filter(Boolean) };
  console.log(`\n══ Votre métier ? — « ${phrase} »${metier.metiers.length > 0 ? ` ; cochés : ${metier.metiers.join(", ")}` : ""}`);
  for (let i = 0; i < fiches.length; i += MARCHES_PAR_JUGEMENT) {
    const paquet = fiches.slice(i, i + MARCHES_PAR_JUGEMENT);
    const demande = demandeDePertinence(metier, paquet);
    const estime = computeCost(modeleDeTete, Math.round((CONSIGNE_DE_LA_PERTINENCE.length + demande.length) / 3.2), 40 * paquet.length).costMicros;
    if (drapeau("--texte")) console.log(`\n${demande}\n`);
    if (!permis(estime)) break;
    const avant = appels.length;
    const debut = Date.now();
    try {
      const avis = await jugerLesMarches({ metier, marches: paquet, tenantId: "banc" });
      const cout = compter(avant);
      console.log(`   ✔ ${paquet.length} marchés en ${Date.now() - debut} ms — ${appels.slice(avant).map((a) => `${a.modele} ${a.envoyes}+${a.recus} jetons`).join(" ; ")} — ${centimes(cout)} (${centimes(cout / paquet.length)} par marché)`);
      paquet.forEach((f, k) => console.log(`   ${f.id.padEnd(9)} ${(avis[k] ? LIBELLES_DE_L_AVIS[avis[k].avis] : "— (pas d'avis)").padEnd(17)} ${f.titre.slice(0, 60).padEnd(60)} | ${avis[k]?.raison ?? ""}`));
    } catch (err) {
      const cout = compter(avant);
      console.log(`   ✖ ${(err as Error).message} — ${centimes(cout)}`);
      for (const brut of bruts.slice(avant)) console.log(`   brut : ${brut.replace(/\n/g, "⏎").slice(0, 900)}`);
    }
  }
}

if (payant) console.log(`\nDépense de cette fois : ${centimes(depense)} (${appels.length} appel(s)). Depuis le début du banc : ${euros(livre)} sur ${euros(PLAFOND_MICROS)} accordés.`);
