-- Retour arrière de l'étape 1. Remettre d'abord JWT_MODE à 'off' (auth-jwt.js),
-- pousser et laisser les clients recharger l'app : sinon elle s'affiche vide.
BEGIN;
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_policies WHERE schemaname='public' AND policyname='connectes_etape1' LOOP
    EXECUTE format('DROP POLICY connectes_etape1 ON public.%I', r.tablename);
  END LOOP;
END $$;
DROP TABLE IF EXISTS public.suivi_connexion_jwt;
COMMIT;
