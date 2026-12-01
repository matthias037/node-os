import { NextResponse, type NextRequest } from "next/server";
import { requireFeature } from "@/lib/auth/session";
import { evenementsDepuis } from "@/lib/discussions/depot";
import { acteurDe } from "@/lib/discussions/http";
import {
  BATTEMENT_MS,
  DUREE_MAX_MS,
  abonner,
  assurerEcoute,
  type MessagePasserelle,
} from "@/lib/discussions/passerelle";

/**
 * GET /api/discussions/passerelle?depuis=<numéro> — le flux d'événements.
 *
 * Une ligne JSON par message : `bonjour`, puis les événements manqués depuis
 * `depuis`, puis `pret`, puis les événements en direct et un `battement`
 * régulier. `reconnecter` et `resynchroniser` ferment le flux.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * ⚠️  S'ABONNER AVANT DE RELIRE — ET POURQUOI L'INVERSE PERD DES MESSAGES
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Relire d'abord, puis s'abonner, laisse une fenêtre : un message validé entre
 * la fin de la relecture et l'abonnement n'est ni dans la relecture, ni dans
 * les notifications reçues. Il n'arrive jamais.
 *
 * On s'abonne donc EN PREMIER, en mettant de côté ce qui arrive ; on relit ;
 * puis on vide la réserve en écartant ce que la relecture a déjà transmis. Les
 * deux sources se chevauchent au lieu de laisser un trou, et le chevauchement
 * se résout par le numéro de chaque événement.
 */

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await requireFeature("discussions");
  if (!guard.ok) return guard.response;
  const acteur = acteurDe(guard.session);

  const brut = Number(request.nextUrl.searchParams.get("depuis") ?? "0");
  const depuis = Number.isSafeInteger(brut) && brut >= 0 ? brut : 0;

  try {
    await assurerEcoute();
  } catch (err) {
    console.error("[discussions] écoute PostgreSQL indisponible", err);
    return NextResponse.json(
      { error: "passerelle_indisponible", message: "Le temps réel est momentanément indisponible." },
      { status: 503 },
    );
  }

  const reserve: MessagePasserelle[] = [];
  let versLeFlux: ((message: MessagePasserelle) => void) | null = null;

  const desabonner = abonner({
    tenantId: acteur.tenantId,
    userId: acteur.userId,
    pousser: (message) => {
      if (versLeFlux) versLeFlux(message);
      else reserve.push(message);
    },
  });
  if (!desabonner) {
    return NextResponse.json(
      {
        error: "trop_de_connexions",
        message: "Trop de fenêtres ouvertes sur les discussions. Fermez-en une, puis rechargez.",
      },
      { status: 429 },
    );
  }

  const encodeur = new TextEncoder();
  let fermer: () => void = () => {};

  const flux = new ReadableStream<Uint8Array>({
    async start(controller) {
      let ouvert = true;
      let dernier = depuis;

      const ecrire = (message: MessagePasserelle) => {
        if (!ouvert) return;
        try {
          controller.enqueue(encodeur.encode(`${JSON.stringify(message)}\n`));
        } catch {
          fermer();
        }
      };

      // Un événement déjà transmis — par la relecture ou en direct — ne l'est
      // jamais deux fois.
      const transmettre = (message: MessagePasserelle) => {
        if (message.op === "evenement") {
          if (message.evenement.seq <= dernier) return;
          dernier = message.evenement.seq;
        }
        ecrire(message);
        if (message.op === "reconnecter") fermer();
      };

      const battement = setInterval(() => ecrire({ op: "battement" }), BATTEMENT_MS);
      const echeance = setTimeout(() => transmettre({ op: "reconnecter" }), DUREE_MAX_MS);

      fermer = () => {
        if (!ouvert) return;
        ouvert = false;
        clearInterval(battement);
        clearTimeout(echeance);
        desabonner();
        request.signal.removeEventListener("abort", fermer);
        try {
          controller.close();
        } catch {
          // Déjà fermé par le client : rien à faire.
        }
      };
      request.signal.addEventListener("abort", fermer);

      ecrire({ op: "bonjour", battementMs: BATTEMENT_MS });

      try {
        const reprise = await evenementsDepuis(acteur, depuis);
        if (reprise.resynchroniser) {
          ecrire({ op: "resynchroniser" });
          fermer();
          return;
        }
        for (const evenement of reprise.evenements) transmettre({ op: "evenement", evenement });
        // Le dernier numéro LU, visible ou non : voir `evenementsDepuis`.
        if (reprise.jusqua > dernier) dernier = reprise.jusqua;
      } catch (err) {
        console.error("[discussions] reprise impossible", err);
        ecrire({ op: "reconnecter" });
        fermer();
        return;
      }

      // Ce qui est arrivé pendant la relecture, dans l'ordre, doublons écartés.
      const enAttente = reserve.splice(0);
      enAttente.sort((a, b) =>
        a.op === "evenement" && b.op === "evenement" ? a.evenement.seq - b.evenement.seq : 0,
      );
      for (const message of enAttente) transmettre(message);
      versLeFlux = transmettre;

      ecrire({ op: "pret", seq: dernier });
    },
    cancel() {
      fermer();
    },
  });

  return new Response(flux, {
    headers: {
      // `application/x-ndjson` : ni `text/*` ni `application/json*`, donc hors
      // de la compression par défaut de Caddy — qui mettrait le flux en tampon.
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
