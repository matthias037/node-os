"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Folder,
  Rows3,
  Inbox,
  Link2,
  Mail,
  MailOpen,
  Paperclip,
  Send,
  Trash2,
  ShieldAlert,
} from "lucide-react";
import type { MessageResume, VueMail } from "@/lib/mail/messages";
import {
  CATEGORIES,
  LIBELLES_CATEGORIES,
  type CategorieMail,
} from "@/lib/mail/tri-regles";
import { RechercheMessages } from "@/components/mail/recherche-messages";
import { ChoixDossier, EnteteDossier, type DossierAffiche } from "@/components/mail/dossiers";
import { Etoile } from "@/components/mail/etoile";
import { Avatar } from "@/components/mail/avatar";

/**
 * La colonne des messages.
 *
 * ── Pourquoi pas d'extrait du corps ─────────────────────────────────────────
 *
 * Les clients de messagerie affichent une première ligne du message, et elle
 * manque ici. Ce n'est pas un oubli : Frappe ne stocke aucun résumé, et le
 * corps complet est dans `content`. L'ajouter à la requête de liste ferait
 * transiter cinquante corps HTML entiers — souvent plusieurs dizaines de
 * kilo-octets chacun — pour n'afficher qu'une ligne de chacun.
 *
 * ⚠️  Le calculer à la relève dans une colonne dédiée serait la bonne réponse,
 *     et elle demande une migration côté Frappe. En attendant, mieux vaut une
 *     liste rapide et honnête qu'un extrait payé au prix fort.
 *
 * ── Pourquoi ce composant est passé côté CLIENT ─────────────────────────────
 *
 * La sélection multiple est un état qui n'existe que dans le navigateur : rien
 * ne la persiste, rien ne la partage. Un composant serveur ne peut pas la
 * porter, et la découper — liste au serveur, cases au client — ne marche pas :
 * l'état vit dans l'enveloppe, les cases dans chaque ligne, et un composant
 * client ne peut pas injecter d'état dans des enfants rendus par le serveur.
 *
 * Le coût est celui du rendu de la liste dans le paquet du navigateur. Il est
 * modeste, et il n'emporte AUCUNE donnée de plus : les messages voyageaient
 * déjà en propriétés.
 */
export function ListeMessages({
  messages,
  total,
  page,
  parPage,
  boite,
  vue,
  categorie,
  recherche,
  selection,
  suivis,
  dossiers = [],
  dossierActif = null,
  nouveaux,
}: {
  messages: MessageResume[];
  total: number;
  page: number;
  parPage: number;
  boite: string | null;
  vue: VueMail;
  /**
   * L'onglet de la réception. `null` = « Tous ».
   *
   * Le tri est automatique (voir `lib/mail/tri-regles.ts`) ; l'onglet ne fait
   * que filtrer. Un message pas encore classé est en Principale.
   */
  categorie: CategorieMail | null;
  recherche: string;
  selection: string | null;
  /** Identifiants des messages que CETTE personne suit. */
  suivis: string[];
  /** Les dossiers des boîtes de la personne (18/10/2026). */
  dossiers?: DossierAffiche[];
  /** Le dossier ouvert, avec la vue « dossier ». */
  dossierActif?: { id: string; nom: string; boiteLibelle: string } | null;
  /** Identifiants des messages que CETTE personne n'a pas encore ouverts. */
  nouveaux: string[];
}) {
  const router = useRouter();
  const [coches, setCoches] = useState<string[]>([]);
  const [enCours, setEnCours] = useState(false);
  const [avis, setAvis] = useState<string | null>(null);
  const [rangement, setRangement] = useState(false);
  const [choixDossier, setChoixDossier] = useState(false);
  const [memoriser, setMemoriser] = useState(true);
  const [, demarrer] = useTransition();

  const suivisSet = new Set(suivis);
  const nouveauxSet = new Set(nouveaux);
  const idsAffiches = messages.map((m) => m.id);

  // ── La sélection est vidée dès que la LISTE change ──────────────────────
  //
  // Changement de vue, de page, de recherche. Sans cela, cocher trois messages
  // puis passer à la page suivante laisserait une sélection INVISIBLE : le clic
  // sur « Corbeille » déplacerait trois messages que l'on ne voit plus.
  //
  // ⚠️  Ajusté PENDANT LE RENDU, et non dans un `useEffect`. Un effet aurait
  //     d'abord peint la nouvelle liste avec l'ancienne sélection, puis
  //     re-rendu — un clignotement, et surtout une fenêtre où la barre d'actions
  //     porte sur des messages absents de l'écran. C'est le motif que React
  //     recommande pour réinitialiser un état sur changement de propriété.
  const empreinte = idsAffiches.join(",");
  const [empreintePrecedente, setEmpreintePrecedente] = useState(empreinte);
  if (empreinte !== empreintePrecedente) {
    setEmpreintePrecedente(empreinte);
    setCoches([]);
  }
  // ⚠️  L'AVIS, lui, ne s'efface qu'au changement d'endroit (vue, onglet, page,
  //     recherche). Après un rangement, `router.refresh()` change la liste —
  //     et effaçait « 3 messages rangés, retenu pour 2 expéditeurs » avant
  //     qu'on ait pu le lire.
  const endroit = `${vue}|${categorie ?? "tous"}|${page}|${recherche}`;
  const [endroitPrecedent, setEndroitPrecedent] = useState(endroit);
  if (endroit !== endroitPrecedent) {
    setEndroitPrecedent(endroit);
    setAvis(null);
    setRangement(false);
  }

  const lien = (params: Record<string, string | number | null>) => {
    const p = new URLSearchParams();
    if (boite) p.set("boite", boite);
    if (vue !== "reception") p.set("vue", vue);
    if (dossierActif) p.set("dossier", dossierActif.id);
    // ⚠️  L'onglet voyage dans l'adresse comme le reste : ouvrir un message ne
    //     doit pas faire retomber la liste sur « Principale ». « tous » est écrit
    //     en clair — son absence veut dire Principale, pas Tous.
    if (vue === "reception") p.set("cat", categorie ?? "tous");
    if (recherche) p.set("q", recherche);
    for (const [k, v] of Object.entries(params)) {
      if (v === null || v === "") p.delete(k);
      else p.set(k, String(v));
    }
    const q = p.toString();
    return q ? `/mail?${q}` : "/mail";
  };

  const dernierePage = total > 0 ? Math.ceil(total / parPage) : 1;
  const toutCoche =
    idsAffiches.length > 0 && coches.length === idsAffiches.length;

  async function deplacer(etat: "Open" | "Trash" | "Spam", libelle: string) {
    if (coches.length === 0 || enCours) return;
    setEnCours(true);
    setAvis(null);
    try {
      const r = await fetch("/api/mail/marquage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ etat, messages: coches }),
      });
      const d = (await r.json()) as {
        faits?: number;
        ignores?: number;
        error?: string;
      };
      if (!r.ok) throw new Error(d.error ?? "Le déplacement a échoué.");

      // ⚠️  On annonce les DEUX nombres. Dire « 20 déplacés » quand trois l'ont
      //     été laisserait croire la boîte rangée, et l'écart ne se découvrirait
      //     qu'en la rouvrant.
      const faits = d.faits ?? 0;
      setAvis(
        d.ignores
          ? `${faits} message${faits > 1 ? "s" : ""} ${libelle}, ${d.ignores} ignoré${d.ignores > 1 ? "s" : ""}.`
          : `${faits} message${faits > 1 ? "s" : ""} ${libelle}.`,
      );
      setCoches([]);
      demarrer(() => router.refresh());
    } catch (e) {
      setAvis(e instanceof Error ? e.message : "Le déplacement a échoué.");
    } finally {
      setEnCours(false);
    }
  }

  /**
   * « Marquer comme lu » / « comme non lu ». Un état PERSONNEL : les collègues
   * qui relèvent la même boîte ne le voient pas.
   *
   * ⚠️  Remettre en non lu le message OUVERT referme le panneau : l'écran le
   *     marquerait aussitôt lu de nouveau, puisqu'il l'affiche.
   */
  async function marquerLu(lu: boolean) {
    if (coches.length === 0 || enCours) return;
    setEnCours(true);
    setAvis(null);
    try {
      const r = await fetch("/api/mail/marquage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ geste: "lecture", lu, messages: coches }),
      });
      const d = (await r.json()) as { faits?: number; ignores?: number; error?: string };
      if (!r.ok) throw new Error(d.error ?? "Le marquage a échoué.");

      const faits = d.faits ?? 0;
      const etat = lu ? "lu" : "non lu";
      setAvis(
        `${faits} message${faits > 1 ? "s" : ""} marqué${faits > 1 ? "s" : ""} ${etat}` +
          (d.ignores ? `, ${d.ignores} ignoré${d.ignores > 1 ? "s" : ""}.` : "."),
      );
      const fermer = !lu && selection !== null && coches.includes(selection);
      setCoches([]);
      demarrer(() => (fermer ? router.push(lien({ message: null })) : router.refresh()));
    } catch (e) {
      setAvis(e instanceof Error ? e.message : "Le marquage a échoué.");
    } finally {
      setEnCours(false);
    }
  }

  async function ranger(cible: CategorieMail) {
    if (coches.length === 0 || enCours) return;
    setEnCours(true);
    setAvis(null);
    try {
      const r = await fetch("/api/mail/marquage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          geste: "categorie",
          categorie: cible,
          messages: coches,
          memoriser,
        }),
      });
      const d = (await r.json()) as {
        faits?: number;
        ignores?: number;
        regles?: number;
        nonMemorisables?: number;
        error?: string;
      };
      if (!r.ok) throw new Error(d.error ?? "Le rangement a échoué.");

      const faits = d.faits ?? 0;
      const ou = LIBELLES_CATEGORIES[cible].libelle;
      setAvis(
        `${faits} message${faits > 1 ? "s" : ""} rangé${faits > 1 ? "s" : ""} dans ${ou}` +
          (d.ignores
            ? `, ${d.ignores} ignoré${d.ignores > 1 ? "s" : ""}`
            : "") +
          // ⚠️  On dit ce que « retenir » a VRAIMENT fait : le nombre
          //     d'expéditeurs, et que leurs autres messages suivent. Sans cette
          //     phrase, voir dix messages changer d'onglet après en avoir coché
          //     un seul passerait pour un défaut.
          (d.regles
            ? `. Retenu pour ${d.regles} expéditeur${d.regles > 1 ? "s" : ""} : leurs autres messages suivent.`
            : ".") +
          // Une adresse de réponse qui change à chaque fil (« reply+abc@… ») ne
          // porte pas de règle : elle ne reviendra jamais. On le dit plutôt que
          // de laisser croire qu'une règle existe.
          (d.nonMemorisables
            ? ` ${d.nonMemorisables} expéditeur${d.nonMemorisables > 1 ? "s ont" : " a"} une adresse qui change à chaque message : pas de règle pour ${d.nonMemorisables > 1 ? "eux" : "lui"}.`
            : ""),
      );
      setCoches([]);
      setRangement(false);
      demarrer(() => router.refresh());
    } catch (e) {
      setAvis(e instanceof Error ? e.message : "Le rangement a échoué.");
    } finally {
      setEnCours(false);
    }
  }

  /** Range les messages cochés dans un dossier — ou les en sort (`null`). */
  async function rangerDossier(cible: DossierAffiche | null) {
    if (coches.length === 0 || enCours) return;
    setEnCours(true);
    setAvis(null);
    try {
      const r = await fetch("/api/mail/marquage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ geste: "dossier", dossier: cible?.id ?? null, messages: coches }),
      });
      const d = (await r.json().catch(() => ({}))) as { faits?: number; ignores?: number; error?: string };
      if (!r.ok) throw new Error(d.error ?? "Le rangement a échoué.");
      const faits = d.faits ?? 0;
      // Les deux nombres, comme partout : un message d'une autre boîte que le
      // dossier est écarté, et on le dit.
      setAvis(
        `${faits} message${faits > 1 ? "s" : ""} ${cible ? `rangé${faits > 1 ? "s" : ""} dans « ${cible.nom} »` : `remis en réception`}` +
          (d.ignores
            ? `, ${d.ignores} ignoré${d.ignores > 1 ? "s" : ""}${cible ? " (d'une autre boîte que le dossier)" : ""}.`
            : "."),
      );
      setCoches([]);
      setChoixDossier(false);
      demarrer(() => router.refresh());
    } catch (e) {
      setAvis(e instanceof Error ? e.message : "Le rangement a échoué.");
    } finally {
      setEnCours(false);
    }
  }

  const onglets: {
    id: CategorieMail | null;
    libelle: string;
    detail: string;
  }[] = [
    ...CATEGORIES.map((c) => ({ id: c, ...LIBELLES_CATEGORIES[c] })),
    { id: null, libelle: "Tous", detail: "Tous les messages reçus, sans tri" },
  ];

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line p-3">
        <RechercheMessages boite={boite} vue={vue} dossier={dossierActif?.id ?? null} valeurInitiale={recherche} />
        {total > 0 ? (
          <p className="mt-2 px-1 text-[11px] font-medium tabular-nums text-ink-muted">
            {/* La forme de Gmail : « 1-50 sur 5 247 ». Elle dit d'un coup où
                l'on est et combien il en reste, ce qu'un simple total ne dit
                pas. */}
            {(page - 1) * parPage + 1}–{Math.min(page * parPage, total)} sur{" "}
            {total}
            {recherche ? ` — recherche « ${recherche} »` : ""}
          </p>
        ) : null}
      </div>

      {vue === "dossier" && dossierActif ? <EnteteDossier key={dossierActif.id} dossier={dossierActif} /> : null}

      {/* ── Les onglets de la réception ───────────────────────────────────
          Le tri est fait par le logiciel, sans modèle de langage : des règles
          sur l'expéditeur et l'objet, et les vôtres par-dessus. « Tous » est
          là pour qu'on n'ait jamais à se demander où un message est passé. */}
      {vue === "reception" ? (
        <nav
          aria-label="Onglets de la boîte de réception"
          data-visite="mail-onglets"
          className="flex shrink-0 gap-0.5 overflow-x-auto border-b border-line px-2 py-1.5"
        >
          {onglets.map((o) => {
            const actif = o.id === categorie;
            return (
              <Link
                key={o.id ?? "tous"}
                href={lien({ cat: o.id ?? "tous", page: null, message: null })}
                aria-current={actif ? "page" : undefined}
                title={o.detail}
                className={`shrink-0 rounded-full px-2 py-1 text-[12px] font-medium transition-colors ${
                  // Les cinq onglets tiennent dans la colonne (384 px) : sans
                  // marge de plus, « Tous » partirait hors de vue.
                  actif
                    ? "bg-ink text-white"
                    : "text-ink/70 hover:bg-surface-2 hover:text-ink"
                }`}
              >
                {o.libelle}
              </Link>
            );
          })}
        </nav>
      ) : null}

      {/* ── La barre d'actions groupées ───────────────────────────────────
          Elle n'apparaît QUE s'il y a une sélection : présente en permanence,
          elle occuperait une ligne sur l'écran de tous les jours pour ne rien
          dire. */}
      {messages.length > 0 ? (
        <div className="flex items-center gap-2 border-b border-line px-3 py-1.5">
          <input
            type="checkbox"
            checked={toutCoche}
            onChange={() => setCoches(toutCoche ? [] : idsAffiches)}
            aria-label={toutCoche ? "Tout décocher" : "Tout cocher"}
            className="size-3.5 shrink-0 cursor-pointer accent-[var(--accent-strong,#2563eb)]"
          />
          {coches.length === 0 ? (
            <span className="text-[11px] text-ink-muted">
              Cochez pour ranger plusieurs messages
            </span>
          ) : (
            <>
              <span className="text-[11px] font-semibold tabular-nums text-ink">
                {coches.length} sélectionné{coches.length > 1 ? "s" : ""}
              </span>
              <div className="ml-auto flex items-center gap-1">
                {/* Lu si la sélection compte un message nouveau, non lu sinon :
                    un seul bouton, qui fait ce qu'on attend de lui. */}
                {coches.some((id) => nouveauxSet.has(id)) ? (
                  <ActionGroupee
                    icone={<MailOpen className="size-3.5" />}
                    titre="Marquer comme lu"
                    onClick={() => marquerLu(true)}
                    enCours={enCours}
                  />
                ) : (
                  <ActionGroupee
                    icone={<Mail className="size-3.5" />}
                    titre="Marquer comme non lu"
                    onClick={() => marquerLu(false)}
                    enCours={enCours}
                  />
                )}
                {vue === "reception" ? (
                  <ActionGroupee
                    // Les onglets ont l'icône des ONGLETS : celle du dossier
                    // (juste à côté) se confondait avec elle (18/10/2026).
                    icone={<Rows3 className="size-3.5" />}
                    titre="Ranger dans un autre onglet"
                    onClick={() => {
                      setRangement((r) => !r);
                      setChoixDossier(false);
                    }}
                    enCours={enCours}
                    enfonce={rangement}
                  />
                ) : null}
                {vue === "reception" || vue === "dossier" ? (
                  <ActionGroupee
                    icone={<Folder className="size-3.5" />}
                    titre={vue === "dossier" ? "Ranger dans un autre dossier, ou retirer du dossier" : "Ranger dans un dossier"}
                    onClick={() => {
                      setChoixDossier((c) => !c);
                      setRangement(false);
                    }}
                    enCours={enCours}
                    enfonce={choixDossier}
                  />
                ) : null}
                {vue !== "reception" && vue !== "dossier" ? (
                  <ActionGroupee
                    icone={<Inbox className="size-3.5" />}
                    titre="Remettre en réception"
                    onClick={() => deplacer("Open", "remis en réception")}
                    enCours={enCours}
                  />
                ) : null}
                {vue !== "indesirables" ? (
                  <ActionGroupee
                    icone={<ShieldAlert className="size-3.5" />}
                    titre="Marquer comme indésirable"
                    onClick={() => deplacer("Spam", "marqués indésirables")}
                    enCours={enCours}
                  />
                ) : null}
                {vue !== "corbeille" ? (
                  <ActionGroupee
                    icone={<Trash2 className="size-3.5" />}
                    titre="Mettre à la corbeille"
                    onClick={() => deplacer("Trash", "mis à la corbeille")}
                    enCours={enCours}
                  />
                ) : null}
              </div>
            </>
          )}
        </div>
      ) : null}

      {/* ── « Ranger dans… » ──────────────────────────────────────────────
          Une seconde ligne plutôt qu'un menu flottant : la colonne fait 380 px,
          et un menu s'y ouvrirait par-dessus les messages qu'on vient de cocher. */}
      {rangement && coches.length > 0 && vue === "reception" ? (
        <div className="space-y-2 border-b border-line bg-surface-2 px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-ink-muted">Ranger dans</span>
            {CATEGORIES.filter((c) => c !== categorie).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => ranger(c)}
                disabled={enCours}
                className="rounded-md border border-line bg-surface px-2 py-1 text-[12px] text-ink transition-colors hover:bg-surface-hover disabled:opacity-50"
              >
                {LIBELLES_CATEGORIES[c].libelle}
              </button>
            ))}
          </div>
          <label className="flex cursor-pointer items-start gap-2 text-[11px] leading-snug text-ink-muted">
            <input
              type="checkbox"
              checked={memoriser}
              onChange={(e) => setMemoriser(e.target.checked)}
              className="mt-0.5 size-3.5 shrink-0 cursor-pointer accent-[var(--accent-strong,#2563eb)]"
            />
            <span>
              Faire de même pour tous les messages de{" "}
              {coches.length > 1 ? "ces expéditeurs" : "cet expéditeur"}, reçus
              et à venir
            </span>
          </label>
        </div>
      ) : null}

      {choixDossier && coches.length > 0 && (vue === "reception" || vue === "dossier") ? (
        <ChoixDossier
          dossiers={dossiers.filter((d) => d.id !== dossierActif?.id)}
          dansUnDossier={vue === "dossier"}
          enCours={enCours}
          onChoisir={(d) => void rangerDossier(d)}
        />
      ) : null}

      {avis ? (
        <p
          role="status"
          className="border-b border-line bg-surface-2 px-3 py-1.5 text-[11px] text-ink-muted"
        >
          {avis}
        </p>
      ) : null}

      {messages.length === 0 ? (
        <p className="p-6 text-center text-sm text-ink-muted">
          {recherche
            ? "Aucun message ne correspond à cette recherche."
            : vue === "suivis"
              ? "Aucun message suivi. L'étoile d'une ligne le place ici."
              : vue === "envoyes"
                ? "Aucun message envoyé depuis NØDE OS."
                : vue === "corbeille"
                  ? "Aucun message mis à la corbeille."
                  : vue === "indesirables"
                    ? "Aucun message indésirable."
                    : vue === "dossier"
                      ? dossierActif
                        ? "Ce dossier est vide. Cochez des messages dans la réception, puis « Ranger dans un dossier »."
                        : "Ce dossier n'existe plus, ou n'est pas dans l'une de vos boîtes."
                    : categorie === "principal" && total === 0
                      ? // ⚠️  Pas « la relève a lieu toutes les dix minutes » : une
                        //     Principale vide avec des messages ailleurs n'est pas
                        //     une relève en panne, c'est une boîte bien rangée.
                        "Rien en Principale. Vos autres messages sont dans Notifications, Promotions, Réseaux — ou dans « Tous »."
                      : categorie && categorie !== "principal"
                        ? `Aucun message dans ${LIBELLES_CATEGORIES[categorie].libelle}.`
                        : "Aucun message. La relève a lieu toutes les dix minutes."}
        </p>
      ) : (
        <ul className="flex-1 divide-y divide-line overflow-y-auto">
          {messages.map((m) => {
            const choisi = selection === m.id;
            const coche = coches.includes(m.id);
            const nouveau = nouveauxSet.has(m.id);
            // Le correspondant : celui qui écrit, ou celui à qui l'on a écrit.
            const nom = m.recu ? m.expediteurNom || m.expediteur : m.destinataires || "(sans destinataire)";
            const adresse = m.recu ? m.expediteur : (m.destinataires ?? "").split(",")[0].trim();
            return (
              <li
                key={m.id}
                className={
                  // Le message ouvert : un fond, ET un trait à la couleur de NØDE —
                  // le fond seul se perdait dans une colonne blanche.
                  choisi
                    ? "bg-accent-soft shadow-[inset_3px_0_0_var(--color-accent)]"
                    : coche
                      ? "bg-surface-2"
                      : undefined
                }
              >
                <div className="flex items-start gap-2 px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={coche}
                    onChange={() =>
                      setCoches((c) =>
                        c.includes(m.id)
                          ? c.filter((x) => x !== m.id)
                          : [...c, m.id],
                      )
                    }
                    aria-label={`Sélectionner « ${m.objet} »`}
                    className="mt-1 size-3.5 shrink-0 cursor-pointer accent-[var(--accent-strong,#2563eb)]"
                  />
                  <Etoile messageId={m.id} suiviInitial={suivisSet.has(m.id)} />

                  <Link
                    href={lien({ message: m.id })}
                    aria-current={choisi ? "true" : undefined}
                    className={`-my-2.5 -mr-3 flex min-w-0 flex-1 gap-2.5 py-2.5 pr-3 transition-colors ${
                      choisi ? "" : "hover:bg-surface-2"
                    }`}
                  >
                    <Avatar nom={m.recu ? m.expediteurNom : null} adresse={adresse || nom} />
                    <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      {/* Le sens du message avant tout le reste : « qui m'écrit »
                          et « à qui j'ai écrit » ne se lisent pas pareil. */}
                      {m.recu ? null : (
                        <Send className="size-3 shrink-0 self-center text-ink-muted" />
                      )}
                      {/* ── Nouveau, ou déjà ouvert ──────────────────────────
                          Un point, le nom et l'objet en gras : pas encore
                          ouvert PAR VOUS (migration 094). Ce n'est plus
                          `Communication.seen`, qui ne vaut jamais 1 — voir
                          la note en tête de lib/mail/messages.ts. Un message
                          ouvert passe en graisse normale. */}
                      {nouveau ? (
                        <span
                          className="size-2 shrink-0 self-center rounded-full bg-accent"
                          title="Pas encore ouvert"
                        >
                          <span className="sr-only">Nouveau : </span>
                        </span>
                      ) : null}
                      <span
                        className={`min-w-0 flex-1 truncate text-[13.5px] ${
                          nouveau ? "font-bold" : "font-medium"
                        } ${choisi ? "text-accent-strong" : nouveau ? "text-ink" : "text-ink/75"}`}
                      >
                        {nom}
                      </span>
                      <span
                        className={`shrink-0 text-[11px] tabular-nums ${
                          nouveau ? "font-semibold text-accent-strong" : "font-medium text-ink-muted"
                        }`}
                      >
                        {quand(m.date)}
                      </span>
                    </div>

                    <p
                      className={`mt-0.5 truncate text-[13px] ${
                        nouveau ? "font-semibold text-ink" : "text-ink/65"
                      }`}
                    >
                      {m.objet}
                    </p>

                    {m.piecesJointes || m.lienDoctype ? (
                      <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium">
                        {m.piecesJointes ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-ink/75 ring-1 ring-line">
                            <Paperclip className="size-3" />
                            pièce jointe
                          </span>
                        ) : null}
                        {m.lienDoctype ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-accent-strong ring-1 ring-accent/20">
                            <Link2 className="size-3" />
                            rattaché
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                    </div>
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* La pagination n'apparaît que s'il y a une suite. Un « page 1 sur 1 »
          permanent est du bruit sur l'écran de tous les jours. */}
      {dernierePage > 1 ? (
        <div className="flex items-center justify-between border-t border-line px-3 py-2 text-[12px]">
          {page > 1 ? (
            <Link
              href={lien({ page: page - 1, message: null })}
              className="text-ink-muted hover:text-ink"
            >
              ← Précédents
            </Link>
          ) : (
            <span />
          )}
          <span className="font-medium text-ink-muted tabular-nums">
            {page} / {dernierePage}
          </span>
          {page < dernierePage ? (
            <Link
              href={lien({ page: page + 1, message: null })}
              className="text-ink-muted hover:text-ink"
            >
              Suivants →
            </Link>
          ) : (
            <span />
          )}
        </div>
      ) : null}
    </div>
  );
}

function ActionGroupee({
  icone,
  titre,
  onClick,
  enCours,
  enfonce,
}: {
  icone: React.ReactNode;
  titre: string;
  onClick: () => void;
  enCours: boolean;
  /** Pour un bouton qui OUVRE quelque chose : dit à un lecteur d'écran s'il est ouvert. */
  enfonce?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={enCours}
      title={titre}
      aria-label={titre}
      aria-expanded={enfonce}
      className={`rounded-lg p-1.5 transition-colors hover:bg-surface-hover hover:text-ink disabled:opacity-50 ${
        enfonce ? "bg-surface-hover text-ink" : "text-ink-muted"
      }`}
    >
      {icone}
    </button>
  );
}

/**
 * L'heure pour aujourd'hui, le jour pour cette année, la date sinon.
 *
 * C'est la convention de toutes les messageries, et elle porte une
 * information : voir « 14:32 » dit que c'est de ce matin sans avoir à lire une
 * date complète, et une colonne de dates identiques ne dirait plus rien.
 */
function quand(iso: string): string {
  const d = new Date(iso.replace(" ", "T"));
  if (Number.isNaN(d.getTime())) return "";
  const maintenant = new Date();
  const memeJour =
    d.getFullYear() === maintenant.getFullYear() &&
    d.getMonth() === maintenant.getMonth() &&
    d.getDate() === maintenant.getDate();
  if (memeJour)
    return d.toLocaleTimeString("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
    });
  if (d.getFullYear() === maintenant.getFullYear())
    return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  return d.toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  });
}
