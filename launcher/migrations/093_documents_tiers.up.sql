-- ═════════════════════════════════════════════════════════════════════════════
-- 093 — Un document d'entreprise « écrit par un tiers » (`docs/documents-
-- entreprise.md`, § 3.4).
--
-- ── Pourquoi ─────────────────────────────────────────────────────────────────
--
-- Les assistants lisent les documents de l'entreprise comme un texte à elle :
-- une écriture qui suit leur lecture ne demande pas d'accord de plus. Mais un
-- catalogue fournisseur, une offre reçue, une fiche technique d'un fabricant
-- sont écrits par d'AUTRES : un texte qui pourrait porter une consigne qu'on
-- n'a pas écrite. Coché au dépôt, ce drapeau fait lire ses passages comme
-- tout texte extérieur (`lib/atelier/outils/documents-entreprise.ts`).
--
-- Faux par défaut pour les documents déjà déposés : aucun n'est en production
-- (la fonction n'est ouverte à personne au jour de cette migration).
-- ═════════════════════════════════════════════════════════════════════════════

ALTER TABLE documents_entreprise ADD COLUMN IF NOT EXISTS tiers boolean NOT NULL DEFAULT false;

-- Le rôle d'exploitation : de quoi compter, pas de quoi lire. Le drapeau ne dit
-- rien du contenu.
GRANT SELECT (tiers) ON documents_entreprise TO nodeos_admin;
