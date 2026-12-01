import { MODELES_SESSION, type CibleAction, type TypeSession } from "@/config/sessions";
import type { Proposition } from "@/lib/agents/proposition";
import { COURRIEL_MAX, rapportNomme, texteDuCompteRendu, type LocuteurNomme } from "@/lib/sessions/lecture";

/**
 * Ce qu'une séance permet d'OUVRIR dans les autres logiciels.
 *
 * ── Le geste, et sa limite ──────────────────────────────────────────────────
 *
 * Une action relevée dans un compte-rendu — « rappeler le fournisseur avant
 * vendredi » — devient un bouton qui OUVRE le bon écran, quelques champs déjà
 * remplis. L'assistant n'écrit rien : l'utilisateur relit et enregistre
 * lui-même.
 *
 * ⚠️  Le bouton dira « Ouvrir le formulaire prérempli », jamais « Créer la
 *     tâche ». Un compte-rendu dont on croit à tort que les actions sont
 *     parties est plus dangereux qu'un compte-rendu inerte : on ne relance
 *     personne, et on découvre trois semaines plus tard que rien n'a été fait.
 *
 * ── Autre chose que des tâches (05/10/2026) ─────────────────────────────────
 *
 * Tout partait au planning. Rappeler un client est une RELANCE du CRM ; lui
 * écrire est un MESSAGE, qui s'ouvre dans la messagerie avec son brouillon ; lui
 * chiffrer quelque chose est un DEVIS ; une société évoquée est une PISTE. Le
 * type que l'analyse donne à chaque action choisit l'écran — la table vit dans
 * `config/sessions.ts`, et un test vérifie que chaque écran existe.
 *
 * ── Ce qu'on ne préremplit PAS, et pourquoi ─────────────────────────────────
 *
 * LE RESPONSABLE. Il est du texte libre issu de l'oral, et le garde-fou de
 * l'analyse demande de garder « speaker_2 » quand aucun nom n'a été prononcé.
 * Un champ de lien Frappe exige un identifiant EXACT : « Marie » n'en est pas
 * un, et « le chantier Dupont » ne vaudra jamais `PROJ-0042`. On l'écrit donc
 * dans la description, en toutes lettres, à confirmer par un humain.
 *
 * LE PROJET, LE CLIENT. Même raison. Ils n'entrent que par le contexte de
 * séance, choisi à la main dans une liste — jamais reconstitués depuis un nom
 * prononcé, qui rattacherait la tâche au mauvais chantier sans que cela se voie.
 * C'est aussi pourquoi un devis s'ouvre VIDE : il s'adresse à une fiche client.
 *
 * L'ÉCHÉANCE PARLÉE. « fin de semaine » n'est pas une date. Seule
 * `echeance_iso`, calculée par le modèle depuis la date de séance et validée
 * au format strict, est posée. À défaut, le champ reste vide — et la phrase
 * prononcée figure dans la description.
 *
 * LE DESTINATAIRE D'UN MESSAGE. Une adresse dictée sort du transcripteur en
 * toutes lettres (« arobase », « point ») : la reconstituer en fabriquerait une.
 * Le brouillon s'ouvre sans destinataire, et la messagerie le dit.
 */

/** Une action du rapport, et ce qu'on peut en faire. */
export interface ActionProposee {
  /** Champ du rapport d'où elle vient, et rang — pour la retrouver. */
  champ: string;
  index: number;
  /** Ce qui s'affiche dans le compte-rendu. */
  intitule: string;
  /** Ce vers quoi elle mène, en clair — « Tâche du planning », « Relance du CRM ». */
  cible: string;
  /** L'écran visé, sans ses paramètres : c'est lui qui choisit l'icône. */
  chemin: string;
  /** Ce que la séance en a dit de plus : le responsable annoncé, l'échéance. */
  precisions: string[];
  proposition: Proposition;
}

/** Ce qui tient dans un champ d'adresse sans faire refuser la page. */
const OBJET_MAX = 250;

const CIVILITE = /^(m\.?|mr\.?|mme\.?|mlle\.?|monsieur|madame|mademoiselle|dr\.?|docteur|me|ma[îi]tre)\s+(?=\S)/i;

/**
 * Le prénom et le nom d'une personne nommée en réunion.
 *
 * « Paul Leroy » se pose en deux champs. « M. Leroy » n'a pas de prénom : la
 * civilité en tient lieu — le prénom est le seul champ obligatoire d'une piste,
 * et « M. Leroy » se lit dans une liste, ce que « Leroy » seul ne fait pas.
 *
 * Rend `null` pour ce qui n'est pas un nom : un intervenant non nommé, une
 * fonction (« le directeur des achats »).
 */
export function prenomEtNom(personne: string): { prenom: string; nom: string } | null {
  const texte = personne.replace(/\s+/g, " ").trim();
  if (!texte || /^(?:speaker[_\s-]?\d+|intervenant(?:\s+\d+)?)$/i.test(texte)) return null;
  // Une fonction commence par un article ou une minuscule ; un nom, par une capitale.
  if (!/^\p{Lu}/u.test(texte)) return null;

  const civilite = CIVILITE.exec(texte);
  if (civilite) {
    const reste = texte.slice(civilite[0].length).trim();
    const mots = reste.split(" ");
    // « Madame Sophie Martin » a un prénom ; « M. Leroy » n'en a pas.
    if (mots.length >= 2) return { prenom: mots[0], nom: mots.slice(1).join(" ") };
    // « M » et « Mr » s'écrivent « M. » ; « Mme », « Dr » et « Me » ne prennent pas de point.
    const ecrite = /^mr?\.?$/i.test(civilite[1]) ? "M." : civilite[1].replace(/\.$/, "");
    return { prenom: ecrite.charAt(0).toUpperCase() + ecrite.slice(1), nom: reste };
  }
  const mots = texte.split(" ");
  return { prenom: mots[0], nom: mots.slice(1).join(" ") };
}

/** La cible d'un bloc : celle de son type, sinon celle du champ. */
function cibleDuBloc(
  champ: (typeof MODELES_SESSION)[TypeSession]["champs"][number],
  bloc: Record<string, unknown>,
): CibleAction | undefined {
  const selon = champ.ciblesParValeur;
  const valeur = selon ? String(bloc[selon.colonne] ?? "").trim() : "";
  return (selon && valeur ? selon.cibles[valeur] : undefined) ?? champ.cible;
}

/**
 * Transforme les blocs ACTIONNABLES d'un rapport en propositions.
 *
 * Fonction PURE : aucun réseau, aucun état. Testable seule, comme
 * `trierPrefill` — c'est ce qui permet de vérifier qu'elle n'invente rien.
 */
export function propositionsDuRapport(params: {
  type: TypeSession;
  rapport: Record<string, unknown> | null;
  titreSession: string;
  dateSession: string | null;
  idSession: string;
  /** Identifiant Frappe du projet de rattachement, choisi par un humain. */
  projet?: string | null;
  /** Les intervenants, pour écrire leur nom et non « speaker_2 ». */
  locuteurs?: readonly LocuteurNomme[];
  /** Qui lit la fiche : c'est lui qui signera un message. */
  lecteur?: string | null;
}): ActionProposee[] {
  if (!params.rapport) return [];
  const modele = MODELES_SESSION[params.type];
  if (!modele) return [];
  const rapport = rapportNomme(params.rapport, params.locuteurs ?? []);

  const sorties: ActionProposee[] = [];

  for (const champ of modele.champs) {
    if (champ.forme !== "blocs" || (!champ.cible && !champ.ciblesParValeur)) continue;
    const blocs = rapport[champ.cle];
    if (!Array.isArray(blocs)) continue;

    blocs.forEach((brut, index) => {
      if (!brut || typeof brut !== "object") return;
      const b = brut as Record<string, unknown>;
      const cible = cibleDuBloc(champ, b);
      if (!cible) return;

      const intitule = String(b[cible.intitule] ?? "").trim();
      if (!intitule) return;

      const responsable = String(b.responsable ?? "").trim();
      const echeanceDite = String(b.echeance ?? "").trim();
      const echeanceIso = String(b.echeance_iso ?? "").trim();
      const citation = String(b.citation ?? "").trim();
      const qui = String(b.qui ?? "").trim();

      const precisions = [
        responsable ? `Responsable annoncé : ${responsable}` : "",
        echeanceDite ? `Échéance : ${echeanceDite}` : "",
      ].filter(Boolean);

      // ── Un message : la messagerie, ouverte sur son brouillon ─────────────
      if (cible.genre === "message") {
        const brouillon = String(b.brouillon ?? "").trim();
        const objet = String(b.objet_message ?? "").trim() || intitule;
        // ⚠️  « Bonjour » et la signature sont posés ICI. Le modèle n'écrit que
        //     le corps : laissé libre, il signe d'un nom ou d'une adresse de son
        //     cru. Celui qui signe est celui qui ouvre le brouillon.
        const corps = ["Bonjour,", brouillon, `Cordialement,${params.lecteur?.trim() ? `\n${params.lecteur.trim()}` : ""}`]
          .filter(Boolean)
          .join("\n\n");
        sorties.push({
          champ: champ.cle,
          index,
          intitule,
          cible: cible.libelle,
          chemin: cible.chemin,
          precisions: [...precisions, brouillon ? "Brouillon prêt à relire" : "Message à rédiger"],
          proposition: {
            type: "CreateDraft",
            subject: intitule,
            path: cible.chemin,
            // `composer` ouvre la fenêtre de rédaction ; pas de destinataire —
            // voir l'en-tête de ce fichier.
            defaults: { composer: "1", objet: objet.slice(0, OBJET_MAX), corps: corps.slice(0, COURRIEL_MAX) },
          },
        });
        return;
      }

      // ── La description est écrite PAR NOUS, pas par le modèle ──────────
      //
      // C'est là que va tout ce qui ne peut pas devenir un champ : le
      // responsable annoncé, l'échéance telle qu'elle a été dite, les mots
      // exacts, et d'où ça vient. Un lecteur de la tâche, trois semaines plus
      // tard, doit pouvoir remonter à la réunion sans demander à personne.
      const description = [
        responsable ? `Responsable annoncé en réunion : ${responsable} — à confirmer.` : "",
        echeanceDite && !echeanceIso ? `Échéance annoncée : « ${echeanceDite} ».` : "",
        citation ? `Extrait : « ${citation} »${qui ? ` — ${qui}` : ""}` : "",
        "",
        `Issu de « ${params.titreSession} »${params.dateSession ? ` du ${params.dateSession}` : ""}.`,
        `Compte-rendu : /sessions/${params.idSession}`,
      ]
        .filter((l, i, t) => l !== "" || (i > 0 && t[i - 1] !== ""))
        .join("\n")
        .trim();

      // La correspondance est déclarée au registre : colonne du rapport →
      // champ du formulaire. Elle ne cite que des champs qui existent, sinon
      // `trierPrefill` les écarte et le bouton promet plus qu'il ne pose.
      const defaults: Record<string, string> = {};
      for (const [colonne, champCible] of Object.entries(cible.correspondance)) {
        const v = String(b[colonne] ?? "").trim();
        if (v) defaults[champCible] = v;
      }

      // Une personne : prénom et nom — ou, faute de personne, la société dans
      // le prénom, seul champ qu'une piste exige.
      if (cible.personne) {
        const personne = prenomEtNom(String(b[cible.personne.colonne] ?? ""));
        const aDefaut = cible.personne.aDefaut ? String(b[cible.personne.aDefaut] ?? "").trim() : "";
        if (personne?.prenom) defaults[cible.personne.prenom] = personne.prenom;
        else if (aDefaut) defaults[cible.personne.prenom] = aDefaut;
        if (personne?.nom) defaults[cible.personne.nom] = personne.nom;
      }

      // La description n'existe pas partout — une piste n'en a pas. On ne la
      // pose que si l'écran visé déclare le champ qui la reçoit.
      const aPoser = Object.keys(defaults).length > 0;
      if (cible.description && aPoser) defaults[cible.description] = description;

      // Le projet vient du contexte de séance, choisi dans une liste par un
      // humain : c'est un identifiant Frappe, pas un nom entendu.
      if (params.projet && cible.chemin === "/gantt/taches/nouveau") {
        defaults.project = params.projet;
      }

      sorties.push({
        champ: champ.cle,
        index,
        intitule,
        cible: cible.libelle,
        chemin: cible.chemin,
        precisions,
        proposition: aPoser
          ? {
              // `CreateDraft` commande le libellé « Ouvrir le formulaire
              // prérempli » dans `libelleProposition`. C'est la seule façon
              // d'énoncer ce que le bouton fait vraiment.
              type: "CreateDraft",
              subject: intitule,
              path: cible.chemin,
              defaults,
            }
          : // Rien à poser : le bouton dit « Ouvrir l'écran », pas « prérempli ».
            { subject: intitule, path: cible.chemin },
      });
    });
  }

  return sorties;
}

/**
 * Le compte-rendu lui-même, à envoyer : un brouillon dans la messagerie.
 *
 * C'est le premier geste après une réunion, et le produit ne l'offrait pas — il
 * fallait exporter un PDF, ouvrir sa messagerie, le joindre. Le texte est celui
 * de la page (`texteDuCompteRendu`), composé par le code : rien n'y est rédigé
 * de nouveau.
 *
 * Rend `null` pour un rapport sans rien à envoyer.
 */
export function propositionDEnvoi(params: {
  type: TypeSession;
  rapport: Record<string, unknown> | null;
  titreSession: string;
  dateSession: string | null;
  locuteurs?: readonly LocuteurNomme[];
  lecteur?: string | null;
}): Proposition | null {
  if (!params.rapport) return null;
  const corps = texteDuCompteRendu({
    type: params.type,
    rapport: rapportNomme(params.rapport, params.locuteurs ?? []),
    titre: params.titreSession,
    date: params.dateSession,
    signataire: params.lecteur,
  });
  if (!corps) return null;
  const objet = `Compte-rendu — ${params.titreSession.trim()}${params.dateSession ? ` (${params.dateSession})` : ""}`;
  return {
    type: "CreateDraft",
    subject: "Envoyer le compte-rendu",
    path: "/mail",
    defaults: { composer: "1", objet: objet.slice(0, OBJET_MAX), corps },
  };
}
