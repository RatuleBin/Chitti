import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * ICE servers for the browser (calls and screen sharing). A TURN relay can be added without a
 * rebuild through the environment, which is what makes a call work between two strict networks:
 *   TURN_URL=turn:turn.example.com:3478  TURN_USERNAME=...  TURN_CREDENTIAL=...
 */
export async function GET() {
  const stun = (process.env.STUN_URL || "stun:stun.l.google.com:19302").split(",").map((s) => s.trim()).filter(Boolean);
  const turn = (process.env.TURN_URL || "").split(",").map((s) => s.trim()).filter(Boolean);
  const iceServers: RTCIceServerConfig[] = stun.map((urls) => ({ urls }));
  if (turn.length) {
    iceServers.push({
      urls: turn,
      username: process.env.TURN_USERNAME || "",
      credential: process.env.TURN_CREDENTIAL || "",
    });
  }
  return NextResponse.json({ iceServers, hasTurn: turn.length > 0 });
}

type RTCIceServerConfig = { urls: string | string[]; username?: string; credential?: string };
