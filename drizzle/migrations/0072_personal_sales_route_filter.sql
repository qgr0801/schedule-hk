DO $migration$
DECLARE
 definition text := pg_get_functiondef('public.personal_sales_report(date,date,text,integer,uuid)'::regprocedure);
 ownership constant text := 'internal_staff AND r.created_by=staff';
BEGIN
 IF strpos(definition, ownership) = 0 OR strpos(definition, '_preview_staff uuid DEFAULT NULL::uuid)') = 0 THEN
  RAISE EXCEPTION 'Unexpected personal sales report definition';
 END IF;
 definition := replace(definition, 'public.personal_sales_report(', 'public.personal_sales_report_by_route(');
 definition := replace(definition, '_preview_staff uuid DEFAULT NULL::uuid)',
  '_preview_staff uuid DEFAULT NULL::uuid, _route uuid DEFAULT NULL::uuid, _unassigned boolean DEFAULT false)');
 EXECUTE replace(definition, ownership, ownership ||
  ' AND (_route IS NULL OR r.booking_route_id=_route) AND (NOT _unassigned OR r.booking_route_id IS NULL)');
END
$migration$;

REVOKE ALL ON FUNCTION public.personal_sales_report_by_route(date,date,text,integer,uuid,uuid,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.personal_sales_report_by_route(date,date,text,integer,uuid,uuid,boolean) TO authenticated;
