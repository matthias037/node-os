import { CHEMIN_RELAIS, origineValide } from "@/lib/mail/relais-chemin";

/**
 * Le corps d'un e-mail, rendu SANS jamais l'exécuter.
 *
 * ── Pourquoi pas `dangerouslySetInnerHTML` ──────────────────────────────────
 *
 * Ce HTML est écrit par un inconnu. C'est la seule donnée de tout le produit
 * qui vienne littéralement de l'extérieur de l'entreprise, sans qu'aucun
 * salarié ne l'ait saisie. L'injecter dans notre page lui donnerait le même
 * contexte d'exécution que le launcher : mêmes cookies, même origine, même
 * accès au jeton de session. Un seul message suffirait.
 *
 * Le nettoyer par liste blanche serait le second réflexe, et il est presque
 * aussi mauvais : les contournements de désinfecteurs HTML sont un genre
 * littéraire à part entière, et nous n'avons aucune raison d'entrer dans cette
 * course.
 *
 * ── Trois barrières, indépendantes l'une de l'autre ─────────────────────────
 *
 *   1. `sandbox` FERMÉ, sauf les liens. Pas `allow-scripts`, pas
 *      `allow-same-origin`, pas `allow-forms`, pas `allow-top-navigation`. Le
 *      contenu est dans une origine opaque : il ne peut ni exécuter de script,
 *      ni lire notre page, ni soumettre un formulaire, ni faire naviguer
 *      l'onglet.
 *
 *      Seule ouverture (19/10/2026, « je peux pas ouvrir les liens cliquables
 *      depuis les mails », Matthias) : `allow-popups` et
 *      `allow-popups-to-escape-sandbox`. Un CLIC sur un lien ouvre un nouvel
 *      onglet, et ce site s'y affiche normalement. Rien d'autre : sans script,
 *      le message ne peut pas ouvrir de fenêtre de lui-même, et un lien
 *      `target="_blank"` n'a pas d'`opener` (noopener implicite, Safari 12.1+,
 *      bien sous notre plancher) — le site ouvert ne peut pas toucher notre page.
 *
 *      ⚠️  `allow-scripts` ET `allow-same-origin` ensemble ANNULENT le bac à
 *          sable — le document peut alors retirer l'attribut lui-même. Ne
 *          jamais ajouter l'un des deux « juste pour la mise en page ».
 *
 *   2. Une CSP posée DANS le document, en second rideau. Si un futur
 *      changement relâchait l'attribut `sandbox`, elle tient encore.
 *
 *   3. AUCUNE image chargée directement chez l'expéditeur : `img-src` n'admet
 *      que `data:` et NOTRE relais (`<origine>/api/mail/image/`). Le pixel
 *      invisible d'un e-mail commercial signale à l'expéditeur que le message
 *      a été ouvert, quand, depuis quelle adresse IP et quel navigateur.
 *
 *      Depuis le 20/10/2026 (« Je ne vois aucun logo ni aucune image »,
 *      Matthias), le serveur réécrit les images vers le relais
 *      (`lib/mail/images-relais.ts`) : elles s'affichent, et l'expéditeur ne
 *      voit que notre serveur. Une image que la réécriture aurait manquée reste
 *      BLOQUÉE par cette CSP — elle ne fuit pas.
 *
 * ── Le prix, assumé ─────────────────────────────────────────────────────────
 *
 * Un bac à sable sans script ne peut pas mesurer sa propre hauteur ni la
 * communiquer. Le cadre a donc une hauteur fixe et défile à l'intérieur. C'est
 * le compromis correct : une hauteur imparfaite se voit et se contourne, une
 * faille d'exécution ne se voit pas.
 */

/**
 * Le document servi au cadre.
 *
 * ⚠️  Ne PAS appeler cette fonction `document` : elle masquerait le global du
 *     même nom dans tout le module. Anodin ici, où rien n'y touche — et
 *     exactement le genre d'ombre qui rend incompréhensible le premier bout de
 *     code client ajouté au fichier.
 *
 * ⚠️  `<base target="_blank">` est indispensable : il envoie TOUT lien dans
 *     un nouvel onglet, au lieu de charger le site dans le petit cadre (où il
 *     serait illisible, et où un faux écran de connexion passerait pour le
 *     nôtre). `rel` ne peut pas être posé sur des liens qu'on n'écrit pas : le
 *     noopener implicite de `_blank` en tient lieu.
 */
function pageIsolee(html: string, origineImages: string | null): string {
  // ⚠️  Une origine ABSOLUE : dans un cadre à origine opaque, `'self'` ne
  //     désigne plus le launcher et ne laisserait rien passer.
  const images = origineImages ? `data: ${origineImages}${CHEMIN_RELAIS}` : "data:";
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src ${images}; font-src data:; form-action 'none'; base-uri 'none'">
<base target="_blank">
<style>
  html,body{margin:0;padding:0}
  body{font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#1a1a1a;background:#fff;padding:12px;word-break:break-word}
  img{max-width:100%;height:auto}
  table{max-width:100%}
  blockquote{margin:0 0 0 12px;padding-left:12px;border-left:2px solid #ddd;color:#555}
  a{color:#1a5fb4}
</style>
</head><body>${html}</body></html>`;
}

export function CorpsMessage({
  html,
  hauteur = "h-[60vh] min-h-80",
  origineImages,
}: {
  html: string;
  /**
   * Hauteur du cadre, en classes utilitaires.
   *
   * Paramétrable pour que l'aperçu d'une signature de trois lignes ne s'affiche
   * pas dans un cadre de 60 % de la fenêtre — ce qui aurait poussé quelqu'un à
   * fabriquer un SECOND composant d'aperçu, sans bac à sable, « parce que c'est
   * notre propre client qui l'a saisi ». La duplication est le vrai risque, pas
   * la hauteur.
   */
  hauteur?: string;
  /**
   * L'origine du launcher, quand `html` a été réécrit vers le relais d'images
   * (`htmlAvecImagesRelayees`, côté serveur). Absente — l'aperçu d'une
   * signature —, aucune image distante ne s'affiche.
   */
  origineImages?: string;
}) {
  // Un message fait d'une seule image (une affiche, une invitation) n'est pas
  // vide : depuis que les images s'affichent, il a quelque chose à montrer.
  const vide = !html || (!html.replace(/<[^>]*>/g, "").trim() && !/<img\b/i.test(html));

  if (vide) {
    return (
      <p className="py-6 text-center text-sm text-ink-muted">
        Ce message n&apos;a pas de contenu textuel.
      </p>
    );
  }

  return (
    <iframe
      title="Contenu du message"
      // ⚠️  Jamais l'attribut absent : un `sandbox` absent n'applique AUCUNE
      //     restriction. Seuls les liens (nouvel onglet) sont permis ; ne
      //     jamais y ajouter `allow-scripts` ni `allow-same-origin`.
      sandbox="allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      loading="lazy"
      srcDoc={pageIsolee(html, origineValide(origineImages))}
      className={`${hauteur} w-full rounded-xl border border-line bg-white`}
    />
  );
}
