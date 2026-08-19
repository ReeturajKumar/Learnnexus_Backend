import userModel from "../models/userModel";
import { Response } from 'express';

// get user by id
export const getUserById = async (id: string, res: Response) => {
  const user = await userModel.findById(id);

  if (!user) {
    res.status(404).json({
      success: false,
      message: "User not found",
    });
    return;
  }

  res.status(200).json({
    success: true,
    user,
  });
};


// get All users
export const getAllUsersService = async (res:Response) => {
  const users = await userModel.find().sort({ createdAt: -1 });
  res.status(201).json({
    success: true,
    users,
  })
}

// updating user roles --- admin
export const updateUserRoleService = async (res:Response, id: string, role: string) => {
  const user = await userModel.findByIdAndUpdate(id, {role}, {new: true});

  res.status(201).json({
    success: true,
    user,
  });
}