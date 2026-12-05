DO $migration$
DECLARE
 report regprocedure;
 definition text;
 return_clause constant text := 'RETURN result;';
BEGIN
 FOREACH report IN ARRAY ARRAY[
  'public.personal_sales_report(date,date,text,integer,uuid)'::regprocedure,
  'public.personal_sales_report_by_route(date,date,text,integer,uuid,uuid,boolean)'::regprocedure
 ]
 LOOP
  definition := pg_get_functiondef(report);
  IF strpos(definition, return_clause) = 0 THEN
   RAISE EXCEPTION 'Unexpected personal sales report definition for %', report;
  END IF;
  EXECUTE replace(definition, return_clause,
   'IF internal_staff THEN RETURN result - ARRAY[''total'',''bank'',''bank_jpy'']; END IF; RETURN result;');
 END LOOP;
END
$migration$;
