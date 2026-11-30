import { CustomerIdentityFields, SameNameCustomerList,normalizedCustomerName,registerCheckedCustomer } from "@/components/CustomerIdentityFields";
import { BookingRouteField } from "@/components/BookingRoutes";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, Panel } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { CategoryBadge } from "@/components/ReservationCard";
import { bookingSettingsQuery, dbErrorMessage, meQuery, profilesQuery, PUBLIC_SERVICES, sectionsQuery, SERVICES, STATUS_LABEL, toLocalInput, type Reservation } from "@/lib/app";
import { format } from "date-fns";
import type { Json } from "@/integrations/supabase/types";
import { addPaymentDescription, setPaymentDescription, type DirectPaymentKind } from "@/lib/payment-description";
import { saleValidation } from "@/lib/reservation-sales";
import { PaymentFields } from "@/components/PaymentFields";
import { blankPayment, hasPayment, paymentDraft, type PaymentDraft } from "@/lib/payments";
import { AlertTriangle } from "lucide-react";
import { categoriesQuery, customersQuery, maskPhone, useCardLookups } from "@/lib/display";

export const Route = createFileRoute("/_authenticated/reservations/new")({
  validateSearch: z.object({
    id: z.string().optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    start: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    section: z.coerce.number().int().min(1).max(10).optional(),
  }),
  head: () => ({ meta: [{ title: "예약 등록 | Schedule HK" }] }),
  component: ReservationForm,
});

const schema = z.object({
  customer_name: z.string().trim().min(1, "고객명을 입력해 주세요").max(50),
  customer_phone: z.string().trim().max(20).optional(),
  service: z.string().min(1, "시술을 선택해 주세요"),
  memo: z.string().max(500).optional(),
});

function ReservationForm() {
  return <ReservationEditor search={Route.useSearch()} />;
}

export type ReservationSearch = ReturnType<typeof Route.useSearch>;

export function ReservationEditor({ search: initialSearch, onSaved, onClose, showPayment, paymentStatus }: { search: ReservationSearch; onSaved?: () => void; onClose?: () => void; showPayment?: boolean; paymentStatus?: Reservation["status"] }) {
  const { id, date: qDate, start: qStart, section: qSection } = initialSearch;
  const { data: allSections } = useQuery(sectionsQuery);
  const sections = (allSections ?? []).filter((s) => s.active);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: me } = useQuery(meQuery);
  const { data: profiles } = useQuery(profilesQuery);
  const { data: categories } = useQuery(categoriesQuery);
  const { data: customers } = useQuery(customersQuery);
  const L = useCardLookups();
  const { data: settings } = useQuery(bookingSettingsQuery);
  const services = settings?.services ?? SERVICES;
  const publicServices = settings?.public_services ?? PUBLIC_SERVICES;
  const [birthDate,setBirthDate]=useState("");
  const [gender,setGender]=useState("");
  const [duplicate,setDuplicate]=useState("");
  const [confirmedKey,setConfirmedKey]=useState("");
  const [duplicateKey,setDuplicateKey]=useState("");
  const [blockedKey,setBlockedKey]=useState("");
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string>("");
  const [tags, setTags] = useState<string[]>([]);
  const [staffId, setStaffId] = useState<string>("");
  const [search, setSearch] = useState("");
  const [publicService, setPublicService] = useState("");
  const [f, setF] = useState({ customer_name: "", customer_phone: "", service: "", section: qSection ? String(qSection) : "", memo: "", date: qDate ?? "", start: qStart ?? "10:00", minutes: 60 });
  const [busy, setBusy] = useState(false);
  const [reservationKey] = useState(() => id ?? crypto.randomUUID());
  const [serviceDetail, setServiceDetail] = useState("");
  const [directInput, setDirectInput] = useState<string | null>(null);
  const [bookingRouteId, setBookingRouteId] = useState("");
  const [detailKind, setDetailKind] = useState<DirectPaymentKind>("service");
  const [paymentOverride, setPaymentOverride] = useState<PaymentDraft | null>(null);
  const canBill = me?.role === "admin" || me?.role === "internal";
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [sessionDraft, setSessionDraft] = useState<{ customer: string | null; remaining: number; total: number | null } | null>(null);
  const beforeSession = new Date(`${f.date}T${f.start}`);
  const sessionQuery = useQuery({
    queryKey: ["management-sessions", customerId, f.date, f.start, id],
    enabled: canBill && !!customerId && Number.isFinite(beforeSession.getTime()),
    queryFn: async () => {
      const { data: plan, error } = await supabase.from("customer_management_sessions")
        .select("total, starts_on").eq("customer_id", customerId!).maybeSingle();
      if (error) throw error;
      if (!plan) return null;
      const { data: used, error: countError } = await supabase.rpc("management_sessions_used", {
        _customer: customerId!, _before: beforeSession.toISOString(), ...(id ? { _exclude: id } : {}),
      });
      if (countError) throw countError;
      return { ...plan, used };
    },
  });
  const draft = sessionDraft?.customer === customerId ? sessionDraft : null;
  const sessionTotal = draft?.total ?? sessionQuery.data?.total;
  const sessionRemaining = draft?.remaining ?? Math.max(0, (sessionTotal ?? 0) - (sessionQuery.data?.used ?? 0));
  const paymentQuery = useQuery({
    queryKey: ["reservation-payment", id],
    enabled: !!id && canBill,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const { data, error } = await supabase.from("customer_payments").select("*").eq("reservation_id", id!).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const paymentSection = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (showPayment && canBill) paymentSection.current?.scrollIntoView({ block: "start" });
  }, [showPayment, canBill, paymentQuery.isPending]);
  const payment = paymentOverride ?? (paymentQuery.data ? paymentDraft(paymentQuery.data) : blankPayment(f.date || undefined));
  const directActionsDisabled = busy || (!!id && (paymentQuery.isPending || !!paymentQuery.error));
  const descriptionFor = (kind: string) => payment.rows.find(row => row.kind === kind)?.description ?? "";
  const legacyKind = serviceDetail && !descriptionFor("service").split(" / ").includes(serviceDetail) && (["care", "art"] as const).find(kind => descriptionFor(kind).split(" / ").includes(serviceDetail));
  const selectedDescription = descriptionFor(detailKind) || (detailKind === "service" && !legacyKind ? serviceDetail : "");

  function changePayment(next: PaymentDraft) {
    const changedKind = legacyKind || "service";
    const nextDescription = next.rows.find(row => row.kind === changedKind)?.description ?? "";
    if (descriptionFor(changedKind) !== nextDescription) {
      setServiceDetail(changedKind === "service" ? nextDescription : "");
    }
    setPaymentOverride(next);
  }

  function applyDirectEntry(action: "add" | "edit" | "delete") {
    if (!canBill || directActionsDisabled) return;
    const text = (directInput ?? selectedDescription).trim();
    if (action !== "delete" && !text) {
      toast.error("직접 입력 내용을 먼저 작성해 주세요.");
      return;
    }
    try {
      const next = action === "add"
        ? addPaymentDescription(setPaymentDescription(payment, detailKind, selectedDescription), detailKind, text)
        : setPaymentDescription(payment, detailKind, action === "delete" ? "" : text);
      changePayment(next);
      if (action === "delete" && detailKind === "service" && !legacyKind) setServiceDetail("");
      setDirectInput(null);
      toast.success("계산내역에 반영했습니다. 예약 저장 시 함께 저장됩니다.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "내용을 확인해 주세요."); }
  }
  const [creatorId, setCreatorId] = useState<string | null>(null);
  const [newCustomerNo, setNewCustomerNo] = useState<number | null>(null);

  useEffect(() => {
    if (!id) {
      setF((p) => ({ ...p, date: p.date || toLocalInput(new Date().toISOString()).slice(0, 10) }));
      return;
    }
    supabase.from("reservations").select("*").eq("id", id).maybeSingle().then(({ data }) => {
      if (!data) { toast.error("예약을 찾을 수 없거나 열람 권한이 없습니다."); return; }
      setCustomerId(data.customer_id);
      setServiceDetail(data.service_detail);
      setStaffId(data.staff_id ?? data.created_by);
      setCreatorId(data.created_by);
      setPublicService(data.public_service);
      setBookingRouteId(data.booking_route_id ?? "");
      const s = toLocalInput(data.start_at);
      setF({
        customer_name: data.customer_name, customer_phone: data.customer_phone ?? "", service: data.service,
        section: data.section ? String(data.section) : "", memo: data.memo ?? "", date: s.slice(0, 10), start: s.slice(11, 16),
        minutes: Math.round((+new Date(data.end_at) - +new Date(data.start_at)) / 60000),
      });
    });
  }, [id]);

  // Default the treatment staff to me, and the category to the first one (신규 고객)
  useEffect(() => { if (!id && me && !staffId) setStaffId(me.id); }, [id, me, staffId]);
  useEffect(() => { if (!categoryId && !customerId && categories?.[0]) setCategoryId(categories[0].id); }, [categories, categoryId, customerId]);
  // When a linked customer is known, load its category and tags
  useEffect(() => {
    const c = customers?.find((x) => x.id === customerId);
    if (!c) return;
    setBirthDate(c.birth_date??"");
    setGender(c.gender??"");
    setCategoryId(c.category_id ?? "");
    setTags(c.customer_category_tags.map((t) => t.category_id));
  }, [customerId, customers]);

  const serviceValue = id || services.includes(f.service) ? f.service : (services[0] ?? "");
  const publicServiceValue = id || publicServices.includes(publicService) ? publicService : (publicServices[0] ?? "");
  const selected = customers?.find((x) => x.id === customerId);
  const canEditCustomer = !customerId || me?.role === "admin" || me?.role === "internal" || selected?.created_by === me?.id;
  const enteredName = normalizedCustomerName(f.customer_name);
  const replacementCustomers = selected && enteredName && enteredName !== normalizedCustomerName(selected.name)
    ? (customers ?? []).filter(customer => customer.id !== selected.id && normalizedCustomerName(customer.name) === enteredName)
    : [];
  const identityKey=JSON.stringify([f.customer_name,f.customer_phone,birthDate,gender]);
  const sameName = !customerId && !!enteredName && !!customers?.some(customer=>normalizedCustomerName(customer.name)===enteredName);
  const needsConfirmation = !customerId && blockedKey!==identityKey && (sameName||duplicateKey===identityKey);
  const confirmationReady = !!gender && f.customer_phone.replace(/\D/g, "").length>=7;
  const matches = search.trim()
    ? (customers ?? []).filter((c) => c.name.toLowerCase().includes(search.trim().toLowerCase()) || (c.phone ?? "").replace(/\D/g, "").includes(search.replace(/\D/g, "") || "\u0000") || String(c.customer_no) === search.trim().replace(/^No\.?\s*/i, "")).slice(0, 6)
    : [];

  // Live overlap warning against every staff's reservation blocks (server re-checks on save)
  const startDate = f.date && f.start ? new Date(`${f.date}T${f.start}`) : null;
  const overlap = useQuery({
    queryKey: ["overlap", f.date, f.start, f.minutes, staffId, f.section, id ?? null],
    enabled: !!startDate && !Number.isNaN(startDate.getTime()) && !!staffId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("find_overlaps", {
        _start: startDate!.toISOString(),
        _end: new Date(startDate!.getTime() + f.minutes * 60000).toISOString(),
        _staff: staffId,
        _section: f.section ? Number(f.section) : (null as unknown as number),
        _exclude: (id ?? null) as unknown as string,
      });
      if (error) throw error;
      return data;
    },
  });
  const sectionLabel = (n: string) => allSections?.find((s) => String(s.position) === n)?.name ?? "";

  function pickCustomer(cid: string) {
    const c = customers?.find((x) => x.id === cid);
    if (!c) return;
    setDuplicate("");setDuplicateKey("");setConfirmedKey("");
    setCustomerId(c.id);
    setF((p) => ({ ...p, customer_name: c.name, customer_phone: c.phone ?? "" }));
    setSearch("");
  }

  async function saveCustomer(name: string, phone: string | null): Promise<string | null> {
    const tagIds = tags.filter((t) => t !== categoryId);
    let cid = customerId;
    if (!cid) {
      const {data,error}=await registerCheckedCustomer({name,phone,birthDate,gender,categoryId,confirmed:confirmedKey===identityKey});
      if(error){
        if(error.code==="P4701"||error.code==="P4702"){setDuplicate(error.message);setDuplicateKey(error.code==="P4702"?identityKey:"");setBlockedKey(error.code==="P4701"?identityKey:"");setConfirmedKey("");}
        else toast.error(dbErrorMessage(error));
        return null;
      }
      cid = data.id;
      setCustomerId(cid);
      setSessionDraft(current => current?.customer === null ? { ...current, customer: cid } : current);
      setNewCustomerNo(data.customer_no);
      toast.info(`새 고객번호 No.${data.customer_no}가 부여되었습니다.`);
    } else if (canEditCustomer) {
      const { data, error } = await supabase.from("customers").update({
        category_id: categoryId || null,
        ...(selected ? { birth_date: birthDate || null, gender: gender || null } : {}),
      }).eq("id", cid).select("id").maybeSingle();
      if (error) { toast.error(dbErrorMessage(error)); return null; }
      if (!data) { toast.error("연결된 고객정보를 수정할 수 없습니다."); return null; }
      const {error:tagError}=await supabase.from("customer_category_tags").delete().eq("customer_id",cid);
      if(tagError){toast.error(dbErrorMessage(tagError));return null;}
    } else {
      return cid;
    }
    if (tagIds.length) {
      const { error } = await supabase.from("customer_category_tags").insert(tagIds.map((t) => ({ customer_id: cid!, category_id: t })));
      if (error) { toast.error(dbErrorMessage(error)); return null; }
    }
    return cid;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (canBill && draft && draft.total === null) {
      toast.error("총 관리 횟수를 선택해 주세요.");
      return;
    }
    if (busy || !me || (!customerId && blockedKey===identityKey) || (needsConfirmation&&(!confirmationReady||confirmedKey!==identityKey))) return;
    if (replacementCustomers.length) {
      toast.error("입력한 이름의 기존 고객이 있습니다. 맞는 고객번호를 선택해 주세요.");
      return;
    }
    const salesError = canBill ? saleValidation(payment.sales) : null;
    if (salesError) { toast.error(salesError); return; }
    if (canBill && id && (paymentQuery.isPending || paymentQuery.error)) { toast.error("계산 내역을 불러온 뒤 저장해 주세요."); return; }
    if (canBill && directInput !== null && directInput.trim() !== selectedDescription.trim()) {
      toast.error("직접 입력 내용을 등록·수정하거나 삭제한 뒤 예약을 저장해 주세요.");
      return;
    }
    const parsed = schema.safeParse({ ...f, service: serviceValue });
    if (!parsed.success) { toast.error(parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요"); return; }
    const start = new Date(`${f.date}T${f.start}`);
    const end = new Date(start.getTime() + f.minutes * 60000);
    const secNo = f.section ? Number(f.section) : null;
    const secName = allSections?.find((s) => s.position === secNo)?.name ?? null;
    const payload = { ...parsed.data, customer_phone: parsed.data.customer_phone || null, section: secNo, room: secName, memo: parsed.data.memo || null, start_at: start.toISOString(), end_at: end.toISOString() };
    setBusy(true);
    const cid = await saveCustomer(parsed.data.customer_name, parsed.data.customer_phone || null);
    if (!cid) { setBusy(false); return; }
    if (canBill && draft && draft.total !== null) {
      const { error: sessionError } = await supabase.from("customer_management_sessions").upsert({
        customer_id: cid, total: draft.total, starts_on: f.date, starts_at: start.toISOString(),
        initial_used: draft.total - draft.remaining,
      });
      if (sessionError) { setBusy(false); toast.error(dbErrorMessage(sessionError)); return; }
    }
    Object.assign(payload, { customer_id: cid, staff_id: staffId || null, public_service: publicServiceValue, service_detail: serviceDetail.trim(), ...(canBill ? { booking_route_id: bookingRouteId || null } : {}) });
    const { error } = canBill
      ? await supabase.rpc("save_reservation_payment", { _id: reservationKey, _reservation: payload as unknown as Json, _payment: hasPayment(payment) ? payment as unknown as Json : null })
      : id
        ? await supabase.from("reservations").update(payload).eq("id", id)
        : await supabase.from("reservations").insert(payload);
    if (error) { setBusy(false); toast.error(dbErrorMessage(error)); return; }
    if (id && showPayment && paymentStatus && paymentStatus !== "paid") {
      const { data: marked, error: markError } = await supabase.from("reservations")
        .update({ status: "paid" }).eq("id", id).eq("status", paymentStatus).select("id");
      if (markError || !marked?.length) toast.error("계산 내역은 저장됐지만 예약 상태를 계산 완료로 바꾸지 못했습니다.");
    }
    const name = parsed.data.customer_name;
    const phone = parsed.data.customer_phone || null;
    if (customerId && canEditCustomer && selected && (name !== selected.name || phone !== selected.phone)) {
      const {data:updated,error:customerError}=await supabase.from("customers")
        .update({name,phone}).eq("id",cid).select("id").maybeSingle();
      if(customerError||!updated){
        setBusy(false);
        await qc.invalidateQueries();
        toast.error("예약은 저장됐지만 고객정보는 반영되지 않았습니다. 고객정보 화면에서 확인해 주세요.");
        if(onSaved) onSaved();
        else if(id) await navigate({to:"/calendar",search:{today:Date.now()}});
        else await navigate({to:"/my-reservations"});
        return;
      }
    }
    setBusy(false);
    toast.success(id ? "예약이 수정되었습니다." : "예약이 등록되었습니다.");
    await qc.invalidateQueries();
    if(onSaved) onSaved();
    else if(id) await navigate({to:"/calendar",search:{today:Date.now()}});
    else await navigate({to:"/my-reservations"});
  }

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setF({ ...f, [k]: k === "minutes" ? Number(e.target.value) : e.target.value });

  return (
    <div className="min-w-0 max-w-2xl">
      {!onSaved && <PageHeader title={id ? "예약 수정" : "예약 등록"} desc="같은 시간에 같은 담당자와 시술실로 여러 예약을 등록할 수 있습니다. 가상 데이터만 사용하세요." />}
      <Panel>
        <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label>기존 고객 검색</Label>
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="이름, 고객번호, 전화번호로 검색" />
            {matches.length > 0 && (
              <ul className="divide-y rounded-md border bg-background">
                {matches.map((c) => {
                  const cat = L.category(c.category_id);
                  return (
                    <li key={c.id}>
                      <button type="button" onClick={() => pickCustomer(c.id)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent">
                        <span className="text-xs text-muted-foreground">No.{c.customer_no}</span> <b>{c.name}</b> <span className="text-xs text-muted-foreground">{maskPhone(c.phone)}</span>
                        {cat && <span className="ml-auto"><CategoryBadge cat={cat} small /></span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {selected ? (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                연결된 고객: <b className="text-foreground">{selected.name}</b>
                <button type="button" className="text-primary underline" onClick={() => { setCustomerId(null); setTags([]); setBirthDate("");setGender("");setDuplicate("");setDuplicateKey("");setConfirmedKey(""); }}>신규 고객으로 등록</button>
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">검색 결과에서 고르지 않으면 아래 정보로 새 고객이 등록됩니다.</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3 rounded-lg bg-muted p-3 text-sm sm:col-span-2">
            <div>
              <div className="text-xs text-muted-foreground">등록자 (자동)</div>
              <div className="font-semibold">{(creatorId ? profiles?.find((p) => p.id === creatorId)?.full_name : me?.name) ?? "-"}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">고객번호 (자동)</div>
              <div className="font-semibold">
                {selected ? `No.${selected.customer_no}` : newCustomerNo ? `No.${newCustomerNo}` : "저장 시 자동 부여"}
              </div>
            </div>
          </div>
          <div className="space-y-2"><Label>고객명 *</Label><Input value={f.customer_name} onChange={set("customer_name")} placeholder="예: 김가상" /></div>
          <div className="space-y-2"><Label>연락처</Label><Input value={f.customer_phone} onChange={set("customer_phone")} placeholder="010-0000-0000" /></div>
          {replacementCustomers.length>0&&<div className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 sm:col-span-2">
            <p>입력한 이름의 기존 고객이 있습니다. 맞는 고객번호를 선택한 뒤 수정 저장하면 예약과 연결된 계산 내역이 함께 이동합니다.</p>
            <div className="flex flex-wrap gap-2">{replacementCustomers.map(customer=><Button key={customer.id} type="button" variant="outline" size="sm" disabled={busy} onClick={()=>pickCustomer(customer.id)}>
              No.{customer.customer_no} {customer.name}{customer.phone ? ` · ${maskPhone(customer.phone)}` : ""}
            </Button>)}</div>
          </div>}
          {selected&&canEditCustomer&&<p className="text-xs text-muted-foreground sm:col-span-2">수정 저장하면 입력한 고객명과 연락처가 연결된 고객정보에도 반영됩니다. 다른 고객의 예약이라면 기존 고객 검색에서 해당 고객을 선택해 주세요.</p>}
          <CustomerIdentityFields birthDate={birthDate} gender={gender} onBirthDate={setBirthDate} onGender={setGender} disabled={!canEditCustomer}/>
          {!customerId&&(sameName||duplicateKey===identityKey||blockedKey===identityKey)&&<div role="alert" className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 sm:col-span-2">
            <p>{blockedKey===identityKey?duplicate:"같은 이름의 고객이 있습니다. 등록된 정보를 비교해 다른 사람인지 확인해 주세요. 생년월일은 아는 경우에만 입력하세요."}</p>
            <SameNameCustomerList customers={customers} name={f.customer_name}/>
            {needsConfirmation&&!confirmationReady&&<p>확인하려면 성별을 선택하고 연락처를 입력해 주세요.</p>}
            {needsConfirmation&&<label className="flex min-h-11 cursor-pointer items-center gap-2 py-2"><Checkbox disabled={!confirmationReady} checked={confirmedKey===identityKey} onCheckedChange={value=>setConfirmedKey(value===true?identityKey:"")}/>기존 고객과 비교했고, 다른 사람임을 확인했습니다.</label>}
          </div>}
          <div className="space-y-2">
            <Label>고객 구분 (기본)</Label>
            <select value={categoryId} disabled={!canEditCustomer} onChange={(e) => setCategoryId(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
              <option value="">선택 안 함</option>
              {categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="space-y-2">
            <Label>담당자</Label>
            <select value={staffId} onChange={(e) => setStaffId(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
              {profiles?.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
            </select>
          </div>
          {canBill && <BookingRouteField value={bookingRouteId} onChange={setBookingRouteId} disabled={busy} />}
          {canBill && <div className="space-y-2">
            <Label>관리 횟수</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" aria-expanded={sessionsOpen}
                disabled={busy || (!!customerId && (sessionQuery.isPending || sessionQuery.isError))}
                onClick={() => setSessionsOpen(!sessionsOpen)}>횟수</Button>
              {sessionTotal && <span className="text-sm">총 횟수-남은 횟수 <strong>{sessionRemaining === 0 ? "SV" : `${sessionTotal}-${sessionRemaining}`}</strong></span>}
              {sessionQuery.isError && <span role="alert" className="text-sm">횟수를 불러오지 못했습니다.</span>}
            </div>
            {sessionsOpen && <>
              <div className="grid grid-cols-2 gap-2">
              <select aria-label="총 관리 횟수" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={sessionTotal ?? ""} disabled={busy || (!!customerId && (sessionQuery.isPending || sessionQuery.isError))}
                onChange={e => {
                  const total = Number(e.target.value);
                  setSessionDraft({ customer: customerId, total, remaining: Math.min(total, draft?.remaining ?? (sessionTotal ? sessionRemaining : total)) });
                }}>
                <option value="" disabled>총 횟수 선택</option>
                {Array.from({ length: 30 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}회</option>)}
              </select>
                <select aria-label="남은 관리 횟수" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={draft || sessionTotal ? sessionRemaining : ""}
                  disabled={busy || (!!customerId && (sessionQuery.isPending || sessionQuery.isError))}
                  onChange={e => setSessionDraft({ customer: customerId, total: sessionTotal ?? null, remaining: Number(e.target.value) })}>
                  <option value="" disabled>잔여 횟수 선택</option>
                  {Array.from({ length: (sessionTotal ?? 30) + 1 }, (_, index) => {
                    const remaining = (sessionTotal ?? 30) - index;
                    return <option key={remaining} value={remaining}>{remaining === 0 ? "SV" : `-${remaining}`}</option>;
                  })}
                </select>
              </div>
              <p className="text-xs text-muted-foreground">예약을 저장하면 이 예약 직전의 잔여 횟수로 적용됩니다. 완료된 예약은 회당 1회 차감되며, 서비스(SV)는 차감되지 않습니다.</p>
            </>}
          </div>}
          <div className="space-y-2 sm:col-span-2">
            <Label>보조 태그</Label>
            <div className="flex flex-wrap gap-x-4 gap-y-2 rounded-lg bg-muted p-3">
              {categories?.filter((c) => c.id !== categoryId).map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-sm">
                  <Checkbox disabled={!canEditCustomer} checked={tags.includes(c.id)} onCheckedChange={(v) => setTags(v ? [...tags, c.id] : tags.filter((t) => t !== c.id))} />
                  <CategoryBadge cat={c} small />
                </label>
              ))}
            </div>
            {!canEditCustomer && <p className="text-xs text-muted-foreground">다른 직원이 등록한 고객의 구분은 등록자나 관리자만 바꿀 수 있습니다.</p>}
          </div>
          <div className="space-y-2">
            <Label>시술 *</Label>
            <select value={serviceValue} onChange={set("service")} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
              {services.map((s) => <option key={s}>{s}</option>)}
              {id && serviceValue && !services.includes(serviceValue) && <option>{serviceValue}</option>}
            </select>
          </div>
          <div className="space-y-2"><Label htmlFor="direct-service-entry">시술명 직접 입력</Label>
            <div className="flex flex-wrap items-center gap-2"><Input id="direct-service-entry" className="min-w-[120px] flex-1" aria-label="시술명 직접 입력" maxLength={canBill ? 300 : 200} disabled={canBill && directActionsDisabled} value={canBill ? directInput ?? selectedDescription : serviceDetail} onChange={(e) => canBill ? setDirectInput(e.target.value) : setServiceDetail(e.target.value)} />
              {canBill && <div className="flex flex-wrap gap-1">
                <Button type="button" size="sm" variant={detailKind === "service" ? "default" : "outline"} aria-pressed={detailKind === "service"} disabled={busy} onClick={() => setDetailKind("service")}>시술</Button>
                <Button type="button" size="sm" variant={detailKind === "care" ? "default" : "outline"} aria-pressed={detailKind === "care"} disabled={busy} onClick={() => setDetailKind("care")}>관리</Button>
                <Button type="button" size="sm" variant={detailKind === "art" ? "default" : "outline"} aria-pressed={detailKind === "art"} disabled={busy} onClick={() => setDetailKind("art")}>아트</Button>
                <Button type="button" size="sm" disabled={directActionsDisabled} onClick={() => applyDirectEntry("add")}>등록</Button>
                <Button type="button" size="sm" variant="outline" disabled={directActionsDisabled || !selectedDescription.trim()} onClick={() => applyDirectEntry("edit")}>수정</Button>
                <Button type="button" size="sm" variant="outline" disabled={directActionsDisabled || !selectedDescription.trim()} onClick={() => applyDirectEntry("delete")}>삭제</Button>
              </div>}
            </div>
            {canBill && <p className="text-xs text-muted-foreground">등록은 내용을 추가하고, 수정·삭제는 선택한 항목의 내용을 바꿉니다. 변경사항은 예약을 저장하면 반영됩니다.</p>}
          </div>
          <div className="space-y-2">
            <Label>섹션 (공간)</Label>
            <select value={f.section} onChange={set("section")} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
              <option value="">미지정</option>
              {sections.map((s) => <option key={s.position} value={String(s.position)}>{s.name}</option>)}
              {f.section && !sections.some((s) => String(s.position) === f.section) && (
                <option value={f.section}>{allSections?.find((s) => String(s.position) === f.section)?.name ?? "숨겨진 섹션"} (숨김)</option>
              )}
            </select>
          </div>
          <div className="space-y-2">
            <Label>캘린더 공개용 시술명</Label>
            <select value={publicServiceValue} onChange={(e) => setPublicService(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
              {publicServices.map((s) => <option key={s}>{s}</option>)}
              {id && publicServiceValue && !publicServices.includes(publicServiceValue) && <option>{publicServiceValue}</option>}
            </select>
            <p className="text-xs text-muted-foreground">다른 직원의 캘린더에는 상세 시술명 대신 이 이름이 보입니다.</p>
          </div>
          <div className="space-y-2"><Label>날짜 *</Label><Input type="date" required value={f.date} onChange={set("date")} /></div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-2"><Label>시작 *</Label><Input type="time" step={600} required value={f.start} onChange={set("start")} /></div>
            <div className="space-y-2">
              <Label>소요</Label>
              <select value={f.minutes} onChange={set("minutes")} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
                {[30, 60, 90, 120, 180].map((m) => <option key={m} value={m}>{m}분</option>)}
              </select>
            </div>
          </div>
          {!!overlap.data?.length && (
            <div role="alert" className="space-y-1 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm sm:col-span-2">
              <div className="flex items-center gap-2 font-semibold text-destructive"><AlertTriangle className="h-4 w-4" /> 재사용할 수 없는 취소 예약 시간대입니다</div>
              {overlap.data.map((o, k) => (
                <div key={k} className="text-xs">
                  {format(new Date(o.start_at), "HH:mm")}~{format(new Date(o.end_at), "HH:mm")} · {o.public_service} · {STATUS_LABEL[o.status]} ·{" "}
                  {o.conflict === "staff" ? "같은 담당자" : `같은 섹션 (${sectionLabel(f.section)})`}
                </div>
              ))}
              <div className="text-xs text-muted-foreground">이대로 저장하면 서버에서 등록이 막힙니다.</div>
            </div>
          )}
          <div className="space-y-2 sm:col-span-2"><Label>메모</Label><Textarea value={f.memo} onChange={set("memo")} /></div>
          {canBill && <div ref={paymentSection} className="min-w-0 sm:col-span-2">
            {paymentQuery.error && <p role="alert" className="text-sm text-destructive">기존 계산 내역을 불러오지 못했습니다.</p>}
            <PaymentFields value={payment} onChange={changePayment} disabled={directActionsDisabled} />
          </div>}
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={busy || !me || (!customerId&&blockedKey===identityKey) || (needsConfirmation&&(!confirmationReady||confirmedKey!==identityKey)) || (canBill && !!id && (paymentQuery.isPending || !!paymentQuery.error))} className="h-11 flex-1 sm:flex-none sm:px-8">{needsConfirmation ? "동명이인 등록 및 예약 저장" : id ? "수정 저장" : "예약 등록"}</Button>
            <Button type="button" variant="outline" className="h-11" onClick={onClose ?? (() => history.back())}>{onClose ? "닫기" : "돌아가기"}</Button>
          </div>
        </form>
      </Panel>
    </div>
  );
}
