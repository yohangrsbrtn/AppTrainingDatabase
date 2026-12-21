-- Étape 1 : les tables accessibles seulement au rôle `anon` le deviennent aussi
-- pour `authenticated`, avec les mêmes droits. À appliquer AVANT d'activer
-- l'envoi du jeton de session dans l'app (sinon l'app s'affiche vide).
-- N'enlève aucun accès existant.
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'client_calibrations','client_profils','client_programmes','client_programme_blocs',
    'client_programme_seances','client_programme_exercices','client_programme_logs',
    'client_seances_libres','client_seances_libres_series','diete_repas','diete_repas_aliments',
    'diete_templates','exercices','historique_charges','notes_coach','programme_templates',
    'programme_blocs','programme_seances','programme_seance_exercices'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS connectes_etape1 ON public.%I', t);
    EXECUTE format('CREATE POLICY connectes_etape1 ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS connectes_etape1 ON public.bilan_snapshots;
CREATE POLICY connectes_etape1 ON public.bilan_snapshots FOR SELECT TO authenticated USING (true);

-- Témoin : qui utilise déjà l'app avec sa session. Chaque compte ne voit et
-- n'écrit que sa ligne ; exception voulue à la règle `app_acces_total`.
CREATE TABLE IF NOT EXISTS public.suivi_connexion_jwt (
  user_id     uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  page        text NOT NULL CHECK (page IN ('client','console')),
  derniere_at timestamptz NOT NULL DEFAULT now(),
  premiere_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, page)
);
ALTER TABLE public.suivi_connexion_jwt ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.suivi_connexion_jwt FROM anon;
DROP POLICY IF EXISTS soi_meme ON public.suivi_connexion_jwt;
CREATE POLICY soi_meme ON public.suivi_connexion_jwt FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

COMMIT;
