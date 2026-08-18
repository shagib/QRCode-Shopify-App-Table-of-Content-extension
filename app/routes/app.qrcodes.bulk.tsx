import { useState, useCallback } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import { boundary } from "@shopify/shopify-app-react-router/server";

interface ProductItem {
  id: string;
  title: string;
  handle: string;
  variantId: string;
  image?: string;
  qrImage?: string;
  qrHandle?: string;
  generating?: boolean;
  // per-product discount
  discountType: "none" | "percentage" | "flat";
  discountValue: string;
}

type DiscountMode = "same" | "individual";

declare global {
  interface Window {
    shopify: {
      resourcePicker(options: {
        type: "product";
        action: "select";
        multiple?: boolean;
        filter?: { variants?: boolean };
        selectionIds?: Array<{
          id: string;
          variants?: Array<{ id: string }>;
        }>;
      }): Promise<any>;
    };
  }
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  return { shop: session.shop };
};

/* ─── Small reusable Discount Input Row ─── */
function DiscountRow({
  discountType,
  discountValue,
  onChange,
  compact = false,
}: {
  discountType: "none" | "percentage" | "flat";
  discountValue: string;
  onChange: (type: "none" | "percentage" | "flat", value: string) => void;
  compact?: boolean;
}) {
  const labelStyle: React.CSSProperties = {
    fontSize: compact ? "11px" : "13px",
    color: "#6d7175",
    marginBottom: "4px",
    display: "block",
  };
  const selectStyle: React.CSSProperties = {
    padding: compact ? "4px 6px" : "6px 10px",
    borderRadius: "6px",
    border: "1px solid #c9cccf",
    fontSize: compact ? "12px" : "13px",
    background: "white",
    cursor: "pointer",
    width: "100%",
  };
  const inputStyle: React.CSSProperties = {
    padding: compact ? "4px 6px" : "6px 10px",
    borderRadius: "6px",
    border: "1px solid #c9cccf",
    fontSize: compact ? "12px" : "13px",
    width: "100%",
    boxSizing: "border-box" as const,
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <div>
        <label style={labelStyle}>Discount Type</label>
        <select
          value={discountType}
          onChange={(e) =>
            onChange(e.target.value as "none" | "percentage" | "flat", discountValue)
          }
          style={selectStyle}
        >
          <option value="none">No Discount</option>
          <option value="percentage">Percentage (%)</option>
          <option value="flat">Flat Amount (৳)</option>
        </select>
      </div>
      {discountType !== "none" && (
        <div>
          <label style={labelStyle}>
            {discountType === "percentage" ? "Discount %" : "Amount (৳)"}
          </label>
          <input
            type="number"
            min="0"
            value={discountValue}
            onChange={(e) => onChange(discountType, e.target.value)}
            placeholder={discountType === "percentage" ? "e.g. 10" : "e.g. 50"}
            style={inputStyle}
          />
        </div>
      )}
    </div>
  );
}

export default function BulkQRCodePage() {
  useLoaderData<typeof loader>();

  const [products, setProducts] = useState<ProductItem[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [destination, setDestination] = useState<"product" | "cart">("product");

  // Discount mode
  const [discountMode, setDiscountMode] = useState<DiscountMode>("same");
  const [globalDiscountType, setGlobalDiscountType] = useState<"none" | "percentage" | "flat">("none");
  const [globalDiscountValue, setGlobalDiscountValue] = useState("");

  /* ── Resource Picker ── */
  const openResourcePicker = useCallback(async () => {
    const selected = await window.shopify.resourcePicker({
      type: "product",
      action: "select",
      multiple: true,
      filter: { variants: false },
    });
    if (!selected || selected.length === 0) return;

    const newProducts: ProductItem[] = selected.map((p) => ({
      id: p.id,
      title: p.title,
      handle: p.handle,
      variantId: p.variants[0]?.id ?? "",
      image: p.images[0]?.originalSrc,
      discountType: "none",
      discountValue: "",
    }));

    setProducts((prev) => {
      const existingIds = new Set(prev.map((p) => p.id));
      return [...prev, ...newProducts.filter((p) => !existingIds.has(p.id))];
    });
  }, []);

  const removeProduct = (id: string) =>
    setProducts((prev) => prev.filter((p) => p.id !== id));

  const updateProductDiscount = (
    id: string,
    type: "none" | "percentage" | "flat",
    value: string
  ) => {
    setProducts((prev) =>
      prev.map((p) =>
        p.id === id ? { ...p, discountType: type, discountValue: value } : p
      )
    );
  };

  /* ── Generate All ── */
  const generateAll = async () => {
    setIsGenerating(true);
    const updated = [...products];

    for (let i = 0; i < updated.length; i++) {
      updated[i] = { ...updated[i], generating: true };
      setProducts([...updated]);

      // Resolve which discount to use
      const dType =
        discountMode === "same" ? globalDiscountType : updated[i].discountType;
      const dValue =
        discountMode === "same" ? globalDiscountValue : updated[i].discountValue;

      try {
        const params = new URLSearchParams({
          title: updated[i].title,
          discountType: dType,
          discountValue: dValue,
        });
        const res = await fetch(`/app/qrcodes/generate-image?${params}`);
        if (!res.ok) throw new Error("Failed");
        const { image, handle } = (await res.json()) as {
          image: string;
          handle: string;
        };
        updated[i] = {
          ...updated[i],
          generating: false,
          qrImage: image,
          qrHandle: handle,
          discountType: dType,
          discountValue: dValue,
        };
      } catch {
        updated[i] = { ...updated[i], generating: false };
      }
      setProducts([...updated]);
    }
    setIsGenerating(false);
  };

  /* ── Download ZIP ── */
  const downloadAll = async () => {
    const generated = products.filter((p) => p.qrImage);
    if (!generated.length) return;
    setIsDownloading(true);
    try {
      const [{ default: JSZip }, { saveAs }] = await Promise.all([
        import("jszip"),
        import("file-saver"),
      ]);
      const zip = new JSZip();
      for (const product of generated) {
        if (!product.qrImage) continue;
        const base64 = product.qrImage.split(",")[1];
        const safeName = product.title.replace(/[^a-z0-9]/gi, "_").toLowerCase();
        zip.file(`${safeName}_qrcode.png`, base64, { base64: true });
      }
      const content = await zip.generateAsync({ type: "blob" });
      saveAs(content, "qrcodes_bulk.zip");
    } finally {
      setIsDownloading(false);
    }
  };

  const [isSaving, setIsSaving] = useState(false);
  const [hasSaved, setHasSaved] = useState(false);

  const saveAll = async () => {
    const itemsToSave = products.map((p) => ({
      title: p.title,
      productId: p.id,
      productVariantId: p.variantId,
      destination: destination as "product" | "cart" | "shop",
      discountType: discountMode === "same" ? globalDiscountType : p.discountType,
      discountValue: discountMode === "same" ? (globalDiscountValue ? parseFloat(globalDiscountValue) : 0) : (p.discountValue ? parseFloat(p.discountValue) : 0),
    }));

    setIsSaving(true);
    try {
      const res = await fetch("/app/qrcodes/bulk-save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: itemsToSave }),
      });
      if (!res.ok) throw new Error("Failed to save");
      setHasSaved(true);
      shopify.toast.show("Successfully saved to Dashboard!");
    } catch (e) {
      console.error(e);
      shopify.toast.show("Failed to save QR codes.", { isError: true });
    } finally {
      setIsSaving(false);
    }
  };

  const allGenerated = products.length > 0 && products.every((p) => p.qrImage);

  /* ─────────── UI ─────────── */
  return (
    <s-page heading="Bulk QR Code Generator">
      <s-link slot="secondary-actions" href="/app">
        ← Back to Dashboard
      </s-link>

      {/* ── Step 1: Select ── */}
      <s-section>
        <s-box paddingBlockEnd="base">
          <s-heading>Step 1: Select Products</s-heading>
          <s-paragraph>
            Pick multiple products to generate QR codes for all of them at once.
          </s-paragraph>
        </s-box>
        <s-stack direction="inline" gap="base" alignItems="center">
          <s-button id="pick-products-btn" variant="primary" onClick={openResourcePicker}>
            + Select Products
          </s-button>
          <span style={{ color: "#6d7175", fontSize: "14px" }}>
            {products.length} product{products.length !== 1 ? "s" : ""} selected
          </span>
        </s-stack>

        {/* Destination */}
        {products.length > 0 && (
          <div style={{ marginTop: "16px" }}>
            <p style={{ margin: "0 0 8px 0", fontSize: "13px", fontWeight: "600", color: "#202223" }}>
              Scan Destination
            </p>
            <div style={{ display: "flex", gap: "8px" }}>
              {(["product", "cart"] as const).map((d) => (
                <button
                  key={d}
                  id={`dest-${d}-btn`}
                  onClick={() => setDestination(d)}
                  style={{
                    padding: "6px 16px",
                    borderRadius: "6px",
                    border: `2px solid ${destination === d ? "#008060" : "#c9cccf"}`,
                    background: destination === d ? "#e3f1df" : "white",
                    color: destination === d ? "#008060" : "#6d7175",
                    cursor: "pointer",
                    fontWeight: "600",
                    fontSize: "13px",
                  }}
                >
                  {d === "product" ? "Product Page" : "Add to Cart"}
                </button>
              ))}
            </div>
          </div>
        )}
      </s-section>

      {/* ── Step 2: Discount Settings ── */}
      {products.length > 0 && (
        <s-section>
          <s-box paddingBlockEnd="base">
            <s-heading>Step 2: Discount Settings</s-heading>
          </s-box>

          {/* Mode Toggle */}
          <div style={{ display: "flex", gap: "10px", marginBottom: "20px" }}>
            {(["same", "individual"] as const).map((mode) => (
              <button
                key={mode}
                id={`discount-mode-${mode}`}
                onClick={() => setDiscountMode(mode)}
                style={{
                  padding: "8px 20px",
                  borderRadius: "8px",
                  border: `2px solid ${discountMode === mode ? "#2c6ecb" : "#c9cccf"}`,
                  background: discountMode === mode ? "#f0f5ff" : "white",
                  color: discountMode === mode ? "#2c6ecb" : "#6d7175",
                  cursor: "pointer",
                  fontWeight: "600",
                  fontSize: "13px",
                }}
              >
                {mode === "same" ? "🎯 Same Discount for All" : "🎛 Individual Discount per Product"}
              </button>
            ))}
          </div>

          {/* Global Discount (Same mode) */}
          {discountMode === "same" && (
            <div
              style={{
                background: "#f0f5ff",
                border: "1px solid #b5c9f5",
                borderRadius: "10px",
                padding: "16px",
                maxWidth: "340px",
              }}
            >
              <p style={{ margin: "0 0 12px 0", fontWeight: "600", fontSize: "13px", color: "#2c6ecb" }}>
                Apply this discount to ALL products:
              </p>
              <DiscountRow
                discountType={globalDiscountType}
                discountValue={globalDiscountValue}
                onChange={(type, value) => {
                  setGlobalDiscountType(type);
                  setGlobalDiscountValue(value);
                }}
              />
            </div>
          )}

          {discountMode === "individual" && (
            <p style={{ color: "#6d7175", fontSize: "13px", margin: 0 }}>
              Set each product's discount in Step 3 below.
            </p>
          )}
        </s-section>
      )}

      {/* ── Step 3: Generate ── */}
      {products.length > 0 && (
        <s-section>
          <s-box paddingBlockEnd="base">
            <s-heading>Step 3: Generate &amp; Download</s-heading>
          </s-box>

          {/* Product Grid */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
              gap: "16px",
              marginBottom: "24px",
            }}
          >
            {products.map((product) => {
              const effectiveType = discountMode === "same" ? globalDiscountType : product.discountType;
              const effectiveValue = discountMode === "same" ? globalDiscountValue : product.discountValue;
              const hasDiscount = effectiveType !== "none" && effectiveValue !== "";

              return (
                <div
                  key={product.id}
                  style={{
                    background: "white",
                    borderRadius: "10px",
                    border: "1px solid #e1e3e5",
                    padding: "16px",
                    textAlign: "center",
                    position: "relative",
                    boxShadow: "0 1px 4px rgba(0,0,0,0.07)",
                  }}
                >
                  {/* Remove */}
                  <button
                    id={`remove-${product.id}`}
                    onClick={() => removeProduct(product.id)}
                    style={{
                      position: "absolute",
                      top: "6px",
                      right: "8px",
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      color: "#c9cccf",
                      fontSize: "14px",
                    }}
                    title="Remove"
                  >
                    ✕
                  </button>

                  {/* Product image */}
                  {product.image ? (
                    <img
                      src={product.image}
                      alt={product.title}
                      style={{
                        width: "72px",
                        height: "72px",
                        objectFit: "cover",
                        borderRadius: "6px",
                        marginBottom: "8px",
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        width: "72px",
                        height: "72px",
                        background: "#f0f0f0",
                        borderRadius: "6px",
                        margin: "0 auto 8px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "22px",
                      }}
                    >
                      📦
                    </div>
                  )}

                  <p
                    style={{
                      margin: "0 0 8px 0",
                      fontSize: "12px",
                      fontWeight: "600",
                      color: "#202223",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                    title={product.title}
                  >
                    {product.title}
                  </p>

                  {/* Individual discount controls */}
                  {discountMode === "individual" && (
                    <div style={{ marginBottom: "10px", textAlign: "left" }}>
                      <DiscountRow
                        discountType={product.discountType}
                        discountValue={product.discountValue}
                        onChange={(type, value) =>
                          updateProductDiscount(product.id, type, value)
                        }
                        compact
                      />
                    </div>
                  )}

                  {/* Discount badge */}
                  {hasDiscount && (
                    <div
                      style={{
                        display: "inline-block",
                        background: "#e3f1df",
                        color: "#2e6b2c",
                        borderRadius: "4px",
                        padding: "2px 8px",
                        fontSize: "11px",
                        fontWeight: "700",
                        marginBottom: "8px",
                      }}
                    >
                      {effectiveType === "percentage"
                        ? `${effectiveValue}% OFF`
                        : `৳${effectiveValue} OFF`}
                    </div>
                  )}

                  {/* QR Code State */}
                  {product.generating ? (
                    <p style={{ margin: 0, color: "#6d7175", fontSize: "11px" }}>
                      ⏳ Generating...
                    </p>
                  ) : product.qrImage ? (
                    <>
                      <img
                        src={product.qrImage}
                        alt="QR Code"
                        style={{ width: "96px", height: "96px", margin: "0 auto", display: "block" }}
                      />
                      <a
                        href={product.qrImage}
                        download={`${product.handle}_qrcode.png`}
                        style={{
                          display: "inline-block",
                          marginTop: "6px",
                          fontSize: "11px",
                          color: "#008060",
                          textDecoration: "none",
                          fontWeight: "600",
                        }}
                      >
                        ⬇ Download
                      </a>
                    </>
                  ) : (
                    <p style={{ margin: 0, color: "#c9cccf", fontSize: "11px" }}>
                      Not generated yet
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {/* Action Buttons */}
          <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
            <s-button
              id="generate-all-btn"
              variant="primary"
              onClick={generateAll}
              disabled={isGenerating}
            >
              {isGenerating ? "Generating..." : "🚀 Generate All QR Codes"}
            </s-button>

            {allGenerated && (
              <>
                <s-button
                  id="download-zip-btn"
                  variant="secondary"
                  onClick={downloadAll}
                  disabled={isDownloading}
                >
                  {isDownloading ? "Preparing ZIP..." : "📦 Download All as ZIP"}
                </s-button>
                <s-button
                  id="save-all-btn"
                  variant="secondary"
                  onClick={saveAll}
                  disabled={isSaving || hasSaved}
                >
                  {isSaving ? "Saving..." : hasSaved ? "✅ Saved to Dashboard" : "💾 Save to Dashboard"}
                </s-button>
              </>
            )}
          </div>
        </s-section>
      )}
    </s-page>
  );
}

export const headers = (headersArgs: any) => {
  return boundary.headers(headersArgs);
};
