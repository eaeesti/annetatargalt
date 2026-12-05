import type { NextRequest } from "next/server";
import { relay, strapiAdmin } from "../../../../../lib/api";

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  return relay(
    await strapiAdmin(
      `/api/admin-panel/gifts/${encodeURIComponent(id)}/called`,
      { method: "POST" },
    ),
  );
}
