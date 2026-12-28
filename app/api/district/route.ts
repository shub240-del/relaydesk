import { workspace } from "@/lib/api";
import type { NextRequest } from "next/server";
export const maxDuration = 45;
export function GET(req: NextRequest) {
  return workspace(req, true);
}
export const POST = GET;
