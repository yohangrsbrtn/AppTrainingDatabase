-- 2026-12-19 — Alerte Supabase "rls_disabled_in_public" (signalée chaque semaine depuis le 24/11)
--
-- But : activer RLS sur TOUTES les tables du schéma public qui ne l'ont pas encore,
-- sans rien casser. Chaque table touchée reçoit une politique "app_acces_total"
-- (anon + authenticated, lecture/écriture) = exactement le comportement actuel
-- (sans RLS, anon peut déjà tout faire). L'app et la console ne voient aucune différence.
--
-- Pourquoi anon ET authenticated : toutes les requêtes REST passent par la clé anon
-- (supaHeaders dans api.js), mais le temps réel du chat (chat.js, sbAuth.channel) tourne
-- avec la session du client connecté (rôle authenticated) : sans lui, le chat en direct
-- s'arrêterait pour les clients.
-- Les fonctions edge (send-push, relance-paiement) et pg_cron utilisent service_role /
-- postgres, qui ignorent RLS : non concernés.
--
-- Les tables qui ont DÉJÀ RLS (client_calibrations, client_seances_libres,
-- client_seances_libres_series, historique_charges, et toute autre) ne sont pas touchées :
-- on ne leur ajoute aucune politique, leurs règles actuelles restent telles quelles.
--
-- Limite assumée : ça éteint l'alerte, ça ne rend pas les données privées (la clé anon,
-- publique dans api.js, garde un accès total). La vraie protection = politiques par client
-- basées sur l'auth Supabase, chantier séparé.

-- 1) AVANT : tables concernées (à lire avant d'exécuter le bloc 2)
SELECT c.relname AS table_sans_rls
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
  AND NOT c.relrowsecurity
  AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
ORDER BY 1;

-- 2) Correction (transaction unique : tout ou rien)
BEGIN;
DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND NOT c.relrowsecurity
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS app_acces_total ON public.%I', t);
    EXECUTE format('CREATE POLICY app_acces_total ON public.%I FOR ALL TO anon, authenticated USING (true) WITH CHECK (true)', t);
    RAISE NOTICE 'RLS activé : %', t;
  END LOOP;
END $$;
COMMIT;

-- 3) APRÈS : doit renvoyer 0 ligne
SELECT c.relname AS encore_sans_rls
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
  AND NOT c.relrowsecurity
  AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e');

-- Retour arrière (seulement si l'app casse) : pour chaque table listée au bloc 1
--   DROP POLICY app_acces_total ON public.<table>;
--   ALTER TABLE public.<table> DISABLE ROW LEVEL SECURITY;
--
-- RÈGLE POUR LES PROCHAINES TABLES : tout nouveau CREATE TABLE dans sql/ doit être suivi de
--   ALTER TABLE <t> ENABLE ROW LEVEL SECURITY;
--   CREATE POLICY app_acces_total ON <t> FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
-- sinon l'alerte revient.
