import { ImageResponse } from "next/og";

/**
 * L'image de partage de /cad — ce qu'un lien vers NØDE CAD montre sur LinkedIn,
 * dans un message ou un aperçu de recherche. Mêmes règles que celle de l'accueil
 * (`app/opengraph-image.tsx`) : générée par le code, avec les mots de la page et
 * la marque NØDE CAD (l'icône du logiciel, `app_icon.rs`).
 */

export const alt =
  "NØDE CAD — logiciel de CAO 3D paramétrique gratuit et open source : esquisses cotées, pièces, assemblages, export STEP, avec IA.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

async function policeJakarta(): Promise<ArrayBuffer | null> {
  try {
    // L'API CSS de Google rend un TTF quand l'agent utilisateur ne sait pas
    // lire le WOFF2 — c'est le cas d'un client sans en-tête moderne.
    const css = await fetch(
      "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@600&display=swap",
      { headers: { "User-Agent": "Mozilla/5.0 (compatible; satori)" } },
    ).then((r) => (r.ok ? r.text() : ""));
    const url = css.match(/src:\s*url\(([^)]+\.ttf)\)/)?.[1];
    if (!url) return null;
    const police = await fetch(url);
    return police.ok ? police.arrayBuffer() : null;
  } catch {
    return null;
  }
}

export default async function Image() {
  const jakarta = await policeJakarta();

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background: "#0a0e18",
          color: "#ffffff",
          fontFamily: jakarta ? "Plus Jakarta Sans" : "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <svg width="64" height="64" viewBox="100 100 824 824">
            <mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
              <rect width="100" height="100" fill="#fff" />
              <line x1="11" y1="89" x2="89" y2="11" stroke="#000" strokeWidth="21" strokeLinecap="round" />
            </mask>
            <rect x="100" y="100" width="824" height="824" rx="185" fill="#131a29" />
            <g transform="translate(262 262) scale(5)">
              <g mask="url(#m)" fill="none" stroke="#e5e5e5" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="50,9 85.507,29.5 85.507,70.5 50,91 14.493,70.5 14.493,29.5" strokeWidth="11" />
                <path d="M50 50 L14.493 29.5 M50 50 L50 91" strokeWidth="7" />
              </g>
              <line x1="11" y1="89" x2="89" y2="11" stroke="#e56e6e" strokeWidth="13" strokeLinecap="round" />
            </g>
          </svg>
          <div style={{ display: "flex", fontSize: 34, fontWeight: 600, letterSpacing: -1 }}>
            NØDE<span style={{ color: "#7b869d", fontWeight: 400 }}>/CAD</span>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ display: "flex", fontSize: 72, fontWeight: 600, lineHeight: 1.04, letterSpacing: -2.5, maxWidth: 1000 }}>
            La CAO 3D paramétrique, gratuite et open source.
          </div>
          <div style={{ display: "flex", fontSize: 28, color: "#a7b0c4", maxWidth: 980, lineHeight: 1.35 }}>
            Esquisses cotées, pièces, assemblages, export STEP — sur Mac et dans le navigateur, avec un agent IA.
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 22, color: "#a7b0c4" }}>
          <div style={{ width: 10, height: 10, borderRadius: 9999, background: "#e56e6e", display: "flex" }} />
          Gratuit · Apache 2.0 · node-os.fr/cad
        </div>
      </div>
    ),
    {
      ...size,
      fonts: jakarta
        ? [{ name: "Plus Jakarta Sans", data: jakarta, style: "normal", weight: 600 }]
        : undefined,
    },
  );
}
