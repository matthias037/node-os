import { test, describe } from "node:test";
import assert from "node:assert/strict";

import type { ElementAgenda } from "@/lib/agenda/ics";
import { CalendrierAbsent, executerMiroir, type DepotMiroir, type LigneMiroir } from "@/lib/agenda/miroir";
import { API_NON_ACTIVEE, DEJA_SUPPRIME, JETON_REFUSE, PORTEE_INSUFFISANTE, TROP_VITE, fauxGoogle } from "./donnees/faux-google";

const { MARQUE, agendaGoogle, evenementGoogle, identifiantDEvenement } = await import("@/lib/google-agenda/agenda-google");
const { adresseSure, clientGoogle, natureDe } = await import("@/lib/google-agenda/api");
const {
  CHEMIN_RETOUR,
  PORTEE_AGENDA,
  adresseDAutorisation,
  agendaAccorde,
  classerRefus,
  echangerCode,
  motifDuRetour,
  porteesDemandees,
  renouveler,
  revoquer,
} = await import("@/lib/google-agenda/oauth");
const { ErreurDeFournisseur, RefusDeJeton } = await import("@/lib/comptes-relies/erreurs");
const { sonderLAgenda } = await import("@/lib/agenda/sonde");

/**
 * Google Agenda par le compte Google de la personne : ce qu'on demande à
 * Google, ce qu'on comprend de ses réponses, et ce qu'on écrit dans son agenda.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le moteur du miroir est le même que pour Outlook (`tests/agenda-miroir`). Ce
 * qui est propre à Google, et que ces tests tiennent :
 *
 *   • on ne demande que l'autorisation la plus étroite qui existe — celle qui
 *     ne permet PAS de lire l'agenda de la personne ;
 *   • un même « 403 » de Google veut dire trois choses (ralentissez ;
 *     l'autorisation manque ; l'API n'est pas activée chez nous) qui n'obligent
 *     pas la même personne à agir ;
 *   • Google ne laisse pas retrouver un agenda par son nom, et garde « annulé »
 *     un événement supprimé : deux pièges à doublons.
 *
 * ⚠️  Les réponses de Google citées ici sont les VRAIES, relevées sur le service
 *     le 07/10/2026 (API avec un jeton inventé, point de jeton, révocation). Ce
 *     qui tient au faux Google Agenda éprouve notre logique, pas son comportement.
 */

const jour = (uid: string, premierJour: string, o: Partial<ElementAgenda> = {}): ElementAgenda =>
  ({
    uid,
    titre: `Échéance ${uid}`,
    detail: `Ouvrir dans NØDE OS : https://atelier.node-os.fr/x/${uid}`,
    lien: `https://atelier.node-os.fr/x/${uid}`,
    categorie: "Tâche",
    modifie: new Date("2026-10-01T08:00:00Z"),
    jourEntier: true,
    premierJour,
    dernierJour: premierJour,
    ...o,
  }) as ElementAgenda;

describe("ce qu'on demande à Google", () => {
  test("⚠️  l'agenda que NOUS créons, et rien d'autre : aucune autorisation qui lise ceux de la personne", () => {
    assert.deepEqual(porteesDemandees(), ["openid", "email", "profile", "https://www.googleapis.com/auth/calendar.app.created"]);
    for (const large of ["auth/calendar ", "calendar.readonly", "calendar.events", "calendar.calendarlist", "contacts", "drive", "gmail"]) {
      assert.equal(`${porteesDemandees().join(" ")} `.includes(large), false, large);
    }
  });

  test("l'adresse : de quoi renouveler, le consentement redemandé, le choix du compte, PKCE", () => {
    const u = new URL(adresseDAutorisation({ clientId: "app.apps.googleusercontent.com", retour: `https://node-os.fr${CHEMIN_RETOUR}`, etat: "gagenda.abc", defi: "DEFI", indice: "paul@gmail.com" }));
    assert.equal(`${u.origin}${u.pathname}`, "https://accounts.google.com/o/oauth2/v2/auth");
    assert.equal(u.searchParams.get("scope"), porteesDemandees().join(" "));
    // Sans « offline », pas de jeton de renouvellement : la liaison mourrait au bout d'une heure.
    assert.equal(u.searchParams.get("access_type"), "offline");
    // ⚠️  Sans « consent », relier une seconde fois le même compte aboutirait SANS jeton de renouvellement.
    assert.equal(u.searchParams.get("prompt"), "consent select_account");
    assert.equal(u.searchParams.get("include_granted_scopes"), "false");
    assert.deepEqual([u.searchParams.get("code_challenge"), u.searchParams.get("code_challenge_method")], ["DEFI", "S256"]);
    assert.equal(u.searchParams.get("state"), "gagenda.abc");
    assert.equal(u.searchParams.get("login_hint"), "paul@gmail.com");
  });

  test("⚠️  la SEULE adresse de retour déclarée chez Google : celle de la connexion", () => {
    assert.equal(CHEMIN_RETOUR, "/api/auth/google/callback");
  });

  test("⚠️  l'agenda se décoche sur l'écran de Google : ce qui a été accordé est vérifié, pas supposé", () => {
    assert.equal(agendaAccorde(["openid", "https://www.googleapis.com/auth/userinfo.email", PORTEE_AGENDA]), true);
    assert.equal(agendaAccorde(["openid", "https://www.googleapis.com/auth/userinfo.email"]), false);
    assert.equal(agendaAccorde(["https://www.googleapis.com/auth/calendar.readonly"]), false);
    assert.equal(agendaAccorde([]), false);
  });
});

describe("⚠️  ce qu'un refus du point de jeton de Google veut dire", () => {
  test("la liaison ne vaut plus : la personne a retiré l'accès, ou le jeton n'a pas servi depuis six mois", () => {
    const r = classerRefus(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
    assert.ok(r instanceof RefusDeJeton);
    assert.deepEqual([r.nature, r.code], ["rompue", "invalid_grant"]);
  });

  test("⚠️  NOTRE application est refusée — la réponse RÉELLE à une application inconnue (relevée le 07/10/2026)", () => {
    assert.equal(classerRefus(401, { error: "invalid_client", error_description: "The OAuth client was not found." }).nature, "application");
    assert.equal(classerRefus(400, { error: "unauthorized_client" }).nature, "application");
    assert.equal(classerRefus(400, { error: "invalid_scope" }).nature, "application");
  });

  test("l'administrateur d'un Google Workspace bloque l'application : c'est à lui d'agir", () => {
    assert.equal(classerRefus(400, { error: "admin_policy_enforced" }).nature, "accord");
  });

  test("une panne n'est pas une rupture", () => {
    assert.equal(classerRefus(503, null).nature, "passager");
    assert.equal(classerRefus(0, { error: "reseau" }).nature, "passager");
    assert.equal(classerRefus(429, { error: "slow_down" }).nature, "passager");
    assert.equal(classerRefus(500, "<html>").nature, "passager");
  });

  test("pourquoi le parcours est revenu sans code", () => {
    assert.equal(motifDuRetour("access_denied"), "annule");
    assert.equal(motifDuRetour("admin_policy_enforced"), "accord_requis");
    assert.equal(motifDuRetour("server_error"), "indisponible");
    assert.equal(motifDuRetour("invalid_request"), "refuse");
  });
});

describe("l'échange du code, le renouvellement, la révocation", () => {
  const jetonIdentite = (c: Record<string, unknown>) => `e30.${Buffer.from(JSON.stringify(c)).toString("base64url")}.signature`;
  const reponse = (plus: Record<string, unknown> = {}) => ({
    statut: 200,
    corps: {
      access_token: "ACCES",
      refresh_token: "RENOUVELLEMENT",
      expires_in: 3599,
      scope: `openid https://www.googleapis.com/auth/userinfo.email ${PORTEE_AGENDA}`,
      token_type: "Bearer",
      id_token: jetonIdentite({ sub: "108204268033311374519", email: "Paul.Durand@Gmail.com", email_verified: true, name: "Paul Durand" }),
      ...plus,
    },
  });
  const commun = { clientId: "app", clientSecret: "secret" };
  const demande = { ...commun, code: "CODE", retour: "https://node-os.fr/api/auth/google/callback", verificateur: "VERIF" };

  test("le code devient des jetons et une identité ; un compte personnel n'a pas de domaine", async () => {
    let recu: { adresse: string; champs: Record<string, string> } | null = null;
    const { jetons, identite } = await echangerCode(demande, async (adresse, champs) => {
      recu = { adresse, champs };
      return reponse();
    });
    assert.equal(recu!.adresse, "https://oauth2.googleapis.com/token");
    assert.deepEqual(recu!.champs, {
      client_id: "app",
      client_secret: "secret",
      grant_type: "authorization_code",
      code: "CODE",
      redirect_uri: "https://node-os.fr/api/auth/google/callback",
      code_verifier: "VERIF",
    });
    assert.deepEqual([jetons.acces, jetons.rafraichissement, jetons.dureeSecondes], ["ACCES", "RENOUVELLEMENT", 3599]);
    assert.deepEqual(identite, { compte: "paul.durand@gmail.com", nom: "Paul Durand", identifiant: "108204268033311374519", annuaire: "" });
  });

  test("une durée absente ou farfelue : le jeton est tenu pour bref, jamais pour éternel", async () => {
    const duree = async (expires_in: unknown) => (await echangerCode(demande, async () => reponse({ expires_in }))).jetons.dureeSecondes;
    assert.equal(await duree(undefined), 300);
    assert.equal(await duree("demain"), 300);
    assert.equal(await duree(-5), 300);
    assert.equal(await duree(0), 300);
    // Un jeton annoncé pour onze jours serait gardé sans renouvellement bien après sa mort.
    assert.equal(await duree(999_999), 86_400);
    assert.equal(await duree(3599), 3599);
  });

  test("un compte Google Workspace porte son domaine", async () => {
    const id_token = jetonIdentite({ sub: "42", email: "paul@atelier-durand.fr", hd: "Atelier-Durand.fr" });
    const { identite } = await echangerCode(demande, async () => reponse({ id_token }));
    assert.equal(identite.annuaire, "atelier-durand.fr");
  });

  test("⚠️  sans de quoi renouveler, ou sans l'agenda, la liaison est refusée d'emblée", async () => {
    await assert.rejects(
      echangerCode(demande, async () => reponse({ refresh_token: undefined })),
      (err: unknown) => err instanceof RefusDeJeton && err.code === "sans_renouvellement",
    );
    // La personne a décoché l'agenda sur l'écran de Google : rien ne servirait de relier.
    await assert.rejects(
      echangerCode(demande, async () => reponse({ scope: "openid https://www.googleapis.com/auth/userinfo.email" })),
      (err: unknown) => err instanceof RefusDeJeton && err.code === "agenda_refuse" && err.nature === "accord",
    );
    await assert.rejects(
      echangerCode(demande, async () => reponse({ id_token: jetonIdentite({ email: "sans-identifiant@gmail.com" }) })),
      (err: unknown) => err instanceof RefusDeJeton && err.code === "identite_illisible",
    );
  });

  test("le renouvellement ne redemande rien, et Google garde le même jeton de renouvellement", async () => {
    let champs: Record<string, string> = {};
    const jetons = await renouveler({ ...commun, annuaire: "", rafraichissement: "RENOUVELLEMENT", portees: ["ignoree"] }, async (_adresse, c) => {
      champs = c;
      return reponse({ refresh_token: undefined, id_token: undefined, access_token: "ACCES-2" });
    });
    assert.deepEqual(champs, { client_id: "app", client_secret: "secret", grant_type: "refresh_token", refresh_token: "RENOUVELLEMENT" });
    assert.deepEqual([jetons.acces, jetons.rafraichissement], ["ACCES-2", null], "absent d'une réponse = on garde celui qu'on a");
  });

  test("un refus au renouvellement est rangé, pas avalé", async () => {
    await assert.rejects(
      renouveler({ ...commun, annuaire: "", rafraichissement: "R", portees: [] }, async () => ({ statut: 400, corps: { error: "invalid_grant" } })),
      (err: unknown) => err instanceof RefusDeJeton && err.nature === "rompue",
    );
  });

  test("délier révoque la liaison chez Google — et un échec ne lève rien", async () => {
    let recu: Record<string, string> = {};
    assert.equal(
      await revoquer("RENOUVELLEMENT", async (adresse, champs) => {
        assert.equal(adresse, "https://oauth2.googleapis.com/revoke");
        recu = champs;
        return { statut: 200, corps: {} };
      }),
      true,
    );
    assert.deepEqual(recu, { token: "RENOUVELLEMENT" });
    // La réponse RÉELLE à un jeton que Google ne connaît pas (relevée le 07/10/2026).
    assert.equal(await revoquer("invente", async () => ({ statut: 400, corps: { error: "invalid_token" } })), false);
    assert.equal(
      await revoquer("x", async () => {
        throw new Error("réseau coupé");
      }),
      false,
    );
  });
});

describe("⚠️  le jeton ne part que chez Google, et un même 403 ne veut pas dire la même chose", () => {
  test("une adresse de l'API d'agenda de Google, et rien d'autre", () => {
    assert.equal(adresseSure("https://www.googleapis.com/calendar/v3/calendars"), true);
    for (const autre of [
      "http://www.googleapis.com/calendar/v3/calendars",
      "https://www.googleapis.com.evil.example/calendar/v3/calendars",
      "https://www.googleapis.com@evil.example/calendar/v3/x",
      "https://moi:secret@www.googleapis.com/calendar/v3/x",
      "https://www.googleapis.com/gmail/v1/users/me/messages",
      "https://www.googleapis.com/calendar/v2/x",
      "https://googleapis.com/calendar/v3/x",
    ]) {
      assert.equal(adresseSure(autre), false, autre);
    }
  });

  test("⚠️  un chemin qui sort de l'API d'agenda n'est PAS appelé : le jeton ne part pas", async () => {
    // `fetch` résout les « .. » avant d'envoyer : sans la garde, ce chemin
    // porterait le jeton de la personne vers une autre API de Google.
    for (const chemin of ["/../../drive/v3/files", "/../v2/calendars", "x", "/../../oauth2/v1/tokeninfo"]) {
      const f = fauxGoogle();
      const api = clientGoogle("jeton-valide", f.transport);
      await assert.rejects(
        api.appeler("GET", chemin),
        (err: unknown) => err instanceof ErreurDeFournisseur && err.code === "adresse_refusee",
        chemin,
      );
      assert.deepEqual(f.journal, [], `${chemin} : aucun appel ne doit être parti`);
    }
  });

  test("⚠️  aucune redirection n'est suivie jeton ou secret en main — ni chez Google, ni chez Microsoft", async () => {
    // Le transport réel ne se laisse pas rejouer ici (il appelle le réseau) :
    // c'est son réglage qui est tenu. Suivre un 3xx renverrait l'en-tête
    // d'autorisation à l'adresse que la réponse désigne.
    const { readFileSync } = await import("node:fs");
    // Vaut aussi pour le point de jeton : le corps y porte le secret de l'application.
    for (const fichier of [
      "src/lib/google-agenda/api.ts",
      "src/lib/google-agenda/oauth.ts",
      "src/lib/microsoft365/graph.ts",
      "src/lib/microsoft365/oauth.ts",
    ]) {
      const source = readFileSync(fichier, "utf8");
      const appels = source.match(/await fetch\(/g) ?? [];
      const manuels = source.match(/redirect: "manual"/g) ?? [];
      assert.ok(appels.length >= 1, `${fichier} : plus aucun appel réseau ?`);
      assert.equal(manuels.length, appels.length, `${fichier} : un appel suit les redirections`);
    }
  });

  test("⚠️  la RAISON avant le statut : ralentir, autorisation manquante, API non activée chez nous", () => {
    assert.equal(natureDe(403, "rateLimitExceeded"), "trop");
    assert.equal(natureDe(403, "userRateLimitExceeded"), "trop");
    assert.equal(natureDe(429, ""), "trop");
    assert.equal(natureDe(403, "insufficientPermissions"), "droit");
    assert.equal(natureDe(403, "forbidden"), "droit");
    // C'est chez NOUS : aucun client ne doit voir son miroir arrêté pour cela.
    assert.equal(natureDe(403, "accessNotConfigured"), "requete");
    assert.equal(natureDe(404, "notFound"), "absent");
    assert.equal(natureDe(410, "deleted"), "absent");
    assert.equal(natureDe(409, "duplicate"), "conflit");
    assert.equal(natureDe(503, "backendError"), "panne");
  });

  test("la réponse RÉELLE de Google à un jeton qu'il ne reconnaît pas (relevée le 07/10/2026)", async () => {
    const api = clientGoogle("un-autre-jeton", fauxGoogle().transport);
    await assert.rejects(api.appeler("POST", "/calendars", { summary: "x" }), (err: unknown) => {
      assert.ok(err instanceof ErreurDeFournisseur);
      assert.deepEqual([err.nature, err.statut, err.code], ["jeton", 401, "authError"]);
      assert.equal(JSON.stringify({ ...err, message: err.message }).includes("un-autre-jeton"), false);
      return true;
    });
    assert.equal((JETON_REFUSE.corps as { error: { status: string } }).error.status, "UNAUTHENTICATED");
  });
});

describe("ce qui s'écrit dans Google Agenda", () => {
  test("une journée entière : deux DATES, la fin exclue ; une échéance ne bloque pas la journée", () => {
    const e = evenementGoogle(jour("conge-7", "2026-10-12", { dernierJour: "2026-10-16", occupe: true } as Partial<ElementAgenda>));
    assert.deepEqual(e.start, { date: "2026-10-12" });
    // ⚠️  Un congé du 12 au 16 s'écrit « du 12 au 17 ».
    assert.deepEqual(e.end, { date: "2026-10-17" });
    assert.equal(e.transparency, "opaque", "un congé rend la personne indisponible");
    assert.deepEqual(e.reminders, { useDefault: false, overrides: [] });
    assert.equal(evenementGoogle(jour("tache-1", "2026-12-31")).transparency, "transparent");
    assert.deepEqual(evenementGoogle(jour("tache-1", "2026-12-31")).end, { date: "2027-01-01" });
  });

  test("une relance à heure dite : deux INSTANTS, et un rappel un quart d'heure avant", () => {
    const e = evenementGoogle({
      uid: "relance-12@atelier.node-os.fr",
      titre: "Relance : rappeler Mme Martin",
      modifie: new Date(0),
      jourEntier: false,
      debut: new Date("2026-10-07T08:30:00.000Z"),
      fin: new Date("2026-10-07T09:00:00.000Z"),
    });
    assert.deepEqual(e.start, { dateTime: "2026-10-07T08:30:00.000Z" });
    assert.deepEqual(e.end, { dateTime: "2026-10-07T09:00:00.000Z" });
    assert.deepEqual(e.reminders, { useDefault: false, overrides: [{ method: "popup", minutes: 15 }] });
  });

  test("⚠️  Google lit la description comme du HTML : ce qu'un client a saisi y reste du texte", () => {
    const e = evenementGoogle(jour("t", "2026-10-08", { detail: 'Projet : <a href="https://piege.example">Atelier & Fils</a>' } as Partial<ElementAgenda>));
    assert.equal(e.description, "Projet : &lt;a href=\"https://piege.example\"&gt;Atelier &amp; Fils&lt;/a&gt;");
  });

  test("le lien de retour vers NØDE OS n'est posé que s'il est en https", () => {
    assert.deepEqual(evenementGoogle(jour("t", "2026-10-08")).source, { title: "NØDE OS", url: "https://atelier.node-os.fr/x/t" });
    assert.equal("source" in evenementGoogle(jour("t", "2026-10-08", { lien: "javascript:alert(1)" } as Partial<ElementAgenda>)), false);
    assert.equal("source" in evenementGoogle(jour("t", "2026-10-08", { lien: undefined } as Partial<ElementAgenda>)), false);
  });

  test("⚠️  la marque ne change JAMAIS, et chaque événement la porte", () => {
    assert.equal(MARQUE, "nodeos_echeance");
    assert.deepEqual(evenementGoogle(jour("tache-9@atelier.node-os.fr", "2026-10-08")).extendedProperties, {
      private: { nodeos_echeance: "tache-9@atelier.node-os.fr" },
    });
  });

  test("l'identifiant d'événement : le numéro du miroir tel quel, tout autre condensé — toujours admis par Google", () => {
    const hexa = "0123456789abcdef0123456789abcdef";
    assert.equal(identifiantDEvenement(hexa), hexa);
    const autre = identifiantDEvenement("Essai 14:05 — avec des caractères refusés");
    assert.match(autre, /^[a-v0-9]{5,1024}$/);
    assert.equal(identifiantDEvenement("Essai 14:05 — avec des caractères refusés"), autre, "stable : une création rejouée retombe sur le même");
    assert.match(identifiantDEvenement("abc"), /^[a-v0-9]{5,1024}$/, "trop court pour Google : condensé");
    assert.match(identifiantDEvenement("xyz-wwww"), /^[a-v0-9]{5,1024}$/, "des lettres au-delà de « v »");
  });
});

describe("le Google Agenda de la personne, par l'API", () => {
  const prete = (o: { pageDe?: number } = {}) => {
    const f = fauxGoogle(o);
    return { f, agenda: agendaGoogle(clientGoogle("jeton-valide", f.transport)) };
  };

  test("⚠️  Google ne laisse pas retrouver un agenda par son nom : `calendrier` en crée toujours un", async () => {
    const { f, agenda } = prete();
    const premier = await agenda.calendrier("NØDE OS");
    assert.equal(premier.retrouve, false);
    assert.deepEqual([...f.calendriers.values()], [{ summary: "NØDE OS" }]);
    // C'est l'identifiant gardé par le miroir qui évite d'en créer deux : rappelé, il en naît un second.
    assert.notEqual((await agenda.calendrier("NØDE OS")).id, premier.id);
    assert.equal(f.journal.some((a) => a.startsWith("GET /users/me/calendarList")), false, "la liste des agendas ne nous est pas ouverte");
  });

  test("un agenda que Google dit créé sans en rendre l'identifiant n'est pas adopté", async () => {
    // Garder « rien » pour identifiant ferait recréer un agenda à chaque passe.
    for (const corps of [{ summary: "NØDE OS" }, { id: "" }, { id: 42 }, null]) {
      const { f, agenda } = prete();
      f.forcer({ statut: 200, corps, attendreS: null });
      await assert.rejects(
        agenda.calendrier("NØDE OS"),
        (err: unknown) => err instanceof ErreurDeFournisseur && err.code === "calendrier_sans_identifiant",
        JSON.stringify(corps),
      );
    }
  });

  test("⚠️  une création rejouée avec le même numéro ne crée pas de second événement — par construction", async () => {
    const { f, agenda } = prete();
    const { id } = await agenda.calendrier("NØDE OS");
    const premier = await agenda.creer(id, jour("a", "2026-10-08"), "0123456789abcdef0123456789abcdef");
    assert.equal(await agenda.creer(id, jour("a", "2026-10-08"), "0123456789abcdef0123456789abcdef"), premier);
    assert.equal(f.evenements.size, 1);
    assert.equal(premier, `${id} 0123456789abcdef0123456789abcdef`, "l'identifiant rendu au miroir porte l'agenda et l'événement");
  });

  test("⚠️  seuls les événements qui portent notre marque sont rendus — page après page", async () => {
    const { f, agenda } = prete({ pageDe: 2 });
    const { id } = await agenda.calendrier("NØDE OS");
    for (const [i, uid] of ["a", "b", "c", "d", "e"].entries()) await agenda.creer(id, jour(uid, "2026-10-08"), `0000000000000000000000000000000${i}`);
    // Ajouté à la main par la personne, dans cet agenda : aucune marque.
    f.evenements.set(`${id} perso`, { id: "perso", calendrier: id, corps: { summary: "Dentiste" }, annule: false });
    const marques = await agenda.marques(id);
    assert.deepEqual(marques.map((m) => m.uid).sort(), ["a", "b", "c", "d", "e"]);
    assert.ok(marques.every((m) => m.id.startsWith(`${id} `)));
    assert.ok(f.journal.filter((a) => a === `GET /calendars/${id}/events`).length >= 3, "la liste a été suivie de page en page");
  });

  test("retrouver une échéance par sa marque", async () => {
    const { agenda } = prete();
    const { id } = await agenda.calendrier("NØDE OS");
    const evt = await agenda.creer(id, jour("relance-12@atelier.node-os.fr", "2026-10-08"), "0123456789abcdef0123456789abcdef");
    assert.equal(await agenda.trouver(id, "relance-12@atelier.node-os.fr"), evt);
    assert.equal(await agenda.trouver(id, "inconnue"), null);
  });

  test("⚠️  modifier REMPLACE l'événement : une journée devient une heure dite sans laisser deux formes de date", async () => {
    const { f, agenda } = prete();
    const { id } = await agenda.calendrier("NØDE OS");
    const evt = await agenda.creer(id, jour("a", "2026-10-08"), "0123456789abcdef0123456789abcdef");
    const aHeureDite: ElementAgenda = { uid: "a", titre: "T", modifie: new Date(0), jourEntier: false, debut: new Date("2026-10-08T08:00:00Z"), fin: new Date("2026-10-08T08:30:00Z") };
    assert.equal(await agenda.modifier(evt, aHeureDite), true);
    const corps = [...f.evenements.values()][0].corps;
    assert.deepEqual(corps.start, { dateTime: "2026-10-08T08:00:00.000Z" }, "le faux refuse un mélange de date et d'instant");
    assert.deepEqual((corps.extendedProperties as { private: Record<string, string> }).private, { nodeos_echeance: "a" }, "la marque survit au remplacement");
  });

  test("⚠️  un événement supprimé reste « annulé » chez Google : il se laisse écrire, et n'est pas revenu pour autant", async () => {
    const { f, agenda } = prete();
    const { id } = await agenda.calendrier("NØDE OS");
    const evt = await agenda.creer(id, jour("a", "2026-10-08"), "0123456789abcdef0123456789abcdef");
    await agenda.supprimer(evt);
    await agenda.supprimer(evt);
    assert.deepEqual(f.marques(), [], "il n'est plus dans l'agenda");
    assert.equal(await agenda.modifier(evt, jour("a", "2026-10-09")), false, "« annulé » = n'existe plus pour le miroir");
    assert.equal(await agenda.trouver(id, "a"), null);
    assert.deepEqual(await agenda.marques(id), [], "ce qui est supprimé n'est pas relu comme présent");
    assert.equal(await agenda.estVide(id), true, "ni compté pour décider que l'agenda est vide");
    // Et quand Google répond « supprimé » ou « introuvable », c'est la même chose.
    const autre = await agenda.creer(id, jour("b", "2026-10-08"), "1123456789abcdef0123456789abcdef");
    f.forcer(DEJA_SUPPRIME);
    assert.equal(await agenda.modifier(autre, jour("b", "2026-10-09")), false);
    assert.equal(await agenda.modifier("identifiant-sans-agenda", jour("b", "2026-10-09")), false);
  });

  test("⚠️  l'agenda supprimé se reconnaît — à l'existence, à la création, à la liste", async () => {
    const { f, agenda } = prete();
    const { id } = await agenda.calendrier("NØDE OS");
    assert.equal(await agenda.existe(id), true);
    f.calendriers.clear();
    assert.equal(await agenda.existe(id), false);
    await assert.rejects(agenda.creer(id, jour("a", "2026-10-08"), "0123456789abcdef0123456789abcdef"), CalendrierAbsent);
    await assert.rejects(agenda.marques(id), CalendrierAbsent);
    await assert.rejects(agenda.trouver(id, "a"), CalendrierAbsent);
  });

  test("vide ou non — c'est ce qui décide si l'on peut supprimer l'agenda en déliant", async () => {
    const { f, agenda } = prete();
    const { id } = await agenda.calendrier("NØDE OS");
    assert.equal(await agenda.estVide(id), true);
    const evt = await agenda.creer(id, jour("a", "2026-10-08"), "0123456789abcdef0123456789abcdef");
    assert.equal(await agenda.estVide(id), false);
    await agenda.supprimer(evt);
    assert.equal(await agenda.estVide(id), true, "un événement annulé ne compte pas");
    // Celui de la personne, lui, compte : son agenda n'est pas à nous.
    f.evenements.set(`${id} perso`, { id: "perso", calendrier: id, corps: { summary: "Dentiste" }, annule: false });
    assert.equal(await agenda.estVide(id), false);
    await agenda.supprimerCalendrier(id);
    await agenda.supprimerCalendrier(id);
    assert.equal(f.calendriers.size, 0);
  });

  test("⚠️  « ralentissez » et « API non activée » ne sont JAMAIS pris pour « autorisation retirée »", async () => {
    const { f, agenda } = prete();
    const { id } = await agenda.calendrier("NØDE OS");
    for (const [reponse, nature] of [[TROP_VITE, "trop"], [API_NON_ACTIVEE, "requete"], [PORTEE_INSUFFISANTE, "droit"]] as const) {
      f.forcer(reponse);
      await assert.rejects(agenda.existe(id), (err: unknown) => err instanceof ErreurDeFournisseur && err.nature === nature, nature);
    }
  });
});

describe("le miroir et l'essai technique, de bout en bout, sur le faux Google Agenda", () => {
  function memoire(): { depot: DepotMiroir; calendrier: () => string | null } {
    const lignes = new Map<string, LigneMiroir>();
    let calendrier: string | null = null;
    return {
      calendrier: () => calendrier,
      depot: {
        lignes: async () => [...lignes.values()].map((l) => ({ ...l })),
        poserCalendrier: async (id) => void (calendrier = id),
        adopter: async (marques) => {
          lignes.clear();
          for (const m of marques) lignes.set(m.uid, { ...m, empreinte: "" });
        },
        preparer: async (uid, transaction) => void lignes.set(uid, { uid, evenement: null, transaction, empreinte: "" }),
        confirmer: async (uid, evenement, empreinte) => void Object.assign(lignes.get(uid) ?? {}, { evenement, empreinte }),
        oublier: async (uid) => void lignes.delete(uid),
      },
    };
  }

  test("trois passes : tout écrire, ne rien refaire, puis suivre ce qui a bougé", async () => {
    const f = fauxGoogle();
    const m = memoire();
    let t = 0;
    const passe = (elements: ElementAgenda[]) =>
      executerMiroir({
        distant: agendaGoogle(clientGoogle("jeton-valide", f.transport)),
        depot: m.depot,
        nom: "NØDE OS",
        calendrier: m.calendrier(),
        elements,
        budget: 100,
        // Le numéro du miroir, tel que le service le tire : de l'hexadécimal.
        transaction: () => (++t).toString(16).padStart(32, "0"),
        aujourdhui: "2026-10-06",
      });

    const depart = [jour("tache-1", "2026-10-08"), jour("conge-2", "2026-10-12", { dernierJour: "2026-10-16", occupe: true } as Partial<ElementAgenda>)];
    assert.equal((await passe(depart)).crees, 2);
    assert.deepEqual(f.marques(), ["conge-2", "tache-1"]);

    const avant = f.journal.length;
    await passe(depart);
    assert.deepEqual(f.journal.slice(avant), [`GET /calendars/${m.calendrier()}`], "un seul appel : l'agenda existe-t-il encore ?");

    const bilan = await passe([jour("tache-1", "2026-10-09"), jour("tache-3", "2026-10-20")]);
    assert.deepEqual([bilan.crees, bilan.modifies, bilan.supprimes, bilan.aJour], [1, 1, 1, 2]);
    assert.deepEqual(f.marques(), ["tache-1", "tache-3"]);
    assert.equal(f.calendriers.size, 1, "un seul agenda « NØDE OS » en trois passes");
  });

  test("⚠️  une échéance retirée puis revenue ne bute pas sur l'identifiant « annulé » : elle reçoit un numéro neuf", async () => {
    const f = fauxGoogle();
    const m = memoire();
    let t = 0;
    const passe = (elements: ElementAgenda[]) =>
      executerMiroir({
        distant: agendaGoogle(clientGoogle("jeton-valide", f.transport)),
        depot: m.depot,
        nom: "NØDE OS",
        calendrier: m.calendrier(),
        elements,
        budget: 100,
        transaction: () => (++t).toString(16).padStart(32, "0"),
        aujourdhui: "2026-10-06",
      });
    await passe([jour("tache-1", "2026-10-08")]);
    await passe([]);
    assert.deepEqual(f.marques(), []);
    await passe([jour("tache-1", "2026-10-08")]);
    assert.deepEqual(f.marques(), ["tache-1"], "revenue — sous un autre identifiant, l'ancien restant pris chez Google");
  });

  test("l'essai technique : dix gestes dans un agenda d'essai, et rien ne reste", async () => {
    const f = fauxGoogle();
    f.calendriers.set("perso@group.calendar.google.com", { summary: "Famille" });
    const etapes = await sonderLAgenda(agendaGoogle(clientGoogle("jeton-valide", f.transport)), "Google", new Date("2026-10-07T14:05:09.000Z"));
    assert.deepEqual(etapes.filter((e) => !e.ok), [], "chaque étape réussit sur le faux Google Agenda");
    assert.equal(etapes.length, 10);
    assert.deepEqual([...f.calendriers.keys()], ["perso@group.calendar.google.com"], "l'agenda d'essai a été supprimé, l'autre n'a pas bougé");
  });

  test("l'essai sans accès s'arrête à la première étape, et le dit par la raison de Google", async () => {
    const etapes = await sonderLAgenda(agendaGoogle(clientGoogle("mauvais-jeton", fauxGoogle().transport)), "Google", new Date("2026-10-07T14:05:09.000Z"));
    assert.deepEqual(etapes, [{ nom: "Créer un calendrier d'essai", ok: false, detail: "Google a répondu 401 (authError)." }]);
  });
});
