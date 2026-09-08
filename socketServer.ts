import { Server as SocketIOServer } from 'socket.io';
import http from 'http';

let io: SocketIOServer | null = null;

export const initSocketServer = (server: http.Server) => {
  io = new SocketIOServer(server, {
    // Same allow-list as the REST API in app.ts — without this, the
    // browser's cross-origin socket connection to this server gets
    // rejected before any events can flow.
    cors: {
      origin: [
        "http://localhost:3000",
        "https://localhost:3000",
        "https://learnnexus.vercel.app",
      ],
      credentials: true,
    },
  });

  io.on('connection', (socket) => {
    console.log('A user connected');

    // Each browser tab joins a room named after its Clerk user id right
    // after connecting. That lets emitToUser() below target only that
    // person's other open tabs/devices instead of broadcasting to
    // everyone connected to the server.
    socket.on('join', (clerkUserId: string) => {
      if (clerkUserId) socket.join(clerkUserId);
    });

    // Listen for 'notification' event from the client
    socket.on('notification', (data) => {
      // Emit 'notification' event to all connected clients
      io?.emit('newNotification', data);
    });

    // Handle disconnections
    socket.on('disconnect', () => {
      console.log('A user disconnected');
    });
  });
};

// Pushes a live event to every open tab/device belonging to one Clerk
// user — e.g. right after their profile is edited in one tab, so every
// other tab/device they have open updates immediately instead of only
// finding out on their next manual refresh or refetch.
export const emitToUser = (
  clerkUserId: string | null | undefined,
  event: string,
  payload: unknown
) => {
  if (!io || !clerkUserId) return;
  io.to(clerkUserId).emit(event, payload);
};
