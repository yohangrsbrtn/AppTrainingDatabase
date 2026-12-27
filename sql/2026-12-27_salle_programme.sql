-- Salle de sport sur les séries des programmes du coach.
-- Ajout uniquement : 1 colonne facultative sur 2 tables. Aucune suppression,
-- aucune série existante réécrite. NULL = salle principale.
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.client_programme_logs ADD COLUMN IF NOT EXISTS salle_id BIGINT;
ALTER TABLE public.client_programme_logs_equivalents ADD COLUMN IF NOT EXISTS salle_id BIGINT;
COMMIT;
NOTIFY pgrst, 'reload schema';
