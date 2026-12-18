import { NextResponse } from "next/server";
import { userClient } from "@/lib/supabase/server";

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  const url = new URL(req.url);
  if (origin && origin !== url.origin) return new Response("Forbidden", { status: 403 });
  const supabase = await userClient();
  await supabase.auth.signOut();
  return NextResponse.redirect(new URL("/", url.origin), { status: 303 });
}
