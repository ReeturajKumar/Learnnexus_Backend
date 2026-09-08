import express from "express";
import { addAnswer, addQuestion, addReplyToReview, addReview, deleteCourse, editCourse, genrateVideoUrl, getAdminAllCourses, getAllCourse, getCourseByUser, getSingleCourse, uploadCourse, uploadCourseVideo } from "../controllers/courseController";
import { authorizeRoles, isAuthenticated } from "../middelware/auth";
import { uploadVideo } from "../middelware/upload";
const courseRouter = express.Router();
courseRouter.post(
  "/create-course",
  isAuthenticated,
  authorizeRoles("admin", "educator"),
  uploadCourse
);

courseRouter.put(
  "/edit-course/:id",
  isAuthenticated,
  authorizeRoles("admin", "educator"),
  editCourse,
);

courseRouter.get(
  "/get-course/:id",
  getSingleCourse,
);


courseRouter.get("/get-course", getAllCourse);


courseRouter.get(
  "/get-admin-courses",
  isAuthenticated,
  authorizeRoles("admin", "educator"),
  getAdminAllCourses
);


courseRouter.get(
  "/get-course-content/:id",
  isAuthenticated,
  getCourseByUser
);


courseRouter.put(
  "/add-question",
  isAuthenticated,
  addQuestion,
);

courseRouter.put(
  "/add-answer",
  isAuthenticated,
  addAnswer
);

courseRouter.put(
  "/add-review/:id",
  isAuthenticated,
  addReview,
);


courseRouter.put(
  "/add-reply",
  isAuthenticated,
  authorizeRoles("admin", "educator"),
  addReplyToReview,
);


courseRouter.post(
  "/getVdoCipherOTP",
  genrateVideoUrl
);

courseRouter.post(
  "/upload-video",
  isAuthenticated,
  authorizeRoles("admin", "educator"),
  uploadVideo.single("video"),
  uploadCourseVideo
);

courseRouter.delete(
  "/delete-course/:id",
  isAuthenticated,
  authorizeRoles("admin", "educator"),
  deleteCourse
);

export default courseRouter;
