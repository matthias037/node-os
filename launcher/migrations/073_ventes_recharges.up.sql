-- ═════════════════════════════════════════════════════════════════════════════
-- 073 — Les recharges de crédits vendues : ce qui a été PAYÉ.
--
-- ── Le défaut que cette table ferme ──────────────────────────────────────────
--
-- Le 11/10/2026, une recharge de crédits a été achetée et payée. L'écran
-- d'exploitation n'en a rien montré : il ne connaissait que les abonnements.
-- Et la base elle-même ne gardait pas le montant — seulement les crédits
-- ajoutés (`credit_transactions`), avec le nom de la recharge dans un libellé.
--
-- Retrouver un chiffre d'affaires en relisant un libellé et en le multipliant
-- par le prix du jour au catalogue, c'est présenter une ESTIMATION comme une
-- mesure : le jour où un prix change, tout l'historique changerait avec lui.
--
-- ── Ce que la table porte ────────────────────────────────────────────────────
--
-- Une ligne par recharge payée : quelle entreprise, quelle recharge, combien de
-- crédits, et le montant LU SUR LE PAIEMENT — hors taxes et toutes taxes. Aucune
-- personne : qui a payé est déjà dans `credit_transactions`, sous la même
-- référence.
--
-- `origine` dit d'où vient le montant, et ce n'est pas un détail :
--   • 'stripe'    — lu sur la session de paiement ;
--   • 'catalogue' — reconstitué par cette migration pour les achats d'AVANT,
--     dont le paiement n'a pas été gardé. L'écran le signale.
--
-- ── Ce que ce n'est pas ──────────────────────────────────────────────────────
--
-- Ni une comptabilité, ni une facture : les deux sont chez Stripe. Une
-- entreprise supprimée emporte ses lignes, comme le reste de ce qui lui
-- appartient.
-- ═════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS ventes_recharges (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- Le nom de la recharge, tel que le code la nomme (`config/credit-packs.ts`).
  pack              varchar(32) NOT NULL CHECK (pack ~ '^[a-z][a-z0-9_]{1,31}$'),
  credits           integer NOT NULL CHECK (credits > 0),
  -- En centimes. Le hors-taxes est le revenu ; le toutes-taxes, ce que le
  -- client a réglé. Égaux tant que l'éditeur est en franchise de TVA.
  montant_ht_cents  integer NOT NULL CHECK (montant_ht_cents >= 0),
  montant_ttc_cents integer NOT NULL,
  devise            varchar(3) NOT NULL CHECK (devise ~ '^[a-z]{3}$'),
  origine           varchar(10) NOT NULL CHECK (origine IN ('stripe', 'catalogue')),
  -- La même référence que la ligne de crédits : `stripe_event:<identifiant>`.
  -- C'est elle qui empêche de compter deux fois un paiement que Stripe rejoue.
  ref               text NOT NULL CHECK (ref <> ''),
  le                timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ventes_recharges_ttc CHECK (montant_ttc_cents >= montant_ht_cents),
  CONSTRAINT ventes_recharges_ref_key UNIQUE (tenant_id, ref)
);

CREATE INDEX IF NOT EXISTS ventes_recharges_tenant_idx ON ventes_recharges (tenant_id);
-- L'exploitation lit les plus récentes et somme les trente derniers jours.
CREATE INDEX IF NOT EXISTS ventes_recharges_le_idx ON ventes_recharges (le DESC);

ALTER TABLE ventes_recharges ENABLE ROW LEVEL SECURITY;
ALTER TABLE ventes_recharges FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON ventes_recharges
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- Ni UPDATE ni DELETE pour l'application : une vente s'écrit une fois, et ne se
-- corrige pas depuis un écran. L'exploitation la lit par son rôle à elle, qui
-- reçoit d'office la lecture de toute table neuve.
GRANT SELECT, INSERT ON ventes_recharges TO nodeos_app;

-- ── Reprise des achats d'avant ───────────────────────────────────────────────
--
-- ⚠️  Cette migration tourne sous le propriétaire des tables, que la RLS FORCÉE
--     n'épargne pas : sans entreprise courante, `credit_transactions` lui
--     apparaît VIDE, et une reprise écrite d'un seul `INSERT … SELECT` ne
--     reprendrait rien, sans erreur. On part donc de `stripe_events` — sans
--     cloisonnement, et qui porte l'entreprise de chaque paiement abouti — et
--     on pose l'entreprise courante avant de lire ses lignes.
--
-- Le montant vient du catalogue du 12/10/2026, et la ligne le dit
-- (`origine = 'catalogue'`). Une recharge dont le nombre de crédits ne
-- correspond pas à son nom n'est PAS reprise : mieux vaut un trou qu'un montant
-- inventé.
--
-- <reprise>
DO $$
DECLARE
  achat record;
BEGIN
  FOR achat IN
    SELECT event_id, tenant_id
      FROM stripe_events
     WHERE type = 'checkout.session.completed'
       AND status = 'done'
       AND tenant_id IS NOT NULL
  LOOP
    PERFORM set_config('app.current_tenant_id', achat.tenant_id::text, true);
    INSERT INTO ventes_recharges
      (tenant_id, pack, credits, montant_ht_cents, montant_ttc_cents, devise, origine, ref, le)
    SELECT c.tenant_id, p.pack, c.delta, p.cents, p.cents, 'eur', 'catalogue', c.ref, c.created_at
      FROM credit_transactions c
      JOIN (VALUES ('pack_1k',   1000,  1000),
                   ('pack_4k',   4000,  3500),
                   ('pack_10k', 10000,  8000),
                   ('pack_30k', 30000, 20000)) AS p(pack, credits, cents)
        ON p.pack = substring(c.reason from '^Achat recharge Stripe \((pack_[a-z0-9]+):')
       AND p.credits = c.delta
     WHERE c.tenant_id = achat.tenant_id
       AND c.ref = 'stripe_event:' || achat.event_id
    ON CONFLICT (tenant_id, ref) DO NOTHING;
  END LOOP;
  PERFORM set_config('app.current_tenant_id', '', true);
END
$$;
-- </reprise>
