/**
 * Fills a test database with made-up people and activity. Safe to run again.
 * Run with `npm run db:seed:test`, which refuses to touch the live database.
 *
 * TEST_PASSWORD sets the password for every sample account.
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const DEPARTMENTS = ["Computer Science", "Electronics", "Mechanical", "Artificial Intelligence"];
const YEARS = ["I", "II", "III", "IV"];
const STUDENTS = 12;
const DAYS = 5;

/** YYYY-MM-DD in IST, `offset` days from today. */
function day(offset: number): string {
  const date = new Date(Date.now() + offset * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(date);
}

async function main() {
  const password = process.env.TEST_PASSWORD;
  if (!password || password.length < 8) {
    throw new Error("Set TEST_PASSWORD (8 or more characters) for the sample accounts.");
  }
  const common = { passwordHash: await bcrypt.hash(password, 10), mustChangePassword: false };

  const admin = {
    ...common,
    id: "admin@example.test",
    email: "admin@example.test",
    name: "Test Admin",
    rollNo: "TESTADMIN",
    role: "SUPER_ADMIN",
  };
  const students = Array.from({ length: STUDENTS }, (_, i) => {
    const n = String(i + 1).padStart(2, "0");
    return {
      ...common,
      id: `student${n}@example.test`,
      email: `student${n}@example.test`,
      name: `Test Student ${n}`,
      rollNo: `TEST${n}`,
      department: DEPARTMENTS[i % DEPARTMENTS.length],
      year: YEARS[i % YEARS.length],
      mentorName: admin.name,
      role: "STUDENT",
    };
  });
  for (const user of [admin, ...students]) {
    await prisma.user.upsert({ where: { id: user.id }, update: user, create: user });
  }

  await prisma.worklog.createMany({
    skipDuplicates: true,
    data: students.flatMap((s) =>
      Array.from({ length: DAYS }, (_, d) => ({
        id: `test-worklog-${s.rollNo}-${day(-d)}`,
        userId: s.id,
        rollNo: s.rollNo,
        email: s.email,
        name: s.name,
        department: s.department,
        year: s.year,
        date: day(-d),
        s1: "Sample: sketched the login screen",
        s2: "Sample: built the form component",
        s3: "Sample: fixed review comments",
        s4: "Sample: wrote notes for tomorrow",
        status: d === 0 ? "SUBMITTED" : "REVIEWED",
      }))
    ),
  });

  const statuses = ["TODO", "IN_PROGRESS", "SUBMITTED", "DONE"];
  await prisma.task.createMany({
    skipDuplicates: true,
    data: students.map((s, i) => ({
      id: `test-task-${s.rollNo}`,
      title: `Sample task ${i + 1}`,
      description: "Made-up task for testing.",
      authorId: admin.id,
      assigneeId: s.id,
      status: statuses[i % statuses.length],
      dueDate: day(7),
      points: 5,
    })),
  });

  await prisma.linkedinPost.createMany({
    skipDuplicates: true,
    data: students.slice(0, 6).map((s, i) => ({
      id: `test-post-${s.rollNo}`,
      userId: s.id,
      url: `https://www.linkedin.com/posts/example-${i + 1}`,
      caption: "Sample post",
      postedOn: day(-i),
    })),
  });

  await prisma.notification.createMany({
    skipDuplicates: true,
    data: [
      {
        id: "test-notification",
        title: "This is the test site",
        body: "Everything here is made up. Change anything you like.",
        authorId: admin.id,
      },
    ],
  });

  console.log(`Sample data ready: 1 admin and ${students.length} students (…@example.test).`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
