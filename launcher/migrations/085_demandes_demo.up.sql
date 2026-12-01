-- ══════════════════════════════════════════════════════════════════
-- 085 — Les demandes de démo du site public.
--
-- ── Pourquoi ─────────────────────────────────────────────────────────────────
--
-- Demande du propriétaire, le 16/10/2026 : « réserver une démo » sur la page
-- publique, avec un questionnaire (activité, métier, taille, besoins, outil,
-- échéance, deux créneaux souhaités, coordonnées). Chaque demande devient une
-- piste dans SON CRM, et il en est prévenu par e-mail.
--
-- ── Pourquoi une table, alors que la piste existe ───────────────────────────
--
-- Le CRM est un autre système, joint par le réseau : s'il ne répond pas au
-- moment de l'envoi, la demande ne doit pas être perdue. Elle est donc écrite
-- ICI d'abord, puis portée au CRM ; `piste` dit si elle y est arrivée, `erreur`
-- pourquoi sinon.
--
-- ── Hors RLS, comme la lettre d'information ─────────────────────────────────
--
-- Elle n'appartient à aucune entreprise cliente : c'est le registre commercial
-- de l'éditeur. Pas de séquence (uuid) : rien à ajouter pour la sauvegarde.
--
-- ── Combien de temps ────────────────────────────────────────────────────────
--
-- Trois ans après la demande : `DEMANDES_DEMO_ANNEES`,
-- ops/purger-donnees-perimees.sh — c'est la durée écrite dans la politique de
-- confidentialité.
-- ══════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS demandes_demo (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recue_le     timestamptz NOT NULL DEFAULT now(),
  -- Les réponses, telles que relues par `lib/demo/demande.ts`.
  reponses     jsonb NOT NULL,
  email        varchar(160) NOT NULL,
  entreprise   varchar(120) NOT NULL,
  -- Le nom de la piste créée dans le CRM de l'éditeur, quand elle l'est.
  piste        varchar(140),
  -- Pourquoi elle ne l'a pas été (CRM injoignable, espace non réglé…).
  erreur       text,
  -- Les e-mails : à l'éditeur, et la confirmation au demandeur.
  prevenu_le   timestamptz,
  confirme_le  timestamptz
);

CREATE INDEX IF NOT EXISTS demandes_demo_recue_le_idx ON demandes_demo (recue_le);

COMMENT ON TABLE demandes_demo IS
  'Demandes de démo du site public. Hors RLS : registre commercial de l''éditeur. Effacées 3 ans après la demande (ops/purger-donnees-perimees.sh).';

GRANT SELECT, INSERT, UPDATE ON demandes_demo TO nodeos_app;
