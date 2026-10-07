import mongoose from "mongoose";
import dns from "dns";

// ponytail: Node picked up 127.0.0.1 as DNS on this machine, so mongodb+srv lookups fail. Remove once system DNS is fixed.
dns.setServers(["8.8.8.8", "1.1.1.1"]);

const dbUrl: string = process.env.DB_URL || "";

const connectDB = async () => {
  try {
    await mongoose.connect(dbUrl).then((data: any) => {
      console.log(`Database connected with ${data.connection.host}`);
    });
  } catch (error: any) {
    console.log(error.message);
    setTimeout(connectDB, 5000);
  }
};

export default connectDB;
