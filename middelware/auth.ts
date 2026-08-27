import {Response, Request, NextFunction} from 'express';
import { CatchAsyncError } from './catchAsyncErrors';
import ErroHandler from '../utils/ErrorHandler';
import { getAuth, clerkClient } from '@clerk/express';
import userModel from '../models/userModel';


// Finds the Mongo user linked to a Clerk identity, creating one on first
// sight (e.g. the very first authenticated request after someone signs up
// in Clerk). Mirrors what the old activateUser/socialAuth flows used to do.
const findOrCreateUserByClerkId = async (clerkUserId: string) => {
  const existing = await userModel.findOne({ clerkId: clerkUserId });
  if (existing) {
    return existing;
  }

  const clerkUser = await clerkClient.users.getUser(clerkUserId);

  const primaryEmail =
    clerkUser.emailAddresses.find((e) => e.id === clerkUser.primaryEmailAddressId)
      ?.emailAddress || clerkUser.emailAddresses[0]?.emailAddress;

  if (!primaryEmail) {
    throw new ErroHandler("Clerk account has no email address", 400);
  }

  return userModel.create({
    clerkId: clerkUserId,
    name: clerkUser.fullName || clerkUser.username || primaryEmail.split("@")[0],
    email: primaryEmail,
    avatar: clerkUser.imageUrl ? { public_id: "", url: clerkUser.imageUrl } : undefined,
    isVerified: true,
  });
};


//authenticated user
export const isAuthenticated = CatchAsyncError(async(req:Request, res:Response, next:NextFunction) => {
  const { userId: clerkUserId } = getAuth(req);

  if (!clerkUserId) {
    return next(new ErroHandler("Please login to access this resources", 401));
  }

  const user = await findOrCreateUserByClerkId(clerkUserId);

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
