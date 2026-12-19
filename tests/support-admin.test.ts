import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

function read(relPath: string): string {
  return fs.readFileSync(path.join(root, relPath), "utf8");
}

test("AdminTicketDrawer removes Private Internal Note and Insert Template options", () => {
  const drawer = read("src/app/(portal)/console/support/AdminTicketDrawer.tsx");
  assert.equal(drawer.includes("Private Internal Note"), false);
  assert.equal(drawer.includes("Insert Template"), false);
  assert.equal(drawer.includes("CANNED_RESPONSES"), false);
  assert.equal(drawer.includes("setIsInternalNote"), false);
});

test("AdminTicketDrawer supports editing staff messages and deleting tickets", () => {
  const drawer = read("src/app/(portal)/console/support/AdminTicketDrawer.tsx");
  assert.equal(drawer.includes("handleSaveEditMessage"), true);
  assert.equal(drawer.includes("method: \"PATCH\""), true);
  assert.equal(drawer.includes("handleDeleteTicket"), true);
  assert.equal(drawer.includes("method: \"DELETE\""), true);
  assert.equal(drawer.includes("Delete Ticket"), true);
});

test("Support message PATCH endpoint edits silently without edited flag or push", () => {
  const route = read("src/app/api/support/tickets/[id]/messages/route.ts");
  assert.equal(route.includes("export const PATCH = handler"), true);
  const patchSection = route.slice(route.indexOf("export const PATCH = handler"));
  assert.equal(patchSection.includes("Only staff messages can be edited"), true);
  assert.equal(patchSection.includes("data: { message: data.message }"), true);
  assert.equal(patchSection.includes("isEdited:"), false);
  assert.equal(patchSection.includes("editedAt:"), false);
  assert.equal(patchSection.includes("sendUserPush"), false);
});

test("Support ticket DELETE endpoint enforces staff authorization and deletes ticket", () => {
  const route = read("src/app/api/support/tickets/[id]/route.ts");
  assert.equal(route.includes("export const DELETE = handler"), true);
  const deleteSection = route.slice(route.indexOf("export const DELETE = handler"));
  assert.equal(deleteSection.includes("prisma.supportTicket.delete"), true);
  assert.equal(deleteSection.includes("Unauthorized"), true);
});

test("Student SupportClient never displays edited indicators", () => {
  const client = read("src/app/(portal)/support/SupportClient.tsx");
  assert.equal(client.includes("isEdited"), false);
  assert.equal(client.includes("editedAt"), false);
});
