-- ═══════════════════════════════════════════════════════════════════════════
-- Délai de grâce sur impayé : 3 jours, puis annulation
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── La règle, décidée par Matthias ──────────────────────────────────────────
--
-- Quand une échéance échoue, le client dispose de 3 jours pour régulariser.
-- Passé ce délai, l'abonnement est annulé — ce qui déclenche la rétrogradation
-- en Freemium déjà en place, donc la désactivation des comptes en trop.
--
-- ── Pourquoi une colonne, et pas le seul statut Stripe ──────────────────────
--
-- Stripe passe l'abonnement en `past_due` et applique SA propre politique de
-- relance, configurée au niveau du compte et impossible à lire par l'API. Nous
-- avons besoin d'une règle à nous, vérifiable et datée.
--
-- `past_due_since` porte l'instant du PREMIER échec de la série. Le remettre à
-- chaque nouvel échec repousserait l'échéance indéfiniment : Stripe réessaie
-- plusieurs fois, et chaque tentative ratée redonnerait 3 jours au client.
-- C'est pourquoi l'écriture est conditionnée à `IS NULL`, et l'effacement au
-- seul paiement réussi.
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS past_due_since TIMESTAMPTZ;

COMMENT ON COLUMN tenants.past_due_since IS
  'Instant du PREMIER échec de paiement non régularisé. NULL = à jour. '
  'Trois jours après cette date, l''abonnement est annulé. Ne jamais écraser '
  'une valeur non nulle : chaque relance Stripe rendrait sinon le délai infini.';

-- Le worker de fond lit et efface cette colonne : sans ces droits, la vérification
-- échouerait silencieusement sous RLS.
GRANT UPDATE (past_due_since) ON tenants TO nodeos_worker;

-- Balayage des impayés : peu de lignes concernées, mais la requête tourne à
-- chaque passage du worker. L'index partiel ne couvre que les tenants en
-- défaut, donc il reste minuscule.
CREATE INDEX IF NOT EXISTS idx_tenants_past_due
  ON tenants (past_due_since)
  WHERE past_due_since IS NOT NULL;
