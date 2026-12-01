-- ═══════════════════════════════════════════════════════════════════════════
-- Journal d'accès aux sessions — ce qui rend l'accès du Dirigeant défendable
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Pourquoi cette table existe ────────────────────────────────────────────
--
-- Le Dirigeant peut lire une session privée d'un salarié. C'est légitime — il
-- est responsable de traitement, ce sont les documents de son entreprise — mais
-- un accès patronal SILENCIEUX à la parole d'un salarié sur son propre travail
-- se plaide comme une surveillance, pas comme une administration.
--
-- Un accès légitime est un accès PRÉVU, ANNONCÉ et TRACÉ. Les deux premiers
-- sont dans l'écran ; le troisième est ici.
--
-- Et sans trace, le produit n'a aucune réponse à « qui a écouté mon
-- entretien ? » — ni à « qui a supprimé cette réunion ? », une session détruite
-- étant aujourd'hui indiscernable d'une session qui n'a jamais existé.
--
-- ── Ce qu'on n'enregistre PAS, et pourquoi ─────────────────────────────────
--
-- Pas toutes les lectures. Journaliser chaque ouverture de fiche ajouterait une
-- écriture sur le chemin critique et produirait un volume que personne ne
-- relira jamais — donc un journal qu'on n'ouvre pas, ce qui est pire qu'aucun
-- journal parce qu'on croit être couvert.
--
-- Trois gestes seulement, ceux qu'on peut avoir à justifier :
--   • un Dirigeant LIT une session qu'il n'a pas créée ;
--   • un Dirigeant ÉCOUTE l'audio d'une session qu'il n'a pas créée ;
--   • quelqu'un SUPPRIME une session.
--
-- ⚠️  PAS de clé étrangère sur `session_id`, et c'est délibéré : la trace doit
--     SURVIVRE à la suppression de la session. Une trace qui disparaît avec ce
--     qu'elle documente ne trace rien. Le titre est recopié pour la même
--     raison — sans lui, la ligne ne dit plus de quoi elle parle.

CREATE TABLE IF NOT EXISTS ia_session_acces (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- Volontairement SANS contrainte : la trace survit à la session.
  session_id uuid,
  -- Recopié : la trace doit rester lisible quand la session n'existe plus.
  titre      varchar(200),
  user_id    uuid,
  -- Qui a fait le geste, recopié aussi : un compte désactivé garde son nom.
  auteur     varchar(200),
  geste      varchar(24) NOT NULL,
  fait_le    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ia_session_acces_tenant_idx
  ON ia_session_acces (tenant_id, fait_le DESC);

ALTER TABLE ia_session_acces ENABLE ROW LEVEL SECURITY;
ALTER TABLE ia_session_acces FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON ia_session_acces
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());

-- ⚠️  Pas de DELETE, ni pour l'application ni pour le worker. Un journal
--     qu'on peut effacer n'est pas un journal — et celui qui aurait le plus
--     de raisons de l'effacer est précisément celui qu'il documente.
--     La purge se fait par la cascade sur `tenants`, à la suppression de
--     l'espace client, et c'est la seule voie.
GRANT SELECT, INSERT ON ia_session_acces TO nodeos_app;

COMMENT ON TABLE ia_session_acces IS
  'Gestes sensibles sur les sessions IA. Sans DELETE : un journal effaçable ne trace rien.';
