import { NextResponse } from "next/server";
import { z } from "zod";

// The catch block the JSON routes share, with the same split as the register route.
// A body that is not JSON, or input that fails the schema, is the caller's mistake: 400.
// Anything else is ours, so it is logged on the server and the client gets a plain 500.
export function errorResponse(err: unknown, message: string) {
  if (err instanceof z.ZodError || err instanceof SyntaxError) {
    return NextResponse.json({ error: "Invalid input." }, { status: 400 });
  }
  console.error(err);
  return NextResponse.json({ error: message }, { status: 500 });
}
