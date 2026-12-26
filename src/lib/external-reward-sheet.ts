export const REWARD_SHEET_PUB_BASE =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vRuoa_2Si7e9QKvKoQEQ7kjg2LblBTqGMyuJZIEqMWS2vna_VcSrxFPQ1FIBRbyTyd8BMHrNghbE9xR";

export type SheetDeptTab = {
  tabName: string;
  gid: string;
};

const DEPT_TO_TAB: Record<string, SheetDeptTab> = {
  "AGRICULTURAL ENGINEERING": { tabName: "AGRI", gid: "1787666621" },
  AGRI: { tabName: "AGRI", gid: "1787666621" },
  "ARTIFICIAL INTELLIGENCE AND DATA SCIENCE": { tabName: "AI&DS", gid: "987009028" },
  "AI&DS": { tabName: "AI&DS", gid: "987009028" },
  AIDS: { tabName: "AI&DS", gid: "987009028" },
  "ARTIFICIAL INTELLIGENCE AND MACHINE LEARNING": { tabName: "AIML", gid: "212584501" },
  AIML: { tabName: "AIML", gid: "212584501" },
  "MECHATRONICS ENGINEERING": { tabName: "MTRS", gid: "1604596346" },
  MTRS: { tabName: "MTRS", gid: "1604596346" },
  "MECHANICAL ENGINEERING": { tabName: "MECH", gid: "829636275" },
  MECH: { tabName: "MECH", gid: "829636275" },
  "INFORMATION TECHNOLOGY": { tabName: "IT", gid: "1614595844" },
  IT: { tabName: "IT", gid: "1614595844" },
  "ELECTRONICS AND INSTRUMENTATION ENGINEERING": { tabName: "EIE", gid: "552072393" },
  EIE: { tabName: "EIE", gid: "552072393" },
  "ELECTRONICS AND COMMUNICATION ENGINEERING": { tabName: "ECE", gid: "1171443986" },
  ECE: { tabName: "ECE", gid: "1171443986" },
  "ELECTRICAL AND ELECTRONICS ENGINEERING": { tabName: "EEE", gid: "2136186210" },
  EEE: { tabName: "EEE", gid: "2136186210" },
  "COMPUTER SCIENCE AND ENGINEERING": { tabName: "CSE", gid: "401996823" },
  CSE: { tabName: "CSE", gid: "401996823" },
  "COMPUTER SCIENCE AND BUSINESS SYSTEMS": { tabName: "CSBS", gid: "585316530" },
  CSBS: { tabName: "CSBS", gid: "585316530" },
  BIOTECHNOLOGY: { tabName: "BT", gid: "474768794" },
  BT: { tabName: "BT", gid: "474768794" },
};

export function resolveSheetTabForDepartment(department: string | null | undefined): SheetDeptTab | null {
  const norm = (department ?? "").trim().toUpperCase().replace(/\s+/g, " ");
  if (!norm) return null;
  if (DEPT_TO_TAB[norm]) return DEPT_TO_TAB[norm];
  for (const [key, val] of Object.entries(DEPT_TO_TAB)) {
    if (norm.includes(key) || key.includes(norm)) return val;
  }
  return null;
}

export type StudentSheetRewardResult =
  | {
      status: "OK";
      tabName: string;
      sheetUrl: string;
      cumulativePoints: string;
      redeemedPoints: string;
      balancePoints: string;
    }
  | {
      status: "NOT_FOUND" | "UNMAPPED_DEPT" | "AUTH_REQUIRED" | "ERROR";
      tabName: string | null;
      sheetUrl: string;
    };

type CachedTab = {
  fetchedAt: number;
  status: "OK" | "AUTH_REQUIRED" | "ERROR";
  byRollNo: Map<string, { cumulative: string; redeemed: string; balance: string }>;
};

const CACHE_TTL_MS = 5 * 60 * 1000;
const tabCache = new Map<string, CachedTab>();

function parseCsvRow(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export async function fetchStudentSheetRewardPoints(
  department: string | null | undefined,
  rollNo: string | null | undefined
): Promise<StudentSheetRewardResult> {
  const tab = resolveSheetTabForDepartment(department);
  const fallbackUrl = `${REWARD_SHEET_PUB_BASE}/pubhtml#gid=${tab?.gid ?? "1732876355"}`;
  if (!tab) {
    return { status: "UNMAPPED_DEPT", tabName: null, sheetUrl: fallbackUrl };
  }

  const cleanRoll = (rollNo ?? "").trim().toUpperCase();
  if (!cleanRoll) {
    return { status: "NOT_FOUND", tabName: tab.tabName, sheetUrl: fallbackUrl };
  }

  const now = Date.now();
  let cached = tabCache.get(tab.gid);
  if (!cached || now - cached.fetchedAt > CACHE_TTL_MS) {
    try {
      const csvUrl = `${REWARD_SHEET_PUB_BASE}/pub?gid=${tab.gid}&single=true&output=csv`;
      const res = await fetch(csvUrl, { cache: "no-store" });
      const text = await res.text();
      if (
        !res.ok ||
        text.trimStart().startsWith("<!DOCTYPE") ||
        text.trimStart().startsWith("<!doctype") ||
        text.includes("accounts.google.com/ServiceLogin")
      ) {
        cached = { fetchedAt: now, status: "AUTH_REQUIRED", byRollNo: new Map() };
      } else {
        const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
        let rollIdx = -1;
        let cumIdx = -1;
        let redIdx = -1;
        let balIdx = -1;
        const byRollNo = new Map<string, { cumulative: string; redeemed: string; balance: string }>();

        for (const line of lines) {
          const cols = parseCsvRow(line);
          if (rollIdx === -1) {
            const upper = cols.map((c) => c.toUpperCase());
            const rIdx = upper.findIndex((c) => c.includes("ROLL NO"));
            if (rIdx !== -1) {
              rollIdx = rIdx;
              cumIdx = upper.findIndex((c) => c.includes("CUMULATIVE"));
              redIdx = upper.findIndex((c) => c.includes("REEDEMED") || c.includes("REDEEMED"));
              balIdx = upper.findIndex((c) => c.includes("BALANCE"));
              continue;
            }
          } else {
            const r = (cols[rollIdx] ?? "").trim().toUpperCase();
            if (!r) continue;
            byRollNo.set(r, {
              cumulative: (cumIdx >= 0 ? cols[cumIdx] : "") || "0",
              redeemed: (redIdx >= 0 ? cols[redIdx] : "") || "0",
              balance: (balIdx >= 0 ? cols[balIdx] : "") || "0",
            });
          }
        }
        cached = { fetchedAt: now, status: "OK", byRollNo };
      }
      tabCache.set(tab.gid, cached);
    } catch {
      cached = { fetchedAt: now, status: "ERROR", byRollNo: new Map() };
    }
  }

  if (cached.status !== "OK") {
    return { status: cached.status, tabName: tab.tabName, sheetUrl: fallbackUrl };
  }

  const entry = cached.byRollNo.get(cleanRoll);
  if (!entry) {
    return { status: "NOT_FOUND", tabName: tab.tabName, sheetUrl: fallbackUrl };
  }

  return {
    status: "OK",
    tabName: tab.tabName,
    sheetUrl: fallbackUrl,
    cumulativePoints: entry.cumulative,
    redeemedPoints: entry.redeemed,
    balancePoints: entry.balance,
  };
}
