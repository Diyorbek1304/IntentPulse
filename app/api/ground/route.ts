import { NextResponse } from "next/server";
import { groundCategory } from "@/lib/tavily";

export async function POST(request: Request) {
  try {
    const { category } = await request.json();

    if (!category || typeof category !== "string") {
      return NextResponse.json(
        { error: "Missing or invalid 'category'" },
        { status: 400 }
      );
    }

    const results = await groundCategory(category);
    return NextResponse.json({ results });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Grounding failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
