-- Plusieurs salles par client (test : yohanp et perrineayot seulement, filtré dans l'app).
-- Ajouts uniquement : 1 table, 3 colonnes facultatives. Aucune suppression, aucune réécriture de séries existantes.
-- Une série sans salle (salle_id NULL) = salle principale du client (décidé à la lecture, rien n'est réécrit).
BEGIN;
SET LOCAL lock_timeout = '3s';

-- Salles créées et renommées par le client lui-même
CREATE TABLE IF NOT EXISTS public.client_salles (
  id BIGSERIAL PRIMARY KEY,
  client_id TEXT NOT NULL,
  nom TEXT NOT NULL,
  principale BOOLEAN NOT NULL DEFAULT false,
  ordre INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_client_salles_client ON public.client_salles(client_id);
ALTER TABLE public.client_salles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_acces_total ON public.client_salles;
CREATE POLICY app_acces_total ON public.client_salles FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- Salle de la séance perso et de chaque série de l'historique (NULL = salle principale)
ALTER TABLE public.client_seances_libres ADD COLUMN IF NOT EXISTS salle_id BIGINT;
ALTER TABLE public.historique_charges   ADD COLUMN IF NOT EXISTS salle_id BIGINT;

-- Type de charge de l'exercice : 'machine' (machines, poulies, smith) = charges propres à chaque salle ;
-- 'libre' (barre, haltères, poids du corps, lest) = communes à toutes les salles. NULL = non classé = commun.
ALTER TABLE public.exercices ADD COLUMN IF NOT EXISTS type_charge TEXT CHECK (type_charge IN ('machine', 'libre'));

-- Classement des exercices évidents d'après leur nom (bibliothèque coach, pas de donnée client).
-- Les cas douteux restent NULL en attendant la décision du coach. « AND type_charge IS NULL » : ne réécrit jamais un choix déjà fait.
UPDATE public.exercices SET type_charge = 'machine' WHERE type_charge IS NULL AND id IN (
  18, 27, 26, 21, 69, 8, 11, 149, 23, 95, 107, 96, 99, 105, 98, 101, 58, 59, 145, 94, 93, 100, 64, 144, 61, 123, 48,
  75, 115, 112, 30, 28, 147, 78, 126, 82, 50, 35, 34, 88, 87, 113, 111, 84, 90, 68, 104, 71, 81, 119, 124, 70, 36,
  54, 110, 109, 85, 29, 47, 46, 52, 31, 42, 51, 39, 43, 38, 41, 44, 121, 122, 74, 108, 148
);
UPDATE public.exercices SET type_charge = 'libre' WHERE type_charge IS NULL AND id IN (
  24, 25, 10, 15, 53, 106, 97, 103, 102, 57, 127, 62, 63, 76, 116, 9, 146, 136, 86, 79, 6, 7, 12, 13, 37, 139, 22,
  142, 40, 120, 131, 132, 137, 138
);

COMMIT;
