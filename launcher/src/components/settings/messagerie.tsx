"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Inbox,
  Loader2,
  Mail,
  PenLine,
  Plus,
  Send,
  Trash2,
  Users,
} from "lucide-react";
import { Section } from "@/components/erp/section";
import { Button } from "@/components/erp/button";
import { Field } from "@/components/erp/field";
import { toApiError, errorMessage } from "@/lib/api-errors";
import {
  FOURNISSEURS,
  estMicrosoft,
  fournisseurPour,
  MESSAGERIE_NON_PRISE_EN_CHARGE,
  OUTLOOK_A_RELIER,
  type Fournisseur,
} from "@/config/messagerie";
import type { Boite } from "@/lib/mail/depot";
import type { EtatDeLiaison } from "@/lib/mail/boite-microsoft";
import type { OffreMicrosoft } from "@/lib/mail/offre-microsoft";
import type { EtatDeMaReception } from "@/lib/mail/reception-etat";
import { ETATS_DE_LIAISON } from "@/config/boite-microsoft";
import { BlocBoiteMicrosoft } from "@/components/settings/boite-microsoft";
import { EditeurSignature } from "@/components/settings/signature";

/**
 * Déclarer et corriger les boîtes mail de l'entreprise.
 *
 * ── Ce que cet écran promet, et ce qu'il ne promet pas ──────────────────────
 *
 * Il promet une chose vérifiable : quand l'enregistrement réussit, le serveur
 * du client A RÉPONDU. Frappe ouvre réellement les connexions IMAP et SMTP
 * avant d'accepter le compte, et l'erreur remontée ici vient de l'hébergeur.
 *
 * ⚠️  Aucune pastille « connecté » ne doit jamais être posée sur autre chose.
 *     La maquette qui vivait sur `/mail` basculait un booléen local en
 *     annonçant une connexion OAuth : c'est ce qu'on ne refait pas.
 *
 * ── Le mot de passe ne revient jamais ───────────────────────────────────────
 *
 * Il part vers Frappe, qui le chiffre. On ne peut pas le relire, donc le champ
 * est toujours vide à la réouverture, et laissé vide il ne change rien. C'est
 * dit sous le champ plutôt que découvert.
 */

type BoiteAffichee = Boite & {
  motDePasseExpire: boolean | null;
  introuvableChezFrappe: boolean | null;
  echecsReleve: number;
  parDefaut: boolean;
  /** L'état de la liaison d'une boîte Microsoft 365. `null` pour toute autre boîte. */
  liaison: EtatDeLiaison | null;
  /** Pourquoi la réception de cette boîte Microsoft 365 s'est arrêtée d'elle-même. `null` : elle ne l'est pas. */
  receptionArretee?: string | null;
};

interface Collaborateur {
  id: string;
  nom: string;
  email: string;
}

/** L'état du formulaire, une boîte en cours de saisie. */
interface Brouillon {
  id: string | null;
  adresse: string;
  libelle: string;
  portee: "personnelle" | "partagee";
  proprietaire: string;
  entrant: boolean;
  sortant: boolean;
  identifiant: string;
  motDePasse: string;
  adressageDirect: boolean;
  suiviOuverture: boolean;
  imap: string;
  imapPort: number;
  smtp: string;
  smtpPort: number;
  smtpSsl: boolean;
  membres: { userId: string; peutEnvoyer: boolean }[];
}

function brouillonVide(moi: string): Brouillon {
  return {
    id: null,
    adresse: "",
    libelle: "",
    portee: "personnelle",
    proprietaire: moi,
    entrant: true,
    sortant: true,
    identifiant: "",
    motDePasse: "",
    adressageDirect: false,
    suiviOuverture: false,
    imap: "",
    imapPort: 993,
    smtp: "",
    smtpPort: 465,
    smtpSsl: true,
    membres: [],
  };
}

function depuisBoite(b: BoiteAffichee): Brouillon {
  return {
    id: b.id,
    adresse: b.adresse,
    libelle: b.libelle,
    portee: b.portee,
    proprietaire: b.proprietaire ?? "",
    entrant: b.entrant,
    sortant: b.sortant,
    identifiant: "",
    motDePasse: "",
    adressageDirect: b.adressageDirect,
    suiviOuverture: b.suiviOuverture,
    // ⚠️  Les serveurs ne reviennent pas de notre base : ils vivent chez Frappe
    //     et nous ne les recopions pas. Le formulaire de correction les
    //     redemande, et le dit. Les afficher vides en laissant croire qu'ils
    //     sont conservés produirait un enregistrement qui efface la config.
    imap: "",
    imapPort: 993,
    smtp: "",
    smtpPort: 465,
    smtpSsl: true,
    membres: b.membres.map((m) => ({ userId: m.userId, peutEnvoyer: m.peutEnvoyer })),
  };
}

interface EtatMessagerie {
  boites: BoiteAffichee[];
  orphelins: string[];
  frappeInjoignable: boolean;
  /** `null` = indéterminé, à ne pas confondre avec « arrêté ». */
  ordonnanceur: boolean | null;
  /** L'envoi par Microsoft 365, tel qu'il est proposé — ou non — à cet espace. */
  microsoft?: OffreMicrosoft;
  /** La sorte de MON compte Microsoft relié, s'il y en a un : le bloc ne propose que le bouton qui lui va. */
  monCompteMicrosoft?: "professionnel" | "personnel" | null;
  /** La réception de MA boîte Microsoft 365. */
  reception?: EtatDeMaReception;
}

/** Tant que le serveur n'a rien dit : rien n'est proposé, rien n'est en place. */
const SANS_RECEPTION: EtatDeMaReception = { ouverte: false, enEssai: false, autorisee: false, approuveLe: null, releve: null };

/**
 * L'état réel, demandé au serveur.
 *
 * Hors du composant à dessein : elle ne touche à aucun état React, ce qui rend
 * l'effet qui l'appelle trivialement lisible — il attend, puis il écrit.
 *
 * Rend `null` plutôt que de lever : l'écran doit rester utilisable avec ce que
 * le rendu serveur a déjà peint, y compris quand le site du client est en panne.
 */
async function lireEtat(): Promise<EtatMessagerie | null> {
  try {
    const res = await fetch("/api/settings/messagerie", { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as EtatMessagerie;
  } catch {
    return null;
  }
}

const CLASSE_CHAMP =
  "w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-accent";

export function ReglagesMessagerie({
  initiales,
  collaborateurs,
  moi,
  estDirigeant,
  retourMicrosoft = null,
  retourOutlook = false,
}: {
  initiales: Boite[];
  collaborateurs: Collaborateur[];
  moi: string;
  estDirigeant: boolean;
  /** L'issue du parcours de liaison chez Microsoft, lue dans l'adresse au retour. */
  retourMicrosoft?: string | null;
  /** Ce parcours reliait une boîte outlook.com : l'issue se dit avec ses phrases à elle. */
  retourOutlook?: boolean;
}) {
  const [boites, setBoites] = useState<BoiteAffichee[]>(() =>
    initiales.map((b) => ({
      ...b,
      motDePasseExpire: null,
      introuvableChezFrappe: null,
      echecsReleve: 0,
      parDefaut: false,
      liaison: null,
    })),
  );
  const [microsoft, setMicrosoft] = useState<OffreMicrosoft | null>(null);
  const [monCompteMicrosoft, setMonCompteMicrosoft] = useState<"professionnel" | "personnel" | null>(null);
  const [reception, setReception] = useState<EtatDeMaReception>(SANS_RECEPTION);
  const [orphelins, setOrphelins] = useState<string[]>([]);
  const [frappeInjoignable, setFrappeInjoignable] = useState(false);
  const [ordonnanceur, setOrdonnanceur] = useState<boolean | null>(null);
  const [brouillon, setBrouillon] = useState<Brouillon | null>(null);
  const [signatureOuverte, setSignatureOuverte] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  /**
   * L'état réel est rechargé depuis Frappe au montage.
   *
   * Le rendu serveur affiche ce que NOTRE base sait — assez pour peindre
   * l'écran tout de suite. Ce que Frappe sait (mot de passe expiré, échecs de
   * relève) demande un aller-retour vers le site du client, qu'on ne veut pas
   * dans le chemin de rendu : un site lent bloquerait l'écran entier.
   */
  const appliquer = useCallback((d: EtatMessagerie | null) => {
    if (!d) return;
    setBoites(d.boites);
    setMicrosoft(d.microsoft ?? null);
    setMonCompteMicrosoft(d.monCompteMicrosoft ?? null);
    setReception(d.reception ?? SANS_RECEPTION);
    setOrphelins(d.orphelins ?? []);
    setFrappeInjoignable(d.frappeInjoignable === true);
    setOrdonnanceur(d.ordonnanceur ?? null);
  }, []);

  const recharger = useCallback(async () => {
    appliquer(await lireEtat());
  }, [appliquer]);

  // ⚠️  `setState` posé APRÈS l'attente, jamais dans le corps de l'effet :
  //     synchrone, il déclencherait un second rendu en cascade dès le montage.
  //     Le drapeau d'annulation évite d'écrire dans un composant démonté quand
  //     le client quitte l'écran pendant que le site du client répond.
  useEffect(() => {
    let annule = false;
    void lireEtat().then((d) => {
      if (!annule) appliquer(d);
    });
    return () => {
      annule = true;
    };
  }, [appliquer]);

  const enregistrer = useCallback(async () => {
    if (!brouillon) return;
    setEnvoi(true);
    setErreur(null);
    setMessage(null);
    try {
      const modification = Boolean(brouillon.id);
      const res = await fetch(
        modification ? `/api/settings/messagerie/${brouillon.id}` : "/api/settings/messagerie",
        {
          method: modification ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(brouillon),
        },
      );
      if (!res.ok) throw await toApiError(res);
      // Réussi, mais pas tout : le rattachement des réponses n'a pas pu être
      // déplacé — la route le dit, et c'est cette phrase-là qui s'affiche.
      const lu = (await res.json().catch(() => null)) as { avertissement?: unknown } | null;
      setBrouillon(null);
      setMessage(
        typeof lu?.avertissement === "string"
          ? lu.avertissement
          : modification
            ? "Boîte mise à jour. La connexion a été testée."
            : "Boîte raccordée. Les premiers messages arriveront à la prochaine relève, dans les dix minutes.",
      );
      await recharger();
    } catch (err) {
      setErreur(errorMessage(err));
    } finally {
      setEnvoi(false);
    }
  }, [brouillon, recharger]);

  const supprimer = useCallback(
    async (b: BoiteAffichee) => {
      if (
        !window.confirm(
          `Retirer ${b.adresse} ? Les messages déjà reçus restent dans vos fiches ; la boîte cesse d'être relevée.`,
        )
      ) {
        return;
      }
      setEnvoi(true);
      setErreur(null);
      setMessage(null);
      try {
        const res = await fetch(`/api/settings/messagerie/${b.id}`, { method: "DELETE" });
        // 207 : notre ligne est partie, le compte Frappe non. Il faut le DIRE,
        // parce que le compte continue de relever.
        if (res.status === 207) {
          const d = (await res.json()) as { error: string };
          setErreur(d.error);
        } else if (!res.ok) {
          throw await toApiError(res);
        }
        await recharger();
      } catch (err) {
        setErreur(errorMessage(err));
      } finally {
        setEnvoi(false);
      }
    },
    [recharger],
  );

  return (
    <div className="space-y-6">
      {message ? (
        <p className="rounded-xl border border-[var(--color-ok)]/25 bg-surface-2 px-4 py-3 text-sm text-ink">
          {message}
        </p>
      ) : null}

      {/* ── La panne qui annule toutes les autres ─────────────────────────
          Des boîtes correctement réglées ne relèvent RIEN quand l'ordonnanceur
          du site est arrêté, et aucun autre écran ne le montre : la
          configuration a l'air juste, les erreurs n'existent pas, les messages
          n'arrivent simplement jamais. */}
      {ordonnanceur === false ? (
        <p className="rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger">
          La relève automatique est arrêtée sur votre serveur. Vos boîtes sont
          correctement configurées, mais aucun message n&apos;entrera ni ne
          partira tant qu&apos;elle ne sera pas rétablie. Signalez-le au support.
        </p>
      ) : null}

      {frappeInjoignable ? (
        <p className="rounded-xl border border-[var(--color-warn)]/30 bg-surface-2 px-4 py-3 text-sm text-ink-muted">
          L&apos;état réel des boîtes n&apos;a pas pu être lu sur votre serveur.
          Ce qui suit est ce que NØDE OS a enregistré, pas ce qui fonctionne en
          ce moment.
        </p>
      ) : null}

      {/* ── Microsoft 365 : par le compte, pas par un mot de passe ─────────
          Microsoft n'en accepte plus. Le bloc n'apparaît que si l'envoi par
          Microsoft 365 est ouvert à cet espace — sinon rien, pas même une
          mention : un bouton qui ne mène nulle part est pire que pas de bouton. */}
      {microsoft?.ouvert ? (
        <BlocBoiteMicrosoft
          offre={microsoft}
          maBoite={(() => {
            const mienne = boites.find((b) => b.transport === "microsoft" && b.proprietaire === moi);
            return mienne ? { id: mienne.id, adresse: mienne.adresse, liaison: mienne.liaison } : null;
          })()}
          retour={retourMicrosoft}
          retourOutlook={retourOutlook}
          monCompte={monCompteMicrosoft}
          reception={reception}
          surReception={(etat) => {
            setReception(etat);
            // La liste, juste dessous, dit « réception » ou non pour cette boîte :
            // elle se relit, plutôt que de deviner ce que le serveur a écrit.
            void recharger();
          }}
        />
      ) : null}

      <Section
        title="Vos boîtes"
        description={
          estDirigeant
            ? "Chaque adresse relevée par NØDE OS. Une boîte personnelle n'est lue que par son titulaire ; une boîte partagée, par les personnes que vous nommez."
            : "Les adresses que vous pouvez régler vous-même."
        }
      >
        {boites.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-muted">
            Aucune boîte raccordée. Tant qu&apos;aucune ne l&apos;est, vos devis
            et vos factures ne peuvent pas partir par e-mail depuis NØDE OS.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {boites.map((b) => (
              <li key={b.id} className="space-y-2 py-3">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="text-sm font-medium text-ink">{b.libelle}</span>
                  <span className="text-sm text-ink-muted">{b.adresse}</span>
                  {b.parDefaut ? (
                    <span className="rounded-full border border-line px-2 py-0.5 text-[11px] text-ink-muted">
                      expéditeur par défaut
                    </span>
                  ) : null}
                  {b.transport === "microsoft" ? (
                    <span className="rounded-full border border-line px-2 py-0.5 text-[11px] text-ink-muted">
                      Microsoft 365
                    </span>
                  ) : null}
                  <span className="ml-auto flex shrink-0 items-center gap-3 text-xs text-ink-faint">
                    {b.entrant ? (
                      <span className="inline-flex items-center gap-1">
                        <Inbox className="size-3.5" />
                        réception
                      </span>
                    ) : null}
                    {b.sortant ? (
                      <span className="inline-flex items-center gap-1">
                        <Send className="size-3.5" />
                        envoi
                      </span>
                    ) : null}
                  </span>
                </div>

                <p className="text-xs text-ink-muted">
                  {b.portee === "personnelle" ? (
                    <>
                      Boîte personnelle
                      {b.proprietaireNom ? ` — ${b.proprietaireNom}` : ""}
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <Users className="size-3.5" />
                      Boîte partagée —{" "}
                      {b.membres.length === 0
                        ? "personne n'y a encore accès"
                        : b.membres
                            .map((m) => `${m.nom}${m.peutEnvoyer ? " (peut répondre)" : ""}`)
                            .join(", ")}
                    </span>
                  )}
                </p>

                {/* ── Les défauts, dits sans euphémisme ──────────────────────
                    Une boîte qui ne relève plus doit se voir depuis cette
                    liste. Le pire cas n'est pas la panne : c'est la panne
                    silencieuse, où l'on croit recevoir. */}
                {/* Une boîte Microsoft 365 n'a pas de mot de passe qui expire : ce
                    qui peut cesser de valoir, c'est la liaison du compte. */}
                {b.transport === "microsoft" && b.liaison && b.liaison !== "active" ? (
                  <p className="flex items-start gap-1.5 text-xs text-[var(--color-danger)]">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    {ETATS_DE_LIAISON[b.liaison]}
                  </p>
                ) : null}
                {b.transport === "microsoft" && b.receptionArretee ? (
                  <p className="flex items-start gap-1.5 text-xs text-[var(--color-danger)]">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    <span>
                      Réception arrêtée
                      {b.proprietaire === moi ? ` : ${b.receptionArretee}` : " : son titulaire doit la remettre en service."}
                    </span>
                  </p>
                ) : null}
                {b.transport === "microsoft" ? (
                  <p className="text-xs text-ink-muted">
                    {b.entrant
                      ? "Envoi et réception : les messages reçus sont copiés dans NØDE OS, où ils ne sont affichés qu'à son titulaire."
                      : "Envoi seulement : les réponses arrivent dans Outlook, pas dans NØDE OS."}
                  </p>
                ) : null}
                {b.motDePasseExpire ? (
                  <p className="flex items-start gap-1.5 text-xs text-[var(--color-danger)]">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    Mot de passe refusé par votre hébergeur. Cette boîte ne
                    reçoit plus rien. Corrigez-la pour reprendre la relève.
                  </p>
                ) : null}
                {b.introuvableChezFrappe ? (
                  <p className="flex items-start gap-1.5 text-xs text-[var(--color-danger)]">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    Le compte correspondant est absent du serveur. Cette boîte
                    n&apos;est pas relevée.
                  </p>
                ) : null}
                {b.echecsReleve > 0 && !b.motDePasseExpire ? (
                  <p className="text-xs text-[var(--color-warn)]">
                    {b.echecsReleve} tentative{b.echecsReleve > 1 ? "s" : ""} de
                    relève en échec.
                  </p>
                ) : null}
                {b.etat === "en_defaut" && b.etatDetail ? (
                  <p className="text-xs text-ink-muted">{b.etatDetail}</p>
                ) : null}

                {/* ── LES DEUX SIGNATURES ────────────────────────────────
                    Il en faut deux, et se contenter de l'une des deux paraît
                    raisonnable dans les deux sens : sans celle de boîte, chacun
                    improvise l'identité de l'entreprise ; sans la nominative,
                    `compta@` parle d'une seule voix pour trois personnes et le
                    destinataire ne sait pas à qui il répond.

                    Frappe n'en applique aucune, quoi qu'on y règle :
                    `email.make` force `add_signature=False`. C'est nous qui les
                    composons, à l'envoi. */}
                {signatureOuverte === b.id ? (
                  <div className="space-y-3">
                    <EditeurSignature
                      boiteId={b.id}
                      niveau="moi"
                      initiale={
                        b.proprietaire === moi
                          ? b.signatureTitulaire
                          : (b.membres.find((m) => m.userId === moi)?.signature ?? null)
                      }
                      titre="Votre signature nominative"
                      description="Elle dit au destinataire à qui il répond. Chacun règle la sienne, y compris sur une boîte partagée."
                    />
                    {estDirigeant ? (
                      <EditeurSignature
                        boiteId={b.id}
                        niveau="boite"
                        initiale={b.signature}
                        activeInitiale={b.signatureActive}
                        titre="Signature de l'entreprise"
                        description="Ajoutée sous la signature nominative, identique pour toutes les personnes qui écrivent depuis cette boîte."
                      />
                    ) : null}
                  </div>
                ) : null}

                <div className="flex gap-2">
                  {/* Rien à corriger sur une boîte Microsoft 365 : ni serveur, ni
                      mot de passe. Elle se relie de nouveau depuis le bloc du haut. */}
                  {b.transport === "microsoft" ? null : (
                    <Button variant="ghost" onClick={() => setBrouillon(depuisBoite(b))}>
                      Corriger
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() => setSignatureOuverte(signatureOuverte === b.id ? null : b.id)}
                  >
                    <PenLine className="size-3.5" />
                    Signature
                  </Button>
                  <Button variant="ghost" onClick={() => void supprimer(b)} disabled={envoi}>
                    <Trash2 className="size-3.5" />
                    Retirer
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {!brouillon ? (
          <div className="mt-4">
            <Button visite="messagerie-raccorder" onClick={() => setBrouillon(brouillonVide(moi))}>
              <Plus className="size-3.5" />
              Raccorder une boîte
            </Button>
          </div>
        ) : null}
      </Section>

      {/* ── Les comptes que nous n'attribuons à personne ─────────────────────
          Ils relèvent quand même. Un compte laissé par une déclaration
          interrompue continue d'aspirer une boîte et de créer des messages que
          NØDE Mail ne montre à personne — le genre de chose qu'on découvre en
          cherchant autre chose. */}
      {estDirigeant && orphelins.length > 0 ? (
        <Section
          title="Comptes non attribués"
          description="Présents sur votre serveur, rattachés à aucune boîte de cet écran. Ils continuent de relever."
        >
          <ul className="space-y-1 text-sm text-ink-muted">
            {orphelins.map((o) => (
              <li key={o} className="flex items-center gap-2">
                <Mail className="size-3.5 shrink-0" />
                {o}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-ink-muted">
            Signalez-les au support pour les retirer : NØDE OS ne supprime pas un
            compte qu&apos;il n&apos;a pas créé.
          </p>
        </Section>
      ) : null}

      {brouillon ? (
        <FormulaireBoite
          brouillon={brouillon}
          setBrouillon={setBrouillon}
          collaborateurs={collaborateurs}
          estDirigeant={estDirigeant}
          outlookSeRelie={Boolean(microsoft?.ouvert && microsoft.outlook)}
          envoi={envoi}
          erreur={erreur}
          onEnregistrer={() => void enregistrer()}
          onAnnuler={() => {
            setBrouillon(null);
            setErreur(null);
          }}
        />
      ) : erreur ? (
        <p className="rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger">
          {erreur}
        </p>
      ) : null}
    </div>
  );
}

function FormulaireBoite({
  brouillon,
  setBrouillon,
  collaborateurs,
  estDirigeant,
  outlookSeRelie,
  envoi,
  erreur,
  onEnregistrer,
  onAnnuler,
}: {
  brouillon: Brouillon;
  setBrouillon: (b: Brouillon) => void;
  collaborateurs: Collaborateur[];
  estDirigeant: boolean;
  /** Une boîte outlook.com se relie par le compte Microsoft, en haut de l'écran : le dire au lieu de « pas encore ». */
  outlookSeRelie: boolean;
  envoi: boolean;
  erreur: string | null;
  onEnregistrer: () => void;
  onAnnuler: () => void;
}) {
  const modification = Boolean(brouillon.id);
  const maj = (p: Partial<Brouillon>) => setBrouillon({ ...brouillon, ...p });

  const microsoft = useMemo(() => estMicrosoft(brouillon.adresse), [brouillon.adresse]);

  /**
   * Applique un fournisseur connu.
   *
   * On ne devine RIEN pour un domaine d'entreprise : `contact@durand.fr` peut
   * être hébergé n'importe où, et poser un serveur au hasard produirait un
   * échec de connexion que l'utilisateur attribuerait au produit.
   */
  const appliquer = (f: Fournisseur) =>
    maj({
      imap: f.imap,
      imapPort: f.imapPort,
      smtp: f.smtp,
      smtpPort: f.smtpPort,
      smtpSsl: f.smtpSsl,
    });

  const reconnu = useMemo(() => fournisseurPour(brouillon.adresse), [brouillon.adresse]);
  const avertissement = FOURNISSEURS.find((f) => f.imap === brouillon.imap)?.avertissement;

  return (
    <Section
      title={modification ? `Corriger ${brouillon.adresse}` : "Raccorder une boîte"}
      description={
        modification
          ? "Les serveurs et le mot de passe sont à ressaisir : ils sont conservés chiffrés sur votre serveur, et ne peuvent pas être relus."
          : "Il vous faut l'adresse, son mot de passe, et les serveurs de votre hébergeur."
      }
    >
      {erreur ? (
        <p className="mb-4 rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger">
          {erreur}
        </p>
      ) : null}

      <div className="space-y-4">
        {!modification ? (
          <Field label="Adresse e-mail" required>
            {({ id, invalid }) => (
              <input
                id={id}
                type="email"
                autoComplete="off"
                aria-invalid={invalid}
                value={brouillon.adresse}
                onChange={(e) => {
                  const adresse = e.target.value;
                  const f = fournisseurPour(adresse);
                  maj(
                    f
                      ? {
                          adresse,
                          imap: f.imap,
                          imapPort: f.imapPort,
                          smtp: f.smtp,
                          smtpPort: f.smtpPort,
                          smtpSsl: f.smtpSsl,
                        }
                      : { adresse },
                  );
                }}
                placeholder="contact@votre-entreprise.fr"
                className={CLASSE_CHAMP}
              />
            )}
          </Field>
        ) : null}

        {microsoft ? (
          <p className="flex items-start gap-2 rounded-xl border border-[var(--color-warn)]/30 bg-surface-2 px-4 py-3 text-sm text-ink-muted">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[var(--color-warn)]" />
            {outlookSeRelie ? OUTLOOK_A_RELIER : MESSAGERIE_NON_PRISE_EN_CHARGE}
          </p>
        ) : null}

        <Field label="Nom affiché" hint="Ce que vos collaborateurs verront dans la liste.">
          {({ id }) => (
            <input
              id={id}
              value={brouillon.libelle}
              onChange={(e) => maj({ libelle: e.target.value })}
              placeholder="Contact commercial"
              className={CLASSE_CHAMP}
            />
          )}
        </Field>

        {/* ── Qui la relève ─────────────────────────────────────────────────
            Le choix structurant de l'écran, posé AVANT les détails techniques :
            il décide de qui lira la correspondance, ce qui pèse plus lourd
            qu'un numéro de port. */}
        {estDirigeant ? (
          <div className="space-y-2">
            <p className="text-[13px] font-medium text-ink">Qui relève cette boîte</p>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: "personnelle" as const, libelle: "Une seule personne" },
                  { id: "partagee" as const, libelle: "Plusieurs personnes" },
                ]
              ).map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => maj({ portee: o.id })}
                  aria-pressed={brouillon.portee === o.id}
                  disabled={modification && brouillon.portee === "personnelle"}
                  className={`rounded-full border px-3 py-1.5 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    brouillon.portee === o.id
                      ? "border-accent bg-accent-soft font-medium text-accent-strong"
                      : "border-line bg-surface text-ink-muted hover:border-accent/40 hover:text-ink"
                  }`}
                >
                  {o.libelle}
                </button>
              ))}
            </div>
            {modification && brouillon.portee === "personnelle" ? (
              <p className="text-xs text-ink-muted">
                Une boîte personnelle ne devient pas partagée : ses nouveaux
                membres liraient la correspondance déjà reçue.
              </p>
            ) : null}
          </div>
        ) : null}

        {estDirigeant && brouillon.portee === "personnelle" ? (
          <Field label="Titulaire" required>
            {({ id }) => (
              <select
                id={id}
                value={brouillon.proprietaire}
                onChange={(e) => maj({ proprietaire: e.target.value })}
                className={CLASSE_CHAMP}
              >
                {collaborateurs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nom} — {c.email}
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : null}

        {estDirigeant && brouillon.portee === "partagee" ? (
          <div className="space-y-2">
            <p className="text-[13px] font-medium text-ink">Qui y a accès</p>
            <p className="text-xs text-ink-muted">
              Cochez pour donner la lecture. « Peut répondre » autorise en plus
              à écrire depuis cette adresse — ce qui engage l&apos;entreprise
              sous un nom qui n&apos;est celui de personne.
            </p>
            <ul className="divide-y divide-line rounded-xl border border-line">
              {collaborateurs.map((c) => {
                const m = brouillon.membres.find((x) => x.userId === c.id);
                return (
                  <li key={c.id} className="flex items-center gap-3 px-3 py-2">
                    <input
                      type="checkbox"
                      checked={Boolean(m)}
                      onChange={(e) =>
                        maj({
                          membres: e.target.checked
                            ? [...brouillon.membres, { userId: c.id, peutEnvoyer: false }]
                            : brouillon.membres.filter((x) => x.userId !== c.id),
                        })
                      }
                      className="size-4 shrink-0 rounded border-line accent-accent"
                      aria-label={`Donner accès à ${c.nom}`}
                    />
                    <span className="min-w-0 flex-1 text-sm text-ink">
                      {c.nom}
                      <span className="ml-2 text-xs text-ink-muted">{c.email}</span>
                    </span>
                    <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-ink-muted">
                      <input
                        type="checkbox"
                        disabled={!m}
                        checked={Boolean(m?.peutEnvoyer)}
                        onChange={(e) =>
                          maj({
                            membres: brouillon.membres.map((x) =>
                              x.userId === c.id ? { ...x, peutEnvoyer: e.target.checked } : x,
                            ),
                          })
                        }
                        className="size-3.5 rounded border-line accent-accent disabled:opacity-40"
                      />
                      peut répondre
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {/* ── Les serveurs ──────────────────────────────────────────────────── */}
        <div className="space-y-2" data-visite="messagerie-hebergeur">
          <p className="text-[13px] font-medium text-ink">Votre hébergeur</p>
          <div className="flex flex-wrap gap-1.5">
            {FOURNISSEURS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => appliquer(f)}
                className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                  brouillon.imap === f.imap && f.imap
                    ? "border-accent bg-accent-soft font-medium text-accent-strong"
                    : "border-line bg-surface text-ink-muted hover:border-accent/40 hover:text-ink"
                }`}
              >
                {f.libelle}
              </button>
            ))}
          </div>
          {reconnu ? (
            <p className="text-xs text-ink-muted">
              Serveurs {reconnu.libelle}{" "}préremplis d&apos;après votre adresse.
            </p>
          ) : null}
          {avertissement ? (
            <p className="flex items-start gap-1.5 rounded-xl border border-line bg-surface-2 px-3 py-2 text-xs leading-relaxed text-ink-muted">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-[var(--color-warn)]" />
              {avertissement}
            </p>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Serveur de réception (IMAP)" required={brouillon.entrant}>
            {({ id }) => (
              <input
                id={id}
                value={brouillon.imap}
                onChange={(e) => maj({ imap: e.target.value })}
                placeholder="imap.exemple.fr"
                className={CLASSE_CHAMP}
              />
            )}
          </Field>
          <Field label="Port de réception">
            {({ id }) => (
              <input
                id={id}
                type="number"
                value={brouillon.imapPort}
                onChange={(e) => maj({ imapPort: Number(e.target.value) })}
                className={CLASSE_CHAMP}
              />
            )}
          </Field>
          <Field label="Serveur d'envoi (SMTP)" required={brouillon.sortant}>
            {({ id }) => (
              <input
                id={id}
                value={brouillon.smtp}
                onChange={(e) => maj({ smtp: e.target.value })}
                placeholder="smtp.exemple.fr"
                className={CLASSE_CHAMP}
              />
            )}
          </Field>
          <Field
            label="Port d'envoi"
            hint="465 en SSL, 587 en STARTTLS. Votre hébergeur indique lequel."
          >
            {({ id }) => (
              <input
                id={id}
                type="number"
                value={brouillon.smtpPort}
                onChange={(e) =>
                  // Le port DÉCIDE du mode de chiffrement : 465 est un TLS
                  // implicite, 587 un STARTTLS. Les laisser se contredire est
                  // la première cause d'échec de connexion.
                  maj({ smtpPort: Number(e.target.value), smtpSsl: Number(e.target.value) === 465 })
                }
                className={CLASSE_CHAMP}
              />
            )}
          </Field>
        </div>

        <Field
          label="Identifiant de connexion"
          hint="À remplir seulement si votre hébergeur en demande un différent de l'adresse."
        >
          {({ id }) => (
            <input
              id={id}
              autoComplete="off"
              value={brouillon.identifiant}
              onChange={(e) => maj({ identifiant: e.target.value })}
              placeholder={brouillon.adresse || "identique à l'adresse"}
              className={CLASSE_CHAMP}
            />
          )}
        </Field>

        <Field
          visite="messagerie-mot-de-passe"
          label="Mot de passe"
          required={!modification}
          hint={
            modification
              ? "Laissez vide pour conserver celui déjà enregistré."
              : "Conservé chiffré sur votre serveur. NØDE OS ne peut pas le relire."
          }
        >
          {({ id }) => (
            <input
              id={id}
              type="password"
              autoComplete="new-password"
              value={brouillon.motDePasse}
              onChange={(e) => maj({ motDePasse: e.target.value })}
              className={CLASSE_CHAMP}
            />
          )}
        </Field>

        <div className="space-y-2 rounded-xl border border-line bg-surface-2 px-4 py-3">
          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              checked={brouillon.entrant}
              onChange={(e) => maj({ entrant: e.target.checked })}
              className="mt-0.5 size-4 shrink-0 rounded border-line accent-accent"
            />
            <span className="text-sm text-ink">
              Relever les messages reçus
              <span className="mt-0.5 block text-xs text-ink-muted">
                Toutes les dix minutes. Chaque message rejoint la fiche du client
                ou le document qu&apos;il concerne.
              </span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              checked={brouillon.sortant}
              onChange={(e) => maj({ sortant: e.target.checked })}
              className="mt-0.5 size-4 shrink-0 rounded border-line accent-accent"
            />
            <span className="text-sm text-ink">
              Envoyer depuis cette adresse
              <span className="mt-0.5 block text-xs text-ink-muted">
                Vos devis et factures pourront partir d&apos;ici.
              </span>
            </span>
          </label>
          {/* ── LE RATTACHEMENT AUX AUTRES LOGICIELS, UNE SEULE BOÎTE ──────
              ⚠️  Frappe n'autorise `enable_automatic_linking` que sur UN compte
                  par site et refuse le second. Une case à cocher par boîte, sans
                  ce texte, aurait fait échouer l'enregistrement de la deuxième
                  après plusieurs secondes de test de connexion réussi — une
                  erreur qui ne parle ni de la boîte ni du mot de passe. */}
          {estDirigeant && brouillon.entrant ? (
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={brouillon.adressageDirect}
                onChange={(e) => maj({ adressageDirect: e.target.checked })}
                className="mt-0.5 size-4 shrink-0 rounded border-line accent-accent"
              />
              <span className="text-sm text-ink">
                Ramener les réponses sur le devis ou la facture concernée
                <span className="mt-0.5 block text-xs text-ink-muted">
                  Quand un client répond à un document envoyé depuis NØDE OS, sa
                  réponse s&apos;affiche sur ce document.{" "}
                  <strong className="font-medium text-ink">
                    Une seule boîte peut le faire :
                  </strong>{" "}
                  la cocher ici la retire de celle qui la portait.
                </span>
              </span>
            </label>
          ) : null}
          {estDirigeant && brouillon.sortant ? (
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={brouillon.suiviOuverture}
                onChange={(e) => maj({ suiviOuverture: e.target.checked })}
                className="mt-0.5 size-4 shrink-0 rounded border-line accent-accent"
              />
              <span className="text-sm text-ink">
                Savoir quand un message est ouvert
                <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">
                  Une image invisible est ajoutée à vos messages ; son
                  chargement chez le destinataire signale l&apos;ouverture.{" "}
                  <strong className="font-medium text-ink">
                    C&apos;est un traitement de données dont vous êtes
                    responsable
                  </strong>{" "}
                  : le signal part de chez votre correspondant. Il est par
                  ailleurs peu fiable — la plupart des messageries bloquent ces
                  images, y compris la nôtre — et l&apos;absence de signal ne
                  veut jamais dire que le message n&apos;a pas été lu.
                </span>
              </span>
            </label>
          ) : null}
          {/* ── LA CASE « CRÉER UN PROSPECT » A ÉTÉ RETIRÉE ──────────────
              ⚠️  Elle créait une fiche CRM dès qu'un inconnu écrivait. Mesuré
                  sur la première boîte réellement raccordée : quarante-sept
                  prospects en deux minutes — Deezer, Deliveroo, La Poste, des
                  alertes de sécurité Google. Aucun n'était un prospect.

                  L'avertissement sous la case ne suffisait pas, et c'était
                  prévisible : personne ne lit un avertissement qui contredit la
                  case qu'il vient de cocher.

                  L'action est désormais PROPOSÉE à la lecture du message —
                  « cet expéditeur n'a pas de fiche », et un bouton qui ouvre le
                  formulaire prérempli. Ne pas remettre la case : le réglage est
                  forcé à zéro côté Frappe par `documentFrappe`. */}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button visite="messagerie-valider" onClick={onEnregistrer} disabled={envoi || microsoft}>
            {envoi ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Connexion au serveur…
              </>
            ) : (
              <>
                <Check className="size-3.5" />
                {modification ? "Enregistrer" : "Raccorder"}
              </>
            )}
          </Button>
          <Button variant="ghost" onClick={onAnnuler} disabled={envoi}>
            Annuler
          </Button>
          {/* Dit avant le clic : l'enregistrement ouvre de vraies connexions
              IMAP et SMTP, et un serveur lent fait patienter plusieurs
              secondes. Sans cette phrase, l'attente passe pour un blocage. */}
          {!envoi ? (
            <span className="text-xs text-ink-muted">
              Vos identifiants sont vérifiés auprès de votre hébergeur.
            </span>
          ) : null}
        </div>
      </div>
    </Section>
  );
}
