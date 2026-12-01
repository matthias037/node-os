-- ═══════════════════════════════════════════════════════════════════════════
-- L'atelier devient le moteur des assistants des logiciels, et valide par lots
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── Plusieurs gestes en attente, d'un même tour ────────────────────────────
--
-- « Écris aux vingt pistes RGE » : vingt envois, vingt validations une par une,
-- c'était l'échec du travail par lots (demandé par Matthias le 30/09/2026).
-- Un tour peut désormais laisser PLUSIEURS gestes en attente, validés d'un
-- coup. L'unicité disparaît, mais pas la garde : une nouvelle consigne est
-- refusée tant qu'un geste attend (route des conversations), et chaque geste
-- est RÉSERVÉ atomiquement avant d'être exécuté (`reserverGeste`) — deux
-- onglets ne peuvent pas envoyer deux fois le même message.
DROP INDEX IF EXISTS atelier_un_seul_en_attente;

-- ── D'où vient une conversation, et à quel niveau de modèle ────────────────
--
-- `origine` : « atelier », ou l'assistant d'un logiciel (« crm », « erp »…) —
-- chaque panneau ne liste que les siennes. `niveau` et `contexte` (l'écran et
-- la fiche ouverte) sont ceux de la dernière consigne : la reprise après une
-- validation repart avec eux, sans les redemander au navigateur.
ALTER TABLE atelier_conversations
  ADD COLUMN IF NOT EXISTS origine varchar(32) NOT NULL DEFAULT 'atelier'
    CHECK (origine ~ '^[a-z_]{2,32}$'),
  ADD COLUMN IF NOT EXISTS niveau varchar(8)
    CHECK (niveau IS NULL OR niveau IN ('faible', 'moyen', 'fort')),
  ADD COLUMN IF NOT EXISTS contexte jsonb;

CREATE INDEX IF NOT EXISTS atelier_conversations_par_origine
  ON atelier_conversations (tenant_id, auteur, origine, maj_le DESC)
  WHERE NOT archivee;

-- ── Les tableaux joints ────────────────────────────────────────────────────
--
-- Les lignes d'un tableur déposé avec une consigne, gardées sur le message de
-- la personne : l'outil d'import les recopie lui-même, sans que le modèle ait
-- à les réécrire (c'était 28 s et des valeurs retouchées). Effacées avec la
-- conversation, comme le reste du fil.
ALTER TABLE atelier_messages ADD COLUMN IF NOT EXISTS pieces jsonb;
