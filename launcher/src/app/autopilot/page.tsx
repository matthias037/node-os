"use client";

import { useEffect, useRef, useState } from "react";
import {
  Zap,
  Plus,
  Send,
  Square,
  Loader2,
  Lock,
  CalendarClock,
  MessageSquare,
  Repeat,
} from "lucide-react";
import { CreditsBlock } from "@/components/credits/credits-block";
import { TiroirMobile } from "@/components/ui/tiroir-mobile";
import { RetourAuHub } from "@/components/ui/retour-hub";
import { FormattedResponse } from "@/components/ui/reponse-formatee";
import { Sheet } from "@/components/ui/sheet";
import { FilAgent } from "@/components/ia/fil-agent";
import { useFilAgent } from "@/lib/atelier/use-fil-agent";
import { Constats } from "@/components/ia/constats";
import { useConstats } from "@/lib/veille/use-constats";
import { GarderAnalyse } from "@/components/autopilot/garder-analyse";

/**
 * L'atelier — la conversation où l'agent TRAVAILLE.
 *
 * ── Ce que cet écran doit rendre visible, et pourquoi ──────────────────────
 *
 * Un agent qui agit sur les vraies données de l'entreprise n'est acceptable que
 * s'il est LISIBLE. Chaque outil appelé apparaît, avec ce qu'il a fait, au
 * moment où il le fait. Une réponse qui tomberait d'un bloc après quinze
 * secondes de silence — même juste — laisserait la personne devant un système
 * qui a touché à ses données sans qu'elle sache lesquelles.
 *
 * ── Ce qui a quitté cette page (01/10/2026) ────────────────────────────────
 *
 * La lecture du flux, le réducteur des événements et l'affichage des étapes
 * vivaient ici. Les assistants de chaque logiciel passent désormais par la même
 * boucle : ils partagent `useFilAgent` et `FilAgent`, et cette page n'en garde
 * que ce qui lui est propre — sa colonne, ses exemples, la planification.
 */

const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

const EXEMPLES = [
  "Quelles factures sont impayées depuis plus de 30 jours ?",
  "Fais le point sur les affaires en cours et ce qui bloque.",
  "Crée une tâche de relance pour chaque devis sans réponse depuis 15 jours.",
];

export default function AtelierPage() {
  const agent = useFilAgent("atelier");
  const { blocs, travaille, attenteAccord, conversations, courante, peutPlanifier } = agent;
  const chargement = agent.etat === "chargement";
  const horsForfait = agent.etat === "hors_forfait";
  // La veille de TOUS les logiciels du forfait : l'atelier n'en a pas un seul.
  const { constats } = useConstats("atelier", agent.etat === "pret");

  const [consigne, setConsigne] = useState("");
  /** La consigne qu'on est en train de transformer en habitude. */
  const [aPlanifier, setAPlanifier] = useState<string | null>(null);
  const filRef = useRef<HTMLDivElement>(null);

  // Le fil suit le travail : sans cela, la trace défile hors de l'écran et on
  // perd exactement ce que cette page existe pour montrer.
  useEffect(() => {
    filRef.current?.scrollTo({ top: filRef.current.scrollHeight, behavior: "smooth" });
  }, [blocs]);

  async function envoyer() {
    const texte = consigne.trim();
    if (!texte || travaille) return;
    setConsigne("");
    await agent.envoyer(texte);
  }

  // La dernière consigne, à condition que l'agent ait répondu quelque chose
  // après elle : c'est ce qui distingue un travail abouti d'un échec.
  const derniereConsigne = (() => {
    const iMoi = blocs.map((b) => b.genre).lastIndexOf("moi");
    if (iMoi === -1) return null;
    const suite = blocs.slice(iMoi + 1);
    const aRepondu = suite.some((b) => b.genre === "agent");
    const enEchec = suite.some((b) => b.genre === "erreur");
    const bloc = blocs[iMoi];
    return aRepondu && !enEchec && bloc.genre === "moi" ? bloc.texte : null;
  })();

  // La réponse qui suit la dernière consigne : celle qu'on proposera de garder
  // comme document de suivi.
  const derniereReponse = (() => {
    const iMoi = blocs.map((b) => b.genre).lastIndexOf("moi");
    const reponses = blocs.slice(iMoi + 1).filter((b) => b.genre === "agent");
    const b = reponses.at(-1);
    return b && b.genre === "agent" ? b.texte : null;
  })();

  // ⚠️  Rendue UNE fois, montrée à deux endroits : dans le tiroir sous 1024 px,
  //     dans la colonne au-delà. Voir `components/ui/tiroir-mobile`.
  const lateral = (
    <div className="flex h-full flex-col p-4">
        {/* ── Le retour au hub, EN HAUT ────────────────────────────────────
            Il vivait en bas de cette colonne, en gris, sous les autres liens
            — c'est-à-dire présent et introuvable. Le même défaut avait déjà
            été signalé dans Sessions IA, et corrigé pour les sept modules qui
            partagent `RetourAuHub` ; l'atelier et la conversation étaient les
            deux écrans oubliés. Il visait aussi `/dashboard` là où tout le
            reste du produit ramène au hub des logiciels. */}
        <div className="-mx-1 mb-1">
          <RetourAuHub />
        </div>
        <div className="flex items-center gap-3 px-2 mb-5">
          <div className="p-2 rounded-2xl bg-amber-500 text-white shadow-xs">
            <Zap className="size-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-zinc-900">NØDE Autopilot</h1>
            <span className="text-[11px] text-amber-600 font-semibold bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
              Votre collègue
            </span>
          </div>
        </div>

        {!horsForfait && (
          <button
            type="button"
            onClick={agent.nouvelle}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs py-3 shadow-xs cursor-pointer mb-4"
          >
            <Plus className="size-4" />
            <span>Nouvelle conversation</span>
          </button>
        )}

        <div className="flex-1 overflow-y-auto -mx-1 px-1 space-y-1">
          {conversations.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => void agent.ouvrir(c.id)}
              className={`w-full text-left px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer ${
                c.id === courante
                  ? "bg-amber-50 border border-amber-200 text-amber-950 font-semibold"
                  : "text-zinc-600 hover:bg-zinc-100"
              }`}
            >
              <span className="flex items-center gap-1.5">
                <MessageSquare className="size-3.5 shrink-0" />
                <span className="truncate">{c.titre}</span>
                {c.enAttente && (
                  <span
                    className="size-1.5 rounded-full bg-amber-500 shrink-0"
                    title="Un geste attend votre accord"
                  />
                )}
              </span>
            </button>
          ))}
          {/* L'Atelier n'a pas d'épinglage : la règle s'y énonce sans échappatoire. */}
          {conversations.length > 0 && (
            <p className="px-3 pt-3 text-[11px] leading-relaxed text-zinc-400">
              Une conversation s&apos;efface seule 30 jours après son dernier message.
            </p>
          )}
        </div>

        <div className="space-y-3 pt-3">
          <a
            href="/autopilot/taches"
            data-visite="autopilot-automatique"
            className="flex items-center gap-2 text-xs font-semibold text-zinc-600 hover:text-zinc-900 p-2 rounded-xl hover:bg-zinc-100"
          >
            <CalendarClock className="size-4" />
            <span>Ce qui tourne tout seul</span>
          </a>
          <CreditsBlock />
        </div>
      </div>
  );

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden overscroll-none bg-[#f6f8fc] font-sans lg:flex-row">
      <TiroirMobile
        titre={<span className="truncate text-sm font-bold text-zinc-900">NØDE Autopilot</span>}
        className="border-zinc-200 bg-white/95 text-zinc-700"
      >
        {lateral}
      </TiroirMobile>
      <aside className="hidden w-72 shrink-0 border-r border-zinc-200 bg-white lg:flex lg:flex-col">{lateral}</aside>

      <main className="flex-1 flex flex-col overflow-hidden">
        {horsForfait ? (
          <div className="m-4 sm:m-8 bg-white border border-zinc-200 rounded-2xl p-8 max-w-xl space-y-3">
            <Lock className="size-6 text-amber-600" />
            <h3 className="text-base font-bold text-zinc-900">
              Autopilot n&apos;est pas compris dans votre forfait
            </h3>
            <p className="text-sm text-zinc-600 leading-relaxed">
              Autopilot est un collègue à qui vous parlez : il lit vos données, prépare le
              travail et l&apos;exécute avec vos droits. Disponible à partir du forfait Pro
              Business.
            </p>
            <a
              href="/settings/subscription"
              className="inline-block rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs px-4 py-2.5"
            >
              Voir les forfaits
            </a>
          </div>
        ) : (
          <>
            <div ref={filRef} className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
              <div className="max-w-3xl mx-auto space-y-4">
                {chargement && (
                  <div className="flex items-center gap-2 text-sm text-zinc-500">
                    <Loader2 className="size-4 animate-spin" /> Chargement…
                  </div>
                )}

                {agent.etat === "indisponible" && (
                  <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                    L&apos;atelier n&apos;a pas pu être chargé. Rechargez la page dans un instant.
                  </p>
                )}

                {!chargement && blocs.length === 0 && (
                  <div className="pt-10 space-y-5">
                    <div data-visite="autopilot-accueil" className="space-y-2">
                      <h2 className="text-xl font-bold text-zinc-900">
                        Dites-lui ce que vous voulez faire.
                      </h2>
                      <p className="text-sm text-zinc-600 leading-relaxed max-w-lg">
                        Il lit vos vraies données, enchaîne le travail et vous montre chaque
                        étape. Il agit <strong>avec vos droits</strong> : ce que vous ne voyez
                        pas, il ne le voit pas. Un envoi, un devis ou une facture vous seront
                        toujours soumis avant d&apos;être faits. Chaque étape de travail coûte
                        un crédit ; le total s&apos;affiche sous sa réponse.
                      </p>
                    </div>
                    <a
                      href="/autopilot/taches"
                      className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 transition-colors hover:border-amber-400"
                    >
                      <CalendarClock className="size-5 shrink-0 text-amber-600" />
                      <span>
                        <strong>Il peut aussi travailler seul.</strong> Trois routines prêtes : ce qui demande votre
                        attention chaque matin, les factures impayées, le bilan de votre semaine.
                      </span>
                    </a>
                    <Constats
                      constats={constats}
                      ton="atelier"
                      occupe={travaille}
                      onPreparer={(c) => void agent.envoyer(c)}
                    />
                    <div className="space-y-2">
                      {EXEMPLES.map((ex) => (
                        <button
                          key={ex}
                          type="button"
                          onClick={() => setConsigne(ex)}
                          className="block w-full text-left text-sm text-zinc-700 bg-white border border-zinc-200 rounded-xl px-4 py-3 hover:border-amber-400 cursor-pointer"
                        >
                          {ex}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <FilAgent
                  blocs={blocs}
                  ton="atelier"
                  occupe={travaille}
                  arretDemande={agent.arretDemande}
                  rendreTexte={(texte) => <FormattedResponse content={texte} />}
                  onTrancher={(accord, gestes) => void agent.trancher(accord, gestes)}
                  onRetoucher={agent.retoucher}
                  onSuite={(consigne) => void agent.envoyer(consigne)}
                />

                {!travaille && !attenteAccord && derniereConsigne && derniereReponse ? (
                  <GarderAnalyse consigne={derniereConsigne} texte={derniereReponse} />
                ) : null}

                {/* ── De la conversation à l'habitude ─────────────────────────
                    Proposé une fois le travail fini, et seulement s'il a
                    abouti : offrir de répéter un échange qui vient d'échouer
                    programmerait la panne toutes les semaines. */}
                {!travaille && !attenteAccord && derniereConsigne && (
                  <button
                    type="button"
                    onClick={() => setAPlanifier(derniereConsigne)}
                    className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-semibold text-zinc-600 hover:border-amber-400 hover:text-amber-700 cursor-pointer"
                  >
                    <Repeat className="size-3.5" />
                    {peutPlanifier
                      ? "Le refaire automatiquement, chaque semaine"
                      : "Le refaire automatiquement (réservé au dirigeant)"}
                  </button>
                )}
              </div>
            </div>

            <div className="border-t border-zinc-200 bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] sm:px-8 sm:py-4">
              <div data-visite="autopilot-consigne" className="max-w-3xl mx-auto flex items-end gap-2">
                <textarea
                  rows={1}
                  value={consigne}
                  onChange={(e) => setConsigne(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void envoyer();
                    }
                  }}
                  // Une carte attend : un message est une CORRECTION, qui la
                  // remplace par une nouvelle (sa demande du 17/10/2026).
                  placeholder={
                    attenteAccord
                      ? "Une correction ? Écrivez-la : une nouvelle carte suivra."
                      : "Ce que vous voulez faire…"
                  }
                  disabled={travaille}
                  className="flex-1 resize-none rounded-xl border border-zinc-200 px-4 py-3 text-sm text-zinc-900 focus:border-amber-400 focus:outline-none disabled:bg-zinc-50 disabled:text-zinc-400"
                />
                {/* Pendant le travail, l'envoi devient « Arrêter ». */}
                {travaille ? (
                  <button
                    type="button"
                    onClick={() => void agent.arreter()}
                    disabled={agent.arretDemande}
                    aria-label="Arrêter le travail en cours"
                    title={agent.arretDemande ? "Arrêt demandé : l'étape en cours se termine" : "Arrêter le travail en cours"}
                    className="rounded-xl border border-amber-300 bg-white hover:bg-amber-50 disabled:opacity-60 disabled:cursor-wait text-amber-900 p-3 cursor-pointer"
                  >
                    {agent.arretDemande ? <Loader2 className="size-4 animate-spin" /> : <Square className="size-4 fill-current" />}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void envoyer()}
                    disabled={!consigne.trim()}
                    aria-label="Envoyer"
                    className="rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed text-white p-3 cursor-pointer"
                  >
                    <Send className="size-4" />
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </main>

      <PanneauPlanification
        consigne={aPlanifier}
        monEmail={agent.email}
        peutPlanifier={peutPlanifier}
        onFermer={() => setAPlanifier(null)}
      />
    </div>
  );
}

/* ────────────────── De la conversation à l'habitude ────────────────── */

/**
 * Programmer une consigne déjà éprouvée.
 *
 * ── ⚠️  ON PLANIFIE LA CONSIGNE, PAS LA CONVERSATION ──────────────────────
 *
 * Le fil d'origine porte les résultats d'outils d'AUJOURD'HUI. Le rejouer
 * ferait relire au modèle les chiffres de cette semaine la semaine prochaine —
 * une réponse fausse que rien ne signalerait. Seule la phrase est reprise ; le
 * travail repart des données du jour.
 *
 * L'écran ne montre jamais de cron : trois choix, une heure, et c'est tout.
 */
function PanneauPlanification({
  consigne,
  monEmail,
  peutPlanifier,
  onFermer,
}: {
  consigne: string | null;
  monEmail: string;
  peutPlanifier: boolean;
  onFermer: () => void;
}) {
  const [frequence, setFrequence] = useState("hebdomadaire");
  const [jourSemaine, setJourSemaine] = useState(1);
  const [heure, setHeure] = useState("08:00");
  const [destinataires, setDestinataires] = useState("");
  const [objet, setObjet] = useState("");
  const [boites, setBoites] = useState<{ id: string; adresse: string; libelle: string }[]>([]);
  const [boite, setBoite] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const [fait, setFait] = useState(false);

  // ── Les adresses possibles, et celle qu'on propose ────────────────────────
  //
  // ⚠️  ELLES SE LISENT À L'OUVERTURE DU PANNEAU, pas au chargement de la page :
  //     ce panneau ne s'ouvre qu'une fois sur dix, et la liste dépend des droits
  //     de la personne. La charger d'avance ferait une requête pour rien à
  //     chaque visite de l'atelier.
  useEffect(() => {
    if (!consigne) return;
    let vivant = true;
    void (async () => {
      const r = await fetch("/api/autopilot/taches", { cache: "no-store" }).catch(() => null);
      if (!r || !r.ok || !vivant) return;
      const c = await r.json().catch(() => ({}));
      if (!vivant) return;
      const liste = (c.boites ?? []) as { id: string; adresse: string; libelle: string }[];
      setBoites(liste);
      // ⚠️  ON PROPOSE, ON N'IMPOSE PAS. Une seule boîte : elle est choisie et
      //     la question ne se pose pas. Plusieurs : on met en avant celle qui
      //     porte l'adresse la plus « professionnelle » — contact@, compta@ —
      //     et la personne peut en changer d'un clic. Choisir en silence ferait
      //     partir les relances depuis une adresse personnelle.
      if (liste.length === 1) {
        setBoite(liste[0].id);
      } else if (liste.length > 1) {
        const pro = liste.find((b) =>
          /^(contact|compta|comptabilite|facturation|admin|hello|bonjour)@/i.test(b.adresse),
        );
        setBoite((pro ?? liste[0]).id);
      }
    })();
    return () => {
      vivant = false;
    };
  }, [consigne]);

  // ── Réagir à l'ouverture du panneau, PENDANT le rendu ────────────────────
  //
  // L'adresse de la personne est préremplie : la lui faire retaper serait
  // gratuit. Et le panneau doit repartir propre à chaque ouverture — sans quoi
  // le refus de la fois précédente s'affiche au-dessus d'un formulaire vierge.
  //
  // ⚠️  C'ÉTAIT UN EFFET, ET C'EN EST UN MAUVAIS USAGE. Trois `setState`
  //     synchrones dans un effet : l'écran se peignait une première fois avec
  //     l'ancien état, puis une seconde avec le bon. React nomme ce motif
  //     « adjusting state when props change » et demande de le faire ICI, dans
  //     le rendu — c'est déjà ce que fait `ListeErp` au changement de ressource.
  const [consigneVue, setConsigneVue] = useState(consigne);
  if (consigne !== consigneVue) {
    setConsigneVue(consigne);
    if (consigne) {
      setDestinataires(monEmail);
      setRefus(null);
      setFait(false);
    }
  }

  async function programmer() {
    if (!consigne) return;
    setRefus(null);

    const [h, m] = heure.split(":").map((x) => Number.parseInt(x, 10));
    if (!Number.isFinite(h) || !Number.isFinite(m)) {
      setRefus("L'heure est illisible.");
      return;
    }
    const cron =
      frequence === "quotidien"
        ? `${m} ${h} * * *`
        : frequence === "jours_ouvres"
          ? `${m} ${h} * * 1-5`
          : `${m} ${h} * * ${jourSemaine}`;

    setEnvoi(true);
    try {
      const r = await fetch("/api/autopilot/taches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nom: consigne.slice(0, 100),
          action: "executer_consigne",
          parametres: {
            consigne,
            destinataires,
            ...(objet.trim() ? { objet: objet.trim() } : {}),
            ...(boite ? { boite } : {}),
          },
          cron,
          fuseau: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Paris",
        }),
      });
      const c = await r.json().catch(() => ({}));
      if (!r.ok) {
        setRefus(c?.error ?? "L'automatisation n'a pas pu être enregistrée.");
        return;
      }
      setFait(true);
    } catch {
      setRefus("L'automatisation n'a pas pu être enregistrée.");
    } finally {
      setEnvoi(false);
    }
  }

  const champ =
    "w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm text-zinc-900 focus:border-amber-400 focus:outline-none";

  return (
    <Sheet open={Boolean(consigne)} onClose={onFermer} title="Le refaire automatiquement">
      <div className="space-y-5 text-sm">
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3">
          <p className="text-[10px] uppercase tracking-wider font-bold text-zinc-500 mb-1">
            Ce qu&apos;il refera
          </p>
          <p className="text-sm text-zinc-900">{consigne}</p>
        </div>

        {!peutPlanifier ? (
          <p className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3 text-xs leading-relaxed">
            Programmer un travail engage les crédits de l&apos;entreprise :
            c&apos;est réservé au dirigeant. Transmettez-lui cette demande, il
            pourra la programmer en un geste.
          </p>
        ) : fait ? (
          <p className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl p-3 text-sm">
            C&apos;est programmé. Vous le retrouverez dans « Ce qui tourne tout
            seul », où vous pourrez le mettre en pause ou l&apos;arrêter.
          </p>
        ) : (
          <>
            <div className="space-y-1.5">
              <span className="font-semibold text-zinc-700">Quand ?</span>
              <div className="flex flex-wrap gap-2">
                <select
                  value={frequence}
                  onChange={(e) => setFrequence(e.target.value)}
                  className={`${champ} flex-1 min-w-40`}
                >
                  <option value="hebdomadaire">Une fois par semaine</option>
                  <option value="quotidien">Tous les jours</option>
                  <option value="jours_ouvres">Du lundi au vendredi</option>
                </select>
                {frequence === "hebdomadaire" && (
                  <select
                    value={jourSemaine}
                    onChange={(e) => setJourSemaine(Number(e.target.value))}
                    className={`${champ} flex-1 min-w-32`}
                  >
                    {JOURS.map((j, i) => (
                      <option key={j} value={i}>
                        Le {j}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  type="time"
                  value={heure}
                  onChange={(e) => setHeure(e.target.value)}
                  className={`${champ} w-32`}
                />
              </div>
            </div>

            <label className="block space-y-1.5">
              <span className="font-semibold text-zinc-700">À qui envoyer le résultat</span>
              <input
                value={destinataires}
                onChange={(e) => setDestinataires(e.target.value)}
                placeholder="vous@entreprise.fr"
                className={champ}
              />
              <span className="text-xs text-zinc-500">
                Plusieurs adresses séparées par des virgules.
              </span>
            </label>

            {/* ── Depuis quelle adresse ────────────────────────────────────
                ⚠️  Le message part de la messagerie DE L'ENTREPRISE, jamais de
                    celle de NØDE OS : une relance expédiée depuis notre domaine
                    se répond à personne et part en indésirable. */}
            {boites.length === 0 ? (
              <p className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3 text-xs leading-relaxed">
                Aucune messagerie n&apos;est raccordée. Le résultat ne peut pas partir
                de votre adresse tant qu&apos;il n&apos;y en a pas — raccordez-en une
                dans Réglages → Messagerie.
              </p>
            ) : (
              <label className="block space-y-1.5">
                <span className="font-semibold text-zinc-700">Envoyer depuis</span>
                <select
                  value={boite}
                  onChange={(e) => setBoite(e.target.value)}
                  className={champ}
                >
                  {boites.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.adresse} — {b.libelle}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-zinc-500">
                  {boites.length > 1
                    ? "Nous avons proposé la plus adaptée. Changez-en si ce n'est pas la bonne."
                    : "Votre seule adresse d'envoi."}
                </span>
              </label>
            )}

            <label className="block space-y-1.5">
              <span className="font-semibold text-zinc-700">Objet du message</span>
              <input
                value={objet}
                onChange={(e) => setObjet(e.target.value)}
                placeholder={`Suivi automatique — ${(consigne ?? "").slice(0, 40)}`}
                className={champ}
              />
              <span className="text-xs text-zinc-500">
                Laissé vide, il reprend le début de la consigne.
              </span>
            </label>

            <p className="text-xs text-zinc-500 leading-relaxed">
              Le travail repartira des données du jour, avec vos droits. Un geste
              qui demande un accord — un envoi à un client, un devis — ne sera pas
              fait : il vous le dira dans le message.
            </p>

            {refus && (
              <p className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3 text-xs">
                {refus}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onFermer}
                className="rounded-xl px-4 py-2.5 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={envoi || !destinataires.trim() || boites.length === 0}
                onClick={() => void programmer()}
                className="rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs px-4 py-2.5 cursor-pointer flex items-center gap-2"
              >
                {envoi && <Loader2 className="size-3.5 animate-spin" />}
                Programmer
              </button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}
