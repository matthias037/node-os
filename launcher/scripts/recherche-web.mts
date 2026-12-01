/**
 * La recherche de contacts, rejouée sur le VRAI web — sans modèle, sans compte.
 *
 *   ./ops/recherche-web.sh "Bayeux" "journal local Bayeux" "presse hebdomadaire Bessin"
 *   DETAIL=1 ./ops/recherche-web.sh "Caen" "menuisier Caen"      (chaque page lue)
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE SCRIPT EXISTE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le banc d'essai (`banc-agent.mts`) mesure le MODÈLE devant un web simulé :
 * quatre journaux bien rangés, qui répondent toujours. Il ne dit rien de ce que
 * le vrai web rend — et c'est là que l'outil s'est révélé faible. Le 04/10/2026,
 * « les journaux autour de Bayeux », rejoué ici : huit sites lus, UN utile ;
 * quatre annuaires en 403, un journal du Nord, le vrai site du journal jamais
 * ouvert. Puis le moteur s'est fermé (« 202 ») pour près d'une heure.
 *
 * Rien de cela ne se voit dans un test : il faut regarder ce que le moteur et
 * les sites répondent, AVANT de régler quoi que ce soit du côté du modèle.
 *
 * ── Ce que ce script fait, et ne fait pas ─────────────────────────────────
 *
 *   FAIT     les vraies recherches, les vraies lectures de pages, par le même
 *            code que l'outil « trouver_des_contacts » : ce qui s'affiche est ce
 *            que l'agent recevrait.
 *   NE FAIT  aucun appel à un modèle, aucune écriture, aucun envoi. Il ne lit
 *   PAS      que des pages publiques, en se nommant (voir `web/acces.ts`).
 *
 * ⚠️  Il CONSOMME le quota du moteur de recherche, partagé par tout le poste :
 *     trois requêtes par passage. Deux ou trois passages, pas dix.
 */
import { rechercheAvecEtat } from "@/lib/web-search";
import { telecharger } from "@/lib/web/acces";
import { MoteurIndisponibleError, trouverDesContacts, type Chercheur, type Lecteur } from "@/lib/atelier/outils/web";

const [lieu, ...recherches] = process.argv.slice(2);
if (!lieu || recherches.length === 0) {
  console.error('Usage : ./ops/recherche-web.sh "<lieu>" "<requête>" ["<seconde requête>"]');
  process.exit(2);
}
const DETAIL = process.env.DETAIL === "1";
let recherchesFaites = 0;
let pagesLues = 0;

const chercher: Chercheur = async (requete) => {
  const debut = Date.now();
  recherchesFaites += 1;
  const r = await rechercheAvecEtat(requete);
  console.log(
    `── moteur : « ${requete} » → ${r.refuse ? "AUCUNE RÉPONSE (le moteur refuse)" : `${r.resultats.length} résultat(s)`} en ${Date.now() - debut} ms`,
  );
  if (DETAIL) for (const x of r.resultats) console.log(`   · ${x.title.slice(0, 70)}  ${x.url}`);
  // Les moteurs bloquent les rafales : la même pause que le produit.
  await new Promise((ok) => setTimeout(ok, 2500));
  if (r.refuse) throw new MoteurIndisponibleError();
  return r.resultats.map((x) => ({ titre: x.title, adresse: x.url, extrait: x.snippet }));
};

const lire: Lecteur = async (url) => {
  const debut = Date.now();
  pagesLues += 1;
  try {
    const page = await telecharger(url);
    if (DETAIL) console.log(`   lu  ${url}  (${page.corps.length} car., ${Date.now() - debut} ms)`);
    return { adresse: page.adresse, corps: page.corps };
  } catch (err) {
    if (DETAIL) console.log(`   ✖   ${url}  — ${err instanceof Error ? err.message : String(err)}`);
    throw err;
  }
};

const debut = Date.now();
let r;
try {
  r = await trouverDesContacts(
    { recherches, lieu, consigne: process.env.CONSIGNE ?? "Trouve-moi leurs adresses de contact." },
    { chercher, lire },
  );
} catch (err) {
  if (err instanceof MoteurIndisponibleError) {
    console.log("\nLe moteur de recherche ne répond pas : rien n'a été cherché. Réessayez dans une heure.");
    process.exit(3);
  }
  throw err;
}

const d = r.donnee as {
  nombre: number;
  avec_adresse_publiee: number;
  annuaires_ecartes?: number;
  sites_non_lus?: { nom: string; site: string; motif: string }[];
  contacts: {
    nom: string;
    site: string;
    adresses_email: unknown;
    telephones?: string[];
    lieu_mentionne?: boolean;
    aussi_lu_sur?: string[];
    alerte?: string;
  }[];
  constat?: string;
};

console.log(
  `\n══ ${d.nombre} site(s) lu(s) en ${Math.round((Date.now() - debut) / 1000)} s — ${d.avec_adresse_publiee} avec une adresse où écrire` +
    ` — ${recherchesFaites} recherche(s), ${pagesLues} page(s) lue(s), ${d.annuaires_ecartes ?? 0} annuaire(s) écarté(s)\n`,
);
for (const c of d.contacts) {
  const adresses = Array.isArray(c.adresses_email)
    ? (c.adresses_email as { adresse: string; lue_pres_de?: string; usage?: string; page: string }[])
        .map(
          (a) =>
            `\n       ${a.adresse}${a.usage ? "  [réservée ou nominative]" : ""}  ← ${a.page}` +
            (a.lue_pres_de ? `\n         (près de : ${a.lue_pres_de.slice(0, 80)})` : ""),
        )
        .join("")
    : `  ${String(c.adresses_email)}`;
  console.log(
    `• ${c.nom}\n    ${c.site}\n    lieu : ${c.lieu_mentionne ?? "—"}   tél : ${(c.telephones ?? []).join(", ") || "—"}` +
      `${c.aussi_lu_sur?.length ? `\n    aussi lu sur : ${c.aussi_lu_sur.join(" , ")}` : ""}${c.alerte ? "\n    ALERTE : passage retiré" : ""}\n    adresses :${adresses}`,
  );
}
for (const n of d.sites_non_lus ?? []) console.log(`✖ non lu : ${n.nom.slice(0, 60)}  ${n.site}  — ${n.motif}`);
if (d.constat) console.log(`\nconstat : ${d.constat}`);
console.log(`\nCe que la personne lit sous l'étape : ${r.resume}`);
if (r.avertissement) console.log(`Ce dont elle est prévenue : ${r.avertissement}`);
