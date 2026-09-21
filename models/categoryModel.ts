import mongoose, { Document, Model, Schema } from "mongoose";

export interface ICategory extends Document {
  title: string;
}

const categorySchema = new Schema<ICategory>(
  {
    title: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
  },
  { timestamps: true }
);

const CategoryModel: Model<ICategory> = mongoose.model("Category", categorySchema);
export default CategoryModel;
