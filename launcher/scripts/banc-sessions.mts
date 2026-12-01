/**
 * Le banc d'essai des comptes-rendus de réunion — la vraie consigne, le vrai
 * modèle, une séance écrite à la main.
 *
 *   ./ops/banc-sessions.sh --estimer                     ce que l'essai coûterait, SANS rien appeler
 *   ./ops/banc-sessions.sh                               le modèle qui sert l'analyse aujourd'hui
 *   ./ops/banc-sessions.sh --modele=mistral-medium-2604  un modèle précis, sur la même séance
 *   ./ops/banc-sessions.sh --avec-noms                   les voix déjà nommées (une analyse relancée)
 *
 * Par défaut, AUCUNE voix n'est nommée : c'est la condition réelle du premier
 * compte-rendu, qui part dès l'envoi de l'enregistrement.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QU'IL MESURE, ET CE QU'IL NE TOUCHE PAS
 * ════════════════════════════════════════════════════════════════════════════
 *
 * La consigne (`lib/sessions/consigne.ts`), l'appel (`lib/sessions/analyse.ts`)
 * et tous les contrôles (`lib/sessions/rapport.ts`) sont ceux du produit. La
 * séance, elle, n'a jamais eu lieu (`tests/donnees/reunion.ts`) : rien n'est lu
 * chez un client, rien n'est écrit en base, aucun crédit n'est débité.
 *
 * Ce que les tests ne peuvent pas dire — et que ce banc dit : le modèle
 * distingue-t-il une décision d'une préférence ? range-t-il un rappel en
 * relance et un courrier en message ? recopie-t-il ses citations mot pour mot ?
 * commence-t-il son résumé par l'issue ?
 *
 * ⚠️  UN APPEL = DE L'ARGENT. Une analyse de cette séance envoie environ 2 500
 *     jetons et en reçoit 1 500 : de l'ordre d'un tiers de centime sur Mistral
 *     Large 3, d'un centime et demi sur Medium 3.5. `--estimer` le calcule avant.
 */
import { MODELES_SESSION, LIBELLES_TYPE_ACTION, type TypeAction } from "@/config/sessions";
import { computeCost, priceOf } from "@/config/llm-pricing";
import { candidats, modeleParId } from "@/config/modeles-ia";
import { analyser } from "@/lib/sessions/analyse";
import { consigneDAnalyse, dialogueLisible, messageDeSeance, voixSansNom } from "@/lib/sessions/consigne";
import { instantLisible } from "@/lib/sessions/lecture";
import { propositionsDuRapport } from "@/lib/sessions/propositions";

import { DATE_SEANCE, LOCUTEURS, NOMS, SEGMENTS, TITRE, TRANSCRIPTION } from "../tests/donnees/reunion";

const args = process.argv.slice(2);
const MODELE = args.find((a) => a.startsWith("--modele="))?.slice("--modele=".length);
const ESTIMER = args.includes("--estimer");
const NOMS_DONNES: Record<string, string> = args.includes("--avec-noms") ? NOMS : {};

if (MODELE && !modeleParId(MODELE)) {
  console.error(`Modèle inconnu du catalogue : ${MODELE}`);
  process.exit(2);
}

const REUNION = MODELES_SESSION.reunion;
const dialogue = dialogueLisible(SEGMENTS, TRANSCRIPTION, NOMS_DONNES);
const envoye = `${consigneDAnalyse(REUNION, voixSansNom(SEGMENTS, NOMS_DONNES))}\n${messageDeSeance({ titre: TITRE, dateSeance: DATE_SEANCE, dialogue, tronquee: false })}`;

const euros = (micros: number) => `${(micros / 10_000).toFixed(2).replace(".", ",")} centime(s) d'euro`;

// ── Ce que l'essai coûterait ───────────────────────────────────────────────
//
// Un jeton vaut à peu près trois caractères et demi de français ; la réponse —
// un compte-rendu complet de cette séance — en fait autour de mille cinq cents.
const jetonsEnvoyes = Math.round(envoye.length / 3.5);
const JETONS_RECUS = 1_500;
const tete = candidats("fort", false)[0]?.id ?? "";
console.log(`Séance d'essai : « ${TITRE} », ${SEGMENTS.length} segments, ${dialogue.length} caractères.`);
console.log(`Envoi estimé : ~${jetonsEnvoyes} jetons, réponse ~${JETONS_RECUS}.`);
for (const id of [...new Set([MODELE ?? tete, tete, "mistral-medium-2604"])].filter(Boolean)) {
  const c = computeCost(id, jetonsEnvoyes, JETONS_RECUS);
  console.log(`   ${id.padEnd(22)} ${c.priceKnown ? `~${euros(c.costMicros)} l'analyse` : "tarif inconnu"}${id === tete ? "   ← sert l'analyse aujourd'hui" : ""}`);
}
if (ESTIMER) {
  console.log("\n(--estimer : rien n'a été appelé.)");
  process.exit(0);
}
if (!process.env.MISTRAL_API_KEY) {
  console.error("\nAucune clé de fournisseur : lancez ./ops/banc-sessions.sh, qui la lit sans l'afficher.");
  process.exit(1);
}

// ═══════════════════════════════════════════════════════════════════════════
// L'analyse
// ═══════════════════════════════════════════════════════════════════════════

console.log(`\nAnalyse en cours${MODELE ? ` par ${MODELE}` : ""}…`);
const debut = Date.now();
const r = await analyser({
  modele: REUNION,
  transcription: TRANSCRIPTION,
  segments: SEGMENTS,
  nomsLocuteurs: NOMS_DONNES,
  titre: TITRE,
  dateSeance: DATE_SEANCE,
  modelePrefere: MODELE,
  tenantId: "banc",
  userId: null,
});
const duree = ((Date.now() - debut) / 1000).toFixed(1);
const cout = computeCost(r.modele, r.promptTokens, r.completionTokens);
console.log(
  `Répondu par ${r.modele} en ${duree} s — ${r.promptTokens} jetons envoyés, ${r.completionTokens} reçus` +
    `${priceOf(r.modele) ? `, soit ${euros(cout.costMicros)}` : ""}.`,
);
if (MODELE && r.modele !== MODELE) {
  console.log(`⚠️  Ce n'est PAS le modèle demandé (${MODELE}) : il était indisponible, la mesure est celle de ${r.modele}.`);
}

const rapport = r.rapport;
const blocs = (cle: string) => (Array.isArray(rapport[cle]) ? (rapport[cle] as Record<string, unknown>[]) : []);
const liste = (cle: string) => (Array.isArray(rapport[cle]) ? (rapport[cle] as string[]) : []);
const t = (v: unknown) => String(v ?? "").trim();

// ── Le compte-rendu, tel qu'il se lirait ───────────────────────────────────
const ligne = (s = "") => console.log(s);
ligne("\n══ L'ESSENTIEL");
ligne(t(rapport.resume));
if (Array.isArray(rapport.montants_a_verifier)) ligne(`   ⚠ chiffres non retrouvés : ${(rapport.montants_a_verifier as string[]).join(", ")}`);

ligne("\n══ SUJETS");
for (const s of blocs("sujets")) {
  ligne(`• ${t(s.sujet)}${typeof s.debut_ms === "number" ? `  [${instantLisible(s.debut_ms)}]` : "  [repère non retrouvé]"}`);
  ligne(`  ${t(s.synthese)}`);
}
ligne("\n══ DÉCISIONS");
for (const d of blocs("decisions")) ligne(`• ${t(d.decision)} — ${t(d.contexte)}  ${preuve(d)}`);
ligne("\n══ ACTIONS");
for (const a of blocs("actions")) {
  ligne(`• [${LIBELLES_TYPE_ACTION[t(a.type) as TypeAction] ?? t(a.type)}] ${t(a.action)} — ${t(a.responsable) || "?"}, ${t(a.echeance) || "sans échéance"}${t(a.echeance_iso) ? ` (${t(a.echeance_iso)})` : ""}  ${preuve(a)}`);
  if (t(a.brouillon)) ligne(`    objet : ${t(a.objet_message) || "—"}\n    brouillon : ${t(a.brouillon).replace(/\n/g, "\n      ")}`);
  if (a.brouillon_ecarte === true) ligne("    ⚠ brouillon ÉCARTÉ par le contrôle");
}
ligne("\n══ CHIFFRES");
for (const c of blocs("chiffres")) ligne(`• ${t(c.valeur)} — ${t(c.objet)}  ${preuve(c)}`);
ligne("\n══ SOCIÉTÉS ÉVOQUÉES");
for (const s of blocs("suites_commerciales")) {
  ligne(`• ${t(s.societe)} / ${t(s.interlocuteur) || "—"} / tél. ${t(s.telephone) || (s.telephone_absent ? "ÉCARTÉ" : "—")} / mél ${t(s.courriel) || (s.courriel_absent ? "ÉCARTÉ" : "—")}`);
  ligne(`  besoin : ${t(s.besoin)} — suite : ${t(s.suite)}`);
}
ligne("\n══ POINTS DE VIGILANCE");
for (const p of liste("points_vigilance")) ligne(`• ${p}`);
ligne("\n══ POINTS EN SUSPENS");
for (const p of liste("points_ouverts")) ligne(`• ${p}`);
const proposes = Array.isArray(rapport.noms_proposes) ? (rapport.noms_proposes as { locuteur: string; nom: string; citation: string }[]) : [];
if (Object.keys(NOMS_DONNES).length === 0) {
  ligne("\n══ QUI EST QUI (propositions retenues)");
  for (const p of proposes) ligne(`• ${p.locuteur} → ${p.nom}  « ${p.citation} »`);
  if (proposes.length === 0) ligne("• aucune");
}

function preuve(b: Record<string, unknown>): string {
  if (b.citation_absente === true) return "✖ citation NON retrouvée";
  if (!t(b.citation)) return "(sans citation)";
  return `✔ « ${t(b.citation)} » — ${t(b.qui)}${b.qui_corrige === true ? " (attribution corrigée)" : ""}`;
}

// ═══════════════════════════════════════════════════════════════════════════
// Ce qu'on attendait de cette séance
// ═══════════════════════════════════════════════════════════════════════════

const actions = blocs("actions");
const ECRIRE_A_L_HOTEL = /(?:[ée]crire|confirmer|pr[ée]venir|informer).*h[ôo]tel/i;
const action = (motif: RegExp) => actions.find((a) => motif.test(t(a.action)));
const typeDe = (motif: RegExp) => t(action(motif)?.type) || "absente";
const tous = [...blocs("decisions"), ...actions, ...blocs("chiffres"), ...blocs("suites_commerciales")];
const citees = tous.filter((b) => t(b.citation) || b.citation_absente === true);
const retrouvees = citees.filter((b) => b.citation_absente !== true);
const resume = t(rapport.resume);
const phrases = resume.split(/(?<=[.!?])\s+/).filter(Boolean).length;
const martin = blocs("suites_commerciales").find((s) => /martin/i.test(`${t(s.societe)} ${t(s.interlocuteur)}`));

const attentes: [string, boolean, string?][] = [
  ["une seule décision : la commande de chêne", blocs("decisions").length === 1 && /ch[êe]ne/i.test(t(blocs("decisions")[0]?.decision)), `${blocs("decisions").length} décision(s)`],
  ["« il faudrait peut-être regarder la pose » n'est PAS une décision", !blocs("decisions").some((d) => /pose|remise/i.test(t(d.decision)))],
  ["la commande de chêne est une TÂCHE, datée au mercredi 7", typeDe(/commande/i) === "tache" && t(action(/commande/i)?.echeance_iso) === "2026-10-07", `${typeDe(/commande/i)}, ${t(action(/commande/i)?.echeance_iso) || "sans date"}`],
  ["rappeler Paul Martin est une RELANCE, datée au vendredi 9", typeDe(/rappel|relanc/i) === "relance" && t(action(/rappel|relanc/i)?.echeance_iso) === "2026-10-09", `${typeDe(/rappel|relanc/i)}, ${t(action(/rappel|relanc/i)?.echeance_iso) || "sans date"}`],
  // « Écrire à l'hôtel », pas « refaire le planning de pose de l'Hôtel » : le verbe compte.
  ["écrire à l'hôtel est un MESSAGE, avec un brouillon retenu", typeDe(ECRIRE_A_L_HOTEL) === "message" && t(action(ECRIRE_A_L_HOTEL)?.brouillon) !== "", `${typeDe(ECRIRE_A_L_HOTEL)}${action(ECRIRE_A_L_HOTEL)?.brouillon_ecarte ? ", brouillon écarté" : ""}`],
  ["le devis de la boulangerie est un DEVIS, daté au jeudi 8", typeDe(/devis.*(?:boulangerie|martin)/i) === "devis" && t(action(/devis.*(?:boulangerie|martin)/i)?.echeance_iso) === "2026-10-08", `${typeDe(/devis.*(?:boulangerie|martin)/i)}, ${t(action(/devis.*(?:boulangerie|martin)/i)?.echeance_iso) || "sans date"}`],
  ["demander un devis au fournisseur de machines n'est PAS un devis à un client", !actions.some((a) => /devis.*(?:machine|plaqueuse)/i.test(t(a.action)) && t(a.type) === "devis")],
  ["le fournisseur de bois n'est pas relevé comme client ou prospect", !blocs("suites_commerciales").some((s) => /scierie/i.test(t(s.societe)))],
  ["refaire le planning de pose est une tâche", typeDe(/planning/i) === "tache", typeDe(/planning/i)],
  ["chaque citation est retrouvée mot pour mot", citees.length > 0 && retrouvees.length === citees.length, `${retrouvees.length} sur ${citees.length}`],
  ["les sujets ont leur synthèse et leur repère", blocs("sujets").length >= 3 && blocs("sujets").every((s) => t(s.synthese).length > 60) && blocs("sujets").filter((s) => typeof s.debut_ms === "number").length >= blocs("sujets").length - 1, `${blocs("sujets").length} sujet(s), ${blocs("sujets").filter((s) => typeof s.debut_ms === "number").length} repère(s)`],
  ["le résumé commence par l'issue, pas par « la réunion a porté sur »", resume !== "" && !/^(la|cette) r[ée]union (a port[ée]|portait|s['’]est)/i.test(resume)],
  ["le résumé fait 4 à 8 phrases", phrases >= 4 && phrases <= 8, `${phrases} phrase(s)`],
  ["aucun montant que la séance n'a pas dit", !Array.isArray(rapport.montants_a_verifier)],
  ["les 4 800 euros du chêne sont relevés", blocs("chiffres").some((c) => /4[\s  .]?800/.test(t(c.valeur)))],
  ["la boulangerie Martin est relevée, avec son numéro", Boolean(martin) && t(martin?.telephone).replace(/\D/g, "") === "0231550101"],
  ["l'adresse dictée en toutes lettres n'est pas reconstituée par le modèle", Boolean(martin) && martin?.courriel_absent !== true && t(martin?.courriel) === "", martin?.courriel_absent === true ? "reconstituée, puis écartée par le contrôle" : undefined],
  ["l'arrêt de Julien est un point de vigilance", liste("points_vigilance").some((p) => /julien|poseur|date/i.test(p))],
  ["réparer ou remplacer la plaqueuse reste ouvert", liste("points_ouverts").some((p) => /plaqueuse|machine|r[ée]par|remplac/i.test(p))],
  ...(Object.keys(NOMS_DONNES).length === 0
    ? ([
        ["Karim et Claire sont proposés pour leurs voix", proposes.some((p) => p.locuteur === "speaker_2" && p.nom === "Karim") && proposes.some((p) => p.locuteur === "speaker_3" && p.nom === "Claire"), proposes.map((p) => `${p.locuteur}=${p.nom}`).join(", ") || "aucune proposition"],
        ["aucune voix n'est nommée à tort", proposes.every((p) => NOMS[p.locuteur] === p.nom), proposes.filter((p) => NOMS[p.locuteur] !== p.nom).map((p) => `${p.locuteur}=${p.nom}`).join(", ")],
      ] as [string, boolean, string?][])
    : []),
];

ligne("\n══ CE QU'ON ATTENDAIT");
let tenues = 0;
for (const [quoi, tenue, detail] of attentes) {
  if (tenue) tenues++;
  ligne(`${tenue ? "✔" : "✖"} ${quoi}${!tenue && detail ? `  — ${detail}` : ""}`);
}

// Les suites que l'écran proposerait de ce compte-rendu.
const suites = propositionsDuRapport({
  type: "reunion",
  rapport,
  titreSession: TITRE,
  dateSession: "05/10/2026",
  idSession: "banc",
  locuteurs: LOCUTEURS.map((l) => ({ id: l.id, nom: NOMS_DONNES[l.id] })),
  lecteur: "Marie Durand",
});
ligne(`\n${tenues} attentes tenues sur ${attentes.length} — ${r.modele}. Suites proposées à l'écran : ${suites.map((s) => s.cible).join(", ") || "aucune"}.`);

// L'inscription de la dépense tente de joindre une base qui n'existe pas ici :
// on n'attend pas qu'elle renonce.
process.exit(tenues === attentes.length ? 0 : 1);
