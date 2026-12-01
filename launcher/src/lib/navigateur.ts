/**
 * Compatibilité navigateur — replis pour les API à contexte sécurisé.
 *
 * ── Le piège, mesuré le 07/08/2026 ──────────────────────────────────────────
 *
 * `crypto.randomUUID`, `navigator.clipboard` et `navigator.mediaDevices`
 * n'existent QUE dans un contexte sécurisé : HTTPS, ou `localhost`. Sur une
 * origine HTTP quelconque, elles ne sont pas « dégradées » — elles sont
 * `undefined`, et les appeler lève une `TypeError`.
 *
 * Vérifié sur `http://192.168.1.15:8899` :
 *
 *     isSecureContext            false
 *     crypto.randomUUID          undefined
 *     navigator.mediaDevices     undefined
 *     navigator.clipboard        undefined
 *
 * En production, Caddy sert en HTTPS et la question ne se pose pas. Mais un
 * recette sur IP locale, une démonstration en salon derrière un partage de
 * connexion, ou un client qui accède par l'IP du VPS avant que le DNS ne se
 * propage : dans ces trois cas, « ajouter une ligne » à une facture levait une
 * `TypeError` et le bouton ne faisait plus rien, sans le moindre message.
 *
 * ── Pourquoi un repli plutôt qu'un message d'erreur ─────────────────────────
 *
 * Parce que les deux besoins couverts ici — un identifiant local de ligne, une
 * copie de texte — n'exigent AUCUNE garantie cryptographique. L'identifiant ne
 * sert qu'à donner une clé React à une ligne de tableau ; il ne quitte jamais
 * le navigateur. Refuser de fonctionner serait disproportionné.
 *
 * ⚠️  Ne pas employer `identifiantLocal` pour un jeton, une référence de débit
 *     ou quoi que ce soit qui doive être imprévisible : le repli ne l'est pas.
 *     Ces valeurs-là se tirent côté serveur, avec `node:crypto`.
 */

/**
 * Identifiant unique pour un usage LOCAL au navigateur (clé de liste, ligne de
 * tableau en cours de saisie).
 */
export function identifiantLocal(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Repli : suffisant pour distinguer des lignes d'un même formulaire, et c'est
  // tout ce qu'on lui demande. `Math.random` convient donc parfaitement ici.
  const hasard = () => Math.random().toString(36).slice(2, 10);
  return `loc-${Date.now().toString(36)}-${hasard()}${hasard()}`;
}

/**
 * Copie un texte dans le presse-papiers.
 *
 * Renvoie `true` si la copie a eu lieu — l'appelant doit s'en servir pour
 * n'afficher « Copié » que lorsque c'est vrai.
 */
export async function copierTexte(texte: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(texte);
      return true;
    } catch {
      // Permission refusée, ou document sans focus. On tente le repli.
    }
  }

  // `execCommand` est officiellement obsolète, mais c'est le SEUL chemin en
  // contexte non sécurisé, et il reste implémenté partout.
  if (typeof document === "undefined") return false;
  try {
    const zone = document.createElement("textarea");
    zone.value = texte;
    // Hors écran plutôt que `display:none` : un élément non rendu n'est pas
    // sélectionnable, et la copie échouerait silencieusement.
    zone.setAttribute("readonly", "");
    zone.style.position = "fixed";
    zone.style.top = "-1000px";
    zone.style.opacity = "0";
    document.body.appendChild(zone);
    zone.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(zone);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Vrai si le navigateur peut capter le micro.
 *
 * Distingue « navigateur trop ancien » de « origine non sécurisée » : les deux
 * se manifestent par un `undefined`, mais n'appellent pas le même conseil.
 */
export function captureAudioDisponible(): {
  possible: boolean;
  raison?: "contexte" | "navigateur";
} {
  if (typeof window === "undefined") return { possible: false, raison: "navigateur" };
  if (!window.isSecureContext) return { possible: false, raison: "contexte" };
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    return { possible: false, raison: "navigateur" };
  }
  return { possible: true };
}
