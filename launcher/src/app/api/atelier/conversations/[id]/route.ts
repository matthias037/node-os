import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import {
  filDeConversation,
  conversationDe,
  archiverConversation,
  titrerSiNecessaire,
  ajouterMessage,
  cadreDeConversation,
  poserCadre,
} from "@/lib/atelier/depot";
import { fluxDeTravail } from "@/lib/atelier/flux";
import { remplacerLesGestes } from "@/lib/atelier/boucle";
import { outilParNom } from "@/lib/atelier/outils";
import { champsModifiables } from "@/lib/atelier/registre";
import { planAllows } from "@/config/plans";
import { estOrigine, featureDe, type Origine } from "@/lib/atelier/logiciels";
import { contexteDeTravail } from "@/lib/atelier/contexte";
import { ecranDepuisChemin } from "@/lib/atelier/ecran";
import { niveauxProposes } from "@/lib/atelier/niveaux";
import { lirePieces, nomsDesPieces, PieceRefuseeError, type FichierJoint } from "@/lib/atelier/pieces";
import type { NiveauIA } from "@/config/modeles-ia";
import { detailDePrudence, type DetailGeste } from "@/lib/atelier/fil";
import { fichesLues, liensDepuis, type FicheLue } from "@/lib/atelier/liens-cites";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const dynamic = "force-dynamic";

/** L'origine d'une conversation, et le forfait qui l'ouvre. */
async function origineDe(tenantId: string, id: string): Promise<Origine> {
  const cadre = await cadreDeConversation(tenantId, id);
  return cadre && estOrigine(cadre.origine) ? cadre.origine : "atelier";
}

/** Le fil, pour rouvrir une conversation. */
export async function GET(_r: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await ctx.params;

  if (!UUID.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  if (!(await conversationDe(session.tenantId, id, session.userId))) {
    return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
  }

  const [fil, cadre] = await Promise.all([
    filDeConversation(session.tenantId, id),
    cadreDeConversation(session.tenantId, id),
  ]);

  // ⚠️  L'aperçu est RECOMPOSÉ à la lecture, à partir des paramètres enregistrés,
  //     plutôt que stocké. Le stocker figerait une phrase rédigée par une version
  //     antérieure de l'outil : en rouvrant une conversation six mois plus tard,
  //     on lirait une description qui ne correspond plus à ce qui a été fait.
  //     Recomposé, l'aperçu dit toujours la vérité d'aujourd'hui sur des
  //     paramètres d'hier. Il en va de même du détail d'un geste en attente et
  //     du lien vers la fiche écrite.
  // Les fiches que les outils ont lues AVANT chaque réponse : ce sont elles
  // qu'une réponse peut ouvrir d'un clic (`liens-cites.ts`). Relevées une fois,
  // dans l'ordre du fil.
  const luesAvant = new Map<string, FicheLue>();
  const liensDesReponses = new Map<string, ReturnType<typeof liensDepuis>>();
  for (const m of fil) {
    if (m.role === "assistant") liensDesReponses.set(m.id, liensDepuis(m.contenu, luesAvant));
    else fichesLues([m], luesAvant);
  }

  const messages = await Promise.all(
    fil.map(async (m) => {
      if (m.role !== "outil") {
        // Les tableaux joints restent en base : l'écran n'en reçoit que les noms.
        const { pieces, ...reste } = m;
        const liens = liensDesReponses.get(m.id) ?? [];
        return { ...reste, pieces: nomsDesPieces(pieces), ...(liens.length ? { liens } : {}) };
      }
      const outil = outilParNom(m.outilNom ?? "");
      const params = m.outilParams ?? {};
      const { pieces: _pieces, ...reste } = m;
      void _pieces;
      let details: DetailGeste[] = [];
      if (m.outilStatut === "en_attente" && outil?.details) {
        try {
          details = await outil.details(params, { tenantId: session.tenantId, conversationId: id });
        } catch {
          details = [];
        }
      }
      // La conversation a lu un contenu extérieur : la carte le redit, par la
      // même phrase qu'au moment où le geste a été demandé.
      if (m.outilStatut === "en_attente") {
        const prudence = detailDePrudence((m.outilResultat as { accord_demande?: unknown } | null)?.accord_demande);
        if (prudence) details = [prudence, ...details];
      }
      return {
        ...reste,
        apercu: outil ? outil.apercu(params) : (m.outilNom ?? ""),
        titre: outil?.titre ?? m.outilNom ?? "",
        details,
        ...(m.outilStatut === "en_attente" && outil?.modifiables?.length
          ? { modifiables: champsModifiables(outil, params) }
          : {}),
        lien: m.outilStatut === "execute" ? (outil?.lienApres?.(params, m.outilResultat) ?? null) : null,
      };
    }),
  );

  return NextResponse.json({ messages, niveau: cadre?.niveau ?? null });
}

/**
 * Poser une consigne, et regarder l'agent travailler.
 *
 * La réponse est un flux JSON Lines : la trace apparaît PENDANT le travail. Une
 * réponse d'un bloc à la fin donnerait exactement l'impression que ce module
 * existe pour corriger — celle d'attendre devant un écran muet.
 */
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await ctx.params;

  if (!UUID.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  if (!(await conversationDe(session.tenantId, id, session.userId))) {
    return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
  }
  // Le forfait est celui du LOGICIEL de la conversation, relu en base : il ne
  // dépend pas de ce que la requête prétend.
  const origine = await origineDe(session.tenantId, id);
  if (!planAllows(session.plan, featureDe(origine))) {
    return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });
  }

  let corps: { consigne?: unknown; niveau?: unknown; ecran?: unknown; pieces?: unknown };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const fichiers = Array.isArray(corps.pieces) ? (corps.pieces as FichierJoint[]) : [];
  const consigne = String(corps.consigne ?? "").trim();
  if (!consigne && fichiers.length === 0) {
    return NextResponse.json({ error: "Dites ce que vous voulez faire." }, { status: 400 });
  }
  if (consigne.length > 8000) {
    return NextResponse.json({ error: "Consigne trop longue." }, { status: 400 });
  }

  // ── Le niveau : parmi ceux qui sont réellement servis ─────────────────────
  //
  // Un niveau inconnu, ou que le compte ne sert pas, retombe sur le niveau par
  // défaut au lieu d'être cru : le navigateur ne décide pas du prix d'un tour.
  const proposes = await niveauxProposes();
  const niveau = proposes.find((n) => n.niveau === corps.niveau)?.niveau ?? null;

  // ── L'écran : une ADRESSE, que le serveur résout ──────────────────────────
  const chemin = (corps.ecran as { chemin?: unknown } | undefined)?.chemin;
  const ecran = ecranDepuisChemin(chemin);

  // ── Les pièces jointes, lues ICI ──────────────────────────────────────────
  let pieces;
  try {
    pieces = fichiers.length > 0 ? await lirePieces(fichiers) : undefined;
  } catch (err) {
    if (err instanceof PieceRefuseeError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("[atelier] lecture d'une pièce jointe impossible", err);
    return NextResponse.json({ error: "Le fichier joint n'a pas pu être lu." }, { status: 400 });
  }

  const noms = nomsDesPieces(pieces);
  const texte =
    consigne ||
    (noms.length === 1 ? `Voici le fichier « ${noms[0]} ».` : `Voici ${noms.length} fichiers.`);

  // ── Une consigne posée pendant qu'une carte attend : une CORRECTION ───────
  //
  // Elle était refusée (409) : la personne devait accepter ou refuser, sans
  // pouvoir dire « ajoute le lien de notre site dans tous les mails » (sa
  // demande du 17/10/2026). Désormais les gestes en attente sont REMPLACÉS —
  // écartés pour de bon, le modèle les refait avec la correction, et une
  // nouvelle carte les propose. Rien ne part sans un nouvel accord.
  //
  // ⚠️  Après toutes les validations, juste avant d'écrire la consigne : une
  //     requête refusée plus haut (pièce illisible) ne doit pas avoir défait la
  //     carte. Et AVANT la consigne dans le fil : c'est ainsi que le modèle la lit
  //     comme une correction (`corrigeDesGestes`). Un second onglet qui ne
  //     voyait pas la carte la remplace de même — plus de gestes que rien ne
  //     montre (le défaut du 30/09/2026 que le refus fermait).
  const remplaces = await remplacerLesGestes({ tenantId: session.tenantId, conversationId: id });

  await poserCadre(session.tenantId, id, {
    niveau: niveau as NiveauIA | null,
    contexte: ecran ? { chemin: ecran.adresse } : null,
  });
  await ajouterMessage(session.tenantId, id, {
    role: "user",
    // Le nom des fichiers est dit dans la consigne : c'est ce que le modèle lit,
    // et ce qui lui fait appeler l'outil de lecture.
    contenu: noms.length ? `${texte}\n\n[Fichier${noms.length > 1 ? "s" : ""} joint${noms.length > 1 ? "s" : ""} : ${noms.join(", ")}]` : texte,
    ...(pieces ? { pieces } : {}),
  });
  await titrerSiNecessaire(session.tenantId, id, texte);

  const travail = await contexteDeTravail(session, id);
  if (!travail) return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
  return fluxDeTravail(travail.ctx, remplaces);
}

export async function DELETE(_r: Request, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const { id } = await ctx.params;

  if (!UUID.test(id)) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
  if (!(await conversationDe(session.tenantId, id, session.userId))) {
    return NextResponse.json({ error: "Conversation introuvable." }, { status: 404 });
  }

  await archiverConversation(session.tenantId, id);
  return NextResponse.json({ success: true });
}
