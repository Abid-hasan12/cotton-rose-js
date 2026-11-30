import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MIME_TYPES = new Map([
  [".gif", "image/gif"],
  [".jpeg", "image/jpeg"],
  [".jpg", "image/jpeg"],
  [".png", "image/png"],
  [".webp", "image/webp"],
]);

export async function GET(_request, { params }) {
  const { filename } = await params;
  const extension = path.extname(filename || "").toLowerCase();
  if (!filename || path.basename(filename) !== filename || !MIME_TYPES.has(extension)) {
    return NextResponse.json({ error: "Image not found." }, { status: 404 });
  }

  try {
    const image = await readFile(path.join(process.cwd(), "public", "uploads", filename));
    return new Response(image, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": MIME_TYPES.get(extension),
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error.code === "ENOENT") {
      return NextResponse.json({ error: "Image not found." }, { status: 404 });
    }
    console.error("Could not read uploaded image:", error);
    return NextResponse.json({ error: "Image could not be loaded." }, { status: 500 });
  }
}
