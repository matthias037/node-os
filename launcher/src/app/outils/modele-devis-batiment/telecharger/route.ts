import { NOM_FICHIER, fabriquerModeleDevis } from "@/lib/outils/modele-devis";

/**
 * `/outils/modele-devis-batiment/telecharger` — le modèle de devis en Excel.
 *
 * Sans compte et sans e-mail : c'est ce qui fait qu'on le partage. Le fichier
 * est fabriqué une fois par processus puis gardé en mémoire (une dizaine de
 * kilo-octets) : il ne dépend d'aucune donnée de la requête.
 */

let enCache: Promise<Buffer> | null = null;

export async function GET() {
  enCache ??= fabriquerModeleDevis().catch((e) => {
    enCache = null;
    throw e;
  });
  const fichier = await enCache;
  return new Response(new Uint8Array(fichier), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${NOM_FICHIER}"`,
      "Cache-Control": "public, max-age=3600",
    },
  });
}
