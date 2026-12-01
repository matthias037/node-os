-- ═══════════════════════════════════════════════════════════════════════════
-- Un jeton d'invitation REMPLACÉ doit disparaître de l'index d'amorçage
-- ═══════════════════════════════════════════════════════════════════════════
--
-- `sync_invitation_lookup` traite l'INSERT, le DELETE, et l'acceptation. Il ne
-- traitait pas le cas où le JETON LUI-MÊME change — il n'existait pas encore :
-- une invitation était créée puis annulée, jamais renouvelée.
--
-- Le renouvellement (« renvoyer l'invitation ») regénère le jeton par un UPDATE.
-- Le déclencheur insérait alors le nouveau et LAISSAIT L'ANCIEN.
--
-- ⚠️  Ce n'est pas une faille — `acceptInvitation` revérifie le jeton dans
--     `invitations`, où l'ancien n'existe plus, et refuse. Mais l'index
--     accumulait une ligne morte à chaque renvoi, indéfiniment, sur une table
--     dont le jeton est la clé primaire. Et surtout : un index d'amorçage qui
--     résout un jeton révoqué est un piège pour la prochaine personne qui s'y
--     fiera pour décider quelque chose.
--
-- ── Pourquoi l'application ne peut pas nettoyer elle-même ──────────────────
--
-- `invitation_lookup` n'accorde que le SELECT au rôle applicatif : elle est
-- alimentée par ce déclencheur en SECURITY DEFINER, précisément pour qu'aucun
-- chemin applicatif ne puisse la désynchroniser. La correction appartient donc
-- au déclencheur, et à lui seul.

CREATE OR REPLACE FUNCTION sync_invitation_lookup() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public
  AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM invitation_lookup WHERE token = OLD.token;
    RETURN OLD;
  END IF;

  -- ⚠️  LE JETON REMPLACÉ PART EN PREMIER. `IS DISTINCT FROM` et non `<>` : une
  --     comparaison ordinaire rend NULL dès qu'un côté est NULL, donc ne
  --     déclencherait pas le nettoyage.
  IF TG_OP = 'UPDATE' AND NEW.token IS DISTINCT FROM OLD.token THEN
    DELETE FROM invitation_lookup WHERE token = OLD.token;
  END IF;

  -- Une invitation consommée n'a plus à être résolvable : on retire son entrée
  -- dès l'acceptation, ce qui réduit la fenêtre d'utilisation du jeton.
  IF NEW.accepted_at IS NOT NULL THEN
    DELETE FROM invitation_lookup WHERE token = NEW.token;
    RETURN NEW;
  END IF;

  INSERT INTO invitation_lookup (token, tenant_id)
  VALUES (NEW.token, NEW.tenant_id)
  ON CONFLICT (token) DO UPDATE SET tenant_id = EXCLUDED.tenant_id;

  RETURN NEW;
END
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- ⚠️  CE QUI SUIT A REMPLACÉ UN « DELETE … WHERE NOT EXISTS », ET IL FAUT SAVOIR
--     POURQUOI — LA PREMIÈRE VERSION A VIDÉ L'INDEX EN PRODUCTION
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Le nettoyage des lignes orphelines semblait anodin :
--
--     DELETE FROM invitation_lookup l
--      WHERE NOT EXISTS (SELECT 1 FROM invitations i WHERE i.token = l.token …);
--
-- Il a supprimé TOUTES les lignes, et donc cassé TOUS les liens d'invitation
-- en attente de la plateforme. Les collaborateurs invités auraient trouvé
-- « invitation introuvable » sur un lien parfaitement légitime.
--
-- ── LE MÉCANISME, ET IL VAUT POUR TOUTE MIGRATION FUTURE ──────────────────
--
-- `invitations` porte `FORCE ROW LEVEL SECURITY`. Les migrations s'exécutent
-- sous `nodeos_owner`, qui EST le propriétaire de la table — et « FORCE »
-- signifie précisément que le propriétaire n'y échappe pas. Sans
-- `app.current_tenant_id` posé, `app_current_tenant()` rend NULL, la politique
-- ne laisse passer aucune ligne, et la sous-requête voit une table VIDE.
--
-- Vérifié : `SET ROLE nodeos_owner; SELECT count(*) FROM invitations;` rend 0,
-- alors que la table en contient neuf.
--
-- ⚠️  LA RÈGLE À RETENIR — l'asymétrie est tout :
--
--       sous visibilité réduite, un INSERT fait MOINS que prévu ;
--       un DELETE en fait PLUS.
--
--     Une migration qui écrit dans une table d'amorçage à partir d'une table
--     sous RLS doit donc RECONSTRUIRE, jamais nettoyer par différence. Une
--     reconstruction partielle est inoffensive ; une suppression aveugle
--     détruit ce qu'elle ne voit pas.
--
-- Les éventuelles lignes orphelines sont donc laissées en place. Elles sont
-- sans effet : `acceptInvitation` revérifie toujours le jeton dans
-- `invitations`, où un jeton remplacé n'existe plus. Et le déclencheur corrigé
-- ci-dessus empêche désormais d'en créer de nouvelles.
INSERT INTO invitation_lookup (token, tenant_id)
SELECT token, tenant_id FROM invitations WHERE accepted_at IS NULL
ON CONFLICT (token) DO UPDATE SET tenant_id = EXCLUDED.tenant_id;
