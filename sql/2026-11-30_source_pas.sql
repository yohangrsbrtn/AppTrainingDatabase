-- Appareil utilisé par le client pour mesurer ses pas : 'montre' (montre connectée) ou 'telephone'.
-- Indicateur purement coach (fiche client → Programme → Activité physique demandée) : un téléphone
-- compte moins de pas qu'une montre, donc l'objectif demandé s'ajuste en conséquence.
ALTER TABLE client_profils ADD COLUMN IF NOT EXISTS source_pas TEXT CHECK (source_pas IN ('montre', 'telephone'));
