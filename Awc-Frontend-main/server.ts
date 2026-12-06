import { setServers } from "node:dns";
setServers(["8.8.8.8", "8.8.4.4"]);
import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { createServer as createViteServer } from "vite";
import nodemailer from "nodemailer";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { MongoClient, type Db } from "mongodb";

const app = express();
app.set("trust proxy", 1);
const PORT = 3000;

app.use(express.json({ limit: "8mb" }));

app.use("/api", (req, res, next) => {
  if (req.path !== "/stream") {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
  }
  next();
});

const DATA_DIR_EARLY = path.join(process.cwd(), "data");
if (!fs.existsSync(DATA_DIR_EARLY)) {
  fs.mkdirSync(DATA_DIR_EARLY, { recursive: true });
}
function loadOrCreateSessionSecret(): string {
  const envSecret = (process.env.SESSION_SECRET || "").trim();
  if (envSecret) return envSecret;
  const secretFile = path.join(DATA_DIR_EARLY, ".session_secret");
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, "utf8").trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(secretFile, generated, { encoding: "utf8", mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString("hex");
  }
}

const SESSION_SECRET = loadOrCreateSessionSecret();
const BOOTSTRAPPED_ADMIN_EMAIL = "adminawc@psgtech.ac.in";
const COOKIE_NAME = "awc_session";

const ALLOWED_CMS_COLLECTIONS = new Set([
  "activities",
  "awareness",
  "adoptions",
  "gallery",
  "team",
  "testimonials",
  "events",
  "announcements",
]);

const SINGLETON_TABLES = new Set(["stats", "admin_auth", "email_settings"]);
const DESC_SORTED_TABLES = new Set([
  "users",
  "applications",
  "queries",
  "event_registrations",
  "rescues",
  "emails",
  "awareness",
  "adoptions",
  "adoption_requests",
]);

const DATA_DIR = path.join(process.cwd(), "data");
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// --- MONGODB + LOCAL FILE FALLBACK ABSTRACTION ---
let mongoDb: Db | null = null;
let mongoConnected = false;

async function initMongoIfConfigured(): Promise<void> {
  const uri = (process.env.MONGODB_URI || "").trim();
  if (!uri) {
    console.log("[AWC DB] MONGODB_URI not set — running with local server store fallback.");
    return;
  }
  try {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
    await client.connect();
    const explicitDb = (process.env.MONGODB_DB_NAME || "").trim();
    const defaultDb = client.db();
    mongoDb = explicitDb
      ? client.db(explicitDb)
      : defaultDb.databaseName === "test"
      ? client.db("awc_psgtech")
      : defaultDb;
    mongoConnected = true;
    console.log(`[AWC DB] Connected to MongoDB database "${mongoDb.databaseName}".`);
  } catch (err) {
    console.warn("[AWC DB] MongoDB connection failed, using server store fallback:", err);
    mongoDb = null;
    mongoConnected = false;
  }
}

function safeTablePath(table: string): string {
  const clean = table.replace(/[^a-zA-Z0-9_\-]/g, "");
  const resolved = path.resolve(DATA_DIR, `${clean}.json`);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Invalid collection path");
  }
  return resolved;
}

function sortRowsIfApplicable<T>(table: string, rows: T[]): T[] {
  if (!DESC_SORTED_TABLES.has(table)) return rows;
  return [...rows].sort((a: any, b: any) => {
    const ta = new Date(a?.created_at || a?.timestamp || 0).getTime();
    const tb = new Date(b?.created_at || b?.timestamp || 0).getTime();
    return tb - ta;
  });
}

async function readTable<T>(table: string, defaultValue: T): Promise<T> {
  if (mongoDb && mongoConnected) {
    try {
      const col = mongoDb.collection<any>(table);
      if (SINGLETON_TABLES.has(table)) {
        const docId = table === "stats" ? "stats" : "primary";
        const doc = await col.findOne({ _id: docId }, { projection: { _id: 0 } });
        if (doc) return doc as T;
        await col.updateOne(
          { _id: docId },
          { $setOnInsert: { ...(defaultValue as Record<string, any>) } },
          { upsert: true }
        );
        return defaultValue;
      }

      const rawDocs = await col.find({}).toArray();
      const docs = rawDocs.map(({ _id, ...rest }: any) => ({
        ...rest,
        id: rest.id || (_id ? String(_id) : undefined),
      }));
      return sortRowsIfApplicable(table, docs) as unknown as T;
    } catch (err) {
      console.warn(`[AWC DB] MongoDB read fallback for ${table}:`, err);
    }
  }

  const filePath = safeTablePath(table);
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify(defaultValue, null, 2), "utf8");
    return defaultValue;
  }
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as T;
    if (Array.isArray(parsed)) {
      return sortRowsIfApplicable(table, parsed) as unknown as T;
    }
    return parsed;
  } catch {
    return defaultValue;
  }
}

async function writeTable<T>(table: string, data: T): Promise<void> {
  if (mongoDb && mongoConnected) {
    try {
      const col = mongoDb.collection<any>(table);
      if (SINGLETON_TABLES.has(table)) {
        const docId = table === "stats" ? "stats" : "primary";
        await col.updateOne(
          { _id: docId },
          { $set: { ...(data as Record<string, any>), updatedAt: new Date().toISOString() } },
          { upsert: true }
        );
        return;
      }
      if (Array.isArray(data)) {
        await col.deleteMany({});
        if (data.length > 0) {
          await col.insertMany(data.map((item) => ({ ...item })));
        }
        return;
      }
    } catch (err) {
      console.error(`[AWC DB] MongoDB write failed for ${table}:`, err);
    }
  }

  const filePath = safeTablePath(table);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
}

async function insertRecord<T extends Record<string, any>>(
  table: string,
  record: T,
  defaultSeed: T[] = []
): Promise<T> {
  if (mongoDb && mongoConnected) {
    await mongoDb.collection<any>(table).insertOne({ ...record });
    return record;
  }
  const rows = await readTable<T[]>(table, defaultSeed);
  rows.unshift(record);
  await writeTable(table, rows);
  return record;
}

async function updateRecord<T extends Record<string, any>>(
  table: string,
  keyField: string,
  keyValue: string,
  patch: Record<string, any>,
  defaultSeed: T[] = []
): Promise<T | null> {
  const safeKey = cleanStr(keyValue, 200);
  if (mongoDb && mongoConnected) {
    const updated = await mongoDb.collection<any>(table).findOneAndUpdate(
      { [keyField]: safeKey },
      { $set: patch },
      { returnDocument: "after", projection: { _id: 0 } }
    );
    return (updated as T) || null;
  }
  const rows = await readTable<T[]>(table, defaultSeed);
  const idx = rows.findIndex((r: any) => String(r[keyField]) === safeKey);
  if (idx === -1) return null;
  rows[idx] = { ...rows[idx], ...patch };
  await writeTable(table, rows);
  return rows[idx];
}

async function deleteRecord(
  table: string,
  keyField: string,
  keyValue: string,
  defaultSeed: any[] = []
): Promise<boolean> {
  const safeKey = cleanStr(keyValue, 200);
  if (mongoDb && mongoConnected) {
    const res = await mongoDb.collection<any>(table).deleteOne({ [keyField]: safeKey });
    return res.deletedCount > 0;
  }
  const rows = await readTable<any[]>(table, defaultSeed);
  const filtered = rows.filter((r: any) => String(r[keyField]) !== safeKey);
  if (filtered.length === rows.length) return false;
  await writeTable(table, filtered);
  return true;
}

// --- REAL-TIME MULTI-COMPUTER SSE BROADCAST ---
const sseClients = new Set<express.Response>();

function broadcastSync(resource: string): void {
  const payload = `data: ${JSON.stringify({ type: "sync", resource, ts: Date.now() })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

app.get("/api/stream", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
  res.write(`data: ${JSON.stringify({ type: "connected", ts: Date.now() })}\n\n`);

  sseClients.add(res);
  const keepAlive = setInterval(() => {
    try {
      res.write(`: ping\n\n`);
    } catch {
      clearInterval(keepAlive);
      sseClients.delete(res);
    }
  }, 25000);

  req.on("close", () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
  });
});

// --- CRYPTO & SESSION HELPERS ---
function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(":")) return false;
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, "hex");
    const derived = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derived.length) return false;
    return crypto.timingSafeEqual(keyBuf, derived);
  } catch {
    return false;
  }
}

interface SessionPayload {
  uid: string;
  email: string;
  role: "admin" | "student";
  name: string;
  isBootstrappedAdmin?: boolean;
  exp: number;
}

function signToken(payload: Omit<SessionPayload, "exp">): string {
  const full: SessionPayload = {
    ...payload,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(full)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): SessionPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(encoded)
    .digest("base64url");
  try {
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const decoded = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as SessionPayload;
    if (!decoded || typeof decoded.exp !== "number" || Date.now() > decoded.exp) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function parseCookies(req: express.Request): Record<string, string> {
  const header = req.headers.cookie || "";
  const out: Record<string, string> = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function setSessionCookie(req: express.Request, res: express.Response, token: string): void {
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "");
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "");
  const isHttps = proto.includes("https");
  const isLocalHttp = !isHttps && (host.startsWith("localhost") || host.startsWith("127.0.0.1"));

  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "Max-Age=604800",
    "HttpOnly",
  ];
  if (isLocalHttp) {
    attrs.push("SameSite=Lax");
  } else {
    attrs.push("Secure", "SameSite=None", "Partitioned");
  }
  res.setHeader("Set-Cookie", attrs.join("; "));
}

function clearSessionCookie(req: express.Request, res: express.Response): void {
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "");
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "");
  const isHttps = proto.includes("https");
  const isLocalHttp = !isHttps && (host.startsWith("localhost") || host.startsWith("127.0.0.1"));

  const attrs = [
    `${COOKIE_NAME}=`,
    "Path=/",
    "Max-Age=0",
    "HttpOnly",
  ];
  if (isLocalHttp) {
    attrs.push("SameSite=Lax");
  } else {
    attrs.push("Secure", "SameSite=None", "Partitioned");
  }
  res.setHeader("Set-Cookie", attrs.join("; "));
}

function cleanStr(v: unknown, max: number): string {
  return String(v ?? "").trim().slice(0, max);
}

function sanitizeMediaUrl(v: unknown, allowDataImage = false, max = 1500000): string {
  const s = cleanStr(v, max);
  if (!s) return "";
  if (allowDataImage && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(s)) {
    return s;
  }
  if (s.startsWith("/") && !s.startsWith("//")) {
    return s;
  }
  try {
    const parsed = new URL(s);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    // Reject malformed or dangerous schemes (e.g. javascript:, data:text/html)
  }
  return "";
}

// --- DEFAULT SEED DATA ---
const defaultStats = [
  { value: 1018, suffix: "+", label: "Animals fed weekly" },
  { value: 304, suffix: "+", label: "Rescues completed" },
  { value: 83, suffix: "%", label: "Rehoming success rate" },
  { value: 20, suffix: "", label: "Vaccination drives" },
];

const defaultActivities = [
  {
    id: "1",
    num: "01",
    tag: "Daily · Campus-wide",
    title: "Campus Feeding",
    image:
      "https://customer-assets-jt897jd0.emergentagent.net/job_pathu-builder/artifacts/p999x2i2_image.png",
    description:
      "Every morning, before the first lecture bell, our volunteers walk the campus with warm meals for our four-legged residents.",
  },
  {
    id: "2",
    num: "02",
    tag: "On-call · City-wide",
    title: "Emergency Rescue",
    image:
      "https://customer-assets-jt897jd0.emergentagent.net/job_pathu-builder/artifacts/0e03l8t1_image.png",
    description:
      "A 24/7 rescue line for injured strays across Coimbatore — trained volunteers, first-aid kits, and a network of partner clinics.",
  },
  {
    id: "3",
    num: "03",
    tag: "Year-round",
    title: "Pet Adoption",
    image:
      "https://customer-assets-jt897jd0.emergentagent.net/job_pathu-builder/artifacts/n14dxh8s_image.png",
    description:
      "Rehabilitated dogs, cats and birds waiting for a forever home. Every adoption is a promise kept for life.",
  },
  {
    id: "4",
    num: "04",
    tag: "Monthly",
    title: "Vaccination Camps",
    image:
      "https://customer-assets-jt897jd0.emergentagent.net/job_pathu-builder/artifacts/0e03l8t1_image.png",
    description:
      "Free anti-rabies and preventive care camps in partnership with local veterinarians — because prevention is protection.",
  },
  {
    id: "5",
    num: "05",
    tag: "Semester",
    title: "Awareness Programs",
    image:
      "https://customer-assets-jt897jd0.emergentagent.net/job_pathu-builder/artifacts/ya3x6dg3_image.png",
    description:
      "Workshops, campus talks and street theatre — because coexistence begins with understanding.",
  },
  {
    id: "6",
    num: "06",
    tag: "Seasonal",
    title: "Tree Plantation",
    image:
      "https://customer-assets-jt897jd0.emergentagent.net/job_pathu-builder/artifacts/ya3x6dg3_image.png",
    description:
      "Every rescue needs a home. Every home needs a canopy. We plant, we water, we nurture.",
  },
];

const defaultGallery = [
  {
    id: "g1",
    image:
      "https://customer-assets-jt897jd0.emergentagent.net/job_pathu-builder/artifacts/0e03l8t1_image.png",
    caption: "AWC team at Humane Animal Society",
    category: "Events",
  },
  {
    id: "g2",
    image:
      "https://customer-assets-jt897jd0.emergentagent.net/job_pathu-builder/artifacts/p999x2i2_image.png",
    caption: "Feeding drive — campus stray animals",
    category: "Rescue",
  },
  {
    id: "g3",
    image:
      "https://customer-assets-jt897jd0.emergentagent.net/job_pathu-builder/artifacts/ya3x6dg3_image.png",
    caption: "Shelter cleaning & sanitation drive",
    category: "Events",
  },
  {
    id: "g4",
    image:
      "https://customer-assets-jt897jd0.emergentagent.net/job_pathu-builder/artifacts/n14dxh8s_image.png",
    caption: "HAS partner rescue center",
    category: "Rescue",
  },
  {
    id: "g5",
    image:
      "https://customer-assets-jt897jd0.emergentagent.net/job_pathu-builder/artifacts/0e03l8t1_image.png",
    caption: "Volunteers with rescued dog",
    category: "Dogs",
  },
  {
    id: "g6",
    image:
      "https://customer-assets-jt897jd0.emergentagent.net/job_pathu-builder/artifacts/p999x2i2_image.png",
    caption: "Feeding rescued cattle",
    category: "Rescue",
  },
  {
    id: "g7",
    image:
      "https://customer-assets-jt897jd0.emergentagent.net/job_pathu-builder/artifacts/ya3x6dg3_image.png",
    caption: "Team plantation activity",
    category: "Events",
  },
];

const defaultTestimonials = [
  {
    id: "t1",
    quote:
      "AWC didn't just rescue Kaju — they rescued a piece of my own humanity. This club is the beating heart of PSG.",
    name: "Nithya S.",
    role: "Alumna, 2019 · Adopted 'Kaju'",
  },
  {
    id: "t2",
    quote:
      "Being part of AWC taught me what it means to show up — quietly, consistently, at 6 a.m. for someone who can’t thank you.",
    name: "Rahul M.",
    role: "Core Volunteer, Batch of 2024",
  },
  {
    id: "t3",
    quote:
      "They handled our injured campus stray with the professionalism of a city NGO. Truly remarkable students.",
    name: "Dr. L. Iyengar",
    role: "Veterinary Partner, GreenPaws Clinic",
  },
];

const defaultTeam = [
  {
    id: "tm0",
    initials: "RK",
    role: "Faculty Coordinator",
    name: "Dr. Ramesh Kannan",
    dept: "Dept. of Biotechnology",
    bio: "Professor, mentor and AWC's quiet backbone since 2020. You will find him at every 6 a.m. feeding round, thermos in hand.",
    is_faculty: true,
  },
  { id: "tm1", initials: "AK", role: "Secretary", name: "Ananya Krishnan", dept: "CSE · Final Year", is_faculty: false },
  { id: "tm2", initials: "VB", role: "Joint Secretary", name: "Vignesh Balaji", dept: "Mechanical · Third Year", is_faculty: false },
  { id: "tm3", initials: "PS", role: "Treasurer", name: "Priya Sundaram", dept: "ECE · Third Year", is_faculty: false },
  { id: "tm4", initials: "KR", role: "Technical Lead", name: "Karthik R.", dept: "IT · Second Year", is_faculty: false },
  { id: "tm5", initials: "MN", role: "Media Head", name: "Meera Nair", dept: "EEE · Final Year", is_faculty: false },
  { id: "tm6", initials: "AP", role: "Design Lead", name: "Arjun Patel", dept: "Fashion Tech · Third Year", is_faculty: false },
  { id: "tm7", initials: "SI", role: "Volunteer Coordinator", name: "Sneha Iyer", dept: "Biomedical · Second Year", is_faculty: false },
];

const defaultEvents = [
  {
    id: "e1",
    title: "Weekly Feeding Round",
    image: "/assets/images/feed_campus.png",
    date: "Every Weekend (Updated by Admin)",
    time: "6:00 AM - 7:30 AM",
    location: "PSG Tech Campus (Hostel Quadrangle & South Gate)",
    description:
      "Join our morning feeding volunteers providing nutritious warm meals for over 40 resident campus animals.",
  },
  {
    id: "e2",
    title: "Anti-Rabies Vaccination Camp",
    image: "/assets/images/rescue_vet.png",
    date: "Upcoming (Admin will announce exact date)",
    time: "9:00 AM - 2:00 PM",
    location: "GreenPaws Clinic & PSG Tech Helpdesk",
    description:
      "Free anti-rabies vaccination, health check-up and deworming drive in partnership with local veterinarians.",
  },
  {
    id: "e3",
    title: "Tree Plantation & Green Sanctuary Drive",
    image: "/assets/images/plantation_green.png",
    date: "Upcoming (Admin will announce exact date)",
    time: "7:00 AM - 11:30 AM",
    location: "PSG Tech South Gate & Botanical Reserve",
    description:
      "Planting shade saplings along hostel paths to create cooling shelters for campus animals and birds.",
  },
  {
    id: "e4",
    title: "Pet Adoption & Rehoming Fair",
    image: "/assets/images/adoption_care.png",
    date: "Upcoming (Admin will announce exact date)",
    time: "10:00 AM - 4:00 PM",
    location: "Open Air Grounds, PSG Tech",
    description:
      "Assisting with adoption dossiers and screening loving forever homes for rescued puppies and kittens.",
  },
];

const defaultAnnouncements = [
  { id: "a1", title: "Welcome new volunteers, Batch 2026!", date: "2026-07-15", body: "Orientation on July 22 at 5pm at the AWC office." },
  { id: "a2", title: "Adoption drive success", date: "2026-07-10", body: "12 dogs and 4 cats found forever homes last weekend." },
];

const defaultAwareness = [
  {
    id: "aw1",
    title: "Emergency Pet & Stray First Aid Basics",
    category: "First Aid",
    video_url: "https://www.youtube.com/watch?v=Yxtbvo2rFEA",
    thumbnail: "/assets/images/rescue_vet.png",
    duration: "5 min",
    description:
      "Essential first-aid steps every student rescuer should know before transporting an injured animal to a veterinary clinic.",
    created_at: "2026-07-20T09:00:00.000Z",
  },
  {
    id: "aw2",
    title: "Street Dog Behaviour & Rabies Awareness",
    category: "Rabies Awareness",
    video_url: "https://www.youtube.com/watch?v=Fmn89Uorkms",
    thumbnail: "/assets/images/feed_campus.png",
    duration: "4 min",
    description:
      "Understanding canine body language on campus and how community vaccination keeps both students and dogs safe.",
    created_at: "2026-07-18T09:00:00.000Z",
  },
  {
    id: "aw3",
    title: "Dog Bite Immediate First Aid & Prevention",
    category: "First Aid",
    video_url: "https://www.youtube.com/watch?v=lYQP0oX8zaU",
    thumbnail: "/assets/images/about_shelter_dogs_1784629418108.jpg",
    duration: "3 min",
    description:
      "Medical guidance on immediate 15-minute wound washing and timely post-exposure anti-rabies vaccination protocols.",
    created_at: "2026-07-15T09:00:00.000Z",
  },
  {
    id: "aw4",
    title: "Community Stray Coexistence & ABC Drives",
    category: "Campus Care",
    video_url: "https://www.youtube.com/watch?v=_OJvemb9bdw",
    thumbnail: "/assets/images/adoption_care.png",
    duration: "6 min",
    description:
      "Why humane Animal Birth Control (ABC), morning feeding zones, and compassionate coexistence create calmer campuses.",
    created_at: "2026-07-10T09:00:00.000Z",
  },
];

const defaultAdoptions = [
  {
    id: "adp1",
    name: "Milo",
    species: "Dog",
    breed: "Indian Pariah (Indie)",
    age: "5 Months",
    gender: "Male",
    vaccinated: "Yes (DHPPi & 1st Anti-Rabies)",
    sterilized: "Scheduled at 6 months",
    location: "AWC Campus Foster Zone, PSG Tech",
    temperament: "Playful, affectionate, quick learner, loves morning campus walks.",
    health_notes: "Vet-cleared by GreenPaws Clinic, dewormed, healthy appetite.",
    image: "",
    status: "Available",
    created_at: "2026-07-22T09:00:00.000Z",
  },
  {
    id: "adp2",
    name: "Chai",
    species: "Cat",
    breed: "Ginger Tabby Shorthair",
    age: "3 Months",
    gender: "Female",
    vaccinated: "Yes (1st Tricat Done)",
    sterilized: "Due at 5 months",
    location: "Peelamedu Student Foster Care",
    temperament: "Gentle, purrs easily, litter-trained and comfortable indoors.",
    health_notes: "Rescued near Canteen Lane, fully recovered and flea-treated.",
    image: "",
    status: "Available",
    created_at: "2026-07-21T09:00:00.000Z",
  },
  {
    id: "adp3",
    name: "Bruno",
    species: "Dog",
    breed: "Indian Pariah (Indie)",
    age: "2 Years",
    gender: "Male",
    vaccinated: "Fully Vaccinated",
    sterilized: "Yes (ABC Neutered)",
    location: "South Gate Care Sanctuary, PSG Tech",
    temperament: "Calm, loyal, gentle around students, walks well on a leash.",
    health_notes: "Routine yearly booster completed; great for a family home or yard.",
    image: "",
    status: "Available",
    created_at: "2026-07-19T09:00:00.000Z",
  },
  {
    id: "adp4",
    name: "Nila",
    species: "Cat",
    breed: "Calico Shorthair",
    age: "8 Months",
    gender: "Female",
    vaccinated: "Fully Vaccinated",
    sterilized: "Yes (Spayed)",
    location: "GreenPaws Foster Network, Coimbatore",
    temperament: "Quiet, independent yet affectionate, loves sunny windowsills.",
    health_notes: "Healthy spayed young cat, ideal for apartments and quiet homes.",
    image: "",
    status: "Available",
    created_at: "2026-07-16T09:00:00.000Z",
  },
];

const defaultQueries = [
  {
    id: "q-1",
    user_id: "u-seed-1",
    name: "Karthik Raja",
    email: "karthik.r@psgtech.ac.in",
    phone: "9876543210",
    activity_title: "Emergency Rescue",
    query_type: "Incident / Emergency Rescue",
    subject: "Limping stray dog near Mech lab block",
    description:
      "Found a brown stray dog with a limping left front paw near the mechanical workshop back gate. Need rescue / first aid team assistance.",
    location: "Mech Lab Back Gate",
    urgency: "high",
    status: "in_progress",
    reply:
      "Our rescue volunteer Vignesh (Mechanical 3rd yr) has visited with the first aid kit and applied antiseptic dressing. We will monitor closely during the evening patrol.",
    replied_at: "2026-07-20T10:30:00.000Z",
    created_at: "2026-07-20T08:15:00.000Z",
  },
  {
    id: "q-2",
    user_id: "u-seed-2",
    name: "Divya Bharathi",
    email: "divya.b@psgtech.ac.in",
    phone: "9843219876",
    activity_title: "Campus Feeding",
    query_type: "Feeding Schedule & Zones",
    subject: "Feeding timings during semester exams",
    description:
      "Will the morning 6 AM feeding routine continue without change during the upcoming semester exams? Can day-scholars join on weekends?",
    location: "Hostel Zone D",
    urgency: "low",
    status: "resolved",
    reply:
      "Yes! Animal care never stops. A dedicated rotation of day-scholars and local volunteers will handle the 6 AM rounds throughout exam weeks. You are warmly welcome to join the Saturday team!",
    replied_at: "2026-07-18T16:00:00.000Z",
    created_at: "2026-07-18T14:20:00.000Z",
  },
];

interface AdminRecord {
  email: string;
  name: string;
  passwordHash: string;
  claimedAt?: string;
}

interface UserRecord {
  id: string;
  uid: string;
  name: string;
  email: string;
  passwordHash: string;
  role: "student" | "admin";
  register_no?: string;
  department?: string;
  year?: string;
  phone?: string;
  created_at: string;
}

interface DelegatedAdminRecord {
  uid: string;
  email: string;
  name: string;
  created_at: string;
}

// --- AUTHENTICATION MIDDLEWARE ---
async function resolveAuthUser(req: express.Request): Promise<{
  uid: string;
  id: string;
  email: string;
  name: string;
  role: "admin" | "student";
  isBootstrappedAdmin: boolean;
  register_no?: string;
  department?: string;
  year?: string;
  phone?: string;
} | null> {
  let token = "";
  const authHeader = req.headers.authorization;
  let usedCookie = false;

  if (authHeader && authHeader.startsWith("Bearer ")) {
    token = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req);
    if (cookies[COOKIE_NAME]) {
      token = cookies[COOKIE_NAME];
      usedCookie = true;
    }
  }

  if (!token) return null;

  // CSRF defense on cookie-authenticated mutations
  if (usedCookie && ["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    const xrw = req.headers["x-requested-with"];
    const origin = req.headers.origin;
    const host = String(req.headers["x-forwarded-host"] || req.headers.host || "");
    let originOk = false;
    if (origin && host) {
      try {
        originOk = new URL(origin).host === host;
      } catch {
        originOk = false;
      }
    }
    if (xrw !== "XMLHttpRequest" && !originOk) {
      return null;
    }
  }

  const payload = verifyToken(token);
  if (!payload) return null;

  if (payload.uid === "primary-admin" || payload.isBootstrappedAdmin) {
    const adminAuth = await readTable<AdminRecord>("admin_auth", {
      email: BOOTSTRAPPED_ADMIN_EMAIL,
      name: "AWC Administrator",
      passwordHash: "",
    });
    return {
      uid: "primary-admin",
      id: "primary-admin",
      email: adminAuth.email || BOOTSTRAPPED_ADMIN_EMAIL,
      name: adminAuth.name || "AWC Administrator",
      role: "admin",
      isBootstrappedAdmin: true,
    };
  }

  const users = await readTable<UserRecord[]>("users", []);
  const found = users.find((u) => u.id === payload.uid || u.uid === payload.uid);
  if (!found) return null;

  const admins = await readTable<DelegatedAdminRecord[]>("admins", []);
  const isDelegatedAdmin = admins.some((a) => a.uid === found.id);

  return {
    uid: found.id,
    id: found.id,
    email: found.email,
    name: found.name,
    role: isDelegatedAdmin ? "admin" : "student",
    isBootstrappedAdmin: false,
    register_no: found.register_no,
    department: found.department,
    year: found.year,
    phone: found.phone,
  };
}

// --- DB STATUS ENDPOINT ---
app.get("/api/db-status", (_req, res) => {
  res.json({
    mode: mongoDb && mongoConnected ? "mongodb" : "server_store",
    connected: true,
    mongoConnected,
    database: mongoDb?.databaseName || null,
  });
});

// --- AUTH ENDPOINTS ---
app.get("/api/auth/admin-status", async (_req, res) => {
  const adminAuth = await readTable<AdminRecord>("admin_auth", {
    email: BOOTSTRAPPED_ADMIN_EMAIL,
    name: "AWC Administrator",
    passwordHash: "",
  });
  const hasEnvPasscode = Boolean((process.env.ADMIN_PASSCODE || "").trim());
  const claimed = Boolean(adminAuth.passwordHash);
  res.json({
    claimed: claimed || hasEnvPasscode,
    hasEnvPasscode,
  });
});

app.post("/api/auth/claim-admin", async (req, res) => {
  const envPasscode = (process.env.ADMIN_PASSCODE || "").trim();
  if (envPasscode) {
    res.status(409).json({
      detail: "Admin passcode is already managed via server environment settings. Use Sign In.",
    });
    return;
  }

  const existing = await readTable<AdminRecord>("admin_auth", {
    email: BOOTSTRAPPED_ADMIN_EMAIL,
    name: "AWC Administrator",
    passwordHash: "",
  });

  if (existing.passwordHash) {
    res.status(409).json({
      detail: "Admin account has already been claimed. Please Sign In with your admin password.",
    });
    return;
  }

  const email = cleanStr(req.body?.email || BOOTSTRAPPED_ADMIN_EMAIL, 180).toLowerCase();
  const name = cleanStr(req.body?.name || "AWC Administrator", 120) || "AWC Administrator";
  const password = String(req.body?.password || "");

  if (!email || !email.includes("@")) {
    res.status(400).json({ detail: "Please enter a valid admin email address." });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ detail: "Admin password must be at least 6 characters long." });
    return;
  }

  const updated: AdminRecord = {
    email,
    name,
    passwordHash: hashPassword(password),
    claimedAt: new Date().toISOString(),
  };
  await writeTable("admin_auth", updated);

  const token = signToken({
    uid: "primary-admin",
    email: updated.email,
    role: "admin",
    name: updated.name,
    isBootstrappedAdmin: true,
  });
  setSessionCookie(req, res, token);

  res.json({
    access_token: token,
    user: {
      id: "primary-admin",
      uid: "primary-admin",
      name: updated.name,
      email: updated.email,
      role: "admin",
      isBootstrappedAdmin: true,
    },
  });
});

app.post("/api/auth/login", async (req, res) => {
  const cleanId = cleanStr(req.body?.email, 180).toLowerCase();
  const password = String(req.body?.password || "");

  if (!cleanId || !password) {
    res.status(400).json({ detail: "Email and password are required." });
    return;
  }

  const adminAuth = await readTable<AdminRecord>("admin_auth", {
    email: BOOTSTRAPPED_ADMIN_EMAIL,
    name: "AWC Administrator",
    passwordHash: "",
  });
  const adminEmail = (adminAuth.email || BOOTSTRAPPED_ADMIN_EMAIL).toLowerCase();
  const envPasscode = (process.env.ADMIN_PASSCODE || "").trim();

  if (cleanId === adminEmail) {
    let validAdmin = false;
    if (adminAuth.passwordHash) {
      validAdmin = verifyPassword(password, adminAuth.passwordHash);
    } else if (envPasscode) {
      const a = Buffer.from(password);
      const b = Buffer.from(envPasscode);
      validAdmin = a.length === b.length && crypto.timingSafeEqual(a, b);
    } else {
      res.status(400).json({
        detail: "Admin password is not set yet. Use 'Set Up Admin Password' once to create it.",
        needsSetup: true,
      });
      return;
    }

    if (!validAdmin) {
      res.status(401).json({ detail: "Invalid email or password. Please check your credentials and try again." });
      return;
    }

    const token = signToken({
      uid: "primary-admin",
      email: adminEmail,
      role: "admin",
      name: adminAuth.name || "AWC Administrator",
      isBootstrappedAdmin: true,
    });
    setSessionCookie(req, res, token);

    res.json({
      access_token: token,
      user: {
        id: "primary-admin",
        uid: "primary-admin",
        name: adminAuth.name || "AWC Administrator",
        email: adminEmail,
        role: "admin",
        isBootstrappedAdmin: true,
      },
    });
    return;
  }

  const users = await readTable<UserRecord[]>("users", []);
  const found = users.find(
    (u) =>
      u.email.toLowerCase() === cleanId ||
      (u.register_no && u.register_no.toLowerCase() === cleanId)
  );

  if (!found || !verifyPassword(password, found.passwordHash)) {
    res.status(401).json({ detail: "Invalid email or password. Please check your credentials and try again." });
    return;
  }

  const admins = await readTable<DelegatedAdminRecord[]>("admins", []);
  const isDelegatedAdmin = admins.some((a) => a.uid === found.id);
  const role: "admin" | "student" = isDelegatedAdmin ? "admin" : "student";

  const token = signToken({
    uid: found.id,
    email: found.email,
    role,
    name: found.name,
    isBootstrappedAdmin: false,
  });
  setSessionCookie(req, res, token);

  res.json({
    access_token: token,
    user: {
      id: found.id,
      uid: found.id,
      name: found.name,
      email: found.email,
      role,
      isBootstrappedAdmin: false,
      register_no: found.register_no || "",
      department: found.department || "",
      year: found.year || "",
      phone: found.phone || "",
    },
  });
});

app.post("/api/auth/register", async (req, res) => {
  const name = cleanStr(req.body?.name, 120);
  const email = cleanStr(req.body?.email, 180).toLowerCase();
  const password = String(req.body?.password || "");
  const registerNo = cleanStr(req.body?.register_no, 40).toUpperCase();
  const department = cleanStr(req.body?.department || "PSG College of Technology", 140);
  const year = cleanStr(req.body?.year || "1st Year", 60);
  const phone = cleanStr(req.body?.phone, 30);

  if (!name || !email || !email.includes("@")) {
    res.status(400).json({ detail: "Full Name and valid Email Address are required." });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ detail: "Password must be at least 6 characters long." });
    return;
  }

  const adminAuth = await readTable<AdminRecord>("admin_auth", {
    email: BOOTSTRAPPED_ADMIN_EMAIL,
    name: "AWC Administrator",
    passwordHash: "",
  });

  if (
    email === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() ||
    email === (adminAuth.email || "").toLowerCase()
  ) {
    res.status(400).json({ detail: "This email is reserved for the Primary Admin account. Please Sign In." });
    return;
  }

  const users = await readTable<UserRecord[]>("users", []);
  if (users.some((u) => u.email.toLowerCase() === email)) {
    res.status(400).json({ detail: "An account with this email already exists. Please use Sign In instead." });
    return;
  }
  if (registerNo && users.some((u) => u.register_no && u.register_no.toUpperCase() === registerNo)) {
    res.status(400).json({ detail: `Roll / Register No "${registerNo}" is already registered. Please Sign In.` });
    return;
  }

  const id = `u_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  const newUser: UserRecord = {
    id,
    uid: id,
    name,
    email,
    passwordHash: hashPassword(password),
    role: "student",
    register_no: registerNo || "STUDENT",
    department,
    year,
    phone,
    created_at: new Date().toISOString(),
  };

  await insertRecord("users", newUser);
  broadcastSync("users");

  // Send Welcome & Account Confirmation email (non-fatal if SMTP isn't configured)
  const welcomeDelivery = await createStudentEmailNotice({
    recipient_uid: newUser.id,
    to: newUser.email,
    subject: "Welcome to Animal Welfare Club (PSG Tech) — Account Confirmed",
    body: [
      `Dear ${newUser.name},`,
      "",
      "Welcome to the Animal Welfare Club (PSG College of Technology)! Your student portal account is now active.",
      "",
      `Register / Roll No: ${newUser.register_no}`,
      `Department: ${newUser.department}`,
      `Year of Study: ${newUser.year}`,
      `Registered Email: ${newUser.email}`,
      "",
      "From your portal you can:",
      "• Register for campus feeding drives, vaccination camps & workshops",
      "• Apply to join an AWC volunteer team",
      "• Report urgent animal rescues with live campus GPS",
      "• Watch Animal Welfare Awareness videos and ask questions",
      "",
      "Warm regards,",
      "Animal Welfare Club · PSG Tech",
    ].join("\n"),
  }).catch(() => ({ delivered: false }));

  const token = signToken({
    uid: newUser.id,
    email: newUser.email,
    role: "student",
    name: newUser.name,
    isBootstrappedAdmin: false,
  });
  setSessionCookie(req, res, token);

  res.json({
    access_token: token,
    email_sent: Boolean(welcomeDelivery?.delivered),
    user: {
      id: newUser.id,
      uid: newUser.id,
      name: newUser.name,
      email: newUser.email,
      role: "student",
      isBootstrappedAdmin: false,
      register_no: newUser.register_no,
      department: newUser.department,
      year: newUser.year,
      phone: newUser.phone,
    },
  });
});

interface PasswordResetRecord {
  id: string;
  email: string;
  uid: string;
  otpHash: string;
  expiresAt: string;
  attempts: number;
  createdAt: string;
}

app.post("/api/auth/reset-password", async (req, res) => {
  const email = cleanStr(req.body?.email, 180).toLowerCase();
  if (!email || !email.includes("@") || /[\r\n]/.test(email)) {
    res.status(400).json({ detail: "Please enter a valid registered email address." });
    return;
  }

  const smtp = await getSmtpConfig();
  if (!smtp.configured) {
    res.status(400).json({
      detail:
        "Real Gmail delivery is not connected yet. Ask an AWC Admin to connect Club Gmail inside Admin Panel → Email & Password.",
    });
    return;
  }

  const adminAuth = await readTable<AdminRecord>("admin_auth", {
    email: BOOTSTRAPPED_ADMIN_EMAIL,
    name: "AWC Administrator",
    passwordHash: "",
  });
  if (
    email === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() ||
    email === (adminAuth.email || "").toLowerCase()
  ) {
    res.status(400).json({
      detail: "Primary Admin credentials are updated inside Admin Panel > Account Settings or via ADMIN_PASSCODE.",
    });
    return;
  }

  const users = await readTable<UserRecord[]>("users", []);
  const found = users.find((u) => u.email.toLowerCase() === email);
  if (!found) {
    res.status(404).json({
      detail: "No student account found with this email address. Please use Student Sign Up first.",
    });
    return;
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const now = Date.now();
  const expiresAt = new Date(now + 15 * 60 * 1000).toISOString();

  const existingResets = await readTable<PasswordResetRecord[]>("password_resets", []);
  const remaining = existingResets.filter(
    (r) =>
      String(r.email || "").toLowerCase() !== email &&
      new Date(r.expiresAt).getTime() > now
  );
  const newReset: PasswordResetRecord = {
    id: `rst_${now}_${crypto.randomBytes(3).toString("hex")}`,
    email,
    uid: found.id,
    otpHash: hashPassword(otp),
    expiresAt,
    attempts: 0,
    createdAt: new Date(now).toISOString(),
  };
  await writeTable("password_resets", [newReset, ...remaining]);

  const mailResult = await sendRealSmtpMail({
    to: found.email,
    subject: "AWC PSG Tech — Password Reset Verification Code",
    text: [
      `Dear ${found.name},`,
      "",
      "We received a request to reset your Animal Welfare Club (PSG Tech) student portal password.",
      "",
      `Your 6-digit verification code is: ${otp}`,
      "",
      "This code will expire in 15 minutes. Enter it on the Sign In page to set a new password.",
      "If you did not request this, you can safely ignore this email.",
      "",
      "Warm regards,",
      "Animal Welfare Club · PSG Tech",
    ].join("\n"),
  });

  if (!mailResult.delivered) {
    res.status(502).json({
      detail:
        "Could not send verification email right now. Please ask an AWC Admin to verify SMTP Email Delivery settings.",
    });
    return;
  }

  res.json({
    success: true,
    message: `A 6-digit verification code has been sent to ${found.email}. Check your inbox (and spam folder).`,
  });
});

app.post("/api/auth/reset-password/confirm", async (req, res) => {
  const email = cleanStr(req.body?.email, 180).toLowerCase();
  const code = cleanStr(req.body?.code, 12).replace(/\s+/g, "");
  const newPassword = String(req.body?.new_password || "");

  if (!email || !email.includes("@")) {
    res.status(400).json({ detail: "Valid email address is required." });
    return;
  }
  if (!/^\d{6}$/.test(code)) {
    res.status(400).json({ detail: "Please enter the 6-digit verification code sent to your email." });
    return;
  }
  if (newPassword.length < 6) {
    res.status(400).json({ detail: "New password must be at least 6 characters long." });
    return;
  }

  const resets = await readTable<PasswordResetRecord[]>("password_resets", []);
  const rec = resets.find((r) => r.email.toLowerCase() === email);
  if (!rec) {
    res.status(400).json({ detail: "No active reset code found. Please request a new code." });
    return;
  }

  if (Date.now() > new Date(rec.expiresAt).getTime()) {
    await writeTable(
      "password_resets",
      resets.filter((r) => String(r.email || "").toLowerCase() !== email)
    );
    res.status(400).json({ detail: "Verification code expired. Please request a new code." });
    return;
  }

  if (rec.attempts >= 5) {
    await writeTable(
      "password_resets",
      resets.filter((r) => String(r.email || "").toLowerCase() !== email)
    );
    res.status(400).json({ detail: "Too many incorrect attempts. Please request a new verification code." });
    return;
  }

  if (!verifyPassword(code, rec.otpHash)) {
    const updatedResets = resets.map((r) =>
      r.id === rec.id ? { ...r, attempts: (r.attempts || 0) + 1 } : r
    );
    await writeTable("password_resets", updatedResets);
    res.status(400).json({ detail: "Incorrect verification code. Please check your email and try again." });
    return;
  }

  const updatedUser = await updateRecord<UserRecord>("users", "id", rec.uid, {
    passwordHash: hashPassword(newPassword),
    updated_at: new Date().toISOString(),
  });
  await writeTable(
    "password_resets",
    resets.filter((r) => String(r.email || "").toLowerCase() !== email)
  );

  if (!updatedUser) {
    res.status(404).json({ detail: "Student account not found." });
    return;
  }

  void createStudentEmailNotice({
    recipient_uid: updatedUser.id,
    to: updatedUser.email,
    subject: "AWC PSG Tech — Your Password Was Reset",
    body: [
      `Dear ${updatedUser.name},`,
      "",
      "Your Animal Welfare Club (PSG Tech) student portal password has been updated successfully.",
      "If you did not make this change, please contact an AWC coordinator immediately.",
      "",
      "Warm regards,",
      "Animal Welfare Club · PSG Tech",
    ].join("\n"),
  }).catch(() => {});

  res.json({
    success: true,
    message: "Password updated! You can now sign in with your new password.",
  });
});

app.get("/api/auth/me", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ detail: "Not signed in" });
    return;
  }
  res.json({ user });
});

app.put("/api/auth/profile", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ detail: "Please sign in first." });
    return;
  }

  if (user.isBootstrappedAdmin) {
    res.json({ user });
    return;
  }

  const patch = {
    name: cleanStr(req.body?.name ?? user.name, 120) || user.name,
    register_no: cleanStr(req.body?.register_no ?? user.register_no, 40).toUpperCase(),
    department: cleanStr(req.body?.department ?? user.department, 140),
    year: cleanStr(req.body?.year ?? user.year, 60),
    phone: cleanStr(req.body?.phone ?? user.phone, 30),
    updated_at: new Date().toISOString(),
  };

  const updated = await updateRecord<UserRecord>("users", "id", user.uid, patch);
  if (!updated) {
    res.status(404).json({ detail: "User not found" });
    return;
  }
  broadcastSync("users");

  res.json({
    user: {
      ...user,
      name: updated.name,
      register_no: updated.register_no,
      department: updated.department,
      year: updated.year,
      phone: updated.phone,
    },
  });
});

app.post("/api/auth/logout", (req, res) => {
  clearSessionCookie(req, res);
  res.json({ success: true });
});

// --- ADMIN CREDENTIALS & DELEGATION ---
app.get("/api/admin/credentials", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || !user.isBootstrappedAdmin) {
    res.status(403).json({ detail: "Primary Admin access required" });
    return;
  }
  const adminAuth = await readTable<AdminRecord>("admin_auth", {
    email: BOOTSTRAPPED_ADMIN_EMAIL,
    name: "AWC Administrator",
    passwordHash: "",
  });
  res.json({
    email: adminAuth.email || BOOTSTRAPPED_ADMIN_EMAIL,
    name: adminAuth.name || "AWC Administrator",
    hasEnvPasscode: Boolean((process.env.ADMIN_PASSCODE || "").trim()),
  });
});

app.put("/api/admin/credentials", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || !user.isBootstrappedAdmin) {
    res.status(403).json({ detail: "Primary Admin access required" });
    return;
  }

  const adminAuth = await readTable<AdminRecord>("admin_auth", {
    email: BOOTSTRAPPED_ADMIN_EMAIL,
    name: "AWC Administrator",
    passwordHash: "",
  });

  const currentPassword = String(req.body?.current_password || "");
  if (!currentPassword) {
    res.status(400).json({ detail: "Current password is required to update credentials." });
    return;
  }

  const envPasscode = (process.env.ADMIN_PASSCODE || "").trim();
  let currentValid = false;
  if (adminAuth.passwordHash) {
    currentValid = verifyPassword(currentPassword, adminAuth.passwordHash);
  } else if (envPasscode) {
    const a = Buffer.from(currentPassword);
    const b = Buffer.from(envPasscode);
    currentValid = a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  if (!currentValid) {
    res.status(401).json({ detail: "Current password is incorrect." });
    return;
  }

  const nextEmail = cleanStr(req.body?.email || adminAuth.email || BOOTSTRAPPED_ADMIN_EMAIL, 180).toLowerCase();
  if (!nextEmail || !nextEmail.includes("@")) {
    res.status(400).json({ detail: "Please enter a valid email address." });
    return;
  }

  const nextName = cleanStr(req.body?.name || adminAuth.name || "AWC Administrator", 120);
  const newPass = String(req.body?.new_password || "");

  if (newPass && newPass.length < 6) {
    res.status(400).json({ detail: "New password must be at least 6 characters long." });
    return;
  }

  let nextHash = adminAuth.passwordHash;
  if (newPass) {
    nextHash = hashPassword(newPass);
  } else if (!nextHash && envPasscode) {
    nextHash = hashPassword(currentPassword);
  }

  const updated: AdminRecord = {
    ...adminAuth,
    email: nextEmail,
    name: nextName,
    passwordHash: nextHash,
    claimedAt: adminAuth.claimedAt || new Date().toISOString(),
  };

  await writeTable("admin_auth", updated);

  const token = signToken({
    uid: "primary-admin",
    email: updated.email,
    role: "admin",
    name: updated.name,
    isBootstrappedAdmin: true,
  });
  setSessionCookie(req, res, token);

  res.json({
    success: true,
    access_token: token,
    user: {
      id: "primary-admin",
      uid: "primary-admin",
      name: updated.name,
      email: updated.email,
      role: "admin",
      isBootstrappedAdmin: true,
    },
    admin: { email: updated.email, name: updated.name },
  });
});

app.get("/api/admin/email-status", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }
  const smtp = await getSmtpConfig();
  res.json({
    configured: smtp.configured,
    source: smtp.source,
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    senderEmail: smtp.fromEmail || smtp.user || "",
    updatedAt: smtp.updatedAt || "",
  });
});

app.put("/api/admin/email-settings", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }

  const smtpUser = cleanStr(req.body?.smtp_user, 180).toLowerCase();
  const rawHost = cleanStr(req.body?.smtp_host, 140) || "smtp.gmail.com";
  const host = rawHost;
  const rawPort = Number(req.body?.smtp_port);
  const port = Number.isFinite(rawPort) && rawPort >= 1 && rawPort <= 65535 ? rawPort : 465;
  const secure = port === 465;

  if (!smtpUser || !smtpUser.includes("@") || /[\r\n]/.test(smtpUser)) {
    res.status(400).json({ detail: "Please enter a valid sender Gmail address." });
    return;
  }

  const rawInputPass = String(req.body?.smtp_pass || "").trim();
  const saved = await readTable<any>("email_settings", {});
  let pass = host.toLowerCase().includes("gmail")
    ? rawInputPass.replace(/\s+/g, "")
    : rawInputPass;

  if (!pass && saved?.smtpUser === smtpUser && saved?.encryptedPass) {
    pass = decryptSmtpSecret(saved.encryptedPass);
  }

  if (!pass || /[\r\n]/.test(pass)) {
    res.status(400).json({
      detail: "Please enter your 16-character Google App Password (no spaces needed).",
    });
    return;
  }

  const testRecipient = cleanStr(req.body?.test_to || smtpUser, 180).toLowerCase();
  if (!testRecipient || !testRecipient.includes("@") || /[\r\n]/.test(testRecipient)) {
    res.status(400).json({ detail: "Please enter a valid recipient email for test verification." });
    return;
  }

  const overrideCfg: ResolvedSmtpConfig = {
    configured: true,
    source: "admin_panel",
    host,
    port,
    secure,
    user: smtpUser,
    pass,
    fromEmail: smtpUser,
  };

  const verifyResult = await sendRealSmtpMail(
    {
      to: testRecipient,
      subject: "AWC PSG Tech — Gmail Delivery Connected!",
      text: [
        `Hello ${user.name || "AWC Coordinator"},`,
        "",
        "Your Animal Welfare Club (PSG Tech) portal is now connected to real Gmail delivery.",
        `Connected Sender Gmail: ${smtpUser}`,
        "",
        "Students will now receive real Gmail emails for:",
        "• Event Registrations & Upcoming Event Reminders",
        "• Student Sign Up & Password Reset OTP Codes",
        "• Volunteer Applications & Coordinator Approvals",
        "• Emergency Rescue Updates, Queries & Awareness Videos",
        "",
        "Animal Welfare Club · PSG Tech",
      ].join("\n"),
    },
    overrideCfg
  );

  if (!verifyResult.delivered) {
    res.status(400).json({
      detail:
        verifyResult.reason ||
        "Could not sign in to Gmail SMTP. Please verify your Gmail address and 16-character Google App Password.",
    });
    return;
  }

  const nowIso = new Date().toISOString();
  await writeTable("email_settings", {
    enabled: true,
    smtpUser,
    fromEmail: smtpUser,
    host,
    port,
    encryptedPass: encryptSmtpSecret(pass),
    updatedAt: nowIso,
    updatedBy: user.email,
  });

  res.json({
    success: true,
    configured: true,
    source: "admin_panel",
    senderEmail: smtpUser,
    host,
    port,
    testedTo: testRecipient,
    messageId: verifyResult.messageId || "",
    updatedAt: nowIso,
  });
});

app.delete("/api/admin/email-settings", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }
  await writeTable("email_settings", {
    enabled: false,
    smtpUser: "",
    fromEmail: "",
    host: "smtp.gmail.com",
    port: 465,
    encryptedPass: "",
    updatedAt: new Date().toISOString(),
  });
  const smtp = await getSmtpConfig();
  res.json({
    success: true,
    configured: smtp.configured,
    source: smtp.source,
    senderEmail: smtp.fromEmail || smtp.user || "",
  });
});

app.post("/api/admin/email-test", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }

  const smtp = await getSmtpConfig();
  if (!smtp.configured) {
    res.status(400).json({
      detail: "Club Gmail is not connected yet. Connect your Gmail + App Password below first.",
    });
    return;
  }

  const toEmail = cleanStr(req.body?.to_email || smtp.fromEmail || user.email, 180).toLowerCase();
  if (!toEmail || !toEmail.includes("@") || /[\r\n]/.test(toEmail)) {
    res.status(400).json({ detail: "Please enter a valid recipient email address." });
    return;
  }

  const result = await sendRealSmtpMail({
    to: toEmail,
    subject: "AWC PSG Tech — Real Email Delivery Test Successful",
    text: [
      `Hello ${user.name || "AWC Admin"},`,
      "",
      "This is a live test email from your Animal Welfare Club (PSG College of Technology) portal.",
      `SMTP Server: ${smtp.host}:${smtp.port}`,
      `Sender: ${smtp.fromEmail}`,
      "",
      "Real student email notifications are now working for:",
      "• Student Sign Up & Welcome Confirmation",
      "• Volunteer Applications & Admin Approvals",
      "• Event Registrations & Event Reminders",
      "• Emergency Rescue Tickets & Rescue Updates",
      "• Activity Queries & Coordinator Replies",
      "• New Awareness Video Alerts",
      "• Password Reset Verification Codes",
      "",
      "Animal Welfare Club · PSG Tech",
    ].join("\n"),
  });

  if (!result.delivered) {
    res.status(502).json({
      detail: result.reason || "Gmail test delivery failed. Verify your Gmail App Password.",
    });
    return;
  }

  res.json({
    success: true,
    to: toEmail,
    messageId: result.messageId || "",
  });
});

app.get("/api/admins", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || !user.isBootstrappedAdmin) {
    res.status(403).json({ detail: "Primary Admin access required" });
    return;
  }
  const admins = await readTable<DelegatedAdminRecord[]>("admins", []);
  res.json(admins);
});

app.post("/api/admins", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || !user.isBootstrappedAdmin) {
    res.status(403).json({ detail: "Primary Admin access required" });
    return;
  }

  const uid = cleanStr(req.body?.uid, 128);
  const email = cleanStr(req.body?.email, 180).toLowerCase();
  const name = cleanStr(req.body?.name || "AWC Coordinator", 120);

  if (!uid || !email) {
    res.status(400).json({ detail: "User ID and Email are required." });
    return;
  }

  const admins = await readTable<DelegatedAdminRecord[]>("admins", []);
  if (!admins.some((a) => a.uid === uid)) {
    await insertRecord("admins", {
      uid,
      email,
      name,
      created_at: new Date().toISOString(),
    });
    broadcastSync("admins");
  }
  res.json({ success: true });
});

app.delete("/api/admins/:uid", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || !user.isBootstrappedAdmin) {
    res.status(403).json({ detail: "Primary Admin access required" });
    return;
  }
  await deleteRecord("admins", "uid", cleanStr(req.params.uid, 128));
  broadcastSync("admins");
  res.json({ success: true });
});

// --- STUDENTS LIST (ADMIN) ---
app.get("/api/users", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }
  const users = await readTable<UserRecord[]>("users", []);
  const admins = await readTable<DelegatedAdminRecord[]>("admins", []);
  const adminUids = new Set(admins.map((a) => a.uid));

  res.json(
    users.map((u) => ({
      id: u.id,
      uid: u.id,
      name: u.name,
      email: u.email,
      role: adminUids.has(u.id) ? "admin" : "student",
      register_no: u.register_no || "—",
      department: u.department || "—",
      year: u.year || "—",
      phone: u.phone || "—",
      created_at: u.created_at,
    }))
  );
});

app.delete("/api/users/:id", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }
  const id = cleanStr(req.params.id, 128);
  await deleteRecord("users", "id", id);
  await deleteRecord("admins", "uid", id);
  broadcastSync("users");
  broadcastSync("admins");
  res.json({ success: true });
});

// --- STATS ---
app.get("/api/content/stats", async (_req, res) => {
  const stats = await readTable("stats", { value: defaultStats });
  res.json(stats);
});

app.put("/api/content/stats", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }
  const rawList = Array.isArray(req.body?.value) ? req.body.value : defaultStats;
  const cleanList = rawList.slice(0, 10).map((s: any) => ({
    value: Number(s?.value) || 0,
    suffix: cleanStr(s?.suffix, 16),
    label: cleanStr(s?.label, 120),
  }));
  const updated = { value: cleanList };
  await writeTable("stats", updated);
  broadcastSync("stats");
  res.json(updated);
});

function escapeEmailHtml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatBrandedEmailHtml(subject: string, bodyText: string): string {
  const safeSubject = escapeEmailHtml(subject);
  const paragraphs = String(bodyText || "")
    .split(/\n{2,}/)
    .map((block) => {
      const safeBlock = escapeEmailHtml(block).replace(/\n/g, "<br/>");
      return `<p style="margin:0 0 14px 0;line-height:1.6;color:#1e3a2a;font-size:14px;">${safeBlock}</p>`;
    })
    .join("");

  return `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f6f1e3;padding:24px;">
      <div style="max-width:580px;margin:0 auto;background:#ffffff;border:1px solid #d9d0b8;border-radius:16px;overflow:hidden;">
        <div style="background:#1e3a2a;color:#efe6cf;padding:18px 24px;">
          <div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#e89670;font-weight:700;">PSG College of Technology</div>
          <div style="font-size:20px;font-weight:700;margin-top:4px;">Animal Welfare Club · Official Notice</div>
        </div>
        <div style="padding:24px;">
          <h2 style="margin:0 0 16px 0;font-size:17px;color:#1e3a2a;">${safeSubject}</h2>
          ${paragraphs}
        </div>
        <div style="background:#efe6cf;padding:14px 24px;font-size:11px;color:#1e3a2a;opacity:0.8;">
          Animal Welfare Club · PSG College of Technology, Peelamedu, Coimbatore · Helpline: +91 94422 12345
        </div>
      </div>
    </div>
  `.trim();
}

function stripEnvQuotes(val: string | undefined): string {
  return String(val || "").trim().replace(/^["']|["']$/g, "").trim();
}

function getConfigEncryptionKey(): Buffer {
  return crypto.scryptSync(SESSION_SECRET, "awc-smtp-aes-salt-v1", 32);
}

function encryptSmtpSecret(plain: string): string {
  const key = getConfigEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
}

function decryptSmtpSecret(payload: string): string {
  try {
    const parts = String(payload || "").split(":");
    if (parts.length !== 3) return "";
    const [ivHex, tagHex, encHex] = parts;
    const key = getConfigEncryptionKey();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    const dec = Buffer.concat([decipher.update(Buffer.from(encHex, "hex")), decipher.final()]);
    return dec.toString("utf8");
  } catch {
    return "";
  }
}

interface ResolvedSmtpConfig {
  configured: boolean;
  source: "env" | "admin_panel" | "none";
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromEmail: string;
  updatedAt?: string;
}

async function getSmtpConfig(): Promise<ResolvedSmtpConfig> {
  const envUser = stripEnvQuotes(process.env.SMTP_USER);
  const rawEnvPass = stripEnvQuotes(process.env.SMTP_PASS);
  if (envUser && rawEnvPass) {
    const rawHost = stripEnvQuotes(process.env.SMTP_HOST);
    const host = rawHost || "smtp.gmail.com";
    const pass = host.toLowerCase().includes("gmail")
      ? rawEnvPass.replace(/\s+/g, "")
      : rawEnvPass;
    const rawPort = Number(stripEnvQuotes(process.env.SMTP_PORT));
    const port = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 465;
    const secure = port === 465;
    const fromEmail = stripEnvQuotes(process.env.SMTP_FROM) || envUser;
    return { configured: true, source: "env", host, port, secure, user: envUser, pass, fromEmail };
  }

  try {
    const saved = await readTable<any>("email_settings", {});
    if (saved && saved.enabled !== false && saved.smtpUser && saved.encryptedPass) {
      const pass = decryptSmtpSecret(saved.encryptedPass);
      if (pass) {
        const host = cleanStr(saved.host || "smtp.gmail.com", 140);
        const portNum = Number(saved.port);
        const port = Number.isFinite(portNum) && portNum > 0 ? portNum : 465;
        return {
          configured: true,
          source: "admin_panel",
          host,
          port,
          secure: port === 465,
          user: cleanStr(saved.smtpUser, 180),
          pass,
          fromEmail: cleanStr(saved.fromEmail || saved.smtpUser, 180),
          updatedAt: cleanStr(saved.updatedAt || "", 64),
        };
      }
    }
  } catch {
    // Ignore read error and fall through to unconfigured
  }

  return {
    configured: false,
    source: "none",
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    user: "",
    pass: "",
    fromEmail: "",
  };
}

function formatSmtpAuthHint(rawMsg: string): string {
  if (/badcredentials|username and password not accepted|application-specific password|535/i.test(rawMsg)) {
    return "Gmail rejected login: Google requires a 16-character App Password (not your regular Gmail password). Enable 2-Step Verification on your Google Account and generate an App Password at myaccount.google.com/apppasswords.";
  }
  return rawMsg;
}

async function sendRealSmtpMail(
  params: {
    to: string;
    subject: string;
    text: string;
  },
  overrideConfig?: ResolvedSmtpConfig
): Promise<{ delivered: boolean; reason?: string; messageId?: string }> {
  const to = cleanStr(params.to, 180).toLowerCase();
  const subject = cleanStr(params.subject, 240);
  const text = cleanStr(params.text, 5000);

  if (!to || !to.includes("@") || /[\r\n]/.test(to) || /[\r\n]/.test(subject)) {
    return { delivered: false, reason: "Invalid recipient or subject format." };
  }

  const smtp = overrideConfig || (await getSmtpConfig());
  if (!smtp.configured) {
    return {
      delivered: false,
      reason: "Club Gmail is not connected yet. Connect Gmail in Admin Panel → Email & Password.",
    };
  }

  const trySend = async (port: number, secure: boolean) => {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port,
      secure,
      auth: { user: smtp.user, pass: smtp.pass },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 12000,
    });

    return transporter.sendMail({
      from: `"AWC PSG Tech" <${smtp.fromEmail}>`,
      replyTo: smtp.fromEmail,
      to,
      subject,
      text,
      html: formatBrandedEmailHtml(subject, text),
    });
  };

  try {
    const info = await trySend(smtp.port, smtp.secure);
    return { delivered: true, messageId: info?.messageId || "" };
  } catch (err: any) {
    const msg = String(err?.message || "SMTP send error");
    const isAuthErr =
      Number(err?.responseCode) === 535 ||
      /auth|invalid login|username and password|application-specific password|badcredentials/i.test(msg);

    if (!isAuthErr && smtp.port === 465) {
      try {
        const fallbackInfo = await trySend(587, false);
        return { delivered: true, messageId: fallbackInfo?.messageId || "" };
      } catch (fallbackErr: any) {
        const fbMsg = formatSmtpAuthHint(String(fallbackErr?.message || msg));
        console.warn(`[AWC SMTP] Failed delivering email to ${to}:`, fbMsg);
        return { delivered: false, reason: fbMsg };
      }
    }

    const formatted = formatSmtpAuthHint(msg);
    console.warn(`[AWC SMTP] Failed delivering email to ${to}:`, formatted);
    return { delivered: false, reason: formatted };
  }
}

async function resolveStudentEmailByUid(uid: string, fallback?: string): Promise<string> {
  const direct = cleanStr(fallback, 180).toLowerCase();
  if (direct.includes("@")) return direct;
  if (uid) {
    const users = await readTable<UserRecord[]>("users", []);
    const found = users.find((u) => u.id === uid || u.uid === uid);
    if (found?.email) return found.email;
  }
  return "student@awc.psgtech.ac.in";
}

async function createStudentEmailNotice(params: {
  recipient_uid: string;
  to: string;
  subject: string;
  body: string;
}): Promise<{ delivered: boolean; reason?: string }> {
  const cleanTo = cleanStr(params.to, 180).toLowerCase();
  const cleanSubject = cleanStr(params.subject, 240);
  const cleanBody = cleanStr(params.body, 4000);

  const mailRes = cleanTo.includes("@")
    ? await sendRealSmtpMail({ to: cleanTo, subject: cleanSubject, text: cleanBody })
    : { delivered: false, reason: "Invalid student email address." };

  const notice = {
    id: `mail_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`,
    recipient_uid: cleanStr(params.recipient_uid, 128),
    to: cleanTo,
    subject: cleanSubject,
    body: cleanBody,
    status: "sent",
    smtp_delivered: Boolean(mailRes.delivered),
    timestamp: new Date().toISOString(),
  };

  await insertRecord("emails", notice);
  broadcastSync("emails");
  return { delivered: Boolean(mailRes.delivered), reason: mailRes.reason };
}

async function notifyStudentsOfAwarenessVideo(video: Record<string, any>): Promise<void> {
  const users = await readTable<UserRecord[]>("users", []);
  if (!Array.isArray(users) || users.length === 0) return;

  const title = cleanStr(video.title || "New Animal Welfare Video", 160);
  const category = cleanStr(video.category || "Awareness", 60);
  const duration = cleanStr(video.duration, 30);
  const description = cleanStr(video.description || "Watch the new awareness session on the Awareness page.", 1200);
  const nowIso = new Date().toISOString();
  const smtpConfigured = (await getSmtpConfig()).configured;

  const seenEmails = new Set<string>();
  const uniqueUsers = users.filter((u) => {
    const em = cleanStr(u?.email, 180).toLowerCase();
    if (!u || !(u.id || u.uid) || !em.includes("@") || seenEmails.has(em)) return false;
    seenEmails.add(em);
    return true;
  });

  const notices = uniqueUsers.map((u, idx) => ({
    id: `mail_${Date.now()}_${idx}_${crypto.randomBytes(2).toString("hex")}`,
    recipient_uid: cleanStr(u.id || u.uid, 128),
    to: cleanStr(u.email, 180).toLowerCase(),
    subject: `New Awareness Video: ${title}`,
    body: [
      `Dear ${cleanStr(u.name || "Student", 120)},`,
      "",
      "A new animal welfare awareness video has been published by Animal Welfare Club (PSG Tech):",
      "",
      `Title: ${title}`,
      `Topic: ${category}${duration ? ` · ${duration}` : ""}`,
      `Overview: ${description}`,
      "",
      "Open the Awareness page on the AWC website to watch the full video.",
      "",
      "Warm regards,",
      "Animal Welfare Club · PSG Tech",
    ].join("\n"),
    status: "sent",
    smtp_delivered: false,
    timestamp: nowIso,
  }));

  if (notices.length === 0) return;

  if (mongoDb && mongoConnected) {
    await mongoDb.collection<any>("emails").insertMany(notices.map((n) => ({ ...n })));
  } else {
    const existing = await readTable<any[]>("emails", []);
    await writeTable("emails", [...notices, ...existing]);
  }

  broadcastSync("emails");

  if (smtpConfigured) {
    void (async () => {
      const BATCH_SIZE = 5;
      let anyDelivered = false;
      for (let i = 0; i < notices.length; i += BATCH_SIZE) {
        const batch = notices.slice(i, i + BATCH_SIZE);
        const results = await Promise.all(
          batch.map((n) =>
            sendRealSmtpMail({
              to: n.to,
              subject: n.subject,
              text: n.body,
            })
          )
        );
        for (let j = 0; j < batch.length; j++) {
          if (results[j]?.delivered) {
            anyDelivered = true;
            await updateRecord("emails", "id", batch[j].id, { smtp_delivered: true }).catch(() => {});
          }
        }
      }
      if (anyDelivered) {
        broadcastSync("emails");
      }
    })();
  }
}

async function notifyStudentsOfNewAdoptionPet(pet: Record<string, any>): Promise<void> {
  const users = await readTable<UserRecord[]>("users", []);
  if (!Array.isArray(users) || users.length === 0) return;

  const petName = cleanStr(pet.name || "Rescued Companion", 120);
  const species = cleanStr(pet.species || "Pet", 40);
  const breed = cleanStr(pet.breed || "Indie", 80);
  const age = cleanStr(pet.age || "Young", 40);
  const gender = cleanStr(pet.gender || "", 24);
  const vaccinated = cleanStr(pet.vaccinated || "Vet Checked", 80);
  const location = cleanStr(pet.location || "PSG Tech Campus Foster", 140);
  const temperament = cleanStr(
    pet.temperament || "Friendly rescued companion looking for a loving forever home.",
    600
  );
  const nowIso = new Date().toISOString();
  const smtpConfigured = (await getSmtpConfig()).configured;

  const seenEmails = new Set<string>();
  const uniqueUsers = users.filter((u) => {
    const em = cleanStr(u?.email, 180).toLowerCase();
    if (!u || !(u.id || u.uid) || !em.includes("@") || seenEmails.has(em)) return false;
    seenEmails.add(em);
    return true;
  });

  const notices = uniqueUsers.map((u, idx) => ({
    id: `mail_${Date.now()}_${idx}_${crypto.randomBytes(2).toString("hex")}`,
    recipient_uid: cleanStr(u.id || u.uid, 128),
    to: cleanStr(u.email, 180).toLowerCase(),
    subject: `New Pet Available for Adoption: ${petName} (${species})`,
    body: [
      `Dear ${cleanStr(u.name || "Student", 120)},`,
      "",
      "A rescued animal is now looking for a loving forever home through Animal Welfare Club (PSG Tech):",
      "",
      `Name: ${petName}`,
      `Details: ${species} · ${breed} · ${age}${gender ? ` · ${gender}` : ""}`,
      `Medical: ${vaccinated}`,
      `Foster Location: ${location}`,
      `Personality: ${temperament}`,
      "",
      "Open the Pet Adoption page on the AWC website to view details and submit an adoption application.",
      "",
      "Warm regards,",
      "Animal Welfare Club · PSG Tech",
    ].join("\n"),
    status: "sent",
    smtp_delivered: false,
    timestamp: nowIso,
  }));

  if (notices.length === 0) return;

  if (mongoDb && mongoConnected) {
    await mongoDb.collection<any>("emails").insertMany(notices.map((n) => ({ ...n })));
  } else {
    const existing = await readTable<any[]>("emails", []);
    await writeTable("emails", [...notices, ...existing]);
  }

  broadcastSync("emails");

  if (smtpConfigured) {
    void (async () => {
      const BATCH_SIZE = 5;
      let anyDelivered = false;
      for (let i = 0; i < notices.length; i += BATCH_SIZE) {
        const batch = notices.slice(i, i + BATCH_SIZE);
        const results = await Promise.all(
          batch.map((n) =>
            sendRealSmtpMail({
              to: n.to,
              subject: n.subject,
              text: n.body,
            })
          )
        );
        for (let j = 0; j < batch.length; j++) {
          if (results[j]?.delivered) {
            anyDelivered = true;
            await updateRecord("emails", "id", batch[j].id, { smtp_delivered: true }).catch(() => {});
          }
        }
      }
      if (anyDelivered) {
        broadcastSync("emails");
      }
    })();
  }
}

// --- APPLICATIONS & OFFICIAL NOTICES ---
app.post("/api/applications", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ detail: "Please sign in first to submit your application." });
    return;
  }

  const newApp = {
    id: `app_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`,
    user_id: user.uid,
    full_name: cleanStr(req.body?.full_name || user.name, 120),
    register_no: cleanStr(req.body?.register_no || user.register_no, 40).toUpperCase(),
    department: cleanStr(req.body?.department || user.department, 140),
    year: cleanStr(req.body?.year || user.year, 60),
    email: cleanStr(req.body?.email || user.email, 180).toLowerCase(),
    phone: cleanStr(req.body?.phone || user.phone, 40),
    blood_group: cleanStr(req.body?.blood_group, 10),
    emergency_contact: cleanStr(req.body?.emergency_contact, 60),
    interests:
      Array.isArray(req.body?.interests) && req.body.interests.length > 0
        ? req.body.interests.slice(0, 10).map((s: unknown) => cleanStr(s, 60))
        : ["Admin Team"],
    reason: cleanStr(req.body?.reason, 2000),
    status: "pending",
    created_at: new Date().toISOString(),
  };

  await insertRecord("applications", newApp);
  broadcastSync("applications");

  const toEmail = await resolveStudentEmailByUid(user.uid, newApp.email);
  await createStudentEmailNotice({
    recipient_uid: user.uid,
    to: toEmail,
    subject: `AWC Volunteer Application Received — ${newApp.full_name}`,
    body: [
      `Dear ${newApp.full_name},`,
      "",
      "Thank you for applying to join the Animal Welfare Club (PSG Tech)! We have received your volunteer application.",
      "",
      `Application ID: ${newApp.id}`,
      `Roll / Register No: ${newApp.register_no}`,
      `Department: ${newApp.department} (${newApp.year})`,
      `Selected Teams: ${newApp.interests.join(", ")}`,
      "Current Status: Pending Coordinator Review",
      "",
      "You will receive another confirmation email as soon as an AWC Coordinator reviews your application.",
      "",
      "Warm regards,",
      "Animal Welfare Club · PSG Tech",
    ].join("\n"),
  }).catch(() => {});

  res.json(newApp);
});

app.get("/api/applications", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }
  const apps = await readTable<any[]>("applications", []);
  res.json(apps);
});

app.get("/api/applications/mine", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ detail: "Unauthorized" });
    return;
  }
  const apps = await readTable<any[]>("applications", []);
  res.json(apps.filter((a) => a.user_id === user.uid));
});

app.put("/api/applications/:id/status", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }

  const id = cleanStr(req.params.id, 128);
  const statusVal = cleanStr(req.query.status_val || req.body?.status, 40);
  if (!["pending", "approved", "rejected"].includes(statusVal)) {
    res.status(400).json({ detail: "Invalid application status" });
    return;
  }

  const updated = await updateRecord<any>("applications", "id", id, {
    status: statusVal,
    updated_at: new Date().toISOString(),
  });
  if (!updated) {
    res.status(404).json({ detail: "Application not found" });
    return;
  }

  if (updated.user_id && updated.email) {
    const isApproved = statusVal === "approved";
    await createStudentEmailNotice({
      recipient_uid: updated.user_id,
      to: updated.email,
      subject: isApproved
        ? "Welcome to Animal Welfare Club (PSG Tech) — Application Approved!"
        : "Update on Your AWC Volunteer Application",
      body: isApproved
        ? `Dear ${updated.full_name},\n\nCongratulations! Your volunteer application for Animal Welfare Club (PSG Tech) has been approved.\n\nSelected Teams: ${(updated.interests || []).join(", ")}\n\nPlease check the Events page and your Student Dashboard for upcoming orientation and morning feeding slots.\n\nWarm regards,\nAnimal Welfare Club · PSG Tech`
        : `Dear ${updated.full_name},\n\nThank you for applying to the Animal Welfare Club (PSG Tech). At this time your application was not selected for this intake, but you are always welcome at our open campus events and feeding drives.\n\nWarm regards,\nAnimal Welfare Club · PSG Tech`,
    });
  }

  broadcastSync("applications");
  res.json(updated);
});

app.get("/api/emails", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ detail: "Unauthorized" });
    return;
  }
  const emails = await readTable<any[]>("emails", []);
  if (user.role === "admin") {
    res.json(emails);
  } else {
    res.json(emails.filter((e) => e.recipient_uid === user.uid));
  }
});

// --- QUERIES & INCIDENT REPORTS ---
app.get("/api/queries", async (req, res) => {
  const user = await resolveAuthUser(req);
  const queries = await readTable<any[]>("queries", defaultQueries);
  res.json(
    queries.map((q) => {
      const canViewPrivate = user && (user.role === "admin" || q.user_id === user.uid);
      if (canViewPrivate) return q;
      const { email: _e, phone: _p, coordinates: _c, ...publicFields } = q;
      return publicFields;
    })
  );
});

app.get("/api/queries/mine", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ detail: "Unauthorized" });
    return;
  }
  const queries = await readTable<any[]>("queries", defaultQueries);
  res.json(queries.filter((q) => q.user_id === user.uid));
});

app.post("/api/queries", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ detail: "Please sign in first to submit a query." });
    return;
  }

  const subject = cleanStr(req.body?.subject, 200);
  const description = cleanStr(req.body?.description, 2500);
  if (!subject || !description) {
    res.status(400).json({ detail: "Subject and description are required." });
    return;
  }

  const urgency = ["low", "medium", "high", "critical"].includes(req.body?.urgency)
    ? req.body.urgency
    : "medium";

  const newQuery = {
    id: `q_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`,
    user_id: user.uid,
    name: cleanStr(req.body?.name || user.name, 120),
    email: cleanStr(req.body?.email || user.email, 180),
    phone: cleanStr(req.body?.phone || user.phone, 40),
    activity_title: cleanStr(req.body?.activity_title || "General Club Query", 120),
    query_type: cleanStr(req.body?.query_type || "General Inquiry", 120),
    subject,
    description,
    location: cleanStr(req.body?.location || "PSG Tech Campus", 240),
    coordinates:
      req.body?.coordinates &&
      typeof req.body.coordinates.lat === "number" &&
      typeof req.body.coordinates.lng === "number"
        ? { lat: req.body.coordinates.lat, lng: req.body.coordinates.lng }
        : null,
    urgency,
    status: "pending",
    reply: "",
    replied_at: "",
    created_at: new Date().toISOString(),
  };

  await insertRecord("queries", newQuery, defaultQueries);
  broadcastSync("queries");

  const toEmail = await resolveStudentEmailByUid(user.uid, newQuery.email);
  await createStudentEmailNotice({
    recipient_uid: user.uid,
    to: toEmail,
    subject: `AWC Query Received (${newQuery.urgency.toUpperCase()}): ${cleanStr(newQuery.subject, 120)}`,
    body: [
      `Dear ${newQuery.name},`,
      "",
      "Your query / incident report has been submitted to the Animal Welfare Club (PSG Tech) team.",
      "",
      `Query ID: ${newQuery.id}`,
      `Category: ${newQuery.activity_title} · ${newQuery.query_type}`,
      `Subject: ${newQuery.subject}`,
      `Location: ${newQuery.location}`,
      `Urgency: ${newQuery.urgency.toUpperCase()}`,
      "Status: Pending Coordinator Review",
      "",
      "Our coordinator team will reply soon, and you will receive the response directly by email.",
      "",
      "Warm regards,",
      "Animal Welfare Club · PSG Tech",
    ].join("\n"),
  }).catch(() => {});

  res.json(newQuery);
});

app.put("/api/queries/:id/reply", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }
  const id = cleanStr(req.params.id, 128);
  const patch: Record<string, any> = {
    replied_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  if (req.body?.reply !== undefined) {
    patch.reply = cleanStr(req.body.reply, 2500);
  }
  if (["pending", "in_progress", "resolved"].includes(req.body?.status)) {
    patch.status = req.body.status;
  }

  const updated = await updateRecord<any>("queries", "id", id, patch, defaultQueries);
  if (!updated) {
    res.status(404).json({ detail: "Query not found" });
    return;
  }

  if (updated.user_id) {
    const toEmail = await resolveStudentEmailByUid(updated.user_id, updated.email);
    const statusLabel =
      updated.status === "resolved"
        ? "Resolved"
        : updated.status === "in_progress"
        ? "In Progress"
        : "Pending Review";
    const lines = [
      `Dear ${cleanStr(updated.name || "Student", 120)},`,
      "",
      `The AWC Admin team has updated your ${cleanStr(updated.activity_title || "Club", 100)} query ("${cleanStr(updated.subject || "Activity Query", 160)}").`,
      `Current Status: ${statusLabel}`,
    ];
    if (updated.reply) {
      lines.push("", "Coordinator Message:", updated.reply);
    }
    lines.push("", "Warm regards,", "Animal Welfare Club · PSG Tech");

    await createStudentEmailNotice({
      recipient_uid: updated.user_id,
      to: toEmail,
      subject: `Query Update (${statusLabel}): ${cleanStr(updated.subject || "Activity Query", 140)}`,
      body: lines.join("\n"),
    });
  }

  broadcastSync("queries");
  res.json(updated);
});

app.delete("/api/queries/:id", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }
  await deleteRecord("queries", "id", cleanStr(req.params.id, 128), defaultQueries);
  broadcastSync("queries");
  res.json({ success: true });
});

// --- EVENT REGISTRATIONS ---
app.post("/api/event-registrations", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ detail: "Please sign in first to register for an event." });
    return;
  }

  const eventId = cleanStr(req.body?.event_id, 128);
  const eventTitle = cleanStr(req.body?.event_title, 180);
  if (!eventId || !eventTitle) {
    res.status(400).json({ detail: "Event identification is required." });
    return;
  }

  const registrations = await readTable<any[]>("event_registrations", []);
  const dup = registrations.find(
    (r) => r.event_id === eventId && r.user_id === user.uid
  );
  if (dup) {
    res.status(400).json({ detail: "You are already registered for this event!" });
    return;
  }

  const newReg = {
    id: `reg_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`,
    event_id: eventId,
    event_title: eventTitle,
    user_id: user.uid,
    name: cleanStr(req.body?.name || user.name, 120),
    email: cleanStr(req.body?.email || user.email, 180).toLowerCase(),
    phone: cleanStr(req.body?.phone || user.phone, 40),
    register_no: cleanStr(req.body?.register_no || user.register_no, 40),
    department: cleanStr(req.body?.department || user.department, 140),
    year: cleanStr(req.body?.year || user.year, 60),
    answers:
      req.body?.answers && typeof req.body.answers === "object" ? req.body.answers : {},
    status: "confirmed",
    created_at: new Date().toISOString(),
  };

  await insertRecord("event_registrations", newReg);
  broadcastSync("event_registrations");

  const allEvents = await readTable<any[]>("events", defaultEvents);
  const matchedEvent = allEvents.find((ev) => String(ev.id) === eventId);
  const timing = getServerEventTiming(matchedEvent);
  const toEmail = await resolveStudentEmailByUid(user.uid, newReg.email);

  const eventDetails = [
    `Event: ${newReg.event_title}`,
    matchedEvent?.date ? `Date: ${matchedEvent.date}` : "",
    matchedEvent?.time ? `Time: ${matchedEvent.time}` : "",
    matchedEvent?.location ? `Location: ${matchedEvent.location}` : "",
  ].filter(Boolean);

  const timingHeadline = timing.isHappeningToday
    ? `🔔 HAPPENING TODAY: Your registration for "${newReg.event_title}" is confirmed — the event is taking place today!`
    : timing.isUpcomingSoon
      ? `📅 COMING UP SOON: Your registration for "${newReg.event_title}" is confirmed — this event starts soon (${timing.label})!`
      : `Your registration for "${newReg.event_title}" is confirmed!`;

  const confirmDelivery = await createStudentEmailNotice({
    recipient_uid: user.uid,
    to: toEmail,
    subject: timing.isHappeningToday
      ? `Happening Today · Registration Confirmed: ${cleanStr(newReg.event_title, 130)}`
      : `Event Registration Confirmed: ${cleanStr(newReg.event_title, 140)}`,
    body: [
      `Dear ${newReg.name},`,
      "",
      timingHeadline,
      "",
      `Registration Pass ID: ${newReg.id}`,
      `Roll / Register No: ${newReg.register_no || "STUDENT"}`,
      `Department: ${newReg.department || "PSG Tech"} (${newReg.year || "Student"})`,
      ...eventDetails,
      newReg.answers?.preferred_slot ? `Preferred Slot: ${cleanStr(newReg.answers.preferred_slot, 120)}` : null,
      newReg.answers?.campus_zone ? `Preferred Area: ${cleanStr(newReg.answers.campus_zone, 120)}` : null,
      "",
      "You will receive a one-time reminder the night before the event (from 6:00 PM). Please report at the venue 10 minutes before the scheduled start time.",
      "",
      "Warm regards,",
      "Animal Welfare Club · PSG Tech",
    ]
      .filter((line): line is string => line !== null)
      .join("\n"),
  }).catch((err: any) => ({ delivered: false, reason: String(err?.message || "Email notice failed") }));

  const smtp = await getSmtpConfig();
  const confirmationSmtp = Boolean(confirmDelivery?.delivered);
  const confirmationSmtpError = confirmationSmtp ? "" : cleanStr(confirmDelivery?.reason || "", 320);

  const regPatch: Record<string, any> = {
    confirmation_smtp: confirmationSmtp,
    confirmation_smtp_error: confirmationSmtpError,
  };
  if (timing.shouldAutoNotify && timing.dateKey) {
    regPatch.auto_reminder_sent_for_key = timing.dateKey;
    regPatch.auto_reminder_sent_at = new Date().toISOString();
  }

  await updateRecord("event_registrations", "id", newReg.id, regPatch).catch(() => {});
  broadcastSync("event_registrations");

  res.json({
    ...newReg,
    confirmation_smtp: confirmationSmtp,
    confirmation_smtp_error: confirmationSmtpError,
    email_sent: confirmationSmtp,
    email_error: confirmationSmtpError,
    smtp_configured: smtp.configured,
    event_timing: timing,
  });
});

async function sendReminderForRegistration(
  reg: Record<string, any>,
  matchedEvent: Record<string, any> | undefined,
  customNote = "",
  isAutomatic = false,
  autoKey = ""
): Promise<{ id: string; to: string; delivered: boolean; reason?: string; reminder_sent_at: string }> {
  const toEmail = await resolveStudentEmailByUid(reg.user_id, reg.email);
  const eventTitle = cleanStr(reg.event_title || matchedEvent?.title || "AWC Event", 160);
  const cleanNote = cleanStr(customNote, 1000);
  const timing = getServerEventTiming(matchedEvent);

  const eventDetails = [
    `Event: ${eventTitle}`,
    matchedEvent?.date ? `Date: ${matchedEvent.date}` : null,
    matchedEvent?.time ? `Time: ${matchedEvent.time}` : null,
    matchedEvent?.location ? `Location: ${matchedEvent.location}` : null,
    reg.answers?.preferred_slot
      ? `Your Slot: ${cleanStr(reg.answers.preferred_slot, 120)}`
      : null,
    reg.answers?.campus_zone
      ? `Your Assigned Area: ${cleanStr(reg.answers.campus_zone, 120)}`
      : null,
  ].filter((line): line is string => line !== null);

  const bodyLines = [
    `Dear ${cleanStr(reg.name || "Student", 120)},`,
    "",
    timing.isHappeningToday
      ? `HAPPENING TODAY: This is your one-time reminder for the Animal Welfare Club (PSG Tech) event you registered for today!`
      : timing.isNightBefore
        ? `Good evening! This is your night-before reminder for the Animal Welfare Club (PSG Tech) event you registered for tomorrow!`
        : `This is your one-time reminder for the Animal Welfare Club (PSG Tech) event you registered for!`,
    "",
    `Registration Pass ID: ${reg.id}`,
    `Roll / Register No: ${cleanStr(reg.register_no || "STUDENT", 40)}`,
    ...eventDetails,
  ];

  if (cleanNote) {
    bodyLines.push("", "Coordinator Reminder Note:", cleanNote);
  }

  bodyLines.push(
    "",
    "Please carry your PSG Tech College ID card and report 10 minutes before the scheduled start time.",
    "You can also check your registration pass anytime on your Student Dashboard.",
    "",
    "Warm regards,",
    "Animal Welfare Club · PSG Tech"
  );

  const subjectPrefix = timing.isHappeningToday
    ? "Happening Today"
    : timing.isNightBefore
      ? "Tomorrow's Event Reminder"
      : "Event Reminder";
  const resMail = await createStudentEmailNotice({
    recipient_uid: reg.user_id || "",
    to: toEmail,
    subject: `${subjectPrefix}: ${eventTitle}${matchedEvent?.date ? ` (${cleanStr(matchedEvent.date, 40)})` : ""}`,
    body: bodyLines.join("\n"),
  });

  const nowIso = new Date().toISOString();
  const patch: Record<string, any> = {
    reminder_sent_at: nowIso,
    reminder_count: (Number(reg.reminder_count) || 0) + 1,
    last_reminder_smtp: resMail.delivered,
    auto_reminder_sent_at: reg.auto_reminder_sent_at || nowIso,
    updated_at: nowIso,
  };
  if (autoKey) {
    patch.auto_reminder_sent_for_key = autoKey;
  }
  await updateRecord("event_registrations", "id", String(reg.id), patch);

  return {
    id: String(reg.id),
    to: toEmail,
    delivered: resMail.delivered,
    reason: resMail.reason,
    reminder_sent_at: nowIso,
  };
}

function getIstYmd(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function getIstWeekday(date = new Date()): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
  }).format(date);
}

function addDaysYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function getIstHour(date = new Date()): number {
  const hrStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    hour12: false,
  }).format(date);
  const n = Number(hrStr);
  return Number.isFinite(n) ? n % 24 : 0;
}

const SERVER_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SERVER_WEEKDAY_FULL = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

function parseServerEventYmd(rawDate: unknown, now = new Date()): string {
  const s = String(rawDate || "").trim();
  if (!s) return "";
  const lower = s.toLowerCase();
  const todayIst = getIstYmd(now);

  if (/\b(today|tonight|happening today|ongoing|now)\b/.test(lower)) {
    return todayIst;
  }
  if (/\btomorrow\b/.test(lower)) {
    return addDaysYmd(todayIst, 1);
  }

  const isoMatch = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y.padStart(4, "0")}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }

  const dmyMatch = s.match(/\b(\d{1,2})[-/](\d{1,2})[-/](\d{4})\b/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }

  if (/\d/.test(s)) {
    const parsed = Date.parse(s);
    if (Number.isFinite(parsed)) {
      return getIstYmd(new Date(parsed));
    }
  }

  for (let idx = 0; idx < SERVER_WEEKDAY_FULL.length; idx++) {
    const name = SERVER_WEEKDAY_FULL[idx];
    if (new RegExp(`\\b${name}\\b`, "i").test(lower)) {
      const todayShort = getIstWeekday(now);
      const todayIdx = SERVER_WEEKDAYS.indexOf(todayShort);
      if (todayIdx >= 0) {
        const delta = (idx - todayIdx + 7) % 7;
        return addDaysYmd(todayIst, delta);
      }
    }
  }

  return "";
}

function getServerEventTiming(
  ev: { date?: string; time?: string } | undefined,
  now = new Date()
): {
  isHappeningToday: boolean;
  isNightBefore: boolean;
  isUpcomingSoon: boolean;
  shouldAutoNotify: boolean;
  dateKey: string;
  label: string;
} {
  const rawDate = String(ev?.date || "").trim();
  const lower = rawDate.toLowerCase();
  const todayIst = getIstYmd(now);
  const tomorrowIst = addDaysYmd(todayIst, 1);
  const istHour = getIstHour(now);

  if (/\bweekend\b/.test(lower)) {
    const weekday = getIstWeekday(now);
    const isWeekend = weekday === "Sat" || weekday === "Sun";
    const isFridayNight = weekday === "Fri" && istHour >= 18;
    if (isWeekend) {
      return {
        isHappeningToday: true,
        isNightBefore: false,
        isUpcomingSoon: true,
        shouldAutoNotify: true,
        dateKey: `weekend-${todayIst}`,
        label: "Happening Today · Weekend Drive",
      };
    }
    if (isFridayNight) {
      return {
        isHappeningToday: false,
        isNightBefore: true,
        isUpcomingSoon: true,
        shouldAutoNotify: true,
        dateKey: `weekend-${tomorrowIst}`,
        label: "Tomorrow · Night Before",
      };
    }
    return {
      isHappeningToday: false,
      isNightBefore: false,
      isUpcomingSoon: false,
      shouldAutoNotify: false,
      dateKey: "",
      label: rawDate || "Every Weekend",
    };
  }

  const eventYmd = parseServerEventYmd(rawDate, now);
  if (!eventYmd) {
    return {
      isHappeningToday: false,
      isNightBefore: false,
      isUpcomingSoon: false,
      shouldAutoNotify: false,
      dateKey: "",
      label: rawDate || "TBA",
    };
  }

  if (eventYmd === todayIst) {
    return {
      isHappeningToday: true,
      isNightBefore: false,
      isUpcomingSoon: true,
      shouldAutoNotify: true,
      dateKey: eventYmd,
      label: "Happening Today",
    };
  }
  if (eventYmd === tomorrowIst) {
    const isNightBefore = istHour >= 18;
    return {
      isHappeningToday: false,
      isNightBefore,
      isUpcomingSoon: isNightBefore,
      shouldAutoNotify: isNightBefore,
      dateKey: eventYmd,
      label: isNightBefore ? "Tomorrow · Night Before" : "Tomorrow",
    };
  }

  return {
    isHappeningToday: false,
    isNightBefore: false,
    isUpcomingSoon: false,
    shouldAutoNotify: false,
    dateKey: eventYmd,
    label: rawDate,
  };
}

function hasEventReminderBeenSent(reg: Record<string, any> | undefined): boolean {
  if (!reg) return false;
  return Boolean(
    reg.reminder_sent_at ||
      reg.auto_reminder_sent_at ||
      (Number(reg.reminder_count) || 0) > 0
  );
}

let scheduledReminderRunning = false;
async function runScheduledEventReminders(): Promise<void> {
  if (scheduledReminderRunning) return;
  scheduledReminderRunning = true;
  try {
    const events = await readTable<any[]>("events", defaultEvents);
    const registrations = await readTable<any[]>("event_registrations", []);
    if (!Array.isArray(events) || !Array.isArray(registrations) || registrations.length === 0) {
      return;
    }

    const activeEvents: Array<{ ev: any; timing: ReturnType<typeof getServerEventTiming> }> = [];
    for (const ev of events) {
      const timing = getServerEventTiming(ev);
      if (timing.shouldAutoNotify && timing.dateKey) {
        activeEvents.push({ ev, timing });
      }
    }

    if (activeEvents.length === 0) return;

    let notifiedAny = false;
    for (const reg of registrations) {
      if (!reg || reg.status === "cancelled" || hasEventReminderBeenSent(reg)) continue;
      const matched = activeEvents.find(
        ({ ev }) =>
          String(ev.id) === String(reg.event_id) ||
          (ev.title && reg.event_title && String(ev.title).toLowerCase() === String(reg.event_title).toLowerCase())
      );
      if (!matched) continue;

      const { ev, timing } = matched;
      await sendReminderForRegistration(reg, ev, "", true, timing.dateKey).catch(() => {});
      notifiedAny = true;
    }

    if (notifiedAny) {
      broadcastSync("event_registrations");
      broadcastSync("emails");
    }
  } catch (err) {
    console.warn("[AWC Reminder Scheduler] Check failed:", err);
  } finally {
    scheduledReminderRunning = false;
  }
}

async function notifyRegisteredStudentsOfEventUpdate(
  prevEvent: Record<string, any>,
  nextEvent: Record<string, any>
): Promise<void> {
  if (cleanStr(prevEvent.title, 160) === cleanStr(nextEvent.title, 160)) return;

  const registrations = await readTable<any[]>("event_registrations", []);
  const targets = registrations.filter(
    (r) =>
      r &&
      r.status !== "cancelled" &&
      (String(r.event_id) === String(nextEvent.id) ||
        (r.event_title &&
          prevEvent.title &&
          String(r.event_title).toLowerCase() === String(prevEvent.title).toLowerCase()))
  );

  for (const reg of targets) {
    await updateRecord("event_registrations", "id", String(reg.id), {
      event_title: cleanStr(nextEvent.title, 180),
    }).catch(() => {});
  }
  if (targets.length > 0) {
    broadcastSync("event_registrations");
  }
}

app.get("/api/event-registrations", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }
  const registrations = await readTable<any[]>("event_registrations", []);
  res.json(registrations);
});

app.get("/api/event-registrations/mine", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ detail: "Unauthorized" });
    return;
  }
  const registrations = await readTable<any[]>("event_registrations", []);
  res.json(registrations.filter((r) => r.user_id === user.uid));
});

app.put("/api/event-registrations/:id/status", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }
  const id = cleanStr(req.params.id, 128);
  const status = cleanStr(req.body?.status, 40);
  if (!["confirmed", "cancelled"].includes(status)) {
    res.status(400).json({ detail: "Invalid registration status" });
    return;
  }
  const updated = await updateRecord<any>("event_registrations", "id", id, {
    status,
    updated_at: new Date().toISOString(),
  });
  if (!updated) {
    res.status(404).json({ detail: "Registration not found" });
    return;
  }

  if (updated.user_id) {
    const toEmail = await resolveStudentEmailByUid(updated.user_id, updated.email);
    const isConfirmed = status === "confirmed";
    await createStudentEmailNotice({
      recipient_uid: updated.user_id,
      to: toEmail,
      subject: `Event Registration ${isConfirmed ? "Confirmed" : "Cancelled"}: ${cleanStr(updated.event_title || "AWC Event", 140)}`,
      body: [
        `Dear ${cleanStr(updated.name || "Student", 120)},`,
        "",
        `Your registration for "${cleanStr(updated.event_title || "AWC Event", 160)}" has been updated to: ${status.toUpperCase()}.`,
        isConfirmed
          ? "Please check the Events page for schedule and campus reporting location details."
          : "If you have any questions about this change, please contact the AWC coordinator via the Queries page.",
        "",
        "Warm regards,",
        "Animal Welfare Club · PSG Tech",
      ].join("\n"),
    });
  }

  broadcastSync("event_registrations");
  res.json(updated);
});

app.delete("/api/event-registrations/:id", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ detail: "Unauthorized" });
    return;
  }
  const id = cleanStr(req.params.id, 128);
  const registrations = await readTable<any[]>("event_registrations", []);
  const target = registrations.find((r) => r.id === id);
  if (!target) {
    res.status(404).json({ detail: "Registration not found" });
    return;
  }
  if (user.role !== "admin" && target.user_id !== user.uid) {
    res.status(403).json({ detail: "Forbidden" });
    return;
  }
  await deleteRecord("event_registrations", "id", id);
  broadcastSync("event_registrations");
  res.json({ success: true });
});

app.post("/api/event-registrations/:id/remind", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }

  const id = cleanStr(req.params.id, 128);
  const customNote = cleanStr(req.body?.message, 1000);
  const registrations = await readTable<any[]>("event_registrations", []);
  const reg = registrations.find((r) => String(r.id) === id);
  if (!reg) {
    res.status(404).json({ detail: "Registration not found" });
    return;
  }
  if (reg.status === "cancelled") {
    res.status(400).json({ detail: "Cannot send a reminder for a cancelled registration." });
    return;
  }
  if (hasEventReminderBeenSent(reg)) {
    res.status(400).json({ detail: "One-time reminder has already been sent to this registered student." });
    return;
  }

  const events = await readTable<any[]>("events", defaultEvents);
  const matchedEvent = events.find(
    (ev) => String(ev.id) === String(reg.event_id) || ev.title === reg.event_title
  );

  const result = await sendReminderForRegistration(reg, matchedEvent, customNote, false);
  const smtp = await getSmtpConfig();
  broadcastSync("event_registrations");

  res.json({
    success: true,
    id: result.id,
    to: result.to,
    smtp_delivered: result.delivered,
    smtp_configured: smtp.configured,
    smtp_error: result.reason || "",
    reminder_sent_at: result.reminder_sent_at,
  });
});

app.post("/api/events/remind", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }

  const filterTitle = cleanStr(req.body?.event_title, 180);
  const filterId = cleanStr(req.body?.event_id, 128);
  const customNote = cleanStr(req.body?.message, 1000);

  const registrations = await readTable<any[]>("event_registrations", []);
  const events = await readTable<any[]>("events", defaultEvents);

  const matchingConfirmed = registrations.filter((r) => {
    if (!r || r.status === "cancelled") return false;
    if (filterId && filterId !== "All") {
      return String(r.event_id) === filterId;
    }
    if (filterTitle && filterTitle !== "All") {
      return r.event_title === filterTitle;
    }
    return true;
  });

  if (matchingConfirmed.length === 0) {
    res.status(400).json({
      detail: "No confirmed student registrations found for the selected event.",
    });
    return;
  }

  const targets = matchingConfirmed.filter((r) => !hasEventReminderBeenSent(r));
  if (targets.length === 0) {
    res.status(400).json({
      detail: "All registered students for this event have already received their one-time reminder.",
    });
    return;
  }

  let deliveredCount = 0;
  let lastError = "";
  const BATCH_SIZE = 5;
  for (let i = 0; i < targets.length; i += BATCH_SIZE) {
    const batch = targets.slice(i, i + BATCH_SIZE);
    const results = await Promise.allSettled(
      batch.map((reg) => {
        const matchedEvent = events.find(
          (ev) => String(ev.id) === String(reg.event_id) || ev.title === reg.event_title
        );
        return sendReminderForRegistration(reg, matchedEvent, customNote, false);
      })
    );
    for (const r of results) {
      if (r.status === "fulfilled") {
        if (r.value.delivered) {
          deliveredCount++;
        } else if (!lastError && r.value.reason) {
          lastError = r.value.reason;
        }
      }
    }
  }

  const smtp = await getSmtpConfig();
  broadcastSync("event_registrations");
  res.json({
    success: true,
    total: targets.length,
    emails_delivered: deliveredCount,
    smtp_configured: smtp.configured,
    smtp_error: lastError,
  });
});

// --- PET ADOPTION APPLICATIONS & NOTIFICATIONS ---
app.post("/api/adoption-requests", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ detail: "Please sign in first to submit an adoption application." });
    return;
  }

  const petId = cleanStr(req.body?.pet_id, 128);
  if (!petId) {
    res.status(400).json({ detail: "Please select a pet to apply for." });
    return;
  }

  const pets = await readTable<any[]>("adoptions", defaultAdoptions);
  const matchedPet = pets.find((p) => String(p.id) === petId);
  if (!matchedPet) {
    res.status(404).json({ detail: "Selected pet profile was not found." });
    return;
  }
  if (String(matchedPet.status || "").toLowerCase() === "adopted") {
    res.status(400).json({ detail: `${matchedPet.name} has already found a forever home!` });
    return;
  }

  const applicantName = cleanStr(req.body?.applicant_name || user.name, 120);
  const applicantEmail = cleanStr(req.body?.email || user.email, 180).toLowerCase();
  const phone = cleanStr(req.body?.phone || user.phone, 40);
  const residenceType = cleanStr(req.body?.residence_type || "Day Scholar (Family Home)", 100);
  const reason = cleanStr(req.body?.reason, 2000);

  if (!applicantName || !applicantEmail.includes("@") || !phone || !reason) {
    res.status(400).json({
      detail: "Name, valid email address, phone number, and care plan are required.",
    });
    return;
  }

  const existingReqs = await readTable<any[]>("adoption_requests", []);
  const dup = existingReqs.find(
    (r) => r.pet_id === petId && r.user_id === user.uid && r.status !== "rejected"
  );
  if (dup) {
    res.status(400).json({ detail: `You already have an active adoption request for ${matchedPet.name}!` });
    return;
  }

  const newReq = {
    id: `adoptreq_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`,
    pet_id: petId,
    pet_name: cleanStr(matchedPet.name || "Rescued Pet", 120),
    pet_species: cleanStr(matchedPet.species || "Pet", 40),
    user_id: user.uid,
    applicant_name: applicantName,
    register_no: cleanStr(req.body?.register_no || user.register_no || "STUDENT", 40).toUpperCase(),
    department: cleanStr(req.body?.department || user.department || "PSG Tech", 140),
    year: cleanStr(req.body?.year || user.year || "Student", 60),
    email: applicantEmail,
    phone,
    residence_type: residenceType,
    family_consent: cleanStr(req.body?.family_consent || "Yes, full household consent", 120),
    pet_experience: cleanStr(req.body?.pet_experience || "First-time pet parent", 200),
    preferred_meetup_date: cleanStr(req.body?.preferred_meetup_date || "", 60),
    reason,
    status: "pending",
    admin_reply: "",
    email_sent: false,
    email_error: "",
    created_at: new Date().toISOString(),
  };

  await insertRecord("adoption_requests", newReq);
  broadcastSync("adoption_requests");

  const toEmail = await resolveStudentEmailByUid(user.uid, newReq.email);
  const studentDelivery = await createStudentEmailNotice({
    recipient_uid: user.uid,
    to: toEmail,
    subject: `Pet Adoption Application Received: ${newReq.pet_name} (${newReq.pet_species})`,
    body: [
      `Dear ${newReq.applicant_name},`,
      "",
      `Thank you for stepping up to give ${newReq.pet_name} a loving forever home!`,
      "",
      `Application ID: ${newReq.id}`,
      `Pet: ${newReq.pet_name} (${newReq.pet_species})`,
      `Living Setup: ${newReq.residence_type}`,
      `Household Consent: ${newReq.family_consent}`,
      newReq.preferred_meetup_date ? `Preferred Meet & Greet Date: ${newReq.preferred_meetup_date}` : null,
      "Current Status: Pending Coordinator Review",
      "",
      "An AWC Adoption Coordinator will review your care plan and schedule a campus meet-and-greet soon. Updates will arrive here by email and in your Student Dashboard.",
      "",
      "Warm regards,",
      "Animal Welfare Club · PSG Tech",
    ]
      .filter((line): line is string => line !== null)
      .join("\n"),
  }).catch((err: any) => ({ delivered: false, reason: String(err?.message || "") }));

  const emailSent = Boolean(studentDelivery?.delivered);
  const emailError = emailSent ? "" : cleanStr(studentDelivery?.reason || "", 320);

  await updateRecord("adoption_requests", "id", newReq.id, {
    email_sent: emailSent,
    email_error: emailError,
  }).catch(() => {});

  const smtp = await getSmtpConfig();
  if (smtp.configured) {
    void (async () => {
      const adminAuth = await readTable<AdminRecord>("admin_auth", {
        email: BOOTSTRAPPED_ADMIN_EMAIL,
        name: "AWC Administrator",
        passwordHash: "",
      });
      const adminEmail = cleanStr(adminAuth?.email || BOOTSTRAPPED_ADMIN_EMAIL, 180);
      if (adminEmail.includes("@")) {
        await sendRealSmtpMail({
          to: adminEmail,
          subject: `New Pet Adoption Request: ${newReq.pet_name} — ${newReq.applicant_name}`,
          text: [
            `New Pet Adoption Application submitted on the AWC portal:`,
            "",
            `Pet: ${newReq.pet_name} (${newReq.pet_species})`,
            `Student: ${newReq.applicant_name} (${newReq.register_no} · ${newReq.department})`,
            `Email: ${newReq.email} | Phone: ${newReq.phone}`,
            `Living Setup: ${newReq.residence_type}`,
            `Consent: ${newReq.family_consent}`,
            `Care Plan: ${newReq.reason}`,
            "",
            "Open Admin Panel → Pet Adoption to approve, schedule a meetup, or reply.",
          ].join("\n"),
        }).catch(() => {});
      }
    })();
  }

  broadcastSync("adoption_requests");
  res.json({
    ...newReq,
    email_sent: emailSent,
    email_error: emailError,
    smtp_configured: smtp.configured,
  });
});

app.get("/api/adoption-requests", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }
  const requests = await readTable<any[]>("adoption_requests", []);
  res.json(requests);
});

app.get("/api/adoption-requests/mine", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ detail: "Unauthorized" });
    return;
  }
  const requests = await readTable<any[]>("adoption_requests", []);
  res.json(requests.filter((r) => r.user_id === user.uid));
});

app.put("/api/adoption-requests/:id/status", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }

  const id = cleanStr(req.params.id, 128);
  const statusVal = cleanStr(req.body?.status, 40);
  if (!["pending", "meetup_scheduled", "approved", "rejected"].includes(statusVal)) {
    res.status(400).json({ detail: "Invalid adoption request status" });
    return;
  }

  const nowIso = new Date().toISOString();
  const patch: Record<string, any> = {
    status: statusVal,
    updated_at: nowIso,
  };
  if (req.body?.admin_reply !== undefined) {
    patch.admin_reply = cleanStr(req.body.admin_reply, 2000);
  }

  const updated = await updateRecord<any>("adoption_requests", "id", id, patch);
  if (!updated) {
    res.status(404).json({ detail: "Adoption request not found" });
    return;
  }

  if (statusVal === "approved" && updated.pet_id) {
    await updateRecord("adoptions", "id", String(updated.pet_id), { status: "Adopted" }, defaultAdoptions).catch(() => {});
    broadcastSync("adoptions");
  } else if (statusVal === "meetup_scheduled" && updated.pet_id) {
    const pets = await readTable<any[]>("adoptions", defaultAdoptions);
    const pet = pets.find((p) => String(p.id) === String(updated.pet_id));
    if (pet && (!pet.status || pet.status === "Available")) {
      await updateRecord("adoptions", "id", String(updated.pet_id), { status: "Pending Review" }, defaultAdoptions).catch(() => {});
      broadcastSync("adoptions");
    }
  }

  let mailResult: { delivered: boolean; reason?: string } = { delivered: false };
  if (updated.user_id) {
    const toEmail = await resolveStudentEmailByUid(updated.user_id, updated.email);
    const petTitle = cleanStr(updated.pet_name || "Rescued Pet", 120);
    const statusSubject =
      statusVal === "approved"
        ? `Adoption Approved! Welcome Home ${petTitle}`
        : statusVal === "meetup_scheduled"
          ? `Meet & Greet Scheduled for ${petTitle} — AWC PSG Tech`
          : statusVal === "rejected"
            ? `Update on Your Adoption Request for ${petTitle}`
            : `Adoption Application Status Update — ${petTitle}`;

    const statusLine =
      statusVal === "approved"
        ? `Congratulations! Your adoption application for ${petTitle} has been APPROVED by Animal Welfare Club (PSG Tech).`
        : statusVal === "meetup_scheduled"
          ? `Good news! Our Adoption Coordinator would like to schedule a campus Meet & Greet for ${petTitle}.`
          : statusVal === "rejected"
            ? `Thank you for applying to adopt ${petTitle}. At this stage we could not finalize this placement, though other rescued animals still need caring homes.`
            : `Your adoption application for ${petTitle} is currently back under coordinator review.`;

    const lines = [
      `Dear ${cleanStr(updated.applicant_name || "Student", 120)},`,
      "",
      statusLine,
      "",
      `Application ID: ${updated.id}`,
      `Status: ${statusVal.replace(/_/g, " ").toUpperCase()}`,
    ];
    if (updated.admin_reply) {
      lines.push("", "Coordinator Note & Meetup Details:", updated.admin_reply);
    }
    lines.push("", "Warm regards,", "Animal Welfare Club · PSG Tech");

    mailResult = await createStudentEmailNotice({
      recipient_uid: updated.user_id,
      to: toEmail,
      subject: statusSubject,
      body: lines.join("\n"),
    }).catch((err: any) => ({ delivered: false, reason: String(err?.message || "") }));
  }

  const smtp = await getSmtpConfig();
  broadcastSync("adoption_requests");
  res.json({
    ...updated,
    smtp_delivered: Boolean(mailResult.delivered),
    smtp_configured: smtp.configured,
    smtp_error: mailResult.reason || "",
  });
});

app.post("/api/adoption-requests/:id/remind", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }

  const id = cleanStr(req.params.id, 128);
  const customNote = cleanStr(req.body?.message, 1000);
  const requests = await readTable<any[]>("adoption_requests", []);
  const reqItem = requests.find((r) => String(r.id) === id);
  if (!reqItem) {
    res.status(404).json({ detail: "Adoption request not found" });
    return;
  }

  const toEmail = await resolveStudentEmailByUid(reqItem.user_id, reqItem.email);
  const petName = cleanStr(reqItem.pet_name || "Rescued Pet", 120);
  const bodyLines = [
    `Dear ${cleanStr(reqItem.applicant_name || "Student", 120)},`,
    "",
    `This is a reminder regarding your pet adoption application for ${petName} with Animal Welfare Club (PSG Tech).`,
    "",
    `Application ID: ${reqItem.id}`,
    `Current Status: ${String(reqItem.status || "pending").replace(/_/g, " ").toUpperCase()}`,
  ];
  if (customNote) {
    bodyLines.push("", "Coordinator Reminder Message:", customNote);
  } else if (reqItem.admin_reply) {
    bodyLines.push("", "Coordinator Note:", reqItem.admin_reply);
  }
  bodyLines.push(
    "",
    "Please carry your College ID & family consent contact details if visiting for a meet-and-greet.",
    "",
    "Warm regards,",
    "Animal Welfare Club · PSG Tech"
  );

  const mailRes = await createStudentEmailNotice({
    recipient_uid: reqItem.user_id || "",
    to: toEmail,
    subject: `Adoption Follow-up Reminder: ${petName}`,
    body: bodyLines.join("\n"),
  });

  const nowIso = new Date().toISOString();
  await updateRecord("adoption_requests", "id", id, {
    reminder_sent_at: nowIso,
    updated_at: nowIso,
  }).catch(() => {});
  const smtp = await getSmtpConfig();
  broadcastSync("adoption_requests");

  res.json({
    success: true,
    id,
    to: toEmail,
    smtp_delivered: mailRes.delivered,
    smtp_configured: smtp.configured,
    smtp_error: mailRes.reason || "",
    reminder_sent_at: nowIso,
  });
});

app.delete("/api/adoption-requests/:id", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ detail: "Unauthorized" });
    return;
  }
  const id = cleanStr(req.params.id, 128);
  const requests = await readTable<any[]>("adoption_requests", []);
  const target = requests.find((r) => r.id === id);
  if (!target) {
    res.status(404).json({ detail: "Adoption request not found" });
    return;
  }
  if (user.role !== "admin" && target.user_id !== user.uid) {
    res.status(403).json({ detail: "Forbidden" });
    return;
  }
  await deleteRecord("adoption_requests", "id", id);
  broadcastSync("adoption_requests");
  res.json({ success: true });
});

// --- EMERGENCY RESCUE TICKETS ---
app.post("/api/rescues", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ detail: "Please sign in first to dispatch a rescue ticket." });
    return;
  }

  const location = cleanStr(req.body?.location, 300);
  const contactNumber = cleanStr(req.body?.contact_number, 40);
  if (!location || !contactNumber) {
    res.status(400).json({ detail: "Location and contact number are required." });
    return;
  }

  const randomNum = Math.floor(1000 + Math.random() * 9000);
  const newRescue = {
    id: `res_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`,
    reporter_uid: user.uid,
    ticket_id: cleanStr(req.body?.ticket_id || `AWC-${randomNum}`, 32),
    animal_type: cleanStr(req.body?.animal_type || "Dog", 60),
    condition: cleanStr(req.body?.condition || "Reported via Save Animal", 1000),
    urgency: ["Critical", "High", "Moderate"].includes(req.body?.urgency)
      ? req.body.urgency
      : "High",
    location,
    landmark: cleanStr(req.body?.landmark, 300),
    reporter_name: cleanStr(req.body?.reporter_name || user.name || "Campus Reporter", 120),
    contact_number: contactNumber,
    photo_url: cleanStr(req.body?.photo_url, 400000),
    notes: cleanStr(req.body?.notes, 1500),
    coordinates:
      req.body?.coordinates &&
      typeof req.body.coordinates.lat === "number" &&
      typeof req.body.coordinates.lng === "number"
        ? { lat: req.body.coordinates.lat, lng: req.body.coordinates.lng }
        : null,
    status: "Pending Rescue",
    admin_reply: "",
    created_at: new Date().toISOString(),
  };

  await insertRecord("rescues", newRescue);
  broadcastSync("rescues");

  const toEmail = await resolveStudentEmailByUid(user.uid, user.email);
  await createStudentEmailNotice({
    recipient_uid: user.uid,
    to: toEmail,
    subject: `Emergency Rescue Ticket Created: ${newRescue.ticket_id} (${newRescue.animal_type})`,
    body: [
      `Dear ${newRescue.reporter_name},`,
      "",
      "Thank you for reporting an animal in need. Your emergency rescue ticket has been logged with the AWC Rapid Response team.",
      "",
      `Ticket ID: ${newRescue.ticket_id}`,
      `Animal: ${newRescue.animal_type}`,
      `Urgency: ${newRescue.urgency}`,
      `Location: ${newRescue.location}${newRescue.landmark ? ` (Landmark: ${newRescue.landmark})` : ""}`,
      `Status: ${newRescue.status}`,
      "",
      "You will receive email updates as soon as volunteers are dispatched or the animal is treated.",
      "For immediate life-threatening emergencies, please call AWC Helpline: +91 94422 12345 / +91 90000 12345.",
      "",
      "Warm regards,",
      "Animal Welfare Club · PSG Tech",
    ].join("\n"),
  }).catch(() => {});

  res.json(newRescue);
});

app.get("/api/rescues", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }
  const rescues = await readTable<any[]>("rescues", []);
  res.json(rescues);
});

app.get("/api/rescues/mine", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ detail: "Unauthorized" });
    return;
  }
  const rescues = await readTable<any[]>("rescues", []);
  res.json(rescues.filter((r) => r.reporter_uid === user.uid));
});

app.put("/api/rescues/:id/status", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }
  const id = cleanStr(req.params.id, 128);
  const status = cleanStr(req.body?.status, 40);
  if (!["Pending Rescue", "Dispatched", "Rescued", "Closed"].includes(status)) {
    res.status(400).json({ detail: "Invalid rescue status" });
    return;
  }

  const rescues = await readTable<any[]>("rescues", []);
  const existing = rescues.find((r) => r.id === id);
  if (!existing) {
    res.status(404).json({ detail: "Rescue ticket not found" });
    return;
  }

  if (existing.status === "Rescued" || existing.status === "Closed") {
    res.status(400).json({
      detail: `This rescue report is already finalized as "${existing.status}" and is locked.`,
    });
    return;
  }

  const nowIso = new Date().toISOString();
  const patch: Record<string, any> = {
    status,
    replied_at: nowIso,
    updated_at: nowIso,
  };
  const hasCustomReply = req.body?.admin_reply !== undefined;
  const cleanReply = hasCustomReply ? cleanStr(req.body.admin_reply, 2000) : "";
  if (hasCustomReply) {
    patch.admin_reply = cleanReply;
  }

  const updated = await updateRecord<any>("rescues", "id", id, patch);

  if (existing.reporter_uid) {
    const toEmail = await resolveStudentEmailByUid(existing.reporter_uid);
    const statusDetail =
      status === "Dispatched"
        ? "Volunteers are dispatched and on their way to the location."
        : status === "Rescued"
        ? "The animal has been safely rescued and attended to."
        : status === "Closed"
        ? "This rescue dispatch ticket has been marked closed."
        : "Your rescue dispatch report is currently pending coordinator assignment.";

    const ticketLabel = cleanStr(existing.ticket_id || "AWC", 32);
    const bodyLines = [
      `Dear ${cleanStr(existing.reporter_name || "Student", 120)},`,
      "",
      `There is an update on your emergency rescue report (${ticketLabel}) for ${cleanStr(existing.animal_type || "Animal", 60)} at ${cleanStr(existing.location || "PSG Tech Campus", 200)}.`,
      `New Status: ${status}`,
      statusDetail,
    ];
    if (cleanReply) {
      bodyLines.push("", "Message from AWC Admin:", cleanReply);
    }
    bodyLines.push("", "Thank you for helping campus animals!", "Animal Welfare Club · PSG Tech");

    await createStudentEmailNotice({
      recipient_uid: existing.reporter_uid,
      to: toEmail,
      subject: `Rescue Ticket ${ticketLabel} Update — ${status}`,
      body: bodyLines.join("\n"),
    });
  }

  broadcastSync("rescues");
  res.json(updated);
});

// --- GOOGLE MAPS PLATFORM SERVER-SIDE CONFIG & GEOCODING ---
app.get("/api/maps/config", (_req, res) => {
  const apiKey =
    process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || "";
  res.json({ apiKey });
});

app.post("/api/geolocate", async (req, res) => {
  try {
    const rawFwd = req.headers["x-forwarded-for"];
    const fwdIp = Array.isArray(rawFwd)
      ? rawFwd[0]
      : typeof rawFwd === "string"
      ? rawFwd.split(",")[0].trim()
      : "";
    let clientIp = fwdIp || req.socket?.remoteAddress || "";
    if (clientIp.startsWith("::ffff:")) {
      clientIp = clientIp.slice(7);
    }
    if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(clientIp)) {
      clientIp = clientIp.split(":")[0];
    }

    const isLocalIp =
      !clientIp ||
      clientIp === "::1" ||
      clientIp === "127.0.0.1" ||
      clientIp.startsWith("10.") ||
      clientIp.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(clientIp);

    if (isLocalIp) {
      res.status(404).json({ detail: "Client IP unavailable for network estimate" });
      return;
    }

    try {
      const ipRes = await fetch(`https://ipwho.is/${encodeURIComponent(clientIp)}`);
      const ipData: any = await ipRes.json().catch(() => ({}));
      if (
        ipData?.success &&
        typeof ipData.latitude === "number" &&
        typeof ipData.longitude === "number"
      ) {
        res.json({
          location: { lat: ipData.latitude, lng: ipData.longitude },
          accuracy: 2500,
          city: ipData.city || "",
          region: ipData.region || "",
          source: "network-ip",
        });
        return;
      }
    } catch {
      // Fall through
    }

    try {
      const altRes = await fetch(`https://ipapi.co/${encodeURIComponent(clientIp)}/json/`);
      const altData: any = await altRes.json().catch(() => ({}));
      if (typeof altData?.latitude === "number" && typeof altData?.longitude === "number") {
        res.json({
          location: { lat: altData.latitude, lng: altData.longitude },
          accuracy: 3000,
          city: altData.city || "",
          region: altData.region || "",
          source: "network-ip",
        });
        return;
      }
    } catch {
      // Ignore
    }

    res.status(404).json({ detail: "Could not estimate network location for client IP" });
  } catch (err) {
    console.error("Geolocate fallback error:", err);
    res.status(500).json({ detail: "Geolocation fallback unavailable" });
  }
});

app.get("/api/geocode/reverse", async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    res.status(400).json({ detail: "Valid latitude and longitude query parameters are required." });
    return;
  }

  const apiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    res.json({ formattedAddress: null, plusCode: null, unavailable: true });
    return;
  }

  try {
    const v4Url = new URL("https://geocode.googleapis.com/v4/geocode/location");
    v4Url.searchParams.append("location.latitude", String(lat));
    v4Url.searchParams.append("location.longitude", String(lng));
    v4Url.searchParams.append("languageCode", "en");
    v4Url.searchParams.append("regionCode", "IN");

    const v4Res = await fetch(v4Url.toString(), {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask":
          "results.placeId,results.formattedAddress,results.addressComponents,results.types,plusCode",
        "X-Goog-Maps-Solution-ID": "gmp_mcp_codeassist_v1_aistudio",
      },
    });

    const v4Data: any = await v4Res.json().catch(() => ({}));
    if (v4Res.status === 429 || v4Data?.error?.status === "RESOURCE_EXHAUSTED") {
      res.status(429).json({ detail: "Google Maps Platform quota exceeded", quotaExceeded: true });
      return;
    }

    if (v4Res.ok && Array.isArray(v4Data?.results) && v4Data.results.length > 0) {
      const top = v4Data.results[0];
      res.json({
        formattedAddress: top.formattedAddress || null,
        placeId: top.placeId || null,
        plusCode: v4Data.plusCode?.compoundCode || v4Data.plusCode?.globalCode || null,
        components: top.addressComponents || [],
      });
      return;
    }

    const stdUrl = new URL("https://maps.googleapis.com/maps/api/geocode/json");
    stdUrl.searchParams.append("latlng", `${lat},${lng}`);
    stdUrl.searchParams.append("language", "en");
    stdUrl.searchParams.append("key", apiKey);

    const stdRes = await fetch(stdUrl.toString());
    const stdData: any = await stdRes.json().catch(() => ({}));

    if (
      stdRes.status === 429 ||
      stdData?.status === "OVER_QUERY_LIMIT" ||
      stdData?.error?.status === "RESOURCE_EXHAUSTED"
    ) {
      res.status(429).json({ detail: "Google Maps Platform quota exceeded", quotaExceeded: true });
      return;
    }

    if (stdRes.ok && stdData?.status === "OK" && Array.isArray(stdData?.results) && stdData.results.length > 0) {
      const top = stdData.results[0];
      res.json({
        formattedAddress: top.formatted_address || null,
        placeId: top.place_id || null,
        plusCode: stdData.plus_code?.compound_code || stdData.plus_code?.global_code || null,
        components: top.address_components || [],
      });
      return;
    }

    res.json({ formattedAddress: null, plusCode: null });
  } catch (err) {
    console.error("Reverse geocode proxy error:", err);
    res.json({ formattedAddress: null, plusCode: null, error: true });
  }
});

// --- AWC AI CHATBOT ENDPOINT (SERVER-SIDE GEMINI API) ---
let cachedGeminiClient: GoogleGenAI | null = null;
let cachedGeminiKey = "";
let cachedClubContext: { text: string; expiresAt: number } | null = null;

async function getClubContextSummary(): Promise<string> {
  const now = Date.now();
  if (cachedClubContext && now < cachedClubContext.expiresAt) {
    return cachedClubContext.text;
  }

  const events = await readTable<any[]>("events", defaultEvents);
  const activities = await readTable<any[]>("activities", defaultActivities);
  const announcements = await readTable<any[]>("announcements", defaultAnnouncements);
  const awareness = await readTable<any[]>("awareness", defaultAwareness);
  const adoptions = await readTable<any[]>("adoptions", defaultAdoptions);
  const team = await readTable<any[]>("team", defaultTeam);

  const eventsSummary = events
    .slice(0, 6)
    .map((e) => `${e.title} (${e.date || "TBA"} ${e.time || ""}, ${e.location || "PSG Tech"})`)
    .join("; ");

  const activitiesSummary = activities
    .slice(0, 6)
    .map((a) => `${a.title}`)
    .join(", ");

  const announcementsSummary = announcements
    .slice(0, 4)
    .map((a) => `${a.title}: ${a.body || ""}`)
    .join(" | ");

  const awarenessSummary = awareness
    .slice(0, 6)
    .map((w) => `${w.title} (${w.category || "Awareness"})`)
    .join(", ");

  const adoptionsSummary = adoptions
    .filter((p) => p.status !== "Adopted")
    .slice(0, 6)
    .map((p) => `${p.name} (${p.species}, ${p.age})`)
    .join(", ");

  const teamSummary = team
    .slice(0, 8)
    .map((t) => `${t.name} (${t.role})`)
    .join(", ");

  const text = `You are the official Animal Welfare Club (AWC) assistant at PSG College of Technology, Coimbatore.
Reply fast, warmly, and concisely (2-3 short sentences or 3 concise bullet points max). Match user's language.

Facts:
- Helpline: +91 94422 12345 / +91 90000 12345 | Email: awc@psgtech.ac.in | IG: @awc.psgtech.
- Website Pages (do NOT tell users to type slash commands): Click the "Save Animal" button for rescue + GPS pin, visit Pet Adoption page to apply to adopt rescued pets, Awareness page for first-aid & rabies awareness videos, Join Us page to volunteer, Events page to register, or Queries page to ask questions.
- Campus Hotspots: Main Block, Hostel Q Block (6 AM feeding), Hostel A/B/C/D, PSG Tech Parking, Sports Ground, Hostel Road & South Gate.
- Adoptable Pets: ${adoptionsSummary || "Check the Pet Adoption page for currently fostered dogs and cats"}.
- Activities: ${activitiesSummary}.
- Awareness Videos: ${awarenessSummary}.
- Events: ${eventsSummary}.
- Announcements: ${announcementsSummary}.
- Coordinators: ${teamSummary}.
- Safety: Put personal safety first; never force water/food on unconscious animals; recommend "Save Animal" button or GreenPaws Clinic, Peelamedu for urgent injuries.`;

  cachedClubContext = { text, expiresAt: now + 30000 };
  return text;
}

const chatReplyCache = new Map<string, { text: string; expiresAt: number }>();
let backupPreferredUntil = 0;

function resolveGeminiApiKey(): string {
  const raw = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.API_KEY ||
    ""
  )
    .trim()
    .replace(/^["']|["']$/g, "");
  if (!raw || raw === "MY_GEMINI_API_KEY") return "";
  return raw;
}

function isGeminiAuthError(err: any): boolean {
  const status = Number(err?.status || err?.code) || 0;
  const msg = String(err?.message || "");
  return (
    status === 401 ||
    status === 403 ||
    msg.includes("API_KEY_INVALID") ||
    msg.includes("PERMISSION_DENIED") ||
    msg.toLowerCase().includes("leaked")
  );
}

app.post("/api/chat", async (req, res) => {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    res.status(503).json({
      detail: "GEMINI_API_KEY is not configured. Please set it in Settings > Secrets.",
    });
    return;
  }

  const { message, history } = req.body || {};
  const userMessage = typeof message === "string" ? message.trim() : "";

  if (!userMessage) {
    res.status(400).json({ detail: "Message is required." });
    return;
  }

  if (userMessage.length > 2000) {
    res.status(400).json({ detail: "Message is too long (max 2000 characters)." });
    return;
  }

  const sanitizedHistory = Array.isArray(history)
    ? history
        .slice(-8)
        .filter(
          (item) =>
            item &&
            (item.role === "user" || item.role === "model") &&
            typeof item.text === "string" &&
            item.text.trim().length > 0
        )
        .map((item) => ({
          role: item.role as "user" | "model",
          parts: [{ text: item.text.slice(0, 1200) }],
        }))
    : [];

  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
  res.write(`: connected\n\n`);

  const cacheKey = sanitizedHistory.length === 0 ? userMessage.toLowerCase() : "";
  if (cacheKey) {
    const cached = chatReplyCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      res.write(`data: ${JSON.stringify({ text: cached.text })}\n\n`);
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
      return;
    }
  }

  try {
    if (!cachedGeminiClient || cachedGeminiKey !== apiKey) {
      cachedGeminiClient = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
          retryOptions: { attempts: 1 },
        },
      });
      cachedGeminiKey = apiKey;
    }

    const systemInstruction = await getClubContextSummary();
    const contents = [
      ...sanitizedHistory,
      { role: "user" as const, parts: [{ text: userMessage }] },
    ];

    const primaryFirst = Date.now() >= backupPreferredUntil;
    const attempts: Array<{ model: string; thinkingLevel: ThinkingLevel; timeoutMs: number }> = primaryFirst
      ? [
          { model: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 5000 },
          { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW, timeoutMs: 8000 },
        ]
      : [
          { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.LOW, timeoutMs: 6000 },
          { model: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel.MINIMAL, timeoutMs: 6000 },
        ];

    let accumulatedText = "";
    let lastError: any = null;

    for (let i = 0; i < attempts.length; i++) {
      const attempt = attempts[i];
      let emittedAny = false;
      const attemptStart = Date.now();
      try {
        const stream = await cachedGeminiClient.models.generateContentStream({
          model: attempt.model,
          contents,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: attempt.thinkingLevel },
            abortSignal: AbortSignal.timeout(attempt.timeoutMs),
          },
        });

        for await (const chunk of stream) {
          const text = chunk.text || "";
          if (text) {
            emittedAny = true;
            accumulatedText += text;
            res.write(`data: ${JSON.stringify({ text })}\n\n`);
          }
        }

        if (accumulatedText.trim()) {
          if (primaryFirst && i === 1) {
            backupPreferredUntil = Date.now() + 60_000;
          } else if (!primaryFirst && i === 1) {
            backupPreferredUntil = 0;
          }
          break;
        }
      } catch (attemptErr: any) {
        lastError = attemptErr;
        const elapsed = Date.now() - attemptStart;
        if (isGeminiAuthError(attemptErr)) {
          break;
        }
        console.warn(
          `[AWC Chat] attempt model=${attempt.model} failed in ${elapsed}ms:`,
          attemptErr?.status || "",
          attemptErr?.message || attemptErr
        );
        if (emittedAny) break;
      }
    }

    if (!accumulatedText.trim() && lastError) {
      throw lastError;
    }

    if (cacheKey && accumulatedText.trim()) {
      if (chatReplyCache.size >= 50) {
        const firstKey = chatReplyCache.keys().next().value;
        if (firstKey) chatReplyCache.delete(firstKey);
      }
      chatReplyCache.set(cacheKey, {
        text: accumulatedText,
        expiresAt: Date.now() + 5 * 60 * 1000,
      });
    }

    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  } catch (err: any) {
    const status = Number(err?.status || err?.code) || 500;
    const rawMsg = String(err?.message || "Failed to generate AI response.");

    if (isGeminiAuthError(err)) {
      console.info("[AWC Chat] Gemini key rejected (403/401) — update GEMINI_API_KEY in Settings > Secrets.");
    } else {
      console.error("AWC AI Chat error:", err);
    }

    let friendlyMsg = "AI assistant is temporarily busy. Please try again in a second.";
    if (rawMsg.toLowerCase().includes("leaked")) {
      friendlyMsg =
        "Your Gemini API key was reported as leaked and disabled by Google. Please generate a new key and update GEMINI_API_KEY in Settings > Secrets.";
    } else if (
      status === 403 ||
      status === 400 ||
      rawMsg.includes("API_KEY_INVALID") ||
      rawMsg.includes("PERMISSION_DENIED")
    ) {
      friendlyMsg =
        "Gemini API key is invalid or unauthorized. Please check GEMINI_API_KEY in Settings > Secrets.";
    } else if (status === 429 || rawMsg.includes("RESOURCE_EXHAUSTED")) {
      friendlyMsg = "AI quota limit reached right now. Please try again in a moment.";
    } else if (status === 503 || rawMsg.includes("UNAVAILABLE") || rawMsg.includes("high demand")) {
      friendlyMsg = "AI model is experiencing temporary high demand. Please tap send again.";
    }

    res.write(`data: ${JSON.stringify({ error: friendlyMsg })}\n\n`);
    res.end();
  }
});

// --- AWC AI VOICE TRANSCRIPTION ENDPOINT (GEMINI 3.5 TRANSCRIBE) ---
const ALLOWED_AUDIO_MIMES = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/mpeg",
  "audio/mp3",
  "audio/ogg",
  "audio/wav",
  "audio/aac",
  "audio/x-m4a",
]);

app.post("/api/chat/transcribe", async (req, res) => {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    res.status(503).json({
      detail: "GEMINI_API_KEY is not configured. Please set it in Settings > Secrets.",
    });
    return;
  }

  const rawAudio = typeof req.body?.audioBase64 === "string" ? req.body.audioBase64.trim() : "";
  const rawMime = typeof req.body?.mimeType === "string" ? req.body.mimeType.trim().toLowerCase() : "audio/webm";
  let normalizedMime = rawMime.split(";")[0].trim() || "audio/webm";
  if (normalizedMime === "video/webm" || normalizedMime === "audio/x-webm") {
    normalizedMime = "audio/webm";
  } else if (normalizedMime === "audio/x-wav") {
    normalizedMime = "audio/wav";
  }

  if (!rawAudio) {
    res.status(400).json({ detail: "Audio recording is required." });
    return;
  }

  if (!ALLOWED_AUDIO_MIMES.has(normalizedMime)) {
    res.status(400).json({ detail: `Unsupported audio format (${normalizedMime}) for transcription.` });
    return;
  }

  const base64Data = rawAudio.replace(/^data:(?:audio|video)\/[a-z0-9.+-]+(?:;[^,]+)*;base64,/i, "");
  const approxBytes = Math.floor((base64Data.length * 3) / 4);
  if (approxBytes <= 0 || approxBytes > 4 * 1024 * 1024) {
    res.status(400).json({ detail: "Audio clip must be under 4 MB." });
    return;
  }

  try {
    if (!cachedGeminiClient || cachedGeminiKey !== apiKey) {
      cachedGeminiClient = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { "User-Agent": "aistudio-build" },
          retryOptions: { attempts: 1 },
        },
      });
      cachedGeminiKey = apiKey;
    }

    const audioPart = {
      inlineData: {
        mimeType: normalizedMime,
        data: base64Data,
      },
    };

    const contents = [
      {
        role: "user" as const,
        parts: [
          audioPart,
          {
            text: "Transcribe the spoken words in this audio accurately into plain text in the speaker's language. Return only the spoken words without quotes or extra commentary. If there is only silence or background noise, return SILENCE.",
          },
        ],
      },
    ];

    const transcribeAttempts = [
      { model: "gemini-3.5-transcribe", timeoutMs: 5000 },
      { model: "gemini-3.1-flash-lite", timeoutMs: 8000 },
      { model: "gemini-4-hydrogen", timeoutMs: 10000 },
    ];

    let transcribedText = "";
    let lastError: any = null;

    for (const attempt of transcribeAttempts) {
      try {
        const response = await cachedGeminiClient.models.generateContent({
          model: attempt.model,
          contents,
          config: {
            abortSignal: AbortSignal.timeout(attempt.timeoutMs),
          },
        });
        const parts = response?.candidates?.[0]?.content?.parts;
        const joined = Array.isArray(parts)
          ? parts.map((p: any) => (typeof p?.text === "string" ? p.text : "")).join("").trim()
          : "";
        let candidateText = joined;
        if (!candidateText) {
          try {
            candidateText = String(response?.text || "").trim();
          } catch {
            candidateText = "";
          }
        }
        transcribedText = candidateText.replace(/^["'`]+|["'`]+$/g, "").trim();
        lastError = null;
        break;
      } catch (attemptErr: any) {
        lastError = attemptErr;
        if (isGeminiAuthError(attemptErr)) break;
        console.warn(
          `[AWC Voice] model=${attempt.model} failed:`,
          attemptErr?.status || "",
          attemptErr?.message || attemptErr
        );
      }
    }

    if (lastError && !transcribedText) {
      throw lastError;
    }

    if (
      !transcribedText ||
      /^(silence|\[silence\]|\(silence\)|no speech)$/i.test(transcribedText)
    ) {
      res.status(400).json({
        detail: "Could not hear clear speech. Please speak closer to the mic and try again.",
      });
      return;
    }

    res.json({ text: transcribedText });
  } catch (err: any) {
    const status = Number(err?.status || err?.code) || 500;
    const rawMsg = String(err?.message || "");
    if (isGeminiAuthError(err)) {
      console.info("[AWC Voice] Gemini key rejected (403/401) — update GEMINI_API_KEY in Settings > Secrets.");
      res.status(403).json({
        detail: rawMsg.toLowerCase().includes("leaked")
          ? "Your Gemini API key was reported as leaked and disabled by Google. Please generate a new key and update GEMINI_API_KEY in Settings > Secrets."
          : "Gemini API key is missing or unauthorized in Settings > Secrets.",
      });
      return;
    }
    console.error("AWC Voice Transcribe error:", err);
    if (status === 429 || rawMsg.includes("RESOURCE_EXHAUSTED")) {
      res.status(429).json({
        detail: "Voice transcription quota reached. Please type your question or retry shortly.",
      });
      return;
    }
    res.status(500).json({
      detail: rawMsg
        ? `Voice transcription failed (${rawMsg.slice(0, 120)}). Try browser voice or typing.`
        : "Voice transcription failed. Please try again.",
    });
  }
});

// --- PUBLIC CMS CRUD COLLECTIONS (STRICT ALLOWLIST) ---
function getDefaultForCms(coll: string): any[] {
  switch (coll) {
    case "activities":
      return defaultActivities;
    case "awareness":
      return defaultAwareness;
    case "adoptions":
      return defaultAdoptions;
    case "gallery":
      return defaultGallery;
    case "team":
      return defaultTeam;
    case "testimonials":
      return defaultTestimonials;
    case "events":
      return defaultEvents;
    case "announcements":
      return defaultAnnouncements;
    default:
      return [];
  }
}

function sanitizeCmsItem(coll: string, raw: Record<string, any>): Record<string, any> {
  switch (coll) {
    case "activities":
      return {
        num: cleanStr(raw.num, 16),
        tag: cleanStr(raw.tag, 80),
        title: cleanStr(raw.title || "Untitled Activity", 120),
        image: cleanStr(raw.image, 1500000),
        description: cleanStr(raw.description || "Details updated by admin.", 2000),
      };
    case "adoptions": {
      const validStatus = ["Available", "Pending Review", "Adopted"].includes(raw.status)
        ? raw.status
        : "Available";
      return {
        name: cleanStr(raw.name || "Rescued Companion", 100),
        species: cleanStr(raw.species || "Dog", 40),
        breed: cleanStr(raw.breed || "Indian Pariah (Indie)", 80),
        age: cleanStr(raw.age || "Young", 40),
        gender: cleanStr(raw.gender || "Male", 24),
        vaccinated: cleanStr(raw.vaccinated || "Vaccinated", 100),
        sterilized: cleanStr(raw.sterilized || "Assessed by Vet", 80),
        location: cleanStr(raw.location || "AWC Campus Foster Zone, PSG Tech", 160),
        temperament: cleanStr(raw.temperament || "Gentle, friendly companion looking for a loving home.", 1000),
        health_notes: cleanStr(raw.health_notes || "Vet-checked and healthy.", 1000),
        image: sanitizeMediaUrl(raw.image, true, 1500000),
        status: validStatus,
        created_at: cleanStr(raw.created_at || new Date().toISOString(), 64),
      };
    }
    case "gallery":
      return {
        image: cleanStr(raw.image, 1500000),
        caption: cleanStr(raw.caption || "Campus Archive Entry", 240),
        category: cleanStr(raw.category || "Events", 60),
        description: cleanStr(raw.description, 2000),
      };
    case "team":
      return {
        initials: cleanStr(raw.initials, 10),
        role: cleanStr(raw.role || "Volunteer", 100),
        name: cleanStr(raw.name || "Coordinator", 120),
        dept: cleanStr(raw.dept || "PSG Tech", 120),
        image: cleanStr(raw.image, 1500000),
        bio: cleanStr(raw.bio, 1500),
        is_faculty:
          raw.is_faculty === true ||
          ["true", "yes", "1"].includes(String(raw.is_faculty || "").trim().toLowerCase()),
      };
    case "testimonials":
      return {
        quote: cleanStr(raw.quote || "Proud to support AWC.", 1000),
        name: cleanStr(raw.name || "PSG Student", 120),
        role: cleanStr(raw.role || "Volunteer", 160),
      };
    case "events":
      return {
        title: cleanStr(raw.title || "AWC Event", 160),
        image: cleanStr(raw.image, 1500000),
        date: cleanStr(raw.date || "TBA", 120),
        time: cleanStr(raw.time || "6:00 AM", 80),
        location: cleanStr(raw.location || "PSG Tech Campus", 200),
        description: cleanStr(raw.description || "Details coming soon.", 2000),
      };
    case "announcements":
      return {
        title: cleanStr(raw.title || "Announcement", 180),
        date: cleanStr(raw.date || new Date().toISOString().slice(0, 10), 40),
        body: cleanStr(raw.body || "Update from AWC.", 2000),
      };
    case "awareness":
      return {
        title: cleanStr(raw.title || "Awareness Video", 180),
        category: cleanStr(raw.category || "Animal Welfare", 60),
        video_url: sanitizeMediaUrl(raw.video_url, false, 1000),
        thumbnail: sanitizeMediaUrl(raw.thumbnail, true, 1500000),
        duration: cleanStr(raw.duration || "3 min", 30),
        description: cleanStr(raw.description || "Educational session from AWC PSG Tech.", 2000),
        created_at: cleanStr(raw.created_at || new Date().toISOString(), 64),
      };
    default:
      return {};
  }
}

app.get("/api/:coll", async (req, res) => {
  const { coll } = req.params;
  if (!ALLOWED_CMS_COLLECTIONS.has(coll)) {
    res.status(404).json({ detail: `Collection ${coll} not found` });
    return;
  }
  const items = await readTable(coll, getDefaultForCms(coll));
  res.json(items);
});

app.post("/api/:coll", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }
  const { coll } = req.params;
  if (!ALLOWED_CMS_COLLECTIONS.has(coll)) {
    res.status(404).json({ detail: `Collection ${coll} not found` });
    return;
  }
  if (coll === "awareness" && !sanitizeMediaUrl(req.body?.video_url, false, 1000)) {
    res.status(400).json({ detail: "Please provide a valid http(s) video URL (YouTube or MP4 link)." });
    return;
  }
  const newItem = {
    id: `${coll.slice(0, 3)}_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`,
    ...sanitizeCmsItem(coll, req.body || {}),
  };
  await insertRecord(coll, newItem, getDefaultForCms(coll));
  cachedClubContext = null;
  if (coll === "awareness") {
    await notifyStudentsOfAwarenessVideo(newItem);
  } else if (coll === "adoptions") {
    await notifyStudentsOfNewAdoptionPet(newItem);
  }
  broadcastSync(coll);
  res.json(newItem);
});

app.put("/api/:coll/:id", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }
  const { coll, id } = req.params;
  if (!ALLOWED_CMS_COLLECTIONS.has(coll)) {
    res.status(404).json({ detail: `Collection ${coll} not found` });
    return;
  }
  const safeId = cleanStr(id, 128);
  const items = await readTable<any[]>(coll, getDefaultForCms(coll));
  const existing = items.find(
    (it) => it.id === safeId || String(it.id) === safeId || (it.num && String(it.num) === safeId)
  );
  if (!existing) {
    res.status(404).json({ detail: "Item not found" });
    return;
  }
  const patch = sanitizeCmsItem(coll, { ...existing, ...(req.body || {}) });
  const updated = await updateRecord<any>(
    coll,
    "id",
    String(existing.id),
    patch,
    getDefaultForCms(coll)
  );
  const finalItem = updated || { ...existing, ...patch };
  cachedClubContext = null;
  if (coll === "events") {
    await notifyRegisteredStudentsOfEventUpdate(existing, finalItem).catch((err) =>
      console.warn("[AWC Event Update Notify] Failed:", err)
    );
    void runScheduledEventReminders();
  }
  broadcastSync(coll);
  res.json(finalItem);
});

app.delete("/api/:coll/:id", async (req, res) => {
  const user = await resolveAuthUser(req);
  if (!user || user.role !== "admin") {
    res.status(403).json({ detail: "Admin access required" });
    return;
  }
  const { coll, id } = req.params;
  if (!ALLOWED_CMS_COLLECTIONS.has(coll)) {
    res.status(404).json({ detail: `Collection ${coll} not found` });
    return;
  }
  const safeId = cleanStr(id, 128);
  const items = await readTable<any[]>(coll, getDefaultForCms(coll));
  const target = items.find(
    (it) => it.id === safeId || String(it.id) === safeId || (it.num && String(it.num) === safeId)
  );
  if (target) {
    await deleteRecord(coll, "id", String(target.id), getDefaultForCms(coll));
  }
  cachedClubContext = null;
  broadcastSync(coll);
  res.json({ success: true });
});

// --- SEED DEFAULTS ON STARTUP & LAUNCH VITE/EXPRESS ---
async function seedCollectionIfEmpty(table: string, defaultRows: any[]): Promise<void> {
  if (mongoDb && mongoConnected) {
    const count = await mongoDb.collection(table).countDocuments();
    if (count === 0 && defaultRows.length > 0) {
      await mongoDb.collection(table).insertMany(defaultRows.map((d) => ({ ...d })));
    }
    return;
  }
  await readTable(table, defaultRows);
}

async function seedInitialData(): Promise<void> {
  await readTable("stats", { value: defaultStats });
  await readTable("admin_auth", {
    email: BOOTSTRAPPED_ADMIN_EMAIL,
    name: "AWC Administrator",
    passwordHash: "",
  });
  await seedCollectionIfEmpty("activities", defaultActivities);
  await seedCollectionIfEmpty("awareness", defaultAwareness);
  await seedCollectionIfEmpty("adoptions", defaultAdoptions);
  await seedCollectionIfEmpty("gallery", defaultGallery);
  await seedCollectionIfEmpty("testimonials", defaultTestimonials);
  await seedCollectionIfEmpty("team", defaultTeam);
  await seedCollectionIfEmpty("events", defaultEvents);
  await seedCollectionIfEmpty("announcements", defaultAnnouncements);
  await seedCollectionIfEmpty("queries", defaultQueries);
}

async function startServer() {
  await initMongoIfConfigured();
  await seedInitialData();

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });

  setTimeout(() => {
    void runScheduledEventReminders();
  }, 6000);
  setInterval(() => {
    void runScheduledEventReminders();
  }, 2 * 60 * 1000);
}

startServer();

