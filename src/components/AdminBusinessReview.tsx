import type { Database } from "@/integrations/supabase/types";
import { ProductSalesReport } from "@/components/ProductSalesReport";
import { workMetricLabelsQuery } from "@/components/WorkLog";
import { WORK_EXTRA_KEYS, WORK_PRIMARY_ITEMS, WORK_CHECK_ITEMS, workMetricLabel } from "@/lib/work-log";
import { Fragment,useState } from "react";
import { useQuery,useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { format,startOfMonth } from "date-fns";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { meQuery,dbErrorMessage } from "@/lib/app";
import { categoriesQuery } from "@/lib/display";
import { employeesQuery } from "@/lib/employees";
import { bookingRoutesQuery } from "@/lib/booking-routes";
import { type ReviewPeriod,type AdminOverview,type SettlementReview,collectedKrw,won,minutesText } from "@/lib/admin-review";
import { MONEY_COLUMNS,PAYMENT_KINDS,type PaymentLine } from "@/lib/payments";
import { BookingRouteManager } from "@/components/BookingRoutes";
import { MoneyInput } from "@/components/MoneyInput";
import { Tabs,TabsList,TabsTrigger,TabsContent } from "@/components/ui/tabs";
import { Dialog,DialogContent,DialogTitle,DialogHeader } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuLabel } from "@/components/ui/dropdown-menu";
import { workbook } from "@/lib/sales-xlsx";
import { ChevronDown, Download } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
const salesViews = [["all", "전체"], ["route", "경로별"], ["category", "고객구분별"], ["service", "시술별"], ["care", "관리별"], ["art", "아트별"]] as const;
type SalesView = typeof salesViews[number][0];
type SettlementGrouping = "route" | "service" | "care" | "art";

export function AdminBusinessReview(){
 const [tab, setTab] = useState("sales");
 const [salesView, setSalesView] = useState<SalesView>("all");
 const {data:me}=useQuery(meQuery);const admin=me?.role==="admin";
 const [from,setFrom]=useState(format(startOfMonth(new Date()),"yyyy-MM-dd")),[to,setTo]=useState(format(new Date(),"yyyy-MM-dd"));
 const [period,setPeriod]=useState<ReviewPeriod|null>(null),[timeStaff,setTimeStaff]=useState(""),[workStaff,setWorkStaff]=useState("");
 const [route,setRoute]=useState("");
 const routesLookup=useQuery({...bookingRoutesQuery,enabled:admin});
 const routes=routesLookup.data;
 const routeOptions=[{value:"",label:"전체 경로"},{value:"unassigned",label:"미지정"},...(routes??[]).map(item=>({value:item.id,label:item.name}))];
 const [category,setCategory]=useState("");
 const categoriesLookup=useQuery({...categoriesQuery,enabled:admin});
 const categories=categoriesLookup.data;
 const employeesLookup=useQuery({...employeesQuery,enabled:admin});
 const employees=employeesLookup.data;
 const overview=useQuery({queryKey:["admin-business-overview",period],enabled:admin&&!!period,queryFn:async()=>{const {data,error}=await supabase.rpc("admin_business_overview",{_from:period!.from,_to:period!.to});if(error)throw error;return data as unknown as AdminOverview;}});
 const filteredSales=useQuery({queryKey:["admin-sales-by-route-category",period,route],enabled:admin&&tab==="sales"&&!!(route&&period),queryFn:async()=>{
  const {data,error}=await supabase.rpc("admin_sales_by_route_category",{_from:period!.from,_to:period!.to,...routeArgs(route)});
  if(error)throw error;
  return data as unknown as AdminOverview["sales"];
 }});
 const {data:metricLabels}=useQuery({...workMetricLabelsQuery,enabled:admin&&!!period});
 if(!admin)return <p>ADMIN은 최고관리자만 열람할 수 있습니다.</p>;
 const valid=!!from&&!!to&&from<=to;
 const ensurePeriod=()=>{if(!period&&valid)setPeriod({from,to});};
 const salesResult=route?filteredSales:overview;
 const sales=(route?filteredSales.data:overview.data?.sales)??[];
 const visibleSales=sales.filter(row=>!category||row.category===category);
 const categoryNames=Array.from(new Set([...(categories??[]).map(item=>item.name),...(overview.data?.sales??[]).map(row=>row.category)].filter(name=>name!=="미지정")));
 const times=(overview.data?.times??[]).filter(r=>!timeStaff||r.employee_id===timeStaff),work=(overview.data?.work??[]).filter(r=>!workStaff||r.employee_id===workStaff);
 const extraKeys=WORK_EXTRA_KEYS.filter(key=>workMetricLabel(metricLabels,key,""));
 const keys=["shot","video","feed","sponsored","youtube","dm","dmr","dm_confirmed","dm_visited",...extraKeys] as const;
 const labels=[...WORK_PRIMARY_ITEMS,...WORK_CHECK_ITEMS,...extraKeys.map(key=>[key,""] as const)].map(([key,label])=>workMetricLabel(metricLabels,key,label));
 const selector=(value:string,set:(value:string)=>void,label:string)=><label className="text-sm">직원선택<select aria-label={label} className="ml-2 h-10 rounded border bg-background px-2" value={value} onChange={e=>set(e.target.value)}><option value="">전체 직원</option>{employees?.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>;
 return <section className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-semibold">ADMIN · 운영 검토</h2><div className="flex flex-wrap items-center gap-2">
   <div role="group" aria-label="매출 조회 구분" className="flex flex-wrap gap-1">
    {salesViews.map(([view,label])=>{
     const inSales=tab==="sales"||tab==="settlements";
     const active=view==="category"?inSales&&!!category:
      view==="route"?inSales&&(!!route||(tab==="settlements"&&salesView==="route")):
      tab==="settlements"&&salesView===view&&!(view==="all"&&(route||category));
     const activate=()=>{
      ensurePeriod();
      const preserveKind=tab==="settlements"&&(salesView==="service"||salesView==="care"||salesView==="art");
      if(view==="category"){setTab("settlements");return;}
      if(view==="all"){setRoute("");setCategory("");}
      if(view!=="route"||!preserveKind)setSalesView(view);
      setTab("settlements");
     };
     if(view==="route")return <AdminFilterMenu key={view} label={label} active={active} onOpen={activate} value={route} onChange={setRoute} pending={routesLookup.isPending} failed={!!routesLookup.error} options={routeOptions}/>;
     if(view==="category")return <AdminFilterMenu key={view} label={label} active={active} onOpen={activate} value={category} onChange={setCategory} pending={categoriesLookup.isPending} failed={!!categoriesLookup.error} options={[{value:"",label:"전체 고객구분"},{value:"미지정",label:"선택 안 함"},...categoryNames.map(name=>({value:name,label:name}))]}/>;
     return <Button key={view} type="button" size="sm" variant={active?"default":"outline"} aria-pressed={active} onClick={activate}>{label}</Button>;
    })}
    <AdminFilterMenu label="직원선택" active={tab==="time-log"} onOpen={()=>{ensurePeriod();setTab("time-log");}} value={timeStaff} onChange={setTimeStaff} pending={employeesLookup.isPending} failed={!!employeesLookup.error} options={[{value:"",label:"전체 직원"},...(employees??[]).map(employee=>({value:employee.id,label:employee.name}))]}/>

   </div>
   <BookingRouteManager/>
  </div></div>
 <Tabs className="space-y-4" value={tab} onValueChange={value=>{if(value==="settlements")ensurePeriod();setTab(value);}}><TabsList className="grid h-auto w-full grid-cols-3 gap-1 sm:grid-cols-4"><TabsTrigger value="sales">판매</TabsTrigger><TabsTrigger value="time-log">TIME LOG</TabsTrigger><TabsTrigger value="work-log">WORK LOG</TabsTrigger><TabsTrigger value="settlements">매출</TabsTrigger></TabsList>
 <form onSubmit={e=>{e.preventDefault();if(valid)setPeriod({from,to});}} className="flex flex-wrap items-end gap-3 rounded-lg border bg-muted/30 p-3"><label className="w-full min-w-0 text-sm sm:w-44">조회 시작일<Input aria-label="ADMIN 조회 시작일" type="date" required value={from} onChange={e=>setFrom(e.target.value)}/></label><label className="w-full min-w-0 text-sm sm:w-44">조회 종료일<Input aria-label="ADMIN 조회 종료일" type="date" required value={to} onChange={e=>setTo(e.target.value)}/></label><Button disabled={!valid}>기간 조회</Button>{from&&to&&from>to&&<p className="w-full text-sm text-destructive" role="alert">시작일이 종료일보다 늦습니다. 연도와 날짜를 확인해 주세요.</p>}</form>
 {(tab==="settlements"||tab==="sales")&&route&&<p className="text-sm">경로 {route==="unassigned"?"미지정":routes?.find(item=>item.id===route)?.name}</p>}
 {(tab==="settlements"||tab==="sales")&&category&&<p className="text-sm">고객구분 {category==="미지정"?"선택 안 함":category}</p>}
 {tab==="time-log"&&timeStaff&&<p className="text-sm">직원명 {employees?.find(employee=>employee.id===timeStaff)?.name}</p>}
 {period&&<p className="text-sm font-medium">조회 기간: {period.from} ~ {period.to}</p>}
 {period&&<>{overview.error&&<p role="alert">운영 집계를 불러오지 못했습니다.</p>}{overview.isPending&&<p>운영 집계를 불러오는 중입니다.</p>}</>}
 {!period&&<p className="rounded border p-6 text-sm text-muted-foreground">기간을 설정한 뒤 ‘기간 조회’를 눌러 주세요.</p>}
 <TabsContent value="sales" className="space-y-5">{period&&<>
 <SalesRouteFilter route={route} onRouteChange={setRoute} routeOptions={routeOptions}/>
 <ProductSalesReport key={JSON.stringify([period,route])} from={period.from} to={period.to} adminRoute={route}/>
 <details className="space-y-3"><summary className="cursor-pointer text-sm font-semibold">고객구분별 판매</summary><Tabs key={JSON.stringify([route,category])} defaultValue="totals"><ReviewDetailTabs label="고객구분별 매출 보기"/><TabsContent value="entries"><SalesEntries key={period.from+period.to} period={period} scope="category" route={route} category={category}/></TabsContent><TabsContent value="totals">
 <section className="space-y-2 rounded border p-3"><h3 className="font-semibold">판매 · 고객구분</h3><div className="rounded bg-muted p-3 font-semibold">{category?"선택 구분 매출(원화)":"전체 매출(원화)"}  {salesResult.data?`${won(visibleSales.reduce((s,r)=>s+Number(r.cost??0),0))}원`:"—"}</div><p className="text-xs text-muted-foreground">예약 매출은 결제일 기준 수납(원)의 합계입니다. 예약 외 상품 판매는 판매금액을 사용합니다. 고객구분은 현재 설정 기준입니다.</p><div className="overflow-x-auto"><table className="w-full min-w-[600px] text-sm"><thead className="bg-muted"><tr>{["고객구분","고객 수","매출(원)","원화 결제(원)","엔","달러","위엔"].map(t=><th key={t} className="p-2 text-right first:text-left">{t}</th>)}</tr></thead><tbody>{visibleSales.map(r=><tr key={r.category} className="border-b"><th className="p-2 text-left">{r.category}</th>{[r.customers,r.cost,r.collected,r.jpy,r.usd,r.cny].map((n,i)=><td key={i} className="p-2 text-right">{won(n)}</td>)}</tr>)}</tbody></table></div>{salesResult.error&&<p role="alert">판매 내역을 불러오지 못했습니다.</p>}{salesResult.isPending&&<p>판매 내역을 불러오는 중입니다.</p>}{salesResult.data&&visibleSales.length===0&&<p className="text-sm text-muted-foreground">조회 기간에 해당 고객구분의 판매 내역이 없습니다.</p>}</section>
 </TabsContent></Tabs></details></>}</TabsContent>
 <TabsContent value="time-log">{period&&<Tabs key={timeStaff} defaultValue="totals"><ReviewDetailTabs label="근무시간 보기"/><TabsContent value="entries"><TimeEntries key={period.from+period.to} period={period} employee={timeStaff} employees={employees??[]}/></TabsContent><TabsContent value="totals">
 <section className="space-y-2 rounded border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">TIME LOG</h3></div><p className="rounded bg-muted p-3 font-semibold">전체시간 합산 · {overview.data?minutesText(times.reduce((s,r)=>s+Number(r.minutes),0)):"—"}</p>{overview.data&&times.length===0&&<p className="text-sm text-muted-foreground">조회 기간에 근무 기록이 없습니다.</p>}{times.map(r=><p key={r.employee_id} className="flex justify-between text-sm"><span>{r.name}</span><span>{minutesText(Number(r.minutes))}</span></p>)}</section>
 </TabsContent></Tabs>}</TabsContent>
 <TabsContent value="work-log">{period&&<>
 <section className="space-y-2 rounded border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">WORK LOG</h3>{selector(workStaff,setWorkStaff,"ADMIN WORK LOG 직원")}</div><p className="text-xs text-muted-foreground">일별 기록은 조회 기간으로 집계합니다. 기존 월간 기록은 조회 기간과 겹치는 월의 전체 건수를 포함합니다.</p><div className="overflow-x-auto"><table className="w-full min-w-[1000px] text-sm"><thead className="bg-muted"><tr><th className="p-2 text-left">직원</th>{labels.map((t,i)=><th key={i} className="p-2 text-right">{t}</th>)}</tr></thead><tbody>{overview.data&&work.length===0&&<tr><td colSpan={keys.length+1} className="p-2">조회 기간에 업무 기록이 없습니다.</td></tr>}{work.map(r=><tr key={r.employee_id} className="border-b"><th className="p-2 text-left">{r.name}</th>{keys.map(k=><td key={k} className="p-2 text-right">{won(r[k])}</td>)}</tr>)}<tr className="bg-muted font-semibold"><th className="p-2 text-left">합계(건)</th>{keys.map(k=><td key={k} className="p-2 text-right">{won(work.reduce((s,r)=>s+Number(r[k]??0),0))}</td>)}</tr></tbody></table></div></section></>}</TabsContent>
 <TabsContent value="settlements">{period&&<>
  <RouteCollections periodReady={period.from===from&&period.to===to} key={`${period.from}-${period.to}-${salesView}`} period={period} grouping={salesView==="service"||salesView==="care"||salesView==="art"?salesView:"route"} route={route} onRouteChange={setRoute} routeOptions={routeOptions} category={category}/>
  <ProductSalesReport key={JSON.stringify([period,route])} from={period.from} to={period.to} adminRoute={route} settlement/>
 </>}</TabsContent></Tabs></section>;
}
function AdminFilterMenu({label,active,onOpen,value,onChange,pending,failed,options}:{
 label:string;active:boolean;onOpen:()=>void;value:string;onChange:(value:string)=>void;
 pending:boolean;failed:boolean;options:{value:string;label:string}[];
}){
 return <DropdownMenu onOpenChange={open=>{if(open)onOpen();}}>
  <DropdownMenuTrigger asChild>
   <Button type="button" size="sm" variant={active?"default":"outline"}>{label}<ChevronDown aria-hidden className="ml-1 size-4"/></Button>
  </DropdownMenuTrigger>
  <DropdownMenuContent align="start" className="max-h-[min(65vh,var(--radix-dropdown-menu-content-available-height))] min-w-48 overflow-y-auto">
   {pending&&<DropdownMenuLabel>목록을 불러오는 중입니다.</DropdownMenuLabel>}
   {failed&&<DropdownMenuLabel>목록을 불러오지 못했습니다.</DropdownMenuLabel>}
   <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
    {options.map(option=><DropdownMenuRadioItem key={option.value} value={option.value}>{option.label}</DropdownMenuRadioItem>)}
   </DropdownMenuRadioGroup>
  </DropdownMenuContent>
 </DropdownMenu>;
}

function RouteCollections({period,periodReady,grouping,route,onRouteChange,routeOptions,category}:{period:ReviewPeriod;periodReady:boolean;grouping:SettlementGrouping;route:string;onRouteChange:(route:string)=>void;routeOptions:{value:string;label:string}[];category:string}){
 const [exporting,setExporting]=useState(false);
 const [kind,setKind]=useState<string>(grouping === "route" ? "" : grouping);const [editing,setEditing]=useState<SettlementReview|null|undefined>(undefined);
 const report=useQuery({queryKey:["admin-route-collections",period,route,kind,category],queryFn:async()=>{const {data,error}=await supabase.rpc("admin_filtered_collections",{_from:period.from,_to:period.to,...routeArgs(route),...(kind?{_kind:kind}:{}),...(category?{_category:category}:{})});if(error)throw error;return data as unknown as SettlementReview[];}});
 const rows=(report.data??[]).filter(row=>
  Number(row.cost??0)!==0 || Number(row.collected)!==0 || Number(row.jpy)!==0 || Number(row.usd)!==0 || Number(row.cny)!==0 ||
  (!category && !!row.record_id)
 );
 const amountKeys=category?(["cost","collected"] as const):(["cost","collected","amount","completed"] as const);
 const totals=(items:SettlementReview[],key:"card"|"krw"|"bank"|"bank_jpy"|"cost"|"collected"|"amount"|"completed"|"jpy"|"usd"|"cny")=>won(items.reduce((sum,row)=>sum+Number(row[key]??0),0));
 const orderedRows=[...rows].sort((a,b)=>grouping==="route"?a.route_name.localeCompare(b.route_name,"ko"):Number(b.kind===grouping)-Number(a.kind===grouping)||a.route_name.localeCompare(b.route_name,"ko"));
 return <section className="space-y-3">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <h3 className="text-lg font-semibold">매출·정산</h3>
   <Button type="button" disabled={exporting||!periodReady||!report.data||report.isFetching||!!report.error} onClick={async()=>{
    setExporting(true);
    try {
     await exportSales(period,route,routeOptions.find(o=>o.value===route)?.label??"선택 경로",category,kind,orderedRows);
    } catch {
     toast.error("엑셀 다운로드에 실패했습니다. 기간을 다시 조회한 후 시도해 주세요.");
    } finally { setExporting(false); }
   }}><Download aria-hidden="true"/>{exporting?"엑셀 준비 중…":"엑셀 다운로드"}</Button>
   {!periodReady&&<p className="text-sm">변경한 날짜로 기간 조회 후 다운로드해 주세요.</p>}
   {report.data && <div className="ml-auto text-right">
     <p className="font-semibold">{route || kind || category ? "선택 조건" : "전체"} 매출 합계 (수납(원) 기준) {totals(rows,"cost")}원</p>
     {!category && <p className="text-sm">정산 {totals(rows,"amount")}원 · 정산완료 {totals(rows,"completed")}원</p>}
     <p className="text-sm">카드 수납 {totals(rows,"card")}원</p>
     <p className="text-sm">현금 수납 {totals(rows,"krw")}원</p>
     <p className="text-sm">계좌 수납 {totals(rows,"bank")}원{rows.some(row => Number(row.bank_jpy)) && ` · ${totals(rows,"bank_jpy")}엔`}</p>
   </div>}
  </div>
  <SalesFilters includeArt {...{grouping,kind,setKind,route,onRouteChange,routeOptions}}/>
  {!category && <details className="rounded-lg border p-3">
   <summary className="cursor-pointer font-medium">정산 · 항목별 합계</summary>
   {report.isPending && <p className="mt-3 text-sm">정산을 불러오는 중입니다.</p>}
   {report.error && <p className="mt-3 text-sm" role="alert">정산을 불러오지 못했습니다.</p>}
   {report.data && <table className="mt-3 w-full text-sm tabular-nums">
    <thead className="bg-muted"><tr>
     <th scope="col" className="p-2 text-left">구분</th>
     <th scope="col" className="p-2 text-right">매출(원)</th>
     <th scope="col" className="p-2 text-right">정산(원)</th>
     <th scope="col" className="p-2 text-right">정산완료(원)</th>
    </tr></thead>
    <tbody>{PAYMENT_KINDS.filter(([key])=>key!=="product" && (!kind || key===kind)).map(([key,label])=>{
     const subtotal=rows.filter(row=>row.kind===key);
     return <tr key={key} className="border-b">
      <th scope="row" className="p-2 text-left">{label}</th>
      <td className="p-2 text-right">{totals(subtotal,"cost")}</td>
      <td className="p-2 text-right">{totals(subtotal,"amount")}</td>
      <td className="p-2 text-right">{totals(subtotal,"completed")}</td>
     </tr>;
    })}</tbody>
   </table>}
  </details>}
  <SalesEntries key={JSON.stringify([period,kind,route,category])} period={period} scope="settlement" route={route} category={category} kind={kind}/>
  <details className="rounded-lg border p-3"><summary className="cursor-pointer font-medium">합계 · 경로 및 시술/관리/아트별</summary><div className="mt-3 space-y-3"><div className="flex flex-wrap items-end gap-2">{!category&&<Button type="button" variant="outline" onClick={()=>setEditing(null)}>정산 기록 추가</Button>}</div><p className="text-xs text-muted-foreground">{category?"수납은 선택한 고객구분의 결제일 기준입니다.":"수납은 결제일 기준 자동 집계입니다. 정산·정산완료(원)·메모는 직접 저장하며, 선택한 시작일·종료일이 같은 기간의 기록을 표시합니다."}</p>
 {report.error&&<p role="alert">경로별 내역을 불러오지 못했습니다.</p>}{report.isPending&&<p>정산을 불러오는 중입니다.</p>}<div className="overflow-x-auto"><table className="w-full min-w-[1050px] text-sm"><thead className="bg-muted"><tr>{["경로","구분","매출(원)","원화 결제(원)",...(category?[]:["정산(원)","정산완료(원)","메모","작성"])].map(t=><th key={t} className={["매출(원)","수납(원)","정산(원)","정산완료(원)"].includes(t)?"p-2 text-right":"p-2 text-left"}>{t}</th>)}</tr></thead><tbody>{orderedRows.map((r,index)=><Fragment key={`${r.route_id??"none"}-${r.kind}`}>{grouping!=="route"&&orderedRows[index-1]?.kind!==r.kind&&<tr className="bg-muted/60"><th colSpan={2} className="p-2 text-left">{PAYMENT_KINDS.find(([key])=>key===r.kind)?.[1]} 소계</th>{amountKeys.map(k=><td key={k} className="p-2 text-right">{totals(rows.filter(item=>item.kind===r.kind),k)}</td>)}{!category&&<td colSpan={2}/>}</tr>}<tr key={`${r.route_id??"none"}-${r.kind}`} className="border-b align-top"><td className="p-2">{r.route_name}</td><td className="p-2">{PAYMENT_KINDS.find(([key])=>key===r.kind)?.[1]}</td><td className="p-2 text-right">{won(r.cost??0)}</td><td className="p-2 text-right">{won(r.collected)}{(Number(r.jpy)>0||Number(r.usd)>0||Number(r.cny)>0)&&<p className="text-xs text-muted-foreground">엔 {won(r.jpy)} / 달러 {won(r.usd)} / 위엔 {won(r.cny)}</p>}</td>{!category&&<><td className="p-2 text-right">{won(r.amount)}</td><td className="p-2 text-right">{won(r.completed)}</td><td className="max-w-64 whitespace-pre-wrap p-2">{r.memo||"—"}</td><td className="p-2"><Button type="button" variant="outline" size="sm" onClick={()=>setEditing(r)}>수정</Button></td></>}</tr></Fragment>)}<tr className="bg-muted font-semibold"><th className="p-2" colSpan={2}>합계</th>{amountKeys.map(k=><td key={k} className="p-2 text-right">{totals(rows,k)}{k==="collected"&&rows.some(r=>Number(r.jpy)||Number(r.usd)||Number(r.cny))&&<p className="text-xs">엔 {totals(rows,"jpy")} / 달러 {totals(rows,"usd")} / 위엔 {totals(rows,"cny")}</p>}</td>)}{!category&&<td colSpan={2}/>}</tr></tbody></table></div>{report.data&&rows.length===0&&<p>해당 기간에 내역이 없습니다.</p>}{editing!==undefined&&<SettlementEditor period={period} row={editing} defaultKind={kind||"service"} onClose={()=>setEditing(undefined)}/>}</div></details></section>;
}
function SettlementEditor({period,row,defaultKind,onClose}:{period:ReviewPeriod;row:SettlementReview|null;defaultKind:string;onClose:()=>void}){
 const {data:routes}=useQuery(bookingRoutesQuery);const qc=useQueryClient();const [id]=useState(()=>row?.record_id??crypto.randomUUID()),[event]=useState(()=>crypto.randomUUID());
 const [route,setRoute]=useState(row?.route_id??""),[kind,setKind]=useState(row?.kind??defaultKind),[amount,setAmount]=useState(Number(row?.amount??0)),[completed,setCompleted]=useState(Number(row?.completed??0)),[memo,setMemo]=useState(row?.memo??""),[busy,setBusy]=useState(false);
 async function save(e:React.FormEvent){e.preventDefault();if(busy)return;setBusy(true);try{const {error}=await supabase.rpc("save_admin_settlement",{_id:id,_event:event,_from:period.from,_to:period.to,_route:route||null,_kind:kind,_amount:amount,_completed:completed,_memo:memo,_version:row?.version??0});if(error)throw error;await qc.invalidateQueries({queryKey:["admin-route-collections"]});toast.success("정산을 저장했습니다.");onClose();}catch(e){toast.error(dbErrorMessage(e));}finally{setBusy(false);}}
 return <Dialog open onOpenChange={open=>!open&&!busy&&onClose()}><DialogContent><DialogHeader><DialogTitle>기간별 정산 작성</DialogTitle></DialogHeader><p className="text-sm">{period.from} ~ {period.to}</p><form onSubmit={save} className="space-y-3"><select aria-label="정산 작성 경로" className="h-10 w-full rounded border bg-background px-2" disabled={!!row||busy} value={route} onChange={e=>setRoute(e.target.value)}><option value="">미지정</option>{routes?.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select><select aria-label="정산 작성 구분" className="h-10 w-full rounded border bg-background px-2" disabled={!!row||busy} value={kind} onChange={e=>setKind(e.target.value)}><option value="service">시술</option><option value="care">관리</option><option value="art">아트</option></select><label className="block text-sm">정산(원)<MoneyInput aria-label="정산 금액" value={amount} onValueChange={setAmount} disabled={busy}/></label><label className="block text-sm">정산완료(원)<MoneyInput aria-label="정산완료 금액" value={completed} onValueChange={setCompleted} disabled={busy}/></label><label className="block text-sm">메모<Textarea aria-label="정산 메모" maxLength={1000} value={memo} disabled={busy} onChange={e=>setMemo(e.target.value)}/></label><Button disabled={busy}>정산 저장</Button></form></DialogContent></Dialog>;
}

function ReviewDetailTabs({label}:{label:string}) {
 return <TabsList aria-label={label}><TabsTrigger value="totals">합계</TabsTrigger><TabsTrigger value="entries">상세 내용</TabsTrigger></TabsList>;
}

type SaleEntry = Database["public"]["Functions"]["admin_sales_entries"]["Returns"][number];

async function exportSales(period:ReviewPeriod, route:string, routeLabel:string, category:string, kind:string, rows?:SettlementReview[]) {
 const performance=rows===undefined;
 const entries:SaleEntry[]=[];
 const seen=new Set<string>();
 const filter=kind==="service"||kind==="care"||kind==="art"?{_kind:kind as "service"|"care"|"art"}:{};
 for(let offset=0;;offset+=30){
  const {data,error}=await supabase.rpc("admin_sales_entries",{
   _scope:performance?"performance":"settlement",_from:period.from,_to:period.to,_offset:offset,
   ...routeArgs(route),...filter,...(category?{_category:category}:{}),
  });
  if(error||!data)throw new Error("Failed to fetch sales");
  for(const entry of data){
   if(seen.has(entry.entry_id))throw new Error("Sales changed during export");
   seen.add(entry.entry_id);
   entries.push(entry);
  }
  if(data.length<30)break;
 }
 if(!entries.length&&!rows?.length){toast.info("조회 기간에 다운로드할 매출 내역이 없습니다.");return;}
 const label=(value:string)=>PAYMENT_KINDS.find(([key])=>key===value)?.[1]||value;
 const detail=entries.map((e,i)=>{
  const lines=e.payment_rows as unknown as PaymentLine[];
  const descriptions=(key:string)=>lines.filter(l=>l.kind===key&&l.description).map(l=>l.description).join(" · ");
  return [i+1,e.paid_on,e.customer_name??"",e.route_name??"",
   !kind||kind==="service"?e.service_content??"":"",
   !kind||kind==="care"?e.care_content??"":"",
   descriptions("art"),descriptions("product"),e.payment_memo??"",
   ...MONEY_COLUMNS.map(([key])=>lines.reduce((sum,l)=>sum+Number(l[key]??0),0)),
   lines.map(l=>label(l.kind)+" · "+MONEY_COLUMNS.filter(([k])=>Number(l[k])).map(([k,name])=>name+" "+won(l[k])).join(" / ")).join("\n")];
 });
 const values=(items:SettlementReview[])=>[
  ...MONEY_COLUMNS.map(([key])=>items.reduce((sum,r)=>sum+Number(r[key]??0),0)),
  ...(category?[]:[...(["amount","completed"] as const).map(k=>items.reduce((sum,r)=>sum+Number(r[k]??0),0))])
 ];
 const headers=MONEY_COLUMNS.map(([key,name])=>key==="krw"?"현금(원)":name);
 const file=workbook([
  {name:performance?"성과 상세":"매출 상세",widths:[8,16,24,18,36,36,36,30,42,...headers.map(()=>16),56],rows:[
   ["NO","결제일","고객 이름","경로","시술 내용","관리 내용","아트 내용","제품","메모",...headers,"항목별 수납 내역"],...detail]},
  ...(rows?[{name:"매출 정산",widths:[30,25,...headers.map(()=>16),17,17,40],rows:[
   ["조회 기간",period.from+" ~ "+period.to],["경로",routeLabel],["고객구분",category||"전체"],["내용",label(kind)||"전체"],[],
   ["경로","구분",...headers,...(category?[]:["정산(원)","정산완료(원)","메모"])],
   ...rows.map(r=>[r.route_name??"",label(r.kind),...values([r]),...(category?[]:[r.memo??""])]),
   ["합계","",...values(rows)]]}]:[]),
 ]);
 const link=document.createElement("a");
 link.href=URL.createObjectURL(file);
 link.download=(performance?"ScheduleHK_성과_":"ScheduleHK_매출_")+period.from+"_"+period.to+".xlsx";
 document.body.appendChild(link);
 link.click();
 link.remove();
 setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}

function routeArgs(route:string) {
 return route==="unassigned"?{_unassigned:true}:route?{_route:route}:{};
}

function SalesRouteFilter({route,onRouteChange,routeOptions}:{
 route:string;onRouteChange:(route:string)=>void;routeOptions:{value:string;label:string}[];
}) {
 const filterLabelClass = buttonVariants({ size: "sm", className: "pointer-events-none" });
 return <label className="flex items-center gap-2 text-sm"><span className={filterLabelClass}>경로</span><select aria-label="매출 경로" className="h-10 rounded border bg-background px-2" value={route} onChange={e=>onRouteChange(e.target.value)}>{routeOptions.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
}

function SalesFilters({grouping,kind,setKind,route,onRouteChange,routeOptions,includeArt=false,showRoute=true}:{
 grouping:SettlementGrouping;includeArt?:boolean;showRoute?:boolean;kind:string;setKind:(kind:string)=>void;route:string;onRouteChange:(route:string)=>void;routeOptions:{value:string;label:string}[];
}) {
 const filterLabelClass = buttonVariants({ size: "sm", className: "pointer-events-none" });
 return <div className="flex flex-wrap items-end gap-2"><label className="flex items-center gap-2 text-sm"><span className={filterLabelClass}>내용</span><select aria-label="매출 내용" className="h-10 rounded border bg-background px-2" value={kind} onChange={e=>setKind(e.target.value)}>{grouping==="route"&&<option value="">{includeArt?"전체":"시술·관리 전체"}</option>}{(grouping==="route"||grouping==="service")&&<option value="service">시술</option>}{(grouping==="route"||grouping==="care")&&<option value="care">관리</option>}{includeArt&&(grouping==="route"||grouping==="art")&&<option value="art">아트</option>}</select></label>{showRoute&&<SalesRouteFilter {...{route,onRouteChange,routeOptions}}/>}</div>;
}

export function PerformanceReview({ selectedRoute, initialPeriod, internalPreview = false }: { selectedRoute?: string; initialPeriod?: ReviewPeriod; internalPreview?: boolean } = {}) {
 const {data:me}=useQuery(meQuery);
 const [from,setFrom]=useState(()=>initialPeriod?.from || format(startOfMonth(new Date()),"yyyy-MM-dd"));
 const [to,setTo]=useState(()=>initialPeriod?.to || format(new Date(),"yyyy-MM-dd"));
 const [period,setPeriod]=useState<ReviewPeriod>({from,to});
 const [kind,setKind]=useState("");
 const [exporting,setExporting]=useState(false);
 const [routeChoice,setRoute]=useState("");
 const route=selectedRoute ?? routeChoice;
 const allowed=me?.role==="admin"||me?.role==="internal";
 const {data:routes,error:routesError}=useQuery({...bookingRoutesQuery,enabled:allowed});
 if(!allowed)return null;
 const routeOptions=[{value:"",label:"전체 경로"},{value:"unassigned",label:"미지정"},...(routes??[]).map(item=>({value:item.id,label:item.name}))];
 const preview=internalPreview && me.role==="admin";
 const valid=!!from&&!!to&&from<=to;
 const canExport=me.role==="admin"&&!preview&&selectedRoute===undefined;
 const periodReady=from===period.from&&to===period.to;
 return <section className="space-y-4">
  <h2 className="text-xl font-semibold">{selectedRoute!==undefined?"매출 상세":(me.role==="internal" || preview)?"내 성과":"성과"}</h2>
  <form className="flex flex-wrap items-end gap-3" onSubmit={event=>{event.preventDefault();if(valid)setPeriod({from,to});}}>
   <label className="grid gap-1 text-sm">시작일<Input type="date" required value={from} max={to} onChange={event=>setFrom(event.target.value)}/></label>
   <label className="grid gap-1 text-sm">종료일<Input type="date" required value={to} min={from} onChange={event=>setTo(event.target.value)}/></label>
   <Button type="submit" disabled={!valid}>기간 조회</Button>
   {canExport&&<Button type="button" variant="outline" disabled={exporting||!periodReady||!valid} onClick={async()=>{
    setExporting(true);
    try {
     await exportSales(period,route,routeOptions.find(o=>o.value===route)?.label??"선택 경로","",kind);
    } catch {
     toast.error("엑셀 다운로드에 실패했습니다. 기간을 다시 조회한 후 시도해 주세요.");
    } finally { setExporting(false); }
   }}><Download aria-hidden="true"/>{exporting?"엑셀 준비 중…":"엑셀 다운로드"}</Button>}
   {canExport&&!periodReady&&<p className="w-full text-sm">{valid?"변경한 날짜로 기간 조회 후 다운로드해 주세요.":"시작일과 종료일을 확인해 주세요."}</p>}
  </form>
  {selectedRoute===undefined && <SalesFilters grouping="route" includeArt {...{kind,setKind,route,routeOptions}} onRouteChange={setRoute}/>}
  {routesError&&<p role="alert">경로를 불러오지 못했습니다.</p>}
  <SalesEntries key={JSON.stringify([period,route,kind,me.role,preview])} {...{period,route,kind}} scope="settlement" hideTotal routeDetails={preview || me.role==="internal"} readOnly={preview || me.role==="internal"} compact={preview || selectedRoute!==undefined} adminTotal={!preview && me.role==="admin" && selectedRoute!==undefined}/>
 </section>;
}

export function SalesEntries({period,scope,route="",category="",kind="",hideTotal=false,readOnly=false,previewStaff,routeStaff,compact=false,adminTotal=false,routeDetails=false}:{
 period:ReviewPeriod;scope:"category"|"settlement";route?:string;category?:string;kind?:string;hideTotal?:boolean;readOnly?:boolean;previewStaff?:string | undefined;routeStaff?:string | undefined;compact?:boolean;adminTotal?:boolean;routeDetails?:boolean;
}) {
 const [page,setPage]=useState(0);
 const showMemo = !compact && !previewStaff && !routeStaff && !routeDetails;
 const totals=useQuery({
  queryKey:["admin-route-collections",period,route,kind,category],
  enabled:adminTotal,
  queryFn:async()=>{
   const {data,error}=await supabase.rpc("admin_filtered_collections",{_from:period.from,_to:period.to,...routeArgs(route),...(kind?{_kind:kind}:{}),...(category?{_category:category}:{})});
   if(error)throw error;
   return data as unknown as SettlementReview[];
  },
 });
 const entries=useQuery({queryKey:["admin-sales-entries",period,scope,hideTotal,route,category,kind,page,previewStaff,routeStaff,routeDetails],queryFn:async()=>{
  const contentKind = kind==="service" ? "service" : kind==="care" ? "care" : scope==="settlement"&&kind==="art" ? "art" : null;
  const args: { _from: string; _to: string; _offset: number; _kind?: "service" | "care" | "art" } = {
   _from:period.from,_to:period.to,_offset:page*30,
   ...(contentKind ? {_kind:contentKind} : {}),
  } as const;
  if (routeStaff) {
   const {data,error}=await supabase.rpc("personal_sales_report_by_route", {...args, ...routeArgs(route), ...(previewStaff ? {_preview_staff:previewStaff} : {})});
   if(error)throw error;
   return data as unknown as {entries:Database["public"]["Functions"]["admin_sales_entries"]["Returns"]};
  }
  const {data,error}=await supabase.rpc("admin_sales_entries",{
     ...args,_scope:routeDetails?"route_details":hideTotal?"performance":scope,
     ...(previewStaff ? {_preview_staff:previewStaff} : routeArgs(route)),
     ...(category?{_category:category}:{}),
   });
  if(error)throw error;
  return {entries:data};
 }});
 return <section className="space-y-3">
  {adminTotal && totals.isPending && <p role="status">총매출을 불러오는 중입니다.</p>}
  {adminTotal && totals.error && <p role="alert">총매출을 불러오지 못했습니다.</p>}
  {adminTotal && totals.data && <p className="font-semibold">총매출 (수납(원) 기준) {won(totals.data.reduce((sum,row)=>sum+Number(row.cost??0),0))}원</p>}
  <p className="text-sm text-muted-foreground">결제일 기준 매출 상세</p>
  {entries.isPending&&<p>상세 내역을 불러오는 중입니다.</p>}
  {entries.error&&<p role="alert">매출 상세 내역을 불러오지 못했습니다.</p>}
  {entries.data?.entries.length===0&&<p>조회 기간에 매출 상세 내역이 없습니다.</p>}
  {entries.data&&entries.data.entries.length>0&&<div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm">
   <thead className="bg-muted"><tr>{scope==="settlement"&&<th scope="col" className="w-12 p-2 text-center">NO</th>}{["결제일","고객 이름",...(scope==="category"?["고객구분"]:[]),"경로","시술 내용","관리 내용",...(scope==="settlement"?["아트 내용"]:[]),...(showMemo?[scope==="category"?"제품·메모":"메모"]:[]),...(scope==="settlement"?["수납(원)"]:[]),...(!compact?["수납 방법"]:[])].map(label=><th key={label} className={label==="수납(원)"||label==="수납 방법"?"p-2 text-right":"p-2 text-left"}>{label}</th>)}</tr></thead>
   <tbody>{entries.data.entries.map((entry,index)=>{
    const lines=entry.payment_rows as unknown as PaymentLine[];
    return <tr key={entry.entry_id} className="border-b align-top">
     {scope==="settlement"&&<td className="p-2 text-center tabular-nums">{page*30+index+1}</td>}
     <td className="whitespace-nowrap p-2">{entry.paid_on}</td>
     <td className="p-2">{entry.reservation_id&&!readOnly?<Link className="underline" to="/reservations/new" search={{id:entry.reservation_id}}>{entry.customer_name}</Link>:entry.customer_name}</td>
     {scope==="category"&&<td className="p-2">{entry.category}</td>}<td className="p-2">{entry.route_name}</td>
     <td className="whitespace-pre-wrap p-2">{((!kind||kind==="service")&&entry.service_content)||"—"}</td>
     <td className="whitespace-pre-wrap p-2">{((!kind||kind==="care")&&entry.care_content)||"—"}</td>
     {scope==="settlement"&&<td className="whitespace-pre-wrap p-2">{lines.filter(line=>line.kind==="art"&&line.description?.trim()).map(line=>line.description).join(" · ")||"—"}</td>}
     {showMemo&&<td className="whitespace-pre-wrap p-2">
      {lines.filter(line=>line.kind==="product"&&line.description).map((line,i)=><p key={i}>제품 · {line.description}</p>)}
      {entry.payment_memo&&<p className="text-muted-foreground">{entry.payment_memo}</p>}
     </td>}
     {scope==="settlement"&&<td className="whitespace-nowrap p-2 text-right tabular-nums">{won(lines.reduce((sum,line)=>sum+Number(line.cost??0),0))}원</td>}
     {!compact&&<td className="p-2 text-right tabular-nums">{!hideTotal&&lines.some(line=>Number(line.card)||Number(line.bank)||Number(line.krw))&&<p className="font-medium">원화 결제 소계 {won(collectedKrw(lines as unknown as Record<string,unknown>[]))}원</p>}
      {lines.map((line,i)=><p key={i}>{PAYMENT_KINDS.find(([key])=>key===line.kind)?.[1]} · {MONEY_COLUMNS.filter(([key])=>key!=="cost"&&Number(line[key])).map(([key,label])=>`${label} ${won(line[key])}`).join(" / ")||"수납 없음"}</p>)}
     </td>}
    </tr>;
   })}</tbody>
  </table></div>}
  <DetailPages page={page} setPage={setPage} count={entries.data?.entries.length} busy={entries.isFetching}/>
 </section>;
}

function DetailPages({page,setPage,count,busy}:{page:number;setPage:(page:number)=>void;count:number|undefined;busy:boolean}) {
 return <div className="flex gap-2">
  <Button type="button" variant="outline" disabled={!page||busy} onClick={()=>setPage(page-1)}>이전</Button>
  <Button type="button" variant="outline" disabled={count!==30||busy} onClick={()=>setPage(page+1)}>다음</Button>
 </div>;
}

function TimeEntries({period,employee,employees}:{period:ReviewPeriod;employee:string;employees:{id:string;name:string}[]}) {
 const [page,setPage]=useState(0);
 const start=new Date(`${period.from}T00:00:00+09:00`).toISOString();
 const end=new Date(Date.parse(`${period.to}T00:00:00+09:00`)+86_400_000).toISOString();
 const entries=useQuery({queryKey:["admin-time-entries",period,employee,page],queryFn:async()=>{
  let query=supabase.from("freelancer_attendance").select("id,employee_id,start_at,end_at,work_type,memo").lt("start_at",end).gt("end_at",start).order("start_at",{ascending:false}).order("id");
  if(employee)query=query.eq("employee_id",employee);
  const {data,error}=await query.range(page*30,page*30+29);
  if(error)throw error;
  return data;
 }});
 const dateTime=new Intl.DateTimeFormat("ko-KR",{timeZone:"Asia/Seoul",dateStyle:"short",timeStyle:"short"});
 return <section className="space-y-3">
  {entries.isPending&&<p>근무 기록을 불러오는 중입니다.</p>}
  {entries.error&&<p role="alert">근무 기록을 불러오지 못했습니다.</p>}
  {entries.data?.length===0&&<p>조회 기간에 근무 기록이 없습니다.</p>}
  {entries.data&&entries.data.length>0&&<div className="overflow-x-auto"><table className="w-full min-w-[680px] text-sm">
   <thead className="bg-muted"><tr>{["직원명","근무형태","시작","종료","조회 기간 근무시간","메모"].map(label=><th key={label} className={label==="수납(원)"||label==="수납 방법"?"p-2 text-right":"p-2 text-left"}>{label}</th>)}</tr></thead>
   <tbody>{entries.data.map(entry=><tr key={entry.id} className="border-b">
    <td className="p-2">{employees.find(employee=>employee.id===entry.employee_id)?.name??"직원"}</td>
    <td className="p-2">{entry.work_type==="internal"?"내부":entry.work_type==="external"?"외부":"미지정"}</td>
    <td className="p-2">{dateTime.format(new Date(entry.start_at))}</td><td className="p-2">{dateTime.format(new Date(entry.end_at))}</td>
    <td className="p-2">{minutesText((Math.min(Date.parse(end),Date.parse(entry.end_at))-Math.max(Date.parse(start),Date.parse(entry.start_at)))/60000)}</td>
    <td className="whitespace-pre-wrap p-2">{entry.memo||"—"}</td>
   </tr>)}</tbody>
  </table></div>}
  <DetailPages page={page} setPage={setPage} count={entries.data?.length} busy={entries.isFetching}/>
 </section>;
}
