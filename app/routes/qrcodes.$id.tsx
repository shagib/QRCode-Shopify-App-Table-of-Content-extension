import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";

import { getQRCodeImage, isValidShopDomain } from "../models/QRCode.server";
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
      query GetQRCodeTitle($handle: MetaobjectHandleInput!) {
        metaobjectByHandle(handle: $handle) {
          title: field(key: "title") { value }
        }
      }
    `,
    { variables: { handle: { type: "$app:qrcode", handle } } },
  );

  const { data, errors } = (await response.json()) as {
    data?: { metaobjectByHandle?: { title?: { value?: string } | null } | null };
    errors?: Array<{ message: string }>;
  };
  if (errors?.length) {
    throw new Response("Unable to load QR code", { status: 502 });
  }

  const title = data?.metaobjectByHandle?.title?.value;
  if (!title) {
    notFound("QR code not found");
  }

  return { image: await getQRCodeImage(handle, shop), title };
};

export default function QRCode() {
  const { image, title } = useLoaderData<typeof loader>();

  return (
    <>
      <h1>{title}</h1>
      <img src={image} alt={`QR code for ${title}`} />
    </>
  );
}
