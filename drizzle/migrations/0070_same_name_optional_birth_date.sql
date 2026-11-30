-- An explicit same-name confirmation still requires gender and a usable phone number.
-- Birth date remains available to the existing duplicate detection when supplied.
DO $migration$
DECLARE
  definition text := pg_get_functiondef(
    'public.register_customer_checked(text,text,date,text,text,uuid,boolean)'::regprocedure
  );
  previous_check constant text := 'OR _birth_date IS NULL OR _gender IS NULL OR length(phone_digits)<7';
BEGIN
  IF strpos(definition, previous_check) = 0 THEN
    RAISE EXCEPTION 'Unexpected same-name customer confirmation condition';
  END IF;
  EXECUTE replace(
    definition,
    previous_check,
    'OR _gender IS NULL OR length(phone_digits)<7'
  );
END
$migration$;
