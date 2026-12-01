-- 049 — Les recharges achetées cessent de disparaître au renouvellement.
--
-- ════════════════════════════════════════════════════════════════════════════
-- LA PROMESSE QUI N'ÉTAIT PAS TENUE
-- ════════════════════════════════════════════════════════════════════════════
--
-- L'écran de facturation affiche, à côté du bouton d'achat :
--
--     « Les recharges n'expirent jamais et sont créditées instantanément. »
--
-- et la documentation de `addCredits` dit la même chose : une recharge « reste
-- acquise sans péréquation ». Ce n'était pas le cas.
--
-- Le pool ne portait qu'UN SEUL nombre, `credits_pool_balance`. À chaque
-- renouvellement, `grantPlanCredits` déduisait le solde acheté du surplus :
--
--     nouveau = GREATEST(0, solde − inclus) + crédits_du_forfait
--
-- Cette soustraction ne dit la vérité que si le client n'a pas touché à son
-- forfait. Dès qu'il en consomme une partie, le surplus calculé s'effondre et
-- emporte les crédits payés :
--
--     inclus 3 000, acheté 500, solde 3 500
--     le client consomme 2 700 → solde 800
--     renouvellement : GREATEST(0, 800 − 3 000) + 3 000 = 3 000
--     ↳ les 500 crédits ACHETÉS ont disparu.
--
-- Mesuré le 08/09/2026 sur un paiement Stripe de test réel : solde attendu
-- 3 500, solde obtenu 3 000. Aucune erreur, aucune trace au journal — la ligne
-- de journal n'est même pas écrite quand le delta est nul.
--
-- ⚠️  Pour un abonné ANNUEL, ce renouvellement a lieu DOUZE FOIS PAR AN, servi
--     par la tâche de la migration 048. La perte se répète chaque mois.
--
-- ── La correction : compter les crédits achetés à part ──────────────────────
--
-- `credits_achetes` = les crédits payés qui n'ont pas encore été consommés. Le
-- solde global reste la seule valeur débitée ; ce compteur ne fait que dire
-- quelle PART de ce solde est intouchable au renouvellement.
--
-- La règle de consommation est celle qui favorise le client, et c'est la seule
-- compatible avec « n'expirent jamais » : on consomme D'ABORD le forfait du
-- mois, et l'on n'entame les crédits achetés qu'une fois le forfait épuisé.
-- En pratique, après chaque débit :
--
--     credits_achetes = LEAST(credits_achetes, credits_pool_balance)
--
-- et au renouvellement :
--
--     credits_pool_balance = credits_achetes + crédits_du_forfait
--
-- ── Pourquoi AUCUN rattrapage n'est nécessaire ──────────────────────────────
--
-- Un défaut à 0 décrit exactement l'existant : au 08/09/2026, AUCUNE recharge
-- n'a jamais été vendue en production (`credit_transactions` n'en porte pas une
-- seule) et aucun tenant n'affiche de solde supérieur à ses crédits inclus.
-- Il n'y a donc rien à retrouver.
--
-- ⚠️  Si ce n'avait pas été le cas, un `UPDATE … FROM tenants` ici aurait été
--     INOPÉRANT : les migrations tournent sous `nodeos_owner`, soumis à la RLS
--     forcée, et n'y voient aucune ligne. Il aurait fallu passer tenant par
--     tenant en posant `app.tenant_id`, en énumérant les identifiants depuis
--     une table de recherche sans RLS (`site_lookup`, migration 009).

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS credits_achetes INTEGER NOT NULL DEFAULT 0;

-- Un compteur négatif signifierait qu'on a consommé des crédits achetés sans
-- les avoir déduits du solde : autant refuser l'écriture.
ALTER TABLE tenants
  DROP CONSTRAINT IF EXISTS tenants_credits_achetes_check;
ALTER TABLE tenants
  ADD CONSTRAINT tenants_credits_achetes_check
  CHECK (credits_achetes >= 0);

COMMENT ON COLUMN tenants.credits_achetes IS
  'Part du solde provenant de recharges PAYÉES et non encore consommée. '
  'Jamais remise à zéro par un renouvellement de forfait : c''est ce qui rend '
  'vraie la mention « les recharges n''expirent jamais ». Maintenue par '
  'lib/credits/credits-service.ts — ne jamais l''écrire à la main.';
