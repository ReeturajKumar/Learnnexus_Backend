// One-off migration: bring existing data in line with the learner /
// educator / admin role model and the course `instructor` ownership field.
//
// Safe to run more than once (idempotent) -- it only touches documents that
// don't already match the new shape.
//
// Usage (from server/):
//   npx ts-node scripts/migrateRoles.ts
//   npx ts-node scripts/migrateRoles.ts --dry-run     (report only, no writes)

import dotenv from "dotenv";
dotenv.config();

import mongoose from "mongoose";
import userModel, { USER_ROLES } from "../models/userModel";
import CourseModel from "../models/courseModel";

const DRY_RUN = process.argv.includes("--dry-run");

const run = async () => {
  const dbUrl = process.env.DB_URL || "";
  if (!dbUrl) {
    console.error("DB_URL is not set (check your .env file). Aborting.");
    process.exit(1);
  }

  await mongoose.connect(dbUrl);
  console.log(`Connected to ${mongoose.connection.host}${DRY_RUN ? " (dry run)" : ""}`);

  // ── 1. Users: any role that isn't learner/educator/admin (the old
  //    default was "user", but this also sweeps up nulls/typos) becomes
  //    "learner" -- the new default for an ordinary student account.
  const legacyRoleFilter = { role: { $nin: USER_ROLES as unknown as string[] } };
  const legacyUsers = await userModel.find(legacyRoleFilter).select("_id email role");

  if (legacyUsers.length === 0) {
    console.log("Users: nothing to migrate, all roles already valid.");
  } else {
    const seenValues = [...new Set(legacyUsers.map((u) => String(u.role)))];
    console.log(
      `Users: ${legacyUsers.length} account(s) with legacy role value(s) [${seenValues.join(", ")}] -> "learner"`
    );
    if (!DRY_RUN) {
      const result = await userModel.updateMany(legacyRoleFilter, { $set: { role: "learner" } });
      console.log(`Users: updated ${result.modifiedCount} document(s).`);
    }
  }

  // ── 2. Courses: any course with no `instructor` predates the ownership
  //    field. There's no reliable "who made this" data to recover, so we
  //    assign them to the first admin account found -- an admin can
  //    reassign individual courses to their real educator afterwards via
  //    a normal edit. If no admin exists yet, these are left untouched
  //    (they already behave as admin-only, per canManageCourse).
  const orphanCourseFilter = { instructor: { $exists: false } };
  const orphanCourses = await CourseModel.find(orphanCourseFilter).select("_id name");

  if (orphanCourses.length === 0) {
    console.log("Courses: nothing to migrate, every course already has an instructor.");
  } else {
    const fallbackAdmin = await userModel.findOne({ role: "admin" }).select("_id email");
    if (!fallbackAdmin) {
      console.log(
        `Courses: ${orphanCourses.length} course(s) have no instructor and no admin account exists yet to assign them to -- skipped. They remain admin-only (unmanageable by educators) until you set one.`
      );
    } else {
      console.log(
        `Courses: ${orphanCourses.length} course(s) with no instructor -> assigning to admin ${fallbackAdmin.email} (${fallbackAdmin._id}). Reassign individual courses to their real educator afterwards if needed.`
      );
      if (!DRY_RUN) {
        const result = await CourseModel.updateMany(orphanCourseFilter, {
          $set: { instructor: fallbackAdmin._id },
        });
        console.log(`Courses: updated ${result.modifiedCount} document(s).`);
      }
    }
  }

  await mongoose.disconnect();
  console.log("Done.");
  process.exit(0);
};

run().catch((error) => {
  console.error("Migration failed:", error);
  process.exit(1);
});
