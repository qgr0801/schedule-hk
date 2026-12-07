import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { dbErrorMessage } from "@/lib/app";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const slots = Array.from({ length: 10 }, (_, index) => index + 1);
const suppliersKey = ["material-suppliers"];
const receiptsKey = ["material-receipts"];
const money = new Intl.NumberFormat("ko-KR");
type Receipt = Database["public"]["Tables"]["material_receipts"]["Row"];

function todayInSeoul() {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

function thisMonth() {
  const to = todayInSeoul();
  return { from: to.slice(0, 8) + "01", to };
}

export function MaterialReceipts() {
  const client = useQueryClient();
  const [date, setDate] = useState(todayInSeoul);
  const [period, setPeriod] = useState(thisMonth);
  const [draftPeriod, setDraftPeriod] = useState(period);
  const validPeriod = !!draftPeriod.from && !!draftPeriod.to && draftPeriod.from <= draftPeriod.to;
  const [slot, setSlot] = useState<number>();
  const [memo, setMemo] = useState("");
  const [amount, setAmount] = useState("");
  const [editingSlot, setEditingSlot] = useState(1);
  const [supplierName, setSupplierName] = useState("");
  const [saving, setSaving] = useState(false);
  const suppliers = useQuery({
    queryKey: suppliersKey,
    queryFn: async () => {
      const { data, error } = await supabase.from("material_suppliers").select("*").order("slot");
      if (error) throw error;
      return data;
    },
  });
  const receipts = useQuery({
    queryKey: [...receiptsKey, period],
    queryFn: async () => {
      const rows: Receipt[] = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase.from("material_receipts").select("*")
          .gte("received_on", period.from).lte("received_on", period.to)
          .order("received_on", { ascending: false }).order("id").range(offset, offset + 499);
        if (error) throw error;
        rows.push(...data);
        if (data.length < 500) return rows;
      }
    },
  });
  const supplier = suppliers.data?.find(item => item.slot === slot);
  const validAmount = /^\d{1,12}$/.test(amount);
  const total = receipts.data?.reduce((sum, row) => sum + Number(row.amount), 0);

  async function saveSupplier(event: FormEvent) {
    event.preventDefault();
    if (saving || !supplierName.trim()) return;
    setSaving(true);
    try {
      const { error } = await supabase.from("material_suppliers").upsert({
        slot: editingSlot, name: supplierName.trim(),
      });
      if (error) throw error;
      await client.invalidateQueries({ queryKey: suppliersKey });
      toast.success("업체명을 저장했습니다.");
    } catch (error) {
      toast.error(dbErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function saveReceipt(event: FormEvent) {
    event.preventDefault();
    if (saving || !date || !supplier || !memo.trim() || !validAmount) return;
    setSaving(true);
    try {
      const { error } = await supabase.from("material_receipts").insert({
        received_on: date, supplier_slot: supplier.slot, supplier_name: supplier.name,
        memo: memo.trim(), amount: Number(amount),
      });
      if (error) throw error;
      setMemo("");
      setAmount("");
      await client.invalidateQueries({ queryKey: receiptsKey });
      toast.success("입고를 기록했습니다.");
    } catch (error) {
      toast.error(dbErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return <section className="space-y-4">
    <h2 className="text-xl font-semibold">재료비 · 제품 입고</h2>
    <details className="rounded-lg border p-3" onToggle={event => {
      if (event.currentTarget.open) setSupplierName(suppliers.data?.find(item => item.slot === editingSlot)?.name ?? "");
    }}>
      <summary className="cursor-pointer font-medium">업체 설정 ({suppliers.data?.length ?? 0}/10)</summary>
      <form onSubmit={saveSupplier} className="mt-3 flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">업체 자리
          <select className="h-10 rounded-md border bg-background px-2" value={editingSlot} onChange={event => {
            const next = Number(event.target.value);
            setEditingSlot(next);
            setSupplierName(suppliers.data?.find(item => item.slot === next)?.name ?? "");
          }}>
            {slots.map(number => <option key={number} value={number}>
              {number} · {suppliers.data?.find(item => item.slot === number)?.name ?? "미설정"}
            </option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">업체명
          <Input required maxLength={80} value={supplierName} onChange={event => setSupplierName(event.target.value)} />
        </label>
        <Button disabled={saving || !supplierName.trim()}>업체명 저장</Button>
      </form>
    </details>
    {suppliers.isError && <p role="alert">업체를 불러오지 못했습니다.</p>}
    <form onSubmit={saveReceipt} className="space-y-3 rounded-lg border p-3">
      <label className="grid w-fit gap-1 text-sm">입고일
        <Input type="date" required value={date} onChange={event => setDate(event.target.value)} />
      </label>
      <fieldset className="space-y-2" disabled={saving}>
        <legend className="text-sm font-medium">업체 선택</legend>
        <div className="flex flex-wrap gap-2">
          {suppliers.data?.map(item => <Button key={item.slot} type="button" size="sm"
            variant={slot === item.slot ? "default" : "outline"} aria-pressed={slot === item.slot}
            onClick={() => setSlot(item.slot)}>{item.name}</Button>)}
        </div>
        {suppliers.data?.length === 0 && <p className="text-sm">업체 설정에서 업체명을 먼저 등록해 주세요.</p>}
      </fieldset>
      <label className="grid gap-1 text-sm">입고 제품 메모
        <Textarea required maxLength={4000} value={memo} onChange={event => setMemo(event.target.value)}
          placeholder="제품명과 수량을 적어 주세요." />
      </label>
      <label className="grid w-fit gap-1 text-sm">입고 금액(원)
        <Input required inputMode="numeric" value={amount ? money.format(Number(amount)) : ""}
          onChange={event => {
            const next = event.target.value.replace(/,/g, "");
            if (/^\d{0,12}$/.test(next)) setAmount(next);
          }} />
      </label>
      <Button disabled={saving || !date || !supplier || !memo.trim() || !validAmount}>입고 기록 저장</Button>
    </form>
    <form className="flex flex-wrap items-end gap-2 rounded-lg border p-3" onSubmit={event => {
      event.preventDefault();
      if (validPeriod) setPeriod(draftPeriod);
    }}>
      <label className="grid min-w-0 gap-1 text-sm">조회 시작일
        <Input type="date" required max={draftPeriod.to || undefined} value={draftPeriod.from}
          onChange={event => setDraftPeriod({ ...draftPeriod, from: event.target.value })} />
      </label>
      <label className="grid min-w-0 gap-1 text-sm">조회 종료일
        <Input type="date" required min={draftPeriod.from || undefined} value={draftPeriod.to}
          onChange={event => setDraftPeriod({ ...draftPeriod, to: event.target.value })} />
      </label>
      <Button disabled={!validPeriod}>기간 조회</Button>
      <Button type="button" variant="outline" onClick={() => {
        const currentMonth = thisMonth();
        setDraftPeriod(currentMonth);
        setPeriod(currentMonth);
      }}>이번달</Button>
    </form>
    {receipts.isPending && <p role="status">입고 내역을 불러오는 중입니다.</p>}
    {receipts.isError && <p role="alert">입고 내역을 불러오지 못했습니다.</p>}
    {total !== undefined && <div className="space-y-2">
      <p className="text-sm text-muted-foreground">{period.from} ~ {period.to} · 입고일 기준</p>
      <p className="font-semibold">총 재료비 {money.format(total)}원</p>
      {receipts.data?.length === 0 ? <p className="text-sm">조회 기간에 입고 기록이 없습니다.</p> :
        <div className="overflow-x-auto"><table className="w-full min-w-[360px] text-sm">
          <thead className="bg-muted"><tr><th scope="col" className="p-2 text-left">입고일</th><th scope="col" className="p-2 text-left">업체</th>
            <th scope="col" className="p-2 text-left">입고 제품 메모</th>
            <th scope="col" className="p-2 text-right">입고 금액(원)</th></tr></thead>
          <tbody>{receipts.data?.map(row => <tr key={row.id} className="border-b align-top">
            <td className="whitespace-nowrap p-2">{row.received_on}</td>
            <td className="p-2">{row.supplier_name}</td>
            <td className="whitespace-pre-wrap break-words p-2">{row.memo}</td>
            <td className="whitespace-nowrap p-2 text-right tabular-nums">{money.format(row.amount)}</td>
          </tr>)}</tbody>
        </table></div>}
    </div>}
  </section>;
}
