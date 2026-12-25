-- Plusieurs machines pour un même exercice dans une salle (test : yohanp et perrineayot seulement, filtré dans l'app).
-- Ajouts uniquement : 1 table, 2 colonnes facultatives. Aucune suppression, aucune réécriture de séries existantes.
-- Une série sans machine (machine_id NULL) = la machine habituelle.
BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.client_machines (
  id BIGSERIAL PRIMARY KEY,
  client_id TEXT NOT NULL,
  exercice_nom TEXT NOT NULL,
  salle_id BIGINT, -- NULL = salle principale (ou client sans salle créée)
  nom TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_client_machines_client ON public.client_machines(client_id);
ALTER TABLE public.client_machines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_acces_total ON public.client_machines;
CREATE POLICY app_acces_total ON public.client_machines FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE public.client_seances_libres_series ADD COLUMN IF NOT EXISTS machine_id BIGINT;
ALTER TABLE public.historique_charges          ADD COLUMN IF NOT EXISTS machine_id BIGINT;

COMMIT;
NOTIFY pgrst, 'reload schema';
