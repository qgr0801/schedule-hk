import { WorkLog } from "@/components/WorkLog";
import { PerformanceReview } from "@/components/AdminBusinessReview";
import { ProductInventory } from "@/components/ProductInventory";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, startOfMonth } from "date-fns";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { meQuery, dbErrorMessage } from "@/lib/app";
import { employeesQuery } from "@/lib/employees";
import { PageHeader, Panel } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { scheduleName } from "@/lib/schedules";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/_authenticated/attendance")({
  head: () => ({ meta: [{ title: "WORK | Schedule HK" }] }),
  validateSearch: (search: Record<string, unknown>) => ({ tab: search["tab"] === "products" ? "products" : search["tab"] === "admin" ? "admin" : search["tab"] === "performance" ? "performance" : "time" }),
  beforeLoad: ({ search }) => {
    if (search.tab === "admin") throw redirect({ to: "/admin/operations", replace: true });
  },
  component: Work,
});
function Work() {
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: me } = useQuery(meQuery);
  if (me?.role !== "admin" && me?.role !== "internal") return <p>WORK 열람 권한이 없습니다.</p>;
  return <div className="space-y-4"><PageHeader title="WORK" />
    <Tabs value={tab} onValueChange={(value) => navigate({ search: { tab: value } })}>
      <TabsList className="grid w-full grid-cols-3"><TabsTrigger value="time">업무</TabsTrigger><TabsTrigger value="products">제품</TabsTrigger><TabsTrigger value="performance">성과</TabsTrigger></TabsList>
      <TabsContent value="time"><Tabs defaultValue="timelog" className="space-y-4"><TabsList className="grid w-full grid-cols-2"><TabsTrigger value="timelog">TIME LOG</TabsTrigger><TabsTrigger value="worklog">WORK LOG</TabsTrigger></TabsList><TabsContent value="timelog"><Attendance /></TabsContent><TabsContent value="worklog"><WorkLog /></TabsContent></Tabs></TabsContent>
      <TabsContent value="performance"><Panel><PerformanceReview /></Panel></TabsContent>
      <TabsContent value="products"><Panel><ProductInventory /></Panel></TabsContent>
    </Tabs>
  </div>;
}
const hours = (minutes: number) => `${Math.floor(minutes / 60)}시간 ${Math.round(minutes % 60)}분`;

const workTypes = { internal: "내부", external: "외부", ot: "OT", extended: "연장근무" } as const;
const dayMs = 86_400_000;
const seoulOffset = 9 * 3_600_000;
const weekday = (day: number) => new Date(day + seoulOffset).getUTCDay();

function overtimeMinutes(intervals: [number, number][]) {
  let total = 0;
  let previousEnd = -Infinity;
  for (const [start, end] of intervals.sort(([a], [b]) => a - b)) {
    total += Math.max(0, end - Math.max(start, previousEnd));
    previousEnd = Math.max(end, previousEnd);
  }
  return Math.round(total / 60_000);
}

function Attendance() {
  const qc = useQueryClient();
  const { data: me } = useQuery(meQuery);
  const canView = me?.role === "admin" || me?.role === "internal";
  const admin = me?.role === "admin";
  const { data: employees } = useQuery({ ...employeesQuery, enabled: canView });
  const [from, setFrom] = useState(format(startOfMonth(new Date()), "yyyy-MM-dd"));
  const [to, setTo] = useState(format(new Date(), "yyyy-MM-dd"));
  const [employeeFilter, setFilter] = useState("");
  const ownLink = useQuery({
    queryKey: ["attendance-account-link", me?.id],
    enabled: me?.role === "internal",
    queryFn: async () => {
      const { data, error } = await supabase.from("attendance_account_links").select("employee_id");
      if (error) throw error;
      return data;
    },
  });
  const linkedIds = (ownLink.data ?? []).map(link => link.employee_id);
  const canRead = admin || (me?.role === "internal" && linkedIds.length > 0 && !!employees);
  const linkedEmployees = (employees ?? []).filter(person => linkedIds.includes(person.id));
  const filter = admin || linkedIds.includes(employeeFilter) ? employeeFilter
    : linkedEmployees.find(person => person.name === "새롬실장")?.id ?? linkedEmployees[0]?.id ?? "";
  const [showDetails, setShowDetails] = useState(false);
  const [page, setPage] = useState(0);
  const [id, setId] = useState<string>(() => crypto.randomUUID());
  const [employee, setEmployee] = useState("");
  const [workDate, setWorkDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [endDate, setEndDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const start = workDate && startTime ? `${workDate}T${startTime}` : "";
  const end = endDate && endTime ? `${endDate}T${endTime}` : "";
  const [workType, setWorkType] = useState<keyof typeof workTypes | "">("");
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const valid = !!from && !!to && from <= to;
  const rangeStart = valid ? new Date(`${from}T00:00:00+09:00`).toISOString() : "";
  const rangeEnd = valid ? new Date(Date.parse(`${to}T00:00:00+09:00`) + dayMs).toISOString() : "";
  const list = useQuery({
    queryKey: ["attendance", me?.id, rangeStart, rangeEnd, filter, page],
    enabled: canRead && valid && showDetails,
    queryFn: async () => {
      let q = supabase.from("freelancer_attendance").select("*").lt("start_at", rangeEnd).gt("end_at", rangeStart).order("start_at", { ascending: false }).order("id");
      if (filter) q = q.eq("employee_id", filter);
      const { data, error } = await q.range(page * 30, page * 30 + 29);
      if (error) throw error;
      return data;
    },
  });
  const summary = useQuery({
    queryKey: ["attendance-summary", me?.id, rangeStart, rangeEnd, filter],
    enabled: canRead && valid,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("attendance_summary", { _from: rangeStart, _to: rangeEnd, ...(filter ? { _employee: filter } : {}) });
      if (error) throw error;
      return data;
    },
  });
  const leaveCounts = useQuery({
    queryKey: ["attendance-leave", rangeStart, rangeEnd],
    enabled: canRead && valid,
    staleTime: 0,
    queryFn: async () => {
      const daysByName = new Map<string, Set<number>>();
      const overtimeByName = new Map<string, [number, number][]>();
      const first = Date.parse(rangeStart);
      const last = Date.parse(rangeEnd);
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase.from("schedules").select("title,start_at,end_at")
          .or("title.like.[휴무]%,title.like.[OVER TIME]%").lt("start_at", rangeEnd).gt("end_at", rangeStart)
          .order("id").range(offset, offset + 499);
        if (error) throw error;
        for (const schedule of data) {
          const name = scheduleName(schedule).trim();
          const days = daysByName.get(name) ?? new Set<number>();
          const start = Date.parse(schedule.start_at);
          const end = Date.parse(schedule.end_at);
          if (schedule.title.startsWith("[OVER TIME]")) {
            const intervals = overtimeByName.get(name) ?? [];
            intervals.push([Math.max(start, first), Math.min(end, last)]);
            overtimeByName.set(name, intervals);
          }
          const firstDay = first + Math.max(0, Math.floor((start - first) / dayMs)) * dayMs;
          for (let day = firstDay; day < Math.min(end, last); day += dayMs) {
            if (weekday(day) !== 0) days.add(day);
          }
          daysByName.set(name, days);
        }
        if (data.length < 500) return { daysByName, overtimeByName };
      }
    },
  });
  const filteredEmployee = employees?.find(person => person.id === filter);
  const workDays = useQuery({
    queryKey: ["attendance", "settlement-days", me?.id, rangeStart, rangeEnd, filter],
    enabled: canRead && valid,
    queryFn: async () => {
      const first = Date.parse(rangeStart);
      const last = Date.parse(rangeEnd);
      const monday = first - ((weekday(first) + 6) % 7) * dayMs;
      const regular = new Map<string, Set<number>>();
      const extended = new Map<string, Set<number>>();
      for (let offset = 0; ; offset += 500) {
        let query = supabase.from("freelancer_attendance").select("employee_id,start_at,work_type")
          .gte("start_at", new Date(monday).toISOString()).lt("start_at", rangeEnd).order("id");
        if (filter) query = query.eq("employee_id", filter);
        const { data, error } = await query.range(offset, offset + 499);
        if (error) throw error;
        for (const entry of data) {
          if (entry.work_type === "ot") continue;
          const day = monday + Math.floor((Date.parse(entry.start_at) - monday) / dayMs) * dayMs;
          const byEmployee = entry.work_type === "extended" ? extended : regular;
          const days = byEmployee.get(entry.employee_id) ?? new Set<number>();
          days.add(day);
          byEmployee.set(entry.employee_id, days);
        }
        if (data.length < 500) break;
      }

      const counts = new Map<string, { extended: number; additional: number }>();
      for (const id of new Set([...regular.keys(), ...extended.keys()])) {
        const perWeek = new Map<number, number>();
        let additional = 0;
        const extendedDates = extended.get(id) ?? new Set<number>();
        for (const day of [...(regular.get(id) ?? [])].sort((a, b) => a - b)) {
          const week = Math.floor((day - monday) / (7 * dayMs));
          const count = (perWeek.get(week) ?? 0) + 1;
          perWeek.set(week, count);
          if (count > 4 && day >= first && day < last) additional++;
        }
        counts.set(id, {
          extended: [...extendedDates].filter(day => day >= first && day < last).length,
          additional,
        });
      }
      return counts;
    },
  });
  const staffWithSettlement = new Set([
    ...[...(leaveCounts.data?.daysByName.keys() ?? [])],
    ...(employees ?? []).filter(person => {
      const counts = workDays.data?.get(person.id);
      return counts?.extended || counts?.additional;
    }).map(person => person.name.trim()),
  ]);

  function settlementText(name: string, id?: string) {
    const leave = leaveCounts.data?.daysByName.get(name)?.size ?? 0;
    const overtime = overtimeMinutes(leaveCounts.data?.overtimeByName.get(name) ?? []);
    const counts = workDays.data?.get(id ?? "");
    const work = workDays.isError ? "근무 일수를 불러오지 못했습니다."
      : workDays.isPending ? "근무 일수를 불러오는 중입니다."
      : `연장근무 ${counts?.extended ?? 0}일 · 추가근무 ${counts?.additional ?? 0}일`;
    return `일요일을 제외한 휴무일 ${leave}일 · OVER TIME ${hours(overtime)} · ${work}`;
  }
  const reset = () => { setId(crypto.randomUUID()); setEmployee(""); setWorkDate(format(new Date(), "yyyy-MM-dd")); setEndDate(format(new Date(), "yyyy-MM-dd")); setStartTime(""); setEndTime(""); setMemo(""); setWorkType(""); setEditing(false); };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !canView || (editing && !admin)) return;
    if (!employee || (!workType && !editing) || !start || !end || !(new Date(end) > new Date(start))) { toast.error("직원, 근무형태, 시작·종료 일시를 확인해 주세요."); return; }
    setBusy(true);
    const row = { employee_id: employee, start_at: new Date(start).toISOString(), end_at: new Date(end).toISOString(), memo, work_type: workType || null };
    const result = editing
      ? await supabase.from("freelancer_attendance").update(row).eq("id", id).select("id").single()
      : await supabase.rpc("register_work_attendance", { _id: id, _employee: employee, _start: row.start_at, _end: row.end_at, _memo: memo, _work_type: workType });
    setBusy(false);
    if (result.error) { toast.error(result.error.code === "23P01" ? "같은 직원의 근무시간이 겹칩니다." : dbErrorMessage(result.error)); return; }
    qc.invalidateQueries({ queryKey: ["attendance"] });
    qc.invalidateQueries({ queryKey: ["attendance-summary"] });
    reset();
    toast.success("시간 기록을 저장했습니다.");
  }
  if (!canView) return <p>TIME LOG 열람 권한이 없습니다.</p>;
  return <div className="space-y-4">
    <h2 className="text-lg font-semibold">TIME LOG</h2>
    <Panel>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">직원명<select aria-label="TIME LOG 직원" className="h-10 w-full rounded border bg-background px-2" required value={employee} onChange={(e) => setEmployee(e.target.value)}>
          <option value="">직원 선택</option>{employees?.filter((p) => p.is_active || p.id === employee).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        <label className="space-y-1 text-sm">근무형태<select className="h-10 w-full rounded border bg-background px-2" required={!editing} value={workType} onChange={e => setWorkType(e.target.value as typeof workType)}><option value="">근무형태 선택</option>{Object.entries(workTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <div className="text-sm sm:col-span-2">{start && end && new Date(end) > new Date(start) ? hours((+new Date(end) - +new Date(start)) / 60000) : "시작·종료 일시를 입력하세요."}</div>
        <label className="space-y-1 text-sm">근무 날짜<Input aria-label="근무 날짜" type="date" required value={workDate} onChange={(e) => { setWorkDate(e.target.value); setEndDate(e.target.value); }} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1 text-sm">시작 (시:분)<Input aria-label="시작 시간" type="time" step={60} required value={startTime} onChange={(e) => setStartTime(e.target.value)} /></label>
          <label className="space-y-1 text-sm">종료 (시:분)<Input aria-label="종료 시간" type="time" step={60} required value={endTime} onChange={(e) => setEndTime(e.target.value)} /></label>
        </div>
        <details className="sm:col-span-2" open={endDate !== workDate || undefined}><summary className="cursor-pointer text-sm">날짜를 넘겨 근무한 경우 종료 날짜 변경</summary><label className="space-y-1 text-sm">종료 날짜<Input aria-label="근무 종료 날짜" type="date" required min={workDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} /></label></details>
        <Input aria-label="TIME LOG 메모" placeholder="메모" maxLength={500} value={memo} onChange={(e) => setMemo(e.target.value)} />
        <div className="flex gap-2"><Button disabled={busy}>{editing ? "수정 저장" : "등록"}</Button>{editing && <Button type="button" variant="outline" disabled={busy} onClick={reset}>취소</Button>}</div>
      </form>
    </Panel>
    {ownLink.isError && <p role="alert">본인 근무기록 연결을 확인하지 못했습니다.</p>}
    {me?.role === "internal" && ownLink.isSuccess && linkedIds.length === 0 && <p>조회할 수 있는 직원 근무기록이 없습니다.</p>}
    {canRead && <Panel className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">조회 시작일<Input type="date" aria-label="TIME LOG 조회 시작일" value={from} onChange={(e) => { setFrom(e.target.value); setPage(0); }} /></label>
        <label className="text-sm">조회 종료일<Input type="date" aria-label="TIME LOG 조회 종료일" value={to} onChange={(e) => { setTo(e.target.value); setPage(0); }} /></label>
        <select aria-label="TIME LOG 직원 필터" className="h-10 rounded border bg-background px-2 text-sm" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(0); }}>{admin && <option value="">전체 직원</option>}{(admin ? employees : linkedEmployees)?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <Button type="button" variant="outline" aria-expanded={showDetails} aria-controls="attendance-details" disabled={!valid} onClick={() => setShowDetails(open => !open)}>{showDetails ? "상세내용 닫기" : "상세내용"}</Button>
      </div>
      {!valid && <p role="alert">조회 기간을 확인해 주세요.</p>}
      {(list.error || summary.error) && <p role="alert">TIME LOG를 불러오지 못했습니다.</p>}
      {summary.isPending && valid && <p>근무시간을 불러오는 중입니다.</p>}
      {summary.data && <div className="rounded bg-muted p-3">
        <p className="font-semibold">조회 기간 총 근무시간 · {hours(summary.data.reduce((sum, r) => sum + Number(r.minutes), 0))}</p>
        {summary.data.map((r) => <p key={r.employee_id} className="text-sm">{employees?.find((p) => p.id === r.employee_id)?.name ?? "직원"} · {hours(Number(r.minutes))}</p>)}
      </div>}
      {valid && leaveCounts.isError && <p role="alert" className="text-sm">캘린더 휴무를 불러오지 못했습니다.</p>}
      {valid && leaveCounts.data && (filteredEmployee
        ? <p className="text-sm">{settlementText(filteredEmployee.name.trim(), filteredEmployee.id)}</p>
        : staffWithSettlement.size === 0 ? <p className="text-sm">{settlementText("")}</p>
        : [...staffWithSettlement].map(name => {
          const employee = employees?.find(person => person.name.trim() === name);
          return <p key={name} className="text-sm">{name} · {settlementText(name, employee?.id)}</p>;
        }))}
      <p className="text-xs text-muted-foreground">캘린더의 OVER TIME은 휴무일과 초과시간에 함께 반영됩니다. 추가근무는 월요일부터 일요일까지 TIME LOG에 기록된 일반 근무의 다섯 번째 날부터 집계합니다.</p>
      {showDetails && valid && <section id="attendance-details" className="space-y-3">
      {list.isPending && <p>근무 기록을 불러오는 중입니다.</p>}
      <div className="overflow-x-auto"><table className="w-full min-w-[600px] text-sm">
        <thead><tr><th>직원명</th><th>근무형태</th><th>시작</th><th>종료</th><th>합계(시·분)</th><th>메모</th>{admin && <th>수정</th>}</tr></thead>
        <tbody>{list.data?.map((r) => <tr key={r.id} className="border-b"><td className="py-3">{employees?.find((p) => p.id === r.employee_id)?.name ?? "직원"}</td><td>{r.work_type ? workTypes[r.work_type] : "미지정"}</td><td>{format(new Date(r.start_at), "yyyy.MM.dd HH:mm")}</td><td>{format(new Date(r.end_at), "yyyy.MM.dd HH:mm")}</td><td>{hours((+new Date(r.end_at) - +new Date(r.start_at)) / 60000)}</td><td>{r.memo}</td>{admin && <td><Button size="sm" variant="outline" onClick={() => { setEditing(true); setId(r.id); setEmployee(r.employee_id); setWorkDate(format(new Date(r.start_at), "yyyy-MM-dd")); setEndDate(format(new Date(r.end_at), "yyyy-MM-dd")); setStartTime(format(new Date(r.start_at), "HH:mm")); setEndTime(format(new Date(r.end_at), "HH:mm")); setMemo(r.memo); setWorkType(r.work_type ?? ""); }}>수정</Button></td>}</tr>)}</tbody>
      </table></div>
      {list.data?.length === 0 && <p className="text-sm">해당 기간의 시간 기록이 없습니다.</p>}
      <div className="flex gap-2"><Button variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>이전</Button><Button variant="outline" disabled={list.data?.length !== 30} onClick={() => setPage(page + 1)}>다음</Button></div>
      </section>}
    </Panel>}
  </div>;
}
