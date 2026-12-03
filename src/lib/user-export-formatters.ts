import "server-only";

import { createZipArchive, type ZipEntryInput } from "./zip";
import { toCsv, type ExportFormat, type ExportPackage } from "./user-export";

function escapeHtml(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildReadmeText(pkg: ExportPackage): string {
  const lines: string[] = [
    "=============================================================================",
    "  KREATEUP DESIGNSERIES PORTAL — COMPLETE PERSONAL DATA & ACTIVITY EXPORT",
    "=============================================================================",
    "",
    `Account Name       : ${pkg.metadata.userName}`,
    `Email Address      : ${pkg.metadata.userEmail}`,
    `Roll / Faculty ID  : ${pkg.metadata.userRollNo}`,
    `User ID            : ${pkg.metadata.userId}`,
    `Exported At (UTC)  : ${pkg.metadata.exportedAt}`,
    `Date Filter        : ${pkg.metadata.dateFrom || "Beginning"} to ${pkg.metadata.dateTo || "Present"}`,
    `Selected Modules   : ${pkg.metadata.selectedCategories.join(", ")}`,
    `Total Records      : ${pkg.metadata.totalRecords}`,
    "",
    "1. SECURITY & PRIVACY POLICY",
    "----------------------------",
    pkg.metadata.securityGuarantee,
    "",
    "2. FOLDER STRUCTURE (ZIP ARCHIVE)",
    "---------------------------------",
    "- README.txt                                 This guide and transparency notice.",
    "- summary/overview.json                      Export metadata, record counts & notices.",
    "- summary/complete_activity_timeline.csv     Chronological log of all actions & changes.",
    "- summary/report.html                        Human-readable standalone visual report.",
    "- 01_profile_and_security/                   Profile snapshot, diff logs, security events.",
    "- 02_attendance_and_otp/                     Hourly attendance, missed OTP & extensions.",
    "- 03_worklogs/                               Daily worklogs, mentor remarks & reviews.",
    "- 04_tasks/                                  Assigned sprint tasks & status transitions.",
    "- 05_rewards_and_leaderboard/                Point balance, leaderboard & ledger entries.",
    "- 06_leaves/                                 Leave/OD requests, approvals & remarks.",
    "- 07_activity_passes/                        Gate/activity passes & approval lifecycle.",
    "- 08_announcements/                          Visible announcements & read timestamps.",
    "- 09_notes/                                  Personal scratchpad notes & edit history.",
    "- 10_help_and_support/                       Support tickets, replies & activity logs.",
    "- 11_login_and_device_activity/              Login/logout events, browser/OS & views.",
    "- 12_other_portal_data/                      LinkedIn Build-in-Public posts & past exports.",
    "",
    "3. TIMESTAMPS & DATA CONVENTIONS",
    "--------------------------------",
    "- All full timestamps are formatted in ISO-8601 UTC (YYYY-MM-DDTHH:mm:ss.sssZ).",
    "- Portal calendar dates (attendance, worklogs, due dates) use YYYY-MM-DD.",
    "- Actor roles clearly distinguish between USER, ADMIN (Mentor/Admin/Staff), and SYSTEM.",
    "",
    "4. HISTORICAL DATA TRANSPARENCY & LIMITATIONS",
    "---------------------------------------------",
    ...pkg.metadata.historicalLimitations.map((note, idx) => `${idx + 1}. ${note}`),
    "",
  ];
  return lines.join("\r\n");
}

function arrayToCsvSection(headers: string[], rows: Array<Array<unknown>>): string {
  return `\uFEFF${toCsv(
    headers,
    rows.map((r) => r.map((v) => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : (v as string | number))))
  )}`;
}

function buildUnifiedCsv(pkg: ExportPackage): string {
  const rows: Array<Array<string | number>> = [];

  for (const ev of pkg.unifiedTimeline) {
    rows.push([
      ev.module,
      "History Event",
      ev.recordId,
      ev.timestamp,
      ev.summary,
      ev.actionType,
      ev.actorName,
      ev.actorRole,
      ev.actorCategory,
      ev.previousValue,
      ev.newValue,
      ev.remarks,
    ]);
  }

  for (const [catKey, catData] of Object.entries(pkg.categories)) {
    if (!catData || typeof catData !== "object") continue;
    for (const [subKey, subVal] of Object.entries(catData)) {
      if (Array.isArray(subVal)) {
        for (const item of subVal) {
          if (!item || typeof item !== "object") continue;
          const rec = item as Record<string, unknown>;
          rows.push([
            catKey,
            subKey,
            String(rec.id ?? rec.ticketNumber ?? rec.auditId ?? rec.passCode ?? ""),
            String(rec.createdAt ?? rec.timestamp ?? rec.date ?? rec.publishedAt ?? ""),
            String(rec.title ?? rec.subject ?? rec.reason ?? rec.destination ?? rec.leaveType ?? rec.url ?? subKey),
            String(rec.status ?? rec.verified ?? ""),
            String(rec.performedBy ?? rec.assignedByName ?? rec.reviewedByName ?? rec.authorName ?? ""),
            String(rec.performedByRole ?? rec.reviewedByRole ?? ""),
            "RECORD",
            "",
            "",
            JSON.stringify(rec),
          ]);
        }
      } else if (subVal && typeof subVal === "object") {
        rows.push([
          catKey,
          subKey,
          pkg.metadata.userId,
          pkg.metadata.exportedAt,
          subKey,
          "CURRENT",
          pkg.metadata.userName,
          "",
          "SNAPSHOT",
          "",
          "",
          JSON.stringify(subVal),
        ]);
      }
    }
  }

  return arrayToCsvSection(
    [
      "Module",
      "RecordType",
      "RecordID",
      "DateOrTimestamp",
      "Summary",
      "StatusOrActionType",
      "ActorName",
      "ActorRole",
      "ActorCategory",
      "PreviousValue",
      "NewValue",
      "DetailsJSON",
    ],
    rows
  );
}

function renderRecordsTable(title: string, items: Array<Record<string, unknown>>): string {
  if (!items || items.length === 0) {
    return `<div class="subcard"><h4>${escapeHtml(title)} (0)</h4><p class="empty">No records recorded in this selection.</p></div>`;
  }
  const cols = Array.from(
    items.reduce((set, row) => {
      for (const key of Object.keys(row)) set.add(key);
      return set;
    }, new Set<string>())
  ).slice(0, 12);

  return `
    <div class="subcard">
      <h4>${escapeHtml(title)} (${items.length})</h4>
      <div class="table-wrap">
        <table>
          <thead><tr>${cols.map((c) => `<th>${escapeHtml(c)}</th>`).join("")}</tr></thead>
          <tbody>
            ${items
              .map(
                (row) =>
                  `<tr>${cols
                    .map((c) => {
                      const val = row[c];
                      const text = val === null || val === undefined ? "—" : typeof val === "object" ? JSON.stringify(val) : String(val);
                      return `<td>${escapeHtml(text)}</td>`;
                    })
                    .join("")}</tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function buildHtmlReport(pkg: ExportPackage): string {
  const sectionsHtml = Object.entries(pkg.categories)
    .map(([key, data]) => {
      if (!data) return "";
      const blocks: string[] = [];
      for (const [subKey, val] of Object.entries(data)) {
        if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
          blocks.push(`<p class="kv"><strong>${escapeHtml(subKey)}:</strong> ${escapeHtml(String(val))}</p>`);
        } else if (Array.isArray(val)) {
          blocks.push(renderRecordsTable(subKey, val as Array<Record<string, unknown>>));
        } else if (val && typeof val === "object") {
          const entries = Object.entries(val as Record<string, unknown>);
          blocks.push(`
            <div class="subcard">
              <h4>${escapeHtml(subKey)}</h4>
              <dl class="kv-grid">
                ${entries
                  .map(
                    ([k, v]) =>
                      `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(
                        v === null || v === undefined ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v)
                      )}</dd></div>`
                  )
                  .join("")}
              </dl>
            </div>
          `);
        }
      }
      return `<section id="cat-${escapeHtml(key)}" class="card"><h2>${escapeHtml(key.toUpperCase())}</h2>${blocks.join("")}</section>`;
    })
    .join("");

  const timelineHtml = renderRecordsTable(
    "Unified Chronological Activity & Change Timeline",
    pkg.unifiedTimeline as unknown as Array<Record<string, unknown>>
  );

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>DesignSeries Data Export — ${escapeHtml(pkg.metadata.userName)}</title>
  <style>
    :root { --bg:#f8fafd; --card:#fff; --line:#dadce0; --soft:#edf2fa; --text:#1f1f1f; --muted:#444746; --blue:#1a73e8; }
    * { box-sizing: border-box; }
    body { margin:0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background:var(--bg); color:var(--text); line-height:1.5; padding:24px; }
    .container { max-width:1160px; margin:0 auto; }
    .hero { background:var(--card); border:1px solid var(--line); border-top:4px solid var(--blue); border-radius:16px; padding:24px; margin-bottom:20px; }
    h1 { margin:0 0 6px; font-size:22px; }
    h2 { margin:0 0 14px; font-size:15px; letter-spacing:0.06em; color:var(--blue); border-bottom:1px solid var(--soft); padding-bottom:8px; }
    h4 { margin:0 0 8px; font-size:13.5px; color:var(--text); }
    .meta { color:var(--muted); font-size:13px; margin:4px 0; }
    .nav { display:flex; flex-wrap:wrap; gap:8px; margin-top:14px; }
    .nav a { text-decoration:none; background:var(--soft); color:var(--blue); padding:6px 12px; border-radius:999px; font-size:12px; font-weight:600; }
    .card { background:var(--card); border:1px solid var(--line); border-radius:16px; padding:20px; margin-bottom:18px; }
    .subcard { margin-top:14px; }
    .kv { font-size:13px; color:var(--muted); margin:6px 0; }
    .kv-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(240px, 1fr)); gap:10px; margin:0; }
    .kv-grid div { background:var(--bg); border:1px solid var(--soft); border-radius:10px; padding:10px 12px; }
    .kv-grid dt { font-size:10.5px; text-transform:uppercase; letter-spacing:0.06em; color:var(--muted); font-weight:700; }
    .kv-grid dd { margin:4px 0 0; font-size:13px; word-break:break-word; font-weight:500; }
    .table-wrap { overflow-x:auto; border:1px solid var(--line); border-radius:10px; }
    table { width:100%; border-collapse:collapse; font-size:12px; text-align:left; }
    th { background:var(--soft); padding:8px 10px; font-weight:700; white-space:nowrap; border-bottom:1px solid var(--line); }
    td { padding:8px 10px; border-bottom:1px solid var(--soft); vertical-align:top; max-width:340px; word-break:break-word; white-space:pre-wrap; }
    .empty { font-size:12.5px; color:var(--muted); font-style:italic; }
    .notice { background:#fef7e0; border:1px solid #f9ab00; border-radius:12px; padding:14px 16px; font-size:12.5px; margin-bottom:18px; }
    ul { margin:6px 0 0 18px; padding:0; }
  </style>
</head>
<body>
  <div class="container">
    <div class="hero">
      <h1>Download Your Information — Complete Account Archive</h1>
      <p class="meta"><strong>${escapeHtml(pkg.metadata.userName)}</strong> (${escapeHtml(pkg.metadata.userRollNo)}) · ${escapeHtml(pkg.metadata.userEmail)}</p>
      <p class="meta">Generated: ${escapeHtml(pkg.metadata.exportedAt)} · Scope: ${escapeHtml(pkg.metadata.dateFrom || "All time")} to ${escapeHtml(pkg.metadata.dateTo || "Present")} · Total records: ${pkg.metadata.totalRecords}</p>
      <div class="nav">
        ${Object.keys(pkg.categories).map((k) => `<a href="#cat-${escapeHtml(k)}">${escapeHtml(k)}</a>`).join("")}
        <a href="#timeline">Activity Timeline (${pkg.unifiedTimeline.length})</a>
      </div>
    </div>

    <div class="notice">
      <strong>Security &amp; Historical Transparency:</strong> ${escapeHtml(pkg.metadata.securityGuarantee)}
      <ul>
        ${pkg.metadata.historicalLimitations.map((n) => `<li>${escapeHtml(n)}</li>`).join("")}
      </ul>
    </div>

    ${sectionsHtml}

    <section id="timeline" class="card">
      <h2>CHRONOLOGICAL ACTIVITY &amp; CHANGE LOG</h2>
      ${timelineHtml}
    </section>
  </div>
</body>
</html>`;
}

function buildZipEntries(pkg: ExportPackage): ZipEntryInput[] {
  const entries: ZipEntryInput[] = [];
  const pushJson = (path: string, data: unknown) => {
    entries.push({ name: path, content: JSON.stringify(data, null, 2) });
  };
  const pushCsv = (path: string, headers: string[], rows: Array<Array<unknown>>) => {
    entries.push({ name: path, content: arrayToCsvSection(headers, rows) });
  };

  entries.push({ name: "README.txt", content: buildReadmeText(pkg) });
  pushJson("summary/overview.json", { metadata: pkg.metadata, summaryCounts: pkg.summaryCounts });
  entries.push({ name: "summary/report.html", content: buildHtmlReport(pkg) });
  pushCsv(
    "summary/complete_activity_timeline.csv",
    ["Timestamp", "Module", "CategoryKey", "Action", "ActionType", "Entity", "RecordId", "ActorName", "ActorRole", "ActorCategory", "PreviousValue", "NewValue", "Summary", "Remarks"],
    pkg.unifiedTimeline.map((e) => [
      e.timestamp, e.module, e.categoryKey, e.action, e.actionType, e.entity, e.recordId,
      e.actorName, e.actorRole, e.actorCategory, e.previousValue, e.newValue, e.summary, e.remarks,
    ])
  );

  const cats = pkg.categories;

  if (cats.profile) {
    const p = cats.profile as { currentProfile: Record<string, unknown>; changeHistory: Array<Record<string, unknown>> };
    pushJson("01_profile_and_security/profile.json", p.currentProfile);
    pushCsv(
      "01_profile_and_security/profile_changes.csv",
      ["AuditID", "Timestamp", "Action", "ActionType", "PerformedBy", "Role", "ActorType", "ChangedFields", "PreviousValues", "NewValues", "HistoricalNote"],
      p.changeHistory.map((c) => [c.auditId, c.timestamp, c.action, c.actionType, c.performedBy, c.performedByRole, c.actorType, c.changedFields, c.previousValues, c.newValues, c.historicalNote])
    );
  }

  if (cats.security) {
    const s = cats.security as { accountSummary: Record<string, unknown>; passwordAndSecurityEvents: Array<Record<string, unknown>> };
    pushJson("01_profile_and_security/account_security.json", s.accountSummary);
    pushCsv(
      "01_profile_and_security/password_and_security_events.csv",
      ["EventID", "Timestamp", "EventType", "InitiatedBy", "ActorName", "ActorRole", "Device"],
      s.passwordAndSecurityEvents.map((e) => [e.eventId, e.timestamp, e.eventType, e.initiatedBy, e.actorName, e.actorRole, e.device])
    );
  }

  if (cats.attendance) {
    const a = cats.attendance as {
      attendanceRecords: Array<Record<string, unknown>>;
      extensionRequests: Array<Record<string, unknown>>;
      changeHistory: Array<Record<string, unknown>>;
    };
    pushJson("02_attendance_and_otp/attendance_full.json", a);
    pushCsv(
      "02_attendance_and_otp/attendance_records.csv",
      ["ID", "Date", "Hour", "Status", "Source", "Reason", "MarkedBy", "MarkedByRole", "CreatedAt"],
      a.attendanceRecords.map((r) => [r.id, r.date, r.hour, r.status, r.source, r.reason, r.markedByName, r.markedByRole, r.createdAt])
    );
    pushCsv(
      "02_attendance_and_otp/extension_requests.csv",
      ["ID", "Date", "Reason", "Status", "Remark", "Reviewer", "ReviewerRole", "ReviewedAt", "CreatedAt"],
      a.extensionRequests.map((r) => [r.id, r.date, r.reason, r.status, r.remark, r.reviewerName, r.reviewerRole, r.reviewedAt, r.createdAt])
    );
    pushCsv(
      "02_attendance_and_otp/attendance_change_history.csv",
      ["AuditID", "Timestamp", "Action", "ActionType", "RecordRef", "PerformedBy", "Role", "ActorType", "Details"],
      a.changeHistory.map((h) => [h.auditId, h.timestamp, h.action, h.actionType, h.recordRef, h.performedBy, h.performedByRole, h.actorType, h.details])
    );
  }

  if (cats.worklogs) {
    const w = cats.worklogs as { worklogs: Array<Record<string, unknown>>; changeHistory: Array<Record<string, unknown>> };
    pushJson("03_worklogs/worklogs_full.json", w);
    pushCsv(
      "03_worklogs/worklogs.csv",
      ["ID", "Date", "Slot1", "Slot2", "Slot3", "Slot4", "Extra", "LinkedTask", "Status", "MentorRemark", "ReviewedBy", "ReviewerRole", "ReviewedAt", "CreatedAt", "UpdatedAt"],
      w.worklogs.map((r) => [r.id, r.date, r.slot1, r.slot2, r.slot3, r.slot4, r.slot5Extra, r.linkedTaskTitle, r.status, r.mentorRemark, r.reviewedByName, r.reviewedByRole, r.reviewedAt, r.createdAt, r.updatedAt])
    );
    pushCsv(
      "03_worklogs/worklog_history.csv",
      ["AuditID", "Timestamp", "Action", "ActionType", "WorklogID", "PerformedBy", "Role", "ActorType", "Details"],
      w.changeHistory.map((h) => [h.auditId, h.timestamp, h.action, h.actionType, h.worklogId, h.performedBy, h.performedByRole, h.actorType, h.details])
    );
  }

  if (cats.tasks) {
    const t = cats.tasks as { assignedTasks: Array<Record<string, unknown>>; changeHistory: Array<Record<string, unknown>> };
    pushJson("04_tasks/tasks_full.json", t);
    pushCsv(
      "04_tasks/assigned_tasks.csv",
      ["ID", "Title", "Description", "Priority", "Status", "AssignedDate", "DueDate", "CompletedAt", "Points", "AssignedBy", "AssignerRole", "UpdatedAt"],
      t.assignedTasks.map((r) => [r.id, r.title, r.description, r.priority, r.status, r.assignedDate, r.dueDate, r.completedAt, r.points, r.assignedByName, r.assignedByRole, r.updatedAt])
    );
    pushCsv(
      "04_tasks/task_history.csv",
      ["AuditID", "Timestamp", "Action", "ActionType", "TaskID", "PerformedBy", "Role", "ActorType", "Details"],
      t.changeHistory.map((h) => [h.auditId, h.timestamp, h.action, h.actionType, h.taskId, h.performedBy, h.performedByRole, h.actorType, h.details])
    );
  }

  if (cats.rewards) {
    const r = cats.rewards as {
      rewardTransactions: Array<Record<string, unknown>>;
      rewardEntries: Array<Record<string, unknown>>;
    };
    pushJson("05_rewards_and_leaderboard/rewards_and_leaderboard.json", r);
    pushCsv(
      "05_rewards_and_leaderboard/reward_transactions.csv",
      ["ID", "Timestamp", "RuleCode", "Category", "Type", "Points", "PreviousBalance", "NewBalance", "Module", "EntityID", "Reason", "IsManual", "AwardedBy", "Role"],
      r.rewardTransactions.map((tx) => [tx.id, tx.createdAt, tx.ruleCode, tx.category, tx.type, tx.points, tx.previousBalance, tx.newBalance, tx.relatedModule, tx.relatedEntityId, tx.reason, tx.isManual, tx.awardedByName, tx.awardedByRole])
    );
    pushCsv(
      "05_rewards_and_leaderboard/reward_entries.csv",
      ["ID", "Timestamp", "Points", "Reason", "Source"],
      r.rewardEntries.map((e) => [e.id, e.createdAt, e.points, e.reason, e.source])
    );
  }

  if (cats.leaves) {
    const l = cats.leaves as { leaveApplications: Array<Record<string, unknown>>; changeHistory: Array<Record<string, unknown>> };
    pushJson("06_leaves/leaves_full.json", l);
    pushCsv(
      "06_leaves/leave_applications.csv",
      ["ID", "LeaveType", "FromDate", "ToDate", "Duration", "GateOut", "GateIn", "Reason", "Remarks", "Status", "SubmittedBy", "ReviewedBy", "ReviewerRole", "ReviewerRemark", "ReviewedAt", "CreatedAt", "UpdatedAt"],
      l.leaveApplications.map((r) => [r.id, r.leaveType, r.fromDate, r.toDate, r.duration, r.gateOut, r.gateIn, r.reason, r.remarks, r.status, r.submittedBy, r.reviewedByName, r.reviewedByRole, r.reviewerRemark, r.reviewedAt, r.createdAt, r.updatedAt])
    );
    pushCsv(
      "06_leaves/leave_history.csv",
      ["AuditID", "Timestamp", "Action", "ActionType", "LeaveID", "PerformedBy", "Role", "ActorType", "Details"],
      l.changeHistory.map((h) => [h.auditId, h.timestamp, h.action, h.actionType, h.leaveRequestId, h.performedBy, h.performedByRole, h.actorType, h.details])
    );
  }

  if (cats.passes) {
    const p = cats.passes as { activityPasses: Array<Record<string, unknown>>; changeHistory: Array<Record<string, unknown>> };
    pushJson("07_activity_passes/passes_full.json", p);
    pushCsv(
      "07_activity_passes/activity_passes.csv",
      ["ID", "PassCode", "Category", "Date", "FromTime", "ToTime", "Destination", "Reason", "Status", "Remark", "ReviewedBy", "ReviewerRole", "ReviewedAt", "CreatedAt", "UpdatedAt"],
      p.activityPasses.map((r) => [r.id, r.passCode, r.category, r.date, r.fromTime, r.toTime, r.destination, r.reason, r.status, r.remark, r.reviewedByName, r.reviewedByRole, r.reviewedAt, r.createdAt, r.updatedAt])
    );
    pushCsv(
      "07_activity_passes/activity_pass_history.csv",
      ["AuditID", "Timestamp", "Action", "ActionType", "PassID", "PerformedBy", "Role", "ActorType", "Details"],
      p.changeHistory.map((h) => [h.auditId, h.timestamp, h.action, h.actionType, h.activityPassId, h.performedBy, h.performedByRole, h.actorType, h.details])
    );
  }

  if (cats.announcements) {
    const a = cats.announcements as { announcements: Array<Record<string, unknown>> };
    pushJson("08_announcements/announcements.json", a);
    pushCsv(
      "08_announcements/announcements_received.csv",
      ["ID", "Title", "Body", "Category", "Audience", "AudienceValue", "Pinned", "Link", "Author", "PublishedAt", "Read", "ReadAt"],
      a.announcements.map((r) => [r.id, r.title, r.body, r.category, r.audience, r.audienceValue, r.pinned, r.link, r.authorName, r.publishedAt, r.read, r.readAt])
    );
  }

  if (cats.notes) {
    const n = cats.notes as { notes: Array<Record<string, unknown>>; changeHistory: Array<Record<string, unknown>> };
    pushJson("09_notes/notes_full.json", n);
    pushCsv(
      "09_notes/notes.csv",
      ["ID", "Title", "Body", "Color", "Pinned", "CreatedAt", "UpdatedAt"],
      n.notes.map((r) => [r.id, r.title, r.body, r.color, r.pinned, r.createdAt, r.updatedAt])
    );
    pushCsv(
      "09_notes/notes_history.csv",
      ["AuditID", "Timestamp", "Action", "NoteID", "Details"],
      n.changeHistory.map((h) => [h.auditId, h.timestamp, h.action, h.noteId, h.details])
    );
  }

  if (cats.support) {
    const s = cats.support as { tickets: Array<Record<string, unknown>> };
    pushJson("10_help_and_support/support_tickets_full.json", s);
    pushCsv(
      "10_help_and_support/support_tickets.csv",
      ["ID", "TicketNumber", "Subject", "Description", "Category", "Module", "Priority", "Status", "AssignedTo", "FirstResponseAt", "ResolvedAt", "ClosedAt", "Rating", "Feedback", "CreatedAt", "UpdatedAt"],
      s.tickets.map((t) => [t.id, t.ticketNumber, t.subject, t.description, t.category, t.module, t.priority, t.status, t.assignedToName, t.firstResponseAt, t.resolvedAt, t.closedAt, t.rating, t.feedback, t.createdAt, t.updatedAt])
    );
    const messages = s.tickets.flatMap((t) =>
      ((t.messages as Array<Record<string, unknown>>) || []).map((m) => [t.ticketNumber, m.id, m.senderName, m.senderRole, m.message, m.createdAt])
    );
    pushCsv("10_help_and_support/ticket_messages.csv", ["TicketNumber", "MessageID", "Sender", "Role", "Message", "CreatedAt"], messages);
  }

  if (cats.sessions) {
    const s = cats.sessions as {
      authenticationAndExportEvents: Array<Record<string, unknown>>;
      sectionViewTimestamps: Array<Record<string, unknown>>;
    };
    pushJson("11_login_and_device_activity/sessions_and_activity.json", s);
    pushCsv(
      "11_login_and_device_activity/login_logout_device_events.csv",
      ["AuditID", "Timestamp", "Event", "LoginMethod", "Reason", "DeviceType", "Browser", "OS", "UserAgent"],
      s.authenticationAndExportEvents.map((e) => [e.auditId, e.timestamp, e.event, e.loginMethod, e.reason, e.deviceType, e.browser, e.os, e.userAgent])
    );
    pushCsv(
      "11_login_and_device_activity/section_views.csv",
      ["Section", "LastViewedAt"],
      s.sectionViewTimestamps.map((v) => [v.section, v.lastViewedAt])
    );
  }

  if (cats.other) {
    const o = cats.other as {
      linkedinPosts: Array<Record<string, unknown>>;
      exportHistory: Array<Record<string, unknown>>;
    };
    pushJson("12_other_portal_data/other_portal_data.json", o);
    pushCsv(
      "12_other_portal_data/linkedin_posts.csv",
      ["ID", "PostedOn", "URL", "Caption", "Reactions", "Comments", "Verified", "CreatedAt"],
      o.linkedinPosts.map((p) => [p.id, p.postedOn, p.url, p.caption, p.reactions, p.comments, p.verified, p.createdAt])
    );
    pushCsv(
      "12_other_portal_data/export_requests.csv",
      ["ID", "Format", "Status", "RecordCount", "EstimatedBytes", "Downloads", "CreatedAt", "CompletedAt", "ExpiresAt"],
      o.exportHistory.map((e) => [e.id, e.format, e.status, e.recordCount, e.estimatedBytes, e.downloadCount, e.createdAt, e.completedAt, e.expiresAt])
    );
  }

  return entries;
}

export function serializeExportPackage(
  pkg: ExportPackage,
  format: ExportFormat
): { buffer: Buffer; contentType: string; extension: string } {
  if (format === "JSON") {
    return {
      buffer: Buffer.from(JSON.stringify(pkg, null, 2), "utf8"),
      contentType: "application/json; charset=utf-8",
      extension: "json",
    };
  }
  if (format === "CSV") {
    return {
      buffer: Buffer.from(buildUnifiedCsv(pkg), "utf8"),
      contentType: "text/csv; charset=utf-8",
      extension: "csv",
    };
  }
  if (format === "HTML") {
    return {
      buffer: Buffer.from(buildHtmlReport(pkg), "utf8"),
      contentType: "text/html; charset=utf-8",
      extension: "html",
    };
  }

  // ZIP
  const entries = buildZipEntries(pkg);
  return {
    buffer: createZipArchive(entries),
    contentType: "application/zip",
    extension: "zip",
  };
}
