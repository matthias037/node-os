"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Send, TriangleAlert, Users } from "lucide-react";

/**
 * Rédiger et expédier la lettre d'information.
 *
 * ── Pourquoi l'envoi tourne en boucle dans le navigateur ────────────────────
 *
 * ⚠️  La route ne sert qu'un lot par appel, parce qu'un envoi SMTP de deux
 *     cents messages dure plusieurs minutes et se ferait couper. C'est donc cet
 *     écran qui rappelle jusqu'à épuisement.
 *
 *     Conséquence à connaître, et dite à l'utilisateur : fermer l'onglet ARRÊTE
 *     l'expédition. Elle ne se perd pas — la campagne garde ce qui est parti, et
 *     rouvrir l'écran reprend là où l'on s'était arrêté — mais elle ne se
 *     termine pas toute seule.
 *
 * ── Ce que l'écran ne prétend jamais ────────────────────────────────────────
 *
 * Il n'affiche pas « envoyé » d'après un compteur local. Chaque lot rend
 * l'avancement RÉEL, relu en base, et c'est lui qui s'affiche. Un lot
 * entièrement en échec se voit donc immédiatement, au lieu d'être noyé dans une
 * barre de progression qui avance quand même.
 */

/**
 * L'ancien décompte global de la table de diffusion.
 *
 * ⚠️  Conservé dans la forme reçue, mais PLUS AFFICHÉ : il comptait toute la
 *     table, ce qui n'a plus de sens depuis que l'envoi se fait par public. Les
 *     compteurs viennent désormais de `publics`, un par population.
 */
interface EtatListe {
  actifs: number;
  desinscrits: number;
  dernierAjout: string | null;
}

interface Avancement {
  campagne: string;
  restants: number;
  envoyes: number;
  echecs: number;
}

type PublicCible = "inscrits" | "dirigeants" | "salaries" | "clients";

interface EtatPublic {
  pub: PublicCible;
  libelle: string;
  /** Joignables : le public, MOINS ceux qui se sont opposés. */
  joignables: number;
  desinscrits: number;
  /** Adresses encore absentes de la table de diffusion. */
  aInscrire: number;
}

interface EtatRecu {
  liste: EtatListe;
  /** Les quatre publics, chiffrés — pour choisir en connaissance de cause. */
  publics: EtatPublic[];
  public: PublicCible;
  campagne: Avancement | null;
  mailPret: boolean;
}

/**
 * L'état du serveur, hors du composant.
 *
 * Elle ne touche à aucun état React : l'effet qui l'appelle se lit donc d'un
 * coup — il attend, puis il écrit.
 */
async function lireEtat(
  campagne?: string | null,
  pub?: PublicCible,
): Promise<EtatRecu | null> {
  const p = new URLSearchParams();
  if (campagne) p.set("campagne", campagne);
  if (pub) p.set("public", pub);
  const q = p.toString() ? `?${p.toString()}` : "";
  try {
    const r = await fetch(`/api/admin/newsletter${q}`, { cache: "no-store" });
    return r.ok ? ((await r.json()) as EtatRecu) : null;
  } catch {
    return null;
  }
}

const CHAMP =
  "w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-accent";

/**
 * Identifiant de campagne dérivé de l'objet, une fois pour toutes.
 *
 * ⚠️  Figé au premier envoi, et non recalculé : c'est lui qui distingue « je
 *     reprends » de « j'envoie une nouvelle lettre ». Le recalculer à chaque
 *     appel ferait qu'une coquille corrigée entre deux lots créerait une
 *     nouvelle campagne — et réexpédierait à tous ceux déjà servis.
 */
function slug(objet: string): string {
  return (
    objet
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "lettre"
  );
}

export function NewsletterPanneau() {
  const [mailPret, setMailPret] = useState(true);

  const [objet, setObjet] = useState("");
  const [titre, setTitre] = useState("");
  const [corps, setCorps] = useState("");
  const [boutonLibelle, setBoutonLibelle] = useState("");
  const [boutonHref, setBoutonHref] = useState("");

  const [campagne, setCampagne] = useState<string | null>(null);
  const [progression, setProgression] = useState<Avancement | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [publics, setPublics] = useState<EtatPublic[]>([]);
  /**
   * Le public visé.
   *
   * ⚠️  « clients » par défaut, et non « inscrits ». La liste d'opt-in du site
   *     public est vide chez la plupart des installations — c'est justement le
   *     défaut qui faisait annoncer « 0 inscrit » sur une plateforme qui compte
   *     dix comptes clients. Le défaut doit désigner la population qui existe.
   */
  const [pub, setPub] = useState<PublicCible>("clients");

  const appliquer = useCallback((d: EtatRecu | null) => {
    if (!d) return;
    setPublics(d.publics ?? []);
    setMailPret(d.mailPret);
    if (d.campagne) setProgression(d.campagne);
  }, []);

  const charger = useCallback(
    async (pour?: string | null) => appliquer(await lireEtat(pour, pub)),
    [appliquer, pub],
  );

  // ⚠️  `setState` posé APRÈS l'attente, jamais dans le corps de l'effet :
  //     synchrone, il déclencherait un second rendu en cascade dès le montage.
  useEffect(() => {
    let annule = false;
    void lireEtat().then((d) => {
      if (!annule) appliquer(d);
    });
    return () => {
      annule = true;
    };
  }, [appliquer]);

  const paragraphes = corps
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const charge = useCallback(
    (id: string, essai: boolean) => ({
      campagne: id,
      objet,
      titre: titre || objet,
      paragraphes,
      boutonLibelle,
      boutonHref,
      essai,
      // Le public voyage AVEC la charge : le serveur le revalide, il ne fait
      // pas confiance à cette valeur.
      public: pub,
    }),
    [objet, titre, paragraphes, boutonLibelle, boutonHref, pub],
  );

  const envoyerEssai = useCallback(async () => {
    setEnCours(true);
    setErreur(null);
    setMessage(null);
    try {
      const r = await fetch("/api/admin/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(charge(slug(objet), true)),
      });
      const d = (await r.json()) as { destinataire?: string; error?: string };
      if (!r.ok) throw new Error(d.error ?? "L'essai n'est pas parti.");
      setMessage(`Essai envoyé à ${d.destinataire}. Relisez-le avant de diffuser.`);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "L'essai n'est pas parti.");
    } finally {
      setEnCours(false);
    }
  }, [charge, objet]);

  const diffuser = useCallback(async () => {
    const id = campagne ?? slug(objet);
    setCampagne(id);
    setEnCours(true);
    setErreur(null);
    setMessage(null);

    try {
      // Boucle par lots. Bornée par un garde-fou : sans lui, une route qui
      // rendrait toujours `restants > 0` ferait tourner cet écran indéfiniment.
      for (let tour = 0; tour < 400; tour += 1) {
        const r = await fetch("/api/admin/newsletter", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(charge(id, false)),
        });
        const d = (await r.json()) as Avancement & {
          termine?: boolean;
          error?: string;
          lot?: number;
        };
        if (!r.ok) throw new Error(d.error ?? "L'expédition a échoué.");

        setProgression(d);
        if (d.termine || (d.lot ?? 0) === 0) {
          setMessage(
            d.echecs > 0
              ? `Diffusion terminée : ${d.envoyes} reçus, ${d.echecs} en échec.`
              : `Diffusion terminée : ${d.envoyes} destinataires.`,
          );
          break;
        }
      }
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "L'expédition a échoué.");
    } finally {
      setEnCours(false);
      void charger(id);
    }
  }, [campagne, objet, charge, charger]);

  const choisi = publics.find((p) => p.pub === pub) ?? null;
  const pret = objet.trim() && paragraphes.length > 0 && mailPret;

  return (
    <section className="space-y-4 rounded-[var(--radius-card)] border border-line bg-surface p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">Lettre d&apos;information</h3>
        {choisi ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
            <Users className="size-3.5" />
            {/* ⚠️  Le nombre affiché est celui du PUBLIC RETENU, pas celui de la
                table entière. L'en-tête annonçait « 0 inscrit » alors que dix
                comptes clients existaient : elle ne comptait que la liste
                d'opt-in du site public. */}
            {choisi.joignables} destinataire{choisi.joignables > 1 ? "s" : ""}
            {choisi.desinscrits > 0 ? ` · ${choisi.desinscrits} désinscrit${choisi.desinscrits > 1 ? "s" : ""}` : ""}
          </span>
        ) : null}
      </div>

      {!mailPret ? (
        <p className="flex items-start gap-2 rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink-muted">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" />
          Aucun transport d&apos;e-mail n&apos;est configuré. Rien ne peut partir.
        </p>
      ) : null}

      {erreur ? (
        <p className="rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger">
          {erreur}
        </p>
      ) : null}
      {message ? (
        <p className="rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink">
          {message}
        </p>
      ) : null}

      <div className="space-y-3">
        <label className="block space-y-1">
          <span className="text-[13px] font-medium text-ink">Objet</span>
          <input
            value={objet}
            onChange={(e) => setObjet(e.target.value)}
            placeholder="Ce qui change dans NØDE OS ce mois-ci"
            className={CHAMP}
            disabled={enCours}
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[13px] font-medium text-ink">
            Titre affiché{" "}
            <span className="font-normal text-ink-faint">— l&apos;objet si vide</span>
          </span>
          <input
            value={titre}
            onChange={(e) => setTitre(e.target.value)}
            className={CHAMP}
            disabled={enCours}
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[13px] font-medium text-ink">Message</span>
          <span className="block text-xs text-ink-muted">
            Une ligne vide sépare deux paragraphes. Le texte part tel quel : pas
            de mise en forme, et les balises HTML s&apos;afficheront en toutes
            lettres.
          </span>
          <textarea
            rows={10}
            value={corps}
            onChange={(e) => setCorps(e.target.value)}
            className={`${CHAMP} resize-y`}
            disabled={enCours}
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-[13px] font-medium text-ink">Bouton — libellé</span>
            <input
              value={boutonLibelle}
              onChange={(e) => setBoutonLibelle(e.target.value)}
              placeholder="Découvrir"
              className={CHAMP}
              disabled={enCours}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[13px] font-medium text-ink">
              Bouton — adresse{" "}
              <span className="font-normal text-ink-faint">https uniquement</span>
            </span>
            <input
              value={boutonHref}
              onChange={(e) => setBoutonHref(e.target.value)}
              placeholder="https://node-os.fr/"
              className={CHAMP}
              disabled={enCours}
            />
          </label>
        </div>
      </div>

      {progression ? (
        <div className="space-y-1.5 rounded-xl border border-line bg-surface-2 px-4 py-3">
          <p className="text-[13px] text-ink">
            Campagne « {progression.campagne} » — {progression.envoyes} envoyés,{" "}
            {progression.restants} restants
            {progression.echecs > 0 ? `, ${progression.echecs} en échec` : ""}
          </p>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-500"
              style={{
                width: `${Math.round(
                  (progression.envoyes /
                    Math.max(progression.envoyes + progression.restants, 1)) *
                    100,
                )}%`,
              }}
            />
          </div>
        </div>
      ) : null}

      {/* ── À QUI ─────────────────────────────────────────────────────────
          Le choix est fait AVANT d'écrire : une annonce de facturation ne
          s'adresse pas aux mêmes personnes qu'une nouveauté d'écran, et le
          savoir change le texte qu'on rédige. */}
      {publics.length > 0 ? (
        <fieldset className="space-y-2 rounded-xl border border-line bg-surface-2 p-3">
          <legend className="px-1 text-[11px] font-semibold text-ink">
            À qui l&apos;envoyer
          </legend>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {publics.map((p) => (
              <label
                key={p.pub}
                className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 transition-colors ${
                  pub === p.pub
                    ? "border-accent bg-accent-soft"
                    : "border-line bg-surface hover:bg-surface-hover"
                }`}
              >
                <input
                  type="radio"
                  name="public-newsletter"
                  checked={pub === p.pub}
                  onChange={() => {
                    setPub(p.pub);
                    // ⚠️  La campagne en cours est ABANDONNÉE au changement de
                    //     public : « restants » se compte sur une population,
                    //     et le reprendre sur une autre servirait des gens que
                    //     la campagne précédente n'avait jamais visés.
                    setCampagne(null);
                    setProgression(null);
                  }}
                  disabled={enCours}
                  className="mt-0.5 size-3.5 shrink-0 accent-[var(--accent-strong,#2563eb)]"
                />
                <span className="min-w-0">
                  <span className="block text-[12px] font-medium text-ink">
                    {p.libelle}
                  </span>
                  <span className="block text-[11px] tabular-nums text-ink-muted">
                    {p.joignables === 0
                      ? "aucun destinataire"
                      : `${p.joignables} destinataire${p.joignables > 1 ? "s" : ""}`}
                    {p.desinscrits > 0 ? ` · ${p.desinscrits} opposé${p.desinscrits > 1 ? "s" : ""}` : ""}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <p className="px-1 text-[11px] leading-relaxed text-ink-faint">
            Une personne qui s&apos;est désinscrite ne reçoit plus rien, quel que
            soit le public choisi — et se retrouver dans un public ne la
            réinscrit jamais.
          </p>
        </fieldset>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void envoyerEssai()}
          disabled={!pret || enCours}
          className="rounded-xl border border-line bg-surface-2 px-3.5 py-2 text-[13px] font-medium text-ink transition-colors hover:bg-surface-hover disabled:opacity-50"
        >
          M&apos;envoyer un essai
        </button>
        <button
          type="button"
          onClick={() => void diffuser()}
          disabled={!pret || enCours || (choisi?.joignables ?? 0) === 0}
          className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-[13px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-50"
        >
          {enCours ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
          {campagne
            ? "Reprendre la diffusion"
            : `Diffuser à ${choisi?.joignables ?? 0} destinataire${(choisi?.joignables ?? 0) > 1 ? "s" : ""}`}
        </button>
      </div>

      {/* Dit AVANT de cliquer. L'envoi vit dans cet onglet : le fermer
          l'interrompt. Rien n'est perdu — la reprise repart d'où l'on s'est
          arrêté — mais rien ne se termine tout seul. */}
      <p className="text-xs leading-relaxed text-ink-muted">
        L&apos;expédition se fait par lots depuis cet onglet, avec une pause entre
        chaque message pour ménager notre boîte d&apos;envoi. Gardez la page
        ouverte : la fermer met en pause, et rouvrir cet écran reprend là où
        vous vous étiez arrêté — sans jamais réexpédier à ceux déjà servis.
      </p>
    </section>
  );
}
