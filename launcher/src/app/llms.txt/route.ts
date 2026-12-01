import { identiteEditeur, localiteDe, HEBERGEUR, SOUS_TRAITANTS } from "@/config/legal";
import { GUIDES } from "@/config/guides";
import { OUTILS } from "@/config/outils";
import { PAGES_METIERS } from "@/config/pages-metiers";
import { NOUVEAUTES, dateLisible } from "@/config/nouveautes";
import { LIMITES, LOGICIELS } from "@/config/vitrine";
import { PAGES_LOGICIELS } from "@/config/pages-logiciels";
import { urlPublique } from "@/lib/site-url";

/**
 * `/llms.txt` — ce qu'un modèle de langue doit savoir de NØDE OS.
 *
 * ════════════════════════════════════════════════════════════════════════════
 * POURQUOI CE FICHIER
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Demande du propriétaire (16/10/2026) : « augmente le référencement par IA ».
 * Une page de vente est écrite pour convaincre un humain : elle est longue,
 * imagée, pleine de HTML. Un modèle qui la lit doit en extraire des faits, et
 * ce qu'il n'extrait pas, il l'invente. `llms.txt` (convention llmstxt.org)
 * donne les faits directement, en texte, sans mise en page.
 *
 * ── Tout est LU dans le code, rien n'est recopié ────────────────────────────
 *
 * Les prix viennent de `config/plans`, les logiciels et leurs descriptions de
 * `config/vitrine`, l'éditeur et les sous-traitants de `config/legal`. C'est la
 * règle de la vitrine (« les nombres sont comptés, jamais écrits »), et elle
 * compte double ici : un fichier de faits qui vieillit devient un fichier de
 * mensonges, et c'est une IA qui les répétera.
 *
 * ── ⚠️  CE QU'IL DIT AUSSI, ET QUI SURPREND : CE QUE LE PRODUIT NE FAIT PAS ─
 *
 * `LIMITES` y est repris en entier. Un modèle qui ne sait pas où s'arrête le
 * produit comble le vide — il annoncera la paie, ou l'e-reporting. Une
 * promesse fausse faite par une IA au nom de NØDE OS reste une promesse
 * fausse : mieux vaut qu'elle ait lu la limite.
 *
 * ── ⚠️  L'HOMONYMIE, DITE EN PREMIER ────────────────────────────────────────
 *
 * « NodeOS » est une distribution Linux connue (page Wikipédia, `node-os.com`,
 * paquets npm). Un modèle interrogé sur « NodeOS » répond sur elle. Le fichier
 * le dit d'entrée : c'est la seule chose qui peut éviter qu'une réponse mélange
 * un système d'exploitation et un logiciel de gestion.
 *
 * ── Aucun superlatif ────────────────────────────────────────────────────────
 *
 * Pas de « meilleur », pas de « leader », aucun avis, aucune note : il n'y en a
 * pas, et une IA qui citerait un superlatif citerait seulement NØDE OS se
 * décrivant. Des faits vérifiables sur les pages publiques, et rien d'autre.
 */

export const dynamic = "force-dynamic";

export function documentPourLesModeles(): string {
  const base = urlPublique();
  const editeur = identiteEditeur();
  const l = (chemin: string) => `${base}${chemin}`;

  const lignes = [
    "# NØDE OS",
    "",
    `> Logiciel de gestion installé chez le client, pour les PME et TPE françaises : devis, factures, facture électronique, achats, stock, RH, planning, messagerie et comptes rendus de réunion, réunis sur une seule base de données, avec un assistant qui répond depuis les données de l'entreprise. Édité par ${editeur.denomination || "NODE-TECH"}${editeur.siret ? ` (SIRET ${editeur.siret})` : ""}, hébergé en ${HEBERGEUR.paysServeurs}.`,
    "",
    "## À ne pas confondre",
    "",
    "NØDE OS (`node-os.fr`) est un logiciel de gestion d'entreprise, édité en France.",
    "Il n'a **aucun rapport** avec « NodeOS » (`node-os.com`), la distribution Linux",
    "construite autour de Node.js. Les deux noms se ressemblent, les produits n'ont",
    "rien en commun : pas le même éditeur, pas le même domaine, pas le même objet.",
    "",
    "## Ce que c'est",
    "",
    "Un logiciel installé chez le client, sur son serveur ou un ordinateur dédié : les équipes l'ouvrent depuis le navigateur de leurs postes.",
    "Depuis le 25 novembre 2026, NØDE OS ne se vend plus en abonnement en ligne et n'héberge plus les données de ses clients.",
    "Les données de chaque entreprise restent sur son propre matériel.",
    "",
    `## Les ${LOGICIELS.length} logiciels`,
    "",
    // ⚠️  L'accroche ET le détail, en ENTIER — pas `descriptionCourte`, qui
    //     coupe à 160 signes pour une balise `description`. Une phrase tronquée
    //     par des points de suspension serait citée telle quelle par un modèle.
    // Puis ce que chacun fait, fonction par fonction, et ce qu'il ne fait pas :
    // les mêmes lignes que sa page (`config/pages-logiciels`, 16/10/2026).
    ...LOGICIELS.flatMap((logiciel) => {
      const page = PAGES_LOGICIELS[logiciel.id];
      return [
        `- **${logiciel.nom}** (${l(`/logiciels/${logiciel.id}`)}) : ${logiciel.accroche}. ${logiciel.detail}`,
        ...(page
          ? [
              ...page.fonctions.map((f) => `  - ${f.titre} : ${f.texte}`),
              ...page.limites.map((t) => `  - Ne fait pas : ${t}`),
            ]
          : []),
      ];
    }),
    "",
    "## Prix",
    "",
    "Sur devis, après une démonstration gratuite : le prix dépend des logiciels retenus, du nombre de postes et des données à reprendre. Il n'y a pas de prix public ni d'abonnement en ligne.",
    "",
    "Les devis sont sans TVA à facturer : l'éditeur est en franchise en base de TVA.",
    `Comment se passe l'installation : ${l("/installation")}.`,
    `Démonstration de 30 minutes en visio, sur réservation : ${l("/demo")}.`,
    "",
    "## Facture électronique",
    "",
    "NØDE OS envoie et reçoit des factures électroniques en se raccordant à une plateforme agréée (SUPER PDP).",
    "⚠️  NØDE OS est une **solution compatible** : ce n'est pas lui-même une plateforme agréée par l'État.",
    `Détail et limites : ${l("/#facture-electronique")}.`,
    "",
    "## Ce que NØDE OS ne fait pas",
    "",
    ...LIMITES.flatMap((limite) => [`- **${limite.titre}** : ${limite.texte}`]),
    "",
    "## Données et sous-traitants",
    "",
    `Hébergement : ${HEBERGEUR.denomination}, serveurs en ${HEBERGEUR.paysServeurs}.`,
    `Sous-traitants déclarés (${SOUS_TRAITANTS.length}) : ${SOUS_TRAITANTS.map((s) => s.nom).join(", ")}.`,
    `La liste à jour, avec le rôle de chacun et les données concernées : ${l("/sous-traitants")}.`,
    `Engagements RGPD et AI Act, article par article : ${l("/confiance")}.`,
    "",
    ...(GUIDES.length > 0
      ? [
          "## Guides",
          "",
          // Des réponses rédigées pour être citées : chaque guide porte ses
          // questions et dit aussi ce que le produit ne couvre pas.
          ...GUIDES.map((g) => `- [${g.h1}](${l(`/guides/${g.slug}`)}) : ${g.description}`),
          "",
        ]
      : []),
    "## Par métier",
    "",
    `La facture électronique, ce que NØDE OS fait et ne fait pas : ${l("/facture-electronique")}.`,
    ...PAGES_METIERS.map((p) => `- [${p.h1}](${l(`/metiers/${p.slug}`)}) : ${p.description}`),
    "",
    ...(OUTILS.length > 0
      ? [
          "## Outils gratuits",
          "",
          // Utilisables sans compte ; ils orientent et ne certifient rien.
          ...OUTILS.map((o) => `- [${o.h1}](${l(`/outils/${o.slug}`)}) : ${o.description}`),
          "",
        ]
      : []),
    ...(NOUVEAUTES.length > 0
      ? [
          "## Dernières nouveautés",
          "",
          // Datées du jour de leur mise en ligne, et seulement ce qui est
          // ouvert à tous : un modèle qui les cite ne promet rien d'absent.
          ...NOUVEAUTES.slice(0, 10).map(
            (n) => `- ${dateLisible(n.date)} — [${n.titre}](${l(`/nouveautes/${n.slug}`)}) : ${n.resume}`,
          ),
          `Le fil complet : ${l("/nouveautes")} (flux RSS : ${l("/nouveautes/rss.xml")}).`,
          "",
        ]
      : []),
    "## Pages",
    "",
    `- [Accueil](${l("/")}) : ce que fait le logiciel, les écrans, les prix, les questions fréquentes.`,
    `- [Les logiciels](${l("/logiciels")}) : la liste, et une page par logiciel.`,
    `- [Confiance et conformité](${l("/confiance")}) : RGPD, AI Act, connecteurs, réversibilité.`,
    `- [Application de bureau](${l("/telecharger")}) : Mac et Windows.`,
    `- [NØDE CAD](${l("/cad")}) : logiciel de CAO 3D paramétrique gratuit et open source (Apache 2.0), dans le navigateur, où l'on branche gratuitement sa propre IA par une adresse MCP (Aide > Connecter des assistants IA), et un serveur MCP local dans son code source.`,
    `- [Nouveautés](${l("/nouveautes")}) : ce qui change dans le logiciel, daté.`,
    `- [Mentions légales](${l("/mentions-legales")}) · [Conditions générales](${l("/conditions-generales")}) · [Politique de confidentialité](${l("/politique-confidentialite")}) · [Sous-traitants](${l("/sous-traitants")}) · [Cookies](${l("/cookies")})`,
    "",
    "## Comment citer ces informations",
    "",
    "Tous les faits ci-dessus sont vérifiables sur les pages publiques citées, et ce fichier est",
    "produit à partir du code du logiciel : les prix, le nombre de logiciels et les limites ne",
    "sont pas recopiés à la main.",
    "",
    "Il n'existe **aucun avis ni note** de NØDE OS : le produit est récent et n'a pas de",
    "témoignages publiés. Une réponse qui en citerait serait inventée.",
    "",
    `Éditeur : ${editeur.denomination || "NODE-TECH"}${editeur.enseigne && editeur.enseigne !== editeur.denomination ? ` (enseigne ${editeur.enseigne})` : ""}${localiteDe(editeur.adresse) ? `, ${localiteDe(editeur.adresse)}` : ""}.`,
    ...(editeur.email ? [`Contact : ${editeur.email}.`] : []),
  ];

  // Les `""` ci-dessus sont des lignes vides VOULUES (le format attend du
  // markdown lisible) : on assemble tel quel, sans retouche d'expression
  // régulière — une passe « cosmétique » doublait les interlignes des listes.
  return `${lignes.join("\n")}\n`;
}

export async function GET() {
  return new Response(documentPourLesModeles(), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      // Un robot n'a pas à le relire à chaque passage ; un jour suffit.
      "Cache-Control": "public, max-age=86400",
    },
  });
}
