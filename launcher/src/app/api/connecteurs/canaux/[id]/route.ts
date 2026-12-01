import { NextResponse, type NextRequest } from "next/server";

import { evenementsValides, genreDeCanal } from "@/config/connecteurs";
import { requireManager } from "@/lib/auth/session";
import { canalOuvert, espaceDe, modifierCanal, noterResultat, supprimerCanal } from "@/lib/connecteurs/depot";
import { poster } from "@/lib/connecteurs/envoi";
import { essayer } from "@/lib/connecteurs/passe";
import { deciderEnregistrement, preuveDEssai, preuveValable } from "@/lib/connecteurs/preuve";
import { whatsappOuvertA } from "@/lib/connecteurs/whatsapp/reglages";
import { consumeRateLimit, tooManyRequests } from "@/lib/rate-limit";
import { tenantUrl } from "@/lib/tenancy/site-name";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refus = (statut: number, error: string, message: string) => NextResponse.json({ error, message }, { status: statut });
const introuvable = () => refus(404, "canal_introuvable", "Ce canal n'existe plus.");

type Contexte = { params: Promise<{ id: string }> };

/**
 * GET — la clé de signature d'une automatisation, pour la recopier dans l'outil
 * qui vérifie les messages. C'est le SEUL secret que cet écran rend, et
 * seulement au Dirigeant : l'adresse du canal, elle, ne ressort jamais.
 */
export async function GET(_request: NextRequest, { params }: Contexte) {
  const garde = await requireManager();
  if (!garde.ok) return garde.response;
  const { id } = await params;
  if (!UUID.test(id)) return introuvable();

  const canal = await canalOuvert(garde.session.tenantId, id);
  if (!canal) return introuvable();
  return NextResponse.json({ cle: canal.genre === "webhook" ? canal.cle : null });
}

/**
 * PATCH — renommer, changer les événements, couper ou rallumer.
 *
 * ⚠️  Rallumer un canal l'ESSAIE d'abord, comme à la création. Un canal coupé
 *     d'office l'a été parce que son adresse ne répondait plus : le rallumer
 *     sans regarder le remettrait en panne silencieuse.
 *
 * ── Un téléphone ne se rallume pas comme un salon ───────────────────────────
 *
 * ⚠️  Un canal WhatsApp coupé D'OFFICE l'a été par la personne elle-même — elle
 *     a répondu « STOP » — ou parce que plus rien ne lui parvenait. Le Dirigeant
 *     ne peut pas défaire cela d'un bouton : il faut une nouvelle invitation,
 *     que la personne confirme depuis son téléphone. Seul un canal qu'IL a mis
 *     en pause se rallume ici, et sans essai : l'accord de la personne n'a pas
 *     bougé, et un essai lui coûterait un message de plus.
 */
export async function PATCH(request: NextRequest, { params }: Contexte) {
  const garde = await requireManager();
  if (!garde.ok) return garde.response;
  const { session } = garde;
  const { id } = await params;
  if (!UUID.test(id)) return introuvable();

  const frein = await consumeRateLimit("connecteurs", session.userId);
  if (!frein.allowed) return tooManyRequests(frein);

  const corps = (await request.json().catch(() => ({}))) as {
    libelle?: unknown;
    evenements?: unknown;
    actif?: unknown;
    preuve?: unknown;
  };
  const actuel = await canalOuvert(session.tenantId, id);
  if (!actuel) return introuvable();

  const modifs: Parameters<typeof modifierCanal>[2] = {};

  if (typeof corps.libelle === "string") {
    const libelle = corps.libelle.trim().slice(0, 80);
    if (!libelle) return refus(422, "libelle_vide", "Donnez un nom à ce canal.");
    modifs.libelle = libelle;
  }

  if (corps.evenements !== undefined) {
    const evenements = evenementsValides(corps.evenements, session.plan);
    if (evenements.length === 0) {
      return refus(422, "aucun_evenement", "Gardez au moins un événement, ou coupez le canal.");
    }
    modifs.evenements = evenements;
  }

  if (typeof corps.actif === "boolean" && corps.actif !== actuel.actif) {
    if (corps.actif && actuel.genre === "whatsapp") {
      if (actuel.coupeMotif) {
        return refus(
          409,
          "nouvelle_invitation",
          "Ce téléphone ne reçoit plus rien, et ce n'est pas vous qui l'avez coupé : pour le prévenir de nouveau, créez une invitation, que la personne confirmera.",
        );
      }
      if (!whatsappOuvertA(session.tenantId)) return refus(409, "non_propose", "WhatsApp n'est plus proposé à votre espace.");
    } else if (corps.actif && actuel.genre !== "whatsapp") {
      const maintenant = new Date();
      // Même décision qu'à la création (voir `canaux/route.ts`) : la preuve vaut
      // pour le rallumage de CE canal, pas pour une création.
      const objet = `rallumer:${id}`;
      const decision = deciderEnregistrement({
        confirmation: genreDeCanal(actuel.genre)?.confirmation === true,
        preuve: corps.preuve,
        valable: (preuve) => preuveValable(session.tenantId, objet, preuve, maintenant),
      });
      if (decision.geste === "refuser") {
        return refus(409, "preuve_perimee", "L'essai date de plus d'un quart d'heure : renvoyez-le, puis confirmez.");
      }
      if (decision.geste === "essayer") {
        const espace = await espaceDe(session.tenantId);
        if (!espace) return refus(409, "espace_indisponible", "Votre espace n'est pas encore prêt : réessayez dans un instant.");
        const essai = await essayer(
          poster,
          { ...actuel, genre: actuel.genre, evenements: modifs.evenements ?? actuel.evenements },
          { espace: espace.nom, lienDe: (chemin) => tenantUrl(espace.site, chemin) },
          maintenant,
        );
        if (!essai.succes) {
          await noterResultat(session.tenantId, id, false, essai.detail);
          return refus(422, "essai_refuse", essai.detail);
        }
        if (decision.puis === "demander") {
          // Accepté, pas encore confirmé : le canal reste coupé.
          return NextResponse.json({
            ok: false,
            aConfirmer: true,
            preuve: preuveDEssai(session.tenantId, objet, maintenant),
            message: essai.detail,
          });
        }
        await noterResultat(session.tenantId, id, true, essai.detail);
      }
    }
    modifs.actif = corps.actif;
  }

  const canal = await modifierCanal(session.tenantId, id, modifs);
  return canal ? NextResponse.json({ ok: true, canal }) : introuvable();
}

export async function DELETE(_request: NextRequest, { params }: Contexte) {
  const garde = await requireManager();
  if (!garde.ok) return garde.response;
  const { id } = await params;
  if (!UUID.test(id)) return introuvable();

  return (await supprimerCanal(garde.session.tenantId, id)) ? NextResponse.json({ ok: true }) : introuvable();
}
