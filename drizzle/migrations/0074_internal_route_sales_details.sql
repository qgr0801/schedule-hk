DO $migration$
DECLARE
 definition text := pg_get_functiondef('public.admin_sales_entries(date,date,text,text,uuid,boolean,text,integer)'::regprocedure);
 owner_guard constant text := 'AND (public.has_role(auth.uid(),''admin'') OR r.created_by=auth.uid())';
BEGIN
 IF strpos(definition, owner_guard) = 0
 OR strpos(definition, '_scope=''performance'' AND public.has_role(auth.uid(),''internal'')') = 0
 OR strpos(definition, 'coalesce(cp.memo,'''') AS payment_memo') = 0 THEN
  RAISE EXCEPTION 'Unexpected admin sales detail definition';
 END IF;
 definition := replace(definition, owner_guard,
  'AND (_scope=''route_details'' OR public.has_role(auth.uid(),''admin'') OR r.created_by=auth.uid())');
 definition := replace(definition, '_scope=''performance'' AND public.has_role(auth.uid(),''internal'')',
  '_scope IN (''performance'',''route_details'') AND public.has_role(auth.uid(),''internal'')');
 definition := replace(definition, '''category'',''settlement'',''performance''', '''category'',''settlement'',''performance'',''route_details''');
 definition := replace(definition, '''settlement'',''performance'') THEN', '''settlement'',''performance'',''route_details'') THEN');
 definition := replace(definition, 'coalesce(cp.memo,'''') AS payment_memo',
  'CASE WHEN _scope=''route_details'' THEN '''' ELSE coalesce(cp.memo,'''') END AS payment_memo');
 EXECUTE definition;
END
$migration$;
