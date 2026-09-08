import { Request, Response, NextFunction } from "express";
import userModel, {
  RECENTLY_WATCHED_LIMIT,
  phoneRegexPattern,
  COURSE_LIST_LIMIT,
  COURSE_LIST_NAME_MAX,
  WISHLIST_LIMIT,
} from "../models/userModel";
import CourseModel from "../models/courseModel";
import ErroHandler from "../utils/ErrorHandler";
import { CatchAsyncError } from "../middelware/catchAsyncErrors";
import { getAllUsersService, getUserById, updateUserRoleService } from "../Services/userService";
import { emitToUser } from "../socketServer";
import * as storage from "../utils/storage";

//get user info
export const getUserInfo = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    const userId = req.user?._id;
    if (!userId) {
      return next(new ErroHandler("User not authenticated", 401));
    }
    try {
      await getUserById(userId, res);
    } catch (error: any) {
      return next(new ErroHandler(error.message, 400));
    }
  }
);


//update user info

interface IUpdateUserInfo {
  name?: string;
  email?: string;
  bio?: string;
  skills?: string[];
  phoneNumber?: string;
}

export const updateUserInfo = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    const { name, bio, skills, phoneNumber } = req.body as IUpdateUserInfo;
    const userId = req.user?._id as string;

    const user = await userModel.findById(userId);
    if (!user) {
      return next(new ErroHandler("User not found", 404));
    }

    if (name) {
      user.name = name;
    }

    if (bio !== undefined) {
      user.bio = bio.slice(0, 300);
    }

    if (skills !== undefined) {
      if (!Array.isArray(skills)) {
        return next(new ErroHandler("Skills must be an array of strings", 400));
      }
      user.skills = skills
        .map((skill) => String(skill).trim())
        .filter((skill) => skill.length > 0)
        .slice(0, 20);
    }

    // Optional field -- an empty string clears it, undefined leaves it
    // untouched. Country code is fixed to +91 (not user-editable); the
    // client only ever sends digits or "+91" + digits, but validate
    // defensively here too -- numbers only, exactly 10 digits, no letters
    // or other special characters, no other country code.
    if (phoneNumber !== undefined) {
      const trimmed = phoneNumber.trim();
      if (!trimmed) {
        user.phoneNumber = "";
      } else if (trimmed.startsWith("+") && !trimmed.startsWith("+91")) {
        return next(new ErroHandler("Only +91 (India) is supported for phone numbers", 400));
      } else {
        const normalized = trimmed.startsWith("+91") ? trimmed : `+91${trimmed}`;
        if (!phoneRegexPattern.test(normalized)) {
          return next(
            new ErroHandler("Phone number must be exactly 10 digits, numbers only", 400)
          );
        }
        user.phoneNumber = normalized;
      }
    }

    await user.save();

    // Push the change to any other tab/device this same person has open
    // right now, so it doesn't need a manual refresh to pick it up.
    emitToUser(user.clerkId, "profileUpdated", user);

    res.status(200).json({
      success: true,
      user,
    });
  }
);


//update user profile picture
interface IUpdateProfilePicture{
  avatar: string,
}
export const updateProfilePicture = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const {avatar} = req.body;

      const userId = req.user?._id;

      const user = await userModel.findById(userId);

      if(avatar && user){
        if(user?.avatar?.public_id){
          // first delete the old image
          await storage.deleteFile(user?.avatar?.public_id);
        }
        const uploaded = await storage.uploadBase64(avatar, "avatars");
        user.avatar={
          public_id: uploaded.key,
          url: uploaded.url
        }
      }

      await user?.save();

      emitToUser(user?.clerkId, "profileUpdated", user);

      res.status(200).json({
        success: true,
        user,
      })
    } catch (error: any) {
      return next(new ErroHandler(error.message, 400));
    }
})


// record a lesson as "just watched" -- learner-only. Called every time a
// learner opens a video, so this is always live/dynamic: the same lesson
// re-watched just moves back to the front instead of duplicating, and the
// list is capped at RECENTLY_WATCHED_LIMIT (most-recent-first).
interface IUpdateRecentlyWatched {
  courseId: string;
  contentId: string;
  courseName?: string;
  lessonTitle?: string;
  thumbnail?: string;
}

export const updateRecentlyWatched = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    const { courseId, contentId, courseName, lessonTitle, thumbnail } =
      req.body as IUpdateRecentlyWatched;

    if (!courseId || !contentId) {
      return next(new ErroHandler("courseId and contentId are required", 400));
    }

    // Only learner accounts get a watch history -- an educator/admin
    // previewing their own course content shouldn't pollute it.
    if (req.user?.role !== "learner") {
      return res.status(200).json({
        success: true,
        recentlyWatched: req.user?.recentlyWatched || [],
      });
    }

    const userId = req.user._id as string;
    const user = await userModel.findById(userId);
    if (!user) {
      return next(new ErroHandler("User not found", 404));
    }

    // Drop any existing entry for this exact lesson first, so re-watching
    // moves it to the front instead of creating a duplicate.
    const withoutThisLesson = (user.recentlyWatched || []).filter(
      (item) => !(item.courseId === courseId && item.contentId === contentId)
    );

    withoutThisLesson.unshift({
      courseId,
      contentId,
      courseName: courseName || "",
      lessonTitle: lessonTitle || "",
      thumbnail,
      watchedAt: new Date(),
    });

    user.recentlyWatched = withoutThisLesson.slice(0, RECENTLY_WATCHED_LIMIT);

    // Record this lesson in the uncapped watch ledger (deduped), then
    // check whether that makes the course fully watched -- if every
    // lesson currently in the course has now been opened at least once,
    // it counts as completed. Real signal, same granularity "recently
    // watched" already uses (a lesson counts once opened); there's no
    // separate certificate system, so completedCourses doubles as the
    // certificate count too.
    const alreadyLogged = (user.watchedLessons || []).some(
      (item) => item.courseId === courseId && item.contentId === contentId
    );
    if (!alreadyLogged) {
      user.watchedLessons = [...(user.watchedLessons || []), { courseId, contentId }];
    }

    const alreadyCompleted = (user.completedCourses || []).includes(courseId);
    if (!alreadyCompleted) {
      const course = await CourseModel.findById(courseId).select("courseData");
      const totalLessons = course?.courseData?.length ?? 0;
      const watchedInThisCourse = new Set(
        user.watchedLessons
          .filter((item) => item.courseId === courseId)
          .map((item) => item.contentId)
      ).size;

      if (totalLessons > 0 && watchedInThisCourse >= totalLessons) {
        user.completedCourses = [...(user.completedCourses || []), courseId];
      }
    }

    await user.save();

    emitToUser(user.clerkId, "profileUpdated", user);

    res.status(200).json({
      success: true,
      recentlyWatched: user.recentlyWatched,
      completedCourses: user.completedCourses,
    });
  }
);


// ── Course Lists (Udemy-style "My Lists") ──────────────────────────────
// A learner groups their enrolled courses under custom labels. Lists are
// an organisational overlay only -- they never affect enrolment. Every
// handler returns the full updated user so the client can patch its
// `getMe` cache, and emits "profileUpdated" to keep other tabs in sync.

const sanitizeListName = (raw: unknown): string =>
  String(raw ?? "").trim().replace(/\s+/g, " ").slice(0, COURSE_LIST_NAME_MAX);

// True when `courseId` is one this user is actually enrolled in. Entries
// in `user.courses` are matched by their id however they were stored
// (`_id`, `courseId`, or a bare id).
const isEnrolledInCourse = (user: any, courseId: string): boolean =>
  (user.courses || []).some(
    (c: any) => String(c?._id ?? c?.courseId ?? c) === String(courseId)
  );

// create a new course list -- optionally seeding it with one course
interface ICreateCourseList {
  name: string;
  courseId?: string;
}

export const createCourseList = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    const { name, courseId } = req.body as ICreateCourseList;
    const cleanName = sanitizeListName(name);

    if (!cleanName) {
      return next(new ErroHandler("List name is required", 400));
    }

    const userId = req.user?._id as string;
    const user = await userModel.findById(userId);
    if (!user) {
      return next(new ErroHandler("User not found", 404));
    }

    if ((user.courseLists || []).length >= COURSE_LIST_LIMIT) {
      return next(
        new ErroHandler(`You can have at most ${COURSE_LIST_LIMIT} lists`, 400)
      );
    }

    const nameTaken = (user.courseLists || []).some(
      (list) => list.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (nameTaken) {
      return next(new ErroHandler("You already have a list with that name", 400));
    }

    const courseIds: string[] = [];
    if (courseId) {
      if (!isEnrolledInCourse(user, courseId)) {
        return next(new ErroHandler("You are not enrolled in that course", 400));
      }
      courseIds.push(String(courseId));
    }

    user.courseLists.push({ name: cleanName, courseIds } as any);
    await user.save();

    emitToUser(user.clerkId, "profileUpdated", user);

    res.status(200).json({ success: true, user });
  }
);

// rename a list and/or add/remove a single course from it
interface IUpdateCourseList {
  listId: string;
  name?: string;
  addCourseId?: string;
  removeCourseId?: string;
}

export const updateCourseList = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    const { listId, name, addCourseId, removeCourseId } =
      req.body as IUpdateCourseList;

    if (!listId) {
      return next(new ErroHandler("listId is required", 400));
    }

    const userId = req.user?._id as string;
    const user = await userModel.findById(userId);
    if (!user) {
      return next(new ErroHandler("User not found", 404));
    }

    const list = (user.courseLists as any).id(listId);
    if (!list) {
      return next(new ErroHandler("List not found", 404));
    }

    if (name !== undefined) {
      const cleanName = sanitizeListName(name);
      if (!cleanName) {
        return next(new ErroHandler("List name cannot be empty", 400));
      }
      const clash = (user.courseLists || []).some(
        (other: any) =>
          String(other._id) !== String(listId) &&
          other.name.toLowerCase() === cleanName.toLowerCase()
      );
      if (clash) {
        return next(new ErroHandler("You already have a list with that name", 400));
      }
      list.name = cleanName;
    }

    if (addCourseId) {
      if (!isEnrolledInCourse(user, addCourseId)) {
        return next(new ErroHandler("You are not enrolled in that course", 400));
      }
      if (!list.courseIds.includes(String(addCourseId))) {
        list.courseIds.push(String(addCourseId));
      }
    }

    if (removeCourseId) {
      list.courseIds = list.courseIds.filter(
        (id: string) => id !== String(removeCourseId)
      );
    }

    await user.save();

    emitToUser(user.clerkId, "profileUpdated", user);

    res.status(200).json({ success: true, user });
  }
);

// delete a list entirely -- courses in it are untouched, only the grouping goes
export const deleteCourseList = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    const { listId } = req.params;

    const userId = req.user?._id as string;
    const user = await userModel.findById(userId);
    if (!user) {
      return next(new ErroHandler("User not found", 404));
    }

    const list = (user.courseLists as any).id(listId);
    if (!list) {
      return next(new ErroHandler("List not found", 404));
    }

    list.deleteOne();
    await user.save();

    emitToUser(user.clerkId, "profileUpdated", user);

    res.status(200).json({ success: true, user });
  }
);


// ── Wishlist ────────────────────────────────────────────────────────────
// A simple bookmark toggle -- add/remove one course from the current
// user's wishlist. Independent of enrollment and of courseLists, and not
// role-restricted: anyone signed in can save a course to look at later.
interface IToggleWishlist {
  courseId: string;
}

export const toggleWishlist = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    const { courseId } = req.body as IToggleWishlist;
    if (!courseId) {
      return next(new ErroHandler("courseId is required", 400));
    }

    const userId = req.user?._id as string;
    const user = await userModel.findById(userId);
    if (!user) {
      return next(new ErroHandler("User not found", 404));
    }

    const cleanId = String(courseId);
    const alreadyWishlisted = (user.wishlist || []).includes(cleanId);

    if (alreadyWishlisted) {
      user.wishlist = user.wishlist.filter((id) => id !== cleanId);
    } else {
      if ((user.wishlist || []).length >= WISHLIST_LIMIT) {
        return next(
          new ErroHandler(`You can wishlist at most ${WISHLIST_LIMIT} courses`, 400)
        );
      }
      const course = await CourseModel.findById(cleanId).select("_id");
      if (!course) {
        return next(new ErroHandler("Course not found", 404));
      }
      user.wishlist = [...(user.wishlist || []), cleanId];
    }

    await user.save();

    emitToUser(user.clerkId, "profileUpdated", user);

    res.status(200).json({
      success: true,
      wishlisted: !alreadyWishlisted,
      wishlist: user.wishlist,
    });
  }
);


// ── Archived Courses ────────────────────────────────────────────────────
// Toggle one enrolled course in/out of the learner's "Archived" bucket --
// it disappears from "All Courses" without touching enrollment, and can
// be brought back the same way. Only a course this user is actually
// enrolled in can be archived (reuses isEnrolledInCourse, defined above
// for course lists).
interface IToggleArchiveCourse {
  courseId: string;
}

export const toggleArchiveCourse = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    const { courseId } = req.body as IToggleArchiveCourse;
    if (!courseId) {
      return next(new ErroHandler("courseId is required", 400));
    }

    const userId = req.user?._id as string;
    const user = await userModel.findById(userId);
    if (!user) {
      return next(new ErroHandler("User not found", 404));
    }

    if (!isEnrolledInCourse(user, courseId)) {
      return next(new ErroHandler("You are not enrolled in that course", 400));
    }

    const cleanId = String(courseId);
    const alreadyArchived = (user.archivedCourses || []).includes(cleanId);
    user.archivedCourses = alreadyArchived
      ? user.archivedCourses.filter((id) => id !== cleanId)
      : [...(user.archivedCourses || []), cleanId];

    await user.save();

    emitToUser(user.clerkId, "profileUpdated", user);

    res.status(200).json({
      success: true,
      archived: !alreadyArchived,
      archivedCourses: user.archivedCourses,
    });
  }
);


// get all users -- admin
export const getAllUsers = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await getAllUsersService(res);
    } catch (error: any) {
      return next(new ErroHandler(error.message, 400));
    }
  }
)


// update user role -- admin. Restricted to learner/educator/admin;
// updateUserRoleService rejects anything else with a 400.
export const updateUserRole = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id, role } = req.body;
    await updateUserRoleService(res, id, role);
  } catch (error: any) {
    return next(new ErroHandler(error.message, 400));
  }
})


// Delete user -- admin
export const deleteUser = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const user = await userModel.findById(id);
      if (!user) {
        return next(new ErroHandler("User not found", 404));
      }

      await user.deleteOne({id});

      res.status(200).json({
        success: true,
        message: "User deleted successfully",
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 400));
    }
  }
)
