import { NextResponse, type NextRequest } from "next/server";
import ExcelJS from "exceljs";
import { requireSession } from "@/lib/auth/session";
import { enTableau, lireCsv } from "@/lib/tableau/import";

/**
 * Lire un fichier pour le tableau de bord : un classeur Excel (le premier
 * onglet) ou un CSV. Rien n'est gardé ici : le tableau revient à l'écran, qui
 * le place dans un bloc ; il n'est enregistré qu'avec la disposition.
 */

export const dynamic = "force-dynamic";

const TAILLE_MAX = 5 * 1024 * 1024;

function texteDeCellule(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("result" in v && v.result !== undefined) return texteDeCellule(v.result as ExcelJS.CellValue);
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    if ("text" in v) return String(v.text);
    return "";
  }
  return String(v);
}

export async function POST(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  const form = await request.formData().catch(() => null);
  const fichier = form?.get("fichier");
  if (!(fichier instanceof File)) return NextResponse.json({ error: "Aucun fichier reçu." }, { status: 400 });
  if (fichier.size > TAILLE_MAX) return NextResponse.json({ error: "Le fichier dépasse 5 Mo." }, { status: 413 });

  const nom = fichier.name.toLowerCase();
  try {
    let lignes: string[][];
    if (nom.endsWith(".csv") || nom.endsWith(".txt")) {
      lignes = lireCsv(await fichier.text());
    } else if (nom.endsWith(".xlsx")) {
      const classeur = new ExcelJS.Workbook();
      await classeur.xlsx.load(Buffer.from(await fichier.arrayBuffer()) as unknown as ArrayBuffer);
      const onglet = classeur.worksheets[0];
      if (!onglet) return NextResponse.json({ error: "Ce classeur n'a aucun onglet." }, { status: 400 });
      lignes = [];
      onglet.eachRow({ includeEmpty: false }, (ligne) => {
        const valeurs = (ligne.values as ExcelJS.CellValue[]).slice(1);
        lignes.push(valeurs.map(texteDeCellule));
      });
    } else {
      return NextResponse.json({ error: "Déposez un fichier Excel (.xlsx) ou CSV." }, { status: 400 });
    }
    const tableau = enTableau(lignes);
    if (!tableau) return NextResponse.json({ error: "Ce fichier est vide." }, { status: 400 });
    return NextResponse.json({ tableau, nom: fichier.name.replace(/\.[^.]+$/, "").slice(0, 80) });
  } catch (err) {
    console.error("[tableau] import impossible", err);
    return NextResponse.json({ error: "Ce fichier n'a pas pu être lu." }, { status: 400 });
  }
}
