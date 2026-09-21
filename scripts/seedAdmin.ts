import dotenv from "dotenv";
dotenv.config();

import mongoose from "mongoose";
import { clerkClient } from "@clerk/express";
import userModel from "../models/userModel";

const DRY_RUN = process.argv.includes("--dry-run");

const getFlag = (name: string): string | undefined => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : undefined;
};

const run = async () => {
  // CLI flags win when given; otherwise fall back to .env, so the admin's
  // real email/password never has to be typed into a shell command (and
  // therefore never ends up in shell history) -- just set SEED_ADMIN_EMAIL
  // / SEED_ADMIN_PASSWORD / SEED_ADMIN_NAME in server/.env and run with no
  // flags at all.
  const email = (getFlag("email") || process.env.SEED_ADMIN_EMAIL)?.toLowerCase().trim();
  const password = getFlag("password") || process.env.SEED_ADMIN_PASSWORD;
  const name = getFlag("name") || process.env.SEED_ADMIN_NAME;

  if (!email || !password) {
    console.error(
      'Usage: npx ts-node scripts/seedAdmin.ts --email=<email> --password=<password> [--name="Display Name"] [--dry-run]\n' +
        "   or: set SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD / SEED_ADMIN_NAME in server/.env and run with no flags."
    );
    process.exit(1);
  }

  if (password.length < 8) {
    console.error("Password must be at least 8 characters (Clerk's minimum). Aborting.");
    process.exit(1);
  }

  if (!process.env.CLERK_SECRET_KEY) {
    console.error("CLERK_SECRET_KEY is not set (check your .env file). Aborting.");
    process.exit(1);
  }

  const dbUrl = process.env.DB_URL || "";
  if (!dbUrl) {
    console.error("DB_URL is not set (check your .env file). Aborting.");
    process.exit(1);
  }

  await mongoose.connect(dbUrl);
  console.log(`Connected to ${mongoose.connection.host}${DRY_RUN ? " (dry run)" : ""}`);

  // ── 1. Resolve (or create) the Clerk account ────────────────────────
  const existingClerkUsers = await clerkClient.users.getUserList({ emailAddress: [email] });
  let clerkUser = existingClerkUsers.data[0];

  if (clerkUser) {
    console.log(`Clerk: reusing existing account for ${email} (${clerkUser.id})`);
  } else if (DRY_RUN) {
    console.log(`Clerk: (dry run) would create a new account for ${email}`);
  } else {
    clerkUser = await clerkClient.users.createUser({
      emailAddress: [email],
      password,
      firstName: name || email.split("@")[0],
    });
    console.log(`Clerk: created account for ${email} (${clerkUser.id})`);
  }

  const displayName = name || clerkUser?.fullName || email.split("@")[0];

  // ── 2. Resolve (or create) the Mongo user, promoted to admin ────────
  const existingMongoUser = clerkUser
    ? await userModel.findOne({ clerkId: clerkUser.id })
    : null;
  const existingByEmail = existingMongoUser ? null : await userModel.findOne({ email });

  const mongoUser = existingMongoUser || existingByEmail;

  if (mongoUser) {
    const changes: string[] = [];
    if (mongoUser.role !== "admin") changes.push(`role "${mongoUser.role}" -> "admin"`);
    if (clerkUser && mongoUser.clerkId !== clerkUser.id) changes.push("clerkId linked");

    if (changes.length === 0) {
      console.log(`Mongo: ${mongoUser.email} is already an admin -- no changes needed.`);
    } else {
      console.log(`Mongo: updating ${mongoUser.email} (${changes.join(", ")})`);
      if (!DRY_RUN) {
        mongoUser.role = "admin";
        if (clerkUser) mongoUser.clerkId = clerkUser.id;
        mongoUser.isVerified = true;
        await mongoUser.save();
      }
    }
  } else if (DRY_RUN) {
    console.log(`Mongo: (dry run) would create a new admin document for ${email}`);
  } else {
    const created = await userModel.create({
      clerkId: clerkUser!.id,
      name: displayName,
      email,
      avatar: clerkUser!.imageUrl ? { public_id: "", url: clerkUser!.imageUrl } : undefined,
      role: "admin",
      isVerified: true,
    });
    console.log(`Mongo: created admin document ${created._id} for ${email}`);
  }

  await mongoose.disconnect();
  console.log(
    DRY_RUN
      ? "\n(dry run) Done -- nothing was written."
      : `\nDone. Sign in at /sign-in with:\n  email:    ${email}\n  password: ${password}`
  );
  process.exit(0);
};

run().catch((error) => {
  console.error("Seed failed:", error);
  process.exit(1);
});
