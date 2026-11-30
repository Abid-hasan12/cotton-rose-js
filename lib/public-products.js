import { query, tableColumns } from "@/lib/db";

const slugify = (value) => String(value || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const fallbackProductImage = "/images/product-placeholder-1.svg";
const productImageFiles = new Set([
  "activewear.jpg",
  "denim.jpg",
  "knitwear.jpg",
  "outerwear.jpg",
  "product-range.jpg",
  "swimwear.jpg",
  "sweaters.jpg",
  "woven-shirts.jpg",
  "workwear.jpg",
]);
const publicImageFiles = new Set([
  "images/bappa-paul.jpeg",
  "images/banner.jpeg",
  "images/banner2.png",
  "images/md-khairul-islam.jpeg",
  "images/md-zahidul-slam.jpeg",
  "images/product-placeholder-1.svg",
  "images/product-placeholder-2.svg",
  "images/product-placeholder-3.svg",
  "images/product-placeholder-4.svg",
  "images/products/activewear.jpg",
  "images/products/denim.jpg",
  "images/products/knitwear.jpg",
  "images/products/outerwear.jpg",
  "images/products/product-range.jpg",
  "images/products/swimwear.jpg",
  "images/products/sweaters.jpg",
  "images/products/woven-shirts.jpg",
  "images/products/workwear.jpg",
  "images/s-m-mujibur-rahman.jpeg",
]);

export function publicImageUrl(value) {
  if (!value) return null;
  const url = String(value).trim().replace(/\\/g, "/");
  if (!url) return null;
  if (/^(?:https?:)?\/\//i.test(url)) return url;

  const relativePath = url.replace(/^\/+/, "").replace(/^public\//i, "");
  const uploadPath = relativePath.replace(/^api\//i, "");
  if (/^uploads\//i.test(uploadPath)) {
    const filename = uploadPath.slice("uploads/".length);
    if (/^[^/]+$/.test(filename) && /\.(?:gif|jpe?g|png|webp)$/i.test(filename)) {
      return `/api/uploads/${encodeURIComponent(filename)}`;
    }
    return fallbackProductImage;
  }

  const productPath = relativePath.match(/^products\/([^/]+)$/i);
  if (productPath) {
    const filename = productPath[1].toLowerCase();
    return productImageFiles.has(filename) ? `/images/products/${filename}` : fallbackProductImage;
  }
  if (/^images\//i.test(relativePath)) {
    return publicImageFiles.has(relativePath.toLowerCase()) ? `/${relativePath.toLowerCase()}` : fallbackProductImage;
  }
  return fallbackProductImage;
}

export async function getPublicProducts({ group, category, search, page, limit }) {
  const conditions = [];
  const values = [];
  let categoryJoin = "LEFT JOIN product_categories pc ON pc.name = p.category";
  let categoryGroupColumn = "navigation_group";
  let productColumns;

  const [columns, categoryColumns] = await Promise.all([
    tableColumns("products"),
    tableColumns("product_categories"),
  ]);
  productColumns = columns;
  if (productColumns.has("category_id")) {
    categoryJoin = "LEFT JOIN product_categories pc ON (pc.id = p.category_id OR (p.category_id IS NULL AND pc.name = p.category))";
  }
  if (categoryColumns.has("navigation_group")) {
    categoryGroupColumn = "navigation_group";
  } else if (categoryColumns.has("category_group")) {
    categoryGroupColumn = "category_group";
  } else {
    throw new Error("product_categories has no navigation or category group column");
  }

  if (group) {
    conditions.push(`pc.${categoryGroupColumn} = ?`);
    values.push(group);
  }
  if (category) {
    conditions.push("(LOWER(pc.name) = ? OR LOWER(REPLACE(pc.slug, 'core-', '')) = ? OR pc.slug = ?)");
    values.push(category, category, `core-${category}`);
  }
  if (search) {
    conditions.push("(p.title LIKE ? OR p.description LIKE ? OR p.category LIKE ?)");
    const term = `%${search}%`;
    values.push(term, term, term);
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const offset = (page - 1) * limit;

  const countRows = await query(
    `SELECT COUNT(*) AS total
     FROM products p
     ${categoryJoin}
     ${where}`,
    values,
  );
  const rows = await query(
    `SELECT p.id, p.title AS name, p.description AS summary, p.image_url,
            p.category, pc.slug AS category_slug,
            COALESCE(pc.name, p.category) AS category_name,
            pc.${categoryGroupColumn} AS category_group,
            ${productColumns.has("offerings_json") ? "p.offerings_json AS offerings" : "NULL AS offerings"},
            ${productColumns.has("materials_json") ? "p.materials_json AS materials" : "NULL AS materials"},
            ${productColumns.has("options_json") ? "p.options_json AS options" : "NULL AS options"},
            ${productColumns.has("sort_order") ? "p.sort_order" : "0 AS sort_order"}
     FROM products p
     ${categoryJoin}
     ${where}
     ORDER BY ${productColumns.has("sort_order") ? "p.sort_order, " : ""}p.id
     LIMIT ? OFFSET ?`,
    [...values, limit, offset],
  );

  const imageRows = rows.length
    ? await query(
      `SELECT pi.id, pi.product_id, ma.public_url AS url,
              COALESCE(pi.alt_text, ma.alt_text) AS alt,
              pi.image_role, pi.sort_order
       FROM product_images pi
       INNER JOIN media_assets ma ON ma.id = pi.media_id
       WHERE pi.product_id IN (${rows.map(() => "?").join(",")})
         AND ma.public_url IS NOT NULL AND ma.public_url <> ''
       ORDER BY CASE WHEN pi.image_role = 'main' THEN 0 ELSE 1 END, pi.sort_order, pi.id`,
      rows.map((row) => row.id),
    )
    : [];
  const imagesByProduct = new Map();
  for (const image of imageRows) {
    const images = imagesByProduct.get(image.product_id) || [];
    images.push({ ...image, url: publicImageUrl(image.url) });
    imagesByProduct.set(image.product_id, images);
  }
  const total = Number(countRows[0]?.total || 0);
  const parseArray = (value) => {
    try {
      const parsed = typeof value === "string" ? JSON.parse(value) : value;
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  };
  return {
    data: rows.map((row) => {
      const images = imagesByProduct.get(row.id) || [];
      const image = images[0] || (row.image_url ? { url: publicImageUrl(row.image_url), alt: row.name } : null);
      return {
        ...row,
        slug: slugify(row.name),
        offerings: parseArray(row.offerings),
        materials: parseArray(row.materials),
        options: parseArray(row.options),
        category: {
          slug: row.category_slug || slugify(row.category_name),
          name: row.category_name,
          group: row.category_group || row.category_name,
        },
        image,
        images,
        image_url: undefined,
      };
    }),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}
