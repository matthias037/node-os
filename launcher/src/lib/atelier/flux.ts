import "server-only";

import {
  travailler,
  reprendreApresAccord,
  type ContexteAtelier,
  type EvenementAtelier,
} from "@/lib/atelier/boucle";
import { ouvrirTravail } from "@/lib/atelier/arret";

/**
 * La boucle, rendue en JSON Lines.
 *
 * ── Pourquoi JSON Lines et pas SSE ────────────────────────────────────────
 *
 * Le produit a déjà tranché pour son chat : `EventSource` ne sait pas émettre un
 * POST, et une consigne de travail ne tient pas dans une URL. Le même protocole
 * est repris ici — une ligne, un objet JSON — pour qu'un seul lecteur suffise
 * côté navigateur.
 *
 * ⚠️  L'ERREUR VOYAGE DANS LE FLUX. Dès le premier morceau les en-têtes sont
 *     partis : aucun statut HTTP ne peut plus changer. Le client doit lire
 *     l'événement `erreur`, et ne jamais se fier au code de la réponse.
 */
export function fluxDeTravail(ctx: ContexteAtelier, remplaces: readonly string[] = []): Response {
  return enFlux(ctx, (avecArret) => travailler(avecArret, undefined, remplaces));
}

/** La reprise après un accord : les gestes s'exécutent sous les yeux de la personne. */
export function fluxDeReprise(
  ctx: ContexteAtelier,
  decision: { accord: boolean; gestes?: readonly string[] },
): Response {
  return enFlux(ctx, (avecArret) => reprendreApresAccord(avecArret, decision));
}

/**
 * @param lancer Crée le travail avec le signal qui l'arrête (`arret.ts`) : le
 *               bouton « Arrêter », ou l'onglet fermé.
 */
function enFlux(
  ctx: ContexteAtelier,
  lancer: (ctx: ContexteAtelier) => AsyncGenerator<EvenementAtelier, void, void>,
): Response {
  const encodeur = new TextEncoder();
  // Inscrit tant que le flux est ouvert : c'est ce que le bouton « Arrêter » arrête.
  const enCours = ouvrirTravail(ctx.tenantId, ctx.conversationId);
  const travail = lancer({ ...ctx, signal: enCours.signal });

  // ── « Le client est parti » n'est PAS « le travail a échoué » ─────────────
  //
  // ⚠️  Quand l'onglet se ferme, Next annule le flux : `enqueue` lève. Sans cette
  //     distinction, ce `TypeError` serait traité comme une panne — et
  //     surtout, la boucle CONTINUERAIT d'agir dans le vide, en facturant des
  //     tours que plus personne ne lit. Le drapeau sert donc aussi à l'arrêter,
  //     et le signal coupe l'appel au modèle sans attendre sa réponse.
  let clientParti = false;
  const partir = () => {
    clientParti = true;
    enCours.couper("parti");
  };

  const flux = new ReadableStream({
    async start(controleur) {
      const emettre = (e: EvenementAtelier) => {
        if (clientParti) return;
        try {
          controleur.enqueue(encodeur.encode(JSON.stringify(e) + "\n"));
        } catch {
          partir();
        }
      };

      // ── Un battement, tant que rien ne s'écrit ───────────────────────────
      //
      // ⚠️  Un import de plusieurs centaines de fiches travaille une minute sans
      //     émettre d'événement. Une connexion muette aussi longtemps est
      //     exactement ce qu'un proxy referme — et la boucle, voyant le client
      //     « parti », s'arrêterait au milieu. Une ligne VIDE toutes les quinze
      //     secondes garde la connexion ouverte ; le lecteur ignore les lignes
      //     vides.
      const battement = setInterval(() => {
        if (clientParti) return;
        try {
          controleur.enqueue(encodeur.encode("\n"));
        } catch {
          partir();
        }
      }, 15_000);

      try {
        for await (const evenement of travail) {
          emettre(evenement);
          // Le départ du client interrompt le travail au prochain événement.
          // Un outil déjà lancé va jusqu'au bout : l'interrompre à mi-chemin
          // laisserait un document à moitié écrit, ce qui est pire.
          //
          // ⚠️  `break` REFERME le générateur, et c'est voulu : son `finally`
          //     rend le tour dont la réponse n'est pas arrivée en entier, et
          //     coupe l'appel au modèle.
          if (clientParti) break;
        }
      } catch (err) {
        console.error("[atelier] boucle interrompue", err);
        emettre({
          type: "erreur",
          message: "Le travail s'est interrompu. Ce qui a déjà été fait est conservé.",
        });
      } finally {
        clearInterval(battement);
        enCours.liberer();
        try {
          controleur.close();
        } catch {
          /* déjà fermé */
        }
      }
    },
    cancel() {
      partir();
    },
  });

  return new Response(flux, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      // Sans cet en-tête, un proxy tamponne et tout arrive d'un bloc : on aurait
      // payé la complexité du flux sans en obtenir l'effet.
      "X-Accel-Buffering": "no",
    },
  });
}
