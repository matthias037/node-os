import "server-only";

import { TOUTES_RESSOURCES, ressourceParSlug } from "@/config/ressources";
import {
  enregistrerOutil,
  OutilRefuseError,
  type ContexteOutil,
  type LienEcran,
  type Outil,
  type ResultatOutil,
} from "@/lib/atelier/registre";
import { markdownEnTexte } from "@/lib/mail/texte";
import { controleDuMessage, defautDuMessage } from "@/lib/atelier/message";
import { APRES_L_ENVOI } from "@/lib/atelier/fil";

/**
 * Proposer un écran — une liste, une fiche, un formulaire prérempli, un brouillon.
 *
 * ── Ce que ces outils reprennent des anciens assistants ───────────────────
 *
 * Les assistants des logiciels ne lisaient pas les données : ils orientaient.
 * « Ouvre mes affaires en cours » rendait un bouton vers l'écran. C'était leur
 * seul geste fiable, et il reste utile — une liste de quarante devis se lit
 * mieux dans le logiciel que dans une réponse.
 *
 * ── Pourquoi le lien est COMPOSÉ ici ──────────────────────────────────────
 *
 * ⚠️  Le modèle nomme un écran ; il n'écrit pas d'adresse. Le chemin est
 *     reconstruit depuis le registre — `/${base}/${slug}` — et jamais repris de
 *     ce qu'il a écrit : un `https://…` ou un `javascript:…` dans un champ
 *     « chemin » sortirait la personne du logiciel sur un clic.
 *
 * ⚠️  RIEN N'EST ÉCRIT par ces outils. Un formulaire prérempli n'existe qu'une
 *     fois relu et enregistré par la personne ; un brouillon ne part que si elle
 *     l'envoie. C'est pour cela qu'ils ne demandent aucun accord.
 */

function ecranDe(valeur: unknown) {
  const brut = String(valeur ?? "").trim();
  // « /crm/pistes », « crm/pistes », « pistes », « Pistes » : tout ce qui
  // désigne sans ambiguïté un écran du registre.
  const segments = brut.split("?")[0].split("/").filter(Boolean);
  const slug = segments[segments.length >= 2 ? 1 : 0] ?? "";
  return (
    ressourceParSlug(slug) ??
    TOUTES_RESSOURCES.find((r) => r.libelle.toLowerCase() === brut.toLowerCase())
  );
}

function exigerOuvrable(base: string, slug: string | null, ctx: ContexteOutil): void {
  if (ctx.basesAutorisees.length > 0 && !ctx.basesAutorisees.includes(base)) {
    throw new OutilRefuseError("Ce logiciel ne fait pas partie de votre forfait.");
  }
  if (slug && ctx.ecransRetires.includes(`${base}/${slug}`)) {
    throw new OutilRefuseError("Cet écran ne fait pas partie de ceux qui vous sont ouverts.");
  }
}

function lienDeLEcran(p: Record<string, unknown>): LienEcran | undefined {
  const r = ecranDe(p.ecran);
  if (!r) return undefined;
  const racine = `/${r.base}/${r.slug}`;

  const fiche = String(p.fiche ?? "").trim();
  if (fiche) {
    return { href: `${racine}/${encodeURIComponent(fiche)}`, libelle: `Ouvrir : ${r.libelleSingulier} « ${fiche} »` };
  }

  const formulaire =
    p.formulaire && typeof p.formulaire === "object" && !Array.isArray(p.formulaire)
      ? (p.formulaire as Record<string, unknown>)
      : null;
  if (formulaire) {
    // ⚠️  Seuls des champs SIMPLES voyagent dans l'adresse ; l'écran, lui,
    //     n'accepte que ceux que son registre déclare (`trierPrefill`) et montre
    //     ceux qu'il écarte. Une valeur inventée ne s'écrit donc nulle part.
    const params = new URLSearchParams();
    for (const [cle, valeur] of Object.entries(formulaire)) {
      if (valeur === null || valeur === undefined || valeur === "" || typeof valeur === "object") continue;
      if (!/^[a-z][a-z0-9_]{0,60}$/.test(cle)) continue;
      params.set(cle, String(valeur).slice(0, 300));
    }
    const requete = params.toString();
    return {
      href: `${racine}/nouveau${requete ? `?${requete}` : ""}`,
      libelle: `Ouvrir le formulaire prérempli : ${r.nouveauLibelle.toLowerCase()}`,
    };
  }

  return { href: racine, libelle: `Ouvrir : ${r.libelle}` };
}

const OUVRIR: Outil = {
  nom: "ouvrir_ecran",
  titre: "Proposer un écran",
  lecture: true,
  propose: true,
  description:
    "Propose à la personne un bouton qui ouvre un écran du logiciel : une liste, une fiche, ou " +
    "un formulaire de création prérempli qu'elle relira et enregistrera elle-même. N'écrit rien. " +
    "À utiliser quand elle veut VOIR quelque chose, ou quand elle préfère remplir elle-même. " +
    "Les écrans possibles sont ceux listés dans tes consignes (« /crm/pistes », « /erp/devis »…).",
  parametres: {
    type: "object",
    properties: {
      ecran: { type: "string", description: "L'écran de liste. Ex. « /crm/pistes », « /erp/factures-vente »." },
      fiche: { type: "string", description: "Facultatif : l'identifiant d'une fiche à ouvrir." },
      formulaire: {
        type: "object",
        description:
          "Facultatif : ouvre le formulaire de CRÉATION avec ces champs préremplis. " +
          "Ex. {\"party_name\":\"ACME\",\"valid_till\":\"2026-10-31\"}.",
      },
    },
    required: ["ecran"],
  },
  portee: () => "reversible",
  apercu: (p) => lienDeLEcran(p)?.libelle ?? `Ouvrir « ${String(p.ecran ?? "")} »`,
  lienApres: (p) => lienDeLEcran(p),

  async executer(p, ctx): Promise<ResultatOutil> {
    const r = ecranDe(p.ecran);
    if (!r) {
      throw new OutilRefuseError(
        `L'écran « ${String(p.ecran ?? "")} » n'existe pas. Utilise un des écrans listés dans tes consignes.`,
      );
    }
    exigerOuvrable(r.base, r.slug, ctx);
    const lien = lienDeLEcran(p);
    return {
      donnee: { propose: lien?.libelle, note: "Un bouton est affiché à la personne. Rien n'a été écrit." },
      resume: "Bouton proposé.",
    };
  },
};

function lienDuBrouillon(p: Record<string, unknown>): LienEcran {
  const params = new URLSearchParams({ composer: "1" });
  const a = String(p.destinataires ?? "").trim();
  const objet = String(p.objet ?? "").trim();
  const corps = markdownEnTexte(String(p.message ?? ""));
  if (a) params.set("a", a.slice(0, 500));
  if (objet) params.set("objet", objet.slice(0, 250));
  // Une adresse ne porte pas un roman : au-delà, la personne complète dans la
  // messagerie. Le texte entier reste dans la conversation.
  if (corps) params.set("corps", corps.slice(0, 3500));
  return { href: `/mail?${params.toString()}`, libelle: "Ouvrir le message prérempli" };
}

const BROUILLON: Outil = {
  nom: "preparer_message",
  titre: "Préparer un message",
  lecture: true,
  propose: true,
  exige: "mail",
  description:
    "Prépare un e-mail SANS L'ENVOYER : propose un bouton qui ouvre la messagerie sur un brouillon " +
    "prérempli, que la personne relit, corrige et envoie elle-même. À utiliser SEULEMENT quand elle " +
    "demande de « préparer », « rédiger » ou « proposer » un message, ou quand l'adresse du " +
    "destinataire manque. Si elle dit « envoie » ou « relance », c'est « envoyer_email ». PLUSIEURS " +
    "destinataires : UN appel par destinataire, chacun avec son adresse — jamais un seul brouillon sans " +
    "destinataire pour plusieurs entreprises. " +
    "Le message est du TEXTE BRUT, complet et signé.",
  parametres: {
    type: "object",
    properties: {
      destinataires: { type: "string", description: "Adresses séparées par des virgules. Vide si inconnue." },
      objet: { type: "string" },
      message: { type: "string", description: "Le corps du message, en texte brut." },
    },
    required: ["objet", "message"],
  },
  portee: () => "reversible",
  controler: (p, lu) =>
    controleDuMessage(defautDuMessage(p, {
      destinataireExige: false,
      connu: lu.connu,
      duWeb: lu.duWeb,
      reservee: lu.reservee,
      presentation: lu.presentation,
      nombreConnu: lu.nombreConnu,
      echangeConnu: lu.echangeConnu,
    })),
  apercu: (p) =>
    `Préparer « ${String(p.objet ?? "").slice(0, 70)} »${p.destinataires ? ` pour ${String(p.destinataires)}` : ""}`,
  lienApres: (p) => lienDuBrouillon(p),

  async executer(p, ctx): Promise<ResultatOutil> {
    exigerOuvrable("mail", null, ctx);
    // ⚠️  « Envoie une relance à Henry » n'est pas « prépare un brouillon ». Le
    //     banc d'essai a vu le modèle choisir le brouillon trois fois sur
    //     quatre : la personne attendait une carte d'accord, elle recevait un
    //     bouton vers sa messagerie. Quand elle a dit d'ENVOYER et que l'adresse
    //     est connue, cet outil se récuse — et dit lequel appeler.
    //     « Tu leurs envoies un mail » (sa vraie demande du 14/10/2026) aussi :
    //     au banc, le brouillon passait faute de la deuxième personne.
    if (
      /\b(?:envoie|envoies|envoyez|envoyer|envoi|relance|relancez|relancer)\b/i.test(ctx.consigne) &&
      !/\b(?:brouillon|prépare|préparez|préparer|rédige|rédigez|rédiger|propose|proposez)\b/i.test(ctx.consigne) &&
      /[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+/.test(String(p.destinataires ?? ""))
    ) {
      throw new OutilRefuseError(
        "La personne a demandé d'ENVOYER ce message, pas de le préparer : appelle « envoyer_email » avec " +
          "ce même contenu. Une carte lui demandera son accord avant le départ.",
      );
    }
    // ⚠️  « Prépare un mail de présentation, et quand le mail est envoyé, mets-les
    //     en orange » (sa vraie demande du 14/10/2026) : un brouillon part par SA
    //     messagerie, et l'assistant ne sait jamais quand — l'étape d'après ne se
    //     fait pas. La carte d'accord, elle, lui montre le message avant le départ
    //     (c'est sa relecture), et l'assistant sait quand il est parti.
    const apres = APRES_L_ENVOI.exec(ctx.consigne);
    if (apres && /[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+/.test(String(p.destinataires ?? ""))) {
      throw new OutilRefuseError(
        `La demande enchaîne une étape APRÈS l'envoi (« ${apres[0]} ») : appelle « envoyer_email » avec ce même ` +
          "contenu. La carte d'accord lui montre le message avant qu'il parte — c'est sa relecture —, et tu sauras " +
          "quand il est parti pour faire l'étape suivante. Un brouillon partirait par sa messagerie sans que tu le saches.",
      );
    }
    return {
      donnee: {
        etat: "brouillon",
        note:
          "Le message N'EST PAS envoyé. Un bouton ouvre la messagerie sur ce brouillon ; " +
          "la personne l'enverra elle-même." +
          (String(p.destinataires ?? "").trim()
            ? ""
            : " L'adresse du destinataire manque : dis-le-lui en une phrase, elle la saisira dans le " +
              "brouillon. NE CHERCHE PAS davantage : le travail demandé est fait."),
      },
      resume: "Brouillon prêt — rien n'est parti.",
    };
  },
};

enregistrerOutil(OUVRIR);
enregistrerOutil(BROUILLON);
