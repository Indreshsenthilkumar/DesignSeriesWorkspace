import { minutesSinceMidnight, toDayKey } from "./dates";

export function parseTimeMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

/**
 * True once the PS Slot's end time (`toTime` on `date`, IST) has been reached.
 */
export function hasSlotEnded(date: string, toTime: string, now?: Date): boolean {
  const ref = now ?? new Date();
  const istParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(ref);
  const get = (t: string) => istParts.find((p) => p.type === t)?.value ?? "00";
  const todayKey = now ? `${get("year")}-${get("month")}-${get("day")}` : toDayKey();
  const nowMinutes = now ? (Number(get("hour")) % 24) * 60 + Number(get("minute")) : minutesSinceMidnight();

  if (date < todayKey) return true;
  if (date > todayKey) return false;
  return nowMinutes >= parseTimeMinutes(toTime);
}

export function formatCourseWithLevel(courseName: string, level: string): string {
  const c = courseName.trim();
  const l = level.trim();
  if (!l) return c;
  return `${c} — ${l}`;
}

export function splitCourseAndLevel(destination: string): { courseName: string; level: string } {
  const idx = destination.indexOf(" — ");
  if (idx === -1) return { courseName: destination, level: "" };
  return {
    courseName: destination.slice(0, idx),
    level: destination.slice(idx + 3),
  };
}

export type PsSlotDisplayState = "COMPLETED" | "NOT_COMPLETED" | "AWAITING_STATUS" | "SCHEDULED";

export function getPsSlotDisplayState(status: string, date: string, toTime: string, now?: Date): PsSlotDisplayState {
  if (status === "COMPLETED") return "COMPLETED";
  if (status === "NOT_COMPLETED" || status === "REJECTED") return "NOT_COMPLETED";
  return hasSlotEnded(date, toTime, now) ? "AWAITING_STATUS" : "SCHEDULED";
}

export const PS_LEVEL_SUGGESTIONS = [
  "Level 1",
  "Level 2",
  "Level 3",
  "Level 4",
  "Level 5",
  "Level 6",
] as const;

export const PS_LEVEL_GROUPS = [
  {
    label: "Levels (0 – 10)",
    levels: Array.from({ length: 11 }, (_, i) => `Level ${i}`),
  },
  {
    label: "Level 1 Series (1A – 1M)",
    levels: Array.from({ length: 13 }, (_, i) => `Level 1${String.fromCharCode(65 + i)}`),
  },
  {
    label: "Level 2 Series (2A – 2J)",
    levels: Array.from({ length: 10 }, (_, i) => `Level 2${String.fromCharCode(65 + i)}`),
  },
  {
    label: "Level 3 Series (3A – 3J)",
    levels: Array.from({ length: 10 }, (_, i) => `Level 3${String.fromCharCode(65 + i)}`),
  },
] as const;

export const PS_LEVEL_OPTIONS: readonly string[] = PS_LEVEL_GROUPS.flatMap((g) => g.levels);

export const PS_COURSE_CATEGORIES = [
  "GENERAL Skill",
  "Hardware",
  "Software",
  "Beginner",
  "Advanced",
] as const;

export type PsCourseCategory = (typeof PS_COURSE_CATEGORIES)[number];

export interface PsCourseOption {
  name: string;
  category: PsCourseCategory;
}

export const PS_COURSES: readonly PsCourseOption[] = [
  // Advanced
  { name: "Advanced Modelling & Simulation", category: "Advanced" },

  // Beginner
  { name: "Materials and Manufacturing", category: "Beginner" },
  { name: "German", category: "Beginner" },
  { name: "Japanese", category: "Beginner" },
  { name: "Calculus", category: "Beginner" },

  // GENERAL Skill
  { name: "Accounting and Finance", category: "GENERAL Skill" },
  { name: "Algebra", category: "GENERAL Skill" },
  { name: "Aptitude", category: "GENERAL Skill" },
  { name: "Autonomy Affairs - Regulations", category: "GENERAL Skill" },
  { name: "Brainstorming", category: "GENERAL Skill" },
  { name: "Communication", category: "GENERAL Skill" },
  { name: "General Engineering", category: "GENERAL Skill" },
  { name: "IPR - Patent Search", category: "GENERAL Skill" },
  { name: "Logical Reasoning", category: "GENERAL Skill" },
  { name: "Marketing", category: "GENERAL Skill" },
  { name: "Physical Fitness", category: "GENERAL Skill" },
  { name: "Physical Fitness - Yoga", category: "GENERAL Skill" },
  { name: "Prompt Engineering (ODA)", category: "GENERAL Skill" },
  { name: "TRIZ", category: "GENERAL Skill" },
  { name: "Yoga", category: "GENERAL Skill" },
  { name: "OTHERS", category: "GENERAL Skill" },

  // Hardware
  { name: "Advanced P-Skill in Instrumentation and Control", category: "Hardware" },
  { name: "Analog Electronics", category: "Hardware" },
  { name: "Assembly and Dismantling - Gurugulam Assessment", category: "Hardware" },
  { name: "Biochemical Stoichiometry & Biostatistics", category: "Hardware" },
  { name: "Bioinformatics and Data Science", category: "Hardware" },
  { name: "Bioinstrumentation", category: "Hardware" },
  { name: "Biological Manuscript and Reference Management", category: "Hardware" },
  { name: "Bioprocess Technology", category: "Hardware" },
  { name: "Circuit Debugging", category: "Hardware" },
  { name: "Construction Management", category: "Hardware" },
  { name: "Construction materials", category: "Hardware" },
  { name: "Control Systems", category: "Hardware" },
  { name: "Culturing and Molecular Techniques", category: "Hardware" },
  { name: "Digital Electronics", category: "Hardware" },
  { name: "Electrical Skills - Common", category: "Hardware" },
  { name: "Electrical Wiring - Gurugulam Assessment", category: "Hardware" },
  { name: "Electronics - Gurugulam Assessment", category: "Hardware" },
  { name: "Electronics (Electrical Domain)", category: "Hardware" },
  { name: "Embedded Systems", category: "Hardware" },
  { name: "Farm Tractors and Implements", category: "Hardware" },
  { name: "Industrial Automation (Electrical)", category: "Hardware" },
  { name: "Irrigation Engineering", category: "Hardware" },
  { name: "Mechanical Drafting", category: "Hardware" },
  { name: "Mechanical Energy", category: "Hardware" },
  { name: "Mechanical Measurement", category: "Hardware" },
  { name: "Mechanical Modelling", category: "Hardware" },
  { name: "PCB Design", category: "Hardware" },
  { name: "PLC - Gurugulam Assessment", category: "Hardware" },
  { name: "Post Harvest Skill", category: "Hardware" },
  { name: "Power Electronics (Electrical)", category: "Hardware" },
  { name: "Prototype - Gurugulam Assessment", category: "Hardware" },
  { name: "Regulatory Affairs and Drug Applications Fillings", category: "Hardware" },
  { name: "Structural Engineering", category: "Hardware" },
  { name: "Surveying", category: "Hardware" },
  { name: "Sustainable Farming Practices", category: "Hardware" },
  { name: "System Administration", category: "Hardware" },
  { name: "Tissue Culturing", category: "Hardware" },
  { name: "VLSI Design", category: "Hardware" },
  { name: "Welding - Gurugulam Assessment", category: "Hardware" },

  // Software
  { name: "AI - Deep Learning", category: "Software" },
  { name: "AI - Machine Learning", category: "Software" },
  { name: "AI - Maths for Machine Learning", category: "Software" },
  { name: "Backup", category: "Software" },
  { name: "C Programming", category: "Software" },
  { name: "C Programming MCQ", category: "Software" },
  { name: "Cloud Infrastructure", category: "Software" },
  { name: "Code Debugging", category: "Software" },
  { name: "Computational Thinking", category: "Software" },
  { name: "Computer Networking", category: "Software" },
  { name: "Computer Organization and Architecture - Core Concept (PS-CSE)", category: "Software" },
  { name: "Creative Media", category: "Software" },
  { name: "Data Science - (Core concept) (PS-CSE)", category: "Software" },
  { name: "Data Structure", category: "Software" },
  { name: "Data Structure - Core Conepts (PS-CSE)", category: "Software" },
  { name: "Data Visualization", category: "Software" },
  { name: "Database Programming", category: "Software" },
  { name: "DBMS - Core Concept (PS-CSE)", category: "Software" },
  { name: "HTML / CSS", category: "Software" },
  { name: "Java Script", category: "Software" },
  { name: "Linux", category: "Software" },
  { name: "Networks - (Core Concepts) (PS-CSE)", category: "Software" },
  { name: "NodeJS", category: "Software" },
  { name: "OOPS - (Core concept)(PS-CSE)", category: "Software" },
  { name: "Operating systems", category: "Software" },
  { name: "OS - (Core concept)(PS-CSE)", category: "Software" },
  { name: "Programming C++", category: "Software" },
  { name: "Programming Java", category: "Software" },
  { name: "Programming Python", category: "Software" },
  { name: "React", category: "Software" },
  { name: "Software Engineering - (Core concept)(PS-CSE)", category: "Software" },
  { name: "Software Testing", category: "Software" },
  { name: "Storage", category: "Software" },
  { name: "Story Board", category: "Software" },
  { name: "UI UX", category: "Software" },
  { name: "Version control - Git, Github", category: "Software" },
  { name: "Web Technology (core concept)(PS-CSE)", category: "Software" },
] as const;
