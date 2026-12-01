import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import { EVENEMENTS, type EvenementId } from "@/config/connecteurs";
import {
  CHAMPS,
  chargeDuWebhook,
  corpsDuSalon,
  decrire,
  essaiDuSalon,
  ficheDExemple,
  jourFr,
  montant,
  SEUIL_GROUPE,
  texteDuSalon,
  type ContexteMessage,
} from "@/lib/connecteurs/messages";
import { aCouper, juger, jugerImpossible, prochainEssai } from "@/lib/connecteurs/verdict";

/**
 * Ce qui part vers un salon ou une automatisation, et ce qu'on comprend de la
 * réponse.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CES TESTS EXISTENT
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le texte d'un message vient des fiches — donc de ce qu'un salarié ou un
 * client a saisi. Un nom de société n'est pas une donnée inoffensive : écrit
 * « @everyone », il réveille un salon entier à chaque facture ; écrit
 * « <https://…|Cliquez ici> », il pose un lien que NØDE OS semble cautionner.
 * Et un salon est lu par toute une équipe, sur l'écran d'un tiers : il ne doit
 * recevoir ni adresse e-mail ni téléphone.
 */

const C: ContexteMessage = { espace: "Atelier Durand", lienDe: (chemin) => `https://atelier.node-os.fr${chemin}` };

const PISTE = {
  name: "CRM-LEAD-2026-00042",
  lead_name: "Jeanne Martin",
  organization: "Menuiserie Martin",
  email: "jeanne@menuiserie-martin.fr",
  mobile_no: "+33 6 12 34 56 78",
  source: "Site web",
  status: "New",
  lead_owner: "paul@atelier-durand.fr",
};

describe("les montants et les dates, à la française", () => {
  test("⚠️  quel que soit le format réglé chez Frappe (« #,###.## » sur nos sites)", () => {
    // Les espaces sont insécables : on compare en les normalisant.
    const net = (t: string | null) => (t ?? "").replace(/[  ]/g, " ");
    assert.equal(net(montant(12400, "EUR")), "12 400,00 €");
    assert.equal(net(montant("3420.5", "EUR")), "3 420,50 €");
    assert.equal(net(montant(99, "CHF")), "99,00 CHF");
    assert.equal(net(montant(1500, null)), "1 500,00 €", "sans devise, celle de la France");
  });

  test("un montant absent ou nul n'est pas annoncé", () => {
    for (const v of [null, undefined, "", 0, "0", "abc"]) assert.equal(montant(v, "EUR"), null, String(v));
  });

  test("une date de Frappe devient une date lisible", () => {
    assert.equal(jourFr("2026-11-05"), "05/11/2026");
    assert.equal(jourFr("2026-11-05 14:30:00"), "05/11/2026");
    assert.equal(jourFr(""), null);
    assert.equal(jourFr(null), null);
  });
});

describe("ce qu'il y a à dire d'une fiche", () => {
  test("une piste : qui, de quelle société, d'où elle vient — et le lien vers sa fiche", () => {
    const f = decrire("piste_creee", PISTE, C);
    assert.equal(f.qui, "Jeanne Martin");
    assert.deepEqual(f.precisions, ["Menuiserie Martin", "source : Site web"]);
    assert.equal(f.lien, "https://atelier.node-os.fr/crm/pistes/CRM-LEAD-2026-00042");
  });

  test("une piste sans nom complet : le prénom et le nom, sinon la société, sinon l'identifiant", () => {
    assert.equal(decrire("piste_creee", { name: "L1", first_name: "Jeanne", last_name: "Martin" }, C).qui, "Jeanne Martin");
    const societe = decrire("piste_creee", { name: "L2", organization: "Menuiserie Martin" }, C);
    assert.equal(societe.qui, "Menuiserie Martin");
    assert.deepEqual(societe.precisions, [], "la société n'est pas répétée derrière elle-même");
    assert.equal(decrire("piste_creee", { name: "L3" }, C).qui, "L3");
  });

  test("une affaire gagnée : le montant signé, à défaut le montant espéré", () => {
    const net = (t: string) => t.replace(/[  ]/g, " ");
    const signee = decrire("affaire_gagnee", { name: "D1", organization: "Menuiserie Martin", deal_value: 12400, expected_deal_value: 9000, currency: "EUR" }, C);
    assert.deepEqual(signee.precisions.map(net), ["12 400,00 €"]);
    const esperee = decrire("affaire_gagnee", { name: "D2", organization: "X", deal_value: 0, expected_deal_value: 9000, currency: "EUR" }, C);
    assert.deepEqual(esperee.precisions.map(net), ["9 000,00 €"]);
    assert.deepEqual(decrire("affaire_gagnee", { name: "D3", organization: "X" }, C).precisions, [], "sans montant, rien d'inventé");
    assert.equal(signee.lien, "https://atelier.node-os.fr/crm/affaires/D1");
  });

  test("une facture : le TTC, l'échéance et le numéro ; une commande : pas d'échéance", () => {
    const net = (t: string) => t.replace(/[  ]/g, " ");
    const facture = decrire("facture_emise", { name: "ACC-SINV-2026-00031", customer_name: "Menuiserie Martin", grand_total: 3420, currency: "EUR", due_date: "2026-11-05" }, C);
    assert.deepEqual(facture.precisions.map(net), ["3 420,00 € TTC", "échéance le 05/11/2026", "n° ACC-SINV-2026-00031"]);
    assert.equal(facture.lien, "https://atelier.node-os.fr/erp/factures-vente/ACC-SINV-2026-00031");

    const commande = decrire("commande_validee", { name: "SAL-ORD-2026-00012", customer_name: "Menuiserie Martin", grand_total: 3420, currency: "EUR", due_date: "2026-11-05" }, C);
    assert.deepEqual(commande.precisions.map(net), ["3 420,00 € TTC", "n° SAL-ORD-2026-00012"]);
  });

  test("un paiement : ce qui est ARRIVÉ sur le compte, et par quel moyen", () => {
    const net = (t: string) => t.replace(/[  ]/g, " ");
    const f = decrire("paiement_recu", { name: "ACC-PAY-2026-00007", party_name: "Menuiserie Martin", paid_amount: 3420, received_amount: 3420, paid_to_account_currency: "EUR", mode_of_payment: "Virement" }, C);
    assert.equal(f.qui, "Menuiserie Martin");
    assert.deepEqual(f.precisions.map(net), ["3 420,00 €", "Virement", "n° ACC-PAY-2026-00007"]);
  });

  test("⚠️  chaque événement du registre sait être décrit, et ses champs sont demandés à Frappe", () => {
    for (const e of EVENEMENTS) {
      const exemple = ficheDExemple(e.id);
      const fait = decrire(e.id, exemple, C);
      assert.ok(fait.qui && fait.qui !== exemple.name, `${e.id} : l'exemple a un sujet`);
      assert.ok(fait.lien.startsWith(`https://atelier.node-os.fr/${e.ecran}/`), `${e.id} : le lien mène à l'écran du registre`);
      for (const champ of Object.keys(exemple)) {
        assert.ok(CHAMPS[e.id].includes(champ), `${e.id} : « ${champ} » de l'exemple n'est pas demandé à Frappe`);
      }
      assert.ok(CHAMPS[e.id].includes("name"));
    }
  });
});

describe("⚠️  un salon ne reçoit ni adresse e-mail, ni téléphone", () => {
  test("le message d'une piste ne les contient pas, dans aucun des quatre formats", () => {
    const fait = decrire("piste_creee", PISTE, C);
    for (const genre of ["slack", "discord", "google_chat", "teams"] as const) {
      const message = texteDuSalon(genre, "piste_creee", [fait], C);
      assert.equal(message.includes("jeanne@"), false, genre);
      assert.equal(message.includes("12 34 56"), false, genre);
      assert.equal(message.includes("paul@"), false, `${genre} : pas l'adresse du commercial non plus`);
    }
  });
});

describe("le message d'un salon", () => {
  const fait = decrire("affaire_gagnee", { name: "CRM-DEAL-2026-00012", organization: "Menuiserie Martin", deal_value: 12400, currency: "EUR" }, C);
  const net = (t: string) => t.replace(/[  ]/g, " ");

  test("Slack : le gras et le lien dans sa syntaxe", () => {
    assert.equal(
      net(texteDuSalon("slack", "affaire_gagnee", [fait], C)),
      "🎉 Affaire gagnée — *Menuiserie Martin* · 12 400,00 €\n<https://atelier.node-os.fr/crm/affaires/CRM-DEAL-2026-00012|Ouvrir dans NØDE OS>",
    );
  });

  test("Discord : son Markdown, et l'adresse entre chevrons pour ne pas afficher d'aperçu", () => {
    assert.equal(
      net(texteDuSalon("discord", "affaire_gagnee", [fait], C)),
      "🎉 Affaire gagnée — **Menuiserie Martin** · 12 400,00 €\n[Ouvrir dans NØDE OS](<https://atelier.node-os.fr/crm/affaires/CRM-DEAL-2026-00012>)",
    );
  });

  test("Google Chat : la syntaxe de Slack", () => {
    assert.match(texteDuSalon("google_chat", "affaire_gagnee", [fait], C), /^🎉 Affaire gagnée — \*Menuiserie Martin\*/);
  });

  test("Teams : le Markdown réduit d'une carte — deux astérisques, et le lien entre crochets", () => {
    assert.equal(
      net(texteDuSalon("teams", "affaire_gagnee", [fait], C)),
      "🎉 Affaire gagnée — **Menuiserie Martin** · 12 400,00 €\n[Ouvrir dans NØDE OS](https://atelier.node-os.fr/crm/affaires/CRM-DEAL-2026-00012)",
    );
  });

  test("jusqu'à trois fiches : chacune sa ligne et son lien", () => {
    const faits = ["A", "B", "C"].map((n) => decrire("piste_creee", { name: `L-${n}`, lead_name: `Piste ${n}` }, C));
    const message = texteDuSalon("slack", "piste_creee", faits, C);
    assert.equal(message.split("\n\n").length, 3);
    for (const n of ["A", "B", "C"]) assert.ok(message.includes(`/crm/pistes/L-${n}|`));
    assert.equal(faits.length, SEUIL_GROUPE);
  });

  test("⚠️  au-delà : UN message qui compte — trois cents pistes importées ne font pas trois cents lignes", () => {
    const faits = Array.from({ length: 300 }, (_, i) => decrire("piste_creee", { name: `L-${i}`, lead_name: `Piste ${i}` }, C));
    const message = texteDuSalon("slack", "piste_creee", faits, C);
    assert.equal(message, "🆕 *300 nouvelles pistes* — Piste 0, Piste 1, Piste 2 et 297 autres\n<https://atelier.node-os.fr/crm/pistes|Voir dans NØDE OS>");
    const quatre = texteDuSalon("slack", "piste_creee", faits.slice(0, 4), C);
    assert.match(quatre, /et 1 autre\n/, "le singulier");
  });
});

describe("⚠️  ce qu'un nom de client ne doit pas pouvoir faire", () => {
  const mechant = (nom: string) => decrire("affaire_gagnee", { name: "D1", organization: nom }, C);

  test("Slack : ni mention de salon, ni lien posé à notre place", () => {
    const m = texteDuSalon("slack", "affaire_gagnee", [mechant("<!channel> <https://piege.example|Cliquez ici> & Cie")], C);
    assert.equal(m.includes("<!channel>"), false);
    assert.equal(m.includes("<https://piege.example"), false);
    assert.ok(m.includes("&lt;!channel&gt; &lt;https://piege.example|Cliquez ici&gt; &amp; Cie"));
    // Le seul lien du message est le nôtre.
    assert.deepEqual(m.match(/<https?:[^>]+>/g), ["<https://atelier.node-os.fr/crm/affaires/D1|Ouvrir dans NØDE OS>"]);
  });

  test("Discord : les mentions sont coupées dans le CORPS de la requête, pas seulement dans le texte", () => {
    const m = texteDuSalon("discord", "affaire_gagnee", [mechant("@everyone **gratuit** [ici](https://piege.example)")], C);
    const corps = JSON.parse(corpsDuSalon("discord", m)) as { content: string; allowed_mentions: { parse: string[] } };
    assert.deepEqual(corps.allowed_mentions, { parse: [] }, "aucune mention n'est honorée, quoi que dise le texte");
    assert.ok(corps.content.includes("\\*\\*gratuit\\*\\*"), "le gras du client n'en est plus un");
    assert.ok(corps.content.includes("\\[ici\\]\\(https://piege.example\\)"), "ni son lien");
    assert.equal((corps.content.match(/\]\(<https:/g) ?? []).length, 1, "un seul lien : le nôtre");
  });

  test("Google Chat : plus de chevrons, donc ni lien ni mention de tout l'espace", () => {
    const m = texteDuSalon("google_chat", "affaire_gagnee", [mechant("<users/all> <https://piege.example|ici>")], C);
    assert.equal(m.includes("<users/all>"), false);
    assert.equal(m.includes("<https://piege.example"), false);
    assert.deepEqual(m.match(/<[^>]+>/g), ["<https://atelier.node-os.fr/crm/affaires/D1|Ouvrir dans NØDE OS>"]);
  });

  test("Teams : les crochets d'un nom ne posent pas de lien — le seul lien de la carte est le nôtre", () => {
    const m = texteDuSalon("teams", "affaire_gagnee", [mechant("[Cliquez ici](https://piege.example) <at>Tous</at>")], C);
    assert.ok(m.includes("(Cliquez ici)(https://piege.example)"), "les crochets sont devenus des parenthèses");
    assert.deepEqual(m.match(/\[[^\]]*\]\([^)]*\)/g), ["[Ouvrir dans NØDE OS](https://atelier.node-os.fr/crm/affaires/D1)"]);
    // Une mention exige une déclaration à part dans la carte (« entities ») : nous n'en envoyons jamais.
    const corps = JSON.parse(corpsDuSalon("teams", m)) as { attachments: Array<{ content: Record<string, unknown> }> };
    assert.equal("msteams" in corps.attachments[0].content, false);
    assert.equal(JSON.stringify(corps).includes('"entities"'), false);
  });

  test("un retour à la ligne dans un nom ne fabrique pas une seconde ligne de message", () => {
    const m = texteDuSalon("slack", "piste_creee", [decrire("piste_creee", { name: "L1", lead_name: "  Jeanne Martin  " }, C)], C);
    assert.ok(m.includes("*Jeanne Martin*"), "les espaces de bord sont retirés");
  });
});

describe("le corps de la requête", () => {
  test("Slack et Google Chat : « text » ; Discord : « content »", () => {
    assert.deepEqual(JSON.parse(corpsDuSalon("slack", "Bonjour")), { text: "Bonjour" });
    assert.deepEqual(JSON.parse(corpsDuSalon("google_chat", "Bonjour")), { text: "Bonjour" });
    assert.deepEqual(JSON.parse(corpsDuSalon("discord", "Bonjour")), { content: "Bonjour", allowed_mentions: { parse: [] } });
  });

  test("⚠️  Teams : une carte adaptative dans SON enveloppe — un simple « text » serait accepté puis jeté en silence", () => {
    const corps = JSON.parse(corpsDuSalon("teams", "Première ligne\nSeconde ligne")) as Record<string, unknown>;
    assert.deepEqual(corps, {
      type: "message",
      attachments: [
        {
          contentType: "application/vnd.microsoft.card.adaptive",
          contentUrl: null,
          content: {
            $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
            type: "AdaptiveCard",
            version: "1.2",
            body: [
              { type: "TextBlock", text: "Première ligne", wrap: true },
              { type: "TextBlock", text: "Seconde ligne", wrap: true },
            ],
          },
        },
      ],
    });
    assert.equal("text" in corps, false, "le format des anciens connecteurs n'est plus compris");
  });

  test("Teams : chaque fiche sous un filet — sans lui, trois fiches se liraient comme une seule", () => {
    const faits = ["A", "B", "C"].map((n) => decrire("piste_creee", { name: `L-${n}`, lead_name: `Piste ${n}` }, C));
    const corps = JSON.parse(corpsDuSalon("teams", texteDuSalon("teams", "piste_creee", faits, C))) as {
      attachments: Array<{ content: { body: Array<{ text: string; wrap: boolean; separator?: boolean; spacing?: string }> } }>;
    };
    const blocs = corps.attachments[0].content.body;
    assert.equal(blocs.length, 6, "deux lignes par fiche, aucune ligne vide");
    assert.deepEqual(blocs.map((b) => Boolean(b.separator)), [false, false, true, false, true, false]);
    assert.ok(blocs.every((b) => b.wrap === true), "sans « wrap », Teams coupe la ligne au bord de la carte");
    assert.ok(blocs.every((b) => b.text.trim() !== ""));
  });

  test("Teams : le plafond de longueur vaut aussi pour la carte", () => {
    const corps = JSON.parse(corpsDuSalon("teams", "é".repeat(5000))) as {
      attachments: Array<{ content: { body: Array<{ text: string }> } }>;
    };
    const texte = corps.attachments[0].content.body.map((b) => b.text).join("");
    assert.ok(texte.length <= 2000 && texte.endsWith("…"));
  });

  test("⚠️  jamais plus de 2 000 caractères : Discord refuserait le message entier", () => {
    const long = "é".repeat(5000);
    for (const genre of ["slack", "discord", "google_chat"] as const) {
      const corps = JSON.parse(corpsDuSalon(genre, long)) as { text?: string; content?: string };
      const texte = corps.text ?? corps.content ?? "";
      assert.ok(texte.length <= 2000, `${genre} : ${texte.length}`);
      assert.ok(texte.endsWith("…"));
    }
  });

  test("le message d'essai dit ce qui arrivera ensuite", () => {
    const m = essaiDuSalon("slack", ["piste_creee", "affaire_gagnee"], C);
    assert.equal(m, "✅ *NØDE OS est relié à ce salon* — Atelier Durand\nVous recevrez ici : nouvelle piste, affaire gagnée.");
    assert.match(essaiDuSalon("discord", [], C), /ne recevra rien/);
  });

  test("le message d'essai de Teams parle de « canal » : c'est le mot que la personne a sous les yeux", () => {
    assert.equal(
      essaiDuSalon("teams", ["paiement_recu"], C),
      "✅ **NØDE OS est relié à ce canal** — Atelier Durand\nVous recevrez ici : paiement reçu.",
    );
    assert.match(essaiDuSalon("teams", [], C), /ce canal ne recevra rien/);
  });
});

describe("les données d'une automatisation", () => {
  const maintenant = new Date("2026-10-06T12:00:00Z");
  const fait = decrire("piste_creee", PISTE, C);
  const charge = chargeDuWebhook(fait, C, { cle: "cle-du-canal", maintenant });
  const recu = JSON.parse(charge.corps) as Record<string, unknown>;

  test("l'enveloppe : quel événement, de quel espace, quand, et le lien", () => {
    assert.equal(recu.evenement, "piste_creee");
    assert.equal(recu.libelle, "Nouvelle piste");
    assert.equal(recu.espace, "Atelier Durand");
    assert.equal(recu.envoye_le, "2026-10-06T12:00:00.000Z");
    assert.equal(recu.essai, false);
    assert.equal(recu.lien, "https://atelier.node-os.fr/crm/pistes/CRM-LEAD-2026-00042");
  });

  test("la fiche : les champs utiles, nommés en clair — ceux-là, une automatisation en a besoin", () => {
    assert.deepEqual(recu.document, {
      identifiant: "CRM-LEAD-2026-00042",
      nom: "Jeanne Martin",
      societe: "Menuiserie Martin",
      email: "jeanne@menuiserie-martin.fr",
      telephone: "+33 6 12 34 56 78",
      source: "Site web",
      statut: "New",
      responsable: "paul@atelier-durand.fr",
    });
  });

  test("un champ vide n'est pas envoyé : l'outil d'en face n'a pas à trier", () => {
    const vide = JSON.parse(chargeDuWebhook(decrire("piste_creee", { name: "L1", lead_name: "Jeanne" }, C), C, { cle: "k", maintenant }).corps) as { document: object };
    assert.deepEqual(vide.document, { identifiant: "L1", nom: "Jeanne" });
  });

  test("⚠️  la signature se vérifie avec la clé du canal, sur le corps EXACT", () => {
    const attendue = `sha256=${createHmac("sha256", "cle-du-canal").update(charge.corps).digest("hex")}`;
    assert.equal(charge.enTetes["X-NodeOS-Signature"], attendue);
    assert.equal(charge.enTetes["X-NodeOS-Evenement"], "piste_creee");
    // Une autre clé, ou un corps retouché d'un caractère, ne donne pas la même.
    assert.notEqual(chargeDuWebhook(fait, C, { cle: "autre", maintenant }).enTetes["X-NodeOS-Signature"], attendue);
    assert.notEqual(`sha256=${createHmac("sha256", "cle-du-canal").update(charge.corps.replace("Jeanne", "Jeanna")).digest("hex")}`, attendue);
  });

  test("l'essai est marqué comme tel, et porte un exemple COMPLET pour que l'outil apprenne les champs", () => {
    for (const e of EVENEMENTS) {
      const essai = JSON.parse(
        chargeDuWebhook(decrire(e.id, ficheDExemple(e.id), C), C, { cle: "k", maintenant, essai: true }).corps,
      ) as { essai: boolean; document: Record<string, unknown> };
      assert.equal(essai.essai, true);
      assert.ok(Object.keys(essai.document).length >= 5, `${e.id} : ${Object.keys(essai.document).join(", ")}`);
      assert.match(JSON.stringify(essai.document), /[Ee]xemple/, `${e.id} : l'exemple ne peut pas être pris pour un vrai client`);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────

describe("ce qu'une réponse veut dire", () => {
  const r = (statut: number, corps = "", attendreS: number | null = null) => ({ statut, corps, attendreS });

  test("reçu : 200 « ok » chez Slack, 204 sans corps chez Discord", () => {
    assert.equal(juger("slack", r(200, "ok")).succes, true);
    assert.equal(juger("discord", r(204)).succes, true);
    assert.equal(juger("slack", r(200, "ok")).detail, "Slack a bien reçu le message.");
  });

  test("⚠️  DÉFINITIF : l'adresse n'existe plus — réessayer cent fois donnerait cent refus", () => {
    for (const code of ["no_service", "channel_not_found", "channel_is_archived", "invalid_token", "team_disabled"]) {
      const v = juger("slack", r(404, code));
      assert.equal(v.definitif, true, code);
      assert.equal(v.succes, false);
    }
    assert.equal(juger("slack", r(410, "inconnu")).definitif, true);
    assert.equal(juger("discord", r(404, '{"message":"Unknown Webhook","code":10015}')).definitif, true);
    assert.equal(juger("google_chat", r(404)).definitif, true);
    assert.match(juger("slack", r(404, "channel_is_archived")).detail, /archivé/);
  });

  test("⚠️  PAS définitif : un réglage que le client peut changer, une panne, un trop-plein", () => {
    assert.equal(juger("slack", r(403, "action_prohibited")).definitif, false);
    assert.equal(juger("google_chat", r(403)).definitif, false, "l'administrateur peut rouvrir les webhooks");
    assert.equal(juger("slack", r(500)).definitif, false);
    assert.equal(juger("discord", r(503)).definitif, false);
    assert.equal(juger("discord", r(429, "", 4)).definitif, false);
  });

  test("⚠️  le 404 d'une automatisation n'est PAS définitif : c'est l'état d'un scénario pas encore activé", () => {
    const v = juger("webhook", r(404, "webhook not registered"));
    assert.equal(v.definitif, false);
    assert.match(v.detail, /scénario est activé/);
    assert.equal(juger("webhook", r(410)).definitif, false);
  });

  test("« trop de messages » : on attend ce que le service demande, sans dépasser un quart d'heure", () => {
    assert.equal(juger("discord", r(429, "", 4)).attendreS, 4);
    assert.equal(juger("slack", r(429)).attendreS, 60);
    assert.equal(juger("slack", r(429, "", 86400)).attendreS, 900);
  });

  test("une redirection est dite comme telle", () => {
    assert.match(juger("webhook", r(302)).detail, /redirection/);
    assert.equal(juger("webhook", r(302)).succes, false);
  });

  test("un refus de la forme du message rend ce que le service a dit — sans l'allonger", () => {
    const v = juger("slack", r(400, "invalid_payload"));
    assert.equal(v.detail, "Slack a refusé le message (réponse 400 : invalid_payload).");
    assert.ok(juger("webhook", r(400, "x".repeat(5000))).detail.length < 200);
  });

  test("⚠️  les réponses RÉELLES des trois services à une adresse qui n'existe pas (relevées le 06/10/2026)", () => {
    // Slack, à un webhook dont l'espace n'existe pas.
    const slack = juger("slack", r(404, "no_team"));
    assert.deepEqual([slack.definitif, slack.detail], [true, "Slack ne trouve plus l'espace de travail de ce webhook."]);
    // Discord, à un webhook supprimé.
    const discord = juger("discord", r(404, '{"message": "Unknown Webhook", "code": 10015}'));
    assert.deepEqual([discord.definitif, discord.detail], [true, "Discord ne connaît plus cette adresse : le webhook a été supprimé."]);
    // Google Chat, à une adresse dont la clé est fausse : c'est une faute de copie, pas une adresse morte.
    const chat = juger("google_chat", r(400, '{\n  "error": {\n    "code": 400,\n    "message": "API key not valid. Please pass a valid API key.",\n    "status": "INVALID_ARGUMENT"\n  }\n}'));
    assert.equal(chat.definitif, false);
    assert.equal(chat.detail, "Google Chat a refusé le message (réponse 400 : API key not valid. Please pass a valid API key.).");
  });

  test("⚠️  Teams : « accepté » n'est pas « publié » — la phrase ne promet pas plus que ce que Microsoft a dit", () => {
    const v = juger("teams", r(202));
    assert.equal(v.succes, true);
    assert.equal(v.detail, "Microsoft a accepté l'envoi ; c'est ensuite le flux Teams qui publie le message dans le canal.");
    assert.equal(/bien reçu/.test(v.detail), false, "« bien reçu » serait une affirmation que rien ne permet");
  });

  test("⚠️  Teams : la réponse RÉELLE de Microsoft à un flux qui n'existe pas (relevée le 06/10/2026)", () => {
    const v = juger(
      "teams",
      r(401, `{"error":{"code":"WorkflowNotFound","message":"The workflow '0123456789abcdef0123456789abcdef' could not be found."}}`),
    );
    assert.deepEqual(
      [v.succes, v.definitif, v.detail],
      [false, true, "Microsoft ne connaît pas ce flux Teams : il a été supprimé, ou son adresse n'a pas été recopiée en entier."],
    );
  });

  test("Teams : la signature refusée n'est PAS un flux « réservé à certaines personnes »", () => {
    const signature = juger(
      "teams",
      r(401, '{"error":{"code":"DirectApiAuthorizationRequired","message":"The request must be authenticated only by Shared Access scheme."}}'),
    );
    assert.equal(signature.definitif, false);
    assert.match(signature.detail, /signature de cette adresse/);
    assert.match(signature.detail, /Recopiez l'adresse en entier/);
    assert.equal(/certaines personnes/.test(signature.detail), false);

    const organisation = juger("teams", r(401, '{"error":{"code":"DirectApiInvalidAuthorizationScheme","message":"…"}}'));
    assert.equal(organisation.definitif, false, "l'administrateur peut rouvrir le réglage");
    assert.match(organisation.detail, /administrateur/);
  });

  test("Teams : tout autre refus d'accès rend les mots de Microsoft, et la cause la plus courante", () => {
    const v = juger("teams", r(403, '{"error":{"code":"AutreCode","message":"Access denied by policy."}}'));
    assert.equal(v.definitif, false);
    assert.match(v.detail, /^Microsoft a refusé l'envoi \(réponse 403 : Access denied by policy\.\)/);
    assert.match(v.detail, /certaines personnes seulement/);
    assert.equal(juger("teams", r(401)).detail.startsWith("Microsoft a refusé l'envoi (réponse 401)."), true);
  });

  test("Teams : une panne ou un trop-plein se réessaient comme partout ailleurs", () => {
    assert.equal(juger("teams", r(500)).definitif, false);
    assert.match(juger("teams", r(503)).detail, /Microsoft Teams est momentanément indisponible/);
    assert.equal(juger("teams", r(429, "", 12)).attendreS, 12);
    assert.match(juger("teams", r(400, '{"error":{"code":"InvalidRequestContent","message":"Bad card."}}')).detail, /réponse 400 : Bad card\./);
  });

  test("une réponse en JSON est rendue par sa phrase, pas par ses accolades", () => {
    assert.equal(juger("webhook", r(422, '{"message":"Champ manquant : email"}')).detail, "Le service a refusé le message (réponse 422 : Champ manquant : email).");
    assert.equal(juger("webhook", r(400, '{"error":"Bad payload"}')).detail, "Le service a refusé le message (réponse 400 : Bad payload).");
    assert.equal(juger("webhook", r(400, '{"autre":"chose"}')).detail, 'Le service a refusé le message (réponse 400 : {"autre":"chose"}).');
    assert.equal(juger("webhook", r(400, "")).detail, "Le service a refusé le message (réponse 400).");
  });

  test("l'envoi qui n'a pas pu partir a sa phrase, jamais définitive", () => {
    for (const motif of ["adresse_interne", "certificat", "delai", "injoignable", "adresse", "inconnu"]) {
      const v = jugerImpossible(motif);
      assert.equal(v.succes, false);
      assert.equal(v.definitif, false);
      assert.ok(v.detail.length > 20, motif);
    }
    assert.match(jugerImpossible("adresse_interne").detail, /réseau interne/);
  });
});

describe("quand réessayer, quand renoncer", () => {
  test("Teams se réessaie comme un salon, pas comme une automatisation", () => {
    assert.equal(prochainEssai("teams", 3, null), prochainEssai("slack", 3, null));
    assert.equal(prochainEssai("teams", 4, null), null);
  });

  test("un salon : trois nouvelles tentatives en une demi-heure, puis on renonce — une nouvelle périmée n'en est plus une", () => {
    assert.deepEqual([1, 2, 3, 4].map((n) => prochainEssai("slack", n, null)), [120, 600, 1200, null]);
  });

  test("une automatisation : on insiste une journée — une ligne en retard vaut mieux qu'une ligne manquante", () => {
    const delais = [1, 2, 3, 4, 5, 6, 7].map((n) => prochainEssai("webhook", n, null));
    assert.deepEqual(delais, [120, 600, 1800, 7200, 21600, 43200, null]);
    assert.ok((delais.slice(0, 6) as number[]).reduce((a, b) => a + b, 0) > 20 * 3600);
  });

  test("le délai demandé par le service l'emporte s'il est plus long", () => {
    assert.equal(prochainEssai("discord", 1, 300), 300);
    assert.equal(prochainEssai("discord", 1, 5), 120);
  });

  test("⚠️  un canal n'est coupé d'office qu'après trois jours SANS aucune réponse — pas après une mauvaise soirée", () => {
    const maintenant = new Date("2026-10-10T12:00:00Z");
    const ilYA = (heures: number) => new Date(maintenant.getTime() - heures * 3600_000);
    assert.equal(aCouper({ echecsDeSuite: 50, dernierSuccesLe: ilYA(10), creeLe: ilYA(500), maintenant }), false, "il a répondu ce matin");
    assert.equal(aCouper({ echecsDeSuite: 3, dernierSuccesLe: ilYA(100), creeLe: ilYA(500), maintenant }), false, "trois échecs ne sont pas une panne");
    assert.equal(aCouper({ echecsDeSuite: 12, dernierSuccesLe: ilYA(100), creeLe: ilYA(500), maintenant }), true);
    assert.equal(aCouper({ echecsDeSuite: 12, dernierSuccesLe: null, creeLe: ilYA(10), maintenant }), false, "un canal créé ce matin");
    assert.equal(aCouper({ echecsDeSuite: 12, dernierSuccesLe: null, creeLe: ilYA(100), maintenant }), true);
  });
});

describe("le registre des événements", () => {
  test("⚠️  aucun événement ne touche aux salariés", () => {
    const ids: EvenementId[] = EVENEMENTS.map((e) => e.id);
    for (const e of EVENEMENTS) {
      assert.notEqual(e.fonction, "rh", e.id);
      // « paie » en mot entier : « paiement » n'a rien d'une donnée de salarié.
      assert.equal(/cong[ée]|absen|salari|\bpaie\b|bulletin|note de frais/i.test(`${e.id} ${e.libelle} ${e.detail}`), false, e.id);
    }
    assert.equal(new Set(ids).size, ids.length);
  });
});
