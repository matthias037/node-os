-- ══════════════════════════════════════════════════════════════════
-- 083 — Le forfait Essentiel, et la fin du gratuit pour les nouveaux.
--
-- ── Pourquoi ─────────────────────────────────────────────────────────────────
--
-- Décision du propriétaire, le 16/10/2026 : plus de forfait gratuit pour les
-- NOUVEAUX clients. Le Freemium devient « Essentiel », 10 € par mois pour
-- l'entreprise (le premier mois à 1 €), et « les entreprises déjà là ne
-- changent pas ».
--
-- ── Ce qui change ────────────────────────────────────────────────────────────
--
--   • deux valeurs de forfait de plus : `essentiel`, et `en_attente` — un
--     espace sans abonnement, qui n'ouvre aucun logiciel. C'est désormais le
--     forfait d'un nouvel inscrit avant son premier paiement, donc la valeur
--     PAR DÉFAUT : une entreprise créée par un chemin qu'on aurait oublié naît
--     fermée, jamais ouverte gratuitement ;
--   • `requested_plan` accepte `essentiel` (le choix du tunnel d'inscription) ;
--   • `gratuit_garanti` : VRAI pour toutes les entreprises qui existent au
--     passage de cette migration, faux pour les suivantes. C'est lui qui dit
--     où retombe une entreprise dont l'abonnement prend fin — en Freemium
--     (gratuit, comme avant) ou sans forfait.
--
-- ⚠️  `gratuit_garanti` est posé par le DÉFAUT de la colonne, pas par un
--     UPDATE : le rôle de migration ne voit AUCUNE ligne de `tenants` (RLS
--     forcée). Un `UPDATE tenants SET gratuit_garanti = true` n'aurait rien
--     changé, sans erreur. `ADD COLUMN … DEFAULT true` remplit les lignes
--     existantes sans les lire ; le défaut repasse ensuite à faux pour les
--     prochaines.
-- ══════════════════════════════════════════════════════════════════

ALTER TABLE tenants DROP CONSTRAINT tenants_plan_check;
ALTER TABLE tenants ADD CONSTRAINT tenants_plan_check
  CHECK (plan IN ('en_attente', 'freemium', 'essentiel', 'starter', 'pro_business', 'enterprise'));
ALTER TABLE tenants ALTER COLUMN plan SET DEFAULT 'en_attente';

ALTER TABLE tenants DROP CONSTRAINT tenants_requested_plan_check;
ALTER TABLE tenants ADD CONSTRAINT tenants_requested_plan_check
  CHECK (requested_plan IN ('freemium', 'essentiel', 'starter', 'pro_business', 'enterprise'));

ALTER TABLE tenants ADD COLUMN gratuit_garanti BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenants ALTER COLUMN gratuit_garanti SET DEFAULT false;

COMMENT ON COLUMN tenants.gratuit_garanti IS
  'Vrai pour les entreprises inscrites avant le 16/10/2026 (migration 083) : '
  'à la fin d''un abonnement, elles retombent en Freemium, gratuit. Les autres '
  'retombent « sans forfait » (en_attente).';
