// One-off seed: enrol a single learner into a single course the same way
// the real purchase flow does (createOrder in orderController.ts), so the
// data is consistent everywhere the app reads it:
//
//   1. push the course onto user.courses
//   2. create an Order document (userId + courseId + payment_info)
//   3. create a "New Order" Notification for that user
//   4. bump course.purchased
//
// Safe to run more than once (idempotent) -- if the learner is already
// enrolled it reports and makes no writes. Nothing here touches Stripe or
// sends email; payment_info is tagged as a manual seed.
//
// Usage (from server/):
//   npx ts-node scripts/seedEnrollment.ts
//   npx ts-node scripts/seedEnrollment.ts --email=learner@example.com --course="Next.js"
//   npx ts-node scripts/seedEnrollment.ts --courseId=6712ab...  --dry-run
//
// Flags:
//   --email=<learner email>   which learner. Optional when exactly one
//                             account has role "learner".
//   --courseId=<mongo id>     which course, by id.
//   --course=<text>           which course, by case-insensitive name match.
//   (give at most one of --courseId / --course; optional when exactly one
//    course exists.)
//   --dry-run                 report what would happen, write nothing.

import dotenv from "dotenv";
dotenv.config();

import mongoose from "mongoose";
import userModel from "../models/userModel";
import CourseModel from "../models/courseModel";
import OrderModel from "../models/orderModel";
import NotificationModel from "../models/notificationModel";

const DRY_RUN = process.argv.includes("--dry-run");

const getFlag = (name: string): string | undefined => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
};

// An enrolment entry's id, however push() stored it (as a bare ObjectId,
// as { _id }, or as { courseId }).
const entryId = (c: any): string => String(c?._id ?? c?.courseId ?? c ?? "");

const run = async () => {
  const dbUrl = process.env.DB_URL || "";
  if (!dbUrl) {
    console.error("DB_URL is not set (check your .env file). Aborting.");
    process.exit(1);
  }

  await mongoose.connect(dbUrl);
  console.log(`Connected to ${mongoose.connection.host}${DRY_RUN ? " (dry run)" : ""}`);

  // ── 1. Resolve the learner ──────────────────────────────────────────
  const email = getFlag("email");
  let learner;

  if (email) {
    learner = await userModel.findOne({ email: email.toLowerCase().trim() });
    if (!learner) {
      console.error(`No user found with email "${email}". Aborting.`);
      process.exit(1);
    }
    if (learner.role !== "learner") {
      console.error(
        `User ${learner.email} has role "${learner.role}", not "learner". Aborting.`
      );
      process.exit(1);
    }
  } else {
    const learners = await userModel.find({ role: "learner" }).select("_id name email");
    if (learners.length === 0) {
      console.error('No accounts with role "learner" exist. Aborting.');
      process.exit(1);
    }
    if (learners.length > 1) {
      console.error(
        `Found ${learners.length} learner accounts -- pass --email=<one of them>:\n` +
          learners.map((l) => `  - ${l.email} (${l.name})`).join("\n")
      );
      process.exit(1);
    }
    learner = await userModel.findById(learners[0]._id);
    console.log(`Learner: auto-selected the only learner account -> ${learner!.email}`);
  }

  const user = learner!;

  // ── 2. Resolve the course ───────────────────────────────────────────
  const courseId = getFlag("courseId");
  const courseText = getFlag("course");
  let course;

  if (courseId) {
    course = await CourseModel.findById(courseId);
    if (!course) {
      console.error(`No course found with id "${courseId}". Aborting.`);
      process.exit(1);
    }
  } else if (courseText) {
    const matches = await CourseModel.find({
      name: { $regex: courseText, $options: "i" },
    }).select("_id name price");
    if (matches.length === 0) {
      console.error(`No course name matches "${courseText}". Aborting.`);
      process.exit(1);
    }
    if (matches.length > 1) {
      console.error(
        `"${courseText}" matches ${matches.length} courses -- be more specific or use --courseId:\n` +
          matches.map((c) => `  - ${c.name} (${c._id})`).join("\n")
      );
      process.exit(1);
    }
    course = await CourseModel.findById(matches[0]._id);
  } else {
    const all = await CourseModel.find().select("_id name price");
    if (all.length === 0) {
      console.error("No courses exist. Aborting.");
      process.exit(1);
    }
    if (all.length > 1) {
      console.error(
        `Found ${all.length} courses -- pass --courseId=<id> or --course=<name>:\n` +
          all.map((c) => `  - ${c.name} (${c._id})`).join("\n")
      );
      process.exit(1);
    }
    course = await CourseModel.findById(all[0]._id);
    console.log(`Course: auto-selected the only course -> ${course!.name}`);
  }

  const targetCourse = course!;
  const targetCourseId = String(targetCourse._id);

  console.log(
    `\nPlan: enrol ${user.email} into "${targetCourse.name}" (${targetCourseId})`
  );

  // ── 3. Idempotency check ────────────────────────────────────────────
  const alreadyEnrolled = (user.courses || []).some(
    (c: any) => entryId(c) === targetCourseId
  );
  if (alreadyEnrolled) {
    console.log("\nAlready enrolled -- no changes made.");
    await mongoose.disconnect();
    process.exit(0);
  }

  if (DRY_RUN) {
    console.log("\n(dry run) Would:");
    console.log("  - push course onto user.courses");
    console.log("  - create Order document");
    console.log('  - create "New Order" Notification');
    console.log(
      `  - set course.purchased ${targetCourse.purchased ?? 0} -> ${(targetCourse.purchased ?? 0) + 1}`
    );
    await mongoose.disconnect();
    process.exit(0);
  }

  // ── 4. Enrol -- mirrors createOrder in orderController.ts ────────────
  (user.courses as any).push(targetCourse._id);
  await user.save();
  console.log("  ✓ user.courses updated");

  // Only create an Order if one doesn't already exist for this pair.
  const existingOrder = await OrderModel.findOne({
    userId: String(user._id),
    courseId: targetCourseId,
  });
  if (existingOrder) {
    console.log(`  • Order already existed (${existingOrder._id}) -- kept`);
  } else {
    const order = await OrderModel.create({
      courseId: targetCourseId,
      userId: String(user._id),
      payment_info: { method: "manual_seed", note: "seeded via scripts/seedEnrollment.ts" },
    });
    console.log(`  ✓ Order created (${order._id})`);
  }

  await NotificationModel.create({
    user: String(user._id),
    title: "New Order",
    message: `${user.name} have successfully purchased ${targetCourse.name}`,
  });
  console.log("  ✓ Notification created");

  targetCourse.purchased = (targetCourse.purchased ?? 0) + 1;
  await targetCourse.save();
  console.log(`  ✓ course.purchased -> ${targetCourse.purchased}`);

  await mongoose.disconnect();
  console.log("\nDone.");
  process.exit(0);
};

run().catch((error) => {
  console.error("Seed failed:", error);
  process.exit(1);
});
