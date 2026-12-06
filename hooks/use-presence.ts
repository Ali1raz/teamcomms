import usePartySocket from "partysocket/react";
import { useState } from "react";
import { client } from "@/lib/orpc";
import {
  RealtimePresenceSchema,
  type RealtimeUserSchemaType,
} from "@/realtime/schema";

interface iAppProps {
  room: string;
}

export function usePresence({ room }: iAppProps) {
  const [onlineusers, setOnlineUsers] = useState<RealtimeUserSchemaType[]>([]);
  const socket = usePartySocket({
    host: process.env.NEXT_PUBLIC_PARTYKIT_HOST || "http://localhost:8787",
    room,
    party: "chat",
    // Presence is scoped to the organization room. The worker derives the
    // online user from the token, so the client cannot claim another identity.
    query: async () => {
      const { token } = await client.realtime.token({
        kind: "organization",
        id: room,
      });
      return { token };
    },
    onMessage(event) {
      try {
        const data = JSON.parse(event.data);
        const res = RealtimePresenceSchema.safeParse(data);

        if (res.success && res.data.type === "presence") {
          setOnlineUsers(res.data.payload.users);
        }
      } catch (error) {
        console.error("Failed to parse message", error);
      }
    },

    onClose() {
      setOnlineUsers([]);
    },
    onError(error) {
      console.error("Websocket Error", error);
      setOnlineUsers([]);
    },
  });

  return { onlineusers, socket };
}
