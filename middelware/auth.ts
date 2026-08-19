import {Response, Request, NextFunction} from 'express';
import { CatchAsyncError } from './catchAsyncErrors';
import ErroHandler from '../utils/ErrorHandler';
import  jwt, {JwtPayload} from 'jsonwebtoken';
import userModel from '../models/userModel';


//authenticated user
export const isAuthenticated = CatchAsyncError(async(req:Request, res:Response, next:NextFunction) => {
  const access_token = req.cookies.access_token;

  if (!access_token) {
    return next(new ErroHandler("Please login to access this resources", 401));
  }

  let decoded: JwtPayload;
  try {
    decoded = jwt.verify(
      access_token,
      process.env.ACCESS_TOKEN as string
    ) as JwtPayload;
  } catch (error) {
    return next(error);
  }

  if (!decoded) {
    return next(new ErroHandler("Access token is not verified", 401));
  }

  const user = await userModel.findById(decoded.id);

  if (!user) {
    return next(new ErroHandler("Please login to access this resources", 401));
  }

  req.user = user;
  next();

});


//validate user role
export const authorizeRoles = (...roles: string[]) => {
  return (req:Request, res:Response, next:NextFunction) => {
    if(!roles.includes(req.user?.role || '')){
      return next (new ErroHandler(`Role: ${req.user?.role} is not allowed to access this resource`, 400))
    }
    next();
  }
}