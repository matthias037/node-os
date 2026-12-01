/**
 * Marque NØDE, encodée pour l'e-mail.
 *
 * ── Pourquoi le logo est EMBARQUÉ et non chargé par URL ─────────────────────
 *
 * Outlook, Thunderbird et la plupart des applications de messagerie bloquent
 * les images distantes par défaut : un logo servi depuis notre domaine
 * n'apparaîtrait pas, et le message s'ouvrirait sur un rectangle vide à la
 * place de la marque. Les images `data:` ne valent pas mieux — Gmail les
 * supprime purement et simplement.
 *
 * Reste la pièce jointe « inline » (Content-ID), que tous les clients
 * sérieux affichent sans demander : c'est ce que fait le mailer avec cette
 * constante.
 *
 * ── 120 pixels, et c'est un choix ───────────────────────────────────────────
 *
 * L'original fait 500×500 pour 162 Ko. Attaché tel quel à chaque message, il
 * pèserait plus lourd que tout le reste du courrier réuni, sur des messages
 * transactionnels envoyés en nombre. Réduit à 120 px il tombe à 11 Ko, et
 * couvre le rendu à 60 px de large sur un écran à double densité.
 *
 * ⚠️  Ne pas remplacer par un SVG : les clients de messagerie ne le rendent
 *     pas, Outlook en tête.
 */

/** PNG 120×120, transparent, encodé en base64. */
export const LOGO_NODEOS_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAHgAAAB4CAYAAAA5ZDbSAAAABGdBTUEAALGPC/xhBQAAACBjSFJNAAB6JgAAgIQAAPoAAACA" +
  "6AAAdTAAAOpgAAA6mAAAF3CculE8AAAARGVYSWZNTQAqAAAACAABh2kABAAAAAEAAAAaAAAAAAADoAEAAwAAAAEAAQAAoAIA" +
  "BAAAAAEAAAB4oAMABAAAAAEAAAB4AAAAAAjiVe4AAAHLaVRYdFhNTDpjb20uYWRvYmUueG1wAAAAAAA8eDp4bXBtZXRhIHht" +
  "bG5zOng9ImFkb2JlOm5zOm1ldGEvIiB4OnhtcHRrPSJYTVAgQ29yZSA2LjAuMCI+CiAgIDxyZGY6UkRGIHhtbG5zOnJkZj0i" +
  "aHR0cDovL3d3dy53My5vcmcvMTk5OS8wMi8yMi1yZGYtc3ludGF4LW5zIyI+CiAgICAgIDxyZGY6RGVzY3JpcHRpb24gcmRm" +
  "OmFib3V0PSIiCiAgICAgICAgICAgIHhtbG5zOmV4aWY9Imh0dHA6Ly9ucy5hZG9iZS5jb20vZXhpZi8xLjAvIj4KICAgICAg" +
  "ICAgPGV4aWY6Q29sb3JTcGFjZT4xPC9leGlmOkNvbG9yU3BhY2U+CiAgICAgICAgIDxleGlmOlBpeGVsWERpbWVuc2lvbj41" +
  "MDA8L2V4aWY6UGl4ZWxYRGltZW5zaW9uPgogICAgICAgICA8ZXhpZjpQaXhlbFlEaW1lbnNpb24+NTAwPC9leGlmOlBpeGVs" +
  "WURpbWVuc2lvbj4KICAgICAgPC9yZGY6RGVzY3JpcHRpb24+CiAgIDwvcmRmOlJERj4KPC94OnhtcG1ldGE+CqnkL78AACil" +
  "SURBVHgB7V0JfBTV/Z9rr5A7EG6QUwWhgKhFPBDwwKsoAuJVrRYhIYRD2/61tWmtWi2QQDgUqqhQDxAqVkXxQC1WQCgogiig" +
  "ICCQkIQk5NjdOf7f3+xO2Gx2rs1ujn58+Uxmdt457/t+x/u9i2F+cj/VwE810DprQFEUlm2dRf/fL/W2ybPbprnl2wVWHinI" +
  "UjuG5YqqOO7170uE1VevmFNltQb+JwE+//zzE1wuV2JycnIaKiIdLbkNz/MsXVQxkiQpsiz7BUEo8/l8pbgqP/roowp4yeTf" +
  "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";

/** Identifiant référencé par `<img src="cid:…">` dans les gabarits. */
export const LOGO_CID = "logo-nodeos";
