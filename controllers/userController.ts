import { Request, Response, NextFunction } from "express";
import userModel from "../models/userModel";
import ErroHandler from "../utils/ErrorHandler";
import { CatchAsyncError } from "../middelware/catchAsyncErrors";
import { getAllUsersService, getUserById, updateUserRoleService } from "../Services/userService";
import cloudinary from 'cloudinary';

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
}

export const updateUserInfo = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    const { name} = req.body as IUpdateUserInfo;
    const userId = req.user?._id as string;

    const user = await userModel.findById(userId);
    if (!user) {
      return next(new ErroHandler("User not found", 404));
    }

    if (name) {
      user.name = name;
    }

    await user.save();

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
          await cloudinary.v2.uploader.destroy(user?.avatar?.public_id);
          const myCloud = await cloudinary.v2.uploader.upload(avatar, {
            folder: "avatars",
            width: 150,
          });
          user.avatar={
            public_id: myCloud.public_id,
            url: myCloud.secure_url
          }
        } else{
          const myCloud = await cloudinary.v2.uploader.upload(avatar, {
            folder: "avatars",
            width: 150,
          });
          user.avatar={
            public_id: myCloud.public_id,
            url: myCloud.secure_url
          }
        }
      }

      await user?.save();

      res.status(200).json({
        success: true,
        user,
      })
    } catch (error: any) {
      return next(new ErroHandler(error.message, 400));
    }
})



// get all users -- admin
export const getAllUsers = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      getAllUsersService(res);
    } catch (error: any) {
      return next(new ErroHandler(error.message, 400));
    }
  }
)


// update user role -- admin
export const updateUserRole = CatchAsyncError(
  async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id, role } = req.body;
    updateUserRoleService( res,id, role);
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
