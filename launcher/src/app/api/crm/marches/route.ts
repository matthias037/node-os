import { after, NextResponse, type NextRequest } from "next/server";

import { lireLAssistant, preparerSiBesoin } from "@/lib/marches/assistant/service";
import { annoncesDuProfil, annoncesNommees, annoncesNommeesSuivies, annoncesSuivies, BoampIndisponible } from "@/lib/marches/boamp";
import { profilDeduitPour } from "@/lib/marches/deduction";
import { gardeDesMarches } from "@/lib/marches/garde";
import { bougesDepuis, decisionDe, nouveauxPour, numerosMontres, type Bouge } from "@/lib/marches/nouveautes";
import { veilleOuverteA } from "@/lib/marches/ouverture";
import { profilExploitable } from "@/lib/marches/profil";
import { lireProfil, lireSuivis, lireVus, marquerVus } from "@/lib/marches/suivis";
import { noter, resumer, trier, type AnnonceNotee } from "@/lib/marches/tri";

export const dynamic = "force-dynamic";

const VUES = ["pour-vous", "suivies", "ecartees"] as const;
type Vue = (typeof VUES)[number];

/**
 * GET /api/crm/marches?vue=pour-vous|suivies|ecartees — les marchés publics
 * ouverts, triés d'après le métier de l'entreprise.
 *
 * Le profil est celui que le Dirigeant a réglé ; à défaut, celui qu'on déduit
 * (son code d'activité, sa région). La réponse dit lequel a servi : l'écran
 * l'annonce, pour qu'un tri déduit ne passe jamais pour un choix.
 *
 * ── Jamais de 429 ───────────────────────────────────────────────────────────
 *
 * La page appelle cette route à chaque ouverture. Elle n'est donc pas bridée :
 * ce qui protège le BOAMP, c'est la mémoire de vingt minutes (`lib/marches/
 * boamp.ts`), pas un refus qui ferait bannir une personne qui travaille.
 *
 * ── Une panne se dit ────────────────────────────────────────────────────────
 *
 * Si le BOAMP ne répond pas, la réponse est 503 `boamp_indisponible` — pas une
 * liste vide, qui se lirait « aucun marché pour vous ».
 *
 * ── La veille (là où elle est ouverte) ──────────────────────────────────────
 *
 * La liste est alors celle que les RECTIFICATIFS laissent : dates limites en
 * vigueur, avis annulés retirés, marchés repoussés repêchés (`annoncesSuivies`).
 * La réponse dit aussi ce qui est NOUVEAU pour la personne (`nouveaux`) et quels
 * marchés suivis ont bougé depuis sa dernière visite (`bouges`) — puis s'en
 * souvient : c'est cette lecture-ci qui remet la pastille du menu à zéro.
 *
 * ⚠️  `premiere` : la personne n'était jamais venue. Tout serait « nouveau » ;
 *     l'écran ne marque alors rien — une liste où tout est marqué ne dit rien.
 *
 * ── L'assistant (là où le tableau de bord est ouvert) ───────────────────────
 *
 * Chaque marché porte ce que l'assistant en a DÉJÀ écrit : sa fiche (un titre
 * en clair, une phrase, les faits lus de l'avis) et l'avis « votre métier ? ».
 * Cette route ne demande rien au modèle : elle lit. S'il manque quelque chose,
 * la passe de l'entreprise part APRÈS la réponse (`after`), et `assistant.
 * manquants` dit à l'écran de revenir voir. L'ordre (son métier d'abord) se
 * fait à l'écran, qui retrie déjà la liste à chaque changement de tri.
 */
export async function GET(request: NextRequest) {
  const garde = await gardeDesMarches();
  if (!garde.ok) return garde.response;
  const { tenantId, tenantName, isManager, userId } = garde.session;
  const veille = veilleOuverteA(tenantId);

  const demandee = request.nextUrl.searchParams.get("vue");
  const vue: Vue = VUES.includes(demandee as Vue) ? (demandee as Vue) : "pour-vous";

  try {
    const [regle, suivis] = await Promise.all([lireProfil(tenantId), lireSuivis(tenantId)]);
    const deduit = regle ? null : await profilDeduitPour(tenantId, tenantName);
    const profil = regle ?? deduit!.profil;

    const compte = { suivies: 0, ecartees: 0 };
    for (const s of suivis.values()) compte[s.etat === "suivie" ? "suivies" : "ecartees"] += 1;

    const maintenant = new Date();
    let annonces: AnnonceNotee[] = [];
    let total = 0;
    let tronque = false;
    let lueLe = Date.now();
    // Faux quand les rectificatifs n'ont pas pu être lus : la liste est alors rendue sans ses corrections, et l'écran le dit.
    let suitesLues = true;

    if (vue === "pour-vous") {
      if (profilExploitable(profil)) {
        const lot = veille ? await annoncesSuivies(profil, maintenant) : { ...(await annoncesDuProfil(profil)), suitesLues: true };
        ({ total, tronque, lueLe, suitesLues } = lot);
        // Ce que l'équipe a écarté ne revient pas ; ce qu'elle suit reste, marqué.
        annonces = lot.annonces.filter((a) => decisionDe(a, suivis)?.etat !== "ecartee").map((a) => noter(a, profil, maintenant));
      }
    } else {
      const voulu = vue === "suivies" ? "suivie" : "ecartee";
      const ids = [...suivis.entries()].filter(([, s]) => s.etat === voulu).map(([id]) => id);
      const lues = veille ? await annoncesNommeesSuivies(ids) : { annonces: await annoncesNommees(ids), suitesLues: true };
      ({ suitesLues } = lues);
      annonces = lues.annonces.map((a) => noter(a, profil, maintenant));
      total = annonces.length;
    }

    // Ce qui est nouveau pour CETTE personne — puis on s'en souvient. Une base qui ne répond pas ne prive pas de la liste.
    let nouveaux: string[] = [];
    let bouges: Array<Bouge & { objet: string }> = [];
    let premiere = false;
    if (veille) {
      try {
        const vus = await lireVus(tenantId, userId);
        premiere = vus.vuLe === null;
        const bougesNus = bougesDepuis(suivis, vus.vuLe, maintenant);
        if (vue === "pour-vous" && profilExploitable(profil)) {
          nouveaux = nouveauxPour(annonces, vus.vues, suivis);
          await marquerVus(tenantId, userId, numerosMontres(annonces), vus.vues);
        }
        // L'objet de chaque marché qui a bougé, pour le nommer à l'écran : un numéro d'avis ne dit rien à personne.
        // Lu au BOAMP (rien n'en est gardé chez nous) ; s'il ne répond pas, le numéro suffira.
        const objets = new Map<string, string>(annonces.map((a) => [a.id, a.objet]));
        const inconnus = bougesNus.map((b) => b.annonce).filter((id) => !objets.has(id));
        if (inconnus.length > 0) {
          for (const a of await annoncesNommees(inconnus).catch(() => [])) objets.set(a.id, a.objet);
        }
        bouges = bougesNus.map((b) => ({ ...b, objet: objets.get(b.annonce) ?? "" }));
      } catch (err) {
        console.error(`[marches] tenant ${tenantId} — ce que la personne a déjà vu est illisible`, err);
      }
    }

    // Ce que l'assistant a déjà écrit de ces marchés — lu, jamais demandé ici. `null` : tableau de bord fermé.
    const dit = await lireLAssistant(tenantId, profil, annonces.map((a) => a.id));
    if (dit && dit.manquants > 0 && profilExploitable(profil)) {
      const aPreparer = annonces;
      after(() => preparerSiBesoin(tenantId, profil, aPreparer).catch((err: unknown) => console.error(`[marches-assistant] entreprise ${tenantId} — passe interrompue`, err instanceof Error ? err.message : err)));
    }

    return NextResponse.json({
      vue,
      profil,
      // D'où vient le tri : réglé par le Dirigeant, ou déduit — et de quoi.
      regle: regle !== null,
      deduit: deduit ? { metiersDApres: deduit.metiersDApres, departementDuSiege: deduit.departementDuSiege } : null,
      aRegler: !profilExploitable(profil),
      dirigeant: isManager,
      annonces: trier(annonces, vue === "pour-vous" ? "pertinence" : "echeance").map((a) => ({ ...a, suivi: decisionDe(a, suivis), ...(dit ? { fiche: dit.parAvis.get(a.id)?.fiche ?? null, pertinence: dit.parAvis.get(a.id)?.pertinence ?? null } : {}) })),
      // `null` : pas d'assistant pour cet espace. Sinon : ce qui reste à écrire, et la phrase du métier (pour le réglage).
      assistant: dit ? { manquants: dit.manquants, metier: dit.metier } : null,
      resume: resumer(annonces),
      total,
      tronque,
      lueLe,
      compte,
      veille,
      suitesLues,
      premiere,
      nouveaux,
      bouges,
    });
  } catch (err) {
    if (err instanceof BoampIndisponible) {
      console.warn(`[marches] tenant ${tenantId} — ${err.message}`);
      return NextResponse.json({ error: "boamp_indisponible", sature: err.sature }, { status: 503 });
    }
    console.error(`[marches] tenant ${tenantId} — liste indisponible`, err);
    return NextResponse.json({ error: "indisponible" }, { status: 503 });
  }
}
