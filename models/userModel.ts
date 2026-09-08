import mongoose, { Document, Model, Schema } from "mongoose";


const emailRegexPattern: RegExp = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Country code is fixed to India (+91, not user-editable) followed by
// exactly 10 digits -- numbers only, no spaces/dashes/other characters.
export const phoneRegexPattern: RegExp = /^\+91[0-9]{10}$/;

// learner  -> a student consuming courses (default for every new sign-up)
// educator -> a trainer who can create/manage their own courses
// admin    -> full control over the platform (users, roles, all courses)
export const USER_ROLES = ["learner", "educator", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

// One watched lesson, most-recent-first. Learner-only: tracks the last few
// videos a student pressed play on, for the "recently watched" list on
// their profile. Updated dynamically every time they open a lesson --
// see updateRecentlyWatched in userController.ts.
export interface IRecentlyWatched {
  courseId: string;
  contentId: string;
  courseName: string;
  lessonTitle: string;
  thumbnail?: string;
  watchedAt: Date;
}

export const RECENTLY_WATCHED_LIMIT = 3;

// Every distinct lesson ever opened, deduped by (courseId, contentId).
// Unlike recentlyWatched (capped at 3, ordering-focused), this never
// shrinks -- it's the ledger updateRecentlyWatched uses to work out
// whether a course has been fully watched. Not surfaced directly on the
// profile UI; completedCourses is the derived, display-facing value.
export interface IWatchedLesson {
  courseId: string;
  contentId: string;
}

// A learner-created "list" for organising their enrolled courses --
// Udemy-style ("In Progress", "Watch Next", "Work Skills", ...). It's a
// pure organisational overlay: a course can sit in any number of lists or
// none, and adding/removing it from a list never touches enrolment.
// courseIds holds the enrolled course _ids assigned to this list.
export interface ICourseList {
  _id: string;
  name: string;
  courseIds: string[];
  createdAt: Date;
}

export const COURSE_LIST_LIMIT = 30;
export const COURSE_LIST_NAME_MAX = 60;

// Cap on how many courses a single user can bookmark to their wishlist.
export const WISHLIST_LIMIT = 100;

export interface IUser extends Document {
  _id: string;
  clerkId?: string;
  name: string;
  email: string;
  avatar: {
    public_id: string;
    url: string;
  };
  role: UserRole;
  isVerified: boolean;
  bio: string;
  skills: string[];
  phoneNumber?: string;
  recentlyWatched: IRecentlyWatched[];
  watchedLessons: IWatchedLesson[];
  // Course IDs where every lesson in that course has been opened at least
  // once. The "Completed" and "Certificates" stats on the profile are both
  // driven by this -- there's no separate certificate-issuance system, so
  // a certificate is earned exactly when a course is completed.
  completedCourses: string[];
  courses: Array<{ courseId: string }>;
  // Learner-only. Custom course groupings, newest-first is not enforced --
  // the UI sorts as it likes.
  courseLists: ICourseList[];
  // Bookmarked course IDs, saved for later -- independent of enrollment.
  // Any signed-in user can wishlist a course; toggled via toggleWishlist.
  wishlist: string[];
  // Learner-only. Enrolled course IDs hidden from "All Courses" without
  // un-enrolling -- they show up in the "Archived" tab instead. Toggled
  // via toggleArchiveCourse; only a currently-enrolled course can be
  // archived (see isEnrolledInCourse in userController.ts).
  archivedCourses: string[];
}

const recentlyWatchedSchema = new Schema<IRecentlyWatched>(
  {
    courseId: { type: String, required: true },
    contentId: { type: String, required: true },
    courseName: { type: String, required: true },
    lessonTitle: { type: String, required: true },
    thumbnail: { type: String },
    watchedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const watchedLessonSchema = new Schema<IWatchedLesson>(
  {
    courseId: { type: String, required: true },
    contentId: { type: String, required: true },
  },
  { _id: false }
);

// Each list keeps its own _id (used to rename / delete / assign courses)
// and a createdAt; it never needs an updatedAt.
const courseListSchema = new Schema<ICourseList>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: [COURSE_LIST_NAME_MAX, `List name cannot exceed ${COURSE_LIST_NAME_MAX} characters`],
    },
    courseIds: { type: [String], default: [] },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

const userSchema: Schema<IUser> = new mongoose.Schema(
  {
    // Links this record to the Clerk user that owns it. Absent for any
    // legacy accounts created before the Clerk migration.
    clerkId: {
      type: String,
      unique: true,
      sparse: true,
    },
    name: {
      type: String,
      required: [true, "Please enter your email"],
    },
    email: {
      type: String,
      required: [true, "Please enter your email"],
      validate: {
        validator: function (value: string) {
          return emailRegexPattern.test(value);
        },
        message: "please enter a vaid email",
      },
      unique: true,
    },
    avatar: {
      public_id: String,
      url: String,
    },
    role: {
      type: String,
      enum: {
        values: USER_ROLES,
        message: "role must be one of: learner, educator, admin",
      },
      default: "learner",
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    // Short "about me" blurb, editable from the profile page.
    bio: {
      type: String,
      default: "",
      maxlength: [300, "Bio cannot exceed 300 characters"],
    },
    // Free-form list of skills/topics the user tags themselves with,
    // shown on their profile overview card.
    skills: {
      type: [String],
      default: [],
    },
    // Optional -- editable from the profile page, not required at signup.
    phoneNumber: {
      type: String,
      required: false,
      validate: {
        validator: function (value: string) {
          // Only validate when a value is actually set -- it's optional.
          return !value || phoneRegexPattern.test(value);
        },
        message: "phone number must be +91 followed by exactly 10 digits",
      },
    },
    // Learner-only. Most-recent-first, capped at RECENTLY_WATCHED_LIMIT by
    // updateRecentlyWatched -- never grows unbounded.
    recentlyWatched: {
      type: [recentlyWatchedSchema],
      default: [],
    },
    // Ledger of every distinct lesson watched -- uncapped, used only to
    // compute completedCourses. Never rendered directly.
    watchedLessons: {
      type: [watchedLessonSchema],
      default: [],
    },
    // Real "Enrolled / Completed / Certificates" stats on the profile read
    // straight from courses.length / this / this.
    completedCourses: {
      type: [String],
      default: [],
    },
    courses: [
      {
        courseId: String,
      },
    ],
    // Learner-only custom course groupings (Udemy-style "My Lists").
    courseLists: {
      type: [courseListSchema],
      default: [],
    },
    // Bookmarked course IDs, saved for later -- independent of enrollment.
    wishlist: {
      type: [String],
      default: [],
    },
    // Learner-only. Enrolled courses hidden from "All Courses" without
    // un-enrolling -- shown in the "Archived" tab instead.
    archivedCourses: {
      type: [String],
      default: [],
    },
  },
  { timestamps: true }
);

const userModel: Model<IUser> = mongoose.model("User", userSchema);
export default userModel;
