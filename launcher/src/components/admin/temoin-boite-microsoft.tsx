"use client";

import { BlocBoiteMicrosoft, type MaBoiteMicrosoft } from "@/components/settings/boite-microsoft";
import { MOTIFS_D_ARRET, PASSES_MANQUEES } from "@/config/reception-microsoft";
import type { OffreMicrosoft } from "@/lib/mail/offre-microsoft";
import type { EtatDeMaReception } from "@/lib/mail/reception-etat";
import type { EtatDeReleve } from "@/lib/mail/releve-depot";

/**
 * Le bloc « Votre boîte Microsoft 365 » des réglages de la messagerie, sur la
 * planche de charte.
 *
 * L'écran réel demande une session, une base, et un compte Microsoft 365 relié.
 * Celui-ci est inventé : il montre côte à côte ce que le bloc sait dire — avant
 * de relier (ce que NØDE OS fera, ce qu'il ne fera pas, et l'accord de
 * l'administrateur dit AVANT le clic), une boîte reliée, une liaison que
 * Microsoft ne reconnaît plus — puis la carte de la réception dans chacun de
 * ses états : à demander, en service avec sa preuve, à vérifier, arrêtée.
 *
 * ⚠️  RIEN N'EST LU NI ÉCRIT. Les boutons appellent les vraies routes, qui
 *     refusent faute de session ; le lien d'approbation est factice.
 */

const OFFRE: OffreMicrosoft = {
  ouvert: true,
  enEssai: false,
  approuveLe: null,
  lienDApprobation: "https://node-os.fr/api/microsoft365/approbation?e=EXEMPLE.ne-repond-pas",
  reception: true,
  outlook: false,
};

const BOITE: MaBoiteMicrosoft = { id: "temoin", adresse: "paul.durand@atelier-durand.fr", liaison: "active" };

/** La réception n'est pas ouverte à l'espace : le bloc ne dit rien d'elle. */
const FERMEE: EtatDeMaReception = { ouverte: false, enEssai: false, autorisee: false, approuveLe: null, releve: null };
const A_DEMANDER: EtatDeMaReception = { ...FERMEE, ouverte: true };

const RELEVE: EtatDeReleve = {
  boiteId: "temoin",
  demandeLe: "2026-10-08T07:12:00.000Z",
  depuis: "2026-09-29T08:00:00.000Z",
  copies: 128,
  arretMotif: null,
  dernierePasseLe: "2026-10-08T12:05:00.000Z",
  dernierSuccesLe: "2026-10-08T12:05:00.000Z",
  dernierDetail: "3 messages copiés. 1 pièce jointe non copiée.",
  echecsDeSuite: 0,
};

const rien = () => undefined;

const colonnes: Array<{ titre: string; bloc: React.ReactNode }> = [
  {
    titre: "Avant de relier — l'accord de l'administrateur, dit avant le clic",
    bloc: <BlocBoiteMicrosoft offre={OFFRE} maBoite={null} retour={null} reception={FERMEE} surReception={rien} />,
  },
  {
    titre: "Avant de relier — une boîte Outlook.com se relie aussi : deux boutons",
    bloc: <BlocBoiteMicrosoft offre={{ ...OFFRE, outlook: true }} maBoite={null} retour={null} reception={FERMEE} surReception={rien} />,
  },
  {
    titre: "Boîte Outlook.com reliée — au retour de Microsoft",
    bloc: (
      <BlocBoiteMicrosoft
        offre={{ ...OFFRE, outlook: true }}
        maBoite={{ ...BOITE, adresse: "atelier.durand@hotmail.fr" }}
        retour="relie"
        retourOutlook
        monCompte="personnel"
        reception={FERMEE}
        surReception={rien}
      />
    ),
  },
  {
    titre: "Boîte reliée, espace à l'essai — au retour de Microsoft, réception fermée",
    bloc: (
      <BlocBoiteMicrosoft
        offre={{ ...OFFRE, enEssai: true, approuveLe: "2026-10-07T08:12:00.000Z" }}
        maBoite={BOITE}
        retour="relie"
        reception={FERMEE}
        surReception={rien}
      />
    ),
  },
  {
    titre: "Liaison que Microsoft ne reconnaît plus",
    bloc: (
      <BlocBoiteMicrosoft
        offre={{ ...OFFRE, approuveLe: "2026-10-07T08:12:00.000Z" }}
        maBoite={{ ...BOITE, liaison: "rompue" }}
        retour={null}
        reception={FERMEE}
        surReception={rien}
      />
    ),
  },
  {
    titre: "Réception à demander — ce qui sera copié, dit avant le clic",
    bloc: <BlocBoiteMicrosoft offre={OFFRE} maBoite={BOITE} retour={null} reception={A_DEMANDER} surReception={rien} />,
  },
  {
    titre: "Réception en service — au retour de Microsoft, avec sa preuve",
    bloc: (
      <BlocBoiteMicrosoft
        offre={OFFRE}
        maBoite={BOITE}
        retour="recoit"
        reception={{ ...A_DEMANDER, autorisee: true, releve: RELEVE }}
        surReception={rien}
      />
    ),
  },
  {
    titre: "Première relève — demandée, pas encore constatée",
    bloc: (
      <BlocBoiteMicrosoft
        offre={OFFRE}
        maBoite={BOITE}
        retour={null}
        reception={{ ...A_DEMANDER, autorisee: true, releve: { ...RELEVE, copies: 0, dernierePasseLe: null, dernierSuccesLe: null, dernierDetail: null } }}
        surReception={rien}
      />
    ),
  },
  {
    titre: "Réception à vérifier — trois relèves manquées de suite",
    bloc: (
      <BlocBoiteMicrosoft
        offre={OFFRE}
        maBoite={BOITE}
        retour={null}
        reception={{
          ...A_DEMANDER,
          autorisee: true,
          releve: { ...RELEVE, dernierePasseLe: "2026-10-08T12:20:00.000Z", dernierDetail: PASSES_MANQUEES.microsoft, echecsDeSuite: 3 },
        }}
        surReception={rien}
      />
    ),
  },
  {
    titre: "Réception arrêtée d'office — l'autorisation a été retirée",
    bloc: (
      <BlocBoiteMicrosoft
        offre={OFFRE}
        maBoite={BOITE}
        retour={null}
        reception={{ ...A_DEMANDER, releve: { ...RELEVE, arretMotif: MOTIFS_D_ARRET.accord, dernierDetail: MOTIFS_D_ARRET.accord, echecsDeSuite: 1 } }}
        surReception={rien}
      />
    ),
  },
  {
    titre: "Microsoft a refusé la lecture — la boîte envoie, mais ne reçoit pas",
    bloc: <BlocBoiteMicrosoft offre={OFFRE} maBoite={BOITE} retour="lecture_refusee" reception={A_DEMANDER} surReception={rien} />,
  },
];

export function TemoinBoiteMicrosoft() {
  return (
    <div className="grid gap-6 xl:grid-cols-3">
      {colonnes.map((c) => (
        // `min-w-0` : sans lui, un enfant de grille prend la largeur de son
        // contenu le plus long et fait déborder toute la planche sur un téléphone.
        <div key={c.titre} className="min-w-0 space-y-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{c.titre}</p>
          {c.bloc}
        </div>
      ))}
    </div>
  );
}
