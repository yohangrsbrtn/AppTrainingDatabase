-- Historique des charges : chaque série inscrite, datée, quelle que soit la source (programme, séance libre, séance perso).
-- Aucune clé étrangère : l'historique survit à la suppression d'un exercice, d'une séance ou d'un programme.
-- source_ref identifie la série dans sa source (upsert) :
--   prog  : g<client_programme_exercice_id>|<semaine>
--   equiv : e<equivalent_id>|<semaine>
--   perso : p<exercice_perso_id>|<date>
--   libre : l<seance_libre_id>|<ordre_exo>
CREATE TABLE IF NOT EXISTS historique_charges (
  id BIGSERIAL PRIMARY KEY,
  client_id TEXT NOT NULL,
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  exercice_nom TEXT NOT NULL,
  seance_nom TEXT,
  numero_serie INT NOT NULL,
  charge NUMERIC,
  reps NUMERIC,
  rir TEXT,
  source TEXT NOT NULL CHECK (source IN ('prog', 'equiv', 'perso', 'libre')),
  source_ref TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (client_id, source_ref, numero_serie)
);
CREATE INDEX IF NOT EXISTS idx_historique_charges_client ON historique_charges(client_id, date);
ALTER TABLE historique_charges ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS anon_all ON historique_charges;
CREATE POLICY anon_all ON historique_charges FOR ALL TO anon USING (true) WITH CHECK (true);

-- ── Reprise de l'existant ──
-- Séances libres
INSERT INTO historique_charges (client_id, date, exercice_nom, seance_nom, numero_serie, charge, reps, rir, source, source_ref)
SELECT s.client_id, s.date, x.exercice_nom, s.nom, x.numero_serie, x.charge, x.reps, x.rir::text, 'libre', 'l' || s.id || '|' || x.ordre_exo
FROM client_seances_libres_series x JOIN client_seances_libres s ON s.id = x.seance_id
WHERE x.reps > 0
ON CONFLICT DO NOTHING;

-- Séances perso
INSERT INTO historique_charges (client_id, date, exercice_nom, seance_nom, numero_serie, charge, reps, rir, source, source_ref)
SELECT sp.client_id, l.date, e.nom, sp.nom, l.numero_serie, l.charge, l.reps, l.rir::text, 'perso', 'p' || l.exercice_perso_id || '|' || l.date
FROM client_logs_perso l
JOIN client_exercices_perso e ON e.id = l.exercice_perso_id
JOIN client_seances_perso sp ON sp.id = e.seance_perso_id
WHERE l.reps > 0
ON CONFLICT DO NOTHING;

-- Programme (date = dernière modification du log, seule date connue)
INSERT INTO historique_charges (client_id, date, exercice_nom, seance_nom, numero_serie, charge, reps, rir, source, source_ref)
SELECT p.client_id, l.updated_at::date, e.nom, se.titre || ' · S' || l.semaine, l.numero_serie, l.charge, l.reps, l.rir::text, 'prog', 'g' || l.client_programme_exercice_id || '|' || l.semaine
FROM client_programme_logs l
JOIN client_programme_exercices e ON e.id = l.client_programme_exercice_id
JOIN client_programme_seances se ON se.id = e.seance_id
JOIN client_programme_blocs b ON b.id = se.bloc_id
JOIN client_programmes p ON p.id = b.client_programme_id
WHERE l.reps > 0 AND l.updated_at IS NOT NULL
ON CONFLICT DO NOTHING;

-- Exercices équivalents du programme
INSERT INTO historique_charges (client_id, date, exercice_nom, seance_nom, numero_serie, charge, reps, rir, source, source_ref)
SELECT p.client_id, l.updated_at::date, q.nom, se.titre || ' · S' || l.semaine, l.numero_serie, l.charge, l.reps, l.rir::text, 'equiv', 'e' || l.equivalent_id || '|' || l.semaine
FROM client_programme_logs_equivalents l
JOIN client_programme_exercices_equivalents q ON q.id = l.equivalent_id
JOIN client_programme_exercices e ON e.id = q.programme_exercice_id
JOIN client_programme_seances se ON se.id = e.seance_id
JOIN client_programme_blocs b ON b.id = se.bloc_id
JOIN client_programmes p ON p.id = b.client_programme_id
WHERE l.reps > 0 AND l.updated_at IS NOT NULL
ON CONFLICT DO NOTHING;
