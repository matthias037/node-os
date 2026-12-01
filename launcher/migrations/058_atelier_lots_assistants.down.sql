-- Retour arrière.
--
-- ⚠️  L'index unique ne se recrée que s'il ne reste qu'UN geste en attente par
--     conversation. S'il reste des lots ouverts, `CREATE UNIQUE INDEX` ÉCHOUE —
--     et c'est voulu : mieux vaut un retour arrière qui refuse qu'un retour
--     arrière qui écarte des gestes en silence.
--
-- ⚠️  CE SCRIPT NE PEUT PAS LES ÉCARTER LUI-MÊME. Les migrations tournent sous
--     `nodeos_owner`, soumis à la RLS forcée : sans entreprise courante, un
--     UPDATE sur `atelier_messages` ne voit AUCUNE ligne et ne fait rien, sans
--     erreur. Un premier jet l'écrivait ici ; il n'aurait rien écarté, et
--     l'index aurait échoué juste après, laissant croire à un autre défaut.
--
--     Avant ce retour arrière, écarter les lots sous `nodeos_bootstrap` (qui
--     contourne la RLS) :
--
--       UPDATE atelier_messages m
--          SET outil_statut = 'refuse',
--              outil_resultat = '{"refuse": "Retour arrière : lot écarté."}'::jsonb
--        WHERE m.outil_statut = 'en_attente'
--          AND EXISTS (SELECT 1 FROM atelier_messages x
--                       WHERE x.conversation_id = m.conversation_id
--                         AND x.outil_statut = 'en_attente'
--                         AND x.rang < m.rang);
CREATE UNIQUE INDEX IF NOT EXISTS atelier_un_seul_en_attente
  ON atelier_messages (conversation_id)
  WHERE outil_statut = 'en_attente';

ALTER TABLE atelier_messages DROP COLUMN IF EXISTS pieces;
DROP INDEX IF EXISTS atelier_conversations_par_origine;
ALTER TABLE atelier_conversations
  DROP COLUMN IF EXISTS contexte,
  DROP COLUMN IF EXISTS niveau,
  DROP COLUMN IF EXISTS origine;
