import { AppRefreshButton } from "@/components/AppRefreshButton";
import { createFileRoute, redirect, Outlet, Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, LayoutDashboard, ListChecks, LogOut, PlusCircle, Plus, Users, ClipboardList, CalendarCheck2, Contact, Palette, Lock, MessageSquareWarning, FlaskConical, KeyRound, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { OfflineBanner } from "@/components/OfflineBanner";
import { bookingSettingsQuery, meQuery, ROLE_LABEL } from "@/lib/app";
import { canMenu, menuForPath, type MenuKey } from "@/lib/permissions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/" });
  },
  component: AppShell,
});

const NAV = [
  { key: "dashboard", to: "/dashboard", label: "대시보드", icon: LayoutDashboard },
  { key: "calendar", to: "/calendar", label: "캘린더", icon: CalendarDays },
  { key: "reservation_new", to: "/reservations/new", label: "예약 등록", icon: PlusCircle },
  { key: "my_reservations", to: "/my-reservations", label: "내 예약", icon: ListChecks },
  { key: "admin_operations", to: "/admin/operations", label: "ADMIN", icon: ShieldCheck },
  { key: "attendance", to: "/attendance", label: "WORK", icon: ClipboardList },
  { key: "customers", to: "/customers", label: "고객 관리", icon: Contact },
  { key: "admin_reservations", to: "/admin/reservations", label: "전체 예약", icon: ClipboardList },
  { key: "admin_staff", to: "/admin/staff", label: "직원 권한", icon: Users },
  { key: "admin_settings", to: "/admin/settings", label: "색상·표시 설정", icon: Palette },
  { key: "admin_feedback", to: "/admin/feedback", label: "시범 운영 피드백", icon: MessageSquareWarning },
] as const satisfies readonly { key: MenuKey; to: string; label: string; icon: unknown }[];

function AppShell() {
  const { data: me, isError: meError, refetch: refetchMe } = useQuery(meQuery);
  const { data: booking } = useQuery({ ...bookingSettingsQuery, enabled: !!me });
  const qc = useQueryClient();
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const preview = useRouterState({ select: (s) => s.location.search.staffPreview });
  const inStaffPreview = path === "/my-reservations" && (preview === "admin2" || preview === "tokyo");
  const items = me?.active ? NAV.filter((n) => canMenu(me.role, me.perms, n.key)) : [];
  const guard = menuForPath(path);
  const blocked = !!me && !!guard && !canMenu(me.role, me.perms, guard);
  const canOpenCalendar = !!me && canMenu(me.role, me.perms, "calendar");
  function openCalendarHome() {
    void navigate({ to: "/calendar", search: { today: Date.now() } });
  }
  const showFab = !!me && canMenu(me.role, me.perms, "reservation_new") && !path.startsWith("/reservations/new") && path !== "/calendar";

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/", replace: true });
  }

  return (
    <div className="min-h-screen bg-muted md:flex">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-sidebar p-4 text-sidebar-foreground md:flex">
        <div className="mb-8 flex items-center gap-2 px-2 font-bold text-sidebar-primary">
          {canOpenCalendar ? <button type="button" onClick={openCalendarHome} aria-label="Schedule HK 캘린더 홈" className="flex items-center gap-2"><CalendarCheck2 className="h-5 w-5" /> Schedule HK</button> : <><CalendarCheck2 className="h-5 w-5" /> Schedule HK</>}
        </div>
        <nav className="flex-1 space-y-1">
          {items.map((n) => (
            <Link
              key={n.to}
              to={n.to}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors hover:bg-sidebar-accent",
                path === n.to && "bg-sidebar-accent font-semibold text-sidebar-accent-foreground",
              )}
            >
              <n.icon className="h-4 w-4" /> {n.label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-sidebar-border pt-4">
          <div className="px-2 text-sm font-semibold text-sidebar-primary">{me?.name}</div>
          <div className="px-2 text-xs text-sidebar-foreground/70">{me && ROLE_LABEL[me.role]}</div>
          <Link to="/set-password" className="mt-3 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-sidebar-accent">
            <KeyRound className="h-4 w-4" /> 비밀번호 변경
          </Link>
          <button onClick={signOut} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-sidebar-accent">
            <LogOut className="h-4 w-4" /> 로그아웃
          </button>
        </div>
      </aside>

      <header className="sticky top-0 z-20 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b bg-background px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] md:hidden">
        <div className="flex min-w-0 items-center gap-2 font-bold text-primary">
          <CalendarCheck2 className="h-5 w-5 shrink-0" /><span className="min-w-0">{canOpenCalendar?<button type="button" aria-label="Schedule HK 캘린더 홈" className="block max-w-full truncate text-left" onClick={openCalendarHome}>Schedule HK</button>:<span className="block truncate">Schedule HK</span>}<span className="block truncate text-xs font-normal text-muted-foreground">{me?.name} · {me && ROLE_LABEL[me.role]}</span></span>
        </div>
        <div className="flex min-w-0 items-center gap-1">
          <AppRefreshButton />
          <button onClick={signOut} aria-label="로그아웃" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg">
            <LogOut className="h-5 w-5 text-muted-foreground" />
          </button>
        </div>
      </header>

      <main className="min-w-0 flex-1 p-4 pb-44 md:p-8">
        <OfflineBanner />
        <div className="mb-4 hidden justify-end md:flex"><AppRefreshButton /></div>
        {me?.active && me.role === "admin" && (
          <div className="mb-4 flex flex-wrap gap-2">
            {inStaffPreview ? (
              <Link to="/my-reservations" search={{}} className="rounded-lg border bg-background px-3 py-2 text-sm font-medium">
                최고관리자 화면으로 돌아가기
              </Link>
            ) : (
              <>
                <Link to="/my-reservations" search={{ staffPreview: "admin2" }} className="rounded-lg border bg-background px-3 py-2 text-sm font-medium">admin2로 보기</Link>
                <Link to="/my-reservations" search={{ staffPreview: "tokyo" }} className="rounded-lg border bg-background px-3 py-2 text-sm font-medium">도쿄C로 보기</Link>
              </>
            )}
          </div>
        )}
        {booking?.trial_mode && (
          <div role="status" className="mb-4 flex items-start gap-2 rounded-lg border border-primary/30 bg-accent px-3 py-2 text-xs text-accent-foreground md:text-sm">
            <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span><b className="text-primary">시범 운영 중</b> · 지금 입력하는 고객과 예약은 '테스트'로 표시됩니다. 실제 고객 정보는 입력하지 마세요.</span>
          </div>
        )}
        {!me ? (
          <div className="mx-auto mt-16 max-w-md rounded-xl border bg-card p-8 text-center shadow-card">
            {meError ? (
              <>
                <h1 className="mb-1 text-lg font-bold text-primary">계정 정보를 불러오지 못했습니다</h1>
                <p className="mb-4 text-sm text-muted-foreground">인터넷 연결을 확인한 뒤 다시 시도해 주세요. 계속되면 관리자에게 알려 주세요.</p>
                <button onClick={() => refetchMe()} className="text-sm font-semibold text-primary underline">다시 시도</button>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">계정 정보를 불러오는 중…</p>
            )}
          </div>
        ) : !me.active ? (
          <div className="mx-auto mt-16 max-w-md rounded-xl border bg-card p-8 text-center shadow-card">
            <Lock className="mx-auto mb-3 h-8 w-8 text-primary" />
            <h1 className="mb-1 text-lg font-bold text-primary">비활성화된 계정입니다</h1>
            <p className="mb-4 text-sm text-muted-foreground">관리자가 이 계정의 사용을 중지했습니다. 다시 사용하려면 관리자에게 문의해 주세요.</p>
            <button onClick={signOut} className="text-sm font-semibold text-primary underline">로그아웃</button>
          </div>
        ) : blocked ? (
          <div className="mx-auto mt-16 max-w-md rounded-xl border bg-card p-8 text-center shadow-card">
            <Lock className="mx-auto mb-3 h-8 w-8 text-primary" />
            <h1 className="mb-1 text-lg font-bold text-primary">접근 권한이 없는 메뉴입니다</h1>
            <p className="mb-4 text-sm text-muted-foreground">이 화면을 쓰려면 관리자에게 메뉴 권한을 요청해 주세요.</p>
            {items[0] && (
              <Link to={items[0].to} className="text-sm font-semibold text-primary underline">
                {items[0].label}(으)로 이동
              </Link>
            )}
          </div>
        ) : (
          <Outlet />
        )}
      </main>

      {showFab && !inStaffPreview && (
        <Link
          to="/reservations/new"
          className="fixed right-4 z-30 flex h-14 items-center gap-2 rounded-full bg-primary px-5 text-base font-semibold text-primary-foreground shadow-card md:hidden"
          style={{ bottom: "calc(4.75rem + env(safe-area-inset-bottom))" }}
        >
          <Plus className="h-5 w-5" /> 예약 추가
        </Link>
      )}

      <nav className="fixed inset-x-0 bottom-0 z-20 flex overflow-x-auto border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden">
        {items.map((n) => (
          <Link
            key={n.to}
            to={n.to}
            className={cn(
              "flex min-h-16 min-w-[68px] flex-1 flex-col items-center justify-center gap-1 py-2 text-xs text-muted-foreground",
              path === n.to && "font-semibold text-primary",
            )}
          >
            <n.icon className="h-6 w-6" />
            {n.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
