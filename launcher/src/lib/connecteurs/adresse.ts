import type { GenreCanal } from "@/config/connecteurs";

/**
 * L'adresse qu'un Dirigeant colle pour relier un canal : est-elle recevable ?
 *
 * ════════════════════════════════════════════════════════════════════════════
 * CE QUE CE CONTRÔLE EMPÊCHE
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Le launcher va ÉCRIRE à cette adresse, depuis l'intérieur de notre réseau, là
 * où vivent PostgreSQL, Redis, Frappe, le créateur de sites et la plateforme
 * d'agents. Une adresse acceptée sans regard ferait de l'écran des connecteurs
 * un moyen de faire parler notre serveur à nos propres services (ce qu'on
 * appelle une requête forgée côté serveur).
 *
 * Deux barrières, et celle-ci n'est que la première :
 *
 *   1. ICI, à la saisie : le protocole, le port, la forme du nom. Pour Slack,
 *      Discord et Google Chat, l'hôte est connu d'avance — rien d'autre ne
 *      passe ;
 *   2. à CHAQUE envoi (`lib/connecteurs/envoi.ts`) : l'adresse IP réellement
 *      jointe est contrôlée au moment de la connexion. Un nom public peut
 *      désigner une adresse interne, aujourd'hui ou demain : seule la seconde
 *      barrière le voit.
 *
 * ── Et ce qu'il rend à la personne ──────────────────────────────────────────
 *
 * Une adresse refusée dit POURQUOI, dans les mots de celui qui l'a copiée. La
 * plupart des refus viennent d'une adresse voisine de la bonne — le lien d'un
 * flux de travail au lieu d'un webhook, l'adresse de la page au lieu de celle
 * du webhook — et « adresse invalide » n'aide personne à trouver la bonne.
 *
 * ⚠️  PUR : aucune résolution de nom, aucun appel. Lu par le serveur seul, mais
 *     testable sans réseau.
 */

export type VerdictAdresse =
  /** `adresse` est la forme à conserver ; `apercu`, ce que l'écran peut en montrer. */
  | { ok: true; adresse: string; apercu: string }
  | { ok: false; motif: string };

/** Terminaisons qui ne désignent jamais un service joignable depuis Internet. */
const SUFFIXES_PRIVES = [
  "localhost",
  "local",
  "internal",
  "intranet",
  "lan",
  "home",
  "corp",
  "private",
  "test",
  "invalid",
  "example",
];

const refus = (motif: string): VerdictAdresse => ({ ok: false, motif });

/**
 * Ce qu'on a le droit de montrer d'une adresse : le service, et ses quatre
 * derniers caractères — assez pour reconnaître son salon parmi trois, pas assez
 * pour y écrire.
 */
function apercuDe(url: URL): string {
  const fin = url.href.replace(/[/?&=]+$/, "").slice(-4);
  return `${url.hostname} · …${fin}`;
}

/** Vrai pour « 192.168.1.4 » comme pour « [::1] » : un hôte écrit en chiffres. */
function estUneAdresseIp(hote: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(hote) || hote.startsWith("[") || /^[0-9a-f:]+$/i.test(hote) || /^\d+$/.test(hote);
}

/**
 * @param o.domainesInternes Nos propres domaines (`node-os.fr`…) : un canal qui
 *        pointerait vers un espace NØDE OS ferait tourner la relève en rond.
 */
export function verifierAdresse(
  genre: GenreCanal,
  brute: unknown,
  o: { domainesInternes?: readonly string[] } = {},
): VerdictAdresse {
  const saisie = String(brute ?? "").trim();
  if (!saisie) return refus("Collez l'adresse du webhook.");
  if (saisie.length > 2000) return refus("Cette adresse est trop longue pour être celle d'un webhook.");

  let url: URL;
  try {
    url = new URL(saisie);
  } catch {
    return refus("Ce n'est pas une adresse complète : elle doit commencer par https://.");
  }

  if (url.protocol !== "https:") {
    return refus("L'adresse doit commencer par https:// — une adresse http:// ferait voyager vos données en clair.");
  }
  if (url.username || url.password) {
    return refus("L'adresse ne doit pas contenir d'identifiant ni de mot de passe.");
  }
  if (url.port && url.port !== "443") {
    return refus("L'adresse ne doit pas préciser de port : seul le port https habituel est accepté.");
  }
  url.hash = "";

  // ⚠️  « node-os.fr. » — avec son point final — désigne la même machine que
  //     « node-os.fr », mais n'est pas la même chaîne : sans ce retrait, le
  //     contrôle « ce n'est pas NØDE OS lui-même » se contournait d'un caractère.
  const hote = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (hote !== url.hostname && !hote.startsWith("[")) url.hostname = hote;
  const chemin = url.pathname;

  switch (genre) {
    case "slack": {
      if (hote !== "hooks.slack.com") {
        return refus("L'adresse d'un webhook Slack commence par https://hooks.slack.com/services/.");
      }
      if (/^\/(triggers|workflows)\//.test(chemin)) {
        return refus(
          "C'est l'adresse d'un flux de travail Slack, pas d'un webhook entrant. Dans votre application Slack, ouvrez « Incoming Webhooks » : l'adresse attendue commence par https://hooks.slack.com/services/.",
        );
      }
      if (!/^\/services\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/?$/.test(chemin)) {
        return refus(
          "Cette adresse Slack est incomplète : elle doit avoir la forme https://hooks.slack.com/services/T…/B…/… — recopiez-la avec le bouton « Copy » de Slack.",
        );
      }
      url.search = "";
      break;
    }

    case "discord": {
      if (!["discord.com", "discordapp.com", "ptb.discord.com", "canary.discord.com"].includes(hote)) {
        return refus("L'adresse d'un webhook Discord commence par https://discord.com/api/webhooks/.");
      }
      // Discord propose la même adresse suivie de « /slack » ou « /github », pour
      // des messages écrits dans un autre format que le sien : on revient à
      // l'adresse nue, qui est celle que nous savons servir.
      const nu = chemin.replace(/\/(slack|github)\/?$/, "").replace(/\/$/, "");
      if (!/^\/api(\/v\d+)?\/webhooks\/\d+\/[A-Za-z0-9_-]+$/.test(nu)) {
        return refus(
          "Cette adresse Discord n'est pas celle d'un webhook : dans les paramètres du salon, ouvrez « Intégrations », puis « Copier l'URL du webhook ».",
        );
      }
      url.pathname = nu;
      // Le fil de discussion visé, quand le webhook écrit dans un forum : c'est
      // le seul paramètre que Discord lit et qui change la destination.
      const fil = url.searchParams.get("thread_id");
      url.search = fil && /^\d+$/.test(fil) ? `?thread_id=${fil}` : "";
      break;
    }

    case "google_chat": {
      if (hote !== "chat.googleapis.com") {
        return refus("L'adresse d'un webhook Google Chat commence par https://chat.googleapis.com/v1/spaces/.");
      }
      if (!/^\/v1\/spaces\/[^/]+\/messages$/.test(chemin)) {
        return refus(
          "Cette adresse Google Chat n'est pas celle d'un webhook : dans l'espace, ouvrez « Applications et intégrations », puis « Ajouter des webhooks », et copiez le lien du webhook créé.",
        );
      }
      if (!url.searchParams.get("key") || !url.searchParams.get("token")) {
        return refus(
          "Cette adresse Google Chat est tronquée : elle doit se terminer par « ?key=…&token=… ». Recopiez-la en entier.",
        );
      }
      break;
    }

    case "teams": {
      // ── Deux familles d'hôtes, toutes deux chez Microsoft ────────────────
      //
      // Un flux Teams est un flux Power Automate : son adresse vit sur
      // `….logic.azure.com` (l'ancienne forme, encore en service) ou sur
      // `….environment.api.powerplatform.com` (la forme actuelle). Les anciens
      // webhooks de connecteur (`….webhook.office.com`) ne répondent plus depuis
      // mai 2026 : les accepter, ce serait enregistrer un canal mort.
      if (/(^|\.)webhook\.office(365)?\.com$/.test(hote)) {
        return refus(
          "C'est l'adresse d'un ancien connecteur Teams, que Microsoft a arrêté en mai 2026. Créez un flux depuis le canal (« … » puis « Workflows ») et collez l'adresse qu'il vous donne.",
        );
      }
      if (!/\.logic\.azure\.com$/.test(hote) && !/\.api\.powerplatform\.com$/.test(hote)) {
        return refus(
          "L'adresse d'un flux Teams se termine par « logic.azure.com » ou « api.powerplatform.com » : copiez celle que Teams affiche à la fin de la création du flux.",
        );
      }
      if (!/\/workflows\/[^/]+\/triggers\/[^/]+\/paths\/invoke\/?$/.test(chemin)) {
        return refus(
          "Cette adresse n'est pas celle d'un flux déclenché par webhook : dans le canal, ouvrez « … » puis « Workflows », choisissez « Send webhook alerts to a channel », et copiez l'adresse affichée à la fin.",
        );
      }
      // La signature EST ce qui autorise l'envoi : sans elle, Microsoft refuse.
      if (!url.searchParams.get("sig")) {
        return refus("Cette adresse Teams est tronquée : elle doit se terminer par « …&sig=… ». Recopiez-la en entier.");
      }
      break;
    }

    case "webhook": {
      if (estUneAdresseIp(hote)) {
        return refus("L'adresse doit désigner un service par son nom (https://exemple.fr/…), pas par des chiffres.");
      }
      const etiquettes = hote.split(".").filter(Boolean);
      if (etiquettes.length < 2 || SUFFIXES_PRIVES.includes(etiquettes[etiquettes.length - 1])) {
        return refus(
          "Cette adresse désigne un service de réseau interne : NØDE OS ne peut joindre qu'un service accessible depuis Internet.",
        );
      }
      const interne = (o.domainesInternes ?? []).some((d) => {
        const domaine = d.trim().toLowerCase();
        return domaine !== "" && (hote === domaine || hote.endsWith(`.${domaine}`));
      });
      if (interne) return refus("Cette adresse est celle de NØDE OS lui-même : indiquez l'adresse de votre outil.");
      break;
    }

    default:
      return refus("Ce type de canal n'existe pas.");
  }

  return { ok: true, adresse: url.href, apercu: apercuDe(url) };
}
