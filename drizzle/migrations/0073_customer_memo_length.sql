DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.register_customer_checked(text,text,date,text,text,uuid,boolean)'::regprocedure);
  memo_limit constant text := ' OR char_length(coalesce(_memo,' || quote_literal('') || '))>500';
BEGIN
  IF strpos(definition, memo_limit) = 0 THEN
    RAISE EXCEPTION 'Unexpected customer memo validation';
  END IF;
  EXECUTE replace(definition, memo_limit, '');
END
$migration$;
