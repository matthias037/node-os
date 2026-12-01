"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Delete,
  Check,
  CircleAlert,
  Loader2,
  LogIn,
  Hammer,
  Hourglass,
  ArrowLeft,
  OctagonPause,
} from "lucide-react";
import { CAUSES_D_ALEA } from "@/lib/erp/aleas";

/**
 * La borne de pointage.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CET ÉCRAN NE DOIT JAMAIS MONTRER
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Il tourne sur un poste SANS SURVEILLANCE, à l'entrée ou à l'atelier, ouvert
 * toute la journée.
 *
 * ⚠️  PAS DE LISTE DU PERSONNEL. La tentation était d'afficher les noms pour
 *     que chacun clique sur le sien : ce serait publier l'organigramme de
 *     l'entreprise à quiconque passe la porte. On saisit un code, et le nom
 *     n'apparaît qu'APRÈS, une seconde, pour confirmer.
 *
 * ⚠️  PAS DE LISTE D'AFFAIRES NON PLUS, pour la même raison — un premier jet en
 *     affichait une, et c'était deux fautes en une : les chantiers en cours sont
 *     une information commerciale, et ce n'est pas le geste de l'atelier. Un
 *     opérateur a une fiche suiveuse sous les yeux ; il tape un numéro.
 *
 * ⚠️  PAS DE SESSION. La page ne connaît qu'un jeton de borne, qui n'ouvre que
 *     l'enregistrement d'un pointage. Personne ne peut, depuis ce poste,
 *     atteindre la paie ou la comptabilité.
 *
 * ⚠️  RIEN N'EST GARDÉ APRÈS COUP. Les chiffres saisis sont effacés et la
 *     confirmation disparaît en quelques secondes : le suivant ne doit pas lire
 *     qui l'a précédé, ni reprendre une saisie à moitié faite.
 *
 * ── Pourquoi elle porte le thème du produit, et non un thème « borne » ──────
 *
 * Elle était noire, avec un accent ambre, quand tout le reste de NØDE OS est
 * clair. Cela paraissait juste — « une borne, c'est sombre » — et c'était une
 * erreur : le salarié qui la voit le matin et ouvre son espace l'après-midi
 * doit reconnaître le même logiciel. Les mêmes jetons de couleur que partout
 * ailleurs, donc : les tailles seules changent, parce qu'on lit cet écran
 * debout, à un mètre, souvent sans ses lunettes.
 */

type Registre = "presence" | "production" | "masque" | "arret";

/**
 * Les étapes de saisie. Chacune est un clavier, jamais un formulaire : devant
 * une borne on ne change pas de champ, on avance.
 */
type Etape = "registre" | "code" | "numero" | "bonnes" | "rebutees" | "cause";

interface Production {
  etat:
    | "demarree"
    | "a_finir"
    | "terminee"
    | "masque_debut"
    | "masque_fin"
    | "arret_cause"
    | "arret_debut"
    | "arret_fin"
    | "refus";
  cause?: string;
  libelle?: string;
  heure?: string;
  depuis?: string;
  duree?: string;
  bonnes?: number;
  rebutees?: number;
  efface?: boolean;
  acheve?: { ficheTerminee: boolean; declarees: number };
  motif?: string;
}

interface Reponse {
  ok: boolean;
  nom?: string;
  mode?: string;
  sens?: "arrivee" | "depart";
  heure?: string;
  deja?: boolean;
  production?: Production;
  motif?: string;
}

interface Configuration {
  entreprise: string;
  borne: string;
  longueurCode: number;
  production: boolean;
}

const CLE_JETON = "nodeos_borne_jeton";

/** Six secondes : assez pour lire son nom, trop court pour que le suivant voie. */
const EFFACEMENT_MS = 6_000;

/**
 * ⚠️  Une saisie abandonnée en cours de route ne doit pas attendre le salarié
 *     suivant : il reprendrait, sans le savoir, le code de son collègue.
 */
const ABANDON_MS = 45_000;

export default function BornePage() {
  // `undefined` = pas encore lu. Sans ce troisième état, l'écran d'appairage
  // apparaissait une fraction de seconde à chaque ouverture d'une borne déjà
  // installée — ce qui donne l'impression que le poste s'est réinitialisé.
  const [jeton, setJeton] = useState<string | null | undefined>(undefined);
  const [saisieJeton, setSaisieJeton] = useState("");
  const [config, setConfig] = useState<Configuration | null>(null);
  const [jetonRefuse, setJetonRefuse] = useState(false);

  const [registre, setRegistre] = useState<Registre | null>(null);
  const [etape, setEtape] = useState<Etape>("registre");
  const [saisie, setSaisie] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [reponse, setReponse] = useState<Reponse | null>(null);
  const [aFinir, setAFinir] = useState<Production | null>(null);
  const [heure, setHeure] = useState("");

  const minuterie = useRef<number | null>(null);
  // ⚠️  Le code et le numéro vivent dans des refs, pas dans l'état affiché : ils
  //     ne doivent jamais réapparaître à l'écran une fois l'étape passée.
  const code = useRef("");
  const numero = useRef("");
  const bonnes = useRef(0);

  const longueur = config?.longueurCode ?? 6;

  // Le jeton est lu au montage : `localStorage` n'existe pas au rendu serveur.
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setJeton(localStorage.getItem(CLE_JETON));
    } catch {
      setJeton(null); /* stockage refusé : le jeton sera redemandé à l'ouverture */
    }
  }, []);

  /* ── Ce que la borne doit savoir avant la première saisie ────────────────── */
  useEffect(() => {
    if (!jeton) return;
    let vivant = true;
    void (async () => {
      try {
        const r = await fetch("/api/pointage/configuration", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jeton }),
        });
        const c = (await r.json()) as { ok: boolean } & Configuration;
        if (!vivant) return;
        if (c.ok) {
          setConfig(c);
          // Sans registre production, il n'y a rien à choisir : on va droit au
          // clavier. Un écran de choix à une seule option est un obstacle.
          if (!c.production) {
            setRegistre("presence");
            setEtape("code");
          }
        } else {
          // ⚠️  Le cas qui manquait : un jeton révoqué ou saisi de travers
          //     donnait « Code non reconnu » à CHAQUE salarié, indéfiniment, et
          //     personne sur place ne pouvait deviner que le fautif était la
          //     borne et non son propre code.
          setJetonRefuse(true);
        }
      } catch {
        /* hors ligne : on garde les valeurs par défaut, le pointage dira l'échec */
        if (vivant) {
          setRegistre("presence");
          setEtape("code");
        }
      }
    })();
    return () => {
      vivant = false;
    };
  }, [jeton]);

  // L'horloge : une borne de pointage qui n'affiche pas l'heure inspire une
  // méfiance immédiate — « à quelle heure ça m'a compté ? ».
  useEffect(() => {
    const tic = () =>
      setHeure(
        new Intl.DateTimeFormat("fr-FR", {
          timeZone: "Europe/Paris",
          hour: "2-digit",
          minute: "2-digit",
        }).format(new Date()),
      );
    tic();
    const id = window.setInterval(tic, 10_000);
    return () => window.clearInterval(id);
  }, []);

  const recommencer = useCallback(() => {
    code.current = "";
    numero.current = "";
    bonnes.current = 0;
    setSaisie("");
    setAFinir(null);
    setReponse(null);
    // Sans registre production il n'y a qu'un choix : on reste au clavier.
    if (config?.production) {
      setRegistre(null);
      setEtape("registre");
    } else {
      setEtape("code");
    }
  }, [config?.production]);

  const armer = useCallback(
    (delai: number) => {
      if (minuterie.current) window.clearTimeout(minuterie.current);
      minuterie.current = window.setTimeout(recommencer, delai);
    },
    [recommencer],
  );

  useEffect(
    () => () => {
      if (minuterie.current) window.clearTimeout(minuterie.current);
    },
    [],
  );

  const envoyer = useCallback(
    async (corps: Record<string, unknown>) => {
      if (!jeton) return;
      setEnvoi(true);
      try {
        const r = await fetch("/api/pointage", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jeton, code: code.current, ...corps }),
        });
        const rep = (await r.json()) as Reponse;

        // Deux cas où la borne ne conclut pas : il faut encore les pièces, ou
        // la cause d'un arrêt.
        if (rep.ok && (rep.production?.etat === "a_finir" || rep.production?.etat === "arret_cause")) {
          setAFinir(rep.production);
          setSaisie("");
          setEtape(rep.production.etat === "a_finir" ? "bonnes" : "cause");
          armer(ABANDON_MS);
          return;
        }

        code.current = "";
        numero.current = "";
        bonnes.current = 0;
        setSaisie("");
        setAFinir(null);
        setReponse(rep);
        armer(EFFACEMENT_MS);
      } catch {
        code.current = "";
        numero.current = "";
        setSaisie("");
        setAFinir(null);
        setReponse({ ok: false, motif: "Borne hors ligne. Prévenez votre responsable." });
        armer(EFFACEMENT_MS);
      } finally {
        setEnvoi(false);
      }
    },
    [jeton, armer],
  );

  /** Ce qui se passe quand une étape est complète. */
  const valider = useCallback(
    (valeur: string) => {
      if (envoi) return;
      armer(ABANDON_MS);

      if (etape === "code") {
        code.current = valeur;
        setSaisie("");
        if (registre === "presence") {
          void envoyer({ mode: "presence" });
          return;
        }
        setEtape("numero");
        return;
      }

      if (etape === "numero") {
        if (!valeur) return;
        numero.current = valeur;
        setSaisie("");
        void envoyer({
          mode: "production",
          action: registre === "masque" ? "masque" : registre === "arret" ? "arret" : "identifier",
          numero: valeur,
        });
        return;
      }

      if (etape === "bonnes") {
        bonnes.current = Number(valeur || 0);
        setSaisie("");
        setEtape("rebutees");
        return;
      }

      // rebutees : la dernière étape, celle qui referme.
      void envoyer({
        mode: "production",
        action: "terminer",
        numero: numero.current,
        bonnes: bonnes.current,
        rebutees: Number(valeur || 0),
      });
    },
    [etape, registre, envoi, envoyer, armer],
  );

  /** La cause d'un arrêt : une tuile, et c'est parti. */
  const choisirCause = useCallback(
    (cause: string) => {
      if (envoi) return;
      void envoyer({ mode: "production", action: "arret", numero: numero.current, cause });
    },
    [envoi, envoyer],
  );

  const taper = useCallback(
    (chiffre: string) => {
      if (envoi || etape === "registre" || etape === "cause") return;
      armer(ABANDON_MS);
      setReponse(null);
      const suite = (saisie + chiffre).slice(0, etape === "code" ? 6 : 9);
      setSaisie(suite);
      // Le code part seul, sans « valider » : une borne où l'on tape puis cherche
      // un bouton fait perdre du temps à chaque passage, tous les jours. Les
      // autres saisies sont de longueur libre et demandent la touche verte.
      if (etape === "code" && suite.length >= longueur) valider(suite);
    },
    [saisie, envoi, etape, longueur, valider, armer],
  );

  // Le clavier physique doit marcher : la plupart des lecteurs de badge RFID se
  // comportent comme un clavier et « tapent » le numéro puis Entrée. Entrée sert
  // aussi de secours aux codes d'une longueur différente du réglage actuel.
  useEffect(() => {
    function surTouche(e: KeyboardEvent) {
      if (!jeton || etape === "registre" || etape === "cause") return;
      if (e.key >= "0" && e.key <= "9") taper(e.key);
      else if (e.key === "Backspace") setSaisie((c) => c.slice(0, -1));
      else if (e.key === "Enter" && (etape !== "code" || saisie.length >= 2)) valider(saisie);
    }
    window.addEventListener("keydown", surTouche);
    return () => window.removeEventListener("keydown", surTouche);
  }, [jeton, etape, saisie, taper, valider]);

  /* ── Avant d'avoir lu le stockage : rien, pas même un cadre ─────────────── */
  if (jeton === undefined) {
    return <main className="min-h-dvh bg-canvas" />;
  }

  /* ── Appairage : la borne demande son jeton une seule fois ──────────────── */
  if (jeton === null || jetonRefuse) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-md rounded-3xl border border-line bg-surface p-8 shadow-ecran">
          <p className="text-xs font-semibold tracking-[0.18em] text-ink-faint uppercase">
            NØDE OS · Pointage
          </p>
          <h1 className="mt-3 text-2xl font-bold text-ink">Installer cette borne</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            {jetonRefuse
              ? "Ce jeton n'est plus reconnu : il a été révoqué, la borne a été supprimée, ou il a été recopié de travers. Saisissez celui que vous a remis votre dirigeant."
              : "Saisissez le jeton fourni par votre dirigeant. Il n'est demandé qu'une fois : cet appareil s'en souviendra."}
          </p>

          <input
            autoFocus
            value={saisieJeton}
            onChange={(e) => setSaisieJeton(e.target.value)}
            placeholder="ABCD-EFGH-…"
            className="mt-6 w-full rounded-2xl border border-line-strong bg-surface-2 px-5 py-4 text-center text-xl tracking-widest text-ink outline-none focus:border-accent"
          />
          <button
            type="button"
            disabled={saisieJeton.trim().length < 8}
            onClick={() => {
              const propre = saisieJeton.trim();
              try {
                localStorage.setItem(CLE_JETON, propre);
              } catch {
                /* stockage refusé : la borne fonctionnera jusqu'à la fermeture */
              }
              setJetonRefuse(false);
              setConfig(null);
              setJeton(propre);
            }}
            className="mt-3 w-full rounded-2xl bg-accent py-4 text-lg font-bold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-30"
          >
            Installer
          </button>
          <p className="mt-5 text-center text-xs leading-relaxed text-ink-faint">
            Le jeton n&apos;ouvre que le pointage. Il ne donne accès à aucune
            autre partie de NØDE OS.
          </p>
        </div>
      </main>
    );
  }

  /* ── La borne ───────────────────────────────────────────────────────────── */
  const etapes: Record<Exclude<Etape, "registre">, { titre: string; aide?: string }> = {
    code: { titre: "Votre code" },
    numero: {
      titre: registre === "arret" ? "Numéro de la fiche de travail" : "Numéro de production",
      aide:
        registre === "masque"
          ? "La machine tourne seule"
          : registre === "arret"
            ? "Le même numéro arrête la machine, puis la fait repartir"
            : undefined,
    },
    cause: { titre: "Pourquoi la machine s'arrête-t-elle ?", aide: aFinir?.libelle },
    bonnes: { titre: "Pièces bonnes", aide: aFinir?.libelle },
    rebutees: { titre: "Pièces rebutées", aide: aFinir?.libelle },
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-canvas p-4 select-none sm:p-6">
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-line bg-surface shadow-ecran">
        {/* Bandeau : où l'on est, et quelle heure il est. Un salarié doit voir
            du premier coup d'œil que la borne est bien celle de sa société. */}
        <header className="flex items-baseline justify-between gap-4 border-b border-line px-6 py-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-ink">
              {config?.entreprise || "NØDE OS"}
            </p>
            <p className="truncate text-xs text-ink-faint">{config?.borne || "Pointage"}</p>
          </div>
          <span className="shrink-0 text-3xl font-light text-ink tabular-nums">{heure}</span>
        </header>

        <div className="px-6 py-7">
          {reponse ? (
            <Confirmation reponse={reponse} />
          ) : etape === "registre" ? (
            <ChoixRegistre
              onChoix={(r) => {
                setRegistre(r);
                setEtape("code");
                armer(ABANDON_MS);
              }}
            />
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <Etiquette registre={registre} />
                {config?.production && (
                  <button
                    type="button"
                    onClick={recommencer}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-ink-muted transition-colors hover:bg-surface-hover"
                  >
                    <ArrowLeft className="size-4" /> Recommencer
                  </button>
                )}
              </div>

              <p className="mt-6 text-center text-lg text-ink-muted">
                {etapes[etape].titre}
              </p>
              {etapes[etape].aide && (
                <p className="mt-1 truncate text-center text-sm text-ink-faint">
                  {etapes[etape].aide}
                </p>
              )}

              {etape === "cause" ? (
                <ChoixCause onChoix={choisirCause} envoi={envoi} />
              ) : (
              <>
              {/* ⚠️  LE CODE EST MASQUÉ, LE RESTE NON. Un numéro de production ou
                      un nombre de pièces doit se relire avant de valider : les
                      cacher ferait déclarer des chiffres faux sans recours. */}
              {etape === "code" ? (
                <div className="mt-4 flex justify-center gap-3">
                  {Array.from({ length: longueur }, (_, i) => (
                    <span
                      key={i}
                      className={`size-4 rounded-full transition-colors ${
                        i < saisie.length ? "bg-accent" : "bg-surface-hover"
                      }`}
                    />
                  ))}
                </div>
              ) : (
                <p className="mt-3 flex h-12 items-center justify-center text-4xl font-bold text-ink tabular-nums">
                  {saisie || <span className="text-ink-faint">—</span>}
                </p>
              )}

              <div className="mx-auto mt-6 grid max-w-xs grid-cols-3 gap-3">
                {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((c) => (
                  <Touche key={c} onClick={() => taper(c)}>
                    {c}
                  </Touche>
                ))}
                {etape === "code" ? (
                  <span />
                ) : (
                  <Touche onClick={() => valider(saisie)} valide>
                    <Check className="mx-auto size-7" />
                  </Touche>
                )}
                <Touche onClick={() => taper("0")}>0</Touche>
                <Touche onClick={() => setSaisie((c) => c.slice(0, -1))} discrete>
                  <Delete className="mx-auto size-6" />
                </Touche>
              </div>

              <p className="mt-6 flex h-5 items-center justify-center gap-2 text-sm text-ink-faint">
                {envoi ? (
                  <>
                    <Loader2 className="size-4 animate-spin" /> enregistrement…
                  </>
                ) : etape === "bonnes" || etape === "rebutees" ? (
                  "Rien à déclarer : validez sans rien taper."
                ) : null}
              </p>
              </>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}

function Etiquette({ registre }: { registre: Registre | null }) {
  const contenu =
    registre === "production"
      ? { icone: <Hammer className="size-4" />, texte: "Production" }
      : registre === "masque"
        ? { icone: <Hourglass className="size-4" />, texte: "Temps masqué" }
        : registre === "arret"
          ? { icone: <OctagonPause className="size-4" />, texte: "Arrêt machine" }
        : { icone: <LogIn className="size-4" />, texte: "Présence" };
  return (
    <div className="inline-flex items-center gap-2 rounded-full bg-accent-soft px-3 py-1.5 text-sm font-semibold text-accent-strong">
      {contenu.icone}
      {contenu.texte}
    </div>
  );
}

/**
 * Le choix du registre.
 *
 * ⚠️  Des tuiles, pas une liste déroulante : on choisit debout, parfois avec des
 *     gants. Et chacune DIT CE QU'ELLE FAIT — « Production » seul se comprendrait
 *     comme « je vais à l'atelier », alors qu'il s'agit d'un compteur de temps.
 */
function ChoixRegistre({ onChoix }: { onChoix: (r: Registre) => void }) {
  return (
    <>
      <p className="text-center text-lg text-ink-muted">Que voulez-vous pointer ?</p>
      <div className="mt-6 grid gap-3">
        <Tuile
          icone={<LogIn className="size-6" />}
          titre="Présence"
          detail="Votre arrivée ou votre départ."
          onClick={() => onChoix("presence")}
        />
        <Tuile
          icone={<Hammer className="size-6" />}
          titre="Production"
          detail="Votre temps sur une production, et les pièces faites."
          onClick={() => onChoix("production")}
        />
        {/* ⚠️  Le terme du métier est gardé — un opérateur d'atelier le connaît —
                mais la ligne en dessous dit ce que c'est, pour tous les autres. */}
        <Tuile
          icone={<Hourglass className="size-6" />}
          titre="Temps masqué"
          detail="La machine tourne seule, sans vous. Début et fin, rien d'autre."
          onClick={() => onChoix("masque")}
        />
        <Tuile
          icone={<OctagonPause className="size-6" />}
          titre="Arrêt machine"
          detail="La machine s'arrête (matière, réglage, panne…), ou elle repart."
          onClick={() => onChoix("arret")}
        />
      </div>
    </>
  );
}

/**
 * Les causes d'arrêt : de grandes tuiles colorées, choisies d'un doigt, parfois
 * ganté. Une liste FERMÉE — c'est elle qui rend le classement des causes juste.
 */
function ChoixCause({ onChoix, envoi }: { onChoix: (cause: string) => void; envoi: boolean }) {
  return (
    <div className="mt-6 grid grid-cols-2 gap-3">
      {CAUSES_D_ALEA.map((c) => (
        <button
          key={c.code}
          type="button"
          disabled={envoi}
          onClick={() => onChoix(c.code)}
          style={{ borderColor: c.couleur, background: `${c.couleur}14` }}
          className={`flex min-h-18 items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left text-lg font-bold text-ink transition-transform active:scale-95 disabled:opacity-40 ${
            c.code === "autre" ? "col-span-2 justify-center" : ""
          }`}
        >
          <span className="size-3 shrink-0 rounded-full" style={{ background: c.couleur }} />
          {c.libelle}
        </button>
      ))}
    </div>
  );
}

function Tuile({
  icone,
  titre,
  detail,
  onClick,
}: {
  icone: React.ReactNode;
  titre: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-4 rounded-2xl border border-line bg-surface-2 p-4 text-left transition-colors hover:border-accent hover:bg-accent-soft"
    >
      <span className="shrink-0 text-accent">{icone}</span>
      <span className="min-w-0">
        <span className="block text-lg font-bold text-ink">{titre}</span>
        <span className="block text-sm leading-snug text-ink-muted">{detail}</span>
      </span>
    </button>
  );
}

/**
 * La confirmation prend toute la place : elle doit se lire à trois mètres, sans
 * s'approcher.
 */
function Confirmation({ reponse }: { reponse: Reponse }) {
  const p = reponse.production;

  if (!reponse.ok || p?.etat === "refus") {
    const motif = p?.etat === "refus" ? p.motif : (reponse.motif ?? "Code non reconnu.");
    return (
      <div className="rounded-2xl border border-danger/30 bg-danger-soft p-8 text-center">
        <CircleAlert className="mx-auto mb-3 size-12 text-danger" />
        <p className="text-xl font-semibold text-danger">{motif}</p>
      </div>
    );
  }

  if (p) {
    const { titre, detail } = direProduction(p);
    return (
      <div className="rounded-2xl border border-ok/30 bg-ok/5 p-8 text-center">
        <Check className="mx-auto mb-3 size-12 text-ok" />
        <p className="text-2xl font-bold text-balance text-ink">{titre}</p>
        {detail && <p className="mt-2 text-base text-ink-muted">{detail}</p>}
      </div>
    );
  }

  const debut = reponse.sens === "arrivee";
  return (
    <div className="rounded-2xl border border-ok/30 bg-ok/5 p-8 text-center">
      <Check className="mx-auto mb-3 size-12 text-ok" />
      <p className="text-3xl font-bold text-ink">{reponse.nom}</p>
      <p className="mt-2 text-xl text-ok">
        {debut ? "Arrivée enregistrée" : "Départ enregistré"} à {reponse.heure}
      </p>
      {reponse.deja && (
        <p className="mt-3 text-sm text-ink-muted">
          C&apos;était déjà fait il y a moins de deux minutes — rien n&apos;a été
          compté deux fois.
        </p>
      )}
    </div>
  );
}

function direProduction(p: Production): { titre: string; detail?: string } {
  switch (p.etat) {
    case "demarree":
      return { titre: `${p.libelle} — démarrée`, detail: `à ${p.heure}` };
    case "masque_debut":
      return {
        titre: `${p.libelle} — tourne sans vous`,
        detail: `depuis ${p.heure}. Ce temps compte pour la production, pas pour vous.`,
      };
    case "masque_fin":
      return { titre: `${p.libelle} — machine arrêtée`, detail: `${p.duree} en temps masqué.` };
    case "arret_debut":
      return {
        titre: `${p.libelle} — à l'arrêt`,
        detail: `${p.cause}, depuis ${p.heure}. Quand elle repart, refaites le même geste.`,
      };
    case "arret_fin":
      return { titre: `${p.libelle} — repartie`, detail: `${p.duree} d'arrêt · ${p.cause}.` };
    case "terminee": {
      // ⚠️  Le pluriel est ÉCRIT, pas parenthésé. « 120 bonne(s) » se lit mal à
      //     trois mètres, et donne à un écran d'atelier l'air d'un brouillon.
      const b = p.bonnes ?? 0;
      const r = p.rebutees ?? 0;
      const pieces = r
        ? `${b} ${b > 1 ? "bonnes" : "bonne"} · ${r} ${r > 1 ? "rebutées" : "rebutée"}`
        : `${b} ${b > 1 ? "pièces" : "pièce"}`;
      const temps = p.efface ? "Moins d'une minute : pas d'heures comptées" : `${p.duree} pointées`;
      // Ce que la borne a achevé seule : la fiche, puis les pièces en stock.
      const a = p.acheve;
      const suite = !a?.ficheTerminee
        ? ""
        : a.declarees > 0
          ? ` Fiche terminée, ${a.declarees} ${a.declarees > 1 ? "pièces entrées" : "pièce entrée"} en stock.`
          : " Fiche terminée.";
      return { titre: `${p.libelle} — terminée`, detail: `${temps} · ${pieces}.${suite}` };
    }
    default:
      return { titre: p.libelle ?? "Enregistré" };
  }
}

/** Une touche : grande, et qui répond visiblement au doigt comme à la souris. */
function Touche({
  children,
  onClick,
  discrete,
  valide,
}: {
  children: React.ReactNode;
  onClick: () => void;
  discrete?: boolean;
  valide?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-18 rounded-2xl text-3xl font-semibold transition-colors active:scale-95 ${
        valide
          ? "bg-ok/10 text-ok hover:bg-ok/20"
          : discrete
            ? "text-ink-faint hover:bg-surface-hover"
            : "border border-line bg-surface-2 text-ink hover:bg-surface-hover"
      }`}
    >
      {children}
    </button>
  );
}
