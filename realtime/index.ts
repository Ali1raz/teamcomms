import { type Connection, routePartykitRequest, Server } from "partyserver";
import { z } from "zod";
import { MembershipRole } from "@/generated/prisma/enums";
import {
  RealtimeConversationEventSchema,
  type RealtimePresenceSchemaType,
  RealtimeReplyEventSchema,
  RealtimeUserSchema,
} from "./schema";
import { verifyRealtimeToken } from "./token";

const ConnectionStateSchema = z
  .object({
    user: RealtimeUserSchema.nullable().optional(),
    role: z.enum(MembershipRole).optional(),
    roleExpiresAt: z.number().optional(),
  })
  .nullable();

type ConnectionState = z.infer<typeof ConnectionStateSchema>;

export class ChatServer extends Server {
  static options = {
    hibernate: true,
  };

  async onConnect(connection: Connection, ctx: { request: Request }) {
    // The outer fetch handler already rejects invalid tokens; verify again so a
    // direct DO call cannot skip the check.
    const token = new URL(ctx.request.url).searchParams.get("token");
    const payload = token
      ? await verifyRealtimeToken(token, this.env.INTERNAL_SECRET)
      : null;

    if (!payload || payload.room !== this.name) {
      connection.close(4001, "Unauthorized");
      return;
    }

    // Presence is derived from the authenticated token, never from a client
    // supplied user object.
    this.setConnectionState(connection, {
      user: { id: payload.sub },
      role: payload.role,
      roleExpiresAt: payload.exp,
    });
    // Broadcast includes the new connection, so it receives the full list.
    this.updateUsers();
  }

  onClose() {
    this.updateUsers();
  }

  onError() {
    this.updateUsers();
  }

  async onMessage(connection: Connection, message: string) {
    const state = this.getConnectionState(connection);
    if (!state?.user) {
      connection.close(4001, "Unauthorized");
      return;
    }

    try {
      const parsed = JSON.parse(message);
      const role =
        (state.roleExpiresAt ?? 0) > Date.now() ? (state.role ?? null) : null;

      const event = RealtimeConversationEventSchema.safeParse(parsed);
      if (event.success) {
        // Only the author may announce their own message. This blocks a member
        // from impersonating another user inside the room.
        if (
          event.data.type === "message:created" ||
          event.data.type === "message:updated"
        ) {
          const author = event.data.payload.message.user;
          if (author.id !== state.user.id) return;
          author.role = role;
        }

        this.broadcast(JSON.stringify(event.data), [connection.id]);
        return;
      }

      const replyEvent = RealtimeReplyEventSchema.safeParse(parsed);
      if (replyEvent.success) {
        if (
          replyEvent.data.type === "reply:created" ||
          replyEvent.data.type === "reply:updated"
        ) {
          const author = replyEvent.data.payload.reply.user;
          if (author.id !== state.user.id) return;
          author.role = role;
        }

        this.broadcast(JSON.stringify(replyEvent.data), [connection.id]);
      }
    } catch (error) {
      console.error("Realtime message failed", error);
    }
  }

  updateUsers() {
    const presenceMessage = JSON.stringify(this.getPresenceMessage());
    this.broadcast(presenceMessage);
  }

  getPresenceMessage() {
    return {
      type: "presence",
      payload: { users: this.getUsers() },
    } satisfies RealtimePresenceSchemaType;
  }

  getUsers() {
    const users = new Map();
    for (const connection of this.getConnections()) {
      const state = this.getConnectionState(connection);
      if (state?.user) {
        users.set(state.user.id, state.user);
      }
    }
    return Array.from(users.values());
  }

  private getConnectionState(connection: Connection): ConnectionState {
    const result = ConnectionStateSchema.safeParse(connection.state);
    if (result.success) {
      return result.data;
    }
    return null;
  }

  private setConnectionState(connection: Connection, state: ConnectionState) {
    connection.setState(state);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return (
      (await routePartykitRequest(request, env, {
        // Reject unauthenticated sockets before the upgrade so they never get a
        // usable connection.
        onBeforeConnect: async (req, lobby) => {
          const token = new URL(req.url).searchParams.get("token");
          const payload = token
            ? await verifyRealtimeToken(token, env.INTERNAL_SECRET)
            : null;

          if (!payload || payload.room !== lobby.name) {
            return new Response("Unauthorized", { status: 401 });
          }

          return req;
        },
      })) || new Response("Not Found", { status: 404 })
    );
  },
} satisfies ExportedHandler<Env>;
