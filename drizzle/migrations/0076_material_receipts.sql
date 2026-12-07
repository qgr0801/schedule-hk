CREATE TABLE public.material_suppliers (
  slot integer PRIMARY KEY CHECK (slot BETWEEN 1 AND 10),
  name text NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80)
);
CREATE UNIQUE INDEX material_suppliers_unique_name ON public.material_suppliers (lower(name));

CREATE TABLE public.material_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  received_on date NOT NULL,
  supplier_slot integer NOT NULL REFERENCES public.material_suppliers(slot),
  supplier_name text NOT NULL,
  memo text NOT NULL CHECK (char_length(btrim(memo)) BETWEEN 1 AND 4000),
  amount bigint NOT NULL CHECK (amount BETWEEN 0 AND 999999999999),
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX material_receipts_by_day ON public.material_receipts (received_on, id);
ALTER TABLE public.material_suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.material_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.material_suppliers, public.material_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.material_suppliers TO authenticated;
GRANT SELECT, INSERT ON public.material_receipts TO authenticated;

CREATE POLICY material_suppliers_admin ON public.material_suppliers FOR ALL TO authenticated
  USING ((SELECT public.is_active_staff(auth.uid()) AND public.has_role(auth.uid(), 'admin')))
  WITH CHECK ((SELECT public.is_active_staff(auth.uid()) AND public.has_role(auth.uid(), 'admin')));
CREATE POLICY material_receipts_admin_read ON public.material_receipts FOR SELECT TO authenticated
  USING ((SELECT public.is_active_staff(auth.uid()) AND public.has_role(auth.uid(), 'admin')));
CREATE POLICY material_receipts_admin_insert ON public.material_receipts FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.is_active_staff(auth.uid()) AND public.has_role(auth.uid(), 'admin'))
    AND created_by = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.material_suppliers s WHERE s.slot = supplier_slot AND s.name = supplier_name)
  );
