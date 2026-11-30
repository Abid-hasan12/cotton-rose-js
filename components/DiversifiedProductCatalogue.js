"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

export default function DiversifiedProductCatalogue() {
  const searchParams = useSearchParams();
  const requestedGroup = searchParams.get("category");
  const [activeGroup, setActiveGroup] = useState(requestedGroup || "All");
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [error, setError] = useState("");
  const visibleProducts = useMemo(
    () => activeGroup === "All" ? products : products.filter((product) => product.category?.slug === activeGroup),
    [activeGroup, products],
  );

  useEffect(() => {
    async function loadProducts() {
      try {
        const [productResponse, navigationResponse] = await Promise.all([
          fetch("/api/products?group=diversified&limit=100", { cache: "no-store" }),
          fetch("/api/navigation", { cache: "no-store" }),
        ]);
        const [productResult, navigationResult] = await Promise.all([
          productResponse.json(),
          navigationResponse.json(),
        ]);
        if (!productResponse.ok) throw new Error(productResult.error || "Could not load diversified products.");
        if (!navigationResponse.ok) throw new Error(navigationResult.error || "Could not load product categories.");
        if (!Array.isArray(productResult.data) || !Array.isArray(navigationResult.data?.diversified)) {
          throw new Error("The diversified catalogue response was invalid.");
        }
        setProducts(productResult.data);
        setCategories(navigationResult.data.diversified);
      } catch (loadError) {
        setError(loadError.message);
      }
    }
    loadProducts();
  }, []);

  useEffect(() => {
    const category = categories.find((item) => item.slug === requestedGroup || item.name.toLowerCase() === requestedGroup?.toLowerCase());
    setActiveGroup(category?.slug || "All");
  }, [categories, requestedGroup]);

  return (
    <div>
      {error && <p className="portfolio-message" role="alert">{error}</p>}
      {!error && (!products.length || !categories.length) && <p className="portfolio-message">Loading diversified products...</p>}
      <div className="mb-10 flex flex-wrap justify-center gap-2" role="toolbar" aria-label="Filter diversified product lines">
        {[{ slug: "All", name: "All" }, ...categories].map((group) => (
          <button
            type="button"
            key={group.slug}
            onClick={() => setActiveGroup(group.slug)}
            aria-pressed={activeGroup === group.slug}
            className={`rounded-full border px-5 py-2.5 text-sm font-bold transition-all duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold focus-visible:ring-offset-2 ${activeGroup === group.slug ? "border-brand-navy bg-brand-navy text-white shadow-lg" : "border-brand-navy/10 bg-white text-brand-navy hover:-translate-y-0.5 hover:border-brand-gold hover:text-brand-gold"}`}
          >
            {group.name}
          </button>
        ))}
      </div>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-live="polite">
        {visibleProducts.map((product) => (
          <Link
            href={`/diversified-products/${product.slug}`}
            key={product.slug}
            className="group relative isolate min-h-72 overflow-hidden rounded-2xl bg-brand-navy shadow-product-card transition-all duration-500 hover:-translate-y-2 hover:shadow-product-card-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold focus-visible:ring-offset-4"
          >
            {product.image?.url && <Image src={product.image.url} alt={product.image.alt || product.name} fill sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw" className="object-cover transition duration-700 ease-out group-hover:scale-105" />}
            <div className="absolute inset-0 bg-gradient-to-t from-brand-navy via-brand-navy/30 to-transparent transition-colors duration-500 group-hover:via-brand-navy/45" />
            <div className="absolute inset-x-0 bottom-0 p-6">
              <div className="mb-3 flex items-center justify-between text-xs font-bold uppercase tracking-[0.16em] text-brand-gold"><span>{product.category?.name}</span><span>{String(product.sort_order).padStart(2, "0")}</span></div>
              <h3 className="text-xl font-bold text-white">{product.name}</h3>
              <div className="mt-3 flex items-center gap-2 text-sm font-semibold text-white/80 transition-colors group-hover:text-brand-gold">View product references <span aria-hidden="true" className="transition-transform duration-300 group-hover:translate-x-1">→</span></div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
