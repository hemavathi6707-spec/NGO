import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowDownToLine, ArrowRight, ArrowUpRight, BadgeCheck, CalendarDays, Check, CheckCircle2,
  ChevronLeft, ChevronRight, CircleHelp, Clock3, FileText, Heart,
  Leaf, LogOut, MapPin, Menu, Plus, Search, Settings2, ShieldCheck, Sparkles, Sprout,
  Users, X, QrCode, ClipboardCheck, HandHeart, ChartNoAxesCombined, Pencil,
  CalendarCheck, CircleUserRound, ScanLine, AlertCircle, LoaderCircle,
} from "lucide-react";
import QRCode from "qrcode";
import type { Html5Qrcode as Html5QrcodeType } from "html5-qrcode";

type Role = "admin" | "volunteer";
type Person = { id: string; name: string; email: string; role: Role; phone: string; skills: string[]; availability: string };
type EventItem = {
  id: string; title: string; description: string; location: string; date: string; capacity: number;
  requiredVolunteers: number; status: "upcoming" | "completed" | "cancelled"; registrations: string[]; createdBy: string;
};
type AttendanceRow = { id: string; date: string; volunteer: string; email: string; event: string; eventId: string; hours: number };
type RosterRow = { user: Person; checkedInAt: string | null };
type AdminDashboard = { volunteers: number; upcomingEvents: number; attendanceCount: number; fillRate: number; events: EventItem[]; recent: Array<{ id: string; checkedInAt: string; volunteer: string; eventTitle: string }> };
type VolunteerDashboard = { registered: number; hours: number; attended: number; events: EventItem[]; attendance: Array<{ id: string; eventId: string; checkedInAt: string; eventTitle: string }> };
type ToastMessage = { message: string; kind: "success" | "error" };

const TOKEN_KEY = "goodhands-token";
const USER_KEY = "goodhands-user";
const DEMO_KEY = "goodhands-demo";
const getInitialAuth = () => ({
  token: localStorage.getItem(TOKEN_KEY) ?? "",
  user: JSON.parse(localStorage.getItem(USER_KEY) ?? "null") as Person | null,
  demo: localStorage.getItem(DEMO_KEY) === "true",
});

async function request<T>(path: string, token: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(`/api${path}`, { ...options, headers });
  } catch {
    throw new Error("Can't reach the server. Check that the API is running and try again.");
  }
  const payload = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) throw new Error(payload.error ?? `Request failed (${response.status}).`);
  return payload as T;
}

const dateLabel = (iso: string, options: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }) =>
  new Intl.DateTimeFormat("en", options).format(new Date(iso));
const fullDate = (iso: string) => new Intl.DateTimeFormat("en", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(iso));
const timeLabel = (iso: string) => new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
const toLocalInput = (iso?: string) => {
  const date = iso ? new Date(iso) : new Date(Date.now() + 86_400_000);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};
const csvCell = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`;

function App() {
  const initialAuth = useMemo(getInitialAuth, []);
  const [token, setToken] = useState(initialAuth.token);
  const [user, setUser] = useState<Person | null>(initialAuth.user);
  const [demo, setDemo] = useState(initialAuth.demo);
  const [view, setView] = useState(() => new URLSearchParams(window.location.search).get("view") === "check-in" ? "check-in" : "home");
  const [events, setEvents] = useState<EventItem[]>([]);
  const [dashboard, setDashboard] = useState<AdminDashboard | VolunteerDashboard | null>(null);
  const [reports, setReports] = useState<AttendanceRow[]>([]);
  const [reportFilters, setReportFilters] = useState({ from: "", to: "", eventId: "" });
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [search, setSearch] = useState("");
  const [eventModal, setEventModal] = useState<{ event?: EventItem } | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<EventItem | null>(null);
  const [roster, setRoster] = useState<RosterRow[]>([]);
  const [attendanceEmail, setAttendanceEmail] = useState("");
  const [qr, setQr] = useState("");
  const [checkinEvent, setCheckinEvent] = useState("");
  const [profileSaved, setProfileSaved] = useState(false);
  const [certificate, setCertificate] = useState<{ volunteerName: string; eventTitle: string; eventDate: string; hours: number; issuedAt: string } | null>(null);
  const [mobileNav, setMobileNav] = useState(false);
  const notice = useCallback((message: string, kind: ToastMessage["kind"] = "success") => {
    setToast({ message, kind });
    window.setTimeout(() => setToast(null), 4200);
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(DEMO_KEY);
    setToken("");
    setUser(null);
    setDemo(false);
    setDashboard(null);
    setEvents([]);
    setView("home");
  }, []);
  const authedRequest = useCallback(<T,>(path: string, options?: RequestInit) => request<T>(path, token, options), [token]);
  const reload = useCallback(() => setRefresh((value) => value + 1), []);

  useEffect(() => {
    if (!token || !user) return;
    let active = true;
    Promise.all([
      authedRequest<{ events: EventItem[] }>("/events"),
      authedRequest<AdminDashboard | VolunteerDashboard>("/dashboard"),
    ]).then(([eventResult, dashboardResult]) => {
      if (active) {
        setEvents(eventResult.events);
        setDashboard(dashboardResult);
      }
    }).catch((error: Error) => {
      if (active) {
        notice(error.message, "error");
        if (error.message.includes("session has expired") || error.message.includes("sign in")) logout();
      }
    });
    return () => { active = false; };
  }, [token, user, refresh, authedRequest, notice, logout]);

  useEffect(() => {
    if (!token || user?.role !== "admin" || view !== "reports") return;
    const query = new URLSearchParams();
    if (reportFilters.from) query.set("from", new Date(`${reportFilters.from}T00:00:00`).toISOString());
    if (reportFilters.to) query.set("to", new Date(`${reportFilters.to}T23:59:59`).toISOString());
    if (reportFilters.eventId) query.set("eventId", reportFilters.eventId);
    authedRequest<{ rows: AttendanceRow[] }>(`/reports?${query.toString()}`).then((result) => setReports(result.rows))
      .catch((error: Error) => notice(error.message, "error"));
  }, [token, user, view, reportFilters, authedRequest, notice]);

  useEffect(() => {
    if (!token || !user || view !== "check-in") return;
    const eventFromUrl = new URLSearchParams(window.location.search).get("event");
    if (eventFromUrl) setCheckinEvent(eventFromUrl);
  }, [token, user, view]);

  const act = async (operation: () => Promise<unknown>, success?: string) => {
    setBusy(true);
    try {
      const result = await operation() as { message?: string };
      notice(success ?? result.message ?? "All done.");
      reload();
      return true;
    } catch (error) {
      notice(error instanceof Error ? error.message : "Something went wrong.", "error");
      return false;
    } finally { setBusy(false); }
  };

  if (!token || !user) {
    return <AuthScreen onAuthenticated={(result) => {
      localStorage.setItem(TOKEN_KEY, result.token);
      localStorage.setItem(USER_KEY, JSON.stringify(result.user));
      localStorage.setItem(DEMO_KEY, String(result.demo));
      setToken(result.token); setUser(result.user); setDemo(result.demo); setView(new URLSearchParams(window.location.search).get("view") === "check-in" ? "check-in" : "home");
    }} />;
  }

  const isAdmin = user.role === "admin";
  const nav = isAdmin
    ? [{ key: "home", label: "Overview", icon: ChartNoAxesCombined }, { key: "events", label: "Events", icon: CalendarDays }, { key: "attendance", label: "Attendance", icon: ClipboardCheck }, { key: "reports", label: "Reports", icon: FileText }]
    : [{ key: "home", label: "My dashboard", icon: ChartNoAxesCombined }, { key: "events", label: "Find events", icon: CalendarDays }, { key: "my-events", label: "My events", icon: CalendarCheck }, { key: "check-in", label: "Event check-in", icon: ScanLine }, { key: "profile", label: "My profile", icon: CircleUserRound }];
  const visibleEvents = events.filter((event) => {
    const haystack = `${event.title} ${event.location} ${event.description}`.toLowerCase();
    const matchesSearch = haystack.includes(search.toLowerCase());
    if (view === "my-events") return matchesSearch && event.registrations.includes(user.id);
    if (view === "attendance") return matchesSearch && event.status !== "cancelled";
    return matchesSearch && (isAdmin || event.status === "upcoming");
  });
  const pageTitle = nav.find((item) => item.key === view)?.label ?? ({ profile: "My profile", "check-in": "Event check-in" } as Record<string, string>)[view] ?? "Overview";

  const openRoster = async (event: EventItem) => {
    setSelectedEvent(event);
    try {
      const result = await authedRequest<{ registrations: RosterRow[] }>(`/events/${event.id}/registrations`);
      setRoster(result.registrations);
    } catch (error) { notice(error instanceof Error ? error.message : "Could not load event roster.", "error"); }
  };
  const openQr = async (event: EventItem) => {
    const checkinUrl = `${window.location.origin}/?view=check-in&event=${encodeURIComponent(event.id)}`;
    try {
      setQr(await QRCode.toDataURL(checkinUrl, { width: 256, margin: 2, color: { dark: "#253b33", light: "#ffffff" } }));
      setSelectedEvent(event);
    } catch { notice("Could not create the event QR code.", "error"); }
  };
  const openCertificate = async (eventId: string) => {
    try {
      const result = await authedRequest<{ certificate: { volunteerName: string; eventTitle: string; eventDate: string; hours: number; issuedAt: string } }>(`/certificates/${eventId}`);
      setCertificate(result.certificate);
    } catch (error) { notice(error instanceof Error ? error.message : "Could not create certificate.", "error"); }
  };
  const exportCsv = () => {
    const rows = [["Volunteer", "Email", "Event", "Check-in date", "Service hours"], ...reports.map((row) => [row.volunteer, row.email, row.event, new Date(row.date).toLocaleString(), row.hours])];
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([rows.map((row) => row.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    link.download = "goodhands-activity-report.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
        <div className="brand"><span className="brand-mark"><Sprout size={20} /></span><span>goodhands<span className="brand-dot">.</span></span></div>
        <div className="org-label">YOUR COMMUNITY</div>
        <div className="org-picker"><span className="org-icon"><Heart size={16} fill="currentColor" /></span><span><strong>Goodhands Collective</strong><small>{isAdmin ? "Organization admin" : "Volunteer community"}</small></span></div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          {nav.map(({ key, label, icon: Icon }) => <button key={key} className={`nav-item ${view === key ? "active" : ""}`} onClick={() => { setView(key); setMobileNav(false); }}><Icon size={18} /><span>{label}</span>{key === "events" && <span className="nav-count">{events.filter((event) => event.status === "upcoming").length}</span>}</button>)}
        </nav>
        {!isAdmin && <div className="sidebar-note"><div className="note-icon"><Sparkles size={16} /></div><strong>Every hour matters.</strong><p>Your time makes a real difference in the community.</p><span>{dashboard && "hours" in dashboard ? dashboard.hours : 0} hours contributed</span></div>}
        <div className="sidebar-bottom">
          <button className={`nav-item ${view === "help" ? "active" : ""}`} onClick={() => setView("help")}><CircleHelp size={18} /><span>Help & resources</span></button>
          <div className="account-card"><div className="avatar">{initials(user.name)}</div><span className="account-copy"><strong>{user.name}</strong><small>{isAdmin ? "Admin" : "Volunteer"}{demo ? " · Demo" : ""}</small></span><button className="icon-btn account-exit" onClick={logout} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button></div>
        </div>
      </aside>
      {mobileNav && <button className="mobile-backdrop" onClick={() => setMobileNav(false)} aria-label="Close navigation" />}
      <main className="main-area">
        <header className="topbar">
          <button className="icon-btn mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open navigation"><Menu size={20} /></button>
          <div className="breadcrumb"><span>Workspace</span><ChevronRight size={14} /><strong>{pageTitle}</strong></div>
          <div className="topbar-actions"><div className="today-label"><span className="status-dot" />{new Intl.DateTimeFormat("en", { weekday: "long", month: "short", day: "numeric" }).format(new Date())}</div><div className="top-avatar">{initials(user.name)}</div></div>
        </header>
        <div className="page-content">
          {demo && <div className="demo-banner"><Sparkles size={15} /><span><strong>Demo workspace</strong> · Changes are temporary and reset when the server restarts.</span><button onClick={logout}>Sign out</button></div>}
          {view === "home" && <Dashboard user={user} dashboard={dashboard} busy={!dashboard} onView={setView} onEvent={setSelectedEvent} onCertificate={openCertificate} />}
          {view === "events" && <section>
            <PageHeading eyebrow={isAdmin ? "PLAN & ORGANIZE" : "SHOW UP FOR GOOD"} title={isAdmin ? "Your events" : "Find your next way to help"} description={isAdmin ? "Bring your community together, one event at a time." : "Small acts, shared together, make a big difference."}>
              {isAdmin && <button className="button button-primary" onClick={() => setEventModal({})}><Plus size={17} />Create event</button>}
            </PageHeading>
            <div className="toolbar"><div className="search-field"><Search size={17} /><input placeholder="Search events or locations..." value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search events" /></div><div className="result-count">{visibleEvents.length} {visibleEvents.length === 1 ? "event" : "events"}</div></div>
            {visibleEvents.length ? <div className="event-grid">{visibleEvents.map((event) => <EventCard key={event.id} event={event} user={user} busy={busy} onRegister={() => void act(() => authedRequest(`/events/${event.id}/register`, { method: "POST" }), "You're registered. See you there!")} onWithdraw={() => void act(() => authedRequest(`/events/${event.id}/register`, { method: "DELETE" }))} onEdit={() => setEventModal({ event })} onCancel={() => void act(() => authedRequest(`/events/${event.id}`, { method: "DELETE" }), "Event cancelled.")} onRoster={() => void openRoster(event)} onQr={() => void openQr(event)} onClick={() => setSelectedEvent(event)} />)}</div> : <EmptyState icon={<CalendarDays size={23} />} title={search ? "No events match that search" : "Nothing on the calendar just yet"} detail={search ? "Try a different title, skill, or location." : isAdmin ? "Create your first event to get things moving." : "Check back soon — new opportunities are on their way."} action={isAdmin && !search ? <button className="button button-primary" onClick={() => setEventModal({})}><Plus size={16} />Create an event</button> : undefined} />}
          </section>}
          {view === "my-events" && <section><PageHeading eyebrow="YOUR COMMITMENTS" title="My events" description="Keep track of where you’re showing up next." />{visibleEvents.length ? <div className="event-grid">{visibleEvents.map((event) => <EventCard key={event.id} event={event} user={user} busy={busy} onRegister={() => {}} onWithdraw={() => void act(() => authedRequest(`/events/${event.id}/register`, { method: "DELETE" }))} onEdit={() => {}} onCancel={() => {}} onRoster={() => {}} onQr={() => {}} onClick={() => setSelectedEvent(event)} />)}</div> : <EmptyState icon={<HandHeart size={24} />} title="Your next chapter starts here" detail="Browse upcoming events and find a cause that speaks to you." action={<button className="button button-primary" onClick={() => setView("events")}>Explore events<ArrowRight size={16} /></button>} />}{dashboard && "hours" in dashboard && <div className="history-panel"><div className="history-heading"><div><span className="eyebrow">EVERY HOUR COUNTS</span><h2>Attendance history</h2></div><strong>{dashboard.hours} total hours</strong></div>{dashboard.attendance.length ? dashboard.attendance.map((entry) => <div className="history-row" key={entry.id}><span className="activity-icon"><Check size={15} /></span><span><strong>{entry.eventTitle}</strong><small>{dateLabel(entry.checkedInAt, { month: "long", day: "numeric", year: "numeric" })} · 3 service hours</small></span><button className="button button-outline button-small" onClick={() => void openCertificate(entry.eventId)}><BadgeCheck size={14} />Certificate</button></div>) : <p className="history-empty">Your attendance records will show up here after your first event.</p>}</div>}</section>}
          {view === "attendance" && <section><PageHeading eyebrow="PEOPLE WHO SHOWED UP" title="Attendance" description="View registrations and record the people who made it." /><div className="toolbar"><div className="search-field"><Search size={17} /><input placeholder="Search events..." value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search events" /></div></div>{visibleEvents.length ? <div className="attendance-list">{visibleEvents.map((event) => <div className="attendance-event" key={event.id}><EventDate date={event.date} /><div className="attendance-event-copy"><strong>{event.title}</strong><span>{event.registrations.length} registered · {dateLabel(event.date, { month: "short", day: "numeric", year: "numeric" })}</span></div><button className="button button-outline button-small" onClick={() => void openRoster(event)}><Users size={15} />Manage attendance</button><button className="icon-btn" title="Show check-in QR code" aria-label={`QR code for ${event.title}`} onClick={() => void openQr(event)}><QrCode size={18} /></button></div>)}</div> : <EmptyState icon={<ClipboardCheck size={23} />} title="No events to manage" detail="Create an event to start tracking attendance." />}</section>}
          {view === "check-in" && <CheckinPage events={events} initialEvent={checkinEvent} onCheckin={async (eventId) => { const success = await act(() => authedRequest(`/events/${eventId}/check-in`, { method: "POST" })); if (success) setCheckinEvent(""); }} />}
          {view === "reports" && <section><PageHeading eyebrow="IMPACT, IN THE DETAILS" title="Activity reports" description="A clear view of every volunteer hour and community moment."><button className="button button-outline" onClick={() => window.print()}><FileText size={16} />Print report</button><button className="button button-primary" onClick={exportCsv}><ArrowDownToLine size={16} />Export CSV</button></PageHeading><div className="report-filters"><label>From<input type="date" value={reportFilters.from} onChange={(event) => setReportFilters({ ...reportFilters, from: event.target.value })} /></label><label>To<input type="date" value={reportFilters.to} onChange={(event) => setReportFilters({ ...reportFilters, to: event.target.value })} /></label><label>Event<select value={reportFilters.eventId} onChange={(event) => setReportFilters({ ...reportFilters, eventId: event.target.value })}><option value="">All events</option>{events.map((event) => <option key={event.id} value={event.id}>{event.title}</option>)}</select></label></div><ReportTable rows={reports} /></section>}
          {view === "profile" && <ProfilePage user={user} onSaved={(updated) => { setUser(updated); localStorage.setItem(USER_KEY, JSON.stringify(updated)); setProfileSaved(true); window.setTimeout(() => setProfileSaved(false), 3500); }} saved={profileSaved} />}
          {view === "help" && <section><PageHeading eyebrow="WE’RE IN THIS TOGETHER" title="Help & resources" description="A few handy notes to make your Goodhands experience easy." /><div className="help-grid"><div className="help-card"><ScanLine /><h3>Checking in</h3><p>Open Event check-in and scan the event QR, or enter the event code manually. You need to be signed in and registered. Check-in is available from 3 hours before until 24 hours after the event starts.</p></div><div className="help-card"><ShieldCheck /><h3>Attendance & privacy</h3><p>Check-in is limited to one record per volunteer per event. QR codes make check-in easier but cannot prevent proxy attendance; organizers can verify attendance in person.</p></div><div className="help-card"><BadgeCheck /><h3>Service certificates</h3><p>After attendance is recorded, open My dashboard and print a personalized service certificate for each event you attended.</p></div><div className="help-card"><CircleHelp /><h3>Need a hand?</h3><p>Reach out to your organization administrator for questions about events, your volunteer hours, or your profile details.</p></div></div></section>}
        </div>
      </main>
      {toast && <div className={`toast toast-${toast.kind}`} role="status" aria-live="polite">{toast.kind === "error" ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}{toast.message}<button className="icon-btn" onClick={() => setToast(null)} aria-label="Dismiss message"><X size={15} /></button></div>}
      {eventModal && <EventForm initial={eventModal.event} onClose={() => setEventModal(null)} onSubmit={async (body) => {
        const path = eventModal.event ? `/events/${eventModal.event.id}` : "/events";
        const method = eventModal.event ? "PATCH" : "POST";
        const success = await act(() => authedRequest(path, { method, body: JSON.stringify(body) }), eventModal.event ? "Event details updated." : "Your event is live.");
        if (success) setEventModal(null);
      }} />}
      {selectedEvent && <EventDetail event={selectedEvent} user={user} roster={roster} qr={qr} attendanceEmail={attendanceEmail} setAttendanceEmail={setAttendanceEmail} onClose={() => { setSelectedEvent(null); setQr(""); }} onManualAttendance={async () => {
        const success = await act(() => authedRequest(`/events/${selectedEvent.id}/attendance`, { method: "POST", body: JSON.stringify({ email: attendanceEmail }) }));
        if (success) { setAttendanceEmail(""); const result = await authedRequest<{ registrations: RosterRow[] }>(`/events/${selectedEvent.id}/registrations`); setRoster(result.registrations); }
      }} onRegister={() => void act(() => authedRequest(`/events/${selectedEvent.id}/register`, { method: "POST" }), "You're registered. See you there!")} onWithdraw={() => void act(() => authedRequest(`/events/${selectedEvent.id}/register`, { method: "DELETE" }))} />}
      {certificate && <CertificateModal certificate={certificate} onClose={() => setCertificate(null)} />}
    </div>
  );
}

function AuthScreen({ onAuthenticated }: { onAuthenticated: (data: { token: string; user: Person; demo: boolean }) => void }) {
  const [mode, setMode] = useState<"welcome" | "login" | "signup">("welcome");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const signIn = async (path: string, body: unknown) => {
    setBusy(true); setError("");
    try {
      const result = await request<{ token: string; user: Person; demo: boolean }>(path, "", { method: "POST", body: JSON.stringify(body) });
      onAuthenticated(result);
    } catch (problem) { setError(problem instanceof Error ? problem.message : "We couldn't sign you in."); }
    finally { setBusy(false); }
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    if (mode === "signup") void signIn("/auth/register", { name: formData.get("name"), email: formData.get("email"), password: formData.get("password") });
    else void signIn("/auth/login", { email: formData.get("email"), password: formData.get("password") });
  };
  return <main className="auth-page">
    <div className="auth-left"><div className="auth-brand"><span className="brand-mark"><Sprout size={20} /></span>goodhands<span className="brand-dot">.</span></div><div className="auth-story"><span className="eyebrow"><span className="status-dot" />A LITTLE GOOD GOES A LONG WAY</span><h1>Make room<br />for <em>good.</em></h1><p>Bring people together, build a stronger community, and see the difference you make — one hour at a time.</p><div className="story-foot"><div className="avatar-stack"><span>MC</span><span>JL</span><span>SR</span><span>+2k</span></div><span>Good things happen when<br />we show up for each other.</span></div></div><div className="auth-footer"><Heart size={14} />Made for people who care.</div></div>
    <div className="auth-right">{mode === "welcome" ? <div className="auth-card"><div className="auth-welcome-icon"><HandHeart size={24} /></div><span className="eyebrow">WELCOME TO GOODHANDS</span><h2>Let's do some good.</h2><p>Sign in to find your people, or create an account to get started.</p><button className="button button-primary button-wide" onClick={() => setMode("login")}>Sign in<ArrowRight size={17} /></button><button className="button button-outline button-wide" onClick={() => setMode("signup")}>Create a volunteer account</button><div className="auth-divider"><span>OR TAKE A LOOK AROUND</span></div><div className="demo-actions"><button onClick={() => void signIn("/auth/demo", { role: "admin" })}><span className="demo-icon"><Settings2 size={17} /></span><span><strong>Explore as admin</strong><small>Manage events & volunteers</small></span><ArrowUpRight size={16} /></button><button onClick={() => void signIn("/auth/demo", { role: "volunteer" })}><span className="demo-icon"><Heart size={17} /></span><span><strong>Explore as volunteer</strong><small>Find events & track your impact</small></span><ArrowUpRight size={16} /></button></div><div className="demo-hint"><Sparkles size={14} />Demo mode uses sample data. Your changes are temporary.</div>{error && <p className="form-error" role="alert">{error}</p>}</div> : <div className="auth-card"><button className="back-link" onClick={() => { setMode("welcome"); setError(""); }}><ChevronLeft size={17} />Back</button><div className="auth-welcome-icon"><HandHeart size={24} /></div><span className="eyebrow">{mode === "signup" ? "JOIN YOUR COMMUNITY" : "WELCOME BACK"}</span><h2>{mode === "signup" ? "Find your good." : "Good to see you."}</h2><p>{mode === "signup" ? "A few details and you're on your way." : "Sign in to pick up where you left off."}</p><form className="auth-form" onSubmit={submit}>{mode === "signup" && <label>Your name<input name="name" autoComplete="name" minLength={2} maxLength={100} required placeholder="e.g. Alex Morgan" /></label>}<label>Email address<input name="email" type="email" autoComplete="email" required placeholder="you@example.com" /></label><label>Password<input name="password" type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} minLength={mode === "signup" ? 10 : 1} maxLength={128} required placeholder={mode === "signup" ? "At least 10 characters" : "Your password"} /></label><p className="field-note">{mode === "signup" ? "Volunteer accounts are created by signing up. Admin access is provisioned by your organization." : "Use the account provided by your organization."}</p>{error && <p className="form-error" role="alert">{error}</p>}<button className="button button-primary button-wide" disabled={busy}>{busy && <LoaderCircle size={16} className="spin" />}{mode === "signup" ? "Create account" : "Sign in"}<ArrowRight size={16} /></button></form><p className="auth-switch">{mode === "signup" ? "Already volunteering with us?" : "New to Goodhands?"} <button onClick={() => { setMode(mode === "signup" ? "login" : "signup"); setError(""); }}>{mode === "signup" ? "Sign in" : "Create an account"}</button></p></div>}</div>
  </main>;
}

function Dashboard({ user, dashboard, busy, onView, onEvent, onCertificate }: { user: Person; dashboard: AdminDashboard | VolunteerDashboard | null; busy: boolean; onView: (view: string) => void; onEvent: (event: EventItem) => void; onCertificate: (eventId: string) => void }) {
  const isAdmin = user.role === "admin";
  const adminData = dashboard && "volunteers" in dashboard ? dashboard : null;
  const volunteerData = dashboard && "hours" in dashboard ? dashboard : null;
  const featured = isAdmin ? adminData?.events ?? [] : volunteerData?.events ?? [];
  return <section>
    <div className="welcome-row"><div><div className="eyebrow"><span className="status-dot" />{isAdmin ? "YOUR IMPACT, AT A GLANCE" : "YOUR COMMUNITY, YOUR IMPACT"}</div><h1>{greeting()}, {user.name.split(" ")[0]}<span className="wave">✳</span></h1><p>{isAdmin ? "Here’s what’s happening across your community today." : "Every little thing you do adds up to something wonderful."}</p></div><div className="welcome-date"><CalendarDays size={16} />{new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(new Date())}</div></div>
    {isAdmin ? <div className="stats-grid">{[
      { label: "Active volunteers", value: adminData?.volunteers ?? "—", meta: "Across your community", icon: Users, tone: "mint" },
      { label: "Upcoming events", value: adminData?.upcomingEvents ?? "—", meta: "Ready for your volunteers", icon: CalendarDays, tone: "peach" },
      { label: "Check-ins recorded", value: adminData?.attendanceCount ?? "—", meta: "Every hour counts", icon: ClipboardCheck, tone: "lavender" },
      { label: "Registration fill rate", value: adminData ? `${adminData.fillRate}%` : "—", meta: "Of total event capacity", icon: ChartNoAxesCombined, tone: "sky" },
    ].map(({ label, value, meta, icon: Icon, tone }) => <div className="stat-card" key={label}><div className={`stat-icon ${tone}`}><Icon size={19} /></div><span className="stat-label">{label}</span><strong className="stat-value">{busy ? <span className="skeleton skeleton-number" /> : value}</strong><span className="stat-meta">{meta}</span></div>)}</div> : <div className="stats-grid volunteer-stats">{[
      { label: "Hours given", value: volunteerData?.hours ?? "—", meta: "You make a difference", icon: Clock3, tone: "mint" },
      { label: "Events joined", value: volunteerData?.registered ?? "—", meta: "Your upcoming commitments", icon: CalendarCheck, tone: "peach" },
      { label: "Days showing up", value: volunteerData?.attended ?? "—", meta: "And counting", icon: Heart, tone: "lavender" },
    ].map(({ label, value, meta, icon: Icon, tone }) => <div className="stat-card" key={label}><div className={`stat-icon ${tone}`}><Icon size={19} /></div><span className="stat-label">{label}</span><strong className="stat-value">{busy ? <span className="skeleton skeleton-number" /> : value}</strong><span className="stat-meta">{meta}</span></div>)}<div className="impact-card"><div className="impact-spark"><Sparkles size={18} /></div><div><strong>Good grows here.</strong><span>Every hour you give helps someone feel seen.</span></div><div className="impact-decoration">✳</div></div></div>}
    <div className={`dashboard-lower ${isAdmin ? "" : "volunteer-lower"}`}><div className="panel upcoming-panel"><div className="panel-heading"><div><span className="eyebrow">{isAdmin ? "COMING UP" : "YOU'RE SHOWING UP"}</span><h2>{isAdmin ? "On the horizon" : "Your next events"}</h2></div><button className="text-link" onClick={() => onView(isAdmin ? "events" : "my-events")}>See all<ArrowRight size={15} /></button></div>{busy ? <div className="loading-list"><span /><span /><span /></div> : featured.length ? <div className="compact-event-list">{featured.slice(0, 4).map((event) => <button key={event.id} className="compact-event" onClick={() => onEvent(event)}><EventDate date={event.date} /><span className="compact-event-copy"><strong>{event.title}</strong><small><MapPin size={13} />{event.location}</small></span><span className="compact-event-right"><strong>{event.registrations.length}<small> / {event.capacity}</small></strong><ChevronRight size={16} /></span></button>)}</div> : <EmptyState icon={<Leaf size={22} />} title={isAdmin ? "A little space for what’s next" : "Your calendar is wide open"} detail={isAdmin ? "Create an event and give your community a reason to gather." : "Find a cause you love and join an upcoming event."} action={<button className="text-link" onClick={() => onView("events")}>{isAdmin ? "Plan an event" : "Explore events"}<ArrowRight size={15} /></button>} />}</div>
      {isAdmin ? <div className="panel activity-panel"><div className="panel-heading"><div><span className="eyebrow">GOOD THINGS HAPPENING</span><h2>Recent activity</h2></div><span className="activity-live"><i />LIVE</span></div>{adminData?.recent.length ? <div className="activity-list">{adminData.recent.map((item) => <div className="activity-item" key={item.id}><span className="activity-icon"><Check size={15} /></span><span><strong>{item.volunteer}</strong><small>checked in for {item.eventTitle}</small></span><time>{dateLabel(item.checkedInAt, { month: "short", day: "numeric" })}</time></div>)}</div> : <EmptyState icon={<Sparkles size={21} />} title="Your community is just getting started" detail="Attendance check-ins will appear here as your volunteers show up." />}</div> : <div className="panel service-panel"><div className="service-icon"><BadgeCheck size={22} /></div><span className="eyebrow">A LITTLE SOMETHING TO KEEP</span><h2>Your impact<br />is worth celebrating.</h2><p>Print a certificate for every event you’ve attended. You’ve earned it.</p>{volunteerData?.attendance.length ? <div className="certificate-list">{volunteerData.attendance.map((entry) => <div key={entry.id}><span><strong>{entry.eventTitle}</strong><small>{dateLabel(entry.checkedInAt)}</small></span><button className="icon-btn" title="View service certificate" aria-label={`Certificate for ${entry.eventTitle}`} onClick={() => onCertificate(entry.eventId)}><BadgeCheck size={16} /></button></div>)}</div> : <button className="button button-outline" onClick={() => onView("my-events")}>Find an event<ArrowRight size={15} /></button>}<span className="service-illustration"><Heart size={32} /></span></div>}</div>
    <div className="dashboard-footnote"><ShieldCheck size={14} />{isAdmin ? "Your volunteer community, in one thoughtful place." : "Your service hours are calculated from attendance records (3 hours per event)."}<button onClick={() => onView("help")}>How it works</button></div>
  </section>;
}
function greeting() { const hour = new Date().getHours(); return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"; }

function PageHeading({ eyebrow, title, description, children }: { eyebrow: string; title: string; description: string; children?: ReactNode }) {
  return <div className="page-heading"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>{children && <div className="heading-actions">{children}</div>}</div>;
}
function EventDate({ date }: { date: string }) {
  return <div className="event-date"><span>{new Intl.DateTimeFormat("en", { month: "short" }).format(new Date(date)).toUpperCase()}</span><strong>{new Intl.DateTimeFormat("en", { day: "2-digit" }).format(new Date(date))}</strong></div>;
}
function EventCard({ event, user, busy, onRegister, onWithdraw, onEdit, onCancel, onRoster, onQr, onClick }: { event: EventItem; user: Person; busy: boolean; onRegister: () => void; onWithdraw: () => void; onEdit: () => void; onCancel: () => void; onRoster: () => void; onQr: () => void; onClick: () => void }) {
  const registered = event.registrations.includes(user.id);
  const full = event.registrations.length >= event.capacity;
  const eventStatus = event.status === "cancelled" ? "Cancelled" : event.status === "completed" ? "Completed" : full ? "Full" : "Open";
  return <article className="event-card"><div className="event-card-art"><span className={`event-art-icon event-art-${event.title.length % 4}`}><Sprout size={22} /></span><span className={`status-pill status-${event.status}`}>{eventStatus}</span><span className="event-art-sun">✳</span><span className="event-art-line line-one" /><span className="event-art-line line-two" /></div><div className="event-card-body"><button className="event-card-title" onClick={onClick}>{event.title}<ArrowUpRight size={15} /></button><p className="event-description">{event.description}</p><div className="event-meta"><span><CalendarDays size={14} />{dateLabel(event.date)} · {timeLabel(event.date)}</span><span><MapPin size={14} />{event.location}</span></div><div className="event-card-bottom"><div className="capacity-meta"><div className="capacity-bar"><span style={{ width: `${Math.min(100, event.registrations.length / event.capacity * 100)}%` }} /></div><span>{event.registrations.length} of {event.capacity} spots</span></div><div className="event-actions">{user.role === "admin" ? <><button className="icon-btn" aria-label="View registrations" title="View registrations" onClick={onRoster}><Users size={16} /></button><button className="icon-btn" aria-label="Show event check-in QR code" title="Show check-in QR code" onClick={onQr}><QrCode size={16} /></button>{event.status === "upcoming" && <button className="icon-btn" aria-label="Edit event" title="Edit event" onClick={onEdit}><Pencil size={15} /></button>}{event.status === "upcoming" && <button className="icon-btn danger-icon" aria-label="Cancel event" title="Cancel event" onClick={onCancel}><X size={16} /></button>}</> : event.status === "upcoming" && (registered ? <button className="button button-outline button-small" disabled={busy} onClick={onWithdraw}>Withdraw</button> : <button className="button button-primary button-small" disabled={busy || full} onClick={onRegister}>{full ? "Full" : "Join event"}<ArrowRight size={14} /></button>)}</div></div></div></article>;
}
function EmptyState({ icon, title, detail, action }: { icon: ReactNode; title: string; detail: string; action?: ReactNode }) {
  return <div className="empty-state"><span className="empty-icon">{icon}</span><h3>{title}</h3><p>{detail}</p>{action}</div>;
}
function EventForm({ initial, onClose, onSubmit }: { initial?: EventItem; onClose: () => void; onSubmit: (body: Omit<EventItem, "id" | "status" | "registrations" | "createdBy">) => Promise<void> }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError("");
    const data = new FormData(event.currentTarget);
    const body = { title: String(data.get("title")).trim(), description: String(data.get("description")).trim(), location: String(data.get("location")).trim(), date: new Date(String(data.get("date"))).toISOString(), capacity: Number(data.get("capacity")), requiredVolunteers: Number(data.get("requiredVolunteers")) };
    if (body.requiredVolunteers > body.capacity) { setError("Required volunteers cannot exceed event capacity."); return; }
    if (new Date(body.date) <= new Date()) { setError("Choose a date in the future."); return; }
    setBusy(true); await onSubmit(body); setBusy(false);
  };
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className="modal event-form-modal" role="dialog" aria-modal="true" aria-labelledby="event-form-title"><div className="modal-heading"><div><span className="eyebrow">MAKE A LITTLE GOOD HAPPEN</span><h2 id="event-form-title">{initial ? "Edit event" : "Create an event"}</h2><p>Bring people together around something that matters.</p></div><button className="icon-btn" onClick={onClose} aria-label="Close"><X size={20} /></button></div><form onSubmit={submit}><label>Event title<input name="title" defaultValue={initial?.title} placeholder="e.g. Saturday at the community garden" minLength={3} maxLength={120} required /></label><label>What will volunteers do?<textarea name="description" rows={3} defaultValue={initial?.description} placeholder="Share a little about the day..." minLength={10} maxLength={2000} required /></label><label>Location<input name="location" defaultValue={initial?.location} placeholder="Venue name or address" minLength={2} maxLength={200} required /></label><div className="form-row"><label>Date & time<input name="date" type="datetime-local" defaultValue={toLocalInput(initial?.date)} required /></label><label>Capacity<input name="capacity" type="number" defaultValue={initial?.capacity ?? 20} min="1" max="10000" required /></label><label>Volunteers needed<input name="requiredVolunteers" type="number" defaultValue={initial?.requiredVolunteers ?? 10} min="1" max="10000" required /></label></div>{error && <p className="form-error" role="alert">{error}</p>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={busy}>{busy && <LoaderCircle size={15} className="spin" />}{initial ? "Save changes" : "Create event"}<ArrowRight size={15} /></button></div></form></div></div>;
}
function EventDetail({ event, user, roster, qr, attendanceEmail, setAttendanceEmail, onClose, onManualAttendance, onRegister, onWithdraw }: { event: EventItem; user: Person; roster: RosterRow[]; qr: string; attendanceEmail: string; setAttendanceEmail: (value: string) => void; onClose: () => void; onManualAttendance: () => void; onRegister: () => void; onWithdraw: () => void }) {
  const registered = event.registrations.includes(user.id);
  return <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className="modal event-detail-modal" role="dialog" aria-modal="true" aria-labelledby="event-detail-title"><div className="event-detail-art"><span className="event-art-icon event-art-1"><Sprout size={25} /></span><span className="event-art-sun">✳</span></div><button className="icon-btn detail-close" onClick={onClose} aria-label="Close"><X size={20} /></button><div className="event-detail-content"><span className={`status-pill status-${event.status}`}>{event.status}</span><h2 id="event-detail-title">{event.title}</h2><p className="detail-description">{event.description}</p><div className="detail-info"><span><CalendarDays size={17} />{fullDate(event.date)} · {timeLabel(event.date)}</span><span><MapPin size={17} />{event.location}</span><span><Users size={17} />{event.registrations.length} registered · {event.requiredVolunteers} volunteers needed</span></div>
    {qr && user.role === "admin" && <div className="qr-panel"><img src={qr} alt={`Check-in QR code for ${event.title}`} /><div><strong>Event check-in QR</strong><span>Volunteers sign in, scan this code, and confirm their attendance. A scan alone does not prevent proxy attendance.</span><button className="button button-outline button-small" onClick={() => window.print()}><FileText size={14} />Print QR</button></div></div>}
    {user.role === "admin" && <div className="detail-roster"><div className="roster-head"><h3>Volunteer list</h3><span>{roster.filter((item) => item.checkedInAt).length} checked in / {roster.length}</span></div>{roster.length ? roster.map((entry) => <div className="roster-person" key={entry.user.id}><span className="mini-avatar">{initials(entry.user.name)}</span><span><strong>{entry.user.name}</strong><small>{entry.user.email}</small></span><span className={entry.checkedInAt ? "attendance-tag checked" : "attendance-tag"}>{entry.checkedInAt ? <><Check size={13} />Checked in</> : "Registered"}</span></div>) : <p className="roster-empty">No volunteers have registered yet.</p>}<form className="manual-attendance" onSubmit={(e) => { e.preventDefault(); onManualAttendance(); }}><label htmlFor="manual-email">Record attendance manually</label><div><input id="manual-email" type="email" value={attendanceEmail} onChange={(e) => setAttendanceEmail(e.target.value)} placeholder="Volunteer’s registered email" required /><button className="button button-primary button-small">Record</button></div><small>Only volunteers already registered for this event can be checked in.</small></form></div>}
    {user.role === "volunteer" && event.status === "upcoming" && <div className="detail-cta">{registered ? <><span className="registered-note"><CheckCircle2 size={16} />You're registered for this event.</span><button className="button button-outline" onClick={onWithdraw}>Withdraw</button></> : <button className="button button-primary" disabled={event.registrations.length >= event.capacity} onClick={onRegister}>{event.registrations.length >= event.capacity ? "Event is full" : "Join this event"}<ArrowRight size={15} /></button>}<span>Check-in is open from 3 hours before the event until 24 hours after it starts.</span></div>}
  </div></div></div>;
}
function ReportTable({ rows }: { rows: AttendanceRow[] }) {
  return rows.length ? <div className="table-wrap"><table><thead><tr><th>VOLUNTEER</th><th>EVENT</th><th>CHECK-IN</th><th>HOURS</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td><span className="table-person"><span className="mini-avatar">{initials(row.volunteer)}</span><span><strong>{row.volunteer}</strong><small>{row.email}</small></span></span></td><td>{row.event}</td><td>{new Date(row.date).toLocaleDateString()} · {timeLabel(row.date)}</td><td><strong>{row.hours} hrs</strong></td></tr>)}</tbody></table><div className="report-total">Showing {rows.length} check-in{rows.length === 1 ? "" : "s"} <strong>{rows.reduce((total, row) => total + row.hours, 0)} volunteer hours</strong></div></div> : <EmptyState icon={<FileText size={22} />} title="No activity in this date range" detail="Try adjusting the dates or selecting a different event." />;
}
function ProfilePage({ user, onSaved, saved }: { user: Person; onSaved: (updated: Person) => void; saved: boolean }) {
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone);
  const [skills, setSkills] = useState(user.skills.join(", "));
  const [availability, setAvailability] = useState(user.availability);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const result = await request<{ user: Person }>("/profile", localStorage.getItem(TOKEN_KEY) ?? "", { method: "PATCH", body: JSON.stringify({ name, phone, skills: skills.split(",").map((item) => item.trim()).filter(Boolean), availability }) });
      onSaved(result.user);
    } catch (problem) { setError(problem instanceof Error ? problem.message : "Could not save your profile."); }
    finally { setBusy(false); }
  };
  return <section><PageHeading eyebrow="THE PERSON BEHIND THE GOOD" title="My profile" description="Let your community know a little more about you." /><form className="profile-card" onSubmit={submit}><div className="profile-cover"><span className="profile-avatar">{initials(user.name)}</span><span className="profile-role"><Heart size={14} />Volunteer</span></div><div className="profile-fields"><label>Full name<input value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={100} required /></label><label>Email address<input value={user.email} disabled /><small>Email address cannot be changed here.</small></label><label>Phone number<input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} placeholder="+1 555 010 1234" /></label><label>Skills <span className="optional">(separate with commas)</span><input value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="First aid, gardening, translation..." /></label><label>When are you usually available?<textarea value={availability} onChange={(e) => setAvailability(e.target.value)} rows={3} maxLength={300} placeholder="Weekday evenings, the occasional Saturday..." /></label>{error && <p className="form-error">{error}</p>}{saved && <p className="saved-note"><CheckCircle2 size={16} />Your profile is up to date.</p>}<button className="button button-primary" disabled={busy}>{busy && <LoaderCircle size={15} className="spin" />}Save profile<ArrowRight size={15} /></button></div></form></section>;
}
function CheckinPage({ events, initialEvent, onCheckin }: { events: EventItem[]; initialEvent: string; onCheckin: (eventId: string) => void }) {
  const [manualCode, setManualCode] = useState(initialEvent);
  const [scanning, setScanning] = useState(false);
  const [scannerError, setScannerError] = useState("");
  const scanner = useRef<Html5QrcodeType | null>(null);
  const videoRegion = useRef<HTMLDivElement>(null);
  useEffect(() => { setManualCode(initialEvent); }, [initialEvent]);
  useEffect(() => () => { void scanner.current?.stop().catch(() => undefined); }, []);
  const stopScanner = async () => {
    if (scanner.current?.isScanning) await scanner.current.stop();
    scanner.current?.clear();
    scanner.current = null;
    setScanning(false);
  };
  const startScanner = async () => {
    if (!videoRegion.current) return;
    setScannerError("");
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const scannerId = "goodhands-qr-reader";
      videoRegion.current.id = scannerId;
      const instance = new Html5Qrcode(scannerId);
      scanner.current = instance;
      await instance.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 230, height: 230 } }, async (text) => {
        const params = new URL(text, window.location.origin).searchParams;
        const id = params.get("event") ?? text.trim();
        await stopScanner();
        if (events.some((event) => event.id === id)) onCheckin(id);
        else setScannerError("That QR code doesn’t match an event in this workspace.");
      }, () => {});
      setScanning(true);
    } catch (error) {
      setScannerError(error instanceof Error ? `Camera unavailable. ${error.message}` : "Camera access was denied. Enter the event code below instead.");
      setScanning(false);
    }
  };
  const selected = events.find((event) => event.id === manualCode);
  const mine = selected?.registrations.some((id) => id === JSON.parse(localStorage.getItem(USER_KEY) ?? "null")?.id);
  return <section><PageHeading eyebrow="YOU MADE IT" title="Event check-in" description="Scan the event QR code or choose an event from your list." /><div className="checkin-layout"><div className="checkin-card"><div className="scanner-frame"><div ref={videoRegion} className={`scanner-video ${scanning ? "scanner-active" : ""}`} />{!scanning && <div className="scanner-overlay"><span className="scanner-art"><QrCode size={36} /></span><strong>Ready when you are</strong><span>Place the event QR code inside the frame.</span></div>}</div>{scannerError && <p className="form-error scanner-error" role="alert">{scannerError}</p>}<button className={`button ${scanning ? "button-outline" : "button-primary"} button-wide`} onClick={() => void (scanning ? stopScanner() : startScanner())}>{scanning ? <><X size={16} />Stop scanning</> : <><ScanLine size={16} />Scan QR code</>}</button><p className="camera-note"><ShieldCheck size={14} />Camera access is only used to read the event QR. We don’t save images.</p></div>  <div className="checkin-side"><div className="manual-card"><span className="step-number">01</span><h3>Can’t scan?</h3><p>Choose an event from your registrations instead. You need to be signed in and registered to check in.</p><label htmlFor="checkin-event">Your registered events</label><select id="checkin-event" value={manualCode} onChange={(e) => setManualCode(e.target.value)}><option value="">Select an event</option>{events.filter((event) => event.status === "upcoming").map((event) => <option key={event.id} value={event.id}>{event.title} · {dateLabel(event.date)}</option>)}</select>{selected && <div className="manual-event-info"><CalendarDays size={16} /><span><strong>{fullDate(selected.date)}</strong><small>{selected.location}</small></span></div>}<button className="button button-primary button-wide" disabled={!selected || !mine} onClick={() => selected && onCheckin(selected.id)}><CheckCircle2 size={16} />Check in to event</button>{selected && !mine && <span className="inline-warning"><AlertCircle size={14} />You need to register for this event first.</span>}</div><div className="checkin-tip"><span><ShieldCheck size={16} /></span><p><strong>A fair and friendly check-in.</strong>Each volunteer can check in once per event. QR makes check-in easier, but organizers may verify attendance in person.</p></div></div></div></section>;
}

function CertificateModal({ certificate, onClose }: { certificate: { volunteerName: string; eventTitle: string; eventDate: string; hours: number; issuedAt: string }; onClose: () => void }) {
  return <div className="modal-backdrop certificate-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className="certificate-modal" role="dialog" aria-modal="true" aria-labelledby="certificate-title"><button className="icon-btn certificate-close" onClick={onClose} aria-label="Close certificate"><X size={19} /></button><div className="certificate-border"><div className="certificate-seal"><Sprout size={24} /></div><span className="eyebrow">GOODHANDS COLLECTIVE</span><h2 id="certificate-title">Certificate of<br /><em>Appreciation</em></h2><p className="certificate-intro">This certificate is proudly presented to</p><div className="certificate-name">{certificate.volunteerName}</div><p className="certificate-copy">In grateful recognition of your generous service at</p><strong className="certificate-event">{certificate.eventTitle}</strong><p className="certificate-copy">Your time and care help our community grow.</p><div className="certificate-footer"><span><strong>{certificate.hours} hours</strong><small>of community service</small></span><span className="certificate-date"><strong>{fullDate(certificate.eventDate)}</strong><small>{dateLabel(certificate.issuedAt, { month: "long", day: "numeric", year: "numeric" })} · issued</small></span></div><div className="certificate-mark"><Heart size={14} /> GOOD GROWS HERE</div></div><div className="certificate-actions"><p>Print or save as PDF from your browser’s print dialog.</p><button className="button button-primary" onClick={() => window.print()}><FileText size={15} />Print / Save PDF</button></div></div></div>;
}

export default App;
