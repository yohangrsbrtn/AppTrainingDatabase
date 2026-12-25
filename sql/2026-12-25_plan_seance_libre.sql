-- « Refaire » une séance perso terminée en partie : on garde aussi la séance prévue (tous les exercices et séries, validés ou non).
-- Ajout uniquement : 1 colonne facultative. NULL = « Refaire » repart des séries validées, comme avant.
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.client_seances_libres ADD COLUMN IF NOT EXISTS plan JSONB;
COMMIT;
NOTIFY pgrst, 'reload schema';
