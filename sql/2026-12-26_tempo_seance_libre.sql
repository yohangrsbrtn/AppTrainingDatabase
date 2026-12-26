-- Tempo d'un exercice dans « Mes séances perso » (format « 3-0-1-0 » : descente, pause étiré, montée, pause contracté).
-- Ajout uniquement : 1 colonne facultative, notée sur la 1re série de l'exercice comme le commentaire. NULL = pas de tempo.
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.client_seances_libres_series ADD COLUMN IF NOT EXISTS tempo TEXT;
COMMIT;
NOTIFY pgrst, 'reload schema';
