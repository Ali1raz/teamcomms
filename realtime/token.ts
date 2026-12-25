// Shared between the Next.js server (mints tokens) and the PartyKit worker
// (verifies them). Uses Web Crypto so it runs in both Node and Workers.

import { z } from "zod";
import { MembershipRole } from "@/generated/prisma/enums";

export type RealtimeTokenPayload = {
  sub: string;
  room: string;
  org: string;
  role: MembershipRole;
  exp: number;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

/**
 * Mint a short-lived token bound to one room and user. The client passes it
 * in the WebSocket query string; the worker checks it before accepting.
 */
export async function signRealtimeToken(
  payload: Omit<RealtimeTokenPayload, "exp">,
  secret: string,
  ttlMs = 10 * 60 * 1000
): Promise<string> {
  const body = toBase64Url(
    encoder.encode(JSON.stringify({ ...payload, exp: Date.now() + ttlMs }))
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    await importKey(secret),
    encoder.encode(body)
  );
  return `${body}.${toBase64Url(new Uint8Array(signature))}`;
}

/** Return the payload only when the signature and expiry are valid. */
export async function verifyRealtimeToken(
  token: string,
  secret: string
): Promise<RealtimeTokenPayload | null> {
  try {
    const [body, signature] = token.split(".");
    if (!body || !signature) return null;

    const valid = await crypto.subtle.verify(
      "HMAC",
      await importKey(secret),
      fromBase64Url(signature),
      encoder.encode(body)
    );
    if (!valid) return null;

    const payload = JSON.parse(decoder.decode(fromBase64Url(body))) as Record<
      string,
      unknown
    >;
    const role = z.enum(MembershipRole).safeParse(payload.role);

    if (
      typeof payload.sub !== "string" ||
      typeof payload.room !== "string" ||
      typeof payload.org !== "string" ||
      !role.success ||
      typeof payload.exp !== "number" ||
      payload.exp <= Date.now()
    ) {
      return null;
    }

    return {
      sub: payload.sub,
      room: payload.room,
      org: payload.org,
      role: role.data,
      exp: payload.exp,
    };
  } catch {
    // Malformed base64 or JSON is just an invalid token.
    return null;
  }
}
