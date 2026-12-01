import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { MAX_CANAUX, evenementsValides, genreDeCanal, type GenreParAdresse } from "@/config/connecteurs";
import { requireManager } from "@/lib/auth/session";
import { verifierAdresse } from "@/lib/connecteurs/adresse";
import { canauxDe, creerCanal, espaceDe, nombreDeCanaux } from "@/lib/connecteurs/depot";
import { poster } from "@/lib/connecteurs/envoi";
import { essayer } from "@/lib/connecteurs/passe";
import { deciderEnregistrement, preuveDEssai, preuveValable } from "@/lib/connecteurs/preuve";
import { domainesInternes } from "@/lib/connecteurs/service";
import { consumeRateLimit, tooManyRequests } from "@/lib/rate-limit";
import { tenantUrl } from "@/lib/tenancy/site-name";

export const dynamic = "force-dynamic";

/**
 * Les canaux de l'entreprise — réservés au Dirigeant.
 *
 * ── Un canal n'est enregistré que s'il a répondu ────────────────────────────
 *
 * ⚠️  C'est LA règle de cet écran, et ce qui manquait au précédent : il
 *     enregistrait l'adresse, affichait « Branché », et rien n'écrivait jamais
 *     dessus. Ici, la création envoie d'abord un message d'essai. S'il est
 *     refusé, rien n'est gardé, et la raison est rendue telle que le service
 *     l'a donnée. Un canal présent dans la liste a donc reçu au moins un
 *     message — celui que le Dirigeant vient de voir arriver.
 *
 * ── Quand le service ne dit pas si le message est arrivé (Teams) ────────────
 *
 * ⚠️  Microsoft répond « accepté » avant que le flux Teams ne publie, et ne
 *     revient jamais dire s'il a réussi. Enregistrer sur cette réponse serait
 *     enregistrer sur parole. La création se fait alors en DEUX appels : le
 *     premier envoie l'essai et rend une preuve signée, sans rien enregistrer ;
 *     le second, que l'écran n'envoie qu'après « oui, le message est arrivé »,
 *     présente cette preuve et enregistre. Voir `lib/connecteurs/preuve.ts`.
 */

const refus = (statut: number, error: string, message: string) => NextResponse.json({ error, message }, { status: statut });

export async function GET() {
  const garde = await requireManager();
  if (!garde.ok) return garde.response;
  return NextResponse.json({ canaux: await canauxDe(garde.session.tenantId) });
}

export async function POST(request: NextRequest) {
  const garde = await requireManager();
  if (!garde.ok) return garde.response;
  const { session } = garde;

  const frein = await consumeRateLimit("connecteurs", session.userId);
  if (!frein.allowed) return tooManyRequests(frein);

  const corps = (await request.json().catch(() => ({}))) as {
    genre?: unknown;
    libelle?: unknown;
    adresse?: unknown;
    evenements?: unknown;
    preuve?: unknown;
  };

  const definition = genreDeCanal(String(corps.genre ?? ""));
  if (!definition) return refus(400, "genre_inconnu", "Ce type de canal n'existe pas.");

  // ⚠️  Un canal WhatsApp ne se crée PAS ici. Cette route enregistre une adresse
  //     que le Dirigeant colle ; un téléphone, lui, s'inscrit de lui-même, par
  //     une invitation (`api/connecteurs/whatsapp/invitations`). L'accepter ici
  //     laisserait écrire à un numéro que personne n'a confirmé.
  if (definition.genre === "whatsapp") {
    return refus(400, "par_invitation", "Un téléphone se branche par une invitation, que la personne confirme elle-même : il n'y a pas d'adresse à coller.");
  }
  const genre: GenreParAdresse = definition.genre;

  const adresse = verifierAdresse(genre, corps.adresse, { domainesInternes: domainesInternes() });
  if (!adresse.ok) return refus(422, "adresse_refusee", adresse.motif);

  const evenements = evenementsValides(corps.evenements, session.plan);
  if (evenements.length === 0) {
    return refus(422, "aucun_evenement", "Choisissez au moins un événement : sans cela, ce canal ne recevrait jamais rien.");
  }

  const libelle = String(corps.libelle ?? "").trim().slice(0, 80) || definition.nom;

  if ((await nombreDeCanaux(session.tenantId)) >= MAX_CANAUX) {
    return refus(409, "trop_de_canaux", `Un espace garde ${MAX_CANAUX} canaux au plus : supprimez-en un avant d'en ajouter.`);
  }

  const espace = await espaceDe(session.tenantId);
  if (!espace) return refus(409, "espace_indisponible", "Votre espace n'est pas encore prêt : réessayez dans un instant.");

  // La clé de signature d'une automatisation : tirée ici, jamais choisie par le
  // client — une clé choisie est une clé réutilisée.
  const cle = genre === "webhook" ? randomBytes(24).toString("base64url") : null;
  const maintenant = new Date();

  // Essayer, demander confirmation, enregistrer ou refuser : une seule décision,
  // la même qu'au rallumage (`deciderEnregistrement`). La preuve atteste que
  // l'essai a bien eu lieu, pour cet espace et cette adresse.
  const decision = deciderEnregistrement({
    confirmation: definition.confirmation === true,
    preuve: corps.preuve,
    valable: (preuve) => preuveValable(session.tenantId, adresse.adresse, preuve, maintenant),
  });
  if (decision.geste === "refuser") {
    return refus(
      409,
      "preuve_perimee",
      "L'essai date de plus d'un quart d'heure, ou l'adresse a changé depuis : renvoyez l'essai, puis confirmez.",
    );
  }

  // Ce que portera le canal comme « dernier envoi » : la réponse du service, ou,
  // pour un service à confirmation, ce que la personne vient d'attester.
  let detail = `${definition.nom} a accepté l'essai, et vous avez confirmé qu'il est arrivé.`;
  if (decision.geste === "essayer") {
    const essai = await essayer(
      poster,
      { genre, adresse: adresse.adresse, cle, evenements },
      { espace: espace.nom, lienDe: (chemin) => tenantUrl(espace.site, chemin) },
      maintenant,
    );
    if (!essai.succes) return refus(422, "essai_refuse", essai.detail);
    detail = essai.detail;

    if (decision.puis === "demander") {
      // ⚠️  RIEN n'est enregistré ici. Le service a accepté l'envoi ; il reste à
      //     savoir s'il est arrivé, et seule la personne peut le dire.
      return NextResponse.json({
        ok: false,
        aConfirmer: true,
        preuve: preuveDEssai(session.tenantId, adresse.adresse, maintenant),
        message: essai.detail,
      });
    }
  }

  const canal = await creerCanal(session.tenantId, {
    genre,
    libelle,
    adresse: adresse.adresse,
    apercu: adresse.apercu,
    cle,
    evenements,
    creePar: session.userId,
    detail,
  });

  return NextResponse.json({ ok: true, canal, cle, message: detail });
}
