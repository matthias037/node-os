-- 086 (retour) — retire le plan de l'atelier en 3D.
--
-- Ce qui se perd : la pièce, les murs, les noms et caractéristiques des
-- machines et les liens dessinés par chaque entreprise. Les postes de travail
-- d'ERPNext ne sont pas touchés ; l'atelier 3D retombe sur un plan par défaut.
DROP TABLE IF EXISTS atelier_plans;
