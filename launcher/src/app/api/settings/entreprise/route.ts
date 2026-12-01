import { NextResponse, type NextRequest } from "next/server";
import { requireManager } from "@/lib/auth/session";
import { planAllows } from "@/config/plans";
import { FrappeServerError } from "@/lib/frappe-server";
import {
  lireEntreprise,
  alignerTvaParDefaut,
  modifierEntreprise,
  renommerEntreprise,
  societeExiste,
  type ModificationEntreprise,
} from "@/lib/tenancy/entreprise";
import { controlerTvaFrancaise } from "@/lib/tenancy/tva-intracom";
import { controlerSiren } from "@/lib/facturation-electronique/identifiants";
import { natureValide, regimeValide } from "@/lib/facturation-electronique/societe";

/**
 * Paramètres de l'entreprise.
 *
 * ── Réservé au Dirigeant ────────────────────────────────────────────────────
 *
 * La raison sociale et la devise figurent sur chaque facture émise. Ce n'est pas
 * un réglage d'agrément : c'est l'identité légale de l'entreprise.
 *
 * ── Les validations restent celles d'ERPNext ────────────────────────────────
 *
 * On ne redouble PAS ses règles métier. ERPNext refuse par exemple de changer la
 * devise dès qu'il existe des écritures — sa raison est bonne et son message est
 * clair. Le réimplémenter ici créerait deux règles qui divergeraient au premier
 * changement de version. On relaie donc son refus tel quel.
 */
export const dynamic = "force-dynamic";

/** Longueur retenue par ERPNext pour le nom d'un document. */
const NOM_MAX = 140;

function relayerErreurFrappe(err: unknown): NextResponse | null {
  if (!(err instanceof FrappeServerError)) return null;
  // 417 : `frappe.throw` d'une règle métier — le message est destiné au client.
  const statut = err.status === 417 ? 409 : err.status || 502;
  return NextResponse.json({ error: nettoyer(err.message) }, { status: statut });
}

/**
 * Message d'ERPNext débarrassé de son habillage HTML.
 *
 * `frappe.throw` renvoie du HTML (« <div class="...">Cannot change… </div> »).
 * Tel quel, il s'afficherait balises comprises dans notre bandeau d'erreur.
 */
function nettoyer(message: string): string {
  return (
    message
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 400) || "Modification refusée par l'ERP."
  );
}

export async function GET() {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!planAllows(session.plan, "erp")) {
    return NextResponse.json({ entreprise: null, erpDisponible: false });
  }

  try {
    const entreprise = await lireEntreprise(session.tenantName);
    return NextResponse.json({ entreprise, erpDisponible: entreprise !== null });
  } catch (err) {
    const relais = relayerErreurFrappe(err);
    if (relais) return relais;
    throw err;
  }
}

export async function PUT(request: NextRequest) {
  const guard = await requireManager();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  if (!planAllows(session.plan, "erp")) {
    return NextResponse.json(
      { error: "Le module de gestion n'est pas inclus dans votre forfait." },
      { status: 403 },
    );
  }

  let corps: ModificationEntreprise & { raisonSociale?: string };
  try {
    corps = (await request.json()) as typeof corps;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  // L'état ACTUEL vient d'ERPNext, jamais du navigateur : le nom de la société à
  // modifier ne doit pas pouvoir être choisi par l'appelant.
  const actuelle = await lireEntreprise(session.tenantName);
  if (!actuelle) {
    return NextResponse.json(
      { error: "Aucune société n'est configurée sur cet espace." },
      { status: 404 },
    );
  }

  const nouveauNom = (corps.raisonSociale ?? "").trim();
  const renomme = nouveauNom !== "" && nouveauNom !== actuelle.raisonSociale;

  if (renomme) {
    if (nouveauNom.length > NOM_MAX) {
      return NextResponse.json(
        { error: `La raison sociale ne peut pas dépasser ${NOM_MAX} caractères.` },
        { status: 400 },
      );
    }
    // Frappe construit le `name` à partir de ce champ : les caractères qui
    // servent de séparateurs dans ses URLs y sont refusés côté serveur, mais
    // avec un message technique. Autant l'expliquer avant.
    if (/[/\\<>"']/.test(nouveauNom)) {
      return NextResponse.json(
        { error: "La raison sociale ne peut pas contenir / \\ < > \" ou '." },
        { status: 400 },
      );
    }
    if (await societeExiste(nouveauNom)) {
      return NextResponse.json(
        { error: "Une société porte déjà ce nom sur cet espace." },
        { status: 409 },
      );
    }
  }

  // ── Contrôle du numéro de TVA ──────────────────────────────────────────────
  //
  // ERPNext le stocke en texte libre : un numéro fautif s'enregistre sans un
  // mot. Il ne se manifeste qu'au moment de produire un FEC (dont le nom porte
  // le SIREN) ou une facture électronique (BT-31 obligatoire) — trop tard, et
  // devant l'administration.
  //
  // Le refus est posé ICI et pas seulement dans l'écran : l'API est appelable
  // directement, et une règle qui ne vit que dans le navigateur n'est pas une
  // règle.
  const controleTva = controlerTvaFrancaise(corps.numeroTva ?? "");
  if (controleTva.erreur) {
    return NextResponse.json(
      { error: controleTva.erreur, champ: "numeroTva" },
      { status: 400 },
    );
  }

  // ── Réglages de la facturation électronique ────────────────────────────────
  //
  // Même principe que le numéro de TVA : contrôlés ICI, parce que l'API
  // s'appelle sans l'écran. Le SIREN est confronté au numéro de TVA qu'on
  // s'apprête à écrire — les deux désignent la même entreprise, ou l'un des deux
  // est faux. Les deux listes sont fermées : Frappe refuserait une valeur hors
  // liste, mais en anglais et après l'aller-retour.
  const controleSiren = controlerSiren(corps.siren, controleTva.normalise);
  if (controleSiren.erreur) {
    return NextResponse.json({ error: controleSiren.erreur, champ: "siren" }, { status: 400 });
  }
  const regimeTva = (corps.regimeTva ?? "").trim();
  if (regimeTva && !regimeValide(regimeTva)) {
    return NextResponse.json({ error: "Ce régime de TVA n'existe pas.", champ: "regimeTva" }, { status: 400 });
  }
  const natureActivite = (corps.natureActivite ?? "").trim();
  if (natureActivite && !natureValide(natureActivite)) {
    return NextResponse.json({ error: "Cette nature d'activité n'existe pas.", champ: "natureActivite" }, { status: 400 });
  }

  try {
    // Les champs d'abord, le renommage ensuite : écrire sur l'ancien nom est
    // sûr, alors qu'écrire sur le nouveau supposerait le renommage déjà réussi.
    await modifierEntreprise(actuelle.nom, {
      devise: corps.devise,
      pays: corps.pays,
      // Normalisé : « fr 40 303 265 045 » et « FR40303265045 » désignent le
      // même numéro, et c'est la seconde forme qui doit partir sur une facture.
      numeroTva: controleTva.normalise,
      // N'écrire ces trois champs que s'ils EXISTENT sur le site : sur un espace
      // dont les invariants n'ont pas encore été rejoués, `setDocValues`
      // échouerait et emporterait avec lui l'enregistrement de tout le reste.
      ...(actuelle.facturationPrete
        ? {
            siren: corps.siren === undefined ? undefined : controleSiren.normalise,
            regimeTva: corps.regimeTva === undefined ? undefined : regimeTva,
            natureActivite: corps.natureActivite === undefined ? undefined : natureActivite,
          }
        : {}),
      dateCreation: corps.dateCreation,
      telephone: corps.telephone,
      email: corps.email,
      siteWeb: corps.siteWeb,
    });

    // La TVA par défaut suit le régime : en franchise, « Exonéré de TVA ».
    // Un échec ici ne défait pas ce qui vient d'être enregistré — il se dit au
    // journal, et le prochain enregistrement réessaie.
    if (actuelle.facturationPrete && corps.regimeTva !== undefined) {
      await alignerTvaParDefaut(actuelle.nom, regimeTva).catch((err) =>
        console.error("[entreprise] TVA par défaut non alignée sur le régime", err instanceof Error ? err.message : err),
      );
    }

    if (renomme) {
      await renommerEntreprise(session.tenantId, actuelle.nom, nouveauNom);
    }
  } catch (err) {
    const relais = relayerErreurFrappe(err);
    if (relais) return relais;
    console.error("[entreprise] enregistrement impossible", err);
    return NextResponse.json(
      { error: "Enregistrement impossible. Réessayez dans un instant." },
      { status: 502 },
    );
  }

  const entreprise = await lireEntreprise(renomme ? nouveauNom : session.tenantName);
  return NextResponse.json({ entreprise, renomme });
}
