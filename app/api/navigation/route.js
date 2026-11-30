import { query, tableColumns } from "@/lib/db";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const columns = await tableColumns("product_categories");
    const groupColumn = columns.has("navigation_group")
      ? "navigation_group"
      : columns.has("category_group")
        ? "category_group"
        : null;
    if (!groupColumn) {
      throw new Error("product_categories has no navigation or category group column");
    }
    const rows = await query(
      `SELECT slug, name, ${groupColumn} AS \`group\`, sort_order
       FROM product_categories
       ORDER BY ${groupColumn}, sort_order, name`,
    );
    return NextResponse.json({
      data: {
        core: rows.filter((row) => row.group === "core"),
        diversified: rows.filter((row) => row.group === "diversified"),
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Failed to fetch navigation:", error);
    return NextResponse.json(
      { error: "Product categories could not be loaded." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
