import { NextResponse, type NextRequest } from "next/server";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { mailPret } from "@/lib/mail/mailer";
import { envoyerLettre, type Lettre } from "@/lib/mail/newsletter";
import {
  avancement,
  etatListe,
  marquerEchec,
  reserverLot,
} from "@/lib/newsletter/depot";
import {
  adressesJoignables,
  estPublicCible,
  etatPublic,
  materialiser,
  type PublicCible,
} from "@/lib/newsletter/public-cible";



/**
 * Rédaction et expédition de la lettre d'information, depuis `/admin`.
 *
 * ── L'envoi se fait PAR LOTS, et il faut comprendre pourquoi ────────────────
 *
 * ⚠️  Un envoi SMTP prend une à deux secondes par message. Deux cents
 *     destinataires occupent donc la requête pendant cinq à sept minutes —
 *     bien au-delà de ce qu'un proxy, un navigateur ou un onglet laissé ouvert
 *     tolèrent. Une route « envoyer à tous » se ferait couper au milieu, et
 *     personne ne saurait où elle s'est arrêtée.
 *
 *     Chaque appel sert donc un lot borné et rend l'avancement. L'écran
 *     rappelle jusqu'à épuisement, en montrant la progression. Combiné à la
 *     réservation en base (`newsletter_envois`), cela rend l'expédition
 *     REPRENABLE : rappeler ne réexpédie jamais, il continue.
 *
 * ── Le plafond de notre propre boîte ────────────────────────────────────────
 *
 * ⚠️  Les messages partent de `support@node-tech.eu`, une boîte mutualisée chez
 *     un hébergeur qui limite le débit. Dépasser ce débit ne produit pas une
 *     erreur franche : les messages sont acceptés puis jetés, ou la boîte est
 *     suspendue. Et ce serait la MÊME boîte qui expédie les invitations et les
 *     réinitialisations de mot de passe de tous nos clients.
 *
 *     D'où la pause entre deux envois, et le lot volontairement court. Ce n'est
 *     pas une prudence excessive : c'est la contrainte réelle de l'infra
 *     actuelle, et elle est dite ici pour qu'on ne l'augmente pas sans changer
 *     de fournisseur d'envoi.
 */

export const dynamic = "force-dynamic";

/** Destinataires servis par appel. */
const TAILLE_LOT = 25;

/** Pause entre deux messages, en millisecondes. */
const PAUSE_MS = 400;

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** État de la liste et de la campagne en cours. */
export async function GET(request: NextRequest) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  const campagne = request.nextUrl.searchParams.get("campagne");
  const pubDemande = request.nextUrl.searchParams.get("public");
  const pub: PublicCible = estPublicCible(pubDemande) ? pubDemande : "clients";

  // ── Les QUATRE publics sont chiffrés, pas seulement celui retenu ──────────
  //
  // L'exploitant doit pouvoir comparer avant de choisir : « 8 dirigeants,
  // 2 salariés, 0 inscrit » est une décision informée. Ne renvoyer que le
  // public courant l'obligerait à cliquer quatre fois pour la même chose, et
  // chaque clic est un aller-retour.
  //
  // Aucun de ces calculs n'ÉCRIT : regarder ne doit pas créer de ligne de
  // diffusion. C'est `materialiser`, à l'envoi, qui les crée.
  const [liste, publics, adresses] = await Promise.all([
    etatListe(),
    Promise.all(
      (["clients", "dirigeants", "salaries", "inscrits"] as PublicCible[]).map(
        (p) => etatPublic(p),
      ),
    ),
    // Le public retenu, pour que « restants » se compte sur LUI.
    // ⚠️  LECTURE SEULE. `materialiser` écrirait, et un écran d'administration
    //     se recharge souvent : un GET qui crée des lignes de diffusion est une
    //     surprise pour qui l'appelle.
    campagne
      ? adressesJoignables(pub)
      : Promise.resolve<string[] | undefined>(undefined),
  ]);

  const progression = campagne ? await avancement(campagne, adresses) : null;

  return NextResponse.json({
    liste,
    publics,
    public: pub,
    campagne: progression,
    mailPret: mailPret(),
    tailleLot: TAILLE_LOT,
  });
}

function texte(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export async function POST(request: NextRequest) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  if (!mailPret()) {
    return NextResponse.json(
      { error: "Aucun transport d'e-mail n'est configuré : rien n'a été envoyé." },
      { status: 503 },
    );
  }

  let corps: Record<string, unknown>;
  try {
    corps = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Corps de requête illisible." }, { status: 400 });
  }

  // ── La campagne est l'identité de l'envoi, et elle est FOURNIE ────────────
  //
  // ⚠️  Ce n'est pas un détail d'implémentation. C'est elle qui distingue « je
  //     reprends l'envoi interrompu » de « j'envoie une nouvelle lettre ». La
  //     dériver du contenu ferait qu'une coquille corrigée entre deux lots
  //     créerait une nouvelle campagne — et réexpédierait à tout le monde.
  const campagne = texte(corps.campagne, 80);
  if (!campagne) {
    return NextResponse.json({ error: "Identifiant de campagne manquant." }, { status: 400 });
  }

  const lettre: Lettre = {
    objet: texte(corps.objet, 200),
    titre: texte(corps.titre, 200) || texte(corps.objet, 200),
    paragraphes: Array.isArray(corps.paragraphes)
      ? corps.paragraphes
          .map((p) => texte(p, 4000))
          .filter(Boolean)
          .slice(0, 30)
      : [],
    bouton:
      typeof corps.boutonLibelle === "string" &&
      typeof corps.boutonHref === "string" &&
      corps.boutonLibelle.trim() &&
      /^https:\/\//.test(corps.boutonHref.trim())
        ? { libelle: texte(corps.boutonLibelle, 60), href: texte(corps.boutonHref, 500) }
        : undefined,
  };

  if (!lettre.objet || lettre.paragraphes.length === 0) {
    return NextResponse.json(
      { error: "Un objet et au moins un paragraphe sont nécessaires." },
      { status: 400 },
    );
  }

  // ── L'ESSAI part à l'exploitant, et ne consomme aucune réservation ────────
  //
  // Se relire dans son propre client de messagerie est le seul moyen de voir ce
  // que verront les destinataires. Sans ce mode, la première lecture réelle
  // serait celle des abonnés.
  if (corps.essai === true) {
    try {
      await envoyerLettre(lettre, guard.admin.email, "essai-sans-jeton");
      return NextResponse.json({ essai: true, destinataire: guard.admin.email });
    } catch (err) {
      return NextResponse.json(
        { error: `L'essai n'est pas parti : ${err instanceof Error ? err.message.slice(0, 200) : "cause inconnue"}` },
        { status: 502 },
      );
    }
  }

  // ── Le public est arrêté ICI, à l'envoi ──────────────────────────────────
  //
  // ⚠️  Il vient du CORPS de la requête, donc de l'écran, donc il est validé :
  //     une valeur inconnue retombe sur « clients » plutôt que d'être transmise
  //     telle quelle à une requête SQL.
  //
  //     `materialiser` crée les lignes de diffusion manquantes — c'est ce qui
  //     donne à chaque destinataire son jeton de désinscription — et retire les
  //     opposés. C'est la SEULE écriture de ce genre, et elle a lieu au moment
  //     de l'envoi, jamais à la lecture de l'écran.
  const pub: PublicCible = estPublicCible(corps.public) ? corps.public : "clients";
  const adresses = await materialiser(pub);

  if (adresses.length === 0) {
    return NextResponse.json(
      {
        error:
          "Ce public ne compte aucun destinataire joignable : personne n'a été " +
          "contacté. Vérifiez le public choisi.",
      },
      { status: 409 },
    );
  }

  const lot = await reserverLot(campagne, TAILLE_LOT, adresses);

  let envoyes = 0;
  let echecs = 0;
  for (const abonne of lot) {
    try {
      await envoyerLettre(lettre, abonne.email, abonne.jeton);
      envoyes++;
    } catch (err) {
      echecs++;
      // La réservation reste posée : on ne réessaie pas en boucle sur une
      // adresse qui refuse. Le motif est conservé pour que l'exploitant sache
      // combien n'ont pas reçu, et pourquoi.
      await marquerEchec(
        campagne,
        abonne.id,
        err instanceof Error ? err.message : "échec inconnu",
      );
    }
    if (PAUSE_MS > 0) await attendre(PAUSE_MS);
  }

  const suite = await avancement(campagne, adresses);
  return NextResponse.json({
    // Ce que CE lot a fait, et l'état global de la campagne. Les deux, parce
    // qu'ils ne disent pas la même chose : l'écran affiche la progression
    // totale, mais un lot entièrement en échec doit s'y voir immédiatement.
    lot: lot.length,
    lotEnvoyes: envoyes,
    lotEchecs: echecs,
    ...suite,
    // L'écran s'en sert pour décider s'il rappelle. La condition est calculée
    // ici : le navigateur ne doit pas avoir à deviner quand s'arrêter.
    termine: suite.restants === 0,
  });
}
