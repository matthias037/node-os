import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  CHEMIN_DU_PORTEUR,
  COOKIE_PREUVE,
  DUREE_PORTEUR_S,
  attacheExigee,
  porteurDePreuve,
  porteurValable,
  reglagesDuPorteur,
} from "@/lib/auth/porteur-preuve";
import { TENANT_COMPTES_PERSONNELS, identiteDesRevendications } from "@/lib/oauth/microsoft";
import { messageSso } from "@/lib/auth/messages-sso";

/**
 * S'inscrire par Google ou Microsoft — sans mot de passe, et sans trou.
 *
 * ── Ce que le relevé du 11/10/2026 a montré ─────────────────────────────────
 *
 * Sur 39 ouvertures de la page d'inscription, les seules personnes perdues
 * APRÈS s'être engagées revenaient de « Continuer avec Google » : 4 sur 7 se
 * sont arrêtées devant l'écran qui leur demandait de composer un mot de passe.
 * Et en lisant le code : le retour de Microsoft ne déposait pas la preuve
 * d'adresse — aucune inscription par Microsoft ne pouvait aboutir.
 *
 * Trois choses sont tenues ici :
 *
 *   1. qui revient d'un fournisseur ne compose pas de mot de passe, et c'est la
 *      PREUVE EN BASE qui en décide, jamais l'adresse de la page ;
 *   2. la preuve ne vaut que dans le navigateur qui l'a obtenue (le témoin
 *      signé) — sans quoi « sans mot de passe » voudrait dire « à qui connaît
 *      l'adresse » ;
 *   3. l'adresse que Microsoft renvoie n'est crue que tant qu'il ne dit pas
 *      lui-même qu'elle n'est pas vérifiée.
 *
 * La base, elle, est éprouvée par `scripts/essai-inscription.mts`.
 */

const lire = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
const CLE = "cle-d-essai-locale-0123456789abc";

describe("le témoin qui attache la preuve au navigateur", () => {
  let avant: string | undefined;
  let avantUrl: string | undefined;
  beforeEach(() => {
    avant = process.env.LAUNCHER_ENCRYPTION_KEY;
    avantUrl = process.env.NODE_OS_PUBLIC_URL;
    process.env.LAUNCHER_ENCRYPTION_KEY = CLE;
  });
  afterEach(() => {
    if (avant === undefined) delete process.env.LAUNCHER_ENCRYPTION_KEY;
    else process.env.LAUNCHER_ENCRYPTION_KEY = avant;
    if (avantUrl === undefined) delete process.env.NODE_OS_PUBLIC_URL;
    else process.env.NODE_OS_PUBLIC_URL = avantUrl;
  });

  const T0 = new Date("2026-10-11T10:00:00Z");
  const dans = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

  test("il vaut pour l'adresse prouvée, pendant une heure", () => {
    const t = porteurDePreuve("marie@atelier.fr", T0)!;
    assert.ok(porteurValable(t, "marie@atelier.fr", T0));
    assert.ok(porteurValable(t, "marie@atelier.fr", dans(59)));
    assert.equal(porteurValable(t, "marie@atelier.fr", dans(61)), false, "passé l'heure, il ne vaut plus");
    assert.equal(DUREE_PORTEUR_S, 3600);
  });

  test("⚠️  il ne vaut pour AUCUNE autre adresse", () => {
    const t = porteurDePreuve("marie@atelier.fr", T0)!;
    for (const autre of ["paul@atelier.fr", "marie@atelier.com", "marie@atelier.fr.evil.fr", "arie@atelier.fr"]) {
      assert.equal(porteurValable(t, autre, T0), false, autre);
    }
  });

  test("l'adresse y est comparée sans sa casse ni ses espaces, comme la preuve en base", () => {
    const t = porteurDePreuve("  Marie@Atelier.FR ", T0)!;
    assert.ok(porteurValable(t, "marie@atelier.fr", T0));
  });

  test("un témoin retouché ne vaut rien : ni son échéance, ni son sceau", () => {
    const t = porteurDePreuve("marie@atelier.fr", T0)!;
    const [echeance, sceau] = t.split(".");
    // Repousser l'échéance sans refaire le sceau. Cinquante minutes plus tard,
    // il reste dix minutes ; quarante de plus tiennent encore dans l'heure que
    // nous accordons — seul le sceau peut donc trahir la retouche.
    const plusTard = (Number.parseInt(echeance, 36) + 40 * 60_000).toString(36);
    assert.ok(porteurValable(t, "marie@atelier.fr", dans(50)), "le vrai vaut encore");
    assert.equal(porteurValable(`${plusTard}.${sceau}`, "marie@atelier.fr", dans(50)), false);
    // Un caractère du sceau changé.
    const faux = sceau.slice(0, -1) + (sceau.endsWith("A") ? "B" : "A");
    assert.equal(porteurValable(`${echeance}.${faux}`, "marie@atelier.fr", T0), false);
    // Des morceaux en trop, en moins, ou rien.
    for (const t2 of [`${t}.x`, echeance, "", ".", "a.b.c", undefined, null]) {
      assert.equal(porteurValable(t2, "marie@atelier.fr", T0), false, String(t2));
    }
  });

  test("un témoin daté d'un futur que nous n'aurions pas pu signer est refusé", () => {
    // Même correctement scellé (clé volée mise à part), il ne peut pas avoir
    // été remis par nous : notre échéance est à une heure, jamais au-delà.
    const t = porteurDePreuve("marie@atelier.fr", dans(120))!;
    assert.equal(porteurValable(t, "marie@atelier.fr", T0), false);
  });

  test("il est signé avec la clé du serveur : une autre clé ne le reconnaît pas", () => {
    const t = porteurDePreuve("marie@atelier.fr", T0)!;
    process.env.LAUNCHER_ENCRYPTION_KEY = "une-autre-cle-de-32-octets-00000";
    assert.equal(porteurValable(t, "marie@atelier.fr", T0), false);
  });

  test("sans clé de signature : rien n'est remis, rien n'est reconnu, et l'attache n'est pas exigée", () => {
    for (const cle of ["", "trop-courte", "x".repeat(33)]) {
      process.env.LAUNCHER_ENCRYPTION_KEY = cle;
      assert.equal(attacheExigee(), false, cle);
      assert.equal(porteurDePreuve("marie@atelier.fr", T0), null, cle);
    }
    process.env.LAUNCHER_ENCRYPTION_KEY = CLE;
    const t = porteurDePreuve("marie@atelier.fr", T0)!;
    assert.ok(attacheExigee());
    delete process.env.LAUNCHER_ENCRYPTION_KEY;
    assert.equal(porteurValable(t, "marie@atelier.fr", T0), false);
  });

  test("le navigateur ne peut pas le lire, et ne l'envoie qu'à la route qui l'exige", () => {
    process.env.NODE_OS_PUBLIC_URL = "https://node-os.fr";
    assert.deepEqual(reglagesDuPorteur(), {
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      path: "/api/auth/register",
      maxAge: 3600,
    });
    assert.equal(CHEMIN_DU_PORTEUR, "/api/auth/register");
    assert.equal(COOKIE_PREUVE, "nodeos_preuve");
    // En local, sans HTTPS, un témoin « Secure » ne reviendrait jamais.
    process.env.NODE_OS_PUBLIC_URL = "http://localhost:3000";
    assert.equal(reglagesDuPorteur().secure, false);
  });
});

describe("l'inscription décide du mot de passe d'après la preuve, pas d'après la page", () => {
  const route = lire("../src/app/api/auth/register/route.ts");
  const position = (motif: string | RegExp) => {
    const i = typeof motif === "string" ? route.indexOf(motif) : route.search(motif);
    assert.ok(i > 0, `introuvable dans la route : ${motif}`);
    return i;
  };

  test("la nature de la preuve est LUE avant tout contrôle de mot de passe", () => {
    const lue = position("await natureDeLaPreuve(email)");
    assert.ok(lue < position("mot_de_passe_requis"));
    assert.ok(lue < position("await refusParFrappe("));
    assert.match(route, /const sansMotDePasse = nature === "fournisseur";/);
    // Sans messagerie, aucune preuve n'existe : le mot de passe reste exigé.
    assert.match(route, /const nature = messagerie \? await natureDeLaPreuve\(email\) : null;/);
  });

  test("le corps de la requête ne peut pas dispenser de mot de passe", () => {
    // Ni `via`, ni un drapeau : rien de ce que le navigateur envoie n'est lu
    // pour en décider.
    const corps = /const body = \(await req\.json\(\)[\s\S]*?\n    \};/.exec(route)?.[0] ?? "";
    assert.ok(corps.length > 0);
    for (const cle of ["via", "sansMotDePasse", "fournisseur", "provider"]) {
      assert.ok(!new RegExp(`\\b${cle}\\??:`).test(corps), `« ${cle} » est lu dans le corps`);
    }
    assert.ok(!/body\.via|searchParams/.test(route));
  });

  test("sans preuve d'un fournisseur, un mot de passe est exigé — puis jugé par notre règle et par Frappe", () => {
    const bloc = route.slice(position("if (!sansMotDePasse) {"), position("// L'effectif est borné"));
    assert.match(bloc, /if \(!password\) \{[\s\S]*?"mot_de_passe_requis"[\s\S]*?status: 400/);
    assert.match(bloc, /passwordProblem\(password\) \?\? \(await refusParFrappe\(password, fullName, email\)\)/);
  });

  test("⚠️  le témoin du navigateur est contrôlé AVANT de consommer la preuve", () => {
    // Dans l'autre ordre, la tentative d'un inconnu brûlerait la preuve de la
    // personne, qui devrait tout recommencer.
    const temoin = position("porteurValable(req.cookies.get(COOKIE_PREUVE)?.value, email, new Date())");
    const consommation = position("consommee = await consommerPreuve(email);");
    assert.ok(temoin < consommation);
    assert.match(route, /if \(attacheExigee\(\)\) \{\s*if \(!porteurValable\([^\n]*\) return nonVerifiee\(\);/);
  });

  test("le refus du témoin ne se distingue pas d'une adresse non vérifiée", () => {
    // Un message à part dirait à un inconnu « cette adresse vient d'être
    // prouvée ailleurs ».
    assert.equal((route.match(/"email_non_verifie"/g) ?? []).length, 1);
    assert.equal((route.match(/status: 403/g) ?? []).length, 1);
  });

  test("ce qui est créé suit la preuve réellement CONSOMMÉE", () => {
    assert.match(route, /if \(!consommee \|\| \(sansMotDePasse && consommee !== "fournisseur"\)\) return nonVerifiee\(\);/);
    assert.match(route, /const motDePasse = consommee === "fournisseur" \? undefined : password;/);
    assert.match(route, /password: motDePasse,/);
    // Plus aucun chemin ne passe le mot de passe du navigateur tel quel.
    assert.ok(!/\n\s+password,\n/.test(route));
  });

  test("la réponse dit s'il y a un mot de passe, et le témoin est retiré", () => {
    assert.match(route, /sansMotDePasse: motDePasse === undefined,/);
    assert.match(route, /reponse\.cookies\.set\(COOKIE_PREUVE, "", \{ path: CHEMIN_DU_PORTEUR, maxAge: 0 \}\);/);
  });

  test("le compte est créé sans mot de passe quand il n'y en a pas : aucune clé vide dans la file", () => {
    const provisioning = lire("../src/lib/tenancy/provisioning.ts");
    assert.match(provisioning, /password\?: string;/);
    assert.match(provisioning, /\.\.\.\(params\.password \? \{ password: params\.password \} : \{\}\),/);
    const ecriture = lire("../src/lib/frappe-sync/frappe-writer.ts");
    assert.match(ecriture, /if \(spec\.password\) doc\.new_password = spec\.password;/);
    // Et Frappe n'écrit pas de lui-même à la personne pour lui en faire choisir un.
    assert.match(ecriture, /send_welcome_email: 0,/);
  });
});

describe("la preuve en base dit d'où elle vient", () => {
  const preuve = lire("../src/lib/auth/verification-email.ts");

  test("la preuve d'un fournisseur efface le code qui attendait", () => {
    const depot = preuve.slice(preuve.indexOf("export async function marquerVerifieeParFournisseur"));
    assert.match(depot.slice(0, 700), /ON CONFLICT \(email\) DO UPDATE\s+SET code_hash = '',\s+verifie_le = now\(\),/);
  });

  test("lire la nature ne consomme rien ; consommer la redit", () => {
    // Le CORPS de la fonction, jusqu'à son accolade fermante : le commentaire
    // de la suivante parle de `DELETE`, et ce n'est pas elle qu'on juge.
    const debut = preuve.indexOf("export async function natureDeLaPreuve");
    const lecture = preuve.slice(debut, preuve.indexOf("\n}\n", debut));
    assert.match(lecture, /SELECT \(code_hash = ''\) AS fournisseur/);
    assert.ok(!/DELETE|UPDATE/.test(lecture), "la lecture écrit");
    const consommation = preuve.slice(preuve.indexOf("export async function consommerPreuve"), preuve.indexOf("/** Purge"));
    assert.match(consommation, /DELETE FROM email_verifications[\s\S]*RETURNING \(code_hash = ''\) AS fournisseur/);
    // Les deux exigent une preuve FRAÎCHE, de la même fenêtre.
    for (const bloc of [lecture, consommation]) {
      assert.match(bloc, /verifie_le IS NOT NULL\s+AND verifie_le > now\(\) - \(\$2 \|\| ' minutes'\)::interval/);
      assert.match(bloc, /String\(FENETRE_PREUVE_MINUTES\)/);
    }
  });
});

describe("les trois endroits où une adresse est prouvée remettent le témoin", () => {
  const POSE = /const porteur = porteurDePreuve\(email, new Date\(\)\);\s+if \(porteur\) reponse\.cookies\.set\(COOKIE_PREUVE, porteur, reglagesDuPorteur\(\)\);/;

  test("le code recopié — et seulement quand il est juste", () => {
    const route = lire("../src/app/api/auth/email/code/route.ts");
    const juste = route.slice(route.indexOf("if (resultat.ok) {"), route.indexOf("MOTIFS[resultat.motif]"));
    assert.match(juste, POSE);
    assert.equal((route.match(/porteurDePreuve\(/g) ?? []).length, 1, "le témoin n'est remis qu'à un endroit");
    // Demander un code ne prouve rien : aucun témoin sur le POST.
    const demande = route.slice(route.indexOf("export async function POST"), route.indexOf("export async function PUT"));
    assert.ok(!/COOKIE_PREUVE/.test(demande));
  });

  test("le retour de Google", () => {
    const route = lire("../src/app/api/auth/google/callback/route.ts");
    const inscription = route.slice(route.indexOf('if (action === "inscription") {'), route.indexOf("// ── Connexion"));
    assert.match(inscription, /await marquerVerifieeParFournisseur\(email\);/);
    assert.match(inscription, POSE);
  });

  test("⚠️  le retour de Microsoft dépose la preuve — elle manquait", () => {
    const route = lire("../src/app/api/auth/microsoft/callback/route.ts");
    const inscription = route.slice(route.indexOf('if (action === "inscription") {'), route.indexOf("// ── Connexion"));
    assert.match(inscription, /await marquerVerifieeParFournisseur\(email\);/);
    assert.match(inscription, POSE);
    // Et la preuve est déposée AVANT de renvoyer la personne au formulaire.
    assert.ok(inscription.indexOf("marquerVerifieeParFournisseur") < inscription.indexOf("NextResponse.redirect"));
  });

  test("une CONNEXION ne dépose jamais de preuve d'inscription", () => {
    for (const f of ["google", "microsoft"]) {
      const route = lire(`../src/app/api/auth/${f}/callback/route.ts`);
      const connexion = route.slice(route.indexOf("// ── Connexion"));
      assert.ok(!/marquerVerifieeParFournisseur|COOKIE_PREUVE/.test(connexion), f);
    }
  });
});

describe("l'adresse que Microsoft renvoie", () => {
  const base = { tid: "11111111-2222-3333-4444-555555555555", oid: "aaaa", name: "Marie Durand" };

  test("la revendication `email` est retenue ; à défaut, l'identifiant de connexion s'il a la forme d'une adresse", () => {
    assert.equal(identiteDesRevendications({ ...base, email: "Marie@Atelier.fr", preferred_username: "m.durand@atelier.fr" })?.email, "marie@atelier.fr");
    assert.equal(identiteDesRevendications({ ...base, preferred_username: "M.Durand@atelier.fr" })?.email, "m.durand@atelier.fr");
    assert.equal(identiteDesRevendications({ ...base, preferred_username: "mdurand" }), null);
    assert.equal(identiteDesRevendications({ ...base }), null);
    assert.equal(identiteDesRevendications({ ...base, email: "   " }), null);
  });

  test("le nom, l'annuaire et l'identifiant immuable sont repris tels quels", () => {
    const i = identiteDesRevendications({ ...base, email: "marie@atelier.fr" })!;
    assert.deepEqual([i.nomComplet, i.tenantId, i.objectId], ["Marie Durand", base.tid, "aaaa"]);
    assert.equal(identiteDesRevendications({ email: "marie@atelier.fr" })!.tenantId, null);
  });

  test("⚠️  `xms_edov` à faux est lu comme tel, sous toutes ses écritures", () => {
    for (const faux of [false, "false", "0", 0]) {
      assert.equal(identiteDesRevendications({ ...base, email: "marie@atelier.fr", xms_edov: faux })?.domaineVerifie, false, String(faux));
    }
    for (const vrai of [true, "true", "1", 1]) {
      assert.equal(identiteDesRevendications({ ...base, email: "marie@atelier.fr", xms_edov: vrai })?.domaineVerifie, true, String(vrai));
    }
  });

  test("quand Microsoft ne dit rien, rien n'est inventé", () => {
    assert.equal(identiteDesRevendications({ ...base, email: "marie@atelier.fr" })?.domaineVerifie, null);
    assert.equal(identiteDesRevendications({ ...base, email: "marie@atelier.fr", xms_edov: "peut-être" })?.domaineVerifie, null);
  });

  test("`xms_edov` ne qualifie que la revendication `email` : sans elle, il ne dit rien", () => {
    // L'identifiant de connexion appartient toujours à un domaine prouvé de
    // l'annuaire ; un `xms_edov` égaré ne doit pas le faire refuser.
    assert.equal(identiteDesRevendications({ ...base, preferred_username: "m@atelier.fr", xms_edov: false })?.domaineVerifie, null);
  });

  test("le retour refuse une adresse que Microsoft dit non vérifiée — pour s'inscrire comme pour entrer", () => {
    const route = lire("../src/app/api/auth/microsoft/callback/route.ts");
    const refus = route.indexOf('if (identiteMs.domaineVerifie === false) {');
    assert.ok(refus > 0);
    assert.match(route.slice(refus, refus + 200), /return echec\(origine, action, "microsoft_email_non_verifie"\);/);
    // Avant que l'adresse ne serve à quoi que ce soit.
    assert.ok(refus < route.indexOf("email = identiteMs.email;"));
    assert.ok(refus > route.indexOf("TENANT_COMPTES_PERSONNELS\n"), "après le refus des comptes personnels");
    assert.ok(messageSso("microsoft_email_non_verifie"));
    assert.equal(TENANT_COMPTES_PERSONNELS, "9188040d-6c67-4c5b-b112-36a304b66dad");
  });

  test("le module dit ce sur quoi la confiance repose, et ce qu'il ne faut jamais régler", () => {
    const source = lire("../src/lib/oauth/microsoft.ts");
    assert.match(source, /removeUnverifiedEmailClaim/);
    assert.match(source, /xms_edov/);
    assert.match(source, /https:\/\/login\.microsoftonline\.com\/organizations/);
    assert.ok(!/login\.microsoftonline\.com\/common/.test(source));
  });
});

describe("l'écran d'inscription", () => {
  const ecran = lire("../src/components/auth/inscription.tsx");
  const fin = lire("../src/components/auth/onboarding-progress.tsx");
  const connexion = lire("../src/components/auth/login-form.tsx");

  test("après un fournisseur, le champ du mot de passe n'est pas affiché et rien n'est envoyé", () => {
    assert.match(ecran, /const sansMotDePasse = parFournisseur && !motDePasseReclame;/);
    assert.match(ecran, /\{sansMotDePasse \? null : \(\s*<label className="block space-y-1\.5">\s*<span[^>]*>Mot de passe<\/span>/);
    assert.match(ecran, /\.\.\.\(sansMotDePasse \? \{\} : \{ password: motDePasse \}\),/);
    assert.match(ecran, /if \(!sansMotDePasse && motDePasseFaible\(motDePasse\)\)/);
    assert.match(ecran, /\{sansMotDePasse \? "Deux" : "Trois"\} informations/);
  });

  test("si le serveur réclame un mot de passe, le champ revient", () => {
    assert.match(ecran, /if \(code === "mot_de_passe_requis"\) setMotDePasseReclame\(true\);/);
  });

  test("si la preuve n'est plus là, l'écran propose de reprendre — il ne laisse pas dans une impasse", () => {
    assert.match(ecran, /if \(code === "email_non_verifie"\) setAReprendre\(true\);/);
    assert.match(ecran, /\{aReprendre \? \(\s*<a\s+href="\/register"/);
    assert.match(ecran, /Reprendre l&apos;inscription/);
  });

  test("c'est la réponse du serveur qui dit par où la personne entrera", () => {
    assert.match(ecran, /entreePar: data\.sansMotDePasse && \(via === "google" \|\| via === "microsoft"\) \? via : null,/);
    assert.match(ecran, /<OnboardingProgress token=\{token\} companyName=\{entreprise\} entreePar=\{entreePar\} paymentRequired \/>/);
  });

  test("à la fin, on lui tend le bouton de SON fournisseur, grisé tant que l'espace n'est pas prêt", () => {
    assert.match(fin, /<BoutonGoogle action="connexion" libelle="Entrer avec Google" desactive=\{!ready\} \/>/);
    assert.match(fin, /<BoutonMicrosoft action="connexion" libelle="Entrer avec Microsoft" desactive=\{!ready\} \/>/);
    // Jamais `inscription` ici : elle renverrait la personne au formulaire.
    assert.ok(!/action="inscription"/.test(fin));
    // Et l'ancien bouton reste pour qui a un mot de passe.
    assert.match(fin, /\{ready \? "Se connecter" : "Essayer de me connecter"\}/);
  });

  test("devant un refus de connexion, on dit à qui s'est inscrit par un fournisseur par où entrer", () => {
    assert.match(connexion, /\{error && \(google \|\| microsoft\) \? \(/);
    assert.match(connexion, /Inscrit avec Google ou Microsoft \?/);
    assert.match(connexion, /« Mot de passe oublié »/);
  });
});
