import { NextResponse, type NextRequest } from "next/server";
import { callerIp, enforceRateLimit } from "@/lib/rate-limit";
import { withoutTenant } from "@/lib/db/tenant";
import {
  extraire,
  ExtractionError,
  formatAccepte,
  type Extraction,
} from "@/lib/onboarding/extraction";
import { AssistantError, interroger, proposerParColonnes } from "@/lib/onboarding/assistant";
import { etendueLue } from "@/lib/onboarding/colonnes";
import {
  compterEchange,
  COOKIE_BROUILLON,
  creerBrouillon,
  ECHANGES_MAX_ANONYME,
  enregistrerFiches,
  lireBrouillon,
  purgerBrouillons,
} from "@/lib/onboarding/brouillon";

/**
 * Assistant en mode DÉMONSTRATION — sans compte.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * ⚠️  CETTE ROUTE EST UN PROXY VERS NOTRE FOURNISSEUR D'IA, OUVERT AU PUBLIC.
 * ══════════════════════════════════════════════════════════════════════════
 *
 * Il n'y a pas de tenant, donc pas de crédits à débiter : chaque appel est
 * facturé à NØDE OS. C'est exactement la configuration qui avait rendu
 * `generate_plan` exploitable, et elle n'est acceptable ici que parce qu'elle
 * est bornée par QUATRE plafonds indépendants :
 *
 *   1. par IP — le limiteur de débit, comme la connexion ;
 *   2. par visiteur — `ECHANGES_MAX_ANONYME` échanges par brouillon ;
 *   3. par fichier — taille réduite face au mode authentifié ;
 *   4. GLOBAL et quotidien — au-delà, la démonstration se ferme pour tout le
 *      monde. C'est le seul plafond qu'un attaquant ne peut pas contourner en
 *      changeant d'IP ou de cookie, et donc le seul qui borne réellement la
 *      facture.
 *
 * Le quatrième dégrade le parcours d'inscription plutôt que de laisser filer
 * une dépense sans limite. C'est un arbitrage assumé.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** 5 Mo en démonstration, contre 15 une fois le compte créé. */
const TAILLE_MAX_DEMO = 5 * 1024 * 1024;

/**
 * Appels anonymes tolérés par jour, toutes origines confondues.
 *
 * ── Le repli doit couvrir le MAL FORMÉ, pas seulement l'absent ──────────────
 *
 * `??` ne se rabat que sur `undefined`. `Number("1 000")` — un séparateur de
 * milliers suffit — rend `NaN`, et `n >= NaN` est TOUJOURS faux : le plafond ne
 * se fermait plus jamais, sur une route publique, non authentifiée, dont chaque
 * appel consomme du Mistral facturé à NØDE OS. C'est le seul plafond qu'on ne
 * contourne ni en changeant d'IP ni en changeant de cookie.
 *
 * Symétriquement, `Number("")` rend 0 : la démonstration se fermait pour tout
 * le monde dès le premier visiteur.
 */
const PLAFOND_QUOTIDIEN = (() => {
  const brut = process.env.ONBOARDING_DEMO_MAX_JOUR;
  const n = Number(brut);
  if (Number.isFinite(n) && n > 0) return n;
  if (brut !== undefined && brut.trim() !== "") {
    console.warn(
      `[onboarding/demo] ONBOARDING_DEMO_MAX_JOUR = « ${brut} » n'est pas un ` +
        "nombre positif : plafond ramené à 500.",
    );
  }
  return 500;
})();

/** Formats acceptés en démonstration. Le PDF passe par l'OCR, plus coûteux. */
const FORMATS_DEMO = [".xlsx", ".xls", ".csv", ".txt", ".sql", ".pdf"];

async function appelsAujourdhui(): Promise<number> {
  const { rows } = await withoutTenant((tx) =>
    tx.query<{ n: string }>(
      `SELECT coalesce(sum(echanges), 0) AS n
         FROM onboarding_brouillons
        WHERE created_at > now() - interval '24 hours'`,
    ),
  );
  return Number(rows[0]?.n ?? 0);
}

export async function POST(request: NextRequest) {
  // Plafond 1 — par IP.
  const limite = await enforceRateLimit("ai", `demo:${callerIp(request)}`);
  if (limite) return limite;

  // Plafond 4 — global. Vérifié EN PREMIER : il protège même quand tout le
  // reste est contourné.
  if ((await appelsAujourdhui()) >= PLAFOND_QUOTIDIEN) {
    return NextResponse.json(
      {
        error:
          "La démonstration a atteint sa limite du jour. Créez votre espace pour " +
          "continuer sans restriction — l'assistant y est disponible en entier.",
      },
      { status: 429 },
    );
  }

  // Brouillon : celui du cookie, ou un neuf.
  let jeton = request.cookies.get(COOKIE_BROUILLON)?.value ?? "";
  let brouillon = jeton ? await lireBrouillon(jeton) : null;
  let nouveauJeton = false;

  if (!brouillon) {
    await purgerBrouillons();
    jeton = await creerBrouillon();
    brouillon = await lireBrouillon(jeton);
    nouveauJeton = true;
  }
  if (!brouillon) {
    return NextResponse.json({ error: "Démonstration indisponible." }, { status: 503 });
  }

  // Plafond 2 — par visiteur.
  const nEchanges = await compterEchange(jeton);
  if (nEchanges > ECHANGES_MAX_ANONYME) {
    return reponseAvecJeton(
      NextResponse.json(
        {
          error:
            `Vous avez atteint les ${ECHANGES_MAX_ANONYME} essais de la démonstration. ` +
            "Créez votre espace pour poursuivre — vos fiches y seront reprises.",
          plafondAtteint: true,
        },
        { status: 429 },
      ),
      jeton,
      nouveauJeton,
    );
  }

  let question = "";
  let secteur = "Services";
  let extraction: Extraction | null = null;
  let nomFichier: string | undefined;
  let historique: { role: "user" | "assistant"; contenu: string }[] = [];

  const typeContenu = request.headers.get("content-type") ?? "";

  if (typeContenu.includes("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    if (!form) {
      return NextResponse.json({ error: "Envoi illisible." }, { status: 400 });
    }
    question = String(form.get("question") ?? "");
    secteur = String(form.get("secteur") ?? "Services");
    const brut = form.get("fichier");

    if (brut instanceof File) {
      const ext = brut.name.slice(brut.name.lastIndexOf(".")).toLowerCase();
      if (!formatAccepte(brut.name) || !FORMATS_DEMO.includes(ext)) {
        return NextResponse.json(
          { error: "Format non pris en charge. Acceptés : Excel, CSV, PDF, SQL, TXT." },
          { status: 415 },
        );
      }
      // Plafond 3 — taille.
      if (brut.size > TAILLE_MAX_DEMO) {
        return NextResponse.json(
          {
            error:
              `Fichier trop volumineux pour la démonstration (limite ${TAILLE_MAX_DEMO / 1024 / 1024} Mo). ` +
              "Créez votre espace pour importer jusqu'à 15 Mo.",
          },
          { status: 413 },
        );
      }
      nomFichier = brut.name;
      try {
        extraction = await extraire(Buffer.from(await brut.arrayBuffer()), brut.name);
      } catch (err) {
        return NextResponse.json(
          {
            error:
              err instanceof ExtractionError
                ? err.message
                : "Lecture du fichier impossible.",
          },
          { status: 422 },
        );
      }
    }
  } else {
    const corps = (await request.json().catch(() => ({}))) as {
      question?: string;
      secteur?: string;
      historique?: { role: "user" | "assistant"; contenu: string }[];
    };
    question = corps.question ?? "";
    secteur = corps.secteur ?? "Services";
    historique = Array.isArray(corps.historique) ? corps.historique : [];
  }

  if (!question.trim() && !extraction) {
    return NextResponse.json(
      { error: "Posez une question ou déposez un fichier." },
      { status: 400 },
    );
  }

  // ── Un tableur déposé sans rien demander ─────────────────────────────────
  //
  // Le modèle reconnaît les colonnes, le code recopie les lignes : rapide,
  // complet, et rien n'est retapé. Avec une demande (« seulement les clients de
  // Caen »), c'est le modèle qui lit ligne à ligne — lui seul peut en tenir
  // compte.
  const tableaux = extraction?.tableaux?.length && !question.trim() ? extraction.tableaux : null;

  try {
    const reponse = tableaux
      ? await proposerParColonnes({
          tableaux,
          feuillesMasquees: extraction?.feuillesMasquees,
          nomFichier,
          // Même imputation qu'en dessous, pour la même raison.
          tenantId: TENANT_DEMONSTRATION,
          userId: null,
        })
      : await interroger({
          question,
          extraction,
          nomFichier,
          historique,
          // Pas de nom d'entreprise : il n'y a pas encore de client. La consigne
          // s'en accommode et parle de « votre entreprise ».
          entreprise: "votre entreprise",
          secteur,
          // ── Imputation d'une démonstration ──────────────────────────────────
          //
          // `tenantId` est obligatoire dans `callLlm`, à dessein : aucun appel ne
          // doit échapper au relevé. Mais une démonstration n'a pas de tenant, et
          // `llm_usage.tenant_id` porte une clé étrangère vers `tenants`.
          //
          // On N'INSÈRE PAS de faux tenant pour autant : la table `tenants` nourrit
          // la facturation, le décompte des sièges et le tableau de bord
          // d'administration. Une ligne fictive s'y inviterait dans tous ces
          // calculs.
          //
          // L'enregistrement échouera donc pour cet appel — `recordLlmUsage`
          // journalise sans lever. Le décompte des démonstrations vit ailleurs, et
          // c'est `onboarding_brouillons.echanges` : c'est lui qu'interroge le
          // plafond quotidien ci-dessus, et lui qui dit ce que la prospection coûte.
          tenantId: TENANT_DEMONSTRATION,
          userId: null,
        });

    // On mémorise ce que l'assistant propose : si le visiteur crée son espace,
    // ces fiches y seront reprises sans qu'il redépose son fichier.
    if (reponse.fiches.length > 0) {
      await enregistrerFiches(jeton, reponse.fiches);
    }

    // Trace de prospection : greppable, et le seul endroit où le coût d'une
    // démonstration apparaît nommément.
    console.info(
      `[onboarding-demo] échange ${nEchanges}/${ECHANGES_MAX_ANONYME} — ` +
        `${reponse.promptTokens}+${reponse.completionTokens} jetons, ` +
        `${reponse.fiches.length} fiche(s) proposée(s).`,
    );

    return reponseAvecJeton(
      NextResponse.json({
        message: reponse.message,
        fiches: reponse.fiches,
        lecture: extraction
          ? {
              nature: extraction.nature,
              lignesLues: extraction.lignesLues,
              lignesTotales: extraction.lignesTotales,
              tronque: extraction.tronque,
              feuilles: extraction.feuilles,
              // Par colonnes, TOUTES les lignes sont lues : le plafond du texte ne vaut plus.
              ...(tableaux ? etendueLue(tableaux) : {}),
            }
          : null,
        essaisRestants: Math.max(0, ECHANGES_MAX_ANONYME - nEchanges),
        demonstration: true,
      }),
      jeton,
      nouveauJeton,
    );
  } catch (err) {
    const message =
      err instanceof AssistantError ? err.message : "L'assistant n'a pas pu répondre.";
    console.error("[onboarding-demo] échec", err);
    return reponseAvecJeton(
      NextResponse.json({ error: message }, { status: 502 }),
      jeton,
      nouveauJeton,
    );
  }
}

/**
 * Identifiant d'imputation des démonstrations.
 *
 * UUID nul : il ne correspond à aucun tenant, ne peut donc rien lire sous RLS,
 * et rend l'appel identifiable dans les journaux.
 */
const TENANT_DEMONSTRATION = "00000000-0000-0000-0000-000000000000";

function reponseAvecJeton(
  reponse: NextResponse,
  jeton: string,
  nouveau: boolean,
): NextResponse {
  if (nouveau) {
    reponse.cookies.set(COOKIE_BROUILLON, jeton, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 24 * 3600,
    });
  }
  return reponse;
}
