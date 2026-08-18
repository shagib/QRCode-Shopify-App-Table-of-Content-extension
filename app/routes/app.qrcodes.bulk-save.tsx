import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { saveQRCode, generateHandle } from "../models/QRCode.server";
import type { QRCodeDestination } from "../models/QRCode.server";

/**
 * POST /app/qrcodes/bulk-save
 * Saves multiple QR codes at once.
 * Body: { items: Array<{ title, productId, productVariantId, destination, discountType, discountValue }> }
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const body = (await request.json()) as {
    items: Array<{
      title: string;
      productId: string;
      productVariantId: string;
      destination: QRCodeDestination;
      discountType?: string;
      discountValue?: number;
    }>;
  };

  const results: Array<{ title: string; handle: string; success: boolean; error?: string }> = [];

  for (const item of body.items) {
    const handle = generateHandle(item.title);
    try {
      await saveQRCode(handle, {
        title: item.title,
        productId: item.productId,
        productVariantId: item.productVariantId,
        destination: item.destination,
        discountType: item.discountType,
        discountValue: item.discountValue,
      }, admin.graphql);
      results.push({ title: item.title, handle, success: true });
    } catch (e) {
      results.push({
        title: item.title,
        handle,
        success: false,
        error: e instanceof Error ? e.message : "Unknown error",
      });
    }
  }

  return Response.json({ results });
};
