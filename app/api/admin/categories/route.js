import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { query, tableColumns } from "@/lib/db";
import { idFromRequest, readJson, requireAdmin, text } from "@/lib/admin-api";

export const dynamic = "force-dynamic";

function revalidateCatalogue() {
  revalidatePath("/admin/categories");
  revalidatePath("/diversified-products");
  revalidatePath("/diversified-products/[category]", "page");
  revalidatePath("/products");
  revalidatePath("/products/[category]", "page");
}

async function getCategoryGroupColumn() {
  const rows = await query("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_categories'");
  const columns = new Set(rows.map((row) => row.COLUMN_NAME));
  if (columns.has("navigation_group")) return "navigation_group";
  if (columns.has("category_group")) return "category_group";
  throw new Error("product_categories has no category group column");
}
export async function GET() {
  const denied = await requireAdmin();
  if (denied) return denied;
  try {
    const column = await getCategoryGroupColumn();
    return NextResponse.json(
      await query(`SELECT id,slug,name,${column} AS category_group,sort_order FROM product_categories ORDER BY ${column},sort_order,name`),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Could not load categories:", error);
    return NextResponse.json({ message: "Categories could not be loaded." }, { status: 500 });
  }
}

export async function POST(request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  const body = parsed.data || {};
  const values = [
    text(body.slug, 255),
    text(body.name, 255),
    text(body.category_group || body.group, 30),
    Number(body.sort_order || 0),
  ];
  if (!values[0] || !values[1] || !["core", "diversified"].includes(values[2])) {
    return NextResponse.json({ message: "Valid slug, name, and category group are required." }, { status: 400 });
  }
  try {
    const column = await getCategoryGroupColumn();
    const result = await query(
      `INSERT INTO product_categories (slug,name,${column},sort_order) VALUES (?,?,?,?)`,
      values,
    );
    revalidateCatalogue();
    return NextResponse.json({ id: result.insertId, ...body }, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Could not create category:", error);
    return NextResponse.json({ message: "Category could not be created." }, { status: 500 });
  }
}

export async function PUT(request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const parsed = await readJson(request);
  if (parsed.response) return parsed.response;
  const body = parsed.data || {};
  const id = Number(body.id);
  const values = [
    text(body.slug, 255),
    text(body.name, 255),
    text(body.category_group || body.group, 30),
    Number(body.sort_order || 0),
  ];
  if (!Number.isInteger(id) || id < 1 || !values[0] || !values[1] || !["core", "diversified"].includes(values[2])) {
    return NextResponse.json({ message: "Valid category and fields are required." }, { status: 400 });
  }
  try {
    const column = await getCategoryGroupColumn();
    const existing = await query(
      `SELECT id,name FROM product_categories WHERE id=? LIMIT 1`,
      [id],
    );
    if (!existing.length) return NextResponse.json({ message: "Category not found." }, { status: 404 });

    await query(
      `UPDATE product_categories SET slug=?,name=?,${column}=?,sort_order=? WHERE id=?`,
      [...values, id],
    );

    const productColumns = await tableColumns("products");
    if (productColumns.has("category_id")) {
      await query(
        "UPDATE products SET category=? WHERE category_id=? OR (category_id IS NULL AND category=?)",
        [values[1], id, existing[0].name],
      );
    } else if (productColumns.has("category")) {
      await query("UPDATE products SET category=? WHERE category=?", [values[1], existing[0].name]);
    }

    const [updated] = await query(
      `SELECT id,slug,name,${column} AS category_group,sort_order FROM product_categories WHERE id=?`,
      [id],
    );
    revalidateCatalogue();
    return NextResponse.json(updated, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not update category:", error);
    return NextResponse.json({ message: "Category could not be updated." }, { status: 500 });
  }
}

export async function DELETE(request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const id = idFromRequest(request);
  if (!id) return NextResponse.json({ message: "A valid category is required." }, { status: 400 });
  try {
    const result = await query("DELETE FROM product_categories WHERE id=?", [id]);
    if (!result.affectedRows) return NextResponse.json({ message: "Category not found." }, { status: 404 });
    revalidateCatalogue();
    return NextResponse.json({ deleted: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not delete category:", error);
    return NextResponse.json({ message: "Category could not be deleted." }, { status: 500 });
  }
}
