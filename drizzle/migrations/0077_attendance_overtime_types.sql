ALTER TABLE public.freelancer_attendance
  DROP CONSTRAINT freelancer_attendance_work_type_check,
  ADD CONSTRAINT freelancer_attendance_work_type_check
    CHECK (work_type IN ('internal', 'external', 'ot', 'extended'));

DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.register_work_attendance(uuid,uuid,timestamptz,timestamptz,text,text)'::regprocedure);
  kinds constant text := '_work_type NOT IN (''internal'',''external'')';
BEGIN
  IF strpos(definition, kinds) = 0 THEN
    RAISE EXCEPTION 'Unexpected attendance registration validation';
  END IF;
  EXECUTE replace(definition, kinds, '_work_type NOT IN (''internal'',''external'',''ot'',''extended'')');
END
$migration$;
