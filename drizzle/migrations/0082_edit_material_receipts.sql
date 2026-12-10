GRANT UPDATE (memo, amount) ON public.material_receipts TO authenticated;

CREATE POLICY material_receipts_admin_update ON public.material_receipts FOR UPDATE TO authenticated
  USING ((SELECT public.is_active_staff(auth.uid()) AND public.has_role(auth.uid(), 'admin')))
  WITH CHECK ((SELECT public.is_active_staff(auth.uid()) AND public.has_role(auth.uid(), 'admin')));
