"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Boxes,
  Briefcase,
  CalendarRange,
  Check,
  CheckCircle2,
  Clock,
  Factory,
  FileText,
  Hammer,
  Landmark,
  Loader2,
  Receipt,
  Sparkles,
  Store,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";
import {
  ACTIVITES,
  BESOINS,
  CRENEAUX_MAX,
  ECHEANCES,
  EFFECTIFS,
  LONGUEURS,
  MOMENTS,
  OUTILS,
  type ChoixDemo,
} from "@/config/demo";
import { creneauEnClair, joursProposes, jourEnClair, type Creneau } from "@/lib/demo/demande";

/**
 * « Réserver une démo » — un panneau à la fois, des tuiles, peu de texte
 * (16/10/2026). Les choix viennent de `config/demo.ts` ; le serveur les relit
 * tous (`lib/demo/demande.ts`). Rien n'est envoyé avant le dernier écran.
 */

const ICONES_ACTIVITE: Record<string, LucideIcon> = {
  batiment: Hammer,
  industrie: Factory,
  services: Briefcase,
  commerce: Store,
  transport: Truck,
  autre: Sparkles,
};

const ICONES_BESOIN: Record<string, LucideIcon> = {
  "devis-factures": FileText,
  "facture-electronique": Receipt,
  crm: Users,
  rh: Clock,
  projets: CalendarRange,
  atelier: Boxes,
  marches: Landmark,
  ia: Bot,
};

const ETAPES = ["Activité", "Équipe", "Besoins", "Aujourd'hui", "Créneaux", "Coordonnées"] as const;

/** Sur quel écran se trouve chaque champ : une erreur du serveur y ramène. */
const ECRAN_DU_CHAMP: Record<string, number> = {
  activite: 0,
  effectif: 1,
  besoins: 2,
  outil: 3,
  echeance: 3,
  creneaux: 4,
};

interface Reponses {
  activite: string;
  metier: string;
  effectif: string;
  besoins: string[];
  outil: string;
  echeance: string;
  creneaux: Creneau[];
  prenom: string;
  nom: string;
  entreprise: string;
  email: string;
  telephone: string;
  codePostal: string;
  ville: string;
  message: string;
  site_web: string;
}

const VIDE: Reponses = {
  activite: "",
  metier: "",
  effectif: "",
  besoins: [],
  outil: "",
  echeance: "",
  creneaux: [],
  prenom: "",
  nom: "",
  entreprise: "",
  email: "",
  telephone: "",
  codePostal: "",
  ville: "",
  message: "",
  site_web: "",
};

function Tuile({
  choix,
  actif,
  onClick,
  icone: Icone,
}: {
  choix: ChoixDemo;
  actif: boolean;
  onClick: () => void;
  icone?: LucideIcon;
}) {
  return (
    <button
      type="button"
      aria-pressed={actif}
      onClick={onClick}
      className={`flex min-h-[3.5rem] items-center gap-3 rounded-xl border px-4 py-3 text-left text-[14px] font-medium transition-colors ${
        actif
          ? "border-accent bg-accent-soft text-[var(--color-accent-strong)]"
          : "border-line bg-surface text-ink hover:border-line-strong"
      }`}
    >
      {Icone ? <Icone className={`size-5 shrink-0 ${actif ? "" : "text-ink-faint"}`} /> : null}
      <span className="flex-1">{choix.libelle}</span>
      {actif ? <Check className="size-4 shrink-0" /> : null}
    </button>
  );
}

function Champ({
  libelle,
  valeur,
  onChange,
  type = "text",
  requis,
  max,
  autoComplete,
  erreur,
  sansMention,
}: {
  /** Pas de « (facultatif) » : une colonne étroite le mettait sur deux lignes. */
  sansMention?: boolean;
  libelle: string;
  valeur: string;
  onChange: (v: string) => void;
  type?: string;
  requis?: boolean;
  max: number;
  autoComplete?: string;
  erreur?: string;
}) {
  return (
    <label className="grid gap-1.5 text-[13px] font-medium text-ink">
      <span>
        {libelle}
        {requis || sansMention ? null : <span className="font-normal text-ink-faint"> (facultatif)</span>}
      </span>
      <input
        type={type}
        value={valeur}
        maxLength={max}
        required={requis}
        autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={erreur ? true : undefined}
        className={`w-full rounded-lg border bg-surface px-3 py-2.5 text-[14px] text-ink outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/20 ${
          erreur ? "border-[var(--color-danger)]" : "border-line"
        }`}
      />
      {erreur ? <span className="text-[12px] font-normal text-[var(--color-danger)]">{erreur}</span> : null}
    </label>
  );
}

export function ReservationDemo({ origine }: { origine: string }) {
  const [etape, setEtapeBrute] = useState(0);
  const racine = useRef<HTMLDivElement>(null);
  // Le haut du formulaire revient sous les yeux à chaque écran : après la
  // longue liste des créneaux, l'écran suivant commençait hors de la vue.
  const remonter = () =>
    requestAnimationFrame(() => {
      const haut = racine.current?.getBoundingClientRect().top ?? 0;
      if (haut < 80) racine.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  const setEtape = (n: number | ((e: number) => number)) => {
    setEtapeBrute(n);
    remonter();
  };
  const [r, setR] = useState<Reponses>(VIDE);
  const [erreurs, setErreurs] = useState<Record<string, string>>({});
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const [fini, setFini] = useState(false);
  // L'heure d'ouverture : le serveur écarte un envoi trop rapide pour un humain.
  const [ouvertA] = useState(() => Date.now());
  // Les jours ne se calculent qu'à l'écran des créneaux — jamais au rendu du
  // serveur, dont l'horloge et le fuseau ne sont pas ceux du visiteur.
  const jours = useMemo(() => (etape === 4 ? joursProposes(new Date()) : []), [etape]);

  const poser = <K extends keyof Reponses>(cle: K, valeur: Reponses[K]) => setR((x) => ({ ...x, [cle]: valeur }));
  const choisirEtAvancer = <K extends keyof Reponses>(cle: K, valeur: Reponses[K]) => {
    poser(cle, valeur);
    setEtape((e) => e + 1);
  };

  const basculerBesoin = (b: string) =>
    poser("besoins", r.besoins.includes(b) ? r.besoins.filter((x) => x !== b) : [...r.besoins, b]);

  const creneauChoisi = (c: Creneau) => r.creneaux.some((x) => x.date === c.date && x.moment === c.moment);
  const basculerCreneau = (c: Creneau) => {
    if (creneauChoisi(c)) poser("creneaux", r.creneaux.filter((x) => !(x.date === c.date && x.moment === c.moment)));
    else if (r.creneaux.length < CRENEAUX_MAX) poser("creneaux", [...r.creneaux, c]);
  };

  const peutAvancer =
    (etape === 0 && r.activite !== "") ||
    (etape === 2 && r.besoins.length > 0) ||
    (etape === 3 && r.outil !== "" && r.echeance !== "") ||
    (etape === 4 && r.creneaux.length > 0);

  async function envoyer() {
    setEnvoi(true);
    setRefus(null);
    setErreurs({});
    try {
      const reponse = await fetch("/api/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...r, ouvertA, origine }),
      });
      const data = (await reponse.json().catch(() => ({}))) as { error?: string; erreurs?: Record<string, string> };
      if (!reponse.ok) {
        if (data.erreurs) {
          setErreurs(data.erreurs);
          const ecrans = Object.keys(data.erreurs).map((c) => ECRAN_DU_CHAMP[c]).filter((n) => n !== undefined);
          if (ecrans.length > 0) setEtape(Math.min(...ecrans));
        }
        setRefus(data.error ?? "La demande n'a pas pu partir. Réessayez dans un instant.");
        return;
      }
      setFini(true);
      remonter();
    } catch {
      setRefus("La demande n'a pas pu partir. Vérifiez votre connexion et réessayez.");
    } finally {
      setEnvoi(false);
    }
  }

  if (fini) {
    return (
      <div ref={racine} className="grid scroll-mt-24 justify-items-center gap-4 py-10 text-center">
        <CheckCircle2 className="size-12 text-[var(--color-ok)]" />
        <h2 className="text-2xl font-semibold tracking-tight text-ink">C&apos;est noté, {r.prenom} !</h2>
        <p className="max-w-md text-[15px] text-ink-muted">
          Je vous confirme l&apos;horaire sous un jour ouvré, par téléphone ou par e-mail. Vous avez proposé :
        </p>
        <ul className="grid gap-1.5 text-[14px] font-medium text-ink">
          {r.creneaux.map((c) => (
            <li key={`${c.date}-${c.moment}`}>{creneauEnClair(c)}</li>
          ))}
        </ul>
        <p className="text-[13px] text-ink-faint">Un récapitulatif vient de partir à {r.email}.</p>
        <Link href="/" className="mt-2 text-[14px] font-medium text-accent underline-offset-2 hover:underline">
          Revenir à l&apos;accueil
        </Link>
      </div>
    );
  }

  return (
    <div ref={racine} className="grid scroll-mt-24 gap-6">
      {/* La progression : six pastilles, celle d'aujourd'hui en couleur. */}
      <ol className="grid grid-cols-6 gap-1.5" aria-label="Étapes">
        {ETAPES.map((nom, i) => (
          <li key={nom} aria-current={i === etape ? "step" : undefined} className="grid gap-1">
            <span className={`h-1.5 rounded-full ${i <= etape ? "bg-accent" : "bg-line"}`} />
            <span className={`hidden text-[11px] sm:block ${i === etape ? "font-semibold text-ink" : "text-ink-faint"}`}>{nom}</span>
          </li>
        ))}
      </ol>

      {etape === 0 ? (
        <section className="grid gap-4">
          <h2 className="text-xl font-semibold tracking-tight text-ink">Votre activité ?</h2>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {ACTIVITES.map((a) => (
              <Tuile key={a.valeur} choix={a} icone={ICONES_ACTIVITE[a.valeur]} actif={r.activite === a.valeur} onClick={() => poser("activite", a.valeur)} />
            ))}
          </div>
          <Champ libelle="Votre métier, en quelques mots" valeur={r.metier} onChange={(v) => poser("metier", v)} max={LONGUEURS.metier} />
        </section>
      ) : null}

      {etape === 1 ? (
        <section className="grid gap-4">
          <h2 className="text-xl font-semibold tracking-tight text-ink">Combien êtes-vous ?</h2>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {EFFECTIFS.map((e) => (
              <Tuile key={e.valeur} choix={e} actif={r.effectif === e.valeur} onClick={() => choisirEtAvancer("effectif", e.valeur)} />
            ))}
          </div>
        </section>
      ) : null}

      {etape === 2 ? (
        <section className="grid gap-4">
          <h2 className="text-xl font-semibold tracking-tight text-ink">
            Qu&apos;aimeriez-vous voir ? <span className="text-[14px] font-normal text-ink-faint">Plusieurs choix possibles</span>
          </h2>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {BESOINS.map((b) => (
              <Tuile key={b.valeur} choix={b} icone={ICONES_BESOIN[b.valeur]} actif={r.besoins.includes(b.valeur)} onClick={() => basculerBesoin(b.valeur)} />
            ))}
          </div>
        </section>
      ) : null}

      {etape === 3 ? (
        <section className="grid gap-5">
          <div className="grid gap-3">
            <h2 className="text-xl font-semibold tracking-tight text-ink">Aujourd&apos;hui, vous utilisez…</h2>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {OUTILS.map((o) => (
                <Tuile key={o.valeur} choix={o} actif={r.outil === o.valeur} onClick={() => poser("outil", o.valeur)} />
              ))}
            </div>
          </div>
          <div className="grid gap-3">
            <h2 className="text-xl font-semibold tracking-tight text-ink">Pour quand ?</h2>
            <div className="grid grid-cols-2 gap-2.5">
              {ECHEANCES.map((e) => (
                <Tuile key={e.valeur} choix={e} actif={r.echeance === e.valeur} onClick={() => poser("echeance", e.valeur)} />
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {etape === 4 ? (
        <section className="grid gap-4">
          <h2 className="text-xl font-semibold tracking-tight text-ink">
            Deux créneaux qui vous arrangent{" "}
            <span className="text-[14px] font-normal text-ink-faint">
              {r.creneaux.length}/{CRENEAUX_MAX} choisi{r.creneaux.length > 1 ? "s" : ""}
            </span>
          </h2>
          <p className="text-[13px] text-ink-muted">
            Trente minutes en visio, le matin ({MOMENTS[0].heures}) ou l&apos;après-midi ({MOMENTS[1].heures}). Je vous
            confirme l&apos;horaire exact.
          </p>
          <ul className="grid gap-2">
            {jours.map((jour) => (
              <li key={jour} className="grid gap-2 rounded-xl border border-line bg-surface px-3 py-2 sm:flex sm:items-center">
                <span className="text-[14px] font-medium text-ink first-letter:uppercase sm:flex-1">{jourEnClair(jour)}</span>
                {/* Le jour, puis ses deux moments côte à côte — sur une ligne dès sm. */}
                <div className="flex gap-2">
                {MOMENTS.map((m) => {
                  const c = { date: jour, moment: m.valeur } as Creneau;
                  const actif = creneauChoisi(c);
                  const plein = !actif && r.creneaux.length >= CRENEAUX_MAX;
                  return (
                    <button
                      key={m.valeur}
                      type="button"
                      aria-pressed={actif}
                      disabled={plein}
                      onClick={() => basculerCreneau(c)}
                      className={`rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                        actif ? "border-accent bg-accent text-white" : "border-line text-ink-muted hover:border-line-strong hover:text-ink"
                      }`}
                    >
                      {m.libelle}{" "}
                      {/* Au téléphone, les heures sont dites au-dessus : les deux boutons tiennent sur une ligne. */}
                      <span className={`hidden sm:inline ${actif ? "text-white/80" : "text-ink-faint"}`}>{m.heures}</span>
                    </button>
                  );
                })}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {etape === 5 ? (
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void envoyer();
          }}
        >
          <h2 className="text-xl font-semibold tracking-tight text-ink">Vos coordonnées</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Champ libelle="Prénom" requis valeur={r.prenom} onChange={(v) => poser("prenom", v)} max={LONGUEURS.nom} autoComplete="given-name" erreur={erreurs.prenom} />
            <Champ libelle="Nom" requis valeur={r.nom} onChange={(v) => poser("nom", v)} max={LONGUEURS.nom} autoComplete="family-name" erreur={erreurs.nom} />
            <Champ libelle="Entreprise" requis valeur={r.entreprise} onChange={(v) => poser("entreprise", v)} max={LONGUEURS.entreprise} autoComplete="organization" erreur={erreurs.entreprise} />
            <Champ libelle="Téléphone" requis type="tel" valeur={r.telephone} onChange={(v) => poser("telephone", v)} max={LONGUEURS.telephone} autoComplete="tel" erreur={erreurs.telephone} />
            <Champ libelle="E-mail professionnel" requis type="email" valeur={r.email} onChange={(v) => poser("email", v)} max={LONGUEURS.email} autoComplete="email" erreur={erreurs.email} />
            <div className="grid grid-cols-[7rem_1fr] gap-3">
              <Champ libelle="Code postal" sansMention valeur={r.codePostal} onChange={(v) => poser("codePostal", v)} max={5} autoComplete="postal-code" />
              <Champ libelle="Ville" valeur={r.ville} onChange={(v) => poser("ville", v)} max={LONGUEURS.ville} autoComplete="address-level2" />
            </div>
          </div>
          <label className="grid gap-1.5 text-[13px] font-medium text-ink">
            <span>
              Un mot sur votre besoin <span className="font-normal text-ink-faint">(facultatif)</span>
            </span>
            <textarea
              value={r.message}
              maxLength={LONGUEURS.message}
              rows={3}
              onChange={(e) => poser("message", e.target.value)}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2.5 text-[14px] text-ink outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/20"
            />
          </label>
          {/* Le champ piège : invisible pour une personne, rempli par un robot. */}
          <input
            type="text"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden
            value={r.site_web}
            onChange={(e) => poser("site_web", e.target.value)}
            className="absolute left-[-10000px] h-px w-px opacity-0"
            name="site_web"
          />
          <p className="text-[12px] leading-relaxed text-ink-faint">
            Vos réponses servent à préparer cette démonstration et à vous recontacter. Elles sont conservées trois ans
            après votre demande.{" "}
            <Link href="/politique-confidentialite" className="underline underline-offset-2 hover:text-ink">
              Vos droits
            </Link>
            .
          </p>
          {refus ? (
            <p role="alert" className="rounded-xl border border-[var(--color-danger)]/40 bg-[var(--color-danger-soft)] px-4 py-3 text-[13px] text-ink">
              {refus}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={envoi}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-5 py-3 text-[15px] font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-60"
          >
            {envoi ? <Loader2 className="size-4 animate-spin" /> : null}
            {envoi ? "Envoi…" : "Envoyer ma demande"}
          </button>
        </form>
      ) : null}

      {/* Revenir, et avancer quand l'écran ne le fait pas tout seul. */}
      <div className="flex items-center justify-between gap-3">
        {etape > 0 ? (
          <button
            type="button"
            onClick={() => setEtape((e) => e - 1)}
            className="inline-flex items-center gap-1.5 text-[14px] font-medium text-ink-muted hover:text-ink"
          >
            <ArrowLeft className="size-4" />
            Retour
          </button>
        ) : (
          <span />
        )}
        {etape < 5 && etape !== 1 ? (
          <button
            type="button"
            disabled={!peutAvancer}
            onClick={() => setEtape((e) => e + 1)}
            className="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            Continuer
            <ArrowRight className="size-4" />
          </button>
        ) : null}
      </div>
      {etape < 5 && Object.keys(erreurs).length > 0 && refus ? (
        <p role="alert" className="text-[13px] text-[var(--color-danger)]">
          {Object.values(erreurs)[0]}
        </p>
      ) : null}
    </div>
  );
}
