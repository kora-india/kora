import { NextRequest } from "next/server";
import { clientIpFromHeaders } from "@schoolos/utils";

// The rules live in @schoolos/utils (client-ip.ts), shared with the teacher app.
export { clientIpFromHeaders };

/** The client's IP address, for rate limits (sec 9). */
export function getClientIp(req: Request | NextRequest): string {
  return clientIpFromHeaders(req.headers);
}
