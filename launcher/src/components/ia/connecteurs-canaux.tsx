"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  KeyRound,
  MessageCircle,
  MessagesSquare,
  Pencil,
  Plus,
  Power,
  Send,
  Smartphone,
  Trash2,
  Users,
  Webhook,
  type LucideIcon,
} from "lucide-react";

import { Button } from "@/components/erp/button";
import { Section } from "@/components/erp/section";
import { SlackIcon, WhatsAppIcon } from "@/components/ia/connector-brand-icons";
import {
  CLASSE_CHAMP,
  CLASSE_LIEN_BOUTON,
  CarteACocher,
  ChampACopier,
  DEGRADES,
  Message,
  Pastille,
  QuestionEnPlace,
  Repli,
  TuileDegrade,
  type Retour,
} from "@/components/ia/connecteurs-kit";
import {
  EN_TETES_WEBHOOK,
  GENRES_CANAL,
  MAX_CANAUX,
  genreDeCanal,
  type DefinitionEvenement,
  type DefinitionGenre,
  type EvenementId,
  type GenreCanal,
} from "@/config/connecteurs";
import { errorMessage, toApiError } from "@/lib/api-errors";
import { quand } from "@/lib/connecteurs/affichage";
import type { Canal } from "@/lib/connecteurs/depot";
import { envoiSuspendu, type TonDeBranchement } from "@/lib/connecteurs/vue-densemble";
import type { EtatWhatsApp } from "@/lib/connecteurs/whatsapp/service";

/**
 * Les canaux de l'entreprise : les salons de l'équipe (Teams, Slack, Discord,
 * Google Chat) et les automatisations (Zapier, Make, n8n).
 *
 * ════════════════════════════════════════════════════════════════════════════
 * LES RÈGLES DE CES PANNEAUX — LA REFONTE DE L'ÉCRAN NE LES A PAS TOUCHÉES
 * ════════════════════════════════════════════════════════════════════════════
 *
 *   • un canal n'apparaît dans la liste que s'il a REÇU un message — la
 *     création envoie un essai, et n'enregistre rien s'il est refusé ;
 *   • chaque canal porte sa dernière réponse, datée, dans les mots du service ;
 *   • pour les services qui acceptent un envoi sans dire s'ils l'ont publié
 *     (Teams), c'est la personne qui confirme avoir vu arriver le message ;
 *   • un TÉLÉPHONE (WhatsApp) ne se branche pas en collant une adresse : le
 *     Dirigeant crée une invitation, et c'est la personne qui s'inscrit, depuis
 *     son téléphone. Aucun champ de cet écran ne reçoit un numéro.
 *
 * Ce qui a changé le 07/10/2026 est la forme : un service se choisit par sa
 * tuile, les événements se touchent comme des cartes, et chaque canal dit son
 * état par une pastille de couleur. Les appels, eux, sont les mêmes.
 *
 * Les canaux sont à l'entreprise : seul le Dirigeant les voit et les règle. Ce
 * composant n'en est que l'affichage — les routes refont le contrôle.
 */

/**
 * « Le message est-il arrivé ? » — pour les services qui acceptent un envoi
 * sans dire s'ils l'ont publié (Teams).
 *
 * ⚠️  Le « oui » n'est pas une formalité à passer : c'est la SEULE preuve que le
 *     canal fonctionne, et c'est la personne qui la détient. D'où un « non »
 *     aussi visible que le « oui », et qui dit quoi vérifier.
 */
function Confirmation({
  nom,
  detail,
  occupe,
  surOui,
  surNon,
}: {
  nom: string;
  detail: string;
  occupe: boolean;
  surOui: () => void;
  surNon: () => void;
}) {
  return (
    <div role="group" aria-label="Confirmation de l'essai" className="animate-rise space-y-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-4">
      <p className="text-sm font-semibold text-ink">{`Regardez votre canal ${nom} : le message d'essai y est-il ?`}</p>
      <p className="text-[13px] leading-relaxed text-ink-muted">
        {`${detail} Il peut mettre jusqu'à une minute à apparaître. Rien n'est enregistré tant que vous n'avez pas répondu.`}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" icon={Check} disabled={occupe} onClick={surOui}>
          {occupe ? "Enregistrement…" : "Oui, il est arrivé"}
        </Button>
        <Button variant="ghost" disabled={occupe} onClick={surNon}>
          {"Non, rien n'est arrivé"}
        </Button>
      </div>
    </div>
  );
}

/** Ce qu'on dit à qui répond « non » : les trois causes relevées, dans l'ordre où elles se rencontrent. */
const SI_RIEN_N_ARRIVE =
  "Rien n'a été enregistré. Dans Teams, vérifiez que le flux a bien été créé avec le modèle « Send webhook alerts to a channel », qu'il est activé, et que le canal choisi est le bon ; puis renvoyez l'essai.";

/**
 * La tuile d'un service : sa couleur de marque, pour qu'on le reconnaisse avant
 * de lire son nom. Les teintes sont celles des marques — les seules valeurs
 * écrites en dur de l'écran, comme le sont déjà leurs logos.
 */
const MARQUES: Record<GenreCanal, { fond: string; icone: LucideIcon | null }> = {
  slack: { fond: "border border-line bg-surface", icone: null },
  teams: { fond: "bg-[#5059C9] text-white", icone: Users },
  discord: { fond: "bg-[#5865F2] text-white", icone: MessagesSquare },
  google_chat: { fond: "bg-[#00AC47] text-white", icone: MessageCircle },
  // Son logo porte déjà sa couleur : il se pose sur une tuile claire, comme celui de Slack.
  whatsapp: { fond: "border border-line bg-surface", icone: null },
  webhook: { fond: `${DEGRADES.automatisations} text-white`, icone: Webhook },
};

export function TuileGenre({ genre, taille = "size-10" }: { genre: GenreCanal; taille?: string }) {
  const { fond, icone: Icone } = MARQUES[genre];
  return (
    <span aria-hidden="true" className={`grid ${taille} shrink-0 place-items-center rounded-xl ${fond}`}>
      {Icone ? <Icone className="size-[18px]" /> : genre === "whatsapp" ? <WhatsAppIcon className="size-6" /> : <SlackIcon className="size-[18px]" />}
    </span>
  );
}

/** L'état d'un canal, en un mot. Le même vocabulaire que les tuiles du haut de l'écran. */
function etatDuCanal(canal: Canal): { ton: TonDeBranchement; libelle: string } {
  if (canal.actif) {
    if (canal.echecsDeSuite > 0) return { ton: "attention", libelle: "Dernier envoi refusé" };
    // Ni un refus du téléphone, ni un succès : c'est notre compte chez Meta qui n'a pas pu envoyer.
    if (envoiSuspendu(canal)) return { ton: "attention", libelle: "Envoi suspendu" };
    return { ton: "ok", libelle: "En service" };
  }
  return canal.coupeMotif ? { ton: "attention", libelle: "Coupé d'office" } : { ton: "neutre", libelle: "Coupé" };
}

function CartesEvenements({
  evenements,
  cochees,
  surChangement,
  inactif,
  titreAuDessus = false,
}: {
  evenements: readonly DefinitionEvenement[];
  cochees: ReadonlySet<EvenementId>;
  surChangement: (apres: Set<EvenementId>) => void;
  inactif?: boolean;
  /** Un intertitre dit déjà de quoi il s'agit : la légende reste, pour les lecteurs d'écran seulement. */
  titreAuDessus?: boolean;
}) {
  return (
    <fieldset disabled={inactif} className="min-w-0">
      <legend className={titreAuDessus ? "sr-only" : "mb-2.5 text-[13px] font-semibold text-ink"}>Prévenir quand</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {evenements.map((e) => (
          <CarteACocher
            key={e.id}
            titre={e.libelle}
            detail={e.detail}
            coche={cochees.has(e.id)}
            inactif={inactif}
            surChangement={(coche) => {
              const apres = new Set(cochees);
              if (coche) apres.add(e.id);
              else apres.delete(e.id);
              surChangement(apres);
            }}
          />
        ))}
      </div>
    </fieldset>
  );
}

function LigneCanal({
  canal,
  evenements,
  surMaj,
  surSuppression,
}: {
  canal: Canal;
  evenements: readonly DefinitionEvenement[];
  surMaj: (c: Canal) => void;
  surSuppression: (id: string) => void;
}) {
  const [occupe, setOccupe] = useState<string | null>(null);
  const [retour, setRetour] = useState<Retour>();
  const [edition, setEdition] = useState<{ libelle: string; evenements: Set<EvenementId> } | null>(null);
  const [cle, setCle] = useState<string | null>(null);
  const [suppression, setSuppression] = useState(false);
  // L'essai de rallumage a été accepté : reste à savoir s'il est arrivé.
  const [aConfirmer, setAConfirmer] = useState<{ preuve: string; detail: string } | null>(null);

  const definition = genreDeCanal(canal.genre);
  const libelles = canal.evenements.map((id) => evenements.find((e) => e.id === id)?.libelle ?? id);
  const etat = etatDuCanal(canal);
  // Un téléphone : il s'est inscrit lui-même, et lui seul peut se réinscrire.
  const telephone = definition?.parInvitation === true;

  const appeler = async (nom: string, url: string, init: RequestInit, dit?: (corps: Record<string, unknown>) => string | undefined) => {
    setOccupe(nom);
    setRetour(undefined);
    try {
      const res = await fetch(url, init);
      if (!res.ok) throw await toApiError(res);
      const corps = (await res.json()) as Record<string, unknown>;
      if (corps.canal) surMaj(corps.canal as Canal);
      if (corps.aConfirmer === true && typeof corps.preuve === "string") {
        // Ni réussite ni échec : la question est posée à la personne.
        setAConfirmer({ preuve: corps.preuve, detail: String(corps.message ?? "") });
        return corps;
      }
      const texte = dit?.(corps);
      if (texte) setRetour({ ton: corps.ok === false ? "erreur" : "ok", texte });
      return corps;
    } catch (err) {
      setRetour({ ton: "erreur", texte: errorMessage(err) });
      return null;
    } finally {
      setOccupe(null);
    }
  };

  const json = (corps: unknown): RequestInit => ({
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corps),
  });
  const base = `/api/connecteurs/canaux/${canal.id}`;
  const dernier = quand(canal.dernierEnvoiLe);

  return (
    <li className="animate-rise space-y-3 px-5 py-4">
      <div className="flex items-start gap-3">
        <TuileGenre genre={canal.genre} />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="text-sm font-semibold text-ink">{canal.libelle}</p>
            <Pastille ton={etat.ton}>{etat.libelle}</Pastille>
          </div>
          <p className="truncate text-xs text-ink-faint">
            {definition?.famille === "discussion" ? `${definition.nom} · ` : ""}
            <span className="font-mono">{canal.apercu}</span>
          </p>
          {libelles.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5" aria-label="Prévenu pour">
              {libelles.map((l) => (
                <li key={l} className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                  {l}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-ink-muted">Aucun événement choisi.</p>
          )}
          {/* La dernière réponse du service, datée et dans ses mots — c'est ce
              qui remplace le « Branché » d'autrefois, qui ne prouvait rien. */}
          {canal.coupeMotif ? (
            <p className="flex items-start gap-1.5 text-[13px] leading-relaxed text-[var(--color-warn)]">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              {/* Un téléphone coupé d'office ne se « corrige » nulle part : son motif dit déjà quoi faire. */}
              <span>
                {!telephone
                  ? `${canal.coupeMotif} Corrigez chez le fournisseur puis rallumez le canal, ou supprimez-le.`
                  : canal.coupeMotif.includes("nouvelle invitation")
                    ? canal.coupeMotif
                    : `${canal.coupeMotif} Pour prévenir de nouveau cette personne, créez une nouvelle invitation.`}
              </span>
            </p>
          ) : dernier ? (
            <p className="text-[13px] leading-relaxed text-ink-muted">{`Dernier envoi ${dernier} : ${canal.dernierDetail ?? "sans réponse lisible"}`}</p>
          ) : null}
        </div>
      </div>

      <Message retour={retour} />

      {aConfirmer ? (
        <Confirmation
          nom={definition?.nom ?? "de discussion"}
          detail={aConfirmer.detail}
          occupe={occupe !== null}
          surOui={async () => {
            const r = await appeler("bascule", base, json({ actif: true, preuve: aConfirmer.preuve }), () => "Le canal est rallumé.");
            if (r) setAConfirmer(null);
          }}
          surNon={() => {
            setAConfirmer(null);
            setRetour({ ton: "erreur", texte: SI_RIEN_N_ARRIVE.replace("Rien n'a été enregistré", "Le canal reste coupé") });
          }}
        />
      ) : null}

      {cle ? (
        <div className="animate-rise space-y-1.5 rounded-xl border border-line bg-surface-2 px-4 py-3">
          <p className="text-[13px] font-medium text-ink">Clé de signature</p>
          <ChampACopier valeur={cle} libelle="Clé de signature de ce canal" />
          <p className="text-[12px] leading-relaxed text-ink-muted">
            {"Chaque envoi porte l'en-tête "}
            <code className="font-mono">{EN_TETES_WEBHOOK.signature}</code>
            {" : l'empreinte HMAC-SHA256 du corps reçu, calculée avec cette clé et précédée de « sha256= ». Votre outil peut la recalculer pour vérifier que l'envoi vient bien de NØDE OS."}
          </p>
        </div>
      ) : null}

      {suppression ? (
        <QuestionEnPlace
          question={`Supprimer « ${canal.libelle} » ?`}
          precision="Plus rien ne lui sera envoyé."
          libelleOui="Oui, supprimer"
          danger
          occupe={occupe !== null}
          surNon={() => setSuppression(false)}
          surOui={async () => {
            const r = await appeler("supprimer", base, { method: "DELETE" });
            if (r) surSuppression(canal.id);
            else setSuppression(false);
          }}
        />
      ) : edition ? (
        <div className="animate-rise space-y-4 rounded-xl border border-line bg-surface-2 px-4 py-4">
          <label className="block space-y-1.5">
            <span className="text-[13px] font-semibold text-ink">Nom du canal</span>
            <input
              value={edition.libelle}
              maxLength={80}
              onChange={(e) => setEdition({ ...edition, libelle: e.target.value })}
              className={CLASSE_CHAMP}
            />
          </label>
          <CartesEvenements
            evenements={evenements}
            cochees={edition.evenements}
            surChangement={(apres) => setEdition({ ...edition, evenements: apres })}
            inactif={occupe !== null}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              disabled={occupe !== null}
              onClick={async () => {
                const r = await appeler("modifier", base, json({ libelle: edition.libelle, evenements: [...edition.evenements] }));
                if (r) setEdition(null);
              }}
            >
              {occupe === "modifier" ? "Enregistrement…" : "Enregistrer"}
            </Button>
            <Button variant="ghost" disabled={occupe !== null} onClick={() => setEdition(null)}>
              Annuler
            </Button>
          </div>
        </div>
      ) : aConfirmer ? null : (
        <div className="flex flex-wrap gap-1.5">
          {/* ⚠️  Un téléphone coupé ne reçoit plus rien, pas même un essai : la
              personne a peut-être répondu « STOP ». La route le refuse aussi. */}
          {telephone && !canal.actif ? null : (
            <Button
              icon={Send}
              disabled={occupe !== null}
              onClick={() => void appeler("essai", `${base}/essai`, { method: "POST" }, (c) => String(c.message ?? ""))}
            >
              {occupe === "essai" ? "Envoi…" : "Envoyer un essai"}
            </Button>
          )}
          <Button
            variant="ghost"
            icon={Pencil}
            disabled={occupe !== null}
            onClick={() => setEdition({ libelle: canal.libelle, evenements: new Set(canal.evenements) })}
          >
            Modifier
          </Button>
          {canal.genre === "webhook" && !cle ? (
            <Button
              variant="ghost"
              icon={KeyRound}
              disabled={occupe !== null}
              onClick={async () => {
                const r = await appeler("cle", base, { method: "GET" });
                if (r && typeof r.cle === "string") setCle(r.cle);
              }}
            >
              Clé de signature
            </Button>
          ) : null}
          {/* Un téléphone coupé D'OFFICE ne se rallume pas d'ici : il lui faut une nouvelle invitation. */}
          {telephone && !canal.actif && canal.coupeMotif ? null : (
            <Button
              variant="ghost"
              icon={Power}
              disabled={occupe !== null}
              onClick={() =>
                void appeler(
                  "bascule",
                  base,
                  json({ actif: !canal.actif }),
                  // Rallumer un salon envoie d'abord un essai : la réponse du service est rendue telle quelle.
                  () => (canal.actif ? "Canal coupé : plus rien ne lui est envoyé." : telephone ? "Le canal est rallumé." : "L'essai a été reçu : le canal est rallumé."),
                )
              }
            >
              {occupe === "bascule" ? "…" : canal.actif ? "Couper" : "Rallumer"}
            </Button>
          )}
          <Button variant="ghost" icon={Trash2} disabled={occupe !== null} onClick={() => setSuppression(true)}>
            Supprimer
          </Button>
        </div>
      )}
    </li>
  );
}

/** L'intertitre d'un temps du formulaire : son numéro dans un rond, parce que l'ordre compte. */
function Temps({ numero, titre }: { numero: number; titre: string }) {
  return (
    <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-ink text-[11px] font-semibold tabular-nums text-white">{numero}</span>
      {titre}
    </p>
  );
}

function FormulaireCanal({
  genres,
  evenements,
  surCreation,
  surAnnulation,
}: {
  genres: readonly DefinitionGenre[];
  evenements: readonly DefinitionEvenement[];
  surCreation: (canal: Canal, cle: string | null, message: string) => void;
  surAnnulation: () => void;
}) {
  const [genre, setGenre] = useState<GenreCanal>(genres[0].genre);
  const [libelle, setLibelle] = useState("");
  const [adresse, setAdresse] = useState("");
  const [choisis, setChoisis] = useState<Set<EvenementId>>(new Set());
  const [envoi, setEnvoi] = useState(false);
  const [retour, setRetour] = useState<Retour>();
  // L'essai a été accepté par un service qui ne dit pas s'il l'a publié.
  const [aConfirmer, setAConfirmer] = useState<{ preuve: string; detail: string } | null>(null);
  // Une invitation WhatsApp attend sa réponse : on ne change pas de service en route.
  const [invitationEnCours, setInvitationEnCours] = useState(false);

  const definition = genres.find((g) => g.genre === genre) ?? genres[0];
  const plusieurs = genres.length > 1;

  /** @param preuve Présente au second temps : la personne a vu le message arriver. */
  const creer = async (preuve?: string) => {
    setEnvoi(true);
    setRetour(undefined);
    try {
      const res = await fetch("/api/connecteurs/canaux", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ genre, libelle, adresse, evenements: [...choisis], ...(preuve ? { preuve } : {}) }),
      });
      if (!res.ok) throw await toApiError(res);
      const corps = (await res.json()) as {
        canal?: Canal;
        cle?: string | null;
        message: string;
        aConfirmer?: boolean;
        preuve?: string;
      };
      if (corps.aConfirmer && corps.preuve) {
        setAConfirmer({ preuve: corps.preuve, detail: corps.message });
        return;
      }
      if (!corps.canal) throw new Error("Réponse inattendue du serveur : rien n'a été enregistré.");
      setAConfirmer(null);
      surCreation(corps.canal, corps.cle ?? null, corps.message);
    } catch (err) {
      // Une preuve périmée ou une adresse changée : on repart de l'essai.
      setAConfirmer(null);
      setRetour({ ton: "erreur", texte: errorMessage(err) });
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className="animate-rise space-y-5 border-t border-line px-5 py-5">
      {plusieurs ? (
        <div className="space-y-2.5">
          <Temps numero={1} titre="Votre service" />
          <div className={`grid grid-cols-2 gap-2 ${genres.length > 4 ? "sm:grid-cols-5" : "sm:grid-cols-4"}`} role="radiogroup" aria-label="Service">
            {genres.map((g) => (
              <button
                key={g.genre}
                type="button"
                role="radio"
                aria-checked={g.genre === genre}
                disabled={aConfirmer !== null || invitationEnCours}
                onClick={() => {
                  setGenre(g.genre);
                  setRetour(undefined);
                }}
                className={`flex flex-col items-center gap-2 rounded-xl border px-3 py-3 text-center text-[13px] font-medium transition-[border-color,background-color,transform] duration-150 disabled:cursor-not-allowed disabled:opacity-60 ${
                  g.genre === genre
                    ? "border-[var(--color-accent)] bg-accent-soft/60 text-ink"
                    : "border-line bg-surface text-ink-muted hover:-translate-y-0.5 hover:border-line-strong hover:text-ink"
                }`}
              >
                <TuileGenre genre={g.genre} />
                {g.nom}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {definition.parInvitation ? (
        <InvitationWhatsApp
          definition={definition}
          premier={plusieurs ? 2 : 1}
          evenements={evenements}
          surEnCours={setInvitationEnCours}
          surCreation={(canal, message) => surCreation(canal, null, message)}
          surAnnulation={surAnnulation}
        />
      ) : (
        <>
          <div className="space-y-2.5">
            <Temps numero={plusieurs ? 2 : 1} titre={definition.famille === "discussion" ? "L'adresse de votre salon" : "L'adresse de votre outil"} />
            <div className="space-y-2 rounded-xl bg-surface-2 px-4 py-3">
              <p className="text-[13px] font-medium text-ink">{"Où la trouver"}</p>
              <ol className="list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-ink-muted">
                {definition.obtenir.map((etape) => (
                  <li key={etape}>{etape}</li>
                ))}
              </ol>
              {definition.reserve ? <p className="text-[13px] leading-relaxed text-[var(--color-warn)]">{definition.reserve}</p> : null}
              <a
                href={definition.aide}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[13px] text-ink-muted underline decoration-line underline-offset-2 hover:text-ink"
              >
                {"La page d'aide du fournisseur"}
                <ArrowUpRight className="size-3.5" />
              </a>
            </div>

            <label className="block space-y-1.5">
              <span className="text-[13px] font-medium text-ink">Adresse du webhook</span>
              <input
                type="url"
                value={adresse}
                autoComplete="off"
                spellCheck={false}
                placeholder={definition.exemple}
                // ⚠️  Figée pendant la confirmation : la preuve vaut pour CETTE adresse.
                readOnly={aConfirmer !== null}
                onChange={(e) => setAdresse(e.target.value)}
                className={`${CLASSE_CHAMP} font-mono text-[13px]`}
              />
              <span className="block text-[12px] leading-relaxed text-ink-faint">
                {"Elle est chiffrée dès l'enregistrement et ne sera plus jamais affichée en entier."}
              </span>
            </label>

            <label className="block space-y-1.5">
              <span className="text-[13px] font-medium text-ink">Nom du canal</span>
              <input
                value={libelle}
                maxLength={80}
                placeholder={definition.famille === "discussion" ? "#ventes" : "Tableur des commandes"}
                onChange={(e) => setLibelle(e.target.value)}
                className={CLASSE_CHAMP}
              />
            </label>
          </div>

          <div className="space-y-2.5">
            <Temps numero={plusieurs ? 3 : 2} titre="Quand vous prévenir" />
            <CartesEvenements evenements={evenements} cochees={choisis} surChangement={setChoisis} inactif={envoi || aConfirmer !== null} titreAuDessus />
          </div>

          <Message retour={retour} />

          {aConfirmer ? (
            <Confirmation
              nom={definition.nom}
              detail={aConfirmer.detail}
              occupe={envoi}
              surOui={() => void creer(aConfirmer.preuve)}
              surNon={() => {
                setAConfirmer(null);
                setRetour({ ton: "erreur", texte: SI_RIEN_N_ARRIVE });
              }}
            />
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary" icon={Send} disabled={envoi || !adresse.trim() || choisis.size === 0} onClick={() => void creer()}>
                  {envoi ? "Envoi de l'essai…" : definition.confirmation ? "Envoyer l'essai" : "Envoyer l'essai et enregistrer"}
                </Button>
                <Button variant="ghost" disabled={envoi} onClick={surAnnulation}>
                  Annuler
                </Button>
              </div>
              <p className="text-[13px] leading-relaxed text-ink-muted">
                {definition.confirmation
                  ? "Un message d'essai part d'abord dans le canal, puis nous vous demandons s'il est arrivé : rien n'est enregistré avant votre réponse."
                  : definition.famille === "discussion"
                    ? "Un message d'essai part d'abord dans le salon. S'il n'arrive pas, rien n'est enregistré et la raison s'affiche ici."
                    : "Un exemple complet part d'abord vers votre outil, marqué « essai » : il y apprend la forme des données. S'il est refusé, rien n'est enregistré."}
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Ce que rend la création d'une invitation : de quoi la montrer, une seule fois. */
export interface InvitationOuverte {
  id: string;
  code: string;
  lien: string | null;
  numero: string;
  libelle: string;
}

/** L'écran demande où en est l'invitation toutes les quatre secondes : le temps d'un geste sur un téléphone. */
const RELANCE_MS = 4000;

/**
 * Brancher un téléphone : deux temps, et le second ne se passe pas ici.
 *
 *   1. le Dirigeant dit QUI prévenir et DE QUOI, et crée l'invitation ;
 *   2. la personne ouvre le lien sur son téléphone : WhatsApp s'ouvre sur un
 *      message tout prêt, qu'elle envoie. À cet instant — et pas avant — le
 *      canal existe, et cet écran l'apprend en reposant la question.
 *
 * ⚠️  Aucun champ ne reçoit un numéro de téléphone. C'est WhatsApp qui nous le
 *     donne, quand la personne nous écrit : c'est son accord, et la preuve que
 *     le numéro est le sien.
 */
export function InvitationWhatsApp({
  definition,
  premier,
  evenements,
  surEnCours,
  surCreation,
  surAnnulation,
  temoin,
}: {
  definition: DefinitionGenre;
  /** Le numéro du premier temps de ce bloc : le choix du service le précède, ou non. */
  premier: number;
  evenements: readonly DefinitionEvenement[];
  surEnCours: (enCours: boolean) => void;
  surCreation: (canal: Canal, message: string) => void;
  surAnnulation: () => void;
  /** Pour la planche de charte : montre l'attente d'une invitation, sans rien demander au serveur. */
  temoin?: InvitationOuverte;
}) {
  const [libelle, setLibelle] = useState("");
  const [choisis, setChoisis] = useState<Set<EvenementId>>(new Set());
  const [envoi, setEnvoi] = useState(false);
  const [retour, setRetour] = useState<Retour>();
  const [invitation, setInvitation] = useState<InvitationOuverte | null>(temoin ?? null);
  // Ce que la dernière relance a appris : rien encore, une tentative refusée, ou l'échéance passée.
  const [suivi, setSuivi] = useState<{ detail: string | null; echue: boolean }>({ detail: null, echue: false });

  // Sur la planche de charte, personne ne s'inscrira : l'écran ne repose pas la question.
  const identifiant = temoin ? null : (invitation?.id ?? null);
  const nom = invitation?.libelle ?? "";

  useEffect(() => {
    if (!identifiant) return;
    let vivant = true;
    const relance = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/connecteurs/whatsapp/invitations/${identifiant}`);
        if (!vivant || !res.ok) return;
        const corps = (await res.json()) as { etat: "attente" | "acceptee" | "expiree"; canal?: Canal | null; detail?: string | null };
        if (!vivant) return;
        if (corps.etat === "acceptee" && corps.canal) {
          window.clearInterval(relance);
          surEnCours(false);
          surCreation(corps.canal, `C'est branché : ${nom} a confirmé depuis son téléphone.`);
        } else if (corps.etat === "expiree") {
          window.clearInterval(relance);
          surEnCours(false);
          setSuivi({ detail: corps.detail ?? null, echue: true });
        } else {
          setSuivi({ detail: corps.detail ?? null, echue: false });
        }
      } catch {
        // Une relance perdue (réseau, veille) : la suivante reposera la question.
      }
    }, RELANCE_MS);
    return () => {
      vivant = false;
      window.clearInterval(relance);
    };
    // `surCreation` et `surEnCours` sont recréées à chaque rendu du parent : seule l'invitation relance l'effet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identifiant]);

  const inviter = async () => {
    setEnvoi(true);
    setRetour(undefined);
    try {
      const res = await fetch("/api/connecteurs/whatsapp/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ libelle, evenements: [...choisis] }),
      });
      if (!res.ok) throw await toApiError(res);
      const corps = (await res.json()) as { invitation: { id: string; libelle: string }; code: string; lien: string | null; numero: string };
      setSuivi({ detail: null, echue: false });
      setInvitation({ id: corps.invitation.id, code: corps.code, lien: corps.lien, numero: corps.numero, libelle: corps.invitation.libelle });
      surEnCours(true);
    } catch (err) {
      setRetour({ ton: "erreur", texte: errorMessage(err) });
    } finally {
      setEnvoi(false);
    }
  };

  const retirer = () => {
    if (invitation) void fetch(`/api/connecteurs/whatsapp/invitations/${invitation.id}`, { method: "DELETE" }).catch(() => undefined);
    setInvitation(null);
    surEnCours(false);
  };

  if (invitation) {
    return (
      <div role="group" aria-label="Invitation WhatsApp" className="animate-rise space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-4">
        <p className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Smartphone className={`size-4 shrink-0 text-emerald-700 ${suivi.echue ? "" : "animate-pulse"}`} />
          {suivi.echue ? "L'invitation a expiré sans réponse" : `En attente du téléphone de ${invitation.libelle}…`}
        </p>

        {suivi.echue ? (
          <>
            {suivi.detail ? <p className="text-[13px] leading-relaxed text-ink-muted">{suivi.detail}</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => setInvitation(null)}>
                Créer une nouvelle invitation
              </Button>
              <Button variant="ghost" onClick={surAnnulation}>
                Fermer
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-[13px] leading-relaxed text-ink-muted">
              {"Ouvrez ce lien sur SON téléphone — ou envoyez-le-lui. WhatsApp s'ouvre sur un message tout prêt : il n'y a qu'à l'envoyer."}
            </p>
            {invitation.lien ? (
              <>
                <a href={invitation.lien} target="_blank" rel="noreferrer" className={CLASSE_LIEN_BOUTON}>
                  <WhatsAppIcon className="size-4" />
                  Ouvrir WhatsApp
                  <ArrowUpRight className="size-3.5 text-ink-muted" />
                </a>
                <ChampACopier valeur={invitation.lien} libelle="Lien d'invitation WhatsApp" />
              </>
            ) : null}
            <p className="text-[13px] leading-relaxed text-ink-muted">
              {"Ou, à la main : envoyer "}
              <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[13px] font-semibold text-ink">{invitation.code}</code>
              {` au ${invitation.numero} sur WhatsApp.`}
            </p>
            {suivi.detail ? <Message retour={{ ton: "erreur", texte: suivi.detail }} /> : null}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <Button variant="ghost" onClick={retirer}>
                {"Annuler l'invitation"}
              </Button>
              <span className="text-[12px] text-ink-faint">{"Valable un quart d'heure, une seule fois."}</span>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="space-y-2.5">
        <Temps numero={premier} titre="Qui prévenir" />
        <div className="space-y-2 rounded-xl bg-surface-2 px-4 py-3">
          <p className="text-[13px] font-medium text-ink">{"Comment ça se passe"}</p>
          <ol className="list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-ink-muted">
            {definition.obtenir.map((etape) => (
              <li key={etape}>{etape}</li>
            ))}
          </ol>
          {definition.reserve ? <p className="text-[13px] leading-relaxed text-ink-muted">{definition.reserve}</p> : null}
        </div>
        <label className="block space-y-1.5">
          <span className="text-[13px] font-medium text-ink">Son prénom, ou son rôle</span>
          <input
            value={libelle}
            maxLength={80}
            placeholder="Marc — atelier"
            onChange={(e) => setLibelle(e.target.value)}
            className={CLASSE_CHAMP}
          />
          <span className="block text-[12px] leading-relaxed text-ink-faint">
            {"Pas de numéro à saisir : c'est son téléphone qui nous le donnera, quand il confirmera."}
          </span>
        </label>
      </div>

      <div className="space-y-2.5">
        <Temps numero={premier + 1} titre="De quoi le prévenir" />
        <CartesEvenements evenements={evenements} cochees={choisis} surChangement={setChoisis} inactif={envoi} titreAuDessus />
      </div>

      <Message retour={retour} />

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" icon={Smartphone} disabled={envoi || !libelle.trim() || choisis.size === 0} onClick={() => void inviter()}>
            {envoi ? "Création…" : "Créer l'invitation"}
          </Button>
          <Button variant="ghost" disabled={envoi} onClick={surAnnulation}>
            Annuler
          </Button>
        </div>
        <p className="text-[13px] leading-relaxed text-ink-muted">
          {"Rien ne part vers un téléphone tant que la personne n'a pas confirmé elle-même."}
        </p>
      </div>
    </>
  );
}

export function BlocCanaux({
  famille,
  titre,
  description,
  libelleAjout,
  canaux,
  total,
  evenements,
  surMaj,
  surSuppression,
  surCreation,
  whatsapp,
  genre,
  children,
}: {
  famille: DefinitionGenre["famille"];
  titre: string;
  description: string;
  libelleAjout: string;
  canaux: Canal[];
  /** Le nombre de canaux de l'entreprise, toutes familles confondues. */
  total: number;
  evenements: readonly DefinitionEvenement[];
  surMaj: (c: Canal) => void;
  surSuppression: (id: string) => void;
  surCreation: (c: Canal) => void;
  /** WhatsApp, là où il est ouvert à l'espace : absent, le service n'est pas proposé. */
  whatsapp?: EtatWhatsApp | null;
  /** Un seul service (Slack, Teams…) : le panneau de sa tuile ne propose que lui. */
  genre?: GenreCanal;
  children?: React.ReactNode;
}) {
  const [ajout, setAjout] = useState(false);
  const [retour, setRetour] = useState<Retour>();
  const [cleNeuve, setCleNeuve] = useState<string | null>(null);
  // ⚠️  Un service « par invitation » n'est proposé QUE là où il est ouvert :
  //     un bouton qui mène à « pas proposé à votre espace » est ce que cet
  //     écran s'interdit.
  const genres = GENRES_CANAL.filter((g) => g.famille === famille && (!genre || g.genre === genre) && (!g.parInvitation || Boolean(whatsapp)));
  const plein = total >= MAX_CANAUX;
  const peutAjouter = !ajout && !plein && evenements.length > 0;
  const ouvrir = () => {
    setAjout(true);
    setRetour(undefined);
    setCleNeuve(null);
  };

  return (
    <Section flush>
      <div className="group flex flex-col gap-3 px-5 py-5 sm:flex-row sm:items-start">
        {genre ? (
          <TuileGenre genre={genre} taille="size-11" />
        ) : (
          <TuileDegrade degrade={famille === "discussion" ? DEGRADES.salons : DEGRADES.automatisations} icone={famille === "discussion" ? MessagesSquare : Webhook} />
        )}
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold tracking-tight text-ink">{titre}</h2>
          <p className="mt-0.5 text-[13px] leading-relaxed text-ink-muted">{description}</p>
        </div>
        {peutAjouter && canaux.length > 0 ? (
          <div className="shrink-0">
            <Button icon={Plus} onClick={ouvrir}>
              {libelleAjout}
            </Button>
          </div>
        ) : null}
      </div>

      {retour || cleNeuve ? (
        <div className="space-y-3 border-t border-line px-5 py-4">
          <Message retour={retour} />
          {cleNeuve ? (
            <div className="space-y-1.5">
              <p className="text-[13px] font-medium text-ink">Clé de signature de ce canal</p>
              <ChampACopier valeur={cleNeuve} libelle="Clé de signature du nouveau canal" />
              <p className="text-[12px] leading-relaxed text-ink-muted">
                {"À recopier dans votre outil s'il vérifie l'origine des envois. Vous la retrouverez à tout moment sous « Clé de signature »."}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      {canaux.length > 0 ? (
        <ul className="divide-y divide-line border-t border-line">
          {canaux.map((c) => (
            <LigneCanal key={c.id} canal={c} evenements={evenements} surMaj={surMaj} surSuppression={surSuppression} />
          ))}
        </ul>
      ) : !ajout ? (
        // L'état vide porte le geste suivant : c'est le premier écran de qui n'a encore rien branché.
        <div className="border-t border-line px-5 py-8 text-center">
          <div className="flex justify-center gap-1.5" aria-hidden="true">
            {genres.map((g, i) => (
              <span key={g.genre} className="animate-rise" style={{ "--delay": `${i * 60}ms` } as React.CSSProperties}>
                <TuileGenre genre={g.genre} taille="size-9" />
              </span>
            ))}
          </div>
          <p className="mt-3 text-sm font-medium text-ink">{famille === "discussion" ? "Aucun salon branché" : "Aucune automatisation branchée"}</p>
          <p className="mx-auto mt-1 max-w-md text-[13px] leading-relaxed text-ink-muted">
            {famille === "discussion"
              ? "Branchez-en un : un message d'essai y part aussitôt, et vous le voyez arriver."
              : "Branchez votre outil : il reçoit aussitôt un exemple, et apprend la forme des données."}
          </p>
          {peutAjouter ? (
            <div className="mt-4 flex justify-center">
              <Button variant="primary" icon={Plus} onClick={ouvrir}>
                {libelleAjout}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {plein && !ajout ? (
        <p className="border-t border-line px-5 py-3 text-[13px] text-ink-muted">
          {`Votre espace a atteint ${MAX_CANAUX} canaux : supprimez-en un pour en ajouter.`}
        </p>
      ) : null}

      {/* Ce que WhatsApp a envoyé ce mois-ci, et le plafond : au-delà, plus rien ne part avant le mois suivant. */}
      {whatsapp && canaux.some((c) => c.genre === "whatsapp") ? (
        <p className="border-t border-line px-5 py-3 text-[13px] text-ink-muted">
          {`WhatsApp : ${whatsapp.envoyes} message${whatsapp.envoyes > 1 ? "s" : ""} envoyé${whatsapp.envoyes > 1 ? "s" : ""} ce mois-ci, sur ${whatsapp.plafond} par mois.`}
        </p>
      ) : null}

      {ajout ? (
        <FormulaireCanal
          genres={genres}
          evenements={evenements}
          surAnnulation={() => setAjout(false)}
          surCreation={(canal, cle, message) => {
            surCreation(canal);
            setAjout(false);
            setCleNeuve(cle);
            setRetour({ ton: "ok", texte: `${message} Le canal est enregistré.` });
          }}
        />
      ) : null}

      {children}
    </Section>
  );
}

/** Ce que reçoit un outil d'automatisation — replié : on ne le lit qu'en branchant le sien. */
export function CeQueRecoitVotreOutil({ exemple }: { exemple: unknown }) {
  return (
    <div className="border-t border-line px-5 py-4">
      <Repli titre="Ce que reçoit votre outil">
        <div className="space-y-2">
          <p className="text-[13px] leading-relaxed text-ink-muted">
            {"Une requête "}
            <code className="font-mono">POST</code>
            {" par fiche, en JSON. Les champs de « document » dépendent de l'événement ; un champ vide n'est pas envoyé. Voici une affaire gagnée :"}
          </p>
          <pre className="overflow-x-auto rounded-xl border border-line bg-surface-2 p-3 font-mono text-[12px] leading-relaxed text-ink">
            {JSON.stringify(exemple, null, 2)}
          </pre>
          <p className="text-[13px] leading-relaxed text-ink-muted">
            {"Trois en-têtes l'accompagnent : "}
            <code className="font-mono">{EN_TETES_WEBHOOK.evenement}</code>
            {" (le nom de l'événement), "}
            <code className="font-mono">{EN_TETES_WEBHOOK.signature}</code>
            {" (la signature, à vérifier avec la clé du canal) et "}
            <code className="font-mono">{EN_TETES_WEBHOOK.identifiant}</code>
            {" (le numéro de l'envoi)."}
          </p>
          <p className="text-[13px] leading-relaxed text-ink-muted">
            {
              "Votre outil doit répondre en moins de huit secondes ; sinon l'envoi est retenté, pendant une journée. Il peut donc, rarement, recevoir deux fois la même fiche : les deux portent alors le même numéro d'envoi, ce qui permet d'écarter la seconde."
            }
          </p>
        </div>
      </Repli>
    </div>
  );
}
