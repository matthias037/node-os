"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleAlert,
  FileSpreadsheet,
  FileText,
  Info,
  Loader2,
  Mail,
  Paperclip,
  PencilLine,
  Search,
  Table,
  X,
} from "lucide-react";
import {
  phraseDuBilan,
  suiteProposee,
  type BlocAgent,
  type GesteDuLot,
  type LienEcran,
  type SuiteProposee,
} from "@/lib/atelier/fil";

/**
 * Le fil d'un travail d'agent — commun à l'Atelier et aux assistants.
 *
 * ── Ce que cet affichage doit rendre visible, et pourquoi ──────────────────
 *
 * Un agent qui agit sur les vraies données de l'entreprise n'est acceptable que
 * s'il est LISIBLE. Chaque outil appelé apparaît, avec ce qu'il a fait, au
 * moment où il le fait ; chaque geste qui attend un accord montre ce qu'il va
 * écrire ou envoyer ; et la fin d'un travail dit ce qu'il a coûté.
 *
 * ⚠️  La carte de validation ne renvoie QUE des identifiants de gestes. Leurs
 *     paramètres ne repassent jamais par le navigateur : ils sont relus en base
 *     côté serveur. Ce qui est accordé est donc exactement ce qui a été montré.
 */

const ICONES: Record<string, typeof Search> = {
  chercher_fiche: Search,
  lister_documents: Search,
  lister_messages: Search,
  lire_document: FileText,
  lire_message: Mail,
  creer_document: PencilLine,
  modifier_document: PencilLine,
  envoyer_email: Mail,
  preparer_message: Mail,
  ouvrir_ecran: ArrowUpRight,
  lire_tableau_joint: Table,
  importer_tableau: FileSpreadsheet,
};

/**
 * Deux habillages : l'Atelier garde son ambre, les assistants prennent la
 * couleur du produit. Les classes sont écrites EN ENTIER — Tailwind ne voit pas
 * une classe composée à l'exécution.
 */
const TONS = {
  atelier: {
    texte: "text-zinc-800",
    discret: "text-zinc-500",
    moi: "bg-zinc-900 text-white",
    carte: "bg-white border-zinc-200",
    lot: "bg-amber-50 border-amber-300",
    lotTitre: "text-amber-700",
    lotTexte: "text-amber-950",
    principal: "bg-amber-500 hover:bg-amber-600 text-white",
    secondaire: "border border-amber-300 bg-white hover:bg-amber-100 text-amber-900",
    lien: "text-amber-700 hover:text-amber-900",
    tourne: "text-amber-600",
    case: "accent-amber-600",
    puce: "border-amber-200 bg-white text-amber-800 hover:border-amber-400 hover:bg-amber-50",
  },
  panneau: {
    texte: "text-ink",
    discret: "text-ink-muted",
    moi: "bg-accent text-accent-ink",
    carte: "bg-surface border-line",
    lot: "bg-accent-soft border-line-strong",
    lotTitre: "text-accent-strong",
    lotTexte: "text-ink",
    principal: "bg-accent hover:bg-accent-hover text-accent-ink",
    secondaire: "border border-line bg-surface hover:bg-surface-2 text-ink",
    lien: "text-accent-strong hover:underline",
    tourne: "text-accent-strong",
    case: "accent-[var(--color-accent)]",
    puce: "border-line bg-surface text-accent-strong hover:border-line-strong hover:bg-surface-2",
  },
} as const;

export type Ton = keyof typeof TONS;

function Bouton({ lien, ton, onNaviguer }: { lien: LienEcran; ton: Ton; onNaviguer?: () => void }) {
  return (
    <Link
      href={lien.href}
      onClick={onNaviguer}
      className={`mt-1.5 inline-flex items-center gap-1 text-xs font-semibold ${TONS[ton].lien}`}
    >
      <ArrowUpRight className="size-3.5 shrink-0" />
      <span>{lien.libelle}</span>
    </Link>
  );
}

/** Les lignes de ce qu'un geste va faire. Un message s'y lit en entier. */
function Details({ geste, ton }: { geste: GesteDuLot; ton: Ton }) {
  if (geste.details.length === 0) return null;
  return (
    <dl className={`mt-2 space-y-1 text-xs ${TONS[ton].lotTexte}`}>
      {geste.details.map((d, i) => (
        <div key={`${d.libelle}-${i}`} className="flex gap-2">
          <dt className="w-20 shrink-0 font-semibold opacity-70">{d.libelle}</dt>
          <dd className="min-w-0 flex-1 whitespace-pre-line break-words">{d.valeur}</dd>
        </div>
      ))}
    </dl>
  );
}

function EtatDuGeste({ geste, ton, onNaviguer }: { geste: GesteDuLot; ton: Ton; onNaviguer?: () => void }) {
  if (geste.etat === "attente") return null;
  const t = TONS[ton];
  return (
    <div className="mt-1.5 text-xs">
      {geste.etat === "encours" && (
        <span className={`inline-flex items-center gap-1.5 ${t.discret}`}>
          <Loader2 className={`size-3.5 animate-spin ${t.tourne}`} /> en cours…
        </span>
      )}
      {geste.etat === "fait" && (
        <span className="inline-flex items-start gap-1.5 text-emerald-700">
          <Check className="mt-0.5 size-3.5 shrink-0" />
          <span>{geste.resume || "Fait, à votre demande."}</span>
        </span>
      )}
      {geste.etat === "echec" && (
        <span className="inline-flex items-start gap-1.5 text-red-700">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span>{geste.resume || "Ce geste n'a pas abouti."}</span>
        </span>
      )}
      {geste.etat === "ecarte" && <span className={t.discret}>Écarté, à votre demande.</span>}
      {geste.etat === "fait" && geste.lien ? (
        <div>
          <Bouton lien={geste.lien} ton={ton} onNaviguer={onNaviguer} />
        </div>
      ) : null}
    </div>
  );
}

/**
 * Les gestes qui attendent un accord, réunis.
 *
 * ── Une décision, pas douze ────────────────────────────────────────────────
 *
 * Douze relances demandaient douze cartes, douze clics, et douze tours de
 * modèle facturés entre chacune. Elles tiennent désormais sur une carte : tout
 * est coché, on décoche ce qu'on ne veut pas, et un bouton fait le reste.
 *
 * ⚠️  Chaque geste reste LISIBLE avant d'être accordé — le destinataire,
 *     l'objet, le texte du message, les valeurs d'une fiche. Un lot qui ne
 *     montrerait que douze titres ferait approuver douze messages sans les lire.
 */
/**
 * Retoucher à la main l'objet et le texte d'un message, sur la carte.
 *
 * ⚠️  Ce qui est tapé ici n'est pas ce qui partira : c'est ce que le serveur
 *     enregistre puis RENVOIE qui remplace le détail de la carte, et c'est cette
 *     version, relue en base, que l'accord fait partir.
 */
function Retouche({
  geste,
  ton,
  onRetoucher,
  onFermer,
}: {
  geste: GesteDuLot;
  ton: Ton;
  onRetoucher: (messageId: string, valeurs: Record<string, string>) => Promise<string | null>;
  onFermer: () => void;
}) {
  const t = TONS[ton];
  const champs = geste.modifiables ?? [];
  const [valeurs, setValeurs] = useState<Record<string, string>>(() =>
    Object.fromEntries(champs.map((c) => [c.champ, c.valeur])),
  );
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const change = champs.some((c) => valeurs[c.champ] !== c.valeur);

  async function enregistrer() {
    setEnCours(true);
    setRefus(null);
    const modifies = Object.fromEntries(champs.filter((c) => valeurs[c.champ] !== c.valeur).map((c) => [c.champ, valeurs[c.champ]]));
    const motif = await onRetoucher(geste.messageId, modifies);
    setEnCours(false);
    if (motif) setRefus(motif);
    else onFermer();
  }

  return (
    <div className="mt-2 space-y-2">
      {champs.map((c) => (
        <label key={c.champ} className="block">
          <span className={`text-[11px] font-semibold opacity-70 ${t.lotTexte}`}>{c.libelle}</span>
          {c.multiligne ? (
            <textarea
              value={valeurs[c.champ] ?? ""}
              onChange={(e) => setValeurs((v) => ({ ...v, [c.champ]: e.target.value }))}
              maxLength={c.longueurMax}
              rows={8}
              disabled={enCours}
              className="mt-0.5 w-full resize-y rounded-lg border border-line bg-surface px-2.5 py-2 text-[13px] leading-relaxed text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          ) : (
            <input
              value={valeurs[c.champ] ?? ""}
              onChange={(e) => setValeurs((v) => ({ ...v, [c.champ]: e.target.value }))}
              maxLength={c.longueurMax}
              disabled={enCours}
              className="mt-0.5 w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-[13px] text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          )}
        </label>
      ))}
      {refus ? <p className="text-xs text-red-700">{refus}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void enregistrer()}
          disabled={enCours || !change}
          className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-40 ${t.principal}`}
        >
          {enCours ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />} Enregistrer
        </button>
        <button
          type="button"
          onClick={onFermer}
          disabled={enCours}
          className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-40 ${t.secondaire}`}
        >
          <X className="size-3.5" /> Annuler
        </button>
      </div>
    </div>
  );
}

function CarteLot({
  gestes,
  ton,
  occupe,
  onTrancher,
  onRetoucher,
  onNaviguer,
}: {
  gestes: GesteDuLot[];
  ton: Ton;
  occupe: boolean;
  onTrancher: (accord: boolean, gestes?: string[]) => void;
  onRetoucher?: (messageId: string, valeurs: Record<string, string>) => Promise<string | null>;
  onNaviguer?: () => void;
}) {
  const t = TONS[ton];
  const enAttente = gestes.filter((g) => g.etat === "attente");
  const aDecider = enAttente.length > 0;
  // ── Une carte CADUQUE ─────────────────────────────────────────────────────
  //
  // La personne l'a corrigée par un message : ses gestes ne partiront jamais,
  // et elle ne s'accepte plus. Elle reste lisible — c'est l'histoire de la
  // conversation —, mais éteinte, sans case ni bouton.
  const caduque = gestes.length > 0 && gestes.every((g) => g.etat === "remplace");
  // Ce qui est DÉCOCHÉ, et non ce qui est coché : un geste qui arrive pendant
  // que la carte est affichée est ainsi retenu par défaut, comme les autres.
  const [ecartes, setEcartes] = useState<ReadonlySet<string>>(new Set());
  const [ouverts, setOuverts] = useState<ReadonlySet<string>>(new Set());
  /** Le geste dont le message est en cours de retouche : un seul à la fois. */
  const [retouche, setRetouche] = useState<string | null>(null);
  const seul = gestes.length === 1;
  const retenus = enAttente.filter((g) => !ecartes.has(g.messageId));
  const depliables = gestes.filter((g) => g.details.length > 0 && g.etat !== "remplace");
  const toutDeplie = depliables.length > 0 && depliables.every((g) => ouverts.has(g.messageId));

  const basculer = (ensemble: ReadonlySet<string>, id: string) => {
    const suite = new Set(ensemble);
    if (suite.has(id)) suite.delete(id);
    else suite.add(id);
    return suite;
  };

  return (
    <div className={`space-y-3 rounded-2xl border p-4 ${caduque ? `border-dashed ${t.carte} opacity-70` : t.lot}`}>
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className={`text-[10px] font-bold uppercase tracking-wider ${caduque ? t.discret : t.lotTitre}`}>
            {caduque
              ? "Proposition remplacée"
              : aDecider
                ? seul
                  ? "Votre accord est nécessaire"
                  : `Votre accord est nécessaire — ${enAttente.length} gestes`
                : "Votre décision"}
          </span>
          {/* Lire chaque message avant d'accepter : d'un clic pour tous. */}
          {!seul && !caduque && depliables.length > 1 ? (
            <button
              type="button"
              onClick={() => setOuverts(toutDeplie ? new Set() : new Set(depliables.map((g) => g.messageId)))}
              className={`shrink-0 cursor-pointer text-[11px] font-semibold ${t.lien}`}
            >
              {toutDeplie ? "Tout replier" : "Tout lire"}
            </button>
          ) : null}
        </div>
        {caduque ? (
          <p className={`text-xs ${t.discret}`}>Vous l&apos;avez corrigée : rien n&apos;en partira. La nouvelle proposition suit.</p>
        ) : aDecider ? (
          <p className={`text-xs ${t.lotTexte} opacity-80`}>
            {seul
              ? "Ce geste sort de l'entreprise ou porte un montant. Rien ne partira sans votre accord."
              : "Ces gestes sortent de l'entreprise ou portent un montant. Décochez ceux que vous ne voulez pas : rien ne partira sans votre accord."}{" "}
            Une correction&nbsp;? Écrivez-la ci-dessous.
          </p>
        ) : null}
      </div>

      <ul className="space-y-2">
        {gestes.map((g) => {
          const deplie = (seul || ouverts.has(g.messageId)) && g.etat !== "remplace";
          const coche = !ecartes.has(g.messageId);
          const enRetouche = retouche === g.messageId && g.etat === "attente";
          const retouchable = Boolean(onRetoucher) && g.etat === "attente" && Boolean(g.modifiables?.length);
          return (
            <li key={g.messageId} className={`rounded-xl border px-3 py-2.5 ${t.carte}`}>
              <div className="flex items-start gap-2.5">
                {!seul && g.etat === "attente" && (
                  <input
                    type="checkbox"
                    checked={coche}
                    disabled={occupe}
                    onChange={() => setEcartes((e) => basculer(e, g.messageId))}
                    aria-label={`Retenir : ${g.apercu}`}
                    className={`mt-0.5 size-4 shrink-0 cursor-pointer ${t.case}`}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p
                    className={`break-words text-sm font-semibold ${t.lotTexte} ${
                      (!coche && g.etat === "attente") || g.etat === "remplace" ? "line-through opacity-50" : ""
                    }`}
                  >
                    {g.apercu}
                  </p>
                  {/* Lire et retoucher, SOUS le titre : à droite, ces boutons
                      prenaient la largeur du message sur un téléphone. */}
                  {(!seul && g.details.length > 0 && g.etat !== "remplace" && !enRetouche) || (retouchable && !enRetouche && deplie) ? (
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                      {!seul && g.details.length > 0 && g.etat !== "remplace" && !enRetouche ? (
                        <button
                          type="button"
                          onClick={() => setOuverts((o) => basculer(o, g.messageId))}
                          aria-expanded={deplie}
                          className={`inline-flex cursor-pointer items-center gap-0.5 text-xs font-semibold ${t.lien}`}
                        >
                          {deplie ? "Masquer" : "Lire le détail"}
                          <ChevronDown className={`size-3.5 transition-transform ${deplie ? "rotate-180" : ""}`} />
                        </button>
                      ) : null}
                      {retouchable && !enRetouche && deplie ? (
                        <button
                          type="button"
                          disabled={occupe}
                          onClick={() => setRetouche(g.messageId)}
                          className={`inline-flex cursor-pointer items-center gap-1 text-xs font-semibold disabled:opacity-40 ${t.lien}`}
                        >
                          <PencilLine className="size-3.5" /> Modifier le message
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  {enRetouche && onRetoucher ? (
                    <Retouche geste={g} ton={ton} onRetoucher={onRetoucher} onFermer={() => setRetouche(null)} />
                  ) : deplie ? (
                    <Details geste={g} ton={ton} />
                  ) : null}
                  <EtatDuGeste geste={g} ton={ton} onNaviguer={onNaviguer} />
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {aDecider && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            // Un message en cours de retouche n'est pas encore enregistré : on
            // n'accorde pas une version que la personne est en train de changer.
            disabled={occupe || retenus.length === 0 || retouche !== null}
            title={retouche !== null ? "Enregistrez ou annulez la modification d'abord" : undefined}
            onClick={() => onTrancher(true, retenus.map((g) => g.messageId))}
            className={`flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-40 ${t.principal}`}
          >
            <Check className="size-3.5" />
            {seul
              ? "Faire"
              : retenus.length === enAttente.length
                ? `Tout faire (${retenus.length})`
                : `Faire les ${retenus.length} cochés`}
          </button>
          <button
            type="button"
            disabled={occupe}
            onClick={() => onTrancher(false, enAttente.map((g) => g.messageId))}
            className={`flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold disabled:opacity-40 ${t.secondaire}`}
          >
            <X className="size-3.5" /> {seul ? "Ne pas faire" : "Ne rien faire"}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Ce qu'une réponse permet de faire d'UN CLIC — sa demande du 14/10/2026 :
 * « chaque action doit être actionnable avec un bouton ».
 *
 *   • chaque fiche qu'elle cite s'ouvre (les liens viennent du serveur, qui ne
 *     les compose que pour une fiche réellement lue) ;
 *   • la suite qu'elle propose — « Souhaitez-vous que je prépare… ? » — se
 *     lance sans rien écrire. Un seul bouton : celui qui dit ce qu'il fait.
 */
function ActionsDeLaReponse({
  liens,
  suite,
  ton,
  occupe,
  onSuite,
  onNaviguer,
}: {
  liens: readonly LienEcran[];
  suite: SuiteProposee | null;
  ton: Ton;
  occupe: boolean;
  onSuite?: (consigne: string) => void;
  onNaviguer?: () => void;
}) {
  const t = TONS[ton];
  if (liens.length === 0 && !suite) return null;
  return (
    <div className="mt-2.5 space-y-2">
      {liens.length ? (
        <div className="flex flex-wrap gap-1.5">
          {liens.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              onClick={onNaviguer}
              title={`Ouvrir ${l.libelle}`}
              className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${t.puce}`}
            >
              <ArrowUpRight className="size-3.5 shrink-0" />
              <span className="truncate">{l.libelle}</span>
            </Link>
          ))}
        </div>
      ) : null}
      {suite && onSuite ? (
        <button
          type="button"
          disabled={occupe}
          onClick={() => onSuite(suite.libelle)}
          title={suite.question}
          className={`inline-flex max-w-full items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${t.principal}`}
        >
          <Check className="size-3.5 shrink-0" />
          <span className="truncate">{suite.libelle}</span>
        </button>
      ) : null}
    </div>
  );
}

function BlocVue({
  bloc,
  ton,
  occupe,
  rendreTexte,
  onTrancher,
  onRetoucher,
  onNaviguer,
  suite = null,
  onSuite,
}: {
  bloc: BlocAgent;
  ton: Ton;
  occupe: boolean;
  rendreTexte: (texte: string) => React.ReactNode;
  onTrancher: (accord: boolean, gestes?: string[]) => void;
  onRetoucher?: (messageId: string, valeurs: Record<string, string>) => Promise<string | null>;
  onNaviguer?: () => void;
  /** La suite proposée — seulement sur la DERNIÈRE réponse. */
  suite?: SuiteProposee | null;
  onSuite?: (consigne: string) => void;
}) {
  const t = TONS[ton];

  if (bloc.genre === "moi") {
    return (
      <div className="flex justify-end">
        <div className={`max-w-[85%] rounded-2xl rounded-br-sm px-4 py-2.5 text-sm ${t.moi}`}>
          <p className="whitespace-pre-wrap">{bloc.texte}</p>
          {bloc.pieces?.length ? (
            <p className="mt-1 flex items-center gap-1 text-[11px] opacity-80">
              <Paperclip className="size-3 shrink-0" />
              <span className="truncate">{bloc.pieces.join(", ")}</span>
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  if (bloc.genre === "agent") {
    // ⚠️  PAS de `whitespace-pre-wrap` sur du texte de modèle : un modèle écrit
    //     du markdown, toujours, et la personne lirait ses astérisques.
    return (
      <div className={`text-sm leading-relaxed ${t.texte}`}>
        {rendreTexte(bloc.texte)}
        <ActionsDeLaReponse
          liens={bloc.liens ?? []}
          suite={suite}
          ton={ton}
          occupe={occupe}
          onSuite={onSuite}
          onNaviguer={onNaviguer}
        />
      </div>
    );
  }

  if (bloc.genre === "erreur") {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        <CircleAlert className="mt-0.5 size-4 shrink-0" />
        <span>{bloc.texte}</span>
      </div>
    );
  }

  if (bloc.genre === "avertissement") {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
        <Info className="mt-0.5 size-3.5 shrink-0" />
        <span>{bloc.texte}</span>
      </div>
    );
  }

  if (bloc.genre === "bilan") {
    return (
      <p className={`text-[11px] ${t.discret}`}>
        {bloc.raison === "plafond"
          ? `Le travail s'est arrêté après ${bloc.bilan.tours} étapes, sans avoir fini. Dites « continue » pour le reprendre. `
          : null}
        {/* Ce que ce travail a coûté — compté par la boucle, tour par tour. */}
        <span title="Ce que ce travail a consommé">{phraseDuBilan(bloc.bilan)}</span>
      </p>
    );
  }

  if (bloc.genre === "outil") {
    const Icone = ICONES[bloc.nom] ?? Search;
    return (
      <div className={`rounded-xl border px-3 py-2 text-xs ${t.carte} ${t.discret}`}>
        <div className="flex items-start gap-2.5">
          {bloc.resume === null ? (
            <Loader2 className={`mt-0.5 size-3.5 shrink-0 animate-spin ${t.tourne}`} />
          ) : (
            <Icone className={`mt-0.5 size-3.5 shrink-0 ${bloc.ok ? "text-emerald-600" : "text-red-600"}`} />
          )}
          <span className="min-w-0">
            <span className={`font-semibold ${t.texte}`}>{bloc.apercu}</span>
            {bloc.resume ? (
              <span className={bloc.ok ? "" : "text-red-700"}> — {bloc.resume}</span>
            ) : null}
          </span>
        </div>
        {bloc.lien && bloc.ok ? (
          <div className="pl-6">
            <Bouton lien={bloc.lien} ton={ton} onNaviguer={onNaviguer} />
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <CarteLot
      gestes={bloc.gestes}
      ton={ton}
      occupe={occupe}
      onTrancher={onTrancher}
      onRetoucher={onRetoucher}
      onNaviguer={onNaviguer}
    />
  );
}

/**
 * La réponse qui porte la suite proposée : la DERNIÈRE, quand rien ne la suit
 * — ni consigne, ni étape, ni geste en attente. Le bilan et un avertissement,
 * eux, se posent dessous sans la remplacer.
 */
function reponseALaSuite(blocs: readonly BlocAgent[]): number {
  for (let i = blocs.length - 1; i >= 0; i--) {
    const b = blocs[i];
    if (b.genre === "bilan" || b.genre === "avertissement") continue;
    return b.genre === "agent" ? i : -1;
  }
  return -1;
}

export function FilAgent({
  blocs,
  ton,
  occupe,
  arretDemande = false,
  rendreTexte,
  onTrancher,
  onRetoucher,
  onNaviguer,
  onSuite,
}: {
  blocs: readonly BlocAgent[];
  ton: Ton;
  /** Un travail est en cours : les boutons de décision sont inertes. */
  occupe: boolean;
  /** « Arrêter » a été cliqué : le travail finit l'étape en cours, puis s'arrête. */
  arretDemande?: boolean;
  /** Le rendu du texte du modèle : chaque écran a déjà le sien. */
  rendreTexte: (texte: string) => React.ReactNode;
  onTrancher: (accord: boolean, gestes?: string[]) => void;
  /** Retouche un message en attente ; rend le motif d'un refus. Absent : pas de bouton « Modifier ». */
  onRetoucher?: (messageId: string, valeurs: Record<string, string>) => Promise<string | null>;
  /** Appelé quand un bouton d'écran est suivi — le panneau s'en sert pour se refermer. */
  onNaviguer?: () => void;
  /** Envoie la suite qu'une réponse propose, d'un clic. Absent : pas de bouton (une conversation en lecture seule). */
  onSuite?: (consigne: string) => void;
}) {
  const aLaSuite = occupe || !onSuite ? -1 : reponseALaSuite(blocs);
  const derniere = blocs[aLaSuite];
  const suite = derniere?.genre === "agent" ? suiteProposee(derniere.texte) : null;
  return (
    <>
      {blocs.map((b, i) => (
        <BlocVue
          key={i}
          bloc={b}
          ton={ton}
          occupe={occupe}
          rendreTexte={rendreTexte}
          onTrancher={onTrancher}
          onRetoucher={onRetoucher}
          onNaviguer={onNaviguer}
          suite={i === aLaSuite ? suite : null}
          onSuite={onSuite}
        />
      ))}
      {occupe ? (
        <div className={`flex items-center gap-2 text-xs ${TONS[ton].discret}`}>
          <Loader2 className="size-3.5 animate-spin" />
          {arretDemande ? "arrêt demandé — l'étape en cours se termine…" : "au travail…"}
        </div>
      ) : null}
    </>
  );
}
