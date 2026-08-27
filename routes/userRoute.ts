import express from 'express';
import { deleteUser, getAllUsers, getUserInfo, updateProfilePicture, updateUserInfo, updateUserRole } from '../controllers/userController';
import { authorizeRoles, isAuthenticated } from '../middelware/auth';
const userRouter = express.Router();

userRouter.get('/me', isAuthenticated, getUserInfo);
userRouter.put('/update-user-info',isAuthenticated, updateUserInfo);
userRouter.put('/update-user-avatar', isAuthenticated, updateProfilePicture);

userRouter.get('/get-users', isAuthenticated,authorizeRoles("admin"), getAllUsers);

userRouter.put('/update-user-role',isAuthenticated,authorizeRoles("admin"), updateUserRole);


userRouter.delete('/delete-user/:id', isAuthenticated,authorizeRoles("admin"), deleteUser);
export default userRouter;
