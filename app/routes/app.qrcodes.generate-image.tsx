import type { LoaderFunctionArgs } from "react-router";
import { getQRCodeImage, generateHandle } from "../models/QRCode.server";
import { authenticate } from "../shopify.server";

/**
 * API endpoint: GET /app/qrcodes/generate-image?title=...
 * Returns a QR code PNG data URL for a given product title.
 * Called client-side from the Bulk Generate page.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const title = url.searchParams.get("title") ?? "qr-code";
  const colorDark = url.searchParams.get("colorDark") ?? "#000000";
  const colorLight = url.searchParams.get("colorLight") ?? "#ffffff";

  const handle = generateHandle(title);
  const image = await getQRCodeImage(handle, session.shop, colorDark, colorLight);

  return Response.json({ image, handle });
};
