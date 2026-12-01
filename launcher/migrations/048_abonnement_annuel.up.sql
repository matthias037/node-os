-- 048 — L'abonnement annuel, et les crédits qui doivent continuer d'arriver.
--
-- ════════════════════════════════════════════════════════════════════════════
-- LE DÉFAUT QUE CETTE MIGRATION EMPÊCHE
-- ════════════════════════════════════════════════════════════════════════════
--
-- Les crédits d'intelligence artificielle sont accordés par `grantPlanCredits`,
-- appelée depuis le webhook Stripe à chaque `invoice.paid`. Avec un abonnement
-- MENSUEL, cette facture tombe douze fois par an : le client reçoit ses 3 000
-- crédits chaque mois, comme promis.
--
-- Avec un abonnement ANNUEL, `invoice.paid` ne tombe QU'UNE FOIS. Sans rien
-- d'autre, un client Starter qui paie douze mois d'avance recevrait 3 000
-- crédits pour l'année entière au lieu de 36 000 — un douzième de ce qu'il a
-- acheté. Et rien ne le signalerait : ni erreur, ni journal, ni alerte. Il
-- verrait seulement ses assistants cesser de répondre en février.
--
-- D'où :
--
--   • `billing_interval` — la périodicité réellement souscrite, écrite par le
--     webhook depuis le PRIX de l'abonnement (jamais depuis le navigateur, ni
--     depuis des métadonnées). C'est elle qui dit si le renouvellement mensuel
--     des crédits doit s'appliquer.
--
--   • `credits_renewed_at` — la date du dernier octroi mensuel, qui évite de
--     rejouer à chaque passage de la tâche.
--
-- ⚠️  `credits_renewed_at` NE remplace PAS l'idempotence par référence. La
--     tâche pose `ref = 'credits_mensuels:<AAAA-MM>'`, qui reste le garde-fou
--     dur en base ; cette colonne n'est qu'un filtre de balayage.
--
-- ── Pourquoi une valeur par défaut sur `billing_interval` ───────────────────
--
-- Tous les abonnements existants sont mensuels — le prix annuel n'existait pas.
-- `'month'` par défaut décrit donc exactement l'existant, et aucun tenant ne se
-- retrouve avec une périodicité inconnue que le code devrait deviner.

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS billing_interval TEXT NOT NULL DEFAULT 'month',
  ADD COLUMN IF NOT EXISTS credits_renewed_at TIMESTAMPTZ;

-- Liste fermée : une périodicité inconnue ferait silencieusement retomber la
-- tâche de renouvellement dans la branche « mensuel », c'est-à-dire ne rien
-- faire — le défaut que cette migration existe pour empêcher.
ALTER TABLE tenants
  DROP CONSTRAINT IF EXISTS tenants_billing_interval_check;
ALTER TABLE tenants
  ADD CONSTRAINT tenants_billing_interval_check
  CHECK (billing_interval IN ('month', 'year'));

-- ════════════════════════════════════════════════════════════════════════════
-- L'INDEX DE DÉCOUVERTE, HORS RLS
-- ════════════════════════════════════════════════════════════════════════════
--
-- Même schéma que `stripe_customer_lookup` (003) et `past_due_lookup` (017), et
-- pour la même raison : la tâche périodique doit trouver les abonnements
-- annuels à servir AVANT de disposer d'un contexte de tenant. `tenants` porte
-- la RLS forcée — une lecture sans contexte y rend zéro ligne, pas une erreur,
-- et la tâche ne servirait donc jamais personne sans que rien ne le signale.
--
-- Une VUE aurait été le geste naïf : sa capacité à franchir la RLS dépend de
-- son propriétaire, ce qui rend le comportement dépendant de l'ordre des
-- migrations. Une table maintenue par déclencheur `SECURITY DEFINER` ne dépend
-- de rien, et c'est déjà le motif du dépôt.
--
-- Ne contient QUE des identifiants et des dates : ni nom, ni adresse, ni
-- montant.
CREATE TABLE IF NOT EXISTS credits_annuels_lookup (
  tenant_id          UUID PRIMARY KEY,
  plan               TEXT NOT NULL,
  credits_renewed_at TIMESTAMPTZ
);

COMMENT ON TABLE credits_annuels_lookup IS
  'Index des abonnements ANNUELS actifs (tenant → forfait, dernier octroi). '
  'SANS RLS, comme past_due_lookup : la tâche de renouvellement mensuel des '
  'crédits n''a pas de tenant courant et ne verrait rien autrement. '
  'Maintenu par trigger sur tenants — ne jamais écrire dedans à la main.';

GRANT SELECT ON credits_annuels_lookup TO nodeos_app;

CREATE OR REPLACE FUNCTION sync_credits_annuels_lookup() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM credits_annuels_lookup WHERE tenant_id = OLD.id;
    RETURN OLD;
  END IF;

  -- Trois conditions, et il les faut toutes : un Freemium ne reçoit pas de
  -- crédits mensuels, un tenant sans abonnement Stripe n'a rien payé, et un
  -- abonnement mensuel est déjà servi par `invoice.paid`.
  IF NEW.billing_interval = 'year'
     AND NEW.plan <> 'freemium'
     AND NEW.stripe_subscription_id IS NOT NULL THEN
    INSERT INTO credits_annuels_lookup (tenant_id, plan, credits_renewed_at)
    VALUES (NEW.id, NEW.plan, NEW.credits_renewed_at)
    ON CONFLICT (tenant_id) DO UPDATE SET
      plan = EXCLUDED.plan,
      credits_renewed_at = EXCLUDED.credits_renewed_at;
  ELSE
    -- Résiliation, rétrogradation, ou retour au mensuel : la ligne sort de
    -- l'index, donc du balayage.
    DELETE FROM credits_annuels_lookup WHERE tenant_id = NEW.id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_credits_annuels_lookup ON tenants;
CREATE TRIGGER trg_sync_credits_annuels_lookup
  AFTER INSERT OR UPDATE OF billing_interval, plan, stripe_subscription_id, credits_renewed_at
     OR DELETE ON tenants
  FOR EACH ROW EXECUTE FUNCTION sync_credits_annuels_lookup();

-- ── Pourquoi il n'y a PAS de rattrapage ici ────────────────────────────────
--
-- L'écriture naturelle serait un `INSERT … SELECT … FROM tenants WHERE
-- billing_interval = 'year'`, comme le fait la migration 017. Elle serait
-- INOPÉRANTE : les migrations tournent sous `nodeos_owner`
-- (`DATABASE_URL_MIGRATE`), et `tenants` porte FORCE ROW LEVEL SECURITY depuis
-- la 001 — sans contexte de tenant, ce SELECT rend zéro ligne, sans erreur.
-- L'écrire donnerait l'illusion d'un filet qui n'existe pas.
--
-- Ce n'est pas un manque : au moment de cette migration, aucun abonnement
-- annuel ne peut exister (le prix Stripe vient d'être créé), et ensuite chaque
-- passage à l'année traverse `enregistrerPeriodicite`, donc un UPDATE de
-- `billing_interval`, donc le déclencheur ci-dessus. L'index se remplit par le
-- seul chemin qui écrit cette colonne.
--
-- ⚠️  Si un jour l'index devait être reconstruit sur une base peuplée, ce
--     serait par `withAdminRead` (rôle BYPASSRLS, cf. `lib/db/admin.ts`) ou
--     tenant par tenant — jamais par une requête de migration.
