import mongoose, { Document, Model, Schema } from "mongoose";

export interface IFaq extends Document {
  question: string;
  answer: string;
}

const faqSchema = new Schema<IFaq>(
  {
    question: {
      type: String,
      required: true,
      trim: true,
    },
    answer: {
      type: String,
      required: true,
      trim: true,
    },
  },
  { timestamps: true }
);

const FaqModel: Model<IFaq> = mongoose.model("Faq", faqSchema);
export default FaqModel;
