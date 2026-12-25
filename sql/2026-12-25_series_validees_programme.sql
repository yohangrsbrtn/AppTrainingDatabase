-- Séries validées dans les programmes du coach (test : comptes de NV_SERIES_VALIDEES_COMPTES, filtré dans l'app).
-- Ajout uniquement : 1 colonne facultative sur 2 tables. Aucune suppression, aucune série existante réécrite.
-- NULL = série d'avant cette nouveauté, ou client pas concerné → compte comme aujourd'hui.
-- true = validée par le client. false = remplie mais pas validée → ne compte ni dans les niveaux ni dans l'évolution.
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.client_programme_logs             ADD COLUMN IF NOT EXISTS valide BOOLEAN;
ALTER TABLE public.client_programme_logs_equivalents ADD COLUMN IF NOT EXISTS valide BOOLEAN;
COMMIT;
NOTIFY pgrst, 'reload schema';
