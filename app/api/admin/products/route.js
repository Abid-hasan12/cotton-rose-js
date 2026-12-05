import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { query, withTransaction } from "@/lib/db";
import { adminJson, idFromRequest, jsonValue, readJson, requireAdmin, text } from "@/lib/admin-api";

export const dynamic = "force-dynamic";

function revalidateCatalogue() {
  revalidatePath("/admin/categories");
  revalidatePath("/diversified-products");
  revalidatePath("/diversified-products/[category]", "page");
  revalidatePath("/products");
  revalidatePath("/products/[category]", "page");
}

const IMAGE_ROLE = Object.freeze({ MAIN: "main", GALLERY: "gallery" });

const slugify = (value) => String(value || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const isInputError = (error) => error?.status === 400;

function inputError(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function statusForError(error) {
  return Number.isInteger(error?.status) ? error.status : 500;
}

async function categoryGroupColumn(execute = query) {
  const rows = await execute("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_categories'");
  const columns = new Set(rows.map((row) => row.COLUMN_NAME));
  if (columns.has("navigation_group")) return "navigation_group";
  if (columns.has("category_group")) return "category_group";
  throw new Error("product_categories has no category group column");
}

async function resolveCategory(body, execute = query) {
  const categoryId = Number(body.category_id || body.categoryId);
  if (Number.isInteger(categoryId) && categoryId > 0) {
    const rows = await execute("SELECT id,name FROM product_categories WHERE id=? LIMIT 1", [categoryId]);
    return rows[0] || null;
  }

  const name = text(body.category || body.category_name, 255);
  const group = text(body.category_group || body.group || "core", 30).toLowerCase();
  if (!name || !["core", "diversified"].includes(group)) return null;

  const groupColumn = await categoryGroupColumn(execute);
  const existing = await execute(
    `SELECT id,name FROM product_categories WHERE LOWER(name)=LOWER(?) AND ${groupColumn}=? LIMIT 1`,
    [name, group],
  );
  if (existing.length) return existing[0];

  const baseSlug = `${group}-${slugify(name) || "category"}`;
  let slug = baseSlug;
  let suffix = 2;
  while (true) {
    const slugRows = await execute(
      `SELECT id,name,${groupColumn} AS category_group FROM product_categories WHERE slug=? LIMIT 1`,
      [slug],
    );
    if (!slugRows.length) break;
    if (
      slugRows[0].name.toLowerCase() === name.toLowerCase() &&
      slugRows[0].category_group === group
    ) return slugRows[0];
    slug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  const result = await execute(
    `INSERT INTO product_categories (slug,name,${groupColumn},sort_order) VALUES (?,?,?,0)`,
    [slug, name, group],
  );
  return { id: result.insertId, name };
}

async function ensureMedia(url, alt, execute = query) {
  if (!url) return null;
  const existing = await execute("SELECT id FROM media_assets WHERE public_url=? LIMIT 1", [url]);
  if (existing.length) return existing[0].id;
  const filename = url.split("/").pop() || "image";
  const result = await execute(
    "INSERT INTO media_assets (storage_key,public_url,original_filename,mime_type,file_size,alt_text) VALUES (?,?,?,?,0,?)",
    [url, url, filename, "image/jpeg", alt || null],
  );
  return result.insertId;
}

async function saveGallery(productId, gallery, mainImageUrl, mainImageAlt, execute = query) {
  if (gallery !== undefined && (!Array.isArray(gallery) || gallery.length > 100)) {
    throw inputError("Invalid product gallery.");
  }
  const existingGallery = gallery === undefined
    ? await execute(
      `SELECT ma.public_url AS url, pi.alt_text AS alt
       FROM product_images pi
       INNER JOIN media_assets ma ON ma.id=pi.media_id
       WHERE pi.product_id=? ORDER BY pi.sort_order,pi.id`,
      [productId],
    )
    : gallery;
  const imageRows = [];
  const seenUrls = new Set();
  if (mainImageUrl) {
    imageRows.push({ url: mainImageUrl, alt: mainImageAlt, role: IMAGE_ROLE.MAIN, sortOrder: 0 });
    seenUrls.add(mainImageUrl);
  }
  for (const [index, image] of existingGallery.entries()) {
    const url = text(image?.url || image?.src || image, 2000000);
    if (!url) throw inputError("Product gallery images require a URL.");
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);
    imageRows.push({ url, alt: text(image?.alt, 255), role: IMAGE_ROLE.GALLERY, sortOrder: index + 1 });
  }

  const existingRows = await execute(
    `SELECT pi.id,pi.media_id,pi.alt_text,pi.image_role,pi.sort_order
     FROM product_images pi
     WHERE pi.product_id=?`,
    [productId],
  );
  for (const image of imageRows) {
    const mediaId = await ensureMedia(image.url, image.alt, execute);
    if (!mediaId) continue;
    const existingIndex = existingRows.findIndex(
      (row) => row.media_id === mediaId && row.image_role === image.role,
    );
    if (existingIndex !== -1) {
      const [existing] = existingRows.splice(existingIndex, 1);
      await execute(
        "UPDATE product_images SET alt_text=?,image_role=?,sort_order=? WHERE id=?",
        [image.alt || null, image.role, image.sortOrder, existing.id],
      );
    } else {
      await execute(
        "INSERT INTO product_images (product_id,media_id,alt_text,image_role,sort_order) VALUES (?,?,?,?,?)",
        [productId, mediaId, image.alt || null, image.role, image.sortOrder],
      );
    }
  }
  if (existingRows.length) {
    await execute(
      `DELETE FROM product_images WHERE product_id=? AND id IN (${existingRows.map(() => "?").join(",")})`,
      [productId, ...existingRows.map((row) => row.id)],
    );
  }
}

async function product(id, execute = query) {
  const [categoryColumns, productColumns] = await Promise.all([
    execute("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_categories'"),
    execute("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products'"),
  ]);
  const categoryColumnNames = new Set(categoryColumns.map((row) => row.COLUMN_NAME));
  const productColumnNames = new Set(productColumns.map((row) => row.COLUMN_NAME));
  const categoryGroupColumn = categoryColumnNames.has("navigation_group")
    ? "navigation_group"
    : categoryColumnNames.has("category_group")
      ? "category_group"
      : null;
  if (!categoryGroupColumn) {
    throw new Error("product_categories has no category or navigation group column");
  }
  const categoryJoin = productColumnNames.has("category_id")
    ? "LEFT JOIN product_categories pc ON (pc.id = p.category_id OR (p.category_id IS NULL AND pc.name = p.category))"
    : "LEFT JOIN product_categories pc ON pc.name = p.category";
  const productExtra = {
    offerings: productColumnNames.has("offerings_json") ? "p.offerings_json" : null,
    materials: productColumnNames.has("materials_json") ? "p.materials_json" : null,
    options: productColumnNames.has("options_json") ? "p.options_json" : null,
    sort: productColumnNames.has("sort_order") ? "p.sort_order" : null,
  };
  const extraSelect = [
    productExtra.offerings ? `${productExtra.offerings} AS offerings` : "NULL AS offerings",
    productExtra.materials ? `${productExtra.materials} AS materials` : "NULL AS materials",
    productExtra.options ? `${productExtra.options} AS options` : "NULL AS options",
    productExtra.sort ? `${productExtra.sort} AS sort_order` : "0 AS sort_order",
  ].join(",");
  const rows = await execute(
    `SELECT p.id,p.title AS name,p.category AS category_name,p.description AS summary,p.image_url,
            pc.id AS category_id,pc.slug,pc.${categoryGroupColumn} AS category_group,
            ${extraSelect}
     FROM products p ${categoryJoin} WHERE p.id=?`,
    [id],
  );
  if (!rows.length) return null;
  const images = await execute(
    `SELECT pi.id,ma.public_url AS url,pi.alt_text AS alt,pi.sort_order
     FROM product_images pi LEFT JOIN media_assets ma ON ma.id=pi.media_id
     WHERE pi.product_id=?
     ORDER BY CASE WHEN pi.image_role = 'main' THEN 0 ELSE 1 END,pi.sort_order,pi.id`,
    [id],
  );
  const parseArray = (value) => {
    try {
      const parsed = typeof value === "string" ? JSON.parse(value) : value;
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  };
  return {
    ...rows[0],
    slug: rows[0].slug || slugify(rows[0].name),
    offerings: parseArray(rows[0].offerings),
    materials: parseArray(rows[0].materials),
    options: parseArray(rows[0].options),
    images,
  };
}

export async function GET() {
  const denied = await requireAdmin(); if (denied) return denied;
  try {
    const [categoryColumns, productColumns] = await Promise.all([
      query("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_categories'"),
      query("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products'"),
    ]);
    const categoryColumnNames = new Set(categoryColumns.map((row) => row.COLUMN_NAME));
    const productColumnNames = new Set(productColumns.map((row) => row.COLUMN_NAME));
    const categoryGroupColumn = categoryColumnNames.has("navigation_group")
      ? "navigation_group"
      : categoryColumnNames.has("category_group")
        ? "category_group"
        : null;
    if (!categoryGroupColumn) {
      throw new Error("product_categories has no category or navigation group column");
    }
    const categoryJoin = productColumnNames.has("category_id")
      ? "LEFT JOIN product_categories pc ON (pc.id = p.category_id OR (p.category_id IS NULL AND pc.name = p.category))"
      : "LEFT JOIN product_categories pc ON pc.name = p.category";
    const extraSelect = [
      productColumnNames.has("offerings_json") ? "p.offerings_json AS offerings" : "NULL AS offerings",
      productColumnNames.has("materials_json") ? "p.materials_json AS materials" : "NULL AS materials",
      productColumnNames.has("options_json") ? "p.options_json AS options" : "NULL AS options",
      productColumnNames.has("sort_order") ? "p.sort_order" : "0 AS sort_order",
    ].join(",");
    const rows = await query(
      `SELECT p.id,p.title AS name,p.category,p.description AS summary,p.image_url,
              pc.id AS category_id,pc.slug,pc.${categoryGroupColumn} AS category_group,
              COALESCE(pc.name,p.category) AS category_name,
              ${extraSelect}
       FROM products p ${categoryJoin}
       ORDER BY pc.${categoryGroupColumn},${productColumnNames.has("sort_order") ? "p.sort_order," : ""}p.id,p.title`,
    );
    if (!rows.length) return NextResponse.json([], { headers: { "Cache-Control": "no-store" } });
    const images = await query(
      `SELECT pi.product_id,pi.id,ma.public_url AS url,
              COALESCE(pi.alt_text,ma.alt_text) AS alt,pi.image_role,pi.sort_order
       FROM product_images pi LEFT JOIN media_assets ma ON ma.id=pi.media_id
       ORDER BY CASE WHEN pi.image_role = 'main' THEN 0 ELSE 1 END,pi.sort_order,pi.id`,
    );
    const parseArray = (value) => {
      try {
        const parsed = typeof value === "string" ? JSON.parse(value) : value;
        return Array.isArray(parsed) ? parsed : [];
      } catch { return []; }
    };
    return NextResponse.json(rows.map((row) => ({
      ...row,
      slug: row.slug || slugify(row.name),
      offerings: parseArray(row.offerings),
      materials: parseArray(row.materials),
      options: parseArray(row.options),
      images: images.filter((image) => image.product_id === row.id).map(({ product_id, ...image }) => image),
    })), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load products:", error);
    return NextResponse.json({ message: "Products could not be loaded." }, { status: 500 });
  }
}

export async function POST(request) {
  const denied = await requireAdmin(); if (denied) return denied;
  const parsed = await readJson(request); if (parsed.response) return parsed.response;
  const body = parsed.data || {};
  const name = text(body.name || body.title, 255);
  const summary = text(body.summary || body.description, 10000);
  const imageUrl = text(body.image_url, 2000000);
  if (!name || !summary || !imageUrl) return adminJson({ message: "Name, category, summary, and image URL are required." }, { status: 400 });
  try {
    const createdProduct = await withTransaction(async (execute) => {
      const category = await resolveCategory(body, execute);
      if (!category) throw inputError("A valid category is required.");
      const productSlugs = await execute("SELECT id,title FROM products");
      if (!slugify(name)) throw inputError("The product name must contain letters or numbers to form a URL slug.");
      if (productSlugs.some((item) => slugify(item.title) === slugify(name))) {
        throw inputError("A product with the same URL slug already exists.");
      }

      const productColumnRows = await execute("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products'");
      const productColumns = new Set(productColumnRows.map((row) => row.COLUMN_NAME));
      const columns = ["title", "category", "description", "image_url"];
      const values = [name, category.name, summary, imageUrl];
      if (productColumns.has("category_id")) {
        columns.splice(2, 0, "category_id");
        values.splice(2, 0, category.id);
      }
      const extraColumns = [];
      const extraValues = [];
      if (productColumns.has("offerings_json")) { extraColumns.push("offerings_json"); extraValues.push(jsonValue(body.offerings)); }
      if (productColumns.has("materials_json")) { extraColumns.push("materials_json"); extraValues.push(jsonValue(body.materials)); }
      if (productColumns.has("options_json")) { extraColumns.push("options_json"); extraValues.push(jsonValue(body.options)); }
      if (productColumns.has("sort_order")) { extraColumns.push("sort_order"); extraValues.push(Number(body.sort_order || 0)); }
      columns.push(...extraColumns);
      values.push(...extraValues);
      const result = await execute(
        `INSERT INTO products (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})`,
        values,
      );
      await saveGallery(result.insertId, body.gallery, imageUrl, text(body.image_alt, 255), execute);
      return product(result.insertId, execute);
    });
    revalidateCatalogue();
    return adminJson(createdProduct, {
      status: 201,
    });
  } catch (error) {
    console.error("Could not create product:", error);
    const message = error instanceof Error ? error.message : String(error);
    const body = { message };
    if (typeof error?.code === "string") body.code = error.code;
    return adminJson(body, { status: isInputError(error) ? 400 : 500 });
  }
}

export async function PUT(request) {
  const denied = await requireAdmin(); if (denied) return denied;
  const parsed = await readJson(request); if (parsed.response) return parsed.response;
  const body = parsed.data || {};
  const id = Number(body.id);
  if (!Number.isInteger(id) || id < 1) return adminJson({ message: "A valid product is required." }, { status: 400 });
  const name = text(body.name || body.title, 255);
  const summary = text(body.summary || body.description, 10000);
  const imageUrl = text(body.image_url, 2000000);
  if (!name || !summary || !imageUrl) return adminJson({ message: "Name, category, summary, and image URL are required." }, { status: 400 });
  try {
    const updatedProduct = await withTransaction(async (execute) => {
      const existing = await execute("SELECT id FROM products WHERE id=? LIMIT 1", [id]);
      if (!existing.length) {
        const error = new Error("Product not found.");
        error.status = 404;
        throw error;
      }
      const category = await resolveCategory(body, execute);
      if (!category) throw inputError("A valid category is required.");
      const productSlugs = await execute("SELECT id,title FROM products WHERE id<>?", [id]);
      if (!slugify(name)) throw inputError("The product name must contain letters or numbers to form a URL slug.");
      if (productSlugs.some((item) => slugify(item.title) === slugify(name))) {
        const error = new Error("A product with the same URL slug already exists.");
        error.status = 409;
        throw error;
      }

      const productColumnRows = await execute("SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products'");
      const productColumns = new Set(productColumnRows.map((row) => row.COLUMN_NAME));
      const assignments = ["title=?", "category=?", "description=?", "image_url=?"];
      const values = [name, category.name, summary, imageUrl];
      if (productColumns.has("category_id")) {
        assignments.splice(2, 0, "category_id=?");
        values.splice(2, 0, category.id);
      }
      if (productColumns.has("offerings_json")) { assignments.push("offerings_json=?"); values.push(jsonValue(body.offerings)); }
      if (productColumns.has("materials_json")) { assignments.push("materials_json=?"); values.push(jsonValue(body.materials)); }
      if (productColumns.has("options_json")) { assignments.push("options_json=?"); values.push(jsonValue(body.options)); }
      if (productColumns.has("sort_order")) { assignments.push("sort_order=?"); values.push(Number(body.sort_order || 0)); }
      await execute(
        `UPDATE products SET ${assignments.join(",")} WHERE id=?`,
        [...values, id],
      );
      await saveGallery(id, body.gallery, imageUrl, text(body.image_alt, 255), execute);
      return product(id, execute);
    });
    revalidateCatalogue();
    return adminJson(updatedProduct);
  } catch (error) {
    console.error("Could not update product:", error);
    const message = error instanceof Error ? error.message : String(error);
    const response = { message };
    if (typeof error?.code === "string") response.code = error.code;
    return adminJson(response, { status: statusForError(error) });
  }
}

export async function DELETE(request) {
  const denied = await requireAdmin(); if (denied) return denied;
  const id = idFromRequest(request);
  if (!id) return NextResponse.json({ message: "A valid product is required." }, { status: 400 });
  try {
    const result = await query("DELETE FROM products WHERE id=?", [id]);
    if (!result.affectedRows) return NextResponse.json({ message: "Product not found." }, { status: 404 });
    revalidateCatalogue();
    return NextResponse.json({ deleted: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not delete product:", error);
    return NextResponse.json({ message: "The product could not be deleted." }, { status: 500 });
  }
}
