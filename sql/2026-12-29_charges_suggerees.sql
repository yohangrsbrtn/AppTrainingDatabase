-- Charge écrite par « Calculer les charges » (console) et pas encore faite par le client : ne compte pas dans les rangs.
-- L'app client repasse la colonne à false dès que la série est modifiée ou validée.
ALTER TABLE client_programme_logs ADD COLUMN IF NOT EXISTS suggere BOOLEAN NOT NULL DEFAULT false;
