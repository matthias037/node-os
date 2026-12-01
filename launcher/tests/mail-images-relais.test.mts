import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";

import {
  adresseImageAcceptable,
  estPixelEspion,
  ipInterdite,
  expirationDepuis,
  fichierDesigne,
  jetonImage,
  jetonPiece,
  lireJeton,
  lireJetonPiece,
  reecrireImages,
  relayeur,
  typeImage,
} from "@/lib/mail/images-relais";
import { CHEMIN_RELAIS, origineValide } from "@/lib/mail/relais-chemin";

/**
 * « Peux-tu réactiver ça sur les mails ? Je ne vois aucun logo ni aucune
 * image. » — Matthias, 20/10/2026. Son choix : le relais serveur, comme Gmail.
 *
 * Ce que ces tests protègent : les images s'affichent, mais le navigateur ne
 * parle JAMAIS à l'expéditeur ; le relais ne sert que des adresses que nous
 * avons signées, jamais une adresse interne, jamais autre chose qu'une image ;
 * et le message ne peut toujours rien exécuter.
 */

const CLE = "0123456789abcdef0123456789abcdef";
const signer = (t: string) => createHmac("sha256", CLE).update(t).digest("hex").slice(0, 32);
const meme = (a: string, b: string) => a === b;
const ORIGINE = "https://acme.node-os.fr";
const MAINTENANT = Date.UTC(2026, 9, 20, 10, 0, 0);
const relayer = relayeur(ORIGINE, MAINTENANT, signer);
const EXP = expirationDepuis(MAINTENANT);

function jetonDe(html: string): string {
  const m = html.match(/\/api\/mail\/image\/([A-Za-z0-9_.-]+)/);
  assert.ok(m, `aucune adresse de relais dans : ${html}`);
  return m[1];
}

describe("réécriture des images", () => {
  test("une image distante passe par le relais, et revient à son adresse", () => {
    const html = reecrireImages('<p>Bonjour</p><img src="https://cdn.exemple.fr/logo.png?v=2&amp;t=1" alt="Logo">', relayer);
    assert.ok(html.includes(`src="${ORIGINE}${CHEMIN_RELAIS}`));
    assert.ok(!html.includes("cdn.exemple.fr"), "l'adresse de l'expéditeur ne doit plus apparaître en clair");
    assert.ok(html.includes('alt="Logo"'));
    const url = lireJeton(jetonDe(html), MAINTENANT, signer, meme);
    // `&amp;` est décodé comme le ferait le navigateur.
    assert.equal(url?.href, "https://cdn.exemple.fr/logo.png?v=2&t=1");
  });

  test("guillemets simples, sans guillemets, `//hote`", () => {
    for (const balise of [
      "<img src='https://a.fr/x.png'>",
      "<img src=https://a.fr/x.png>",
      '<IMG SRC="//a.fr/x.png">',
    ]) {
      const html = reecrireImages(balise, relayer);
      assert.equal(lireJeton(jetonDe(html), MAINTENANT, signer, meme)?.hostname, "a.fr", balise);
    }
  });

  test("fonds des lettres d'information : `background` et `url()` en style", () => {
    const html = reecrireImages(
      `<table background="https://a.fr/fond.jpg"><tr><td style="background-image:url(&quot;https://a.fr/b.jpg&quot;)">x</td></tr></table>` +
        `<style>.h{background:url('https://a.fr/c.png') no-repeat}</style>`,
      relayer,
    );
    assert.ok(!/a\.fr/.test(html), html);
    assert.equal((html.match(/\/api\/mail\/image\//g) ?? []).length, 3);
  });

  test("les pixels espions sont retirés, pas relayés", () => {
    const html = reecrireImages(
      '<p>a</p><img src="https://t.fr/o.gif" width="1" height="1">' +
        '<img src="https://t.fr/p.gif" style="display:none">' +
        '<img src="https://t.fr/q.gif" style="width:1px;height:1px">' +
        '<img src="https://t.fr/r.gif" width="0">' +
        '<img src="https://a.fr/vrai.png" width="120" height="40">',
      relayer,
    );
    assert.equal((html.match(/<img/g) ?? []).length, 1);
    assert.ok(html.includes('width="120"'));
  });

  test("estPixelEspion ne retire pas une image normale", () => {
    assert.equal(estPixelEspion({ src: "x", width: "600" }), false);
    assert.equal(estPixelEspion({ src: "x" }), false);
    assert.equal(estPixelEspion({ src: "x", width: "1", height: "1" }), true);
    assert.equal(estPixelEspion({ src: "x", hidden: "" }), true);
  });

  test("srcset est retiré (le navigateur le préférerait, la CSP le bloquerait)", () => {
    const html = reecrireImages('<img src="https://a.fr/x.png" srcset="https://a.fr/x2.png 2x">', relayer);
    assert.ok(!html.includes("srcset"));
  });

  test("ce qui n'est pas une image distante acceptable reste tel quel (et la CSP le bloque)", () => {
    for (const balise of [
      '<img src="data:image/png;base64,AAAA">',
      '<img src="cid:logo@x">',
      '<img src="https://a.fr:8080/x.png">',
      '<img src="javascript:alert(1)">',
      '<img src="http://127.0.0.1/x.png">',
      '<img src="http://[::1]/x.png">',
      '<img src="http://169.254.169.254/latest">',
    ]) {
      assert.equal(reecrireImages(balise, relayer), balise);
    }
  });

  test("le reste du message n'est pas touché", () => {
    const html = '<p class="a">Texte & <b>gras</b></p><a href="https://a.fr">lien</a><br/>';
    assert.equal(reecrireImages(html, relayer), html);
  });
});

describe("jetons signés", () => {
  const jeton = jetonImage("https://a.fr/x.png", EXP, signer);

  test("intact et valide : l'adresse revient", () => {
    assert.equal(lireJeton(jeton, MAINTENANT, signer, meme)?.href, "https://a.fr/x.png");
  });

  test("adresse substituée : refusé (pas de mandataire ouvert)", () => {
    const [e, s] = jeton.split(".");
    const autre = Buffer.from("http://postgres:5432/").toString("base64url");
    assert.equal(lireJeton(`${e}.${s}.${autre}`, MAINTENANT, signer, meme), null);
    const ailleurs = Buffer.from("https://evil.fr/x.png").toString("base64url");
    assert.equal(lireJeton(`${e}.${s}.${ailleurs}`, MAINTENANT, signer, meme), null);
  });

  test("expiration prolongée à la main : refusé", () => {
    const [, s, u] = jeton.split(".");
    assert.equal(lireJeton(`99999.${s}.${u}`, MAINTENANT, signer, meme), null);
  });

  test("expiré : refusé", () => {
    const vieux = jetonImage("https://a.fr/x.png", 20_000, signer);
    assert.equal(lireJeton(vieux, MAINTENANT, signer, meme), null);
  });

  test("autre clé : refusé", () => {
    const autre = (t: string) => createHmac("sha256", "z".repeat(32)).update(t).digest("hex").slice(0, 32);
    assert.equal(lireJeton(jetonImage("https://a.fr/x.png", EXP, autre), MAINTENANT, signer, meme), null);
  });

  test("même image, même jour : même adresse (le cache du navigateur sert)", () => {
    const a = relayeur(ORIGINE, MAINTENANT, signer)("https://a.fr/x.png");
    const b = relayeur(ORIGINE, MAINTENANT + 3_600_000, signer)("https://a.fr/x.png");
    assert.equal(a, b);
  });
});

describe("adresses internes refusées (SSRF)", () => {
  test("IPv4 privées, boucle, lien local, Docker", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.18.0.5", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255"]) {
      assert.equal(ipInterdite(ip), true, ip);
    }
  });

  test("IPv6 : boucle, locales, IPv4 embarquée", () => {
    for (const ip of ["::1", "::", "fd00::1", "fe80::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::a00:1"]) {
      assert.equal(ipInterdite(ip), true, ip);
    }
  });

  test("adresses publiques acceptées", () => {
    for (const ip of ["8.8.8.8", "93.184.215.14", "172.32.0.1", "2a00:1450:4007::200e", "::ffff:8.8.8.8"]) {
      assert.equal(ipInterdite(ip), false, ip);
    }
  });

  test("illisible : refusée", () => {
    assert.equal(ipInterdite("pas-une-ip"), true);
  });

  test("adresses refusées avant toute requête", () => {
    for (const a of ["ftp://a.fr/x", "file:///etc/passwd", "https://moi:secret@a.fr/x.png", "https://a.fr:444/x", "http://10.0.0.1/x", ""]) {
      assert.equal(adresseImageAcceptable(a), null, a);
    }
    assert.equal(adresseImageAcceptable("https://a.fr/x.png#f")?.href, "https://a.fr/x.png");
  });

  test("le téléchargement refuse un nom qui RÉSOUT vers la machine (garde au moment de la connexion)", async () => {
    process.env.LAUNCHER_ENCRYPTION_KEY = CLE;
    const { telechargerImage } = await import("@/lib/mail/images-relais-serveur");
    let touche = false;
    const serveur = http.createServer((_q, r) => {
      touche = true;
      r.end("GIF89a");
    });
    await new Promise<void>((ok) => serveur.listen(80, "127.0.0.1", () => ok()).on("error", () => ok()));
    try {
      // `localhost` est un nom, pas une IP : seule la résolution le démasque.
      assert.equal(await telechargerImage(new URL("http://localhost/x.gif")), null);
      assert.equal(touche, false, "le serveur local ne doit jamais être joint");
    } finally {
      serveur.close();
    }
  });
});

describe("le relais ne sert que des images", () => {
  test("types reconnus aux octets", () => {
    assert.equal(typeImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "image/png");
    assert.equal(typeImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
    assert.equal(typeImage(Buffer.from("GIF89a....")), "image/gif");
    assert.equal(typeImage(Buffer.from("RIFF....WEBPVP8 ")), "image/webp");
  });

  test("SVG, HTML, texte : refusés", () => {
    assert.equal(typeImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')), null);
    assert.equal(typeImage(Buffer.from("<!doctype html><script>")), null);
    assert.equal(typeImage(Buffer.from("")), null);
  });
});

describe("le cadre du message reste incapable d'exécuter quoi que ce soit", () => {
  const source = readFileSync(new URL("../src/components/mail/corps-message.tsx", import.meta.url), "utf8");

  test("bac à sable : jamais de script, d'origine propre ni de formulaire", () => {
    const sandbox = source.match(/sandbox="([^"]*)"/)?.[1] ?? "";
    assert.equal(sandbox, "allow-popups allow-popups-to-escape-sandbox");
  });

  test("CSP : aucune image hors de data: et du relais", () => {
    assert.match(source, /img-src \$\{images\}/);
    assert.match(source, /`data: \$\{origineImages\}\$\{CHEMIN_RELAIS\}`/);
    assert.match(source, /default-src 'none'/);
    assert.match(source, /form-action 'none'/);
  });

  test("l'origine recopiée dans la CSP ne peut rien y injecter", () => {
    assert.equal(origineValide("https://acme.node-os.fr"), "https://acme.node-os.fr");
    assert.equal(origineValide("http://localhost:8899"), "http://localhost:8899");
    assert.equal(origineValide("https://a.fr; script-src *"), null);
    assert.equal(origineValide("https://a.fr/chemin"), null);
    assert.equal(origineValide(null), null);
  });

  test("la route sert sous nos en-têtes", () => {
    const route = readFileSync(new URL("../src/app/api/mail/image/[jeton]/route.ts", import.meta.url), "utf8");
    assert.match(route, /"X-Content-Type-Options": "nosniff"/);
    assert.match(route, /"Content-Security-Policy": "default-src 'none'; sandbox"/);
  });
});

/**
 * Les images RANGÉES dans le message (logo de signature) : Frappe les range en
 * pièces jointes et réécrit `cid:` en `/private/files/…?fid=<File>`. 24 des 875
 * messages reçus de node-tech en portaient, le 20/10/2026.
 *
 * Ce que ces tests protègent : l'image s'affiche, mais seulement pour une
 * personne qui peut lire CE message ; le jeton nomme le lecteur et le fichier,
 * il ne se falsifie pas, et ne se confond pas avec celui d'une image distante.
 */
describe("images rangées dans le message", () => {
  const FICHIERS = [
    { id: "a1b2c3d4e5", url: "/private/files/logo.png" },
    { id: "f6g7h8i9j0", url: "/files/bandeau%20bleu.jpg" },
  ];
  const lecteur = { tenantId: "t-1", userId: "u-1" };
  const relayerPieces = relayeur(ORIGINE, MAINTENANT, signer, { ...lecteur, fichiers: FICHIERS });
  const jetonDePiece = (html: string) => {
    const m = html.match(/\/api\/mail\/image\/(p\.[A-Za-z0-9_.-]+)/);
    assert.ok(m, `aucun jeton de pièce dans : ${html}`);
    return m[1];
  };

  test("le logo de signature passe par le relais, sous un jeton qui nomme lecteur et fichier", () => {
    const html = reecrireImages('<img src="/private/files/logo.png?fid=a1b2c3d4e5" width="120">', relayerPieces);
    assert.ok(html.startsWith(`<img src="${ORIGINE}${CHEMIN_RELAIS}p.`), html);
    assert.deepEqual(lireJetonPiece(jetonDePiece(html), MAINTENANT, signer, meme), {
      ...lecteur,
      fileId: "a1b2c3d4e5",
    });
  });

  test("sans `fid` : reconnu à son adresse, accents et espaces encodés ou non", () => {
    assert.equal(fichierDesigne("/private/files/logo.png", FICHIERS), "a1b2c3d4e5");
    assert.equal(fichierDesigne("/files/bandeau bleu.jpg", FICHIERS), "f6g7h8i9j0");
    assert.equal(fichierDesigne(" /files/bandeau%20bleu.jpg ", FICHIERS), "f6g7h8i9j0");
  });

  test("un fichier qui n'est pas une pièce jointe de CE message n'est pas servi", () => {
    // `fid` d'un autre message (la déduplication de Frappe partage les adresses).
    assert.equal(fichierDesigne("/private/files/logo.png?fid=zzzzzzzzzz", FICHIERS), null);
    assert.equal(fichierDesigne("/private/files/paie-2026-09.pdf", FICHIERS), null);
    const balise = '<img src="/private/files/paie-2026-09.pdf">';
    assert.equal(reecrireImages(balise, relayerPieces), balise);
  });

  test("une adresse absolue reste une image de l'expéditeur (relais distant)", () => {
    assert.equal(fichierDesigne("https://evil.fr/private/files/logo.png", FICHIERS), null);
    const html = reecrireImages('<img src="https://evil.fr/private/files/logo.png">', relayerPieces);
    assert.ok(!/\/api\/mail\/image\/p\./.test(html), html);
    assert.equal(lireJeton(jetonDe(html), MAINTENANT, signer, meme)?.href, "https://evil.fr/private/files/logo.png");
  });

  test("sans pièces connues (aperçu), l'image intégrée reste bloquée par la CSP", () => {
    const balise = '<img src="/private/files/logo.png">';
    assert.equal(reecrireImages(balise, relayer), balise);
  });

  test("fonds en style : `url(/files/…)` passe aussi", () => {
    const html = reecrireImages('<td style="background:url(/files/bandeau%20bleu.jpg)">', relayerPieces);
    assert.match(html, /url\(https:\/\/acme\.node-os\.fr\/api\/mail\/image\/p\./);
  });

  test("lecteur ou fichier substitué : refusé", () => {
    const jeton = jetonPiece({ ...lecteur, fileId: "a1b2c3d4e5" }, EXP, signer);
    const [p, e, sig] = jeton.split(".");
    for (const autre of [
      ["t-1", "u-2", "a1b2c3d4e5"],
      ["t-2", "u-1", "a1b2c3d4e5"],
      ["t-1", "u-1", "paie-2026-09"],
    ]) {
      const code = Buffer.from(JSON.stringify(autre)).toString("base64url");
      assert.equal(lireJetonPiece(`${p}.${e}.${sig}.${code}`, MAINTENANT, signer, meme), null);
    }
  });

  test("expiré, prolongé ou d'une autre clé : refusé", () => {
    const ref = { ...lecteur, fileId: "a1b2c3d4e5" };
    assert.equal(lireJetonPiece(jetonPiece(ref, 20_000, signer), MAINTENANT, signer, meme), null);
    const [p, , sig, code] = jetonPiece(ref, EXP, signer).split(".");
    assert.equal(lireJetonPiece(`${p}.99999.${sig}.${code}`, MAINTENANT, signer, meme), null);
    const autre = (t: string) => createHmac("sha256", "z".repeat(32)).update(t).digest("hex").slice(0, 32);
    assert.equal(lireJetonPiece(jetonPiece(ref, EXP, autre), MAINTENANT, signer, meme), null);
  });

  test("les deux genres de jeton ne se confondent pas", () => {
    const piece = jetonPiece({ ...lecteur, fileId: "a1b2c3d4e5" }, EXP, signer);
    const image = jetonImage("https://a.fr/x.png", EXP, signer);
    assert.equal(lireJeton(piece, MAINTENANT, signer, meme), null);
    assert.equal(lireJetonPiece(image, MAINTENANT, signer, meme), null);
    assert.equal(lireJetonPiece(`p.${image}`, MAINTENANT, signer, meme), null);
  });

  test("le serveur revérifie le droit à chaque demande, et ne sert qu'une image", () => {
    const serveur = readFileSync(new URL("../src/lib/mail/images-relais-serveur.ts", import.meta.url), "utf8");
    const corps = serveur.slice(serveur.indexOf("export async function imageDePiece"));
    assert.match(corps, /lecteurActif\(ref\.tenantId, ref\.userId\)/);
    assert.match(corps, /comptesAutorises: await comptesAutorises\(ref\.tenantId, acces\)/);
    assert.match(corps, /servirPieceJointe\(/);
    assert.match(corps, /typeImage\(octets\)/);
    assert.match(serveur, /deactivated_at/);
    const route = readFileSync(new URL("../src/app/api/mail/image/[jeton]/route.ts", import.meta.url), "utf8");
    assert.match(route, /imageDePiece\(jeton\)/);
    assert.match(route, /"Cache-Control": "private, max-age=86400"/);
  });
});
