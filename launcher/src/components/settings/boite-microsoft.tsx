"use client";

import { useState } from "react";
import { AlertTriangle, Check, FlaskConical, Link2, ShieldCheck } from "lucide-react";

import { Button } from "@/components/erp/button";
import { Section } from "@/components/erp/section";
import { ChampACopier, CLASSE_LIEN_BOUTON, Message, type Retour } from "@/components/ia/connecteurs-kit";
import { CarteReception } from "@/components/settings/reception-microsoft";
import {
  ETATS_DE_MA_LIAISON,
  RETOURS_BOITE_MICROSOFT,
  RETOURS_OUTLOOK,
  TEXTES_BOITE_MICROSOFT,
  TEXTES_OUTLOOK,
} from "@/config/boite-microsoft";
import { RETOURS_RECEPTION } from "@/config/reception-microsoft";
import { errorMessage, toApiError } from "@/lib/api-errors";
import { phraseDIssue, quand } from "@/lib/connecteurs/affichage";
import type { EtatDeLiaison } from "@/lib/mail/boite-microsoft";
import type { OffreMicrosoft } from "@/lib/mail/offre-microsoft";
import type { EtatDeMaReception } from "@/lib/mail/reception-etat";
import { momentDeReception } from "@/lib/mail/reception-vue";

/**
 * Relier SA boîte Microsoft 365, pour envoyer depuis NØDE OS — et, si la
 * personne le demande, y recevoir ses messages (`CarteReception`).
 *
 * ── Ce que ce bloc ne fait pas croire ──────────────────────────────────────
 *
 * Aucune pastille « connecté » : ce qu'il affiche vient de la liaison du compte
 * telle que le serveur l'a lue à l'instant. Et l'essai ne dit pas « message
 * arrivé » — Microsoft dit seulement s'il l'a pris en charge ; c'est la
 * personne qui le voit arriver, ou non, dans Outlook.
 *
 * Chacun ne relie que la sienne : le bloc est celui de la personne connectée,
 * Dirigeant compris. Les boîtes Microsoft 365 des autres apparaissent dans la
 * liste, avec leur état, et ne se relient pas d'ici.
 *
 * ── Deux boutons : Microsoft 365, et Outlook.com ───────────────────────────
 *
 * Une boîte outlook.com, hotmail ou live se relie par le compte Microsoft
 * PERSONNEL, à une autre porte (`lib/microsoft365/oauth.ts`). Le bloc ne montre
 * que le bouton qui convient au compte déjà relié : une boîte outlook.com ne
 * remplace pas un compte Microsoft 365, et l'inverse se fait en reliant ce
 * compte-là, par son propre bouton. Sans compte relié, les deux.
 */

const RELIER = "/api/settings/messagerie/microsoft/relier";

export interface MaBoiteMicrosoft {
  id: string;
  adresse: string;
  liaison: EtatDeLiaison | null;
}

export function BlocBoiteMicrosoft({
  offre,
  maBoite,
  retour,
  retourOutlook = false,
  monCompte = null,
  reception,
  surReception,
}: {
  offre: OffreMicrosoft;
  maBoite: MaBoiteMicrosoft | null;
  /** L'issue du parcours chez Microsoft, lue dans l'adresse au retour. */
  retour: string | null;
  /** Le parcours reliait une boîte outlook.com : l'issue se dit avec ses phrases. */
  retourOutlook?: boolean;
  /** La sorte du compte Microsoft déjà relié par la personne, s'il y en a un. */
  monCompte?: "professionnel" | "personnel" | null;
  /** La réception de SA boîte. Tenue par l'écran : la liste des boîtes doit changer avec elle. */
  reception: EtatDeMaReception;
  surReception: (etat: EtatDeMaReception) => void;
}) {
  const [essai, setEssai] = useState<Retour | undefined>(undefined);
  const [enCours, setEnCours] = useState(false);

  // Fermé : rien. Un espace auquel l'envoi n'est pas ouvert ne trouve ni bouton, ni lien.
  if (!offre.ouvert) return null;

  const t = TEXTES_BOITE_MICROSOFT;
  const outlook = offre.outlook;
  const active = maBoite?.liaison === "active";
  const aRefaire = maBoite && !active ? ETATS_DE_MA_LIAISON[(maBoite.liaison ?? "absente") as keyof typeof ETATS_DE_MA_LIAISON] : null;
  const approuve = quand(offre.approuveLe);
  // « Les réponses arrivent dans Outlook, pas ici » n'est vrai que tant que la
  // réception n'est pas en service : la phrase suit l'état, elle ne le précède pas.
  const recoit = ["premiere", "en_service", "en_difficulte"].includes(momentDeReception(reception));
  // Une réception que la liaison perdue a arrêtée repart AVEC la boîte : la
  // relier « pour recevoir » redemande les deux autorisations en une fois, et
  // remet la relève en service au retour — au lieu de deux gestes à la suite.
  const pourRecevoir = reception.ouverte && reception.releve ? "&pour=reception" : "";
  // Un bouton par sorte de compte — et seulement celui qui va au compte déjà relié.
  const boutonPro = monCompte !== "personnel";
  const boutonOutlook = outlook && monCompte !== "professionnel";
  // Un seul bouton et une boîte déjà là : c'est elle qu'on relie de nouveau.
  const deNouveau = Boolean(maBoite) && boutonPro !== boutonOutlook;
  const boutons = [
    ...(boutonPro
      ? [{ cle: "pro", href: `${RELIER}?compte=professionnel${pourRecevoir}`, libelle: deNouveau ? "Relier de nouveau ma boîte" : "Relier ma boîte Microsoft 365" }]
      : []),
    ...(boutonOutlook
      ? [{ cle: "outlook", href: `${RELIER}?compte=personnel${pourRecevoir}`, libelle: deNouveau ? "Relier de nouveau ma boîte" : "Relier ma boîte Outlook.com" }]
      : []),
  ];
  // L'administrateur n'existe que derrière un compte Microsoft 365.
  const lienDAdministrateur = monCompte === "personnel" ? null : offre.lienDApprobation;

  const essayer = async () => {
    setEnCours(true);
    setEssai(undefined);
    try {
      const res = await fetch("/api/settings/messagerie/microsoft/essai", { method: "POST" });
      if (!res.ok) throw await toApiError(res);
      const d = (await res.json()) as { message?: string };
      setEssai({ ton: "ok", texte: d.message ?? "Microsoft a pris le message en charge." });
    } catch (err) {
      setEssai({ ton: "erreur", texte: errorMessage(err) });
    } finally {
      setEnCours(false);
    }
  };

  return (
    <div id="boite-microsoft">
      <Section title={outlook ? TEXTES_OUTLOOK.titre : t.titre} description={outlook ? TEXTES_OUTLOOK.resume : t.resume}>
        <div className="space-y-4">
          {/* Deux tables, une seule issue : celles de la réception d'abord, qui sont plus précises.
              Pour une boîte outlook.com, les siennes d'abord : elles ne parlent ni d'administrateur ni d'Exchange. */}
          <Message
            retour={
              retourOutlook
                ? (phraseDIssue(RETOURS_OUTLOOK, retour) ?? phraseDIssue(RETOURS_RECEPTION, retour))
                : (phraseDIssue(RETOURS_RECEPTION, retour) ?? phraseDIssue(RETOURS_BOITE_MICROSOFT, retour))
            }
          />

          {active && maBoite ? (
            <>
              <p className="flex items-start gap-2 text-sm text-ink">
                <Check className="mt-0.5 size-4 shrink-0 text-[var(--color-ok)]" />
                <span>
                  Reliée : vos envois partent de <strong className="font-medium">{maBoite.adresse}</strong>, et se retrouvent dans
                  vos « Éléments envoyés » d&apos;Outlook.
                  {recoit || reception.ouverte ? null : " Les réponses de vos clients arrivent dans Outlook, pas ici."}
                </span>
              </p>
              <p className="text-xs leading-relaxed text-ink-muted">{t.limites}</p>

              <CarteReception reception={reception} surReception={surReception} lienDApprobation={lienDAdministrateur} />

              {offre.enEssai ? (
                <div className="space-y-3 rounded-xl border border-line bg-surface-2 px-4 py-3">
                  <p className="flex items-start gap-2 text-sm text-ink">
                    <FlaskConical className="mt-0.5 size-4 shrink-0 text-ink-muted" />
                    <span>
                      <strong className="font-medium">Essai de l&apos;envoi.</strong> {t.essai}
                    </span>
                  </p>
                  <Button onClick={() => void essayer()} disabled={enCours}>
                    {enCours ? "Envoi de l'essai…" : "M'envoyer un message d'essai"}
                  </Button>
                  <Message retour={essai} />
                </div>
              ) : null}
            </>
          ) : (
            <>
              {aRefaire ? (
                <p className="flex items-start gap-2 text-sm text-[var(--color-danger)]">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <span>{aRefaire}</span>
                </p>
              ) : (
                <>
                  <p className="text-sm leading-relaxed text-ink">
                    <strong className="font-medium">Ce que NØDE OS fait dans votre compte.</strong> {t.acces}
                  </p>
                  <p className="text-xs leading-relaxed text-ink-muted">{t.limites}</p>
                </>
              )}

              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  {boutons.map((b) => (
                    <a key={b.cle} href={b.href} className={CLASSE_LIEN_BOUTON}>
                      <Link2 className="size-3.5" />
                      {b.libelle}
                    </a>
                  ))}
                </div>
                <p className="text-xs text-ink-muted">{outlook ? TEXTES_OUTLOOK.quelsComptes : t.quelsComptes}</p>
              </div>

              {/* ── L'accord de l'administrateur : dit AVANT le clic ─────────────
                  C'est Microsoft qui l'exige, et il le dit sur un écran en anglais
                  où la personne ne peut rien faire. Mieux vaut qu'elle le lise ici. */}
              {!boutonPro ? null : approuve ? (
                <p className="flex items-start gap-2 text-xs leading-relaxed text-ink-muted">
                  <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-[var(--color-ok)]" />
                  <span>L&apos;administrateur de votre Microsoft 365 a approuvé l&apos;envoi par NØDE OS {approuve}.</span>
                </p>
              ) : offre.lienDApprobation ? (
                <div className="space-y-2 rounded-xl border border-line bg-surface-2 px-4 py-3">
                  <p className="flex items-start gap-2 text-xs leading-relaxed text-ink-muted">
                    <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
                    <span>{t.approbation}</span>
                  </p>
                  <ChampACopier valeur={offre.lienDApprobation} libelle="Lien d'approbation pour l'administrateur Microsoft 365" />
                </div>
              ) : null}
            </>
          )}
        </div>
      </Section>
    </div>
  );
}
