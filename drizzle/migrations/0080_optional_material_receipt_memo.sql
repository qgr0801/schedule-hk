ALTER TABLE public.material_receipts
  DROP CONSTRAINT material_receipts_memo_check,
  ADD CONSTRAINT material_receipts_memo_check CHECK (char_length(btrim(memo)) <= 4000);
