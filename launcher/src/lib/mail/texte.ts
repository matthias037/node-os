import "server-only";

/**
 * Le corps d'un message, en texte lisible par un modèle.
 *
 * ── Pourquoi on ne transmet pas le HTML ────────────────────────────────────
 *
 * Un e-mail commercial pèse couramment 80 ko de HTML pour trois phrases utiles
 * — tableaux de mise en page, styles en ligne, pixels de suivi. Transmis tel
 * quel, il coûte au client des milliers de jetons pour un contenu que le modèle
 * doit de toute façon dégager lui-même.
 *
 * ⚠️  Les blocs `<style>` et `<script>` sont retirés AVANT les balises, et non
 *     après : effacer d'abord les chevrons livrerait au modèle le contenu des
 *     feuilles de style comme s'il s'agissait du texte du message.
 */
export function enTexte(html: string, brut: string | null): string {
  const source = html?.trim()
    ? html
        .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(p|div|tr|li|h[1-6])>/gi, "\n")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
    : (brut ?? "");

  const propre = source
    .replace(/[ \t ]+/g, " ")
    // Chaque balise ouvrante laisse une espace en tête de ligne. Sans ce
    // nettoyage, tout paragraphe arrive au modèle décalé d'un caractère.
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  // 6 000 caractères : de quoi couvrir un très long message, loin sous la
  // limite où le contexte déborde. La coupure est ANNONCÉE — sans quoi le
  // modèle résume une lettre tronquée en la croyant complète.
  //
  // ⚠️  La mesure porte sur le texte NETTOYÉ, jamais sur `source`. Un e-mail
  //     mis en page par tableaux laisse derrière ses balises des milliers
  //     d'espaces et de sauts de ligne : comptés avant nettoyage, ils faisaient
  //     annoncer « message tronqué » sur un message complet de trois phrases —
  //     et le modèle prévenait alors le client qu'il lui manquait la suite.
  if (propre.length <= 6000) return propre;
  return propre.slice(0, 6000) + "\n\n[…] (message tronqué à 6 000 caractères)";
}

/**
 * Un texte rédigé par un modèle, débarrassé de sa mise en forme markdown.
 *
 * ── Pourquoi à la source, et pas seulement dans la consigne ────────────────
 *
 * Les e-mails de l'atelier partent en TEXTE BRUT (`lib/mail/envoi.ts`, champ
 * `message`). Un modèle qui écrit « **Bonjour** » ou une liste « - » fait donc
 * arriver ces signes tels quels dans la messagerie du client — constaté sur un
 * envoi réel. La consigne le lui interdit ; cette fonction le garantit.
 *
 * ⚠️  Volontairement RESTREINTE aux signes que les modèles produisent : gras,
 *     italique par astérisques, titres, puces, liens, code. Pas l'italique par
 *     tirets bas, qui casserait une adresse comme `prenom_nom@…` ou une URL.
 */
export function markdownEnTexte(source: string): string {
  return source
    .replace(/```[a-z]*\n?([\s\S]*?)```/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?![*\w])/g, "$1$2")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, "$1 ($2)")
    .replace(/^[ \t]*[-*+][ \t]+/gm, "– ")
    .replace(/^>[ \t]?/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
