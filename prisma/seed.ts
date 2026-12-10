import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  console.log("🌱 Initializing clean production database on Neon...");

  const superAdminPasswordHash = await bcrypt.hash("20354", 10);
  const adminPasswordHash = await bcrypt.hash("ADMIN01", 10);

  // 1. Super Admin Account
  const superAdminEmail = "do20354@bitsathy.ac.in";
  await prisma.user.upsert({
    where: { email: superAdminEmail },
    update: {
      name: "Super Admin",
      rollNo: "20354",
      department: "Administration",
      year: "Staff",
      mobile: "9876543210",
      domain: "Administration",
      mentorName: "Director",
      role: "SUPER_ADMIN",
      systemStatus: "ACTIVE",
      passwordHash: superAdminPasswordHash,
      mustChangePassword: false,
      permUserManagement: true,
      permScanStudentQr: true,
      permMentorTasks: true,
      permLinkedinTracker: true,
      permWorklogs: true,
      permNotifications: true,
      permAttendanceLogs: true,
      permExtensionRequest: true,
      permAdminDatabase: true,
      permActivityApproval: true,
    },
    create: {
      id: superAdminEmail,
      email: superAdminEmail,
      name: "Super Admin",
      rollNo: "20354",
      department: "Administration",
      year: "Staff",
      mobile: "9876543210",
      domain: "Administration",
      mentorName: "Director",
      role: "SUPER_ADMIN",
      systemStatus: "ACTIVE",
      passwordHash: superAdminPasswordHash,
      mustChangePassword: false,
      permUserManagement: true,
      permScanStudentQr: true,
      permMentorTasks: true,
      permLinkedinTracker: true,
      permWorklogs: true,
      permNotifications: true,
      permAttendanceLogs: true,
      permExtensionRequest: true,
      permAdminDatabase: true,
      permActivityApproval: true,
    },
  });

  // 2. Admin Account
  const adminEmail = "admin@bitsathy.ac.in";
  await prisma.user.upsert({
    where: { email: adminEmail },
    update: {
      name: "Portal Admin",
      rollNo: "ADMIN01",
      department: "DesignSeries Administration",
      year: "Staff",
      mobile: "9876543211",
      domain: "Administration",
      mentorName: "Director",
      role: "ADMIN",
      systemStatus: "ACTIVE",
      passwordHash: adminPasswordHash,
      mustChangePassword: false,
      permUserManagement: true,
      permScanStudentQr: true,
      permMentorTasks: true,
      permLinkedinTracker: true,
      permWorklogs: true,
      permNotifications: true,
      permAttendanceLogs: true,
      permExtensionRequest: true,
      permAdminDatabase: true,
      permActivityApproval: true,
    },
    create: {
      id: adminEmail,
      email: adminEmail,
      name: "Portal Admin",
      rollNo: "ADMIN01",
      department: "DesignSeries Administration",
      year: "Staff",
      mobile: "9876543211",
      domain: "Administration",
      mentorName: "Director",
      role: "ADMIN",
      systemStatus: "ACTIVE",
      passwordHash: adminPasswordHash,
      mustChangePassword: false,
      permUserManagement: true,
      permScanStudentQr: true,
      permMentorTasks: true,
      permLinkedinTracker: true,
      permWorklogs: true,
      permNotifications: true,
      permAttendanceLogs: true,
      permExtensionRequest: true,
      permAdminDatabase: true,
      permActivityApproval: true,
    },
  });

  console.log("✅ Clean seed complete. Admin accounts configured:");
  console.log("   • Super Admin: do20354@bitsathy.ac.in (Initial password: reg no 20354)");
  console.log("   • Admin:       admin@bitsathy.ac.in   (Initial password: reg no ADMIN01)");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
