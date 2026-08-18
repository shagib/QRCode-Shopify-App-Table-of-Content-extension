import { randomUUID } from "node:crypto";
import qrcode from "qrcode";
import invariant from "tiny-invariant";
import prisma from "../db.server";

type GraphQLClient = (query: string, options?: { variables?: Record<string, unknown> }) => Promise<Response>;

interface MetaobjectNode {
  id: string;
  handle: string;
  createdAt: string;
  updatedAt: string;
  title?: { jsonValue?: string };
  product?: {
    jsonValue?: string;
    reference?: {
      handle: string;
      title: string;
      media: {
        nodes: Array<{
          preview?: {
            image?: { url: string; altText: string | null };
          };
        }>;
      };
    };
  };
  productVariant?: {
    reference?: {
      id: string;
      legacyResourceId: string;
    };
  };
  destination?: { jsonValue?: string };
  scans?: { jsonValue?: number };
  discountType?: { jsonValue?: string };
  discountValue?: { jsonValue?: number };
  colorDark?: { jsonValue?: string };
  colorLight?: { jsonValue?: string };
  validMinutes?: { jsonValue?: number };
}

export interface QRCode {
  id: string;
  handle: string;
  title: string;
  productId?: string;
  productVariantId?: string;
  productHandle?: string;
  productVariantLegacyId?: string;
  destination: QRCodeDestination;
  scans: number;
  createdAt: string;
  productDeleted: boolean;
  productTitle?: string;
  productImage?: string;
  productAlt?: string | null;
  destinationUrl: string;
  image: string;
  discountType?: string;
  discountValue?: number;
  colorDark?: string;
  colorLight?: string;
  validMinutes?: number;
}

export type QRCodeDestination = "product" | "cart" | "shop";

export interface QRCodeInput {
  title: string;
  productId: string;
  productVariantId: string;
  destination: QRCodeDestination;
  discountType?: string;
  discountValue?: number;
  colorDark?: string;
  colorLight?: string;
  validMinutes?: number;
}

export interface QRCodePage {
  qrCodes: QRCode[];
  pageInfo: {
    endCursor: string | null;
    hasNextPage: boolean;
  };
}
 
export interface QRCodeValidationErrors {
  title?: string;
  productId?: string;
  destination?: string;
  discountType?: string;
  discountValue?: string;
}

const METAOBJECT_TYPE = "$app:qrcode";

function isQRCodeDestination(value: unknown): value is QRCodeDestination {
  return value === "product" || value === "cart" || value === "shop";
}

export function isValidShopDomain(shop: string): boolean {
  return /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(shop);
}

export async function getQRCode(handle: string, graphql: GraphQLClient, shop: string): Promise<QRCode | null> {
  
  const response = await graphql(
    `
      query GetQRCode($handle: MetaobjectHandleInput!) {

        metaobjectByHandle(handle: $handle) {
          id
          handle
          createdAt
          updatedAt
          title: field(key: "title") { jsonValue }
          product: field(key: "product") {
            jsonValue
            reference {
              ... on Product {
                handle
                title
                media(first: 1) {
                  nodes {
                    preview {
                      image { url altText }
                    }
                  }
                }
              }
            }
          }
          productVariant: field(key: "product_variant") {
            reference {
              ... on ProductVariant { id legacyResourceId }
            }
          }
          destination: field(key: "destination") { jsonValue }
          scans: field(key: "scans") { jsonValue }
          discountType: field(key: "discount_type") { jsonValue }
          discountValue: field(key: "discount_value") { jsonValue }
          colorDark: field(key: "color_dark") { jsonValue }
          colorLight: field(key: "color_light") { jsonValue }
        }
      }
    `,
    {
      variables: {
        handle: { type: METAOBJECT_TYPE, handle },
      },
    },
  );
 
  const { data } = (await response.json()) as {
    data?: { metaobjectByHandle: MetaobjectNode | null };
  };
  const metaobject = data?.metaobjectByHandle;
 
  if (!metaobject) {
    return null;
  }
 
  return transformMetaobject(metaobject, shop);
}

export async function getQRCodePage(
  graphql: GraphQLClient,
  shop: string,
  scanCounts: Map<string, number> = new Map(),
  after?: string,
): Promise<QRCodePage> {
  const response = await graphql(
    `
      query GetQRCodes($type: String!, $after: String) {

        metaobjects(type: $type, first: 50, after: $after, sortKey: "updated_at", reverse: true) {
        
          nodes {
            id
            handle
            createdAt
            updatedAt
            title: field(key: "title") { jsonValue }
            product: field(key: "product") {
              jsonValue
              reference {
                ... on Product {
                  handle
                  title
                  media(first: 1) {
                    nodes {
                      preview {
                        image { url altText }
                      }
                    }
                  }
                }
              }
            }
            productVariant: field(key: "product_variant") {
              reference {
                ... on ProductVariant { id legacyResourceId }
              }
            }
            destination: field(key: "destination") { jsonValue }
            scans: field(key: "scans") { jsonValue }
            discountType: field(key: "discount_type") { jsonValue }
            discountValue: field(key: "discount_value") { jsonValue }
            colorDark: field(key: "color_dark") { jsonValue }
            colorLight: field(key: "color_light") { jsonValue }
          }
          pageInfo { endCursor hasNextPage }
        }
      }
    `,
    {
      variables: { type: METAOBJECT_TYPE, after: after ?? null },
    },
  );
 
  const { data } = (await response.json()) as {
    data?: {
      metaobjects?: {
        nodes: MetaobjectNode[];
        pageInfo: QRCodePage["pageInfo"];
      };
    };
  };
  const metaobjects = data?.metaobjects;
  const nodes = metaobjects?.nodes ?? [];
 
  const qrCodes = await Promise.all(
    nodes.map((metaobject) => transformMetaobject(metaobject, shop, false)),
  );

  return {
    qrCodes: qrCodes.map((qrCode) => ({
      ...qrCode,
      scans: qrCode.scans + (scanCounts.get(qrCode.handle) ?? 0),
    })),
    pageInfo: metaobjects?.pageInfo ?? { endCursor: null, hasNextPage: false },
  };
}

async function transformMetaobject(
  metaobject: MetaobjectNode,
  shop: string,
  includeImage = true,
): Promise<QRCode> {
  const product = metaobject.product?.reference;
  const variant = metaobject.productVariant?.reference;
  const productId = metaobject.product?.jsonValue;
  const destination = isQRCodeDestination(metaobject.destination?.jsonValue)
    ? metaobject.destination.jsonValue
    : "product";
 
  const qrCode: QRCode = {
    id: metaobject.id,
    handle: metaobject.handle,
    title: metaobject.title?.jsonValue ?? "Untitled QR code",
    productId,
    productVariantId: variant?.id,
    productHandle: product?.handle,
    productVariantLegacyId: variant?.legacyResourceId,
    destination,
    scans: metaobject.scans?.jsonValue ?? 0,
    createdAt: metaobject.createdAt,
    productDeleted: Boolean(productId) && !product,
    productTitle: product?.title,
    productImage: product?.media?.nodes[0]?.preview?.image?.url,
    productAlt: product?.media?.nodes[0]?.preview?.image?.altText,
    destinationUrl: "",
    image: "",
    discountType: metaobject.discountType?.jsonValue,
    discountValue: metaobject.discountValue?.jsonValue,
    colorDark: metaobject.colorDark?.jsonValue,
    colorLight: metaobject.colorLight?.jsonValue,
    validMinutes: metaobject.validMinutes?.jsonValue,
  };
 
  qrCode.destinationUrl = getDestinationUrl(qrCode, shop);
  if (includeImage) {
    qrCode.image = await getQRCodeImage(metaobject.handle, shop, qrCode.colorDark, qrCode.colorLight);
  }
 
  return qrCode;
}

export async function getQRCodeImage(handle: string, shop: string, colorDark = "#000000", colorLight = "#ffffff"): Promise<string> {
  invariant(process.env.SHOPIFY_APP_URL, "Missing SHOPIFY_APP_URL");
  invariant(isValidShopDomain(shop), "Invalid Shopify shop domain");

  const url = new URL(`/qrcodes/${handle}/scan`, process.env.SHOPIFY_APP_URL);

  url.searchParams.set("shop", shop);
 
  return qrcode.toDataURL(url.href, {
    margin: 1,
    color: {
      dark: colorDark || "#000000",
      light: colorLight || "#ffffff",
    },
  });
}

export function getDestinationUrl(
  qrCode: Pick<
    QRCode,
    "destination" | "productHandle" | "productVariantLegacyId"
  >,
  shop: string,
): string {
  invariant(isValidShopDomain(shop), "Invalid Shopify shop domain");

  if (qrCode.destination === "shop") {
    return `https://${shop}`;
  }

  if (qrCode.destination === "product") {
    invariant(qrCode.productHandle, "Product is unavailable");
    invariant(qrCode.productVariantLegacyId, "Product variant is unavailable");

    const url = new URL(`/products/${qrCode.productHandle}`, `https://${shop}`);
    url.searchParams.set("variant", qrCode.productVariantLegacyId);
    return url.href;
  }
 
  invariant(
    qrCode.productVariantLegacyId,
    "Unrecognised product variant ID",
  );
 
  return `https://${shop}/cart/${qrCode.productVariantLegacyId}`;
}

export async function saveQRCode(handle: string, data: QRCodeInput, graphql: GraphQLClient): Promise<{ id: string; handle: string }> {
  const response = await graphql(
    `
      mutation UpsertQRCode(
        $handle: MetaobjectHandleInput!
        $metaobject: MetaobjectUpsertInput!
      ) {
        metaobjectUpsert(handle: $handle, metaobject: $metaobject) {
          metaobject { id handle }
          userErrors { field message }
        }
      }
    `,
    {
      variables: {
        handle: { type: METAOBJECT_TYPE, handle },
        metaobject: {
          fields: [
            { key: "title", value: data.title.trim() },
            { key: "product", value: data.productId },
            { key: "product_variant", value: data.productVariantId },
            { key: "destination", value: data.destination },
            { key: "discount_type", value: data.discountType || "none" },
            { key: "discount_value", value: data.discountValue ? data.discountValue.toString() : "0" },
            { key: "color_dark", value: data.colorDark || "#000000" },
            { key: "color_light", value: data.colorLight || "#ffffff" },
            { key: "valid_minutes", value: data.validMinutes ? data.validMinutes.toString() : "0" },
          ],
        },
      },
    },
  );
 
  const { data: responseData } = (await response.json()) as {
    data: {
      metaobjectUpsert: {
        metaobject: { id: string; handle: string };
        userErrors: Array<{ field: string[]; message: string }>;
      };
    };
  };
  const { metaobjectUpsert } = responseData;
 
  if (metaobjectUpsert.userErrors.length) {
    throw new Error(metaobjectUpsert.userErrors[0].message);
  }

  if (data.discountType && data.discountType !== "none" && data.discountValue) {
    try {
      await createDiscountForQRCode(metaobjectUpsert.metaobject.handle, data.discountType, data.discountValue, graphql);
    } catch (e) {
      console.error("Failed to create discount code", e);
    }
  }
 
  return metaobjectUpsert.metaobject;
}

export async function createDiscountForQRCode(
  handle: string, 
  type: string, 
  value: number, 
  graphql: GraphQLClient
) {
  const code = `QR-${handle.toUpperCase()}`;
  
  const priceRuleResponse = await graphql(`
    mutation priceRuleCreate($priceRule: PriceRuleInput!) {
      priceRuleCreate(priceRule: $priceRule) {
        priceRule { id }
        userErrors { message }
      }
    }
  `, {
    variables: {
      priceRule: {
        title: code,
        targetType: "LINE_ITEM",
        targetSelection: "ALL",
        allocationMethod: "ACROSS",
        valueType: type === "percentage" ? "PERCENTAGE" : "FIXED_AMOUNT",
        value: type === "percentage" ? `-${value}` : `-${value}.0`,
        customerSelection: { forAllCustomers: true },
        usageLimit: 1,
        startsAt: new Date().toISOString()
      }
    }
  });

  const { data } = (await priceRuleResponse.json()) as {
    data?: {
      priceRuleCreate?: {
        priceRule?: { id?: string } | null;
      } | null;
    } | null;
  };
  const priceRuleId = data?.priceRuleCreate?.priceRule?.id;

  if (priceRuleId) {
    await graphql(`
      mutation priceRuleDiscountCodeCreate($priceRuleId: ID!, $discountCode: PriceRuleDiscountCodeInput!) {
        priceRuleDiscountCodeCreate(priceRuleId: $priceRuleId, discountCode: $discountCode) {
          discountCode { code }
        }
      }
    `, {
      variables: {
        priceRuleId,
        discountCode: { code: code }
      }
    });
  }
}

export async function deleteQRCode(id: string, graphql: GraphQLClient): Promise<void> {
  const response = await graphql(
    `
      mutation DeleteQRCode($id: ID!) {
        metaobjectDelete(id: $id) {
          deletedId
          userErrors { field message }
        }
      }
    `,
    {
      variables: { id },
    },
  );
 
  const { data } = (await response.json()) as {
    data: {
      metaobjectDelete: {
        deletedId: string | null;
        userErrors: Array<{ field: string[]; message: string }>;
      };
    };
  };
 
  if (data.metaobjectDelete.userErrors.length) {
    throw new Error(data.metaobjectDelete.userErrors[0].message);
  }
}

export async function recordQRCodeScan(shop: string, handle: string): Promise<void> {
  await prisma.qRCodeScan.create({
    data: { shop, qrCodeHandle: handle },
  });
}

export async function getQRCodeScanCounts(
  shop: string,
): Promise<Map<string, number>> {
  const scanCounts = await prisma.qRCodeScan.groupBy({
    by: ["qrCodeHandle"],
    where: { shop },
    _count: { _all: true },
  });

  return new Map(
    scanCounts.map(({ qrCodeHandle, _count }) => [
      qrCodeHandle,
      _count._all,
    ]),
  );
}

export interface DailyScanCount {
  date: string;
  scans: number;
}

export async function getDailyScanCounts(
  shop: string,
  days = 7,
): Promise<DailyScanCount[]> {
  const since = new Date();
  since.setDate(since.getDate() - (days - 1));
  since.setHours(0, 0, 0, 0);

  const scans = await prisma.qRCodeScan.findMany({
    where: { shop, createdAt: { gte: since } },
    select: { createdAt: true },
    orderBy: { createdAt: "asc" },
  });

  const dateMap = new Map<string, number>();
  for (let i = 0; i < days; i++) {
    const d = new Date();
    d.setDate(d.getDate() - (days - 1 - i));
    const key = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    dateMap.set(key, 0);
  }

  for (const scan of scans) {
    const key = new Date(scan.createdAt).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
    dateMap.set(key, (dateMap.get(key) ?? 0) + 1);
  }

  return Array.from(dateMap.entries()).map(([date, scans]) => ({ date, scans }));
}

export async function getQRCodeDailyScanCounts(
  shop: string,
  handle: string,
  days = 7,
): Promise<DailyScanCount[]> {
  const since = new Date();
  since.setDate(since.getDate() - (days - 1));
  since.setHours(0, 0, 0, 0);

  const scans = await prisma.qRCodeScan.findMany({
    where: { shop, qrCodeHandle: handle, createdAt: { gte: since } },
    select: { createdAt: true },
    orderBy: { createdAt: "asc" },
  });

  const dateMap = new Map<string, number>();
  for (let i = 0; i < days; i++) {
    const d = new Date();
    d.setDate(d.getDate() - (days - 1 - i));
    const key = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    dateMap.set(key, 0);
  }

  for (const scan of scans) {
    const key = new Date(scan.createdAt).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
    dateMap.set(key, (dateMap.get(key) ?? 0) + 1);
  }

  return Array.from(dateMap.entries()).map(([date, scans]) => ({ date, scans }));
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export function generateHandle(title: string): string {
  return `${slugify(title) || "qr-code"}-${randomUUID().slice(0, 12)}`;
}

export function validateQRCode(data: Partial<QRCodeInput>): QRCodeValidationErrors | undefined {
  const errors: QRCodeValidationErrors = {};
 
  if (!data.title?.trim()) {
    errors.title = "Title is required";
  }
 
  if (!data.productId) {
    errors.productId = "Product is required";
  }
 
  if (!isQRCodeDestination(data.destination)) {
    errors.destination = "Choose a valid destination";
  }

  if (!data.productVariantId) {
    errors.productId = "A product variant is required";
  }

  if (data.discountType && data.discountType !== "none") {
    if (!data.discountValue || isNaN(Number(data.discountValue)) || Number(data.discountValue) <= 0) {
      errors.discountValue = "Enter a valid discount value";
    }
  }
 
  if (Object.keys(errors).length) {
    return errors;
  }
}
