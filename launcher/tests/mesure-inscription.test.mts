import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  AUTRE,
  DIRECT,
  LIBELLES_SOURCES,
  PROVENANCES_PAR_JOUR,
  estUnRobot,
  libelleDeSource,
  sourceDeLaVisite,
  sourceRecevable,
} from "@/lib/audience/source";
import { CLE_INTERNE, CLE_PROVENANCE, campagneDe, hoteDe } from "@/lib/audience/onglet";
import { CHEMINS_PUBLICS, LIBELLES_CHEMINS } from "@/lib/audience/chemins";
import { ETAPES_INSCRIPTION, LIBELLES_REFUS, MESURE_FIABLE_DEPUIS, motifDeRefusFournisseur } from "@/lib/admin/mesure";
import { COOKIES_PAR_FINALITE, FINALITES } from "@/lib/rgpd/consentement";
import sitemap from "@/app/sitemap";

/**
 * Mesurer l'inscription JUSTE.
 *
 * ── Ce que l'écran d'exploitation affichait le 11/10/2026 ───────────────────
 *
 * « 0. Adresse e-mail : 39, −74 % », lu comme « 29 personnes sur 39 abandonnent
 * à la saisie de leur adresse ». L'étape 0 est notée à l'OUVERTURE de la page :
 * le chiffre mélangeait les curieux, nos propres visites et des robots avec
 * ceux qui avaient réellement essayé ; les refus n'étaient comptés nulle part ;
 * et rien ne disait d'où venaient les visiteurs.
 *
 * Ces tests tiennent ce qui ne demande pas de base : le rangement des
 * provenances (rien de bavard, rien d'inventé), l'écart des robots et de nos
 * propres navigateurs, et le fait que chaque refus du parcours est compté.
 * La base elle-même est éprouvée par `scripts/essai-mesure.mts`.
 */

const lire = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
const SITE = "node-os.fr";
const de = (referent: string, campagne?: string) => sourceDeLaVisite({ referent, campagne, site: SITE });

describe("d'où vient une visite", () => {
  test("sans site d'origine, c'est un accès direct", () => {
    for (const rien of ["", "   ", undefined, null, 42]) {
      assert.equal(sourceDeLaVisite({ referent: rien, site: SITE }), DIRECT, String(rien));
    }
  });

  test("venir d'une de nos pages n'est pas une provenance", () => {
    for (const nous of ["node-os.fr", "www.node-os.fr", "NODE-OS.FR", "atelier-du-pont.node-os.fr", "node-os.fr:443"]) {
      assert.equal(de(nous), DIRECT, nous);
    }
    // Un domaine qui FINIT comme le nôtre sans l'être en est une.
    assert.equal(de("faux-node-os.fr"), "faux-node-os.fr");
  });

  test("moteurs et réseaux portent UN nom, quel que soit le sous-domaine ou le pays", () => {
    const attendus: Record<string, string> = {
      "www.google.com": "google",
      "www.google.fr": "google",
      "news.google.com": "google",
      "google.co.uk": "google",
      "mail.google.com": "gmail",
      "www.bing.com": "bing",
      "duckduckgo.com": "duckduckgo",
      "www.qwant.com": "qwant",
      "www.ecosia.org": "ecosia",
      "fr.search.yahoo.com": "yahoo",
      "www.linkedin.com": "linkedin",
      "lnkd.in": "linkedin",
      "com.linkedin.android": "linkedin",
      "l.facebook.com": "facebook",
      "m.facebook.com": "facebook",
      "l.instagram.com": "instagram",
      "t.co": "x",
      "x.com": "x",
      "twitter.com": "x",
      "www.youtube.com": "youtube",
      "youtu.be": "youtube",
      "web.whatsapp.com": "whatsapp",
      "chatgpt.com": "chatgpt",
      "www.perplexity.ai": "perplexity",
      "claude.ai": "claude",
    };
    for (const [hote, nom] of Object.entries(attendus)) assert.equal(de(hote), nom, hote);
    // Chaque nom rendu a son libellé lisible.
    for (const nom of new Set(Object.values(attendus))) assert.ok(LIBELLES_SOURCES[nom], nom);
  });

  test("⚠️  un domaine qui RESSEMBLE à un moteur n'est pas pris pour lui", () => {
    for (const faux of ["google.evil.fr", "notgoogle.com", "linkedin.com.arnaque.fr", "xx.com", "fakex.com"]) {
      assert.equal(de(faux), faux, faux);
    }
  });

  test("un site inconnu est gardé sous son nom de domaine — c'est lui qu'on veut voir", () => {
    assert.equal(de("www.annuaire-artisans.fr"), "annuaire-artisans.fr");
    assert.equal(de("blog.capeb.fr"), "blog.capeb.fr");
    assert.equal(de("Node-Tech.EU"), "node-tech.eu");
  });

  test("ce qui n'est ni un domaine ni une étiquette devient « autre », jamais un texte libre", () => {
    for (const brut of ["localhost", "192.168.1.10", "un texte bavard", "<script>", "a".repeat(80) + ".fr", "exemple.fr/page?q=secret", "c:forge"]) {
      assert.equal(de(brut), AUTRE, brut);
    }
    // Un VRAI nom de domaine, mais plus long que ce que la base admet (40
    // caractères) : écrit tel quel, il ferait échouer le comptage de la visite.
    const long = "un-sous-domaine-vraiment-long.un-site-au-nom-interminable.fr";
    assert.ok(long.length > 40);
    assert.equal(de(long), AUTRE);
  });

  test("l'étiquette d'un de nos liens prime sur le site où il a été cliqué", () => {
    assert.equal(de("www.linkedin.com", "capeb-71"), "c:capeb-71");
    assert.equal(de("", "  Salon-Batimat "), "c:salon-batimat");
    // Une étiquette qui n'en est pas une est ignorée : le site d'origine reprend la main.
    for (const fausse of ["avec espace", "é", "a/b", "x".repeat(40), "", "c:double"]) {
      assert.equal(de("www.linkedin.com", fausse), "linkedin", fausse);
    }
  });

  test("tout ce qui est rendu est admis par la base, et recevable tel quel", () => {
    const ADMISE = /^[a-z0-9][a-z0-9.:-]{0,39}$/;
    const rendus = [de(""), de("www.google.fr"), de("annuaire-artisans.fr"), de("x", "capeb-71"), de("<script>"), de("a".repeat(80) + ".fr")];
    for (const r of rendus) {
      assert.match(r, ADMISE, r);
      assert.ok(sourceRecevable(r), r);
    }
    for (const non of ["", "Google", "un texte", "c:", "c:Avec Majuscule", "https://exemple.fr", 12, null, "a".repeat(41)]) {
      assert.equal(sourceRecevable(non), false, String(non));
    }
  });

  test("le libellé d'une provenance : celui de la table, « Lien … » pour une étiquette, sinon le domaine", () => {
    assert.equal(libelleDeSource("google"), "Google");
    assert.equal(libelleDeSource(DIRECT), "Accès direct");
    assert.equal(libelleDeSource(AUTRE), "Autres");
    assert.equal(libelleDeSource("c:capeb-71"), "Lien « capeb-71 »");
    assert.equal(libelleDeSource("annuaire-artisans.fr"), "annuaire-artisans.fr");
    assert.equal(PROVENANCES_PAR_JOUR, 40);
  });
});

describe("ce que le navigateur envoie", () => {
  test("d'une adresse d'origine, seul le nom d'hôte sort — jamais la page, jamais la recherche", () => {
    assert.equal(hoteDe("https://www.google.com/search?q=logiciel+devis+artisan"), "www.google.com");
    assert.equal(hoteDe("https://www.linkedin.com/feed/update/urn:li:activity:123/"), "www.linkedin.com");
    assert.equal(hoteDe("android-app://com.linkedin.android/"), "com.linkedin.android");
    for (const rien of ["", null, undefined, "pas une adresse"]) assert.equal(hoteDe(rien), "", String(rien));
  });

  test("l'étiquette du lien : la nôtre (`s`) d'abord, `utm_source` ensuite", () => {
    assert.equal(campagneDe("?s=capeb-71"), "capeb-71");
    assert.equal(campagneDe("?utm_source=lettre-octobre&utm_medium=email"), "lettre-octobre");
    assert.equal(campagneDe("?s=capeb-71&utm_source=autre"), "capeb-71");
    assert.equal(campagneDe(""), "");
    assert.equal(campagneDe("?s=" + "x".repeat(200)).length, 40, "bornée avant de partir");
  });

  test("les deux clés de stockage sont celles que la page « Cookies » annonce", () => {
    const annonces = COOKIES_PAR_FINALITE.mesureInterne.map((c) => c.nom);
    assert.ok(annonces.includes(CLE_PROVENANCE), CLE_PROVENANCE);
    assert.ok(annonces.includes(CLE_INTERNE), CLE_INTERNE);
    assert.equal(CLE_PROVENANCE, "nodeos_source");
    assert.equal(CLE_INTERNE, "nodeos_interne");
    // Ce que garde l'onglet y est dit pour ce qu'il est : il part avec l'onglet.
    for (const nom of ["nodeos_parcours", "nodeos_source"]) {
      assert.equal(COOKIES_PAR_FINALITE.mesureInterne.find((c) => c.nom === nom)?.duree, "Jusqu'à la fermeture de l'onglet", nom);
    }
  });

  test("la provenance est gardée par l'ONGLET, la marque « interne » par le navigateur", () => {
    const onglet = lire("../src/lib/audience/onglet.ts");
    assert.match(onglet, /window\.sessionStorage\.setItem\(CLE_PROVENANCE, JSON\.stringify\(neuve\)\)/);
    assert.match(onglet, /window\.localStorage\.setItem\(CLE_INTERNE, "1"\)/);
    assert.ok(!/localStorage\.setItem\(CLE_PROVENANCE/.test(onglet), "la provenance ne doit pas survivre à l'onglet");
    // `?interne=1` marque, `?interne=0` démarque.
    assert.match(onglet, /if \(voulu === "1"\) window\.localStorage\.setItem\(CLE_INTERNE, "1"\);/);
    assert.match(onglet, /if \(voulu === "0"\) window\.localStorage\.removeItem\(CLE_INTERNE\);/);
    // Et la provenance vient de `document.referrer`, réduit à son hôte.
    assert.match(onglet, /referent: hoteDe\(document\.referrer\),/);
  });
});

describe("ni les robots, ni nous", () => {
  test("un robot déclaré est reconnu — et un agent absent en est un", () => {
    for (const robot of [
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)",
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/141.0.0.0 Safari/537.36",
      "Mozilla/5.0 (Linux; Android 11) Chrome/141.0 Mobile Safari/537.36 Chrome-Lighthouse",
      "curl/8.7.1",
      "python-requests/2.32.0",
      "UptimeRobot/2.0; http://www.uptimerobot.com/",
      "",
      "   ",
      null,
      undefined,
      "x",
    ]) {
      assert.equal(estUnRobot(robot), true, String(robot));
    }
  });

  test("un vrai navigateur ne l'est pas", () => {
    for (const humain of [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:143.0) Gecko/20100101 Firefox/143.0",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0",
      "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36",
    ]) {
      assert.equal(estUnRobot(humain), false, humain);
    }
  });

  test("les deux routes de mesure écartent les robots AVANT de rien écrire", () => {
    const tunnel = lire("../src/app/api/telemetrie/inscription/route.ts");
    const visite = lire("../src/app/api/telemetrie/visite/route.ts");
    for (const [route, ecriture] of [
      [tunnel, "await noterEtapeInscription("],
      [visite, "INSERT INTO audience_publique"],
    ]) {
      const ecart = route.indexOf("estUnRobot(request.headers.get(\"user-agent\"))");
      assert.ok(ecart > 0, "la route n'écarte plus les robots");
      assert.ok(ecart < route.indexOf(ecriture));
    }
    assert.match(visite, /if \(estUnRobot\([^\n]+\)\) \{\s*return NextResponse\.json\(\{ compte: false, raison: "robot" \}\);/);
    // Et sans le leur dire : même réponse qu'à tout le monde.
    assert.match(tunnel, /if \(estUnRobot\([^\n]+\)\) return new NextResponse\(null, \{ status: 204 \}\);/);
  });

  test("un navigateur marqué « interne » ne compte ni ses pages, ni son inscription, ni ses refus", () => {
    const visite = lire("../src/components/audience/suivi-visite.tsx");
    assert.match(visite, /if \(estInterne\(\) \|\| estPilote\(\)\) return;/);
    // Et la provenance de l'onglet part avec la page comptée.
    assert.match(visite, /const provenance = provenanceDeLOnglet\(\);/);
    assert.match(visite, /body: JSON\.stringify\(\{ chemin, referent: provenance\?\.referent \?\? "", campagne: provenance\?\.campagne \?\? "" \}\),/);
    assert.ok(visite.indexOf("if (estInterne() || estPilote()) return;") < visite.indexOf("fetch(\"/api/telemetrie/visite\""));

    const ecran = lire("../src/components/auth/inscription.tsx");
    assert.match(ecran, /const interne = useMemo\(\(\) => estInterne\(\) \|\| estPilote\(\), \[\]\);/);
    assert.match(ecran, /const mesurable = pret && actif\.mesureInterne && !interne;/);
    assert.match(ecran, /if \(!jetonParcours \|\| !mesurable\) return;/);
    // Les trois appels du parcours portent l'en-tête qui dit au serveur de ne pas compter leurs refus.
    assert.match(ecran, /\.\.\.\(interne \? \{ "X-Nodeos-Interne": "1" \} : \{\}\)/);
    assert.equal((ecran.match(/headers: entetes,/g) ?? []).length, 3);

    const mesure = lire("../src/lib/admin/mesure.ts");
    assert.match(mesure, /if \(requete\.headers\.get\("x-nodeos-interne"\) === "1"\) return;/);
    assert.match(mesure, /if \(estUnRobot\(requete\.headers\.get\("user-agent"\)\)\) return;/);
  });

  test("ouvrir l'espace d'exploitation marque le navigateur", () => {
    const gabarit = lire("../src/app/admin/(exploitation)/layout.tsx");
    assert.match(gabarit, /<MarqueInterne \/>/);
    const marque = lire("../src/components/admin/marque-interne.tsx");
    assert.match(marque, /useEffect\(\(\) => \{\s*marquerInterne\(\);\s*\}, \[\]\);/);
  });

  test("la mesure interne se refuse dans les réglages des cookies : le parcours s'y plie aussi", () => {
    const ecran = lire("../src/components/auth/inscription.tsx");
    assert.match(ecran, /const \{ actif, pret \} = useConsentement\(\);/);
    const visite = lire("../src/components/audience/suivi-visite.tsx");
    assert.match(visite, /if \(!pret \|\| !actif\.mesureInterne\) return;/);
  });
});

describe("ce qui est tenté est compté à part de ce qui est seulement ouvert", () => {
  const ecran = lire("../src/components/auth/inscription.tsx");

  test("l'adresse envoyée est notée AVANT la réponse du serveur : c'est la tentative qu'on compte", () => {
    const fonction = ecran.slice(ecran.indexOf("async function demanderCode"), ecran.indexOf("async function verifierCode"));
    const notee = fonction.indexOf("noterEtape(NUMERO.adresse, { adresseEnvoyee: true });");
    assert.ok(notee > 0);
    assert.ok(notee < fonction.indexOf('fetch("/api/auth/email/code"'));
  });

  test("le clic sur le bouton d'un fournisseur est noté à la capture, avant de quitter la page", () => {
    assert.match(ecran, /<div onClickCapture=\{\(\) => noterEtape\(NUMERO\.adresse, \{ fournisseur: "google" \}\)\}>\s*<BoutonGoogle action="inscription"/);
    assert.match(ecran, /<div onClickCapture=\{\(\) => noterEtape\(NUMERO\.adresse, \{ fournisseur: "microsoft" \}\)\}>\s*<BoutonMicrosoft/);
  });

  test("la provenance de l'onglet part avec chaque étape, et l'aboutissement est dit comme tel", () => {
    assert.match(ecran, /const provenance = provenanceDeLOnglet\(\);/);
    assert.match(ecran, /referent: provenance\?\.referent \?\? "",\s*campagne: provenance\?\.campagne \?\? "",/);
    assert.match(ecran, /noterEtape\(NUMERO\.espace \+ 1, \{ abouti: true \}\);/);
  });

  test("le serveur range la provenance lui-même : la valeur du navigateur n'est jamais écrite telle quelle", () => {
    const tunnel = lire("../src/app/api/telemetrie/inscription/route.ts");
    assert.match(tunnel, /sourceDeLaVisite\(\{ referent: corps\.referent, campagne: corps\.campagne, site: new URL\(urlPublique\(\)\)\.hostname \}\)/);
    assert.ok(!/source: corps\./.test(tunnel));
    assert.match(tunnel, /fournisseur: corps\.fournisseur === "google" \|\| corps\.fournisseur === "microsoft" \? corps\.fournisseur : null,/);
    assert.match(tunnel, /adresseEnvoyee: corps\.adresseEnvoyee === true,/);
    const visite = lire("../src/app/api/telemetrie/visite/route.ts");
    // À la première page de la visite seulement.
    assert.match(visite, /if \(!dejaVu\) \{\s*await noterSourceDeVisite\(\s*sourceDeLaVisite\(/);
  });

  test("le libellé de l'étape 0 dit ce qu'elle compte", () => {
    assert.equal(ETAPES_INSCRIPTION[0].libelle, "Page d'inscription ouverte");
    assert.match(MESURE_FIABLE_DEPUIS, /^2026-10-\d{2}$/);
  });
});

describe("chaque refus du parcours est compté, sans rien qui désigne quelqu'un", () => {
  /** Les refus qu'une route compte : (écran, motif), dans l'ordre du fichier. */
  const comptes = (source: string) =>
    [...source.matchAll(/noterRefusInscription\("([a-z]+)", "([a-z_]+)"/g)].map((m) => `${m[1]}:${m[2]}`);

  test("la demande et la saisie du code", () => {
    const route = lire("../src/app/api/auth/email/code/route.ts");
    assert.deepEqual(comptes(route), [
      "adresse:trop_de_demandes",
      "adresse:adresse_invalide",
      "adresse:trop_de_demandes",
      "adresse:adresse_deja_utilisee",
      "adresse:envoi_impossible",
      "code:trop_de_demandes",
    ]);
    // Le code refusé est compté sous le motif que la vérification a rendu.
    assert.match(route, /await noterRefusInscription\("code", REFUS_DU_CODE\[resultat\.motif\] \?\? "code_faux", request\);/);
    for (const motif of ["code_inconnu", "code_expire", "trop_d_essais", "code_faux"]) assert.ok(route.includes(`"${motif}"`), motif);
  });

  test("la création de l'espace", () => {
    const route = lire("../src/app/api/auth/register/route.ts");
    assert.deepEqual(comptes(route), [
      "espace:trop_de_demandes",
      "espace:champs_manquants",
      "espace:adresse_invalide",
      "espace:mot_de_passe_requis",
      "espace:mot_de_passe_faible",
      "espace:adresse_non_verifiee",
      "espace:adresse_deja_utilisee",
      "espace:erreur_technique",
    ]);
  });

  test("le retour d'un fournisseur, quand c'est une INSCRIPTION qui échoue", () => {
    for (const f of ["google", "microsoft"]) {
      const route = lire(`../src/app/api/auth/${f}/callback/route.ts`);
      assert.match(route, /if \(action === "inscription"\) await noterRefusInscription\("fournisseur", motifDeRefusFournisseur\(motif\)\);/, f);
      assert.match(route, /if \(action === "inscription"\) await noterRefusInscription\("fournisseur", "annule"\);/, f);
      // Une CONNEXION qui échoue n'est pas un visiteur perdu : elle n'est pas comptée ici.
      assert.equal((route.match(/noterRefusInscription\(/g) ?? []).length, 2, f);
    }
    assert.equal(motifDeRefusFournisseur("google_email_non_verifie"), "adresse_non_confirmee");
    assert.equal(motifDeRefusFournisseur("microsoft_email_non_verifie"), "adresse_non_confirmee");
    assert.equal(motifDeRefusFournisseur("microsoft_compte_personnel"), "compte_personnel");
    assert.equal(motifDeRefusFournisseur("google_indisponible"), "fournisseur_indisponible");
    for (const m of ["google_etat_invalide", "microsoft_reponse_invalide", "google_echange_impossible", "nimporte"]) {
      assert.equal(motifDeRefusFournisseur(m), "retour_invalide", m);
    }
  });

  test("chaque motif compté a son libellé, et tient dans ce que la base admet", () => {
    const sources = ["email/code", "register", "google/callback", "microsoft/callback"].map((r) => lire(`../src/app/api/auth/${r}/route.ts`));
    const motifs = new Set<string>(["annule", "code_inconnu", "code_expire", "trop_d_essais", "code_faux"]);
    for (const s of sources) for (const m of s.matchAll(/noterRefusInscription\("[a-z]+", "([a-z_]+)"/g)) motifs.add(m[1]);
    for (const m of ["google_x_email_non_verifie", "x_compte_personnel", "x_indisponible", "x"]) motifs.add(motifDeRefusFournisseur(m));
    for (const motif of motifs) {
      assert.match(motif, /^[a-z][a-z0-9_]{1,39}$/, motif);
      assert.ok(LIBELLES_REFUS[motif], `« ${motif} » est compté mais n'a pas de libellé à l'écran`);
    }
    // Et aucun libellé orphelin : chacun correspond à un motif réellement compté.
    for (const libelle of Object.keys(LIBELLES_REFUS)) assert.ok(motifs.has(libelle), `« ${libelle} » n'est compté nulle part`);
  });

  test("compter un refus ne peut ni le retarder, ni le transformer en erreur", () => {
    const mesure = lire("../src/lib/admin/mesure.ts");
    const fonction = mesure.slice(mesure.indexOf("export async function noterRefusInscription"), mesure.indexOf("export function motifDeRefusFournisseur"));
    assert.match(fonction, /try \{[\s\S]*INSERT INTO inscription_refus[\s\S]*\} catch \(err\) \{\s*console\.error/);
    // Ni adresse, ni jeton : deux valeurs seulement partent en base.
    assert.match(fonction, /\[etape, motif\],/);
    assert.match(fonction, /if \(!\/\^\[a-z\]\[a-z0-9_\]\{1,39\}\$\/\.test\(motif\)\) return;/);
  });
});

describe("la migration 071", () => {
  const up = lire("../migrations/071_mesure_inscription.up.sql");
  const down = lire("../migrations/071_mesure_inscription.down.sql");

  test("trois faits de plus par visite, bornés par la base", () => {
    assert.match(up, /ADD COLUMN adresse_envoyee\s+boolean NOT NULL DEFAULT false,/);
    assert.match(up, /CHECK \(fournisseur_tente IN \('google', 'microsoft'\)\)/);
    // Aux DEUX endroits où une provenance s'écrit : la visite, et le compteur du jour.
    assert.equal((up.match(/CHECK \(source ~ '\^\[a-z0-9\]\[a-z0-9\.:-\]\{0,39\}\$'\)/g) ?? []).length, 2);
  });

  test("deux compteurs par jour, sans aucune ligne par visiteur", () => {
    assert.match(up, /CREATE TABLE IF NOT EXISTS inscription_refus \([\s\S]*?PRIMARY KEY \(jour, etape, motif\)\s*\);/);
    assert.match(up, /CREATE TABLE IF NOT EXISTS audience_sources \([\s\S]*?PRIMARY KEY \(jour, source\)\s*\);/);
    assert.match(up, /CHECK \(etape IN \('adresse', 'code', 'espace', 'fournisseur'\)\)/);
    // Rien qui ressemble à une identité dans ces deux tables.
    const tables = up.slice(up.indexOf("CREATE TABLE IF NOT EXISTS inscription_refus"));
    for (const interdit of ["email", "jeton", "ip ", "user_id", "tenant_id", "agent"]) {
      assert.ok(!new RegExp(`^\\s+${interdit}`, "m").test(tables), `colonne « ${interdit.trim()} »`);
    }
  });

  test("l'application compte, elle ne supprime pas", () => {
    assert.match(up, /GRANT SELECT, INSERT, UPDATE ON inscription_refus TO nodeos_app;/);
    assert.match(up, /GRANT SELECT, INSERT, UPDATE ON audience_sources TO nodeos_app;/);
    assert.ok(!/GRANT[^;]*DELETE[^;]*(inscription_refus|audience_sources)/.test(up));
    // L'exploitation les LIT (c'est son écran) : on ne lui retire rien.
    assert.ok(!/REVOKE/.test(up));
  });

  test("la reprise n'affirme que ce que l'historique permet d'affirmer", () => {
    assert.match(up, /UPDATE parcours_inscription SET adresse_envoyee = true WHERE etape_max >= 1 AND via IS NULL;/);
    assert.match(up, /UPDATE parcours_inscription SET fournisseur_tente = via WHERE via IN \('google', 'microsoft'\);/);
  });

  test("le retour arrière rend exactement ce qui a été ajouté", () => {
    for (const objet of ["audience_sources", "inscription_refus"]) assert.match(down, new RegExp(`DROP TABLE IF EXISTS ${objet};`));
    for (const colonne of ["source", "fournisseur_tente", "adresse_envoyee"]) assert.match(down, new RegExp(`DROP COLUMN IF EXISTS ${colonne}`));
  });
});

describe("les pages publiques comptées", () => {
  test("toute page du plan du site est comptée, fiches des logiciels comprises (25/10/2026)", () => {
    // Trois pages du plan du site n'étaient pas dans la liste (11/10/2026) :
    // elles recevaient des visites que personne ne voyait.
    const chemins = sitemap().map((u) => new URL(u.url).pathname.replace(/\/$/, "") || "/");
    assert.ok(chemins.length > 5);
    for (const chemin of chemins) {
      assert.ok(CHEMINS_PUBLICS.has(chemin), `« ${chemin} » est au plan du site et n'est pas compté`);
    }
  });

  test("chaque page comptée a son libellé dans le tableau de bord", () => {
    for (const chemin of CHEMINS_PUBLICS) assert.ok(LIBELLES_CHEMINS[chemin], chemin);
  });
});

describe("ce que la page « Cookies » dit de cette mesure", () => {
  const interne = FINALITES.find((f) => f.cle === "mesureInterne")!;

  test("elle dit les trois comptages, et ce que chacun ne garde pas", () => {
    assert.match(interne.resume, /d'où elles arrivent/);
    assert.match(interne.detail, /Trois comptages, tous internes/);
    assert.match(interne.detail, /jamais la page d'où vous venez, ni les mots d'une recherche/);
    assert.match(interne.detail, /si une adresse a été envoyée \(pas laquelle\)/);
    assert.match(interne.detail, /comptés par jour et par motif, sans rien qui les rattache à vous/);
    assert.match(interne.detail, /aucun nom, aucune adresse e-mail, aucune adresse IP conservés/);
  });

  test("elle reste exemptée de consentement, et refusable", () => {
    assert.equal(interne.defautAvantChoix, true);
    assert.equal(interne.consentementRequis, false);
  });
});

describe("la durée annoncée est tenue par un mécanisme", () => {
  const politique = lire("../src/app/(legal)/politique-confidentialite/page.tsx");
  const purge = lire("../../ops/purger-donnees-perimees.sh");

  test("la politique annonce 13 mois pour toute la mesure, et dit ce qu'elle enregistre", () => {
    // « 30 jours » y était écrit sans que rien n'efface (relevé du 11/10/2026).
    const lignes = [...politique.matchAll(/\[\s*"([^"]+)",\s*"([^"]+)",\s*"([^"]+)",\s*"([^"]+)",\s*\]/g)].map((m) => m.slice(1));
    const duree = (debut: string) => lignes.find((l) => l[0].startsWith(debut))?.[3];
    assert.equal(duree("Étape atteinte à l'inscription"), "13 mois");
    assert.equal(duree("Compteurs par jour du site public"), "13 mois");
    assert.equal(duree("Écrans ouverts, par entreprise et par jour"), "13 mois");
    assert.equal(duree("Temps passé dans le logiciel et nombre de personnes actives"), "13 mois");
    assert.ok(!lignes.some((l) => l[0].startsWith("Étape atteinte") && l[3] === "30 jours"));
    assert.match(politique, /une adresse envoyée, un bouton Google ou Microsoft cliqué — jamais leur contenu/);
    assert.match(politique, /le nom du site d'origine, jamais la page ni la recherche/);
  });

  test("la purge planifiée efface à 13 mois chacune des sept tables de mesure", () => {
    assert.match(purge, /MESURE_MOIS="\$\{MESURE_MOIS:-13\}"/);
    for (const [table, colonne] of [
      ["parcours_inscription", "created_at < now\\(\\)"],
      ["inscription_refus", "jour < current_date"],
      ["audience_sources", "jour < current_date"],
      ["audience_publique", "jour < current_date"],
      ["vues_ecrans", "jour < current_date"],
      ["temps_utilisation", "jour < current_date"],
      ["audience_visiteurs", "jour < current_date"],
    ]) {
      assert.match(purge, new RegExp(`"${table}:${colonne} - interval '\\$MESURE_MOIS months':`), table);
    }
  });

  test("une table de mesure absente ne fait pas échouer la purge", () => {
    // Le script tourne aussi sur un serveur dont la migration n'est pas passée.
    assert.match(purge, /SELECT to_regclass\('public\.\$table'\) IS NOT NULL/);
    assert.match(purge, /table absente \(sa migration n'est pas passée\), rien à purger"\n\s+continue\n/);
  });
});

describe("l'écran d'exploitation", () => {
  const ecran = lire("../src/components/admin/mesure-produit.tsx");

  test("trois chiffres qui se lisent ensemble : ouvertes, ont essayé, inscriptions", () => {
    for (const titre of ["Pages ouvertes", "Ont essayé", "Inscriptions"]) assert.ok(ecran.includes(titre), titre);
    assert.match(ecran, /\$\{funnel\.tauxDesEssaisPct\} % de ceux qui essaient vont au bout/);
  });

  test("les deux chemins sont lus séparément, sur une même échelle", () => {
    assert.match(ecran, /<CheminInscription titre="Par e-mail" premiere="Adresse envoyée" chemin=\{funnel\.parEmail\} base=\{baseChemins\} \/>/);
    assert.match(ecran, /titre="Par Google ou Microsoft"\s+premiere="Bouton cliqué"\s+chemin=\{funnel\.parFournisseur\}/);
    assert.match(ecran, /const baseChemins = Math\.max\(funnel\.parEmail\.engages, funnel\.parFournisseur\.engages, 1\);/);
    // L'ancien entonnoir unique, qui comptait les retours de Google à l'écran du code, n'est plus affiché.
    assert.ok(!/funnel\.etapes\.map/.test(ecran));
    assert.ok(!/pireEtape/.test(ecran));
  });

  test("il dit depuis quand ses chiffres valent, et montre refus et provenances", () => {
    assert.match(ecran, /\{funnel\.avantFiabilite \? \(/);
    assert.match(ecran, /Refus rencontrés/);
    assert.match(ecran, /D&apos;où viennent les visiteurs/);
    assert.match(ecran, /\?s=un-nom/);
  });
});
