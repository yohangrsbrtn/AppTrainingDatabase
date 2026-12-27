-- Tractions et dips délestés : 2 exercices à part, sur machine. La charge saisie est le délestage (l'aide de la machine).
-- Mêmes reps et repos que « Tractions » et « Dips pdc ». Ajouts seulement, relançable sans doublon.
INSERT INTO exercices (nom, groupe_musculaire, groupe_secondaire, equipement, type_charge, reps_metabolique, repos_metabolique, reps_mecanique, repos_mecanique, reps_force, repos_force)
SELECT v.nom, e.groupe_musculaire, e.groupe_secondaire, 'Machine à délestage', 'machine', e.reps_metabolique, e.repos_metabolique, e.reps_mecanique, e.repos_mecanique, e.reps_force, e.repos_force
FROM (VALUES ('Tractions délestées', 'Tractions'), ('Dips délestés', 'Dips pdc')) AS v(nom, source)
JOIN exercices e ON e.nom = v.source
WHERE NOT EXISTS (SELECT 1 FROM exercices x WHERE lower(x.nom) = lower(v.nom));
