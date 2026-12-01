import { ImageResponse } from "next/og";

/**
 * L'image de partage — ce qu'un lien vers node-os.fr montre dans un message,
 * sur LinkedIn ou dans un aperçu de recherche.
 *
 * ── Générée par le code, pas déposée en fichier ─────────────────────────────
 *
 * Une image dessinée à la main dériverait de la page au premier changement de
 * promesse ; celle-ci reprend les mêmes mots et les mêmes couleurs de marque
 * que le héros, et se régénère au build.
 *
 * ── La police ───────────────────────────────────────────────────────────────
 *
 * Le rendu (satori) exige une police TTF ou OTF fournie explicitement — les
 * fichiers WOFF2 que `next/font` produit ne lui conviennent pas. On demande
 * donc Plus Jakarta Sans à Google Fonts au moment du rendu, avec un repli sur
 * la police par défaut si le réseau manque : une image de partage un peu moins
 * belle vaut mieux qu'un build qui échoue pour une police.
 */

export const alt =
  "NØDE OS — CRM, ERP, RH, planning, messagerie, comptes rendus de réunion et automatisations dans un seul logiciel, avec une IA qui lit vos dossiers.";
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
          position: "relative",
        }}
      >
        {/* Le halo carmin du héros, en bas à gauche — même geste, même teinte. */}
        <div
          style={{
            position: "absolute",
            left: -220,
            bottom: -320,
            width: 760,
            height: 760,
            borderRadius: 9999,
            background:
              "radial-gradient(circle at 40% 40%, rgba(225,29,72,0.42) 0%, rgba(225,29,72,0) 62%)",
            display: "flex",
          }}
        />

        {/* La marque : l'anneau gris coupé par la barre corail, comme partout. */}
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <svg width="56" height="56" viewBox="0 0 100 100">
            <mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
              <rect width="100" height="100" fill="#fff" />
              <line x1="11" y1="89" x2="89" y2="11" stroke="#000" strokeWidth="21" strokeLinecap="round" />
            </mask>
            <circle cx="50" cy="50" r="37" fill="none" stroke="#525252" strokeWidth="13" mask="url(#m)" />
            <line x1="11" y1="89" x2="89" y2="11" stroke="#e56e6e" strokeWidth="13" strokeLinecap="round" />
          </svg>
          <div style={{ display: "flex", fontSize: 34, fontWeight: 600, letterSpacing: -1 }}>
            NØDE<span style={{ color: "#7b869d", fontWeight: 400 }}>/OS</span>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div
            style={{
              display: "flex",
              fontSize: 72,
              fontWeight: 600,
              lineHeight: 1.04,
              letterSpacing: -2.5,
              maxWidth: 1000,
            }}
          >
            Toute votre gestion, et une IA qui connaît vos dossiers.
          </div>
          <div style={{ display: "flex", fontSize: 28, color: "#a7b0c4", maxWidth: 980, lineHeight: 1.35 }}>
            CRM, devis et factures, RH, planning, messagerie, comptes rendus de réunion,
            automatisations et pointage — sur une seule base, installée chez vous.
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 22, color: "#a7b0c4" }}>
          <div style={{ width: 10, height: 10, borderRadius: 9999, background: "#e11d48", display: "flex" }} />
          Démonstration gratuite · installé chez vous · node-os.fr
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
