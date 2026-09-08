import { Request, Response, NextFunction } from "express";
import { CatchAsyncError } from "../middelware/catchAsyncErrors";
import ErroHandler from "../utils/ErrorHandler";
import * as storage from "../utils/storage";
import { createCourse, getAllCourseService } from "../Services/courseService";
import CourseModel from "../models/courseModel";
import mongoose from "mongoose";
import sendMail from "../utils/sendMails";
import NotificationModel from "../models/notificationModel";
import userModel from "../models/userModel";
import axios from "axios";

// Admins can manage every course. Educators can only manage a course they
// own. A course with no `instructor` at all (legacy data from before this
// field existed) is treated as admin-only until an admin assigns an owner.
const canManageCourse = (req: Request, course: { instructor?: any }) => {
  if (req.user?.role === "admin") return true;
  if (req.user?.role !== "educator") return false;
  return !!course.instructor && course.instructor.toString() === req.user._id.toString();
};

// create course
export const uploadCourse = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = req.body;
      const thumbnail = data.thumbnail;

      if (thumbnail) {
        const uploaded = await storage.uploadBase64(thumbnail, "courses");

        data.thumbnail = {
          public_id: uploaded.key,
          url: uploaded.url,
        };
      }

      // Always derive ownership from the authenticated user -- never trust
      // an instructor id sent by the client.
      data.instructor = req.user?._id;

      createCourse(data, res, next);
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// edit course
export const editCourse = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = req.body;
      const thumbnail = data.thumbnail;
      const courseId = req.params.id;
      const courseData = (await CourseModel.findById(courseId)) as any;

      if (!courseData) {
        return next(new ErroHandler("Course not found", 404));
      }

      if (!canManageCourse(req, courseData)) {
        return next(
          new ErroHandler("You are not allowed to edit this course", 403)
        );
      }

      // Ownership is fixed at creation time -- ignore any instructor value
      // a client tries to send in the edit payload.
      delete data.instructor;

      // A new image arrives as a base64 data URI; an unchanged one is just
      // the URL we previously returned (works for local http:// URLs and S3
      // https:// URLs alike, unlike the old "startsWith https" check).
      if (thumbnail && thumbnail.startsWith("data:")) {
        await storage.deleteFile(courseData.thumbnail?.public_id);

        const uploaded = await storage.uploadBase64(thumbnail, "courses");

        data.thumbnail = {
          public_id: uploaded.key,
          url: uploaded.url,
        };
      } else if (thumbnail) {
        data.thumbnail = {
          public_id: courseData?.thumbnail.public_id,
          url: courseData?.thumbnail.url,
        };
      }

      const course = await CourseModel.findByIdAndUpdate(
        courseId,
        { $set: data },
        { new: true }
      );

      res.status(200).json({
        success: true,
        course,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// get single course
export const getSingleCourse = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const courseId = req.params.id;
      const course = await CourseModel.findById(courseId)
        .select(
          "-courseData.videoUrl -courseData.suggestion -courseData.questions -courseData.links"
        )
        // bio + role (in addition to name/avatar) so the course details
        // page's instructor card can show a real blurb and badge instead of
        // generic placeholder text.
        .populate("instructor", "name avatar bio role");

      res.status(200).json({
        success: true,
        course,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// get all courses -- without purchasing
export const getAllCourse = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const courses = await CourseModel.find()
        .select(
          "-courseData.videoUrl -courseData.suggestion -courseData.questions -courseData.links"
        )
        // so course-listing cards (catalog, "Explore More Courses", etc.)
        // can show a real instructor name/avatar instead of a placeholder.
        .populate("instructor", "name avatar role");

      res.status(200).json({
        success: true,
        courses,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

//get course content --- only authenticated user can access
export const getCourseByUser = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userCourseList = req.user?.courses;
      const courseId = req.params.id;

      // Ensure we're comparing ObjectId to ObjectId or string to string
      const courseExist = userCourseList?.some(
        (course: any) => course._id.toString() === courseId
      );

      if (!courseExist) {
        return next(
          new ErroHandler("You are not eligible to access this course", 404)
        );
      }

      const course = await CourseModel.findById(courseId);
      const content = course?.courseData;
      res.status(200).json({
        success: true,
        content,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

//add question in course
interface IAddQuestionData {
  question: string;
  courseId: string;
  contentId: string;
}

export const addQuestion = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { question, courseId, contentId }: IAddQuestionData = req.body;

      // Validate courseId and contentId
      if (!mongoose.Types.ObjectId.isValid(courseId)) {
        return next(new ErroHandler("Invalid course ID", 400));
      }
      if (!mongoose.Types.ObjectId.isValid(contentId)) {
        return next(new ErroHandler("Invalid content ID", 400));
      }

      // Check if user is authenticated
      if (!req.user) {
        return next(new ErroHandler("User not authenticated", 401));
      }

      // Find the course
      const course = await CourseModel.findById(courseId);
      if (!course) {
        return next(new ErroHandler("Course not found", 404));
      }

      // Validate courseData
      if (!Array.isArray(course.courseData) || course.courseData.length === 0) {
        return next(new ErroHandler("No course data found", 404));
      }

      // Find the specific course content
      const courseContent = course.courseData.find((item: any) =>
        item._id.equals(contentId)
      );

      if (!courseContent) {
        return next(new ErroHandler("Content not found in the course", 404));
      }

      // Validate questions array
      if (!Array.isArray(courseContent.questions)) {
        return next(new ErroHandler("Questions array is invalid", 400));
      }

      // Creating a new question
      const newQuestion: any = {
        user: {
          _id: req.user._id,
          name: req.user.name,
          email: req.user.email,
          avatar: req.user.avatar.url,
        },
        question,
      };

      // Add the question to course content
      courseContent.questions.push(newQuestion);

      // Create a notification for the user
      await NotificationModel.create({
        user: req.user._id,
        title: "New Question Received",
        message: `You have a new question in ${courseContent.title}`,
      });

      // Save the updated course
      await course.save();

      // Return a successful response
      res.status(200).json({
        success: true,
        message: "Question added successfully",
        question: newQuestion,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message || "Server error", 500));
    }
  }
);

//adding answer of question in course
interface IAddAnswerData {
  questionId: string;
  answer: string;
  courseId: string;
  contentId: string;
}

export const addAnswer = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { answer, questionId, courseId, contentId }: IAddAnswerData =
        req.body;

      const course = await CourseModel.findById(courseId);
      if (!mongoose.Types.ObjectId.isValid(courseId)) {
        return next(new ErroHandler("Invalid course ID", 400));
      }

      const courseContent = course?.courseData?.find((item: any) =>
        item._id.equals(contentId)
      );

      if (!courseContent) {
        return next(new ErroHandler("Content not found in the course", 404));
      }

      // Find the question inside the course content
      const question = courseContent?.questions?.find((item: any) =>
        item._id.equals(questionId)
      );

      if (!question) {
        return next(new ErroHandler("Invalid Question", 404));
      }

      // Add the answer to the question
      const newAnswer: any = { 
        user: req.user, 
        answer, 
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      question.questionReplies.push(newAnswer);

      await course?.save();

      if (req.user?._id === question.user._id.toString()) {
        // Create notification for the user who asked the question
        await NotificationModel.create({
          user: req.user?._id,
          title: "New Answer to Your Question",
          message: `You have a new answer to your question in ${courseContent.title}`,
        });
      } else {
        const questionUser = await userModel
          .findById(question.user)
          .select("email name");

        if (!questionUser || !questionUser.email) {
          return next(
            new ErroHandler("Failed to send email: User email not found", 500)
          );
        }

        const data = {
          name: questionUser.name,
          title: courseContent.title,
          avatar: questionUser.avatar.url,
        };

        try {
          await sendMail({
            email: questionUser.email,
            subject: "New Answer to Your Question",
            template: "answer-mail.ejs",
            data,
          });
        } catch (error: any) {
          return next(new ErroHandler(error.message, 500));
        }
      }
      res.status(200).json({
        success: true,
        message: "Answer added successfully and user notified if applicable",
        course,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// adding review in course

interface IAddReviewData {
  review: string;
  rating: number;
  userId: string;
}

export const addReview = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userCourseList = req.user?.courses;
      const courseId = req.params.id;

      const courseExist = userCourseList?.some(
        (course: any) => course._id.toString() === courseId.toString()
      );

      if (!courseExist) {
        return next(
          new ErroHandler("You are not eligible to access this course", 404)
        );
      }

      const course = await CourseModel.findById(courseId);
      const { review, rating }: IAddReviewData = req.body;

      const reviewData: any = {
        user: req.user,
        rating,
        comment: review,
      };

      course?.reviews.push(reviewData);

      let avg = 0;
      course?.reviews.forEach((rev: any) => {
        avg += rev.rating;
      });

      if (course) {
        course.ratings = avg / course?.reviews.length;
      }

      await course?.save();

      // ✅ Create notification
      await NotificationModel.create({
        user: req.user?._id,
        title: "New Review Received",
        message: `${req.user?.name} has given a review in ${course?.name}`,
      });

      res.status(201).json({
        success: true,
        message: "Review added successfully",
        course,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

//add reply in reviews
interface IAddReplyData {
  comment: string;
  courseId: string;
  reviewId: string;
}
export const addReplyToReview = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { comment, courseId, reviewId } = req.body as IAddReplyData;

      const course = await CourseModel.findById(courseId);

      if (!course) {
        return next(new ErroHandler("Course not found", 404));
      }

      if (!canManageCourse(req, course)) {
        return next(
          new ErroHandler("You are not allowed to reply on this course", 403)
        );
      }

      const review = course?.reviews?.find(
        (rev: any) => rev._id.toString() === reviewId
      );

      if (!review) {
        return next(new ErroHandler("Review not found", 404));
      }

      const replyData: any = {
        user: req.user,
        comment,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      if (!review.commentReplies) {
        review.commentReplies = [];
      }

      review.commentReplies?.push(replyData);

      await course.save();

      res.status(200).json({
        success: true,
        message: "Reply added successfully",
        course,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// get all course -- admin sees every course, educator sees only their own
export const getAdminAllCourses = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const filter = req.user?.role === "admin" ? {} : { instructor: req.user?._id };
      getAllCourseService(res, filter);
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// deleting course -- admin, or the educator who owns it
export const deleteCourse = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const course = await CourseModel.findById(id);
      if (!course) {
        return next(new ErroHandler("Course not found", 404));
      }

      if (!canManageCourse(req, course)) {
        return next(
          new ErroHandler("You are not allowed to delete this course", 403)
        );
      }

      await course.deleteOne({ id });

      res.status(200).json({
        success: true,
        message: "Course deleted successfully",
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 400));
    }
  }
);

// upload a course video file - stored locally in dev (uploads/videos),
// uploaded to S3 in production (see utils/storage.ts). Returns a direct,
// playable URL that gets saved as the lesson's videoUrl; CoursePlayer plays
// it with a plain <video> tag instead of the VdoCipher OTP flow.
export const uploadCourseVideo = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.file) {
        return next(new ErroHandler("No video file provided", 400));
      }

      const uploaded = await storage.uploadFromPath(
        req.file.path,
        "videos",
        req.file.filename,
        req.file.mimetype
      );

      res.status(200).json({
        success: true,
        url: uploaded.url,
        key: uploaded.key,
      });
    } catch (error: any) {
      return next(new ErroHandler(error.message, 500));
    }
  }
);

// genrate video url
export const genrateVideoUrl = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { videoId } = req.body;

      console.log("▶️ Request received to generate VdoCipher OTP");
      console.log("📼 Video ID:", videoId);

      const apiUrl = `https://dev.vdocipher.com/api/videos/${videoId}/otp`;

      console.log("🌐 Hitting VdoCipher API URL:", apiUrl);

      const response = await axios.post(
        apiUrl,
        { ttl: 300 },
        {
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            Authorization: `Apisecret ${process.env.VDOCIPHER_API_SECRET}`,
          },
        }
      );

      console.log("✅ OTP and Playback Info retrieved successfully from VdoCipher");
      res.json(response.data);
    } catch (error: any) {
      console.error("❌ Error while fetching VdoCipher OTP");

      if (error.response) {
        console.error("📡 VdoCipher Response Status:", error.response.status);
        console.error("📨 VdoCipher Response Data:", error.response.data);
        return next(new ErroHandler(`VdoCipher Error: ${JSON.stringify(error.response.data)}`, 400));
      }

      console.error("💥 Unexpected Error:", error.message);
      return next(new ErroHandler(error.message, 500));
    }
  }
);
