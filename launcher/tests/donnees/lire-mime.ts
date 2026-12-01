/**
 * Un lecteur de messages MIME, pour les essais : ce qu'un serveur de
 * messagerie comprendrait de ce que nous avons composé.
 *
 * Volontairement écrit SANS le compositeur : relire un message avec la
 * bibliothèque qui l'a écrit ne prouverait rien. Il ne couvre que ce dont nos
 * messages ont besoin — en-têtes repliés, mots encodés (RFC 2047), parties
 * imbriquées, base64 et « quoted-printable ». `tests/microsoft365-courrier`
 * le recoupe avec le lecteur de Python quand il est installé.
 */

export interface PartieLue {
  type: string;
  nom: string | null;
  disposition: string | null;
  contenu: Buffer;
}

export interface MessageLu {
  /** Les en-têtes, noms en minuscules. Le premier de chaque nom. */
  enTetes: Record<string, string>;
  /** Combien de fois chaque en-tête apparaît : un `To` en double est un défaut. */
  occurrences: Record<string, number>;
  de: string[];
  a: string[];
  cc: string[];
  cci: string[];
  objet: string;
  html: string | null;
  texte: string | null;
  pieces: PartieLue[];
}

const motsEncodes = (valeur: string): string =>
  valeur
    // Deux mots encodés séparés par un blanc se lisent collés.
    .replace(/(\?=)\s+(=\?)/g, "$1$2")
    .replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (_tout, _jeu: string, mode: string, texte: string) =>
      mode.toLowerCase() === "b"
        ? Buffer.from(texte, "base64").toString("utf8")
        : Buffer.from(
            texte.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16))),
            "latin1",
          ).toString("utf8"),
    );

/** Les adresses d'un en-tête de destinataires, sans leurs noms. */
export function adressesDe(valeur: string | undefined): string[] {
  if (!valeur) return [];
  const sortie: string[] = [];
  for (const morceau of valeur.split(",")) {
    const entre = morceau.match(/<([^>]*)>/);
    const a = (entre ? entre[1] : morceau).trim().toLowerCase();
    if (a) sortie.push(a);
  }
  return sortie;
}

function decouper(brut: Buffer): { enTetes: Array<[string, string]>; corps: Buffer } {
  let coupe = brut.indexOf("\r\n\r\n");
  let saut = 4;
  if (coupe < 0) {
    coupe = brut.indexOf("\n\n");
    saut = 2;
  }
  const tete = (coupe < 0 ? brut : brut.subarray(0, coupe)).toString("utf8");
  const corps = coupe < 0 ? Buffer.alloc(0) : brut.subarray(coupe + saut);
  const enTetes: Array<[string, string]> = [];
  // Une ligne qui commence par un blanc continue la précédente.
  for (const ligne of tete.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const deux = ligne.indexOf(":");
    if (deux > 0) enTetes.push([ligne.slice(0, deux).trim().toLowerCase(), ligne.slice(deux + 1).trim()]);
  }
  return { enTetes, corps };
}

const parametre = (valeur: string, nom: string): string | null => {
  const m = valeur.match(new RegExp(`${nom}\\*?=(?:"([^"]*)"|([^;\\s]*))`, "i"));
  if (!m) return null;
  const v = m[1] ?? m[2] ?? "";
  // La forme étendue (RFC 2231) : utf-8''nom%20de%20fichier.pdf
  return /^[\w-]+''/.test(v) ? decodeURIComponent(v.replace(/^[\w-]+''/, "")) : motsEncodes(v);
};

function decoder(corps: Buffer, encodage: string): Buffer {
  const e = encodage.toLowerCase();
  if (e === "base64") return Buffer.from(corps.toString("ascii").replace(/\s+/g, ""), "base64");
  if (e === "quoted-printable") {
    const texte = corps
      .toString("latin1")
      .replace(/=\r?\n/g, "")
      .replace(/=([0-9A-Fa-f]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
    return Buffer.from(texte, "latin1");
  }
  return corps;
}

function parties(brut: Buffer, sortie: PartieLue[]): void {
  const { enTetes, corps } = decouper(brut);
  const en = new Map<string, string>();
  for (const [nom, valeur] of enTetes) if (!en.has(nom)) en.set(nom, valeur);
  const type = en.get("content-type") ?? "text/plain";
  const frontiere = parametre(type, "boundary");

  if (/^multipart\//i.test(type) && frontiere) {
    const texte = corps.toString("latin1");
    const morceaux = texte.split(new RegExp(`\\r?\\n?--${frontiere.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:--)?[ \\t]*\\r?\\n?`));
    // Avant la première frontière : le préambule. Après la dernière : l'épilogue.
    for (const morceau of morceaux.slice(1, -1)) parties(Buffer.from(morceau, "latin1"), sortie);
    return;
  }

  const disposition = en.get("content-disposition") ?? null;
  sortie.push({
    type: type.split(";")[0].trim().toLowerCase(),
    nom: (disposition ? parametre(disposition, "filename") : null) ?? parametre(type, "name"),
    disposition: disposition ? disposition.split(";")[0].trim().toLowerCase() : null,
    contenu: decoder(corps, en.get("content-transfer-encoding") ?? "7bit"),
  });
}

export function lireMime(brut: Buffer): MessageLu {
  const { enTetes: liste } = decouper(brut);
  const enTetes: Record<string, string> = {};
  const occurrences: Record<string, number> = {};
  for (const [nom, valeur] of liste) {
    occurrences[nom] = (occurrences[nom] ?? 0) + 1;
    if (!(nom in enTetes)) enTetes[nom] = valeur;
  }

  const lues: PartieLue[] = [];
  parties(brut, lues);
  const corpsDe = (type: string) => lues.find((p) => p.type === type && p.disposition !== "attachment")?.contenu.toString("utf8") ?? null;

  return {
    enTetes,
    occurrences,
    de: adressesDe(enTetes.from),
    a: adressesDe(enTetes.to),
    cc: adressesDe(enTetes.cc),
    cci: adressesDe(enTetes.bcc),
    objet: motsEncodes(enTetes.subject ?? ""),
    html: corpsDe("text/html"),
    texte: corpsDe("text/plain"),
    pieces: lues.filter((p) => p.disposition === "attachment"),
  };
}
