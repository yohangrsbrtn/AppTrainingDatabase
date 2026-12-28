-- Unilatéral : un bras ou une jambe à la fois. NULL = à deux bras ou deux jambes (toutes les séries existantes).
-- Ajout seul : aucune ligne existante modifiée. L'app cache le bouton tant que ces colonnes n'existent pas.
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.client_seances_libres_series ADD COLUMN IF NOT EXISTS unilateral BOOLEAN;
ALTER TABLE public.client_programme_logs ADD COLUMN IF NOT EXISTS unilateral BOOLEAN;
ALTER TABLE public.client_programme_logs_equivalents ADD COLUMN IF NOT EXISTS unilateral BOOLEAN;
ALTER TABLE public.historique_charges ADD COLUMN IF NOT EXISTS unilateral BOOLEAN;
COMMIT;
NOTIFY pgrst, 'reload schema';
