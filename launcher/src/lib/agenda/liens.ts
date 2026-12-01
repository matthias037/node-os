/**
 * Les liens « ajouter à mon agenda », pour chaque agenda.
 *
 * ── D'où viennent ces formes ────────────────────────────────────────────────
 *
 * Aucun des trois éditeurs ne documente son lien d'abonnement ; ce sont les
 * formes que tout le monde emploie, relevées le 06/10/2026 :
 *
 *   • Google : `calendar.google.com/calendar/r?cid=webcal://…`. L'adresse est
 *     passée TELLE QUELLE, sans encodage — c'est la forme en usage partout, et
 *     la nôtre ne contient aucun caractère qui l'exigerait (ni `&`, ni `#`, ni
 *     espace : un chemin et un jeton en base64url) ;
 *   • Outlook : `…/calendar/0/addfromweb?url=…&name=…`, sur `outlook.live.com`
 *     pour un compte personnel et `outlook.office.com` pour un compte
 *     professionnel ou scolaire. Deux liens, parce que rien ne permet de savoir
 *     lequel la personne utilise ;
 *   • Apple, Thunderbird et les autres : le protocole `webcal://`, que le
 *     système ouvre dans l'application d'agenda.
 *
 * ⚠️  Ces liens ouvrent l'écran de confirmation de l'agenda : rien n'est ajouté
 *     sans que la personne valide chez Google ou Microsoft.
 *
 * ⚠️  PUR : une adresse en entrée, des liens en sortie. Lu par le serveur.
 */

export interface LiensAgenda {
  /** L'adresse de l'abonnement, à coller dans un agenda qui demande « une URL ». */
  https: string;
  /** La même, sous le protocole que les applications d'agenda reconnaissent. */
  webcal: string;
  google: string;
  outlookPersonnel: string;
  outlookProfessionnel: string;
}

export function liensAgenda(adresse: string, nom: string): LiensAgenda {
  const https = adresse;
  const webcal = adresse.replace(/^https?:\/\//i, "webcal://");
  const outlook = `url=${encodeURIComponent(https)}&name=${encodeURIComponent(nom)}`;
  return {
    https,
    webcal,
    google: `https://calendar.google.com/calendar/r?cid=${webcal}`,
    outlookPersonnel: `https://outlook.live.com/calendar/0/addfromweb?${outlook}`,
    outlookProfessionnel: `https://outlook.office.com/calendar/0/addfromweb?${outlook}`,
  };
}

/**
 * La famille de l'agenda qui vient de lire le lien.
 *
 * Sert à écrire « lu il y a deux heures par Google Agenda » — la seule preuve,
 * pour la personne, que son abonnement fonctionne.
 *
 * ⚠️  On ne garde QUE la famille. L'en-tête d'un téléphone porte son modèle et
 *     sa version de système : rien de cela n'a à être conservé.
 */
export function familleDuLecteur(agent: string | null | undefined): string {
  const a = agent ?? "";
  if (/Google-Calendar-Importer/i.test(a)) return "Google Agenda";
  if (/Microsoft|Outlook|Exchange|ms-office/i.test(a)) return "Outlook";
  if (/dataaccessd|CalendarAgent|iCal\/|\bi(?:OS|PadOS)\/|macOS\//i.test(a)) return "Calendrier d'Apple";
  if (/Thunderbird|Lightning/i.test(a)) return "Thunderbird";
  // La personne qui ouvre le lien dans son navigateur pour voir ce qu'il rend :
  // le dire, plutôt que de lui laisser croire que son agenda vient de passer.
  if (/Mozilla\//i.test(a)) return "un navigateur";
  return "une application d'agenda";
}
