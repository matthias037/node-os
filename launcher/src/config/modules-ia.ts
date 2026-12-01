/**
 * Les logiciels dont les conversations IA sont enregistrées côté serveur
 * (`ia_conversations.module`).
 *
 * ⚠️  UNE seule liste, relue par le type, par la route et par les copilotes.
 *     Le 15/09/2026, « crm » manquait à la liste de la route alors que le
 *     copilote du CRM l'envoyait : chaque conversation était refusée (400),
 *     rien n'était enregistré — et, faute d'identifiant de conversation, la
 *     plateforme d'agents rangeait les échanges de TOUTE l'entreprise sous une
 *     même clé de session. Un transtypage (`prefixe as ModuleIA`) masquait
 *     l'écart au compilateur.
 *
 * ── Depuis le 01/10/2026 ────────────────────────────────────────────────────
 *
 * Les assistants des logiciels passent par la boucle d'outils : leurs
 * conversations vivent dans l'Atelier, et c'est `ORIGINES`
 * (`lib/atelier/logiciels`) qui décide de ce qui est accepté. Cette liste-ci ne
 * sert plus qu'à `/conversation`, qui y écrit toujours, et à RELIRE ce que les
 * anciens assistants y ont laissé.
 *
 * ⚠️  Un assistant né après cette date (le marketing, `growth`) n'y figure PAS :
 *     il n'a jamais rien écrit dans cette table, et le panneau ne lui cherche
 *     pas d'anciennes conversations.
 */
export const MODULES_IA = ["conversation", "erp", "rh", "gantt", "mail", "sessions", "crm"] as const;

export type ModuleIA = (typeof MODULES_IA)[number];
