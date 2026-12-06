import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import mongoose, { Schema } from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";

type Role = "admin" | "volunteer";
type Person = {
  id: string;
  name: string;
  email: string;
  role: Role;
  phone: string;
  skills: string[];
  availability: string;
};
type EventRecord = {
  id: string;
  title: string;
  description: string;
  location: string;
  date: string;
  capacity: number;
  requiredVolunteers: number;
  status: "upcoming" | "completed" | "cancelled";
  registrations: string[];
  createdBy: string;
};
type Checkin = { id: string; eventId: string; volunteerId: string; checkedInAt: string };
type Claims = { id: string; role: Role; name: string; email: string };
type AuthedRequest = Request & { user?: Claims };

const demoMode = !process.env.MONGODB_URI;
const jwtSecretConfigured = Boolean(process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 32);
const jwtConfigMissing = process.env.VERCEL === "1" && !jwtSecretConfigured;
if (!demoMode && !jwtSecretConfigured) {
  throw new Error("JWT_SECRET must be set to at least 32 characters when MongoDB is configured.");
}
const jwtSecret = process.env.JWT_SECRET ?? randomBytes(48).toString("hex");
export const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN?.split(",") ?? "http://localhost:5173" }));
app.use(express.json({ limit: "1mb" }));

let mongoConnection: Promise<typeof mongoose> | null = null;
const ensureDatabase = async () => {
  if (demoMode || mongoose.connection.readyState === 1) return;
  if (!mongoConnection) {
    mongoConnection = mongoose.connect(process.env.MONGODB_URI!).catch((error: unknown) => {
      mongoConnection = null;
      throw error;
    });
  }
  await mongoConnection;
};
app.use("/api", (_req, _res, next) => {
  if (jwtConfigMissing && !(_req.method === "GET" && _req.path === "/health")) {
    return _res.status(503).json({ error: "Server setup is incomplete: configure JWT_SECRET (32+ characters) in the Vercel Production environment, then redeploy." });
  }
  void ensureDatabase().then(() => next()).catch(next);
});

const UserModel = mongoose.model(
  "VolunteerUser",
  new Schema(
    {
      name: { type: String, required: true, trim: true, maxlength: 100 },
      email: { type: String, required: true, unique: true, lowercase: true, trim: true },
      passwordHash: { type: String, required: true },
      role: { type: String, enum: ["admin", "volunteer"], default: "volunteer" },
      phone: { type: String, default: "" },
      skills: { type: [String], default: [] },
      availability: { type: String, default: "" },
    },
    { timestamps: true },
  ),
);
const EventModel = mongoose.model(
  "VolunteerEvent",
  new Schema(
    {
      title: { type: String, required: true, trim: true, maxlength: 120 },
      description: { type: String, required: true, maxlength: 2000 },
      location: { type: String, required: true, maxlength: 200 },
      date: { type: Date, required: true },
      capacity: { type: Number, required: true, min: 1 },
      requiredVolunteers: { type: Number, required: true, min: 1 },
      status: { type: String, enum: ["upcoming", "completed", "cancelled"], default: "upcoming" },
      registrations: [{ type: Schema.Types.ObjectId, ref: "VolunteerUser" }],
      createdBy: { type: Schema.Types.ObjectId, ref: "VolunteerUser", required: true },
    },
    { timestamps: true },
  ),
);
const AttendanceModel = mongoose.model(
  "VolunteerAttendance",
  new Schema(
    {
      eventId: { type: Schema.Types.ObjectId, ref: "VolunteerEvent", required: true },
      volunteerId: { type: Schema.Types.ObjectId, ref: "VolunteerUser", required: true },
      checkedInAt: { type: Date, default: Date.now },
    },
    { timestamps: true },
  ).index({ eventId: 1, volunteerId: 1 }, { unique: true }),
);

const today = new Date();
today.setHours(0, 0, 0, 0);
const addDays = (days: number) => new Date(today.getTime() + days * 86_400_000).toISOString();
const people = new Map<string, Person>([
  ["demo-admin", { id: "demo-admin", name: "Maya Chen", email: "maya@goodhands.demo", role: "admin", phone: "", skills: [], availability: "" }],
  ["demo-volunteer", { id: "demo-volunteer", name: "Jordan Lee", email: "jordan@goodhands.demo", role: "volunteer", phone: "+1 555 014 0284", skills: ["Community outreach", "First aid"], availability: "Weekends" }],
  ["demo-sam", { id: "demo-sam", name: "Sam Rivera", email: "sam@goodhands.demo", role: "volunteer", phone: "", skills: ["Gardening"], availability: "Weekends" }],
]);
const events = new Map<string, EventRecord>([
  ["evt-garden", { id: "evt-garden", title: "Community Garden Morning", description: "Help neighbors plant the spring beds and prepare our shared garden for the season.", location: "Riverside Community Garden", date: addDays(2), capacity: 18, requiredVolunteers: 12, status: "upcoming", registrations: ["demo-volunteer", "demo-sam"], createdBy: "demo-admin" }],
  ["evt-pantry", { id: "evt-pantry", title: "Neighborhood Pantry Packing", description: "Pack fresh produce and pantry staples for local families. All experience levels welcome.", location: "Eastside Community Hub", date: addDays(5), capacity: 24, requiredVolunteers: 16, status: "upcoming", registrations: ["demo-volunteer"], createdBy: "demo-admin" }],
  ["evt-cleanup", { id: "evt-cleanup", title: "Creekside Cleanup", description: "A morning of litter pickup and trail care along the creek.", location: "Willow Creek Trailhead", date: addDays(9), capacity: 30, requiredVolunteers: 20, status: "upcoming", registrations: [], createdBy: "demo-admin" }],
  ["evt-reading", { id: "evt-reading", title: "Saturday Story Circle", description: "Read with children and help make the library a welcoming place.", location: "Maple Street Library", date: addDays(-8), capacity: 12, requiredVolunteers: 8, status: "completed", registrations: ["demo-volunteer", "demo-sam"], createdBy: "demo-admin" }],
]);
const checkins = new Map<string, Checkin>([
  ["demo-reading", { id: "demo-reading", eventId: "evt-reading", volunteerId: "demo-volunteer", checkedInAt: addDays(-8) }],
  ["demo-sam-reading", { id: "demo-sam-reading", eventId: "evt-reading", volunteerId: "demo-sam", checkedInAt: addDays(-8) }],
]);

const publicPerson = (person: Person) => ({
  id: person.id, name: person.name, email: person.email, role: person.role,
  phone: person.phone, skills: person.skills, availability: person.availability,
});
const issueToken = (person: Person) => jwt.sign(
  { id: person.id, role: person.role, name: person.name, email: person.email },
  jwtSecret,
  { expiresIn: "12h" },
);
const auth = (req: AuthedRequest, res: Response, next: NextFunction) => {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Please sign in to continue." });
  try {
    req.user = jwt.verify(token, jwtSecret) as Claims;
    next();
  } catch {
    return res.status(401).json({ error: "Your session has expired. Please sign in again." });
  }
};
const adminOnly = (req: AuthedRequest, res: Response, next: NextFunction) => {
  if (req.user?.role !== "admin") return res.status(403).json({ error: "This action is available to NGO admins only." });
  next();
};
const asyncRoute = (fn: (req: AuthedRequest, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    void fn(req as AuthedRequest, res).catch(next);
  };
const personById = async (id: string): Promise<Person | null> => {
  if (demoMode) return people.get(id) ?? null;
  const user = await UserModel.findById(id).lean();
  return user ? {
    id: String(user._id), name: user.name, email: user.email, role: user.role as Role,
    phone: user.phone, skills: user.skills, availability: user.availability,
  } : null;
};
const eventById = async (id: string): Promise<EventRecord | null> => {
  if (demoMode) return events.get(id) ?? null;
  const event = await EventModel.findById(id).lean();
  return event ? {
    id: String(event._id), title: event.title, description: event.description,
    location: event.location, date: new Date(event.date).toISOString(),
    capacity: event.capacity, requiredVolunteers: event.requiredVolunteers,
    status: event.status as EventRecord["status"], registrations: event.registrations.map(String),
    createdBy: String(event.createdBy),
  } : null;
};
const routeParam = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] ?? "" : value ?? "";
const allPeople = async () => demoMode
  ? [...people.values()]
  : (await UserModel.find().lean()).map((user) => ({
      id: String(user._id), name: user.name, email: user.email, role: user.role as Role,
      phone: user.phone, skills: user.skills, availability: user.availability,
    }));
const allEvents = async () => demoMode
  ? [...events.values()]
  : (await EventModel.find().sort({ date: 1 }).lean()).map((event) => ({
      id: String(event._id), title: event.title, description: event.description,
      location: event.location, date: new Date(event.date).toISOString(),
      capacity: event.capacity, requiredVolunteers: event.requiredVolunteers,
      status: event.status as EventRecord["status"], registrations: event.registrations.map(String),
      createdBy: String(event.createdBy),
    }));
const allCheckins = async () => demoMode
  ? [...checkins.values()]
  : (await AttendanceModel.find().lean()).map((entry) => ({
      id: String(entry._id), eventId: String(entry.eventId), volunteerId: String(entry.volunteerId),
      checkedInAt: new Date(entry.checkedInAt).toISOString(),
    }));
const validatedEvent = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(10).max(2000),
  location: z.string().trim().min(2).max(200),
  date: z.string().datetime(),
  capacity: z.number().int().min(1).max(10000),
  requiredVolunteers: z.number().int().min(1).max(10000),
});
const validatedProfile = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(40),
  skills: z.array(z.string().trim().min(1).max(40)).max(20),
  availability: z.string().trim().max(300),
});

app.get("/api/health", (_req, res) => res.json({
  ok: true,
  mode: demoMode ? "demo" : "mongodb",
  databaseConfigured: !demoMode,
  jwtSecretConfigured,
}));
app.post("/api/auth/demo", (req, res) => {
  if (!demoMode) return res.status(404).json({ error: "Demo access is disabled." });
  const input = z.object({ role: z.enum(["admin", "volunteer"]) }).safeParse(req.body);
  if (!input.success) return res.status(400).json({ error: "Choose an available demo role." });
  const person = people.get(input.data.role === "admin" ? "demo-admin" : "demo-volunteer");
  if (!person) return res.status(500).json({ error: "Demo account is unavailable." });
  return res.json({ token: issueToken(person), user: publicPerson(person), demo: true });
});
app.post("/api/auth/register", asyncRoute(async (req, res) => {
  const input = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254),
    password: z.string().min(10).max(128),
  }).safeParse(req.body);
  if (!input.success) return res.status(400).json({ error: input.error.issues[0]?.message ?? "Check your details and try again." });
  const email = input.data.email.toLowerCase();
  if (demoMode) {
    if ([...people.values()].some((p) => p.email === email)) return res.status(409).json({ error: "An account with that email already exists." });
    const person: Person = { id: `usr-${randomBytes(8).toString("hex")}`, name: input.data.name, email, role: "volunteer", phone: "", skills: [], availability: "" };
    people.set(person.id, person);
    return res.status(201).json({ token: issueToken(person), user: publicPerson(person), demo: true });
  }
  const person = await UserModel.create({ ...input.data, email, passwordHash: await bcrypt.hash(input.data.password, 12) });
  const user: Person = { id: String(person._id), name: person.name, email: person.email, role: "volunteer", phone: "", skills: [], availability: "" };
  return res.status(201).json({ token: issueToken(user), user, demo: false });
}));
app.post("/api/auth/login", asyncRoute(async (req, res) => {
  const input = z.object({ email: z.string().email(), password: z.string().min(1) }).safeParse(req.body);
  if (!input.success) return res.status(400).json({ error: "Enter a valid email and password." });
  if (demoMode) return res.status(401).json({ error: "Password sign-in is unavailable in demo mode. Use an explore button instead." });
  const account = await UserModel.findOne({ email: input.data.email.toLowerCase() });
  if (!account || !(await bcrypt.compare(input.data.password, account.passwordHash))) {
    return res.status(401).json({ error: "Email or password is incorrect." });
  }
  const person: Person = { id: String(account._id), name: account.name, email: account.email, role: account.role as Role, phone: account.phone, skills: account.skills, availability: account.availability };
  return res.json({ token: issueToken(person), user: person, demo: false });
}));
app.get("/api/auth/me", auth, asyncRoute(async (req, res) => {
  const person = await personById(req.user!.id);
  if (!person) return res.status(404).json({ error: "Your account could not be found." });
  return res.json({ user: publicPerson(person), demo: demoMode });
}));
app.patch("/api/profile", auth, asyncRoute(async (req, res) => {
  const input = validatedProfile.safeParse(req.body);
  if (!input.success) return res.status(400).json({ error: input.error.issues[0]?.message ?? "Check the profile fields." });
  if (demoMode) {
    const existing = people.get(req.user!.id);
    if (!existing) return res.status(404).json({ error: "Profile not found." });
    const updated = { ...existing, ...input.data };
    people.set(updated.id, updated);
    return res.json({ user: publicPerson(updated) });
  }
  const updated = await UserModel.findByIdAndUpdate(req.user!.id, input.data, { new: true, runValidators: true });
  if (!updated) return res.status(404).json({ error: "Profile not found." });
  return res.json({ user: publicPerson({ id: String(updated._id), name: updated.name, email: updated.email, role: updated.role as Role, phone: updated.phone, skills: updated.skills, availability: updated.availability }) });
}));

app.get("/api/events", auth, asyncRoute(async (req, res) => {
  const records = await allEvents();
  const visible = req.user!.role === "admin" ? records : records.filter((event) => event.status !== "cancelled");
  return res.json({ events: visible });
}));
app.post("/api/events", auth, adminOnly, asyncRoute(async (req, res) => {
  const input = validatedEvent.safeParse(req.body);
  if (!input.success) return res.status(400).json({ error: input.error.issues[0]?.message ?? "Check the event details." });
  if (new Date(input.data.date) <= new Date()) return res.status(400).json({ error: "Choose a future date for this event." });
  if (input.data.requiredVolunteers > input.data.capacity) return res.status(400).json({ error: "Required volunteers cannot exceed event capacity." });
  if (demoMode) {
    const event: EventRecord = { ...input.data, id: `evt-${randomBytes(6).toString("hex")}`, status: "upcoming", registrations: [], createdBy: req.user!.id };
    events.set(event.id, event);
    return res.status(201).json({ event });
  }
  const event = await EventModel.create({ ...input.data, createdBy: req.user!.id });
  return res.status(201).json({ event: await eventById(String(event._id)) });
}));
app.patch("/api/events/:id", auth, adminOnly, asyncRoute(async (req, res) => {
  const input = validatedEvent.partial().safeParse(req.body);
  if (!input.success) return res.status(400).json({ error: input.error.issues[0]?.message ?? "Check the event details." });
  const current = await eventById(routeParam(req.params.id));
  if (!current) return res.status(404).json({ error: "Event not found." });
  if (current.status === "cancelled" || current.status === "completed") return res.status(400).json({ error: "Completed or cancelled events cannot be edited." });
  const merged = { ...current, ...input.data };
  if (new Date(merged.date) <= new Date()) return res.status(400).json({ error: "Choose a future date for this event." });
  if (merged.requiredVolunteers > merged.capacity || merged.capacity < merged.registrations.length) return res.status(400).json({ error: "Capacity must cover current registrations and required volunteers." });
  if (demoMode) events.set(current.id, merged);
  else await EventModel.findByIdAndUpdate(current.id, input.data, { runValidators: true });
  return res.json({ event: await eventById(current.id) });
}));
app.delete("/api/events/:id", auth, adminOnly, asyncRoute(async (req, res) => {
  const current = await eventById(routeParam(req.params.id));
  if (!current) return res.status(404).json({ error: "Event not found." });
  if (current.status === "completed") return res.status(400).json({ error: "Completed events cannot be cancelled." });
  if (demoMode) events.set(current.id, { ...current, status: "cancelled" });
  else await EventModel.findByIdAndUpdate(current.id, { status: "cancelled" });
  return res.json({ message: "Event cancelled." });
}));
app.post("/api/events/:id/register", auth, asyncRoute(async (req, res) => {
  if (req.user!.role !== "volunteer") return res.status(403).json({ error: "Only volunteers can register for events." });
  const event = await eventById(routeParam(req.params.id));
  if (!event || event.status !== "upcoming" || new Date(event.date) <= new Date()) return res.status(404).json({ error: "This event is no longer available for registration." });
  if (event.registrations.includes(req.user!.id)) return res.status(409).json({ error: "You are already registered for this event." });
  if (event.registrations.length >= event.capacity) return res.status(409).json({ error: "This event has reached capacity." });
  if (demoMode) events.set(event.id, { ...event, registrations: [...event.registrations, req.user!.id] });
  else await EventModel.findByIdAndUpdate(event.id, { $addToSet: { registrations: req.user!.id } });
  return res.json({ message: "You're on the list!", event: await eventById(event.id) });
}));
app.delete("/api/events/:id/register", auth, asyncRoute(async (req, res) => {
  const event = await eventById(routeParam(req.params.id));
  if (!event || event.status !== "upcoming") return res.status(404).json({ error: "This event is no longer available." });
  if (!event.registrations.includes(req.user!.id)) return res.status(404).json({ error: "You are not registered for this event." });
  if (demoMode) events.set(event.id, { ...event, registrations: event.registrations.filter((id) => id !== req.user!.id) });
  else await EventModel.findByIdAndUpdate(event.id, { $pull: { registrations: req.user!.id } });
  return res.json({ message: "Your registration has been withdrawn." });
}));
app.get("/api/events/:id/registrations", auth, adminOnly, asyncRoute(async (req, res) => {
  const event = await eventById(routeParam(req.params.id));
  if (!event) return res.status(404).json({ error: "Event not found." });
  const checkinList = await allCheckins();
  const roster = await allPeople();
  return res.json({ registrations: event.registrations.map((id) => {
    const person = roster.find((item) => item.id === id);
    const attendance = checkinList.find((item) => item.eventId === event.id && item.volunteerId === id);
    return { user: person ? publicPerson(person) : null, checkedInAt: attendance?.checkedInAt ?? null };
  }).filter((entry) => entry.user) });
}));
app.post("/api/events/:id/check-in", auth, asyncRoute(async (req, res) => {
  if (req.user!.role !== "volunteer") return res.status(403).json({ error: "Sign in as a volunteer to check in." });
  const event = await eventById(routeParam(req.params.id));
  if (!event || event.status !== "upcoming") return res.status(404).json({ error: "This event is not open for check-in." });
  if (!event.registrations.includes(req.user!.id)) return res.status(403).json({ error: "Register for this event before checking in." });
  const checkInDate = new Date(event.date);
  const now = new Date();
  const startsAt = new Date(checkInDate.getTime() - 3 * 60 * 60 * 1000);
  const endsAt = new Date(checkInDate.getTime() + 24 * 60 * 60 * 1000);
  if (now < startsAt || now > endsAt) return res.status(400).json({ error: "Check-in opens 3 hours before the event and closes 24 hours after it starts." });
  if (demoMode) {
    const existing = [...checkins.values()].some((entry) => entry.eventId === event.id && entry.volunteerId === req.user!.id);
    if (existing) return res.status(409).json({ error: "You have already checked in for this event." });
    checkins.set(`${event.id}-${req.user!.id}`, { id: `${event.id}-${req.user!.id}`, eventId: event.id, volunteerId: req.user!.id, checkedInAt: now.toISOString() });
  } else {
    try { await AttendanceModel.create({ eventId: event.id, volunteerId: req.user!.id, checkedInAt: now }); }
    catch (error) {
      if (error instanceof mongoose.Error && error.name === "ValidationError") throw error;
      if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) return res.status(409).json({ error: "You have already checked in for this event." });
      throw error;
    }
  }
  return res.status(201).json({ message: "Check-in recorded. Thank you for showing up!", checkedInAt: now.toISOString() });
}));
app.post("/api/events/:id/attendance", auth, adminOnly, asyncRoute(async (req, res) => {
  const input = z.object({ email: z.string().email() }).safeParse(req.body);
  if (!input.success) return res.status(400).json({ error: "Enter a valid volunteer email address." });
  const event = await eventById(routeParam(req.params.id));
  if (!event) return res.status(404).json({ error: "Event not found." });
  const volunteer = (await allPeople()).find((person) => person.email.toLowerCase() === input.data.email.toLowerCase() && person.role === "volunteer");
  if (!volunteer || !event.registrations.includes(volunteer.id)) return res.status(404).json({ error: "That volunteer is not registered for this event." });
  if ((await allCheckins()).some((entry) => entry.eventId === event.id && entry.volunteerId === volunteer.id)) return res.status(409).json({ error: "Attendance is already recorded for this volunteer." });
  const entry: Checkin = { id: `${event.id}-${volunteer.id}`, eventId: event.id, volunteerId: volunteer.id, checkedInAt: new Date().toISOString() };
  if (demoMode) checkins.set(entry.id, entry);
  else await AttendanceModel.create({ eventId: event.id, volunteerId: volunteer.id });
  return res.status(201).json({ message: `Attendance recorded for ${volunteer.name}.` });
}));
app.get("/api/dashboard", auth, asyncRoute(async (req, res) => {
  const [records, attendance, roster] = await Promise.all([allEvents(), allCheckins(), allPeople()]);
  if (req.user!.role === "admin") {
    const upcoming = records.filter((event) => event.status === "upcoming" && new Date(event.date) > new Date()).sort((a, b) => a.date.localeCompare(b.date));
    const activeEvents = records.filter((event) => event.status !== "cancelled");
    const recent = attendance.slice(-5).reverse().map((entry) => ({
      ...entry,
      volunteer: roster.find((person) => person.id === entry.volunteerId)?.name ?? "Volunteer",
      eventTitle: records.find((event) => event.id === entry.eventId)?.title ?? "Event",
    }));
    return res.json({ volunteers: roster.filter((person) => person.role === "volunteer").length, upcomingEvents: upcoming.length, attendanceCount: attendance.length, fillRate: activeEvents.length ? Math.round(activeEvents.reduce((sum, event) => sum + event.registrations.length, 0) / activeEvents.reduce((sum, event) => sum + event.capacity, 0) * 100) : 0, events: upcoming.slice(0, 4), recent });
  }
  const mine = attendance.filter((entry) => entry.volunteerId === req.user!.id);
  const registered = records.filter((event) => event.registrations.includes(req.user!.id) && event.status === "upcoming");
  return res.json({ registered: registered.length, hours: mine.length * 3, attended: mine.length, events: registered.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4), attendance: mine.map((entry) => ({ ...entry, eventTitle: records.find((event) => event.id === entry.eventId)?.title ?? "Event" })) });
}));
app.get("/api/reports", auth, adminOnly, asyncRoute(async (req, res) => {
  const from = typeof req.query.from === "string" ? new Date(req.query.from) : null;
  const to = typeof req.query.to === "string" ? new Date(req.query.to) : null;
  if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) return res.status(400).json({ error: "Report dates are invalid." });
  const [attendance, roster, records] = await Promise.all([allCheckins(), allPeople(), allEvents()]);
  const eventId = typeof req.query.eventId === "string" ? req.query.eventId : "";
  const rows = attendance.filter((entry) => {
    const time = new Date(entry.checkedInAt);
    return (!from || time >= from) && (!to || time <= to) && (!eventId || entry.eventId === eventId);
  }).map((entry) => ({
    id: entry.id, date: entry.checkedInAt, volunteer: roster.find((person) => person.id === entry.volunteerId)?.name ?? "Volunteer",
    email: roster.find((person) => person.id === entry.volunteerId)?.email ?? "",
    event: records.find((event) => event.id === entry.eventId)?.title ?? "Event",
    eventId: entry.eventId, hours: 3,
  }));
  return res.json({ rows });
}));
app.get("/api/certificates/:eventId", auth, asyncRoute(async (req, res) => {
  if (req.user!.role !== "volunteer") return res.status(403).json({ error: "Certificates are available to volunteers." });
  const [event, attendance, person] = await Promise.all([
    eventById(routeParam(req.params.eventId)),
    allCheckins(),
    personById(req.user!.id),
  ]);
  if (!event || !person) return res.status(404).json({ error: "Event or volunteer account not found." });
  const record = attendance.find((entry) => entry.eventId === event.id && entry.volunteerId === person.id);
  if (!record) return res.status(404).json({ error: "A certificate is available after your attendance has been recorded." });
  return res.json({ certificate: { volunteerName: person.name, eventTitle: event.title, eventDate: event.date, hours: 3, issuedAt: record.checkedInAt } });
}));

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  void _next;
  if (error instanceof z.ZodError) return res.status(400).json({ error: error.issues[0]?.message ?? "Invalid input." });
  if (error instanceof mongoose.Error.ValidationError) return res.status(400).json({ error: Object.values(error.errors)[0]?.message ?? "Invalid data." });
  if (error instanceof mongoose.Error && error.name === "MongoServerError" && "code" in error && error.code === 11000) return res.status(409).json({ error: "An account with that email already exists." });
  console.error("API error:", error);
  return res.status(500).json({ error: "Something went wrong. Please try again." });
});
app.use(express.static(resolve(process.cwd(), "dist")));
app.use((req, res, next) => {
  if (req.method === "GET" && !req.path.startsWith("/api/")) return res.sendFile(resolve(process.cwd(), "dist", "index.html"));
  next();
});

const port = Number(process.env.PORT ?? 3001);
const start = async () => {
  await ensureDatabase();
  if (!demoMode) console.log("Connected to MongoDB.");
  app.listen(port, () => console.log(`Goodhands API listening on http://localhost:${port} (${demoMode ? "demo mode" : "MongoDB mode"})`));
};

if (process.env.VERCEL !== "1" && process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  void start().catch((error: unknown) => {
    console.error("Could not start API:", error);
    process.exitCode = 1;
  });
}

export default app;
