import { NextResponse, type NextRequest } from "next/server";
import { requireManager } from "@/lib/auth/session";
import {
  listerBornes,
  creerBorne,
  basculerBorne,
  supprimerBorne,
  listerCodes,
  attribuerCode,
  retirerCode,
  lireReglages,
  ecrireReglages,
} from "@/lib/pointage/depot";
import { borner } from "@/lib/pointage/sceau";
import { totauxMasques } from "@/lib/pointage/temps-masque";
import { totauxProduction } from "@/lib/pointage/declarations";
import { heuresParAffaire } from "@/lib/pointage/affaires";
import { enDuree } from "@/lib/pointage/production";
import { lirePersonnel, type PersonnelLu } from "@/lib/pointage/salaries";
import { cibleDeLUtilisateur } from "@/lib/atelier/cible-utilisateur";
import {
  lireHoraire,
  poserHoraire,
  rattacher,
  detacher,
  convertirMaintenant,
  dernieresJournees,
  type HoraireVue,
  type JourneeAssiduite,
} from "@/lib/pointage/horaires";
import { planAllows } from "@/config/plans";

/**
 * L'administration du pointage — réservée au Dirigeant.
 *
 * ⚠️  `requireManager`, et pas seulement `requireSession` : distribuer les codes
 *     de pointage revient à distribuer les identités de ses collègues.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!planAllows(session.plan, "rh")) {
    return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });
  }

  try {
    const [bornes, codes, reglages, masques, productions] = await Promise.all([
      listerBornes(session.tenantId),
      listerCodes(session.tenantId),
      lireReglages(session.tenantId),
      totauxMasques(session.tenantId),
      totauxProduction(session.tenantId),
    ]);

    // Les salariés, l'horaire et l'assiduité viennent de Frappe, avec les droits
    // du Dirigeant : s'il ne peut pas lire le personnel, il ne peut pas non plus
    // distribuer de codes.
    //
    // ⚠️  CHAQUE LECTURE A SON PROPRE REPLI. Elles étaient toutes dans un seul
    //     `Promise.all` : un refus sur les feuilles de temps vidait aussi la
    //     liste du personnel, et l'écran concluait « aucun salarié lisible ».
    //     Une lecture refusée se DIT (`personnelLu: false`) ; elle ne se
    //     déguise pas en liste vide.
    let personnel: PersonnelLu = { lu: false, salaries: [], etats: {} };
    let horaire: HoraireVue | null = null;
    let journees: JourneeAssiduite[] = [];
    let heures = new Map<string, number>();
    try {
      const cible = await cibleDeLUtilisateur(session.tenantId, session.userId, session.frappeUser);
      // ⚠️  Quatre-vingt-dix jours : de quoi couvrir un chantier, sans ramener
      //     l'historique entier à chaque ouverture de l'écran.
      const depuis = new Date(Date.now() - 90 * 24 * 60 * 60_000).toISOString().slice(0, 10);
      [personnel, horaire, journees, heures] = await Promise.all([
        lirePersonnel(cible, codes),
        lireHoraire(cible).catch(() => null),
        dernieresJournees(cible).catch(() => []),
        heuresParAffaire(cible, depuis).catch(() => new Map<string, number>()),
      ]);
    } catch {
      // Pas de clé d'exécution, ou site injoignable : on rend quand même les
      // bornes. Un écran à moitié utile vaut mieux qu'une page en erreur.
    }

    // ⚠️  LES TROIS NOMBRES SONT RENDUS CÔTE À CÔTE ET JAMAIS ADDITIONNÉS.
    //     « 3 h opérateur + 5 h machine » dit quelque chose ; « 8 h » ne dit
    //     rien et ferait facturer deux fois la même heure. Le rebut, lui, n'est
    //     jamais soustrait des pièces bonnes : c'est une information de qualité.
    const parAffaire = new Map<string, {
      affaire: string;
      libelle: string;
      numero: string;
      operateur: string;
      masque: string;
      enCours: boolean;
      bonnes: number;
      rebutees: number;
      passages: number;
    }>();

    for (const p of productions) {
      parAffaire.set(p.affaire, {
        affaire: p.affaire,
        libelle: p.affaireLibelle,
        numero: p.numero,
        operateur: enDuree(Math.round((heures.get(p.affaire) ?? 0) * 3_600_000)),
        masque: enDuree(0),
        enCours: false,
        bonnes: p.bonnes,
        rebutees: p.rebutees,
        passages: p.passages,
      });
    }
    for (const m of masques) {
      const existant = parAffaire.get(m.affaire);
      if (existant) {
        existant.masque = enDuree(m.masqueMs);
        existant.enCours = m.enCours;
        continue;
      }
      // Une production mise en temps masqué mais jamais refermée n'a pas encore
      // de déclaration : elle doit tout de même apparaître.
      parAffaire.set(m.affaire, {
        affaire: m.affaire,
        libelle: m.affaireLibelle,
        numero: "",
        operateur: enDuree(Math.round((heures.get(m.affaire) ?? 0) * 3_600_000)),
        masque: enDuree(m.masqueMs),
        enCours: m.enCours,
        bonnes: 0,
        rebutees: 0,
        passages: 0,
      });
    }
    const affaires = [...parAffaire.values()];

    return NextResponse.json({
      bornes,
      codes,
      reglages,
      affaires,
      horaire,
      journees,
      personnelLu: personnel.lu,
      salaries: personnel.salaries,
      etatsCodes: personnel.etats,
    });
  } catch (err) {
    console.error("[pointage] lecture impossible", err);
    return NextResponse.json({ error: "Le pointage n'a pas pu être chargé." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!planAllows(session.plan, "rh")) {
    return NextResponse.json({ error: "plan_upgrade_required" }, { status: 403 });
  }

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const action = String(corps.action ?? "");

  try {
    if (action === "creer_borne") {
      // ⚠️  Le jeton n'est rendu QU'ICI, et une seule fois. Il n'est pas
      //     conservé en clair : le relire plus tard est impossible, à dessein.
      const r = await creerBorne(session.tenantId, session.userId, String(corps.nom ?? ""));
      return NextResponse.json({ ...r, avertissement: "Ce jeton ne sera plus jamais affiché." });
    }

    if (action === "basculer_borne") {
      const fait = await basculerBorne(session.tenantId, String(corps.id ?? ""));
      return fait
        ? NextResponse.json({ success: true })
        : NextResponse.json({ error: "Borne introuvable." }, { status: 404 });
    }

    if (action === "supprimer_borne") {
      const fait = await supprimerBorne(session.tenantId, String(corps.id ?? ""));
      return fait
        ? NextResponse.json({ success: true })
        : NextResponse.json({ error: "Borne introuvable." }, { status: 404 });
    }

    if (action === "attribuer_code") {
      const employe = String(corps.employe ?? "").trim();
      const nom = String(corps.employeNom ?? "").trim();
      if (!employe || !nom) {
        return NextResponse.json({ error: "Salarié manquant." }, { status: 400 });
      }
      // Rendu une seule fois, comme un mot de passe, et à la longueur RÉGLÉE
      // par l'entreprise — jamais à celle demandée par le client, qui pourrait
      // fabriquer des codes à deux chiffres sur un site réglé à six.
      const { longueurCode } = await lireReglages(session.tenantId);
      const code = await attribuerCode(session.tenantId, employe, nom, longueurCode);
      return NextResponse.json({ code, avertissement: "Ce code ne sera plus jamais affiché." });
    }

    if (
      action === "poser_horaire" ||
      action === "rattacher" ||
      action === "detacher" ||
      action === "convertir"
    ) {
      const cible = await cibleDeLUtilisateur(session.tenantId, session.userId, session.frappeUser);

      if (action === "poser_horaire") {
        const debut = String(corps.debut ?? "09:00");
        const fin = String(corps.fin ?? "17:00");
        if (!/^\d{2}:\d{2}$/.test(debut) || !/^\d{2}:\d{2}$/.test(fin)) {
          return NextResponse.json({ error: "Horaires illisibles." }, { status: 400 });
        }
        await poserHoraire(cible, debut, fin);
        return NextResponse.json({ success: true });
      }

      if (action === "rattacher") {
        await rattacher(cible, String(corps.employe ?? ""));
        return NextResponse.json({ success: true });
      }

      if (action === "detacher") {
        await detacher(cible, String(corps.employe ?? ""));
        return NextResponse.json({ success: true });
      }

      // ⚠️  La conversion est faite chaque nuit par ERPNext. Ce déclenchement
      //     manuel existe pour qu'un dirigeant qui installe le pointage à dix
      //     heures voie le résultat le jour même, et non le lendemain.
      await convertirMaintenant(cible);
      return NextResponse.json({ success: true });
    }

    if (action === "reglages") {
      const patch: { longueurCode?: number; productionActive?: boolean } = {};
      if (corps.longueurCode !== undefined) patch.longueurCode = borner(Number(corps.longueurCode));
      if (corps.productionActive !== undefined) patch.productionActive = Boolean(corps.productionActive);
      await ecrireReglages(session.tenantId, patch);
      return NextResponse.json({ success: true });
    }

    if (action === "retirer_code") {
      const fait = await retirerCode(session.tenantId, String(corps.employe ?? ""));
      return fait
        ? NextResponse.json({ success: true })
        : NextResponse.json({ error: "Code introuvable." }, { status: 404 });
    }

    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (err) {
    console.error("[pointage] action impossible", err);
    return NextResponse.json({ error: "L'opération n'a pas abouti." }, { status: 500 });
  }
}
