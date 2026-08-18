import type { LoaderFunctionArgs } from "react-router";
import { redirect, useLoaderData } from "react-router";
import { useEffect, useState, useCallback } from "react";

import {
  getDestinationUrl,
  isValidShopDomain,
  recordQRCodeScan,
} from "../models/QRCode.server";
import { unauthenticated } from "../shopify.server";

function badRequest(message: string): never {
  throw new Response(message, { status: 400 });
}

function notFound(message: string): never {
  throw new Response(message, { status: 404 });
}

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const handle = params.id ?? notFound("QR code not found");
  const shop = new URL(request.url).searchParams.get("shop");

  if (!shop || !isValidShopDomain(shop)) {
    badRequest("A valid Shopify shop domain is required");
  }

  const { admin } = await unauthenticated.admin(shop);
  const response = await admin.graphql(
    `
      query GetQRCodeScan($handle: MetaobjectHandleInput!) {
        metaobjectByHandle(handle: $handle) {
          product: field(key: "product") {
            reference { ... on Product { handle } }
          }
          productVariant: field(key: "product_variant") {
            reference { ... on ProductVariant { legacyResourceId } }
          }
          destination: field(key: "destination") { jsonValue }
          discountType: field(key: "discount_type") { jsonValue }
          discountValue: field(key: "discount_value") { jsonValue }
          validMinutes: field(key: "valid_minutes") { jsonValue }
        }
      }
    `,
    { variables: { handle: { type: "$app:qrcode", handle } } },
  );

  const { data, errors } = (await response.json()) as {
    data?: {
      metaobjectByHandle?: {
        destination?: { jsonValue?: unknown } | null;
        product?: { reference?: { handle?: string } | null } | null;
        productVariant?: {
          reference?: { legacyResourceId?: string } | null;
        } | null;
        discountType?: { jsonValue?: string } | null;
        discountValue?: { jsonValue?: string } | null;
        validMinutes?: { jsonValue?: number } | null;
      } | null;
    };
    errors?: Array<{ message: string }>;
  };
  if (errors?.length) {
    throw new Response("Unable to load QR code", { status: 502 });
  }

  const metaobject = data?.metaobjectByHandle;
  if (!metaobject) {
    notFound("QR code not found");
  }

  const destination = metaobject.destination?.jsonValue;
  if (destination !== "product" && destination !== "cart" && destination !== "shop") {
    badRequest("QR code has an invalid destination");
  }

  const productHandle = metaobject.product?.reference?.handle;
  const productVariantLegacyId =
    metaobject.productVariant?.reference?.legacyResourceId;

  // "shop" destination doesn't need product/variant
  if (destination !== "shop" && (!productHandle || !productVariantLegacyId)) {
    notFound("The product for this QR code is unavailable");
  }

  await recordQRCodeScan(shop, handle);

  let destinationUrl = getDestinationUrl(
    { destination, productHandle: productHandle ?? "", productVariantLegacyId: productVariantLegacyId ?? "" },
    shop,
  );

  const discountType = metaobject.discountType?.jsonValue;
  const discountValue = metaobject.discountValue?.jsonValue;
  const validMinutes = metaobject.validMinutes?.jsonValue ?? 0;

  if (discountType && discountType !== "none") {
    const discountCode = `QR-${handle.toUpperCase()}`;

    // Build the auto-apply discount URL: /discount/CODE?redirect=/path
    // This automatically applies the coupon — no need for user to type it
    const redirectPath = destination === "shop"
      ? "/"
      : new URL(destinationUrl).pathname + new URL(destinationUrl).search;
    destinationUrl = `https://${shop}/discount/${discountCode}?redirect=${encodeURIComponent(redirectPath)}`;

    return { destinationUrl, discountType, discountValue, validMinutes, shop };
  }

  return redirect(destinationUrl);
};

function formatTime(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

export default function ScanInteractiveScreen() {
  const { destinationUrl, discountType, discountValue, validMinutes } =
    useLoaderData<typeof loader>();

  const totalSeconds = (validMinutes && validMinutes > 0) ? validMinutes * 60 : 0;
  const hasTimer = totalSeconds > 0;
  const [remaining, setRemaining] = useState(totalSeconds);
  const [expired, setExpired] = useState(false);

  // Countdown timer
  useEffect(() => {
    if (!hasTimer) return;
    const interval = setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setExpired(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [hasTimer]);

  const goToStore = useCallback(() => {
    window.location.href = destinationUrl;
  }, [destinationUrl]);

  // Auto-redirect after 3 seconds if NO timer
  useEffect(() => {
    if (hasTimer) return;
    const timeout = setTimeout(() => {
      window.location.href = destinationUrl;
    }, 2500);
    return () => clearTimeout(timeout);
  }, [hasTimer, destinationUrl]);

  const discountLabel =
    discountType === "percentage" ? `${discountValue}% OFF` : `৳${discountValue} OFF`;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "100vh",
        fontFamily: "system-ui, -apple-system, sans-serif",
        background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
        padding: "20px",
        textAlign: "center",
      }}
    >
      <div
        style={{
          background: "white",
          padding: "40px 32px",
          borderRadius: "20px",
          boxShadow: "0 20px 60px rgba(0,0,0,0.2)",
          maxWidth: "400px",
          width: "100%",
        }}
      >
        {/* Emoji */}
        <div
          style={{
            fontSize: "56px",
            marginBottom: "16px",
            animation: "bounce 1s infinite",
          }}
        >
          {expired ? "😔" : "🎉"}
        </div>

        {/* Title */}
        <h1
          style={{
            margin: "0 0 8px 0",
            color: "#202223",
            fontSize: "26px",
            fontWeight: "700",
          }}
        >
          {expired ? "Offer Expired!" : "Offer Unlocked!"}
        </h1>

        {/* Discount Badge */}
        {!expired && (
          <div
            style={{
              background: "linear-gradient(135deg, #008060 0%, #00a67e 100%)",
              color: "white",
              padding: "14px 24px",
              borderRadius: "10px",
              fontWeight: "800",
              fontSize: "28px",
              margin: "20px 0",
              letterSpacing: "0.5px",
            }}
          >
            {discountLabel}
          </div>
        )}

        {/* Timer Section */}
        {hasTimer && !expired && (
          <div style={{ margin: "20px 0" }}>
            <p
              style={{
                margin: "0 0 10px 0",
                color: "#6d7175",
                fontSize: "14px",
              }}
            >
              ⏰ Offer expires in:
            </p>
            <div
              style={{
                fontSize: "42px",
                fontWeight: "800",
                color: remaining <= 60 ? "#d82c0d" : "#202223",
                fontVariantNumeric: "tabular-nums",
                letterSpacing: "2px",
                transition: "color 0.3s",
              }}
            >
              {formatTime(remaining)}
            </div>
            <p
              style={{
                margin: "12px 0 0 0",
                fontSize: "13px",
                color: "#6d7175",
              }}
            >
              Complete your purchase within this time to get the discount!
            </p>
          </div>
        )}

        {/* No Timer — Auto redirecting */}
        {!hasTimer && (
          <p
            style={{
              color: "#6d7175",
              margin: "16px 0 24px 0",
              fontSize: "15px",
            }}
          >
            Applying your discount and redirecting to the store...
          </p>
        )}

        {/* Expired message */}
        {expired && (
          <p
            style={{
              color: "#d82c0d",
              fontSize: "15px",
              margin: "16px 0 24px 0",
              fontWeight: "600",
            }}
          >
            Sorry, this offer has expired. You can still visit the store below.
          </p>
        )}

        {/* CTA Button */}
        {hasTimer && (
          <button
            onClick={goToStore}
            style={{
              background: expired
                ? "#6d7175"
                : "linear-gradient(135deg, #008060 0%, #00a67e 100%)",
              color: "white",
              border: "none",
              padding: "14px 32px",
              borderRadius: "10px",
              fontSize: "16px",
              fontWeight: "700",
              cursor: "pointer",
              width: "100%",
              marginTop: "8px",
              boxShadow: expired ? "none" : "0 4px 14px rgba(0,128,96,0.3)",
              transition: "all 0.2s",
            }}
          >
            {expired ? "Visit Store →" : "🛒 Shop Now & Save!"}
          </button>
        )}

        {/* Auto-redirect progress (no timer mode) */}
        {!hasTimer && (
          <div
            style={{
              width: "100%",
              height: "6px",
              background: "#e1e3e5",
              borderRadius: "3px",
              overflow: "hidden",
              marginTop: "16px",
            }}
          >
            <div
              style={{
                height: "100%",
                background: "#008060",
                animation: "progressFill 2.5s linear forwards",
              }}
            />
          </div>
        )}
      </div>

      <style>{`
        @keyframes bounce {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-8px); }
        }
        @keyframes progressFill {
          from { width: 0%; }
          to { width: 100%; }
        }
      `}</style>
    </div>
  );
}
