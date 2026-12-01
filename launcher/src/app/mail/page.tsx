import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { headers } from "next/headers";
import { ArrowLeft, Mails, Settings2 } from "lucide-react";
import { getSessionOrNull } from "@/lib/auth/session";
import { adressesExpedition, boiteDuCompte, boitesRelevees } from "@/lib/mail/depot";
import { compterMessages, derniersMessages, estVue, lireMessage, type VueMail } from "@/lib/mail/messages";
import { fichiersDuMessage } from "@/lib/mail/piece-jointe";
import { cheminProspect, expediteursSansFiche } from "@/lib/mail/prospect";
import { lectureUtile, propositionsOuvertesA } from "@/lib/mail/propositions";
import { idsSuivis, suivisParmi } from "@/lib/mail/marquage";
import { dossiersVisibles } from "@/lib/mail/dossiers";
import { declencherTri } from "@/lib/mail/tri";
import { marquerVues, nouveautesDesBoites } from "@/lib/mail/vus";
import { marquerOuvert, nouveauxParmi } from "@/lib/mail/lecture";
import { estCategorie, type CategorieMail } from "@/lib/mail/tri-regles";
import { htmlAvecImagesRelayees } from "@/lib/mail/images-relais-serveur";
import { origineValide } from "@/lib/mail/relais-chemin";
import { RailBoites } from "@/components/mail/rail-boites";
import { BoutonRelever } from "@/components/mail/bouton-relever";
import { AvisNouveaux } from "@/components/mail/avis-nouveaux";
import { BoutonVisite } from "@/components/visite/bouton-visite";
import { ListeMessages } from "@/components/mail/liste-messages";
import { AucunMessageChoisi, LectureMessage } from "@/components/mail/lecture-message";
import { PropositionsIa } from "@/components/mail/propositions-ia";
import { NouveauMessage } from "@/components/mail/nouveau-message";
import { ChoixBoiteMobile } from "@/components/mail/choix-boite-mobile";
import { TitreMail } from "@/components/mail/titre-mail";
import { BoutonRetour } from "@/components/navigation/bouton-retour";
import { Suspense } from "react";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "NØDE Mail",
  description: "Vos boîtes professionnelles, rattachées à vos clients et à vos documents.",
};

/** Messages par page. Assez pour remplir un écran, assez peu pour rester vif. */
const PAR_PAGE = 50;

/**
 * NØDE Mail — trois colonnes : les boîtes, la liste, le message.
 *
 * ── Ce qui a remplacé quoi ─────────────────────────────────────────────────
 *
 * La première version affichait une liste, et ouvrait chaque message sur son
 * propre écran. Cela tenait tant qu'une boîte contenait quelques messages ;
 * dès la première boîte réelle — quatre-vingt-quatorze e-mails — c'est devenu
 * impraticable : on perdait sa place à chaque lecture.
 *
 * ── Tout est rendu par le SERVEUR, y compris le panneau de lecture ──────────
 *
 * L'état de l'écran tient dans l'adresse : `?boite=`, `?message=`, `?q=`,
 * `?page=`. Un clic est une navigation, pas un appel d'API.
 *
 * ⚠️  C'est un choix de sécurité autant que de simplicité. `lireMessage` et
 *     `derniersMessages` décident du droit DANS le filtre de leur requête, avec
 *     le compte de service. Charger le panneau côté navigateur aurait exigé une
 *     route d'API de plus — donc une seconde porte à garder, alors que le `sid`
 *     d'un salarié ne rend de toute façon aucune `Communication`.
 *
 * ── Pourquoi il n'y a pas de contrôle de forfait ───────────────────────────
 *
 * La condition d'entrée est d'AVOIR UNE BOÎTE, pas d'avoir payé. C'est une
 * condition de sens : sans boîte raccordée, cet écran n'a rien à montrer.
 */
export default async function MailPage({
  searchParams,
}: {
  searchParams: Promise<{
    boite?: string;
    message?: string;
    q?: string;
    page?: string;
    vue?: string;
    /** Le dossier ouvert, avec `vue=dossier` (18/10/2026). */
    dossier?: string;
    /** Onglet de la réception : une catégorie, ou « tous ». */
    cat?: string;
    /** Ouvre la fenêtre de rédaction, pour une proposition de l'assistant. */
    composer?: string;
    a?: string;
    objet?: string;
    /**
     * Corps proposé par l'assistant.
     *
     * ⚠️  Il voyage dans l'ADRESSE, comme le reste du pré-remplissage. C'est
     *     tenable pour un message court et ça garde le geste traçable — mais
     *     une URL a une longueur limite. Au-delà, le corps est tronqué par le
     *     navigateur sans un mot : d'où la coupe explicite ci-dessous, qui
     *     rate visiblement plutôt que silencieusement.
     */
    corps?: string;
  }>;
}) {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");

  const { userId } = session;
  const acces = { userId, isManager: session.isManager };
  const params = await searchParams;

  const boites = await boitesRelevees(session.tenantId, acces);
  if (boites.length === 0) return <AucuneBoite estDirigeant={session.isManager} />;

  // Une boîte demandée qui n'est pas la sienne est ignorée. Le filtrage réel est
  // refait plus bas ; ici on évite seulement d'afficher une colonne active pour
  // une boîte dont rien ne sera montré.
  const boiteActive = boites.find((b) => b.id === params.boite) ?? null;
  const recherche = (params.q ?? "").trim().slice(0, 120);
  const page = Math.max(1, Number(params.page) || 1);
  // Une vue inconnue retombe sur la réception : un paramètre d'adresse abîmé ne
  // doit pas produire un écran vide sans explication.
  const vue: VueMail = estVue(params.vue) ? params.vue : "reception";

  // ── Les dossiers (18/10/2026) ──────────────────────────────────────────
  //
  // Ceux des boîtes que la personne lit, et rien d'autre (`lib/mail/dossiers`).
  // Un dossier introuvable — supprimé par un collègue, ou d'une boîte qu'on ne
  // lit plus — donne une liste VIDE, jamais la boîte entière.
  const dossiers = await dossiersVisibles(session.tenantId, acces).catch(() => []);
  const dossierActif = vue === "dossier" ? (dossiers.find((d) => d.id === params.dossier) ?? null) : null;

  // ── L'onglet de la réception ────────────────────────────────────────────
  //
  // Sans paramètre : « Principale » — c'est tout l'intérêt du tri. Sauf pendant
  // une RECHERCHE, qui porte sur tous les onglets : quelqu'un qui cherche
  // « facture Hostinger » ne sait pas, et n'a pas à savoir, que le logiciel l'a
  // rangée en Notifications.
  const categorie: CategorieMail | null =
    vue !== "reception"
      ? null
      : estCategorie(params.cat)
        ? params.cat
        : params.cat === "tous" || recherche
          ? null
          : "principal";

  // ── Les nouveaux messages ───────────────────────────────────────────────
  //
  // Comptés d'abord, marqués vus ensuite — et seulement si c'est la RÉCEPTION
  // qui est à l'écran : ouvrir la corbeille ne veut pas dire qu'on a vu sa
  // boîte de réception.
  //
  // ⚠️  La ou les boîtes affichées n'ont pas de pastille dans ce rendu : leur
  //     repère avance juste après la réponse, et une pastille sur la boîte
  //     qu'on est en train de lire serait du bruit. Ce qui arrivera PENDANT la
  //     visite est annoncé par `AvisNouveaux`, côté navigateur.
  const nouveautes = await nouveautesDesBoites(session.tenantId, acces);
  const affichees = vue === "reception" ? (boiteActive ? [boiteActive.id] : boites.map((b) => b.id)) : [];
  const lues = new Set(affichees);
  const pastilles: Record<string, number> = {};
  for (const b of nouveautes.boites) {
    if (!lues.has(b.boiteId) && b.nouveaux > 0) pastilles[b.boiteId] = b.nouveaux;
  }
  if (affichees.length > 0) {
    after(() => marquerVues(session.tenantId, acces, affichees).then(() => undefined));
  }

  // Classer ce qui vient d'arriver, APRÈS la réponse : l'écran n'attend pas.
  // `declencherTri` se freine lui-même (une passe par minute et demie au plus).
  after(() => declencherTri(session.tenantId).then(() => undefined));

  // ── Les messages suivis, s'il faut les afficher ─────────────────────────
  //
  // ⚠️  Lus AVANT la liste, et seulement pour la vue « suivis » : ils entrent
  //     alors dans le FILTRE de la requête Frappe. Les charger toujours ferait
  //     une requête PostgreSQL de plus sur toutes les autres vues, pour rien.
  const suivisDeLaVue = vue === "suivis" ? await idsSuivis(session.tenantId, userId) : null;

  // Un dossier ne montre que les messages de SA boîte.
  const boiteFrappe = dossierActif ? dossierActif.compteFrappe : (boiteActive?.compteFrappe ?? null);
  const etiquetteDossier = dossierActif?.etiquette ?? null;
  const [messages, total] = await Promise.all([
    derniersMessages(session.tenantId, acces, {
      boiteFrappe,
      recherche,
      vue,
      categorie,
      idsSuivis: suivisDeLaVue,
      etiquetteDossier,
      limite: PAR_PAGE,
      decalage: (page - 1) * PAR_PAGE,
    }).catch(() => null),
    compterMessages(session.tenantId, acces, {
      boiteFrappe,
      recherche,
      vue,
      categorie,
      idsSuivis: suivisDeLaVue,
      etiquetteDossier,
    }),
  ]);

  if (messages === null) return <ServeurInjoignable />;

  // Quelles lignes affichées portent une étoile. Une seule requête pour toute
  // la page : une par ligne ferait cinquante allers-retours au rendu.
  const suivis = await suivisParmi(
    session.tenantId,
    userId,
    messages.map((m) => m.id),
  );

  // Le message ouvert, s'il y en a un. `lireMessage` refuse de lui-même un
  // message hors des boîtes de l'appelant : rien à vérifier de plus ici.
  const choisi = params.message
    ? await lireMessage(session.tenantId, acces, params.message)
    : null;

  // ── Nouveau, ou déjà ouvert ─────────────────────────────────────────────
  //
  // Par personne (migration 094). Le message à l'écran est OUVERT : il est
  // écrit après la réponse, et retiré des nouveaux dès ce rendu — sinon la
  // ligne qu'on est en train de lire resterait en gras.
  const nouveaux = await nouveauxParmi(session.tenantId, userId, messages, boites);
  // L'origine du launcher telle que le navigateur la voit (le sous-domaine du
  // client) : les images du message passent par SON relais, et la CSP du cadre
  // n'admet qu'elle. Caddy pose `X-Forwarded-Proto`.
  const enTetes = await headers();
  const origineImages = origineValide(
    `${enTetes.get("x-forwarded-proto")?.split(",")[0]?.trim() || "http"}://${enTetes.get("host") ?? ""}`,
  );

  if (choisi) {
    nouveaux.delete(choisi.id);
    after(() => marquerOuvert(session.tenantId, userId, choisi.id));
  }

  // Les images rangées dans le message (logo de signature : `cid:` que Frappe
  // réécrit en `/private/files/…`) sont des pièces jointes : on lit aussi les
  // fichiers quand le corps en cite un, sans se fier au seul `has_attachment`.
  const citeUnFichier = /["'(]\s*\/(?:private\/)?files\//.test(choisi?.contenuHtml ?? "");
  const [{ pieces, fichiers }, boiteDuMessage, expediteurs, sansFiche] = await Promise.all([
    choisi && (choisi.piecesJointes || citeUnFichier)
      ? fichiersDuMessage(session.tenantId, choisi.id).catch(() => ({ pieces: [], fichiers: [] }))
      : Promise.resolve({ pieces: [], fichiers: [] }),
    choisi?.boite
      ? boiteDuCompte(session.tenantId, acces, choisi.boite)
      : Promise.resolve(null),
    adressesExpedition(session.tenantId, acces),
    // ── « Cet expéditeur n'est pas dans votre CRM » ────────────────────────
    //
    // Calculé pour le SEUL message ouvert, pas pour la liste : une pastille sur
    // chaque ligne demanderait d'interroger le CRM à chaque affichage, et
    // n'apporterait rien tant qu'on n'a pas lu le message.
    choisi && choisi.recu
      ? expediteursSansFiche(session.tenantId, [choisi])
      : Promise.resolve(new Set<string>()),
  ]);

  const prospect =
    choisi && sansFiche.has(choisi.expediteur.trim().toLowerCase())
      ? {
          adresse: choisi.expediteur,
          nom: choisi.expediteurNom ?? "",
          href: cheminProspect({
            adresse: choisi.expediteur,
            nom: choisi.expediteurNom ?? "",
          }),
        }
      : null;

  // ── Ce que l'IA propose pour ce message ─────────────────────────────────
  //
  // Préparé seulement là où c'est ouvert, et pour un message reçu qui porte une
  // date ou une heure : ailleurs, rien n'est envoyé au modèle. La lecture
  // elle-même arrive APRÈS le message (`PropositionsIa`).
  const propositions =
    choisi && propositionsOuvertesA(session.tenantId) && lectureUtile(choisi) ? (
      <PropositionsIa tenantId={session.tenantId} userId={userId} message={choisi} />
    ) : null;

  const retour = (() => {
    const p = new URLSearchParams();
    if (boiteActive) p.set("boite", boiteActive.id);
    if (vue !== "reception") p.set("vue", vue);
    if (dossierActif) p.set("dossier", dossierActif.id);
    if (vue === "reception") p.set("cat", categorie ?? "tous");
    if (recherche) p.set("q", recherche);
    if (page > 1) p.set("page", String(page));
    const q = p.toString();
    return q ? `/mail?${q}` : "/mail";
  })();

  return (
    <div className="flex h-dvh flex-col overscroll-none bg-canvas font-sans">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line-strong bg-surface px-4">
        <Link
          href="/apps"
          className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink"
        >
          <ArrowLeft className="size-4" />
          <span className="hidden sm:inline">Tous mes logiciels</span>
        </Link>
        {/* « Retour » : la page d'avant (un message ouvert depuis le CRM y
            ramène), sinon l'accueil de la messagerie. */}
        <Suspense fallback={null}>
          <BoutonRetour compact />
        </Suspense>
        <TitreMail />
        {/* La messagerie n'a pas la barre des autres logiciels : son bouton
            « Visite guidée » vit dans ce bandeau. */}
        <div className="shrink-0">
          <BoutonVisite compact />
        </div>

        {/* Aller chercher le courrier MAINTENANT. Posé à côté de la visite, et
            non près du bouton d'envoi : c'est un geste de lecture. Il part
            aussi tout seul à l'arrivée sur l'écran — voir le composant. */}
        <BoutonRelever />

        {/* « 2 nouveaux messages — afficher », le titre de l'onglet, et la
            bannière du système si la personne l'a demandée. */}
        <AvisNouveaux boitesAffichees={affichees} />

        {/* Sous 1024 px, le rail des boîtes est masqué : ce bouton l'ouvre en
            panneau. C'est le MÊME rail que la colonne de bureau. */}
        <ChoixBoiteMobile>
          <RailBoites
            nouveaux={pastilles}
            boites={boites}
            active={boiteActive?.id ?? null}
            vue={vue}
            recherche={recherche}
            dossiers={dossiers}
            dossierActif={dossierActif?.id ?? null}
          />
        </ChoixBoiteMobile>

        {/* Le seul bouton « primary » de l'écran : c'est l'action que l'on vient
            faire. Il est présent même quand aucun message n'est choisi — c'est
            justement le cas d'une boîte neuve. */}
        <div className="ml-auto">
          <NouveauMessage
            expediteurs={expediteurs}
            destinatairesInitiaux={params.a ?? ""}
            objetInitial={params.objet ?? ""}
            corpsInitial={(params.corps ?? "").slice(0, 4000)}
            ouvertAuChargement={params.composer === "1"}
          />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Les boîtes. Masquées sous 1024 px : sur un téléphone, la liste des
            messages est ce qu'on vient voir, pas le choix de la boîte. */}
        <aside className="hidden w-60 shrink-0 border-r border-line-strong bg-surface-2 lg:block">
          <RailBoites
            nouveaux={pastilles}
            boites={boites}
            active={boiteActive?.id ?? null}
            vue={vue}
            recherche={recherche}
            dossiers={dossiers}
            dossierActif={dossierActif?.id ?? null}
          />
        </aside>

        {/* La liste. Sous 1280 px, elle cède la place au message ouvert :
            afficher deux colonnes de 300 px sur une tablette ne donne ni une
            liste lisible ni un message lisible. */}
        <div
          className={`min-w-0 flex-1 border-r border-line-strong bg-surface xl:max-w-96 ${
            choisi ? "hidden xl:flex xl:flex-col" : "flex flex-col"
          }`}
        >
          <ListeMessages
            messages={messages}
            total={total}
            page={page}
            parPage={PAR_PAGE}
            boite={boiteActive?.id ?? null}
            vue={vue}
            categorie={categorie}
            recherche={recherche}
            selection={choisi?.id ?? null}
            suivis={[...suivis]}
            dossiers={dossiers.map((d) => ({ id: d.id, nom: d.nom, boiteId: d.boiteId, boiteLibelle: d.boiteLibelle }))}
            dossierActif={dossierActif ? { id: dossierActif.id, nom: dossierActif.nom, boiteLibelle: dossierActif.boiteLibelle } : null}
            nouveaux={[...nouveaux]}
          />
        </div>

        <main className={`min-w-0 flex-1 bg-surface ${choisi ? "flex flex-col" : "hidden xl:flex xl:flex-col"}`}>
          {choisi ? (
            <LectureMessage
              message={
                origineImages && choisi.contenuHtml
                  ? { ...choisi, contenuHtml: htmlAvecImagesRelayees(choisi.contenuHtml, origineImages, {
                      tenantId: session.tenantId,
                      userId,
                      fichiers,
                    }) }
                  : choisi
              }
              origineImages={origineImages ?? undefined}
              pieces={pieces}
              boite={boiteDuMessage}
              expediteurs={expediteurs}
              retour={retour}
              prospect={prospect}
              propositions={propositions}
            />
          ) : (
            <AucunMessageChoisi />
          )}
        </main>
      </div>
    </div>
  );
}

/** Aucune boîte raccordée : on dit quoi faire, sans rien simuler. */
function AucuneBoite({ estDirigeant }: { estDirigeant: boolean }) {
  return (
    <div className="mx-auto max-w-2xl space-y-6 px-6 py-10">
      <Link
        href="/apps"
        className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted transition-colors hover:text-ink"
      >
        <ArrowLeft className="size-3.5" />
        Tous mes logiciels
      </Link>

      <div className="rounded-2xl border border-line bg-surface p-6">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-muted">
            <Mails className="size-4" />
          </span>
          <div className="space-y-3 text-sm leading-relaxed text-ink-muted">
            <p className="text-base font-semibold text-ink">Aucune boîte raccordée</p>
            <p>
              NØDE Mail relève les boîtes que vous lui confiez — la vôtre, celle
              du service commercial, celle de la comptabilité — et rattache
              chaque message au client ou au document qu&apos;il concerne.
            </p>
            <p>
              {estDirigeant
                ? "Raccordez une première adresse pour commencer."
                : "Votre direction n'a encore raccordé aucune adresse à votre nom."}
            </p>
            {estDirigeant ? (
              <Link
                href="/settings/messagerie"
                className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-surface-2"
              >
                <Settings2 className="size-3.5" />
                Raccorder une boîte
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Le serveur du client n'a pas répondu.
 *
 * ⚠️  On dit « indisponible », jamais « aucun message ». Affirmer qu'une boîte
 *     est vide alors qu'on n'a pas pu la lire ferait conclure à tort que
 *     personne n'a écrit.
 */
function ServeurInjoignable() {
  return (
    <div className="mx-auto max-w-2xl space-y-6 px-6 py-10">
      <Link
        href="/apps"
        className="inline-flex items-center gap-1.5 text-[13px] text-ink-muted transition-colors hover:text-ink"
      >
        <ArrowLeft className="size-3.5" />
        Tous mes logiciels
      </Link>
      <div className="rounded-2xl border border-line bg-surface p-6">
        <p className="text-base font-semibold text-ink">Serveur injoignable</p>
        <p className="mt-2 text-sm leading-relaxed text-ink-muted">
          Vos messages n&apos;ont pas pu être lus sur votre serveur. Vos boîtes
          restent configurées ; réessayez dans un instant.
        </p>
      </div>
    </div>
  );
}
