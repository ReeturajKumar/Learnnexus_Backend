import express from 'express';
import { createCourseList, deleteUser, deleteCourseList, getAllUsers, getUserInfo, toggleArchiveCourse, toggleWishlist, updateCourseList, updateProfilePicture, updateRecentlyWatched, updateUserInfo, updateUserRole } from '../controllers/userController';
import { authorizeRoles, isAuthenticated } from '../middelware/auth';
const userRouter = express.Router();

userRouter.get('/me', isAuthenticated, getUserInfo);
userRouter.put('/update-user-info',isAuthenticated, updateUserInfo);
userRouter.put('/update-user-avatar', isAuthenticated, updateProfilePicture);
userRouter.put('/update-recently-watched', isAuthenticated, updateRecentlyWatched);

// Course Lists (Udemy-style "My Lists") -- learner course organisation
userRouter.put('/create-course-list', isAuthenticated, createCourseList);
userRouter.put('/update-course-list', isAuthenticated, updateCourseList);
userRouter.delete('/delete-course-list/:listId', isAuthenticated, deleteCourseList);

// Wishlist -- bookmark a course for later, independent of enrollment
userRouter.put('/toggle-wishlist', isAuthenticated, toggleWishlist);

// Archived courses -- hide an enrolled course from "All Courses" without un-enrolling
userRouter.put('/toggle-archive-course', isAuthenticated, toggleArchiveCourse);

userRouter.get('/get-users', isAuthenticated,authorizeRoles("admin"), getAllUsers);

userRouter.put('/update-user-role',isAuthenticated,authorizeRoles("admin"), updateUserRole);


userRouter.delete('/delete-user/:id', isAuthenticated,authorizeRoles("admin"), deleteUser);
export default userRouter;
