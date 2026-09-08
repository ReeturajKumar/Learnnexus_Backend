import dotenv from "dotenv";
dotenv.config();

import { app } from "./app";
import http from "http";
import connectDB from "./utils/db";
import { initSocketServer } from "./socketServer";

const server = http.createServer(app);

initSocketServer(server);

const port = process.env.PORT || 8000;

server.listen(port, () => {
  console.log(`Server is running on port ${port}`);
  connectDB();
});
