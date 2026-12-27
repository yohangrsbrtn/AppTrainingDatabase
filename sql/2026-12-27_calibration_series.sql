-- Page « Calibrage » : nombre de séries saisi avec les kilos et les reps.
-- Ajout uniquement : 1 colonne facultative. NULL = non renseigné (calibrations d'avant). RLS de la table inchangée.
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.client_calibrations ADD COLUMN IF NOT EXISTS series INT;
COMMIT;
NOTIFY pgrst, 'reload schema';
