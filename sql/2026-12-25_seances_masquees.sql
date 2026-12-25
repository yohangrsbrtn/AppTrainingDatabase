-- « Mes séances enregistrées » : glisser une carte puis « Supprimer » la retire de la liste, l'historique des séances est gardé.
-- { nom normalisé : date et heure du retrait }. Ajout uniquement : 1 colonne facultative, NULL = rien de retiré.
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.client_profils ADD COLUMN IF NOT EXISTS seances_masquees JSONB;
COMMIT;
NOTIFY pgrst, 'reload schema';
