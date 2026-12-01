import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  AI_MODELS,
  type AIModelChoice,
  type AIModelSpec,
  type AIRoleId,
} from "@/types/conversation-types";
import { NodeOSOrchestratorEngine } from "@/lib/orchestrator/engine";
import { FastRouterAgent } from "@/lib/orchestrator/fast-router";
import { requireFeature, requireSession } from "@/lib/auth/session";
import { consumeRateLimit, enforceRateLimit } from "@/lib/rate-limit";
import {
  debitCredits,
  refundCredits,
  creditsSnapshot,
  InsufficientCreditsError,
} from "@/lib/credits/credits-service";
import { planAllows } from "@/config/plans";
import { resolveAiConfig } from "@/lib/ai/preferences";
import {
  PieceRefusee,
  lirePieces,
  preparerPieces,
  type PieceLue,
  type PiecePreparee,
} from "@/lib/orchestrator/pieces-jointes";
import { MODELE_LECTURE_PDF, extraire, extraireImage } from "@/lib/onboarding/extraction";
import { coutPages } from "@/config/llm-pricing";
import { recordServiceUsage } from "@/lib/llm/usage-recorder";
import { passagesPourUneQuestion } from "@/lib/documents-entreprise/recherche";
import { sourcesCitees } from "@/lib/orchestrator/documents-entreprise";

/**
 * POST /api/conversation/chat
 *
 * ── Ce qui était ouvert ──────────────────────────────────────────────────────
 *
 * Aucune authentification, aucun contrôle de forfait, aucun débit de crédits,
 * aucun timeout. Une requête anonyme depuis Internet déclenchait un appel Mistral
 * facturé (34 s mesurées à l'audit). Le mode `Max Effort`, réservé Pro Business,
 * était accessible à tous.
 *
 * ── Ordre des contrôles, et pourquoi cet ordre ───────────────────────────────
 *
 *   1. session          — qui appelle
 *   2. forfait          — a-t-il droit à la fonctionnalité
 *   3. rate limit       — par tenant, pas par IP : le pool de crédits est partagé
 *   4. débit            — AVANT l'appel, sinon la concurrence dépasse le budget
 *   5. appel LLM        — avec timeout, après lecture des fichiers joints
 *   6. remboursement    — si l'appel a échoué
 *
 * Le débit avant l'appel est le point non négociable : débiter après laisserait
 * N requêtes simultanées consommer un budget déjà épuisé.
 */
export async function POST(request: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;
  const { session } = guard;

  const body = (await request.json().catch(() => ({}))) as {
    modelId?: AIModelChoice;
    roleId?: AIRoleId;
    effort?: string;
    prompt?: string;
    history?: Array<{ role: "user" | "assistant"; content: string }>;
    /** Les fichiers joints : un nom et une data URL chacun (`pieces-jointes.ts`). */
    pieces?: unknown;
    enableWebSearch?: boolean;
    /** Réponse en flux, morceau par morceau. */
    stream?: boolean;
  };

  // ── Les fichiers joints, VÉRIFIÉS avant tout débit ─────────────────────────
  //
  // Nombre, taille, format : rien ne se paie ici. Un fichier refusé ne coûte
  // donc ni crédit ni lecture, et la personne sait pourquoi.
  let preparees: PiecePreparee[];
  try {
    preparees = preparerPieces(body.pieces);
  } catch (err) {
    if (err instanceof PieceRefusee) {
      return NextResponse.json({ error: "piece_refusee", message: err.message }, { status: 400 });
    }
    throw err;
  }

  let rawPrompt = body.prompt?.trim();
  if (!rawPrompt && preparees.length > 0) {
    // Un fichier sans question : le modèle doit savoir qu'on attend qu'il le lise.
    rawPrompt =
      preparees.length === 1
        ? `Voici le fichier « ${preparees[0].nom} ». Dis-moi ce qu'il contient.`
        : `Voici ${preparees.length} fichiers. Dis-moi ce qu'ils contiennent.`;
  }
  if (!rawPrompt) {
    return NextResponse.json({ error: "Le prompt ne peut pas être vide." }, { status: 400 });
  }

  // ── Forfait ────────────────────────────────────────────────────────────────
  const conversationGuard = await requireFeature("conversation");
  if (!conversationGuard.ok) return conversationGuard.response;

  const isMaxEffort = body.effort === "Max Effort";
  if (isMaxEffort && !planAllows(session.plan, "max_effort")) {
    return NextResponse.json(
      {
        error: "plan_upgrade_required",
        feature: "max_effort",
        currentPlan: session.plan,
        message:
          "Le mode Max Effort est réservé au forfait Pro Business. Votre requête n'a pas été exécutée.",
      },
      { status: 403 },
    );
  }

  // ── Rate limit, par tenant ─────────────────────────────────────────────────
  const limited = await enforceRateLimit("ai", session.tenantId);
  if (limited) return limited;

  // Les PDF et les images passent par le service de lecture, qui se paie à la
  // page sans qu'aucun crédit ne le borne : un frein par personne et par jour.
  for (const p of preparees) {
    if (p.genre !== "pdf" && p.genre !== "image") continue;
    if (!(await consumeRateLimit("conversationLecture", session.userId)).allowed) {
      return NextResponse.json(
        {
          error: "rate_limited",
          message:
            "Vous avez joint beaucoup de PDF et d'images aujourd'hui : la lecture reprend demain. Un texte, un Word ou un Excel restent lus.",
        },
        { status: 429 },
      );
    }
  }

  if (isMaxEffort) {
    rawPrompt = `[MODE MAX EFFORT / RAISONNEMENT PROFOND ACTIVÉ]\n${rawPrompt}`;
  }

  // Configuration IA de cette personne (ton, langue, contexte, garde-fous).
  // Un échec de lecture ne bloque pas la conversation : on répond avec les
  // réglages par défaut plutôt que de refuser de servir.
  let aiConfig: Awaited<ReturnType<typeof resolveAiConfig>> | null = null;
  try {
    aiConfig = await resolveAiConfig({
      tenantId: session.tenantId,
      userId: session.userId,
      plan: session.plan,
    });
  } catch (err) {
    console.error("[conversation] configuration IA illisible, repli sur les défauts", err);
  }

  // ── Un seul modèle : celui appelé, celui affiché, celui facturé ───────────
  //
  // Le moteur choisissait le sien par heuristique pendant que cette route
  // facturait celui coché par le client. Trois modèles coexistaient. Un client
  // qui prenait « Small » pour économiser déclenchait « Large » dès 400
  // caractères, et payait pourtant le tarif Small — l'éditeur perdait la
  // différence, et l'écran affichait un troisième nom.
  //
  // Le débit précède l'appel : la résolution doit donc le précéder aussi. Elle
  // a lieu ICI, une fois, et le moteur reçoit le résultat sans pouvoir en
  // changer.
  const demande = body.modelId || "auto";
  let modelSpec: AIModelSpec;

  if (demande === "auto") {
    // Mode automatique : l'heuristique tranche — une demande courte part sur le
    // modèle rapide, une demande longue ou technique sur le modèle de
    // raisonnement. Aucun appel de modèle pour décider : des seuils suffisent,
    // et ils sont gratuits.
    //
    // Le routeur travaille sur le texte MASQUÉ partout ailleurs ; ici il n'a
    // besoin que de la longueur et de quelques mots, et le masquage ne les
    // change pas. On lui donne donc le prompt tel quel plutôt que d'avancer le
    // bouclier, qui doit rester au plus près de la sortie réseau.
    const verdict = await FastRouterAgent.route({
      queryId: "routage",
      originalText: rawPrompt,
      maskedText: rawPrompt,
      piiMap: {},
      maskedHistory: [],
    });
    modelSpec =
      AI_MODELS.find((m) => m.id === verdict.modelName) ??
      AI_MODELS.find((m) => m.id === "mistral-small-latest")!;
  } else {
    // Le client a nommé un modèle : c'est celui-là, exactement. Un choix qui
    // n'est pas respecté est pire que pas de choix du tout.
    const trouve = AI_MODELS.find((m) => m.id === demande);
    if (!trouve) {
      // ⚠️  REFUSER, jamais replier. Le repli `?? AI_MODELS[0]` pointait sur
      //     Mistral Large, le modèle le PLUS CHER : une faute de frappe, ou un
      //     onglet resté ouvert avec l'ancien script qui envoyait des libellés
      //     (« Mistral Small »), facturait 2 crédits en appelant un modèle que
      //     le client n'avait pas demandé. C'est le défaut même que la
      //     résolution unique était censée fermer, laissé ouvert côté serveur.
      //
      //     Rien n'est appelé, rien n'est débité, et le client voit pourquoi.
      return NextResponse.json(
        {
          error: "modele_inconnu",
          message: `Modèle « ${demande} » inconnu. Rechargez la page, ou choisissez « Automatique ».`,
        },
        { status: 400 },
      );
    }
    modelSpec = trouve;
  }

  // Le coût est déterminé SERVEUR, à partir du modèle réellement utilisé. Il
  // était auparavant calculé puis simplement renvoyé au client.
  const cost = isMaxEffort ? modelSpec.creditsPerQuery * 2 : modelSpec.creditsPerQuery;
  const ref = `chat:${randomUUID()}`;

  // ── Débit ──────────────────────────────────────────────────────────────────
  let balanceAfter: number;
  try {
    const debit = await debitCredits({
      tenantId: session.tenantId,
      userId: session.userId,
      amount: cost,
      reason: isMaxEffort ? "chat_max_effort" : "chat",
      feature: "conversation",
      model: modelSpec.id,
      ref,
    });
    balanceAfter = debit.balanceAfter;
  } catch (err) {
    if (err instanceof InsufficientCreditsError) {
      return NextResponse.json(
        {
          error: "insufficient_credits",
          balance: err.balance,
          required: err.required,
          message: `Crédits insuffisants : ${err.balance} disponible(s), ${err.required} nécessaire(s).`,
        },
        { status: 402 },
      );
    }
    throw err;
  }

  // ── Les fichiers joints, LUS ───────────────────────────────────────────────
  //
  // Après le débit, comme l'appel : la lecture d'un PDF se paie, et elle ne
  // doit pas pouvoir être déclenchée par une requête que les crédits auraient
  // refusée. Un fichier illisible rembourse la question.
  let piecesJointes: PieceLue[] | undefined;
  if (preparees.length > 0) {
    try {
      const lu = await lirePieces(preparees, {
        ocr: async (octets, nom, pages) => {
          const e = await extraire(Buffer.from(octets.buffer, octets.byteOffset, octets.byteLength), nom, { pages });
          return { texte: e.texte, pagesTraitees: e.pagesLues ?? pages.length };
        },
        image: async (octets, nom) => {
          const e = await extraireImage(octets, nom);
          return { texte: e.texte, pages: e.pagesLues ?? 1 };
        },
      });
      piecesJointes = lu.pieces;
      // La lecture se paie à la page, hors de `callLlm` : comptée ici.
      if (lu.pagesPayees > 0) {
        void recordServiceUsage({
          tenantId: session.tenantId,
          userId: session.userId,
          feature: "conversation",
          provider: "mistral",
          model: MODELE_LECTURE_PDF,
          cost: coutPages(MODELE_LECTURE_PDF, lu.pagesPayees),
        });
      }
    } catch (err) {
      await refundCredits({
        tenantId: session.tenantId,
        userId: session.userId,
        ref,
        reason: "chat_failed_refund",
      }).catch((refundErr) => {
        console.error("[conversation] REMBOURSEMENT MANQUÉ (fichier joint)", refundErr);
      });
      if (!(err instanceof PieceRefusee)) console.error("[conversation] lecture d'un fichier joint impossible", err);
      return NextResponse.json(
        {
          error: "piece_refusee",
          message: `${err instanceof PieceRefusee ? err.message : "Le fichier joint n'a pas pu être lu."} Vos crédits n'ont pas été débités.`,
        },
        { status: 422 },
      );
    }
  }

  // ── Les Documents d'entreprise ─────────────────────────────────────────────
  //
  // Les passages qui répondent à la question, s'il y en a (lot 3 de
  // `docs/documents-entreprise.md`). Après le débit, comme le reste : la
  // reformulation en mots-clés appelle le modèle. Elle n'est PAS facturée à
  // la personne — le prix d'une question ne change pas (décision Q4) — et ne
  // fait jamais échouer la question : sans passages, elle part comme avant.
  //
  // ⚠️  La question TELLE QU'ÉCRITE, pas `rawPrompt` : en « Max Effort », il
  //     porte un en-tête dont les mots seraient exigés dans les passages.
  const { passages: documentsEntreprise } = await passagesPourUneQuestion(session, body.prompt?.trim() ?? "");

  // ── Ce que la conversation sait de NØDE OS lui-même ────────────────────────
  //
  // « Combien me reste-t-il de crédits ? » est une question que les gens posent
  // à l'assistant principal, et il ne savait pas y répondre : les copilotes du
  // CRM, de l'ERP, du RH et des Projets le savent depuis que la plateforme
  // d'agents exécute une compétence pour cela — pas celui-ci, qui ne passe
  // jamais par elle.
  //
  // Résolu AVANT l'appel, et SEULEMENT si la question le justifie : ces jetons
  // n'ont pas à être payés sur chaque « bonjour ». Les déclencheurs sont les
  // mêmes locutions que `skills/credits/SKILL.md` — jamais le mot « crédit »
  // seul, qui désigne aussi le sens d'une écriture comptable.
  let nodeosContext: string | undefined;
  const DECLENCHEURS = [
    "combien de credit", "credit restant", "credits restants", "solde de credit",
    "solde credit", "plus de credits", "credits epuises", "credit epuise",
    "a court de credits", "recharger mes credits", "quota ia", "mes credits",
  ];
  const questionNormalisee = rawPrompt
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (DECLENCHEURS.some((d) => questionNormalisee.includes(d))) {
    try {
      const solde = await creditsSnapshot(session.tenantId, session.plan);
      // Le solde est celui d'AVANT le débit de cette question : `balanceAfter`
      // est plus juste, et c'est ce que la personne veut savoir.
      const lignes = [
        `Crédits restants pour cette entreprise : environ ${balanceAfter}.`,
        `Forfait ${solde.planName}, ${solde.included} crédits inclus.`,
      ];
      // Omis en Freemium : aucun abonnement, donc aucune échéance. Inventer une
      // date serait pire que se taire.
      if (solde.renewsOn) {
        lignes.push(
          `Prochain rechargement le ${new Date(solde.renewsOn).toLocaleDateString("fr-FR")}.`,
        );
      }
      lignes.push(
        "Annonce ce solde comme un ordre de grandeur, jamais au crédit près.",
        "Ne promets jamais de recharger ou d'offrir des crédits : cela se règle sur l'abonnement.",
      );
      nodeosContext = `Faits sur NØDE OS, à utiliser tels quels :\n${lignes.join("\n")}`;
    } catch {
      // Sans solde, on ne dit RIEN plutôt qu'un chiffre faux : le modèle
      // répondra qu'il ne peut pas le consulter.
    }
  }

  // ── Appel LLM ──────────────────────────────────────────────────────────────
  //
  // Le corps de la requête, monté une fois pour les deux formes de réponse.
  const requete = {
      id: `query_${Date.now()}`,
      rawPrompt,
      // Imputation de la dépense LLM : le pipeline appelle le fournisseur
      // plusieurs fois, chaque appel est facturé et doit être rattaché.
      tenantId: session.tenantId,
      userId: session.userId,
      history: body.history,
      enableWebSearch: body.enableWebSearch,
      // Résolue côté serveur, jamais reçue du client : elle porte les
      // garde-fous posés par la direction.
      aiDirectives: aiConfig?.systemDirectives,
      nodeosContext,
      // Le modèle résolu et facturé ci-dessus. Le moteur n'en choisit plus.
      model: modelSpec.apiModel,
      piecesJointes,
      documentsEntreprise,
  };

  const metaReponse = (agentResult: Awaited<
    ReturnType<typeof NodeOSOrchestratorEngine.executePipeline>
  >) => ({
    thinkingProcess: {
      steps: agentResult.plan.steps.map((s) => `${s.title} (${s.subtitle})`),
      durationMs: agentResult.metrics.totalLatencyMs,
      toolsUsed:
        agentResult.toolsUsed.length > 0 ? agentResult.toolsUsed : ["Orchestrateur Node OS"],
    },
    modelUsed: modelSpec.id,
    creditsUsed: cost,
    // Les documents que la réponse CITE — pas tous ceux qui lui ont été joints.
    sourcesDocuments: sourcesCitees(agentResult.responseMarkdown, documentsEntreprise),
    creditsBalance: balanceAfter,
    // Plus lue par l'écran, qui met l'heure du navigateur ; gardée pour les autres appelants.
    timestamp: new Date().toISOString(),
  });

  // ── Réponse EN FLUX ────────────────────────────────────────────────────────
  //
  // Le client attendait jusqu'à une minute devant un écran figé. La réponse
  // s'écrit maintenant au fur et à mesure.
  //
  // Protocole : une ligne JSON par événement, séparée par un saut de ligne
  // (« JSON Lines »). Plus simple que le SSE, qui impose un format de trame et
  // un `EventSource` incapable d'émettre un POST — or l'appel porte un corps.
  //
  // ⚠️  L'ERREUR EST ENVOYÉE DANS LE FLUX, pas par un code HTTP. Les en-têtes
  //     sont partis dès le premier morceau : à ce stade, plus aucun statut ne
  //     peut être changé. Le client doit donc lire l'événement `erreur`.
  if (body.stream) {
    const encodeur = new TextEncoder();

    // ── « Le client est parti » n'est PAS « le fournisseur est tombé » ───────
    //
    // Quand l'onglet se ferme, Next annule le flux source : le contrôleur passe
    // en état fermé et `enqueue` lève. Sans cette distinction, ce `TypeError`
    // tombait dans le `catch` de panne et déclenchait un REMBOURSEMENT — pour
    // une réponse pourtant produite, et payée au fournisseur.
    //
    // ⚠️  Ce n'était pas qu'une perte comptable : c'était un contournement
    //     complet de la facturation. Poser sa question en flux, lire la réponse
    //     morceau par morceau, puis annuler juste avant la fin rendait les
    //     crédits — autant de fois qu'on voulait. Le débit avant appel, qui est
    //     le point non négociable de cette route, était défait par derrière.
    let clientParti = false;
    const flux = new ReadableStream({
      async start(controleur) {
        const emettre = (o: unknown) => {
          if (clientParti) return;
          try {
            controleur.enqueue(encodeur.encode(JSON.stringify(o) + "\n"));
          } catch {
            // Contrôleur fermé : il n'y a plus personne en face.
            clientParti = true;
          }
        };
        try {
          const agentResult = await NodeOSOrchestratorEngine.executePipeline(
            requete,
            undefined,
            (morceau) => emettre({ type: "morceau", texte: morceau }),
          );
          // ⚠️  Le texte accumulé morceau par morceau est la sortie BRUTE du
          //     modèle. `synthesize()` la post-traite ensuite : elle retire les
          //     adresses hallucinées en @example.com et coupe les sections
          //     « Conclusion ». Sans renvoyer la version finale, les deux
          //     chemins affichaient deux textes différents pour la même
          //     question — le flux montrant celui qui n'a pas été nettoyé.
          emettre({
            type: "fin",
            contenu: agentResult.responseMarkdown,
            ...metaReponse(agentResult),
          });
        } catch (err) {
          if (clientParti) {
            // Départ du client, pas panne. La réponse a été produite et servie :
            // elle reste facturée. Journalisé pour que l'abandon reste visible.
            console.info("[conversation] flux abandonné par le client");
            return;
          }
          // Panne réelle : le client ne paie pas une réponse qu'il n'a pas eue.
          await refundCredits({
            tenantId: session.tenantId,
            userId: session.userId,
            ref,
            reason: "chat_failed_refund",
          }).catch((refundErr) => {
            // Un remboursement raté doit être criant : c'est de l'argent client.
            console.error("[conversation] REMBOURSEMENT MANQUÉ (flux)", refundErr);
          });
          console.error("[conversation] échec en flux", err);
          emettre({
            type: "erreur",
            message:
              "La réponse n'a pas pu être produite. Vos crédits n'ont pas été débités.",
          });
        } finally {
          // Gainé : sur un flux déjà annulé, `close()` lève et masquerait
          // l'erreur d'origine.
          try {
            controleur.close();
          } catch {
            /* déjà fermé */
          }
        }
      },
      // Appelé quand le consommateur abandonne. On le note ici AUSSI : selon le
      // moment, l'abandon se manifeste par cette annulation ou par un `enqueue`
      // qui lève.
      cancel() {
        clientParti = true;
      },
    });
    return new Response(flux, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store",
        // Sans cet en-tête, un proxy tamponne la réponse et le flux arrive d'un
        // bloc — on aurait payé la complexité sans gagner l'effet.
        "X-Accel-Buffering": "no",
      },
    });
  }

  try {
    const agentResult = await NodeOSOrchestratorEngine.executePipeline(requete);

    return NextResponse.json({
      content: agentResult.responseMarkdown,
      ...metaReponse(agentResult),
    });
  } catch (err) {
    // L'appel a échoué : le client ne doit pas payer une réponse qu'il n'a pas eue.
    await refundCredits({
      tenantId: session.tenantId,
      userId: session.userId,
      ref,
      reason: "chat_failed_refund",
    }).catch((refundErr) => {
      // Un remboursement raté doit être criant : c'est de l'argent client.
      console.error(
        `[credits] REMBOURSEMENT ÉCHOUÉ ref=${ref} tenant=${session.tenantId} — intervention manuelle requise`,
        refundErr,
      );
    });

    console.error("[Conversation Chat API Error]", err);
    return NextResponse.json(
      {
        error: "orchestrator_failed",
        message:
          "L'orchestrateur n'a pas abouti. Vos crédits ont été recrédités.",
      },
      { status: 502 },
    );
  }
}
