/**
 * Les références `[n]` d'un texte d'étude : normalisées, vérifiées — et rien
 * d'autre entre crochets.
 *
 * ── Pourquoi un fichier à part ──────────────────────────────────────────────
 *
 * C'est le SEUL contrôle anti-invention possible sur un texte libre : une
 * référence hors des sources donnerait à un chiffre inventé l'apparence d'une
 * preuve. Il doit être testé, et un test ne doit pas charger le client du
 * modèle ni la base pour cela — d'où un module sans `server-only`, sans
 * import.
 *
 * ── Ce que la recette a montré ──────────────────────────────────────────────
 *
 * Le modèle écrit `[1, 11]` pour deux références, `[Kôhm][10]` à la manière
 * des liens Markdown, et surtout des NOTES entre crochets — « [Non trouvé dans
 * les sources consultées, mais logique sectorielle] » — collées à un chiffre
 * qu'il vient d'inventer. Une note pareille ressemble à une référence ; elle
 * n'en est pas une. On la sort des crochets, entre parenthèses, pour que le
 * lecteur la lise comme ce qu'elle est : un aveu.
 */

/** `[1-3]` → `[1][2][3]` (plages courtes), `[1, 11]` / `[1;11]` → `[1][11]`. */
function eclaterListes(texte: string): string {
  return texte
    .replace(/\[(\d{1,3})\s*[-–]\s*(\d{1,3})\]/g, (tout, a: string, b: string) => {
      const debut = Number(a);
      const fin = Number(b);
      if (fin <= debut || fin - debut > 8) return tout;
      let sortie = "";
      for (let i = debut; i <= fin; i += 1) sortie += `[${i}]`;
      return sortie;
    })
    .replace(/\[(\d{1,3}(?:\s*[,;]\s*\d{1,3})+)\]/g, (_, liste: string) =>
      liste
        .split(/\s*[,;]\s*/)
        .map((n) => `[${n}]`)
        .join(""),
    );
}

/** Tout ce qui est entre crochets sans être une référence. */
function nettoyerCrochets(texte: string): string {
  return (
    texte
      // Lien Markdown `[texte](url)` : le texte seul — l'écran ne rend pas les liens.
      .replace(/\[([^\]]+)\]\((?:https?:\/\/|#)[^)]*\)/g, "$1")
      // Style « référence » Markdown : `[Kôhm][10]` → `Kôhm [10]`.
      .replace(/\[([^\]\d][^\]]*)\](?=\s*\[\d{1,3}\])/g, "$1 ")
      // Une année ou un nombre long entre crochets n'est pas une référence.
      .replace(/\[(\d{4,})\]/g, "($1)")
      // Une note : `[Non trouvé dans les sources]` → `(Non trouvé dans les sources)`.
      .replace(/\[([^\]\d][^\]]*)\]/g, (_, t: string) => `(${t.trim()})`)
  );
}

/**
 * Normalise les références, retire celles qui ne correspondent à aucune source
 * transmise (`nMin`…`nMax`), et sort des crochets ce qui n'est pas une
 * référence.
 */
export function verifierCitations(contenu: string, nMin: number, nMax: number): string {
  return nettoyerCrochets(eclaterListes(contenu))
    .replace(/\[(\d{1,3})\]/g, (tout, n: string) => {
      const v = Number(n);
      return v >= nMin && v <= nMax ? tout : "";
    })
    // Une référence retirée laisse un double espace, ou un espace avant la
    // virgule. Le point-virgule et les deux-points gardent leur espace : c'est
    // la typographie française.
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ ([,.])(?=\s|$)/g, "$1")
    .replace(/[ \t]+$/gm, "");
}

/** Les numéros de sources réellement cités dans un texte, sans doublon. */
export function sourcesCitees(contenu: string): Set<number> {
  const citees = new Set<number>();
  for (const m of contenu.matchAll(/\[(\d{1,3})\]/g)) citees.add(Number(m[1]));
  return citees;
}
