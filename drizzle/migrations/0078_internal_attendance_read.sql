CREATE TABLE public.attendance_account_links (
  account_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL UNIQUE REFERENCES public.employees(id)
);
ALTER TABLE public.attendance_account_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attendance_account_links FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.attendance_account_links TO authenticated;
CREATE POLICY "internal staff read own attendance link" ON public.attendance_account_links
 FOR SELECT TO authenticated USING (
  account_id = (SELECT auth.uid()) AND
  (SELECT public.is_active_staff(auth.uid()) AND public.has_role(auth.uid(),'internal'))
 );

INSERT INTO public.attendance_account_links(account_id, employee_id)
SELECT (SELECT p.id FROM public.profiles p
        WHERE lower(btrim(p.full_name)) = 'admin2' AND p.is_active AND public.has_role(p.id,'internal')),
       (SELECT id FROM public.employees WHERE name = '새롬실장')
WHERE EXISTS (SELECT 1 FROM public.profiles p
              WHERE lower(btrim(p.full_name)) = 'admin2' AND p.is_active AND public.has_role(p.id,'internal'))
  AND EXISTS (SELECT 1 FROM public.employees WHERE name = '새롬실장');

ALTER POLICY "staff read attendance" ON public.freelancer_attendance
 USING (
  (SELECT public.is_active_staff(auth.uid()) AND public.has_role(auth.uid(),'admin'))
  OR employee_id IN (SELECT employee_id FROM public.attendance_account_links)
 );

CREATE OR REPLACE FUNCTION public.attendance_summary(_from timestamptz,_to timestamptz,_employee uuid DEFAULT NULL)
RETURNS TABLE(employee_id uuid,minutes numeric)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=public AS $$
BEGIN
 IF public.can_manage_sales() IS NOT TRUE THEN RAISE EXCEPTION '출근부 열람 권한이 없습니다.' USING ERRCODE='42501'; END IF;
 IF _to<=_from THEN RAISE EXCEPTION '조회 기간을 확인해 주세요.'; END IF;
 RETURN QUERY SELECT a.employee_id,sum(extract(epoch FROM least(a.end_at,_to)-greatest(a.start_at,_from))/60)
 FROM public.freelancer_attendance a
 WHERE a.start_at<_to AND a.end_at>_from AND (_employee IS NULL OR a.employee_id=_employee)
 GROUP BY a.employee_id;
END $$;
