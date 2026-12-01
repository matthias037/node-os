import { NextResponse, type NextRequest } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { boiteExpeditrice } from "@/lib/mail/depot";
import { lireMessage } from "@/lib/mail/messages";
import { piecesJointesDe, piecesTeleverseesPar } from "@/lib/mail/piece-jointe";
import { CompteMailError } from "@/lib/mail/comptes";
import { citation, expedier, objetDeReponse, type DemandeEnvoi } from "@/lib/mail/envoi";
import { readAsUser, FrappeServerError } from "@/lib/frappe-server";

/**
 * Le seul endroit du produit où un e-mail part.
 *
 * Trois formes, un seul chemin : l'envoi d'un document ERP, la réponse à un
 * message reçu, le transfert. Les faire converger ici n'est pas une élégance —
 * c'est ce qui garantit que les cinq neutralisations (expéditeur explicite,
 * éclatement des destinataires, normalisation de l'objet, échappement du corps,
 * signature non falsifiable) s'appliquent aux trois, sans qu'aucune route
 * future puisse en oublier une.
 */

export const dynamic = "force-dynamic";

/** Fichiers téléversés par l'appelant, acceptés tels quels. */
function piecesPostees(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x): x is string => typeof x === "string" && /^[A-Za-z0-9_-]{1,140}$/.test(x))
    .slice(0, 20);
}

export async function POST(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { tenantId, userId, isManager, frappeUser } = guard.session;
  const acces = { userId, isManager };

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  const boiteId = typeof corps.boite === "string" ? corps.boite : "";
  if (!boiteId) {
    return NextResponse.json(
      { error: "Choisissez l'adresse depuis laquelle envoyer." },
      { status: 400 },
    );
  }

  // ── Le droit d'expédier, lu dans NOTRE registre ───────────────────────────
  //
  // ⚠️  Et non déduit de l'adresse. `find_outgoing` de Frappe, faute de compte
  //     correspondant, retombe SILENCIEUSEMENT sur la boîte par défaut de
  //     l'entreprise : le message partirait sous une autre identité et se
  //     rangerait dans la boîte de réception de son titulaire, sans erreur.
  const boite = await boiteExpeditrice(tenantId, acces, boiteId);
  if (!boite) {
    return NextResponse.json(
      { error: "Vous ne pouvez pas envoyer depuis cette adresse." },
      { status: 403 },
    );
  }

  // ── QUATRE FORMES, ET « nouveau » MANQUAIT ────────────────────────────────
  //
  // ⚠️  Tout ce qui n'était ni réponse ni transfert devenait « document », et la
  //     branche « document » refuse en 400 sans doctype ni nom. Écrire un
  //     message neuf était donc IMPOSSIBLE depuis le produit — le propriétaire
  //     l'a constaté avant nous : « je ne peux même pas envoyer de messages ».
  //
  //     Frappe, lui, l'acceptait déjà : `email.make` ne contrôle la permission
  //     que `if doctype and name`, et insère avec une référence nulle. Et
  //     `lib/mail/envoi.ts` ne pose `doctype`/`name` que sous `if (d.document)`.
  //     Il n'y avait rien à construire, seulement une porte à ouvrir.
  const FORMES = ["reponse", "transfert", "nouveau", "document"] as const;
  const forme = (FORMES as readonly string[]).includes(corps.forme as string)
    ? (corps.forme as (typeof FORMES)[number])
    : "document";
  /** Message dont on reprend les pièces jointes, une fois l'accès établi. */
  let origineTransfert: string | null = null;

  const demande: DemandeEnvoi = {
    destinataires: typeof corps.destinataires === "string" ? corps.destinataires : "",
    copie: typeof corps.copie === "string" ? corps.copie : undefined,
    objet: typeof corps.objet === "string" ? corps.objet : "",
    message: typeof corps.message === "string" ? corps.message : "",
    copieAExpediteur: corps.copieAExpediteur === true,
    piecesJointes: piecesPostees(corps.piecesJointes),
    envoyerLe: dateDEnvoi(corps.envoyerLe),
  };

  // ── Forme « nouveau » : un message qui ne parle d'aucun document ──────────
  //
  // Rien à vérifier de plus : le droit d'expédier depuis cette boîte a déjà été
  // établi par `boiteExpeditrice`, et il n'y a pas de document dont il faudrait
  // contrôler la lecture.

  // ── Forme « document » : un devis, une facture ────────────────────────────
  if (forme === "document") {
    const doctype = typeof corps.doctype === "string" ? corps.doctype : "";
    const nom = typeof corps.nom === "string" ? corps.nom : "";
    if (!doctype || !nom) {
      return NextResponse.json({ error: "Document manquant." }, { status: 400 });
    }
    // ⚠️  Le droit de lire le document est vérifié AVEC LA SESSION DE
    //     L'APPELANT, jamais avec le compte de service. Sans cela, un salarié
    //     posterait le nom d'un devis qu'il n'a pas le droit d'ouvrir et en
    //     ferait partir le PDF à l'adresse de son choix.
    if (!(await peutLireDocument(doctype, nom))) {
      return NextResponse.json({ error: "Document introuvable." }, { status: 404 });
    }
    demande.document = { doctype, nom, joindrePdf: true };
  }

  // ── Formes « réponse » et « transfert » ───────────────────────────────────
  if (forme === "reponse" || forme === "transfert") {
    const origineId = typeof corps.origine === "string" ? corps.origine : "";
    const origine = origineId ? await lireMessage(tenantId, acces, origineId) : null;
    if (!origine) {
      return NextResponse.json({ error: "Message d'origine introuvable." }, { status: 404 });
    }

    demande.objet = demande.objet || objetDeReponse(origine.objet, forme);

    // ⚠️  La citation est composée ICI, à partir du message relu côté serveur,
    //     et jamais reçue du navigateur. Deux raisons : on cite ainsi le vrai
    //     message d'origine, et le HTML venu de l'extérieur ne repasse jamais
    //     par une zone de saisie — la convention de Frappe, elle, réinsère le
    //     résultat de `html2text` sans échappement, de sorte qu'un
    //     `&lt;img src=x onerror=…&gt;` du message cité y redevient une balise.
    demande.citationHtml = citation({
      auteur: origine.expediteurNom || origine.expediteur,
      date: origine.date,
      texte: (origine.texteBrut ?? sansBalises(origine.contenuHtml)).slice(0, 20_000),
    });

    if (forme === "reponse") {
      demande.repondA = origine.id;
      if (!demande.destinataires) demande.destinataires = origine.expediteur;
    }

    // ⚠️  Les pièces jointes d'un transfert sont relues CÔTÉ SERVEUR depuis le
    //     message d'origine, plus bas — APRÈS le filtrage des fichiers postés,
    //     pour qu'elles ne le traversent pas. Elles sont légitimes par une autre
    //     voie : l'appelant a déjà le droit de lire ce message.
    if (forme === "transfert") origineTransfert = origine.id;
  }

  if (!demande.objet.trim()) {
    return NextResponse.json({ error: "Indiquez un objet." }, { status: 400 });
  }

  // ── Les fichiers postés sont VÉRIFIÉS, jamais crus sur parole ─────────────
  //
  // Ceux d'un transfert viennent du serveur et ne repassent pas par ici : ils
  // sont ajoutés après ce filtre, à partir du message d'origine déjà autorisé.
  let ecartes: string[] = [];
  if (demande.piecesJointes?.length) {
    const tri = await piecesTeleverseesPar(tenantId, frappeUser, demande.piecesJointes);
    demande.piecesJointes = tri.retenus;
    ecartes = tri.ecartes;
  }
  if (forme === "transfert" && corps.reprendrePiecesJointes === true && origineTransfert) {
    const pj = await piecesJointesDe(tenantId, origineTransfert);
    demande.piecesJointes = [...(demande.piecesJointes ?? []), ...pj.map((p) => p.id)];
  }
  if (ecartes.length > 0) {
    // Dit, jamais avalé : un envoi silencieusement amputé est le pire des cas.
    return NextResponse.json(
      {
        error: `${ecartes.length} fichier${ecartes.length > 1 ? "s n'ont" : " n'a"} pas pu être joint${ecartes.length > 1 ? "s" : ""} : ${ecartes.length > 1 ? "ils ne proviennent pas" : "il ne provient pas"} de cet envoi. Retirez-${ecartes.length > 1 ? "les" : "le"} et ajoutez-${ecartes.length > 1 ? "les" : "le"} de nouveau.`,
      },
      { status: 422 },
    );
  }

  try {
    const resultat = await expedier(tenantId, boite, demande);
    return NextResponse.json(resultat);
  } catch (err) {
    if (err instanceof CompteMailError) {
      return NextResponse.json({ error: err.message }, { status: 422 });
    }
    throw err;
  }
}

/**
 * Normalise une date d'envoi différé, ou rend `null`.
 *
 * ⚠️  Trois refus, et chacun évite un message qui part au mauvais moment :
 *
 *     • une date NON RECONNUE est rejetée, jamais devinée — un envoi programmé
 *       dont on ne comprend pas la date doit échouer à la saisie, pas partir à
 *       une heure inventée ;
 *     • une date PASSÉE est ramenée à `null`, donc à un envoi immédiat. La
 *       laisser passer créerait une ligne de file que le vidage prendrait au
 *       premier tour : le résultat est le même, autant le dire honnêtement ;
 *     • au-delà d'un AN, on refuse. Une date à quatre chiffres de trop est une
 *       faute de frappe, et un message oublié un an dans une file est un
 *       message qui partira au pire moment.
 *
 * Le format rendu est celui que Frappe attend d'un champ `Datetime`, et c'est
 * une CHAÎNE : un entier y serait lu comme un nombre de jours.
 */
function dateDEnvoi(v: unknown): string | null {
  if (typeof v !== "string" || !v.trim()) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return null;

  const maintenant = Date.now();
  if (d.getTime() <= maintenant + 60_000) return null;
  if (d.getTime() > maintenant + 365 * 86_400_000) return null;

  const deux = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())} ` +
    `${deux(d.getHours())}:${deux(d.getMinutes())}:${deux(d.getSeconds())}`
  );
}

/** Le texte d'un HTML, sans jamais l'interpréter. */
function sansBalises(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * L'appelant a-t-il le droit d'ouvrir ce document ?
 *
 * Posé à Frappe AVEC SON COOKIE. C'est la même question que se pose l'écran de
 * l'ERP avant d'afficher le bouton d'envoi — mais un bouton masqué n'est pas une
 * garde, et cette route est atteignable directement.
 */
async function peutLireDocument(doctype: string, nom: string): Promise<boolean> {
  try {
    await readAsUser(
      `/api/resource/${encodeURIComponent(doctype)}/${encodeURIComponent(nom)}?fields=${encodeURIComponent('["name"]')}`,
    );
    return true;
  } catch (err) {
    if (err instanceof FrappeServerError) return false;
    throw err;
  }
}
