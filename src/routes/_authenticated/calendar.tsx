import { canMenu } from "@/lib/permissions";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  addDays, addMonths, addWeeks, eachDayOfInterval, endOfDay, endOfMonth, endOfWeek, format,
  isSameDay, isSameMonth, startOfDay, startOfMonth, startOfWeek,
} from "date-fns";
import { ko } from "date-fns/locale";
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Settings2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, Panel } from "@/components/PageHeader";
import { ReservationCard, type CalendarReservationAction, type ResWithCustomer } from "@/components/ReservationCard";
import { CustomerDialog } from "./customers";
import { ReservationEditor, type ReservationSearch } from "./reservations.new";
import { ReservationDialog } from "@/components/ReservationDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { TimeGrid, type GridCol, type MoveTarget } from "@/components/TimeGrid";
import { findConflict, type SlotRes } from "@/lib/drag";
import {
  bookingSettingsQuery, dbErrorMessage, MAX_SECTIONS, meQuery, profilesQuery, sectionsQuery, VIS_LABEL,
  type Schedule,
} from "@/lib/app";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSwipe } from "@/hooks/use-swipe";
import { isAllDayLeave, isStaffNotice, scheduleName, schedulePeriod } from "@/lib/schedules";
import { ScheduleDialog } from "@/components/ScheduleDialog";
import { STAFF_PALETTE, tint, displayQuery, useCardLookups, type ColorMode } from "@/lib/display";

export const Route = createFileRoute("/_authenticated/calendar")({
  head: () => ({ meta: [{ title: "예약 캘린더 | Schedule HK" }] }),
  validateSearch: (search:Record<string,unknown>):{today?:number}=>{
    const today=search["today"];
    return typeof today==="number"&&Number.isFinite(today)?{today}:{};
  },
  component: CalendarPage,
});

type View = "month" | "week" | "day";
type Item = { kind: "res"; r: ResWithCustomer } | { kind: "sch"; s: Schedule };

function CalendarPage() {
  const {today}=Route.useSearch();
  const isMobile = useIsMobile();
  const [showOptions, setShowOptions] = useState(false);
  const [selectedView, setView] = useState<View | null>(today ? "day" : null);
  const view = selectedView ?? (isMobile ? "day" : "week");
  const [cursor, setCursor] = useState(new Date());
  const [startFromSelected, setStartFromSelected] = useState(false);
  useEffect(()=>{
    if(today){setCursor(new Date());setView("day");}
  },[today]);
  const weekScroll = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<{ reservation: ResWithCustomer; action?: "cancelled" | "no_show" | undefined } | null>(null);
  const [editor, setEditor] = useState<{ search: ReservationSearch; paymentStatus?: ResWithCustomer["status"] } | null>(null);
  const [customerReservation, setCustomerReservation] = useState<string | null>(null);
  const openReservation = (reservation: ResWithCustomer, action?: CalendarReservationAction) => {
    if (action === "customer") setCustomerReservation(reservation.id);
    else if (action === "edit" || action === "payment") setEditor({ search: { id: reservation.id }, ...(action === "payment" ? { paymentStatus: reservation.status } : {}) });
    else setSel({ reservation, action });
  };
  const newReservation = () => setEditor({ search: { date: format(cursor, "yyyy-MM-dd") } });
  const [schOpen, setSchOpen] = useState(false);
  const [newSlot, setNewSlot] = useState<{ date: Date; section: number | null; minutes: number } | null>(null);
  const [scheduleDate, setScheduleDate] = useState<Date | null>(null);
  const [schView, setSchView] = useState<Schedule | null>(null);
  const [schEdit, setSchEdit] = useState<Schedule | null>(null);
  const [secOpen, setSecOpen] = useState(false);
  const [staff, setStaff] = useState("");
  const [sectionF, setSectionF] = useState("");
  const [catF, setCatF] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);
  const qc = useQueryClient();
  const L = useCardLookups();
  const { data: allSections } = useQuery(sectionsQuery);
  const { data: me } = useQuery(meQuery);
  const { data: profiles } = useQuery(profilesQuery);
  const { data: booking } = useQuery(bookingSettingsQuery);
  const [move, setMove] = useState<MoveTarget | null>(null);
  const [saving, setSaving] = useState(false);
  const slotStep = booking?.slot_minutes ?? 30;

  const range =
    view === "month"
      ? { from: startOfWeek(startOfMonth(cursor), { weekStartsOn: 1 }), to: endOfWeek(endOfMonth(cursor), { weekStartsOn: 1 }) }
      : view === "week"
        ? { from: startFromSelected ? startOfDay(cursor) : startOfWeek(cursor, { weekStartsOn: 1 }), to: startFromSelected ? endOfDay(addDays(cursor, 6)) : endOfWeek(cursor, { weekStartsOn: 1 }) }
        : { from: startOfDay(cursor), to: endOfDay(cursor) };

  const { data } = useQuery({
    queryKey: ["calendar", range.from.toISOString(), range.to.toISOString()],
    queryFn: async () => {
      const [r, s, sh] = await Promise.all([
        supabase.from("reservations").select("*, customer:customers(customer_no, category_id, customer_category_tags(category_id))").gte("start_at", range.from.toISOString()).lte("start_at", range.to.toISOString()).order("start_at"),
        supabase.from("schedules").select("*").gt("end_at", startOfMonth(range.from).toISOString()).lte("start_at", range.to.toISOString()).order("start_at"),
        supabase.rpc("calendar_reservations", { _from: range.from.toISOString(), _to: range.to.toISOString() }),
      ]);
      if (sh.error) throw sh.error;
      // Other staff's reservations: the server already removed anything this user may not see.
      const shared: ResWithCustomer[] = (sh.data ?? []).map((x) => ({
        id: x.id, created_by: x.created_by, staff_id: x.staff_id, status: x.status, section: x.section, room: x.room,
        start_at: x.start_at, end_at: x.end_at, public_service: x.public_service,
        service: x.access === "block" ? x.public_service : (x.service ?? x.public_service),
        customer_name: x.customer_name ?? "다른 직원 예약", customer_phone: x.customer_phone, memo: x.memo,
        service_detail: "", booking_route_id: null, customer_id: null, cancel_reason: null, cancelled_at: null, created_at: x.start_at, updated_at: x.start_at, is_test: false,
        access: x.access as ResWithCustomer["access"],
        visible: x.visible ?? [],
        customer_no: x.customer_no,
        customer: x.category_id ? { category_id: x.category_id, customer_category_tags: [] } : null,
      }));
      if (r.error) throw r.error;
      if (s.error) throw s.error;
      const fullIds = new Set(r.data.map((row) => row.id));
      return { res: [...r.data.map((row) => ({ ...row, customer_no: row.customer?.customer_no })), ...shared.filter((row) => !fullIds.has(row.id))], sch: s.data };
    },
  });

  const items: Item[] = [
    ...(data?.res ?? [])
      .filter((r) => showCancelled || r.status !== "cancelled")
      .filter((r) => !staff || (r.staff_id ?? r.created_by) === staff)
      .filter((r) => !sectionF || String(r.section ?? "") === sectionF)
      .filter((r) => !catF || r.customer?.category_id === catF || !!r.customer?.customer_category_tags.some((t) => t.category_id === catF))
      .map((r) => ({ kind: "res" as const, r })),
    ...(sectionF || catF ? [] : (data?.sch ?? []).filter((s) => !isStaffNotice(s) && (!staff || s.owner_id === staff)).map((s) => ({ kind: "sch" as const, s }))),
  ];
  const start = (i: Item) => new Date(i.kind === "res" ? i.r.start_at : i.s.start_at);
  const dayItems = (d: Date): Item[] => [
    ...items.filter((i) => isSameDay(start(i), d)),
    ...leavesOn(d).map((s): Item => {
      const start = startOfDay(d);
      start.setHours(9);
      const end = new Date(start);
      end.setMinutes(30);
      return { kind: "sch", s: { ...s, start_at: start.toISOString(), end_at: end.toISOString() } };
    }),
  ].sort((a, b) => +start(a) - +start(b));
  const openSchedule = (s: Schedule) => setSchView(data?.sch.find((original) => original.id === s.id) ?? s);
  const name = (id: string) => profiles?.find((p) => p.id === id)?.full_name ?? "";
  const step = (n: number) => setCursor(view === "month" ? addMonths(cursor, n) : view === "week" ? addWeeks(cursor, n) : addDays(cursor, n));
  const swipe = useSwipe(() => step(-1), () => step(1));
  const leavesOn = (date: Date) => (data?.sch ?? []).filter((s) => isStaffNotice(s) && new Date(s.start_at) <= endOfDay(date) && new Date(s.end_at) > startOfDay(date));
  const days = eachDayOfInterval({ start: range.from, end: range.to });
  // Count from each calendar month’s first day, even for partial weeks and adjacent dates.
  type Notice = { schedule: Schedule; day: Date; number: number; ot: boolean };
  const groups = new Map<string, Notice[]>();
  const byDay = new Map<Date, Notice[]>();
  const counts = new Map<string, number>();
  const priorDays = eachDayOfInterval({ start: startOfMonth(range.from), end: range.from }).slice(0, -1);
  for (const day of [...priorDays, ...days]) {
    if (day.getDate() === 1) counts.clear();
    const counted = new Set<string>();
    const notices: Notice[] = [];
    for (const schedule of leavesOn(day)) {
      const employee = scheduleName(schedule).trim();
      if (!counted.has(employee)) {
        counts.set(employee, (counts.get(employee) ?? 0) + 1);
        counted.add(employee);
      }
      if (day < range.from) continue;
      const group = groups.get(employee) ?? [];
      const number = counts.get(employee)!;
      const entry = { schedule, day, number, ot: schedule.title.startsWith("[OVER TIME]") };
      group.push(entry);
      groups.set(employee, group);
      notices.push(entry);
    }
    byDay.set(day, notices);
  }
  const noticeColors = new Map<string, string>();
  for (const employee of [...groups.keys()].sort()) {
    const profile = profiles?.find(p => p.full_name?.trim() === employee);
    const seed = Array.from(employee).reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0);
    let color = L.staffColor(profile?.id, seed);
    for (let i = 1; i <= STAFF_PALETTE.length && [...noticeColors.values()].includes(color); i++) {
      color = L.staffColor(null, seed + i);
    }
    noticeColors.set(employee, color);
  }
  function noticeButton({ schedule, day, number, ot }: Notice, compact = false) {
    const employee = scheduleName(schedule).trim();
    const color = noticeColors.get(employee) ?? "#2563EB";
    const start = new Date(schedule.start_at), end = new Date(schedule.end_at);
    const time = isAllDayLeave(schedule) ? "" :
      (start < startOfDay(day) ? "00:00" : format(start, "HH:mm")) + "–" +
      (end > endOfDay(day) ? "24:00" : format(end, "HH:mm"));
    const date = format(day, "yyyy.MM.dd");
    const label = [number, employee, ot ? "OT" : "휴무", date, time].filter(Boolean).join(" ");
    return (
      <button key={schedule.id + date} type="button" aria-label={label} title={label}
        style={{ backgroundColor: tint(color, 0.12), borderColor: tint(color, 0.45), borderLeftColor: color }}
        className={cn("flex items-center rounded-md border border-l-[3px] text-left text-slate-900",
          compact ? "mb-1 w-full min-w-0 flex-wrap gap-x-1 px-0.5 py-0.5 text-[10px] sm:px-1 sm:text-[11px]" :
          "shrink-0 gap-1.5 whitespace-nowrap px-2 py-1.5 text-xs md:px-3 md:text-sm")}
        onClick={() => openSchedule(schedule)}>
        <span className="font-bold tabular-nums">{number}</span>
        {ot && <strong className="rounded bg-slate-800 px-1 text-[10px] text-white">OT</strong>}
        <span className="min-w-0 break-all">{employee}</span>
        {!compact && <span>· {date}</span>}
        {time && (!compact || ot) && <span className="min-w-0 break-all tabular-nums">{time}</span>}
      </button>
    );
  }
  const title =
    view === "month" ? format(cursor, "yyyy년 M월") : view === "week" ? `${format(range.from, "M.d")} – ${format(range.to, "M.d")}` : format(cursor, isMobile ? "yyyy년 M월 d일 (EEE)" : "M월 d일 (EEE)", { locale: ko });

  // ---------- drag & drop ----------
  const sectionName = (n: number | null) => (n ? allSections?.find((x) => x.position === n)?.name ?? `${n}번` : "미지정");
  const staffKey = (r: ResWithCustomer) => (!r.access || r.visible?.includes("staff") ? (r.staff_id ?? r.created_by) : `hidden:${r.id}`);
  const slots: SlotRes[] = (data?.res ?? []).map((r) => ({
    id: r.id, start: new Date(r.start_at), end: new Date(r.end_at), staff: staffKey(r), section: r.section, cancelled: r.status === "cancelled",
  }));
  const canDrag = (r: ResWithCustomer) => !!me && !r.access && r.status !== "cancelled" && (me.role === "admin" || me.role === "internal" || r.created_by === me.id);
  const conflict = (r: ResWithCustomer, s: Date, e: Date, section: number | null) => {
    const c = findConflict({ id: r.id, staff: staffKey(r), section }, s, e, slots, booking?.cancelled_slot_reusable ?? true);
    return c === "staff" ? "같은 담당자의 취소된 시간대입니다" : c === "section" ? "같은 섹션의 취소된 시간대입니다" : null;
  };
  async function onDrop(t: MoveTarget) {
    // Server re-check across every staff member's reservations before asking to confirm.
    const { data: ov, error } = await supabase.rpc("find_overlaps", {
      _start: t.start.toISOString(), _end: t.end.toISOString(), _staff: t.r.staff_id ?? t.r.created_by,
      _section: t.section as unknown as number, _exclude: t.r.id,
    });
    if (error) { toast.error(dbErrorMessage(error)); return; }
    if (ov?.length) {
      toast.error(ov[0]!.conflict === "staff" ? "같은 담당자의 취소된 시간대에는 이동할 수 없습니다." : "같은 섹션의 취소된 시간대에는 이동할 수 없습니다.");
      return;
    }
    setMove(t);
  }
  async function saveMove(t: MoveTarget, undo?: boolean) {
    if (saving) return;
    setSaving(true);
    const before = { start_at: t.r.start_at, end_at: t.r.end_at, section: t.r.section };
    const { data: upd, error } = await supabase
      .from("reservations")
      .update({ start_at: t.start.toISOString(), end_at: t.end.toISOString(), section: t.section })
      .eq("id", t.r.id)
      .eq("updated_at", t.r.updated_at)
      .select("*, customer:customers(customer_no, category_id, customer_category_tags(category_id))");
    setSaving(false);
    setMove(null);
    qc.invalidateQueries({ queryKey: ["calendar"] });
    if (error) { toast.error(`${dbErrorMessage(error)} 예약은 원래 위치로 돌아갔습니다.`); return; }
    if (!upd?.length) { toast.error("예약이 이미 변경됐거나 수정 권한이 없습니다. 최신 위치를 확인해 주세요."); return; }
    qc.invalidateQueries({ queryKey: ["history", t.r.id] });
    if (undo) { toast.success("이동을 되돌렸습니다."); return; }
    const moved = upd[0] as ResWithCustomer;
    toast.success("예약을 변경했습니다.", {
      duration: 8000,
      action: {
        label: "되돌리기",
        onClick: () => saveMove({ r: moved, start: new Date(before.start_at), end: new Date(before.end_at), section: before.section, colLabel: "" }, true),
      },
    });
  }
  const span = (s: Date, e: Date) => `${format(s, "M월 d일 (EEE) HH:mm", { locale: ko })}~${format(e, "HH:mm")}`;
  const allItems = items;
  const firstH = Math.min(9, ...allItems.filter((i) => isDayInRange(i)).map((i) => start(i).getHours()));
  const lastH = Math.max(20, ...allItems.filter((i) => isDayInRange(i)).map((i) => { const e = new Date(i.kind === "res" ? i.r.end_at : i.s.end_at); return Math.min(23, e.getHours() - (e.getMinutes() === 0 ? 1 : 0)); }));
  function isDayInRange(i: Item) { return view === "day" ? isSameDay(start(i), cursor) : true; }
  function newAt(d: Date, section: number | null, minutes: number) {
    setNewSlot({ date: d, section, minutes });
  }
  const mode = L.display(view).color_mode;
  async function setMode(m: ColorMode) {
    const { error } = await supabase.from("calendar_display_settings").update({ color_mode: m }).eq("view", view);
    if (error) { toast.error(dbErrorMessage(error)); return; }
    qc.invalidateQueries({ queryKey: displayQuery.queryKey });
  }
  const selCls = "h-9 rounded-md border border-input bg-background px-3 text-sm";

  return (
    <div className="flex min-w-0 flex-col">
      <div className={cn("order-2 mt-4 md:order-1 md:mt-0 md:block", !showOptions && "hidden")}><PageHeader
        title="캘린더"
        desc="카드 배경은 예약 상태, 왼쪽 띠는 담당자, 작은 배지는 고객 구분입니다."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => { setScheduleDate(null); setSchOpen(true); }}>+ 일정 추가</Button>
            {me?.active && canMenu(me.role, me.perms, "reservation_new") && (
              <Button onClick={newReservation}>+ 예약 등록</Button>
            )}
          </div>
        }
      /></div>
      <div className="contents md:order-2 md:mb-4 md:flex md:flex-wrap md:items-center md:gap-2">
        <div className="order-1 mb-2 flex w-full gap-1 rounded-lg bg-background p-1 shadow-card md:mb-0 md:w-auto">
          {(["month", "week", "day"] as View[]).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cn("h-8 flex-1 rounded-md px-2 text-sm md:h-auto md:flex-none md:px-4 md:py-1.5", view === v ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
              {{ month: "월간", week: "주간", day: "일간" }[v]}
            </button>
          ))}
          <Button type="button" size="sm" variant="ghost" className="shrink-0 md:hidden" aria-expanded={showOptions} onClick={() => setShowOptions((open) => !open)}>
            <Settings2 className="h-4 w-4" /> 옵션
          </Button>
        </div>
        <div className="order-5 mb-2 flex w-full items-center gap-1 md:mb-0 md:w-auto" {...swipe}>
          <Button size="icon" variant="ghost" className="h-11 w-8 shrink-0 md:h-9 md:w-9" onClick={() => step(-1)} aria-label="이전"><ChevronLeft /></Button>
          <span className="min-w-0 flex-1 truncate text-center text-sm font-semibold text-primary md:min-w-32 md:flex-none md:text-base">{title}</span>
          <Button size="icon" variant="ghost" className="h-11 w-8 shrink-0 md:h-9 md:w-9" onClick={() => step(1)} aria-label="다음"><ChevronRight /></Button>
          <Button size="sm" variant="outline" className="h-10 shrink-0 sm:h-9" onClick={() => { setCursor(new Date()); setStartFromSelected(true); weekScroll.current?.scrollTo({ left: 0 }); }}>오늘</Button>
          <label className="relative flex h-10 w-11 shrink-0 items-center justify-center rounded-md border border-input bg-background sm:h-9 sm:w-auto sm:border-0 sm:bg-transparent">
            <CalendarDays className="h-5 w-5 text-primary sm:hidden" />
            <input
              type="date"
              aria-label="날짜 선택"
              value={format(cursor, "yyyy-MM-dd")}
              onChange={(e) => { if (e.target.value) setCursor(new Date(`${e.target.value}T00:00`)); }}
              className="absolute inset-0 h-full w-full opacity-0 sm:static sm:h-9 sm:rounded-md sm:border sm:border-input sm:bg-background sm:px-2 sm:text-sm sm:opacity-100"
            />
          </label>
        </div>
      </div>
      <div className={cn("order-3 mb-4 flex-wrap items-center gap-2 md:order-3 md:flex", showOptions ? "flex" : "hidden")}>
        {me?.role !== "external" && (
          <select value={staff} onChange={(e) => setStaff(e.target.value)} className={selCls} aria-label="담당자 필터">
            <option value="">전체 담당자</option>
            {profiles?.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select>
        )}
        <select value={sectionF} onChange={(e) => setSectionF(e.target.value)} className={selCls} aria-label="섹션 필터">
          <option value="">전체 섹션</option>
          {(allSections ?? []).filter((x) => x.active).map((x) => <option key={x.position} value={String(x.position)}>{x.name}</option>)}
        </select>
        <select value={catF} onChange={(e) => setCatF(e.target.value)} className={selCls} aria-label="고객 구분 필터">
          <option value="">전체 고객 구분</option>
          {L.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <label className="flex items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-sm">
          <Checkbox checked={showCancelled} onCheckedChange={(v) => setShowCancelled(!!v)} /> 취소 예약 표시
        </label>
        {me?.role === "admin" && (
          <div className="ml-auto flex rounded-lg bg-background p-1 shadow-card" role="group" aria-label="색상 보기">
            {(["status", "staff"] as ColorMode[]).map((m) => (
              <button key={m} onClick={() => setMode(m)} className={cn("rounded-md px-3 py-1 text-xs", mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>
                {m === "status" ? "상태별 색상" : "담당자별 색상"}
              </button>
            ))}
          </div>
        )}
      </div>

      {groups.size > 0 && (
        <Panel className="order-5 mb-2 min-w-0 space-y-2 px-2 py-2 md:order-4 md:mb-3 md:px-4 md:py-3">
          <h2 className="text-xs font-semibold md:text-sm">직원 휴무 · OT</h2>
          {[...groups].map(([employee, notices]) => (
            <div key={employee} className="flex min-w-0 gap-2 overflow-x-auto md:flex-wrap">
              {notices.map(entry => noticeButton(entry))}
            </div>
          ))}
        </Panel>
      )}

      <div className="order-6 min-w-0 md:order-5">
      {view === "month" && (
        <div {...swipe}>
        <Panel className="p-0">
          <div className="grid grid-cols-7 border-b text-center text-xs text-muted-foreground">
            {["월", "화", "수", "목", "금", "토", "일"].map((d) => <div key={d} className="py-2">{d}</div>)}
          </div>
          <div className="grid grid-cols-7">
            {days.map((d) => {
              const its = dayItems(d).filter(i => i.kind === "res" || !isStaffNotice(i.s));
              return (
                <div key={d.toISOString()} className={cn("min-h-20 border-b border-r p-1 text-left align-top sm:min-h-28", !isSameMonth(d, cursor) && "bg-muted/60 text-muted-foreground")}>
                  <button type="button" onClick={() => { setCursor(d); setView("day"); }} className={cn("mb-1 text-xs", isSameDay(d, new Date()) && "inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground")}>{format(d, "d")}</button>
                  {byDay.get(d)?.map(entry => noticeButton(entry, true))}
                  <div className="hidden space-y-0.5 sm:block">
                    {its.slice(0, 3).map((i, k) =>
                      i.kind === "res" ? (
                        <ReservationCard key={k} r={i.r} view="month" name={name} compact onClick={(action) => openReservation(i.r, action)} />
                      ) : (
                        <button key={k} onClick={() => openSchedule(i.s)} className="block w-full truncate rounded bg-accent px-1 text-left text-[11px] text-accent-foreground">
                          {format(start(i), "HH:mm")} {i.s.title}
                        </button>
                      ),
                    )}
                    {its.length > 3 && <div className="text-[11px] text-muted-foreground">+{its.length - 3}건</div>}
                  </div>
                  {its.length > 0 && <div className="text-[11px] font-semibold text-primary sm:hidden">{its.length}건</div>}
                </div>
              );
            })}
          </div>
        </Panel>
        </div>
      )}

      {view === "week" && (
        <div className="space-y-2">
          <p className="hidden text-xs text-muted-foreground md:block">수정할 수 있는 예약은 끌어서 다른 날짜·시간으로 옮기고, 아래 가장자리를 끌어 길이를 바꿀 수 있습니다{me?.role === "admin" ? " (관리자는 모든 예약)" : ""}. 휴대폰은 길게 누른 뒤 끌어 주세요.</p>
          <Panel className="max-h-[75vh] overflow-auto p-0">
            <div ref={weekScroll} className="max-h-[75vh] overflow-auto">
            <TimeGrid
              cols={days.map((d): GridCol => ({
                key: d.toISOString(),
                label: <button onClick={() => { setCursor(d); setView("day"); }}>{format(d, "d일 (EEE)", { locale: ko })}</button>,
                date: d,
                sectionFor: (r) => r.section,
                droppable: true,
                items: dayItems(d),
                highlight: isSameDay(d, new Date()),
              }))}
              firstH={firstH} lastH={lastH} step={slotStep} view="week" colMinWidth={160} minLaneWidth={160} name={name}
              canDrag={canDrag} conflict={conflict} onRes={openReservation} onSch={openSchedule} onDrop={onDrop}
              onEmpty={(c, m) => newAt(c.date, null, m)}
              colLabelText={(c) => format(c.date, "M월 d일")}
            />
            </div>
          </Panel>
        </div>
      )}

      {view === "day" && (
        <DayBoard
          items={dayItems(cursor)}
          date={cursor}
          isAdmin={me?.role === "admin"}
          isMobile={isMobile}
          name={name}
          onRes={openReservation}
          onSch={openSchedule}
          onSettings={() => setSecOpen(true)}
          sectionFilter={sectionF ? Number(sectionF) : null}
          grid={{ firstH, lastH, step: slotStep, canDrag, conflict, onDrop, onEmpty: (sec, m) => newAt(cursor, sec, m) }}
        />
      )}

      </div>
      {me?.active && canMenu(me.role, me.perms, "reservation_new") && <button type="button" onClick={newReservation}
        className="fixed right-4 z-30 flex h-14 items-center gap-2 rounded-full bg-primary px-5 text-base font-semibold text-primary-foreground shadow-card md:hidden"
        style={{ bottom: "calc(4.75rem + env(safe-area-inset-bottom))" }}>
        <Plus className="h-5 w-5" /> 예약 추가
      </button>}
      {sel && <ReservationDialog movable res={sel.reservation} initialAction={sel.action} onClose={() => setSel(null)} onEdit={() => {
        setEditor({ search: { id: sel.reservation.id } });
        setSel(null);
      }} />}
      {editor && <Dialog open onOpenChange={(open) => { if (!open) setEditor(null); }}>
        <DialogContent movable className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader><DialogTitle>{editor.paymentStatus ? "계산" : editor.search.id ? "예약 수정" : "예약 등록"}</DialogTitle></DialogHeader>
          <ReservationEditor search={editor.search} showPayment={!!editor.paymentStatus} {...(editor.paymentStatus ? { paymentStatus: editor.paymentStatus } : {})} onSaved={() => setEditor(null)} onClose={() => setEditor(null)} />
        </DialogContent>
      </Dialog>}
      {customerReservation && <CalendarCustomerDialog reservationId={customerReservation} onReservation={(id) => { setCustomerReservation(null); setEditor({ search: { id } }); }} onClose={() => setCustomerReservation(null)} />}
      <AlertDialog open={!!move} onOpenChange={(o) => { if (!o && !saving) setMove(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>예약을 변경하시겠습니까?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              {move ? (
                <div className="space-y-2 text-sm">
                  <div className="rounded-md bg-muted px-3 py-2">
                    <span className="text-muted-foreground">기존: </span>
                    {span(new Date(move.r.start_at), new Date(move.r.end_at))} / {move.r.public_service} · {sectionName(move.r.section)}
                  </div>
                  <div className="rounded-md bg-accent px-3 py-2 font-semibold text-accent-foreground">
                    <span className="font-normal">변경: </span>
                    {span(move.start, move.end)} / {move.r.public_service} · {sectionName(move.section)}
                  </div>
                </div>
              ) : <div />}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>취소</AlertDialogCancel>
            <AlertDialogAction disabled={saving} onClick={(e) => { e.preventDefault(); if (move) saveMove(move); }}>변경 저장</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {newSlot && <Dialog open onOpenChange={(open) => { if (!open) setNewSlot(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{format(newSlot.date, "M월 d일")} {String(Math.floor(newSlot.minutes / 60)).padStart(2, "0")}:{String(newSlot.minutes % 60).padStart(2, "0")}</DialogTitle></DialogHeader>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => {
              setEditor({ search: { date: format(newSlot.date, "yyyy-MM-dd"), start: `${String(Math.floor(newSlot.minutes / 60)).padStart(2, "0")}:${String(newSlot.minutes % 60).padStart(2, "0")}`, section: newSlot.section || undefined } });
              setNewSlot(null);
            }}>예약 등록</Button>
            <Button variant="outline" onClick={() => {
              const date = new Date(newSlot.date);
              date.setHours(Math.floor(newSlot.minutes / 60), newSlot.minutes % 60, 0, 0);
              setScheduleDate(date);
              setNewSlot(null);
              setSchOpen(true);
            }}>+ 일정·휴무 추가</Button>
          </div>
        </DialogContent>
      </Dialog>}
      {schEdit && <ScheduleDialog existing={schEdit} defaultDate={new Date(schEdit.start_at)} onClose={() => setSchEdit(null)} />}
      {schOpen && <ScheduleDialog defaultDate={scheduleDate ?? cursor} onClose={() => setSchOpen(false)} />}
      {secOpen && <SectionSettingsDialog onClose={() => setSecOpen(false)} />}
      {schView && (
        <Dialog open onOpenChange={(o) => !o && setSchView(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>{schView.title}</DialogTitle></DialogHeader>
            <p className="text-sm">{schedulePeriod(schView)}</p>
            <p className="text-sm text-muted-foreground">작성자 {name(schView.owner_id)} · {VIS_LABEL[schView.visibility]}</p>
            {schView.memo && <p className="whitespace-pre-wrap text-sm">{schView.memo}</p>}
            {(schView.owner_id === me?.id || me?.role === "admin") && (
              <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => { setSchEdit(schView); setSchView(null); }}>일정 수정</Button>
              <Button variant="destructive" size="sm" className="w-fit" onClick={async () => {
                const { error } = await supabase.from("schedules").delete().eq("id", schView.id);
                if (error) { toast.error(dbErrorMessage(error)); return; }
                qc.invalidateQueries({ queryKey: ["calendar"] });
                qc.invalidateQueries({ queryKey: ["dashboard-leaves"] });
                qc.invalidateQueries({ queryKey: ["attendance-leave"] });
                setSchView(null);
                toast.success("일정이 삭제되었습니다.");
              }}>일정 삭제</Button>
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}



type GridOpts = {
  firstH: number;
  lastH: number;
  step: number;
  canDrag: (r: ResWithCustomer) => boolean;
  conflict: (r: ResWithCustomer, s: Date, e: Date, section: number | null) => string | null;
  onDrop: (t: MoveTarget) => void;
  onEmpty: (section: number | null, minutes: number) => void;
};

function DayBoard({
  items, date, isAdmin, isMobile, name, onRes, onSch, onSettings, sectionFilter, grid,
}: {
  sectionFilter: number | null;
  items: Item[];
  date: Date;
  isAdmin: boolean;
  isMobile: boolean;
  name: (id: string) => string;
  onRes: (r: ResWithCustomer, action?: CalendarReservationAction) => void;
  onSch: (s: Schedule) => void;
  onSettings: () => void;
  grid: GridOpts;
}) {
  const { data: allSections } = useQuery(sectionsQuery);
  const sections = (allSections ?? []).filter((s) => s.active && (!sectionFilter || s.position === sectionFilter));
  const activeNos = new Set(sections.map((s) => s.position));
  const colOf = (i: Item) => (i.kind === "res" && i.r.section && activeNos.has(i.r.section) ? i.r.section : 0);
  const hasOther = items.some((i) => colOf(i) === 0);
  const cols: { key: number; label: string }[] = [
    ...sections.map((s) => ({ key: s.position, label: s.name })),
    ...(hasOther ? [{ key: 0, label: "미지정 · 일정" }] : []),
  ];

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="order-2 flex items-center justify-end gap-2 md:order-none md:justify-between">
        <p className="hidden text-xs text-muted-foreground md:block">빈 곳을 누르면 예약 또는 일정·휴무 추가를 선택할 수 있습니다. 수정할 수 있는 예약은 위아래로 끌면 시간, 옆 섹션으로 끌면 섹션이 바뀝니다. 휴대폰은 길게 누른 뒤 끌어 주세요.</p>
        {isAdmin && (
          <Button size="sm" variant="outline" className="shrink-0" onClick={onSettings}>
            <Settings2 className="h-4 w-4" /> 섹션 설정 ({sections.length}개)
          </Button>
        )}
      </div>
      <Panel className="max-h-[75vh] overflow-auto p-0">
        <TimeGrid
          cols={cols.map((c): GridCol => ({
            key: String(c.key),
            label: c.label,
            date,
            sectionFor: () => c.key || null,
            droppable: c.key !== 0,
            items: items.filter((i) => colOf(i) === c.key),
          }))}
          firstH={grid.firstH} lastH={grid.lastH} step={grid.step} view="day" colMinWidth={150} minLaneWidth={isMobile ? 144 : undefined} name={name}
          canDrag={grid.canDrag} conflict={grid.conflict} onRes={onRes} onSch={onSch} onDrop={grid.onDrop}
          onEmpty={(c, m) => grid.onEmpty(Number(c.key) || null, m)}
          colLabelText={(c) => String(c.label)}
        />
      </Panel>
    </div>
  );
}

function CalendarCustomerDialog({ reservationId, onClose, onReservation }: { reservationId: string; onClose: () => void; onReservation: (id: string) => void }) {
  const customer = useQuery({
    queryKey: ["calendar-customer", reservationId],
    staleTime: 0,
    queryFn: async () => {
      const { data: id, error: lookupError } = await supabase.rpc("calendar_customer_id", { _reservation: reservationId });
      if (lookupError) throw lookupError;
      if (!id) return null;
      const { data, error } = await supabase.from("customers").select("*, customer_category_tags(category_id)").eq("id", id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  if (customer.data) return <CustomerDialog draggable customer={customer.data} onClose={onClose} onReservation={onReservation} />;
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent movable>
      <DialogHeader><DialogTitle>고객 정보</DialogTitle></DialogHeader>
      <p role="status">{customer.isFetching ? "고객 정보를 불러오는 중입니다." : "연결된 고객 정보를 열 수 없습니다."}</p>
    </DialogContent>
  </Dialog>;
}

function SectionSettingsDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const { data: sections } = useQuery(sectionsQuery);
  const [count, setCount] = useState<number | null>(null);
  const [names, setNames] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  if (!sections) return null;
  const n = count ?? Math.max(sections.filter((s) => s.active).length, 1);
  const nameOf = (p: number) => names[p] ?? sections.find((s) => s.position === p)?.name ?? `${p}번 룸`;

  async function save() {
    for (let p = 1; p <= n; p++) {
      const v = nameOf(p).trim();
      if (!v) { toast.error(`${p}번째 섹션 이름을 입력해 주세요.`); return; }
      if (v.length > 20) { toast.error("섹션 이름은 20자 이내로 입력해 주세요."); return; }
    }
    setBusy(true);
    const results = await Promise.all(
      sections!.map((s) => supabase.from("day_sections").update({ name: nameOf(s.position).trim() || s.name, active: s.position <= n }).eq("position", s.position)),
    );
    setBusy(false);
    const err = results.find((r) => r.error)?.error;
    if (err) { toast.error(dbErrorMessage(err)); return; }
    toast.success("섹션 설정이 저장되었습니다.");
    qc.invalidateQueries({ queryKey: ["day_sections"] });
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>일간 섹션 설정</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1">
            <Label>섹션 개수</Label>
            <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
              {Array.from({ length: MAX_SECTIONS }, (_, k) => k + 1).map((v) => (
                <button key={v} type="button" onClick={() => setCount(v)} className={cn("h-9 rounded-md border text-sm", v === n ? "border-primary bg-primary text-primary-foreground" : "bg-background")}>
                  {v}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <Label>섹션 이름</Label>
            {Array.from({ length: n }, (_, k) => k + 1).map((p) => (
              <div key={p} className="flex items-center gap-2">
                <span className="w-6 text-center text-xs text-muted-foreground">{p}</span>
                <Input value={nameOf(p)} maxLength={20} onChange={(e) => setNames({ ...names, [p]: e.target.value })} />
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">섹션 수를 줄여도 예약은 지워지지 않고, 숨겨진 섹션의 예약은 '미지정' 칸에 표시됩니다.</p>
          <Button className="w-full" disabled={busy} onClick={save}>저장</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
