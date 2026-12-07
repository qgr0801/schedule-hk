ALTER TABLE public.attendance_account_links
 DROP CONSTRAINT attendance_account_links_pkey,
 ADD PRIMARY KEY (account_id, employee_id);

INSERT INTO public.attendance_account_links(account_id, employee_id)
SELECT link.account_id, (SELECT id FROM public.employees WHERE name='이크에')
FROM public.attendance_account_links link
JOIN public.employees e ON e.id=link.employee_id AND e.name='새롬실장'
JOIN public.profiles p ON p.id=link.account_id AND lower(btrim(p.full_name))='admin2'
WHERE EXISTS (SELECT 1 FROM public.employees WHERE name='이크에')
ON CONFLICT (account_id, employee_id) DO NOTHING;
