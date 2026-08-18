import { useState, useEffect, useRef } from "react";
import type { FormEvent } from "react";
import {
  useActionData,
  useLoaderData,
  useSubmit,
  useParams,
} from "react-router";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { authenticate } from "../shopify.server";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { SaveBar } from "@shopify/app-bridge-react";

import {
  getQRCode,
  getQRCodeScanCounts,
  validateQRCode,
  saveQRCode,
  deleteQRCode,
  generateHandle,
} from "../models/QRCode.server";
import type { QRCode, QRCodeInput, QRCodeValidationErrors } from "../models/QRCode.server";

type NewQRCodeLoaderData = {
  destination: string;
  title: string;
  shop: string;
  discountType?: string;
  discountValue?: number;
  colorDark?: string;
  colorLight?: string;
  validMinutes?: number;
};
type ExistingQRCodeLoaderData = QRCode & { shop: string };
type QRCodeLoaderData = NewQRCodeLoaderData | ExistingQRCodeLoaderData;

interface QRCodeFormState {
  id?: string;
  handle?: string;
  title: string;
  destination: string;
  productId?: string;
  productVariantId?: string;
  productHandle?: string;
  productTitle?: string;
  productAlt?: string | null;
  productImage?: string;
  destinationUrl?: string;
  image?: string;
  shop?: string;
  discountType?: string;
  discountValue?: number;
  colorDark?: string;
  colorLight?: string;
  validMinutes?: number;
}

interface ActionErrorData {
  errors: QRCodeValidationErrors;
}

interface ResourcePickerProduct {
  id: string;
  title: string;
  images: Array<{ originalSrc?: string; altText?: string | null }>;
  variants: Array<{ id: string }>;
}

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

export async function loader({
  request,
  params,
}: LoaderFunctionArgs): Promise<QRCodeLoaderData> {
  const { admin, session } = await authenticate.admin(request);

  if (params.id === "new") {
    return {
      destination: "product",
      title: "",
      shop: session.shop,
      discountType: "none",
      discountValue: 0,
      colorDark: "#000000",
      colorLight: "#ffffff",
      validMinutes: 0,
    };
  }

  if (!params.id) {
    throw new Response("QR code not found", { status: 404 });
  }

  const qrCode = await getQRCode(params.id, admin.graphql, session.shop);
  if (!qrCode) {
    throw new Response("QR code not found", { status: 404 });
  }

  const scanCounts = await getQRCodeScanCounts(session.shop);
  return {
    ...qrCode,
    scans: qrCode.scans + (scanCounts.get(qrCode.handle) ?? 0),
    shop: session.shop,
  };
}

export async function action({
  request,
  params,
}: ActionFunctionArgs): Promise<Response> {
  const { admin, redirect, session } = await authenticate.admin(request);

  const data = Object.fromEntries(await request.formData()) as Record<
    string,
    string
  >;

  if (data.action === "delete") {
    if (!params.id || params.id === "new") {
      throw new Response("QR code not found", { status: 404 });
    }

    const qrCode = await getQRCode(params.id, admin.graphql, session.shop);
    if (!qrCode) {
      throw new Response("QR code not found", { status: 404 });
    }

    await deleteQRCode(qrCode.id, admin.graphql);
    return redirect("/app");
  }

  const input: Partial<QRCodeInput> = {
    title: data.title,
    productId: data.productId,
    productVariantId: data.productVariantId,
    destination:
      data.destination === "product" || data.destination === "cart" || data.destination === "shop"
        ? data.destination
        : undefined,
    discountType: data.discountType,
    discountValue: data.discountValue ? Number(data.discountValue) : undefined,
    colorDark: data.colorDark,
    colorLight: data.colorLight,
    validMinutes: data.validMinutes ? Number(data.validMinutes) : undefined,
  };
  const errors = validateQRCode(input);

  if (errors) {
    const body: ActionErrorData = { errors };
    return new Response(JSON.stringify(body), {
      status: 422,
      headers: {
        "Content-Type": "application/json",
      },
    });
  }

  if (!params.id) {
    throw new Response("QR code not found", { status: 404 });
  }

  const handle = params.id === "new" ? generateHandle(data.title) : params.id;

  const { destination, productId, productVariantId, title, discountType, discountValue, colorDark, colorLight, validMinutes } = input;
  if (
    !title ||
    (destination !== "shop" && (!productId || !productVariantId)) ||
    (destination !== "product" && destination !== "cart" && destination !== "shop")
  ) {
    throw new Response("Invalid QR code data", { status: 400 });
  }

  const qrCodeInput: QRCodeInput = {
    title,
    productId: productId ?? "",
    productVariantId: productVariantId ?? "",
    destination,
    discountType,
    discountValue,
    colorDark,
    colorLight,
    validMinutes,
  };
  const metaobject = await saveQRCode(handle, qrCodeInput, admin.graphql);

  return redirect(`/app/qrcodes/${metaobject.handle}`);
}

export default function QRCodeForm() {
  const { id } = useParams<{ id: string }>();

  const loaderData = useLoaderData<QRCodeLoaderData>();
  const qrCode = loaderData;

  const [initialFormState, setInitialFormState] =
    useState<QRCodeFormState>(qrCode);
  const [formState, setFormState] = useState<QRCodeFormState>(qrCode);

  const errors = (useActionData<ActionErrorData>()?.errors ??
    {}) as QRCodeValidationErrors;

  const isDirty =
    JSON.stringify(formState) !== JSON.stringify(initialFormState);

  async function selectProduct() {
    const products = await window.shopify.resourcePicker({
      type: "product",
      action: "select",
      filter: { variants: true },
      selectionIds: formState.productId
        ? [
            {
              id: formState.productId,
              variants: formState.productVariantId
                ? [{ id: formState.productVariantId }]
                : [],
            },
          ]
        : [],
    });

    if (products?.[0]?.variants?.[0]) {
      const { images, id: productId, variants, title } = products[0];

      setFormState({
        ...formState,
        productId,
        productVariantId: variants[0].id,
        productTitle: title,
        productAlt: images[0]?.altText,
        productImage: images[0]?.originalSrc,
      });
    }
  }

  function removeProduct() {
    setFormState({
      title: formState.title,
      destination: formState.destination,
    });
  }

  const productUrl = formState.productId
    ? `shopify://admin/products/${formState.productId.split("/").at(-1)}`
    : "";

  const submit = useSubmit();

  function submitQRCode() {
    const data = {
      title: formState.title,
      productId: formState.productId || "",
      productVariantId: formState.productVariantId || "",
      destination: formState.destination,
      discountType: formState.discountType || "none",
      discountValue: formState.discountValue?.toString() || "",
      colorDark: formState.colorDark || "#000000",
      colorLight: formState.colorLight || "#ffffff",
    };

    submit(data, { method: "post" });
  }

  function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submitQRCode();
  }

  function handleDelete(e: MouseEvent | Event) {
    e.preventDefault();
    submit(
      { action: "delete" },
      { method: "post" },
    );
  }

  const saveBarRef = useRef<UISaveBarElement>(null);

  function handleReset() {
    setFormState(initialFormState);
    saveBarRef.current?.hide();
  }

  useEffect(() => {
    const saveBar = saveBarRef.current;
    if (!saveBar) return;

    if (isDirty) {
      saveBar.show();
    } else {
      saveBar.hide();
    }
  }, [isDirty]);

  useEffect(() => {
    setInitialFormState(qrCode);
    setFormState(qrCode);
  }, [id, qrCode]);

  return (
    <>
      <SaveBar ref={saveBarRef} id="qr-code-form">
        <button variant="primary" onClick={submitQRCode}></button>
        <button onClick={handleReset}></button>
      </SaveBar>
      <form onSubmit={handleSave} onReset={handleReset}>
        <s-page heading={initialFormState.title || "Create QR code"}>
          <s-link href="/app" slot="breadcrumb-actions">
            QR Codes
          </s-link>
          {initialFormState.handle && (
            <s-button slot="secondary-actions" onClick={handleDelete}>
              Delete
            </s-button>
          )}
          <s-section heading="QR Code information">
            <s-stack gap="base">
              <s-text-field
                label="Title"
                details="Only store staff can see this title"
                error={errors.title}
                autocomplete="off"
                name="title"
                value={formState.title}
                onInput={(e) =>
                  setFormState({
                    ...formState,
                    title: e.currentTarget.value,
                  })
                }
              ></s-text-field>
              <s-stack
                gap="base"
                justifyContent="space-between"
                alignItems="start"
              >
                <s-select
                  name="destination"
                  label="Scan destination"
                  value={formState.destination}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      destination: e.currentTarget.value,
                    })
                  }
                >
                  <s-option
                    value="product"
                    selected={formState.destination === "product"}
                  >
                    Link to product page
                  </s-option>
                  <s-option
                    value="cart"
                    selected={formState.destination === "cart"}
                  >
                    Link to checkout page with product in the cart
                  </s-option>
                  <s-option
                    value="shop"
                    selected={formState.destination === "shop"}
                  >
                    Link to shop home page
                  </s-option>
                </s-select>
                {initialFormState.destinationUrl ? (
                  <s-link
                    href={initialFormState.destinationUrl}
                    target="_blank"
                  >
                    Go to destination URL
                  </s-link>
                ) : null}
              </s-stack>
              <s-stack gap="small-400">
                <s-stack
                  direction="inline"
                  gap="small-100"
                  justifyContent="space-between"
                >
                  <s-text color="subdued">Product</s-text>
                  {formState.productId ? (
                    <s-link
                      onClick={removeProduct}
                      accessibilityLabel="Remove the product from this QR Code"
                      tone="neutral"
                    >
                      Clear
                    </s-link>
                  ) : null}
                </s-stack>
                {formState.productId ? (
                  <s-stack
                    direction="inline"
                    justifyContent="space-between"
                    alignItems="center"
                  >
                    <s-stack
                      direction="inline"
                      gap="small-100"
                      alignItems="center"
                    >
                      <s-clickable
                        href={productUrl}
                        target="_blank"
                        accessibilityLabel={`Go to the product page for ${formState.productTitle}`}
                        borderRadius="base"
                      >
                        <s-box
                          padding="small-200"
                          border="base"
                          borderRadius="base"
                          background="subdued"
                          inlineSize="38px"
                          blockSize="38px"
                        >
                          {formState.productImage ? (
                            <s-image src={formState.productImage}></s-image>
                          ) : (
                            <s-icon size="base" type="product" />
                          )}
                        </s-box>
                      </s-clickable>
                      <s-link href={productUrl} target="_blank">
                        {formState.productTitle}
                      </s-link>
                    </s-stack>
                    <s-stack direction="inline" gap="small">
                      <s-button
                        onClick={selectProduct}
                        accessibilityLabel="Change the product the QR code should be for"
                      >
                        Change
                      </s-button>
                    </s-stack>
                  </s-stack>
                ) : (
                  <s-button
                    onClick={selectProduct}
                    accessibilityLabel="Select the product the QR code should be for"
                  >
                    Select product
                  </s-button>
                )}
                {errors.productId ? (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "4px",
                    }}
                  >
                    <s-icon
                      type="alert-circle"
                      tone="critical"
                      size="small"
                    />
                    <s-text tone="critical">{errors.productId}</s-text>
                  </div>
                ) : null}
              </s-stack>
            </s-stack>
          </s-section>

          <s-section heading="Discount settings">
            <s-stack gap="base">
              <s-select
                name="discountType"
                label="Discount Type"
                value={formState.discountType || "none"}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    discountType: e.currentTarget.value,
                  })
                }
              >
                <s-option value="none" selected={formState.discountType === "none" || !formState.discountType}>None</s-option>
                <s-option value="percentage" selected={formState.discountType === "percentage"}>Percentage (%)</s-option>
                <s-option value="fixed_amount" selected={formState.discountType === "fixed_amount"}>Fixed Amount</s-option>
              </s-select>
              
              {formState.discountType !== "none" && (
                <input
                  aria-label="Discount Value"
                  type="number"
                  name="discountValue"
                  value={formState.discountValue?.toString() || ""}
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      discountValue: e.currentTarget.value ? Number(e.currentTarget.value) : undefined,
                    })
                  }
                />
              )}
              
              <div style={{ marginTop: "16px" }}>
                <s-text as="p" color="subdued">Offer Valid Minutes (Optional)</s-text>
                <s-text as="p" size="small" color="subdued" style={{ marginBottom: "8px" }}>
                  Set a countdown timer in minutes. If 0, the offer applies instantly without a timer.
                </s-text>
                <input
                  aria-label="Valid Minutes"
                  type="number"
                  name="validMinutes"
                  value={formState.validMinutes?.toString() || ""}
                  placeholder="e.g. 30"
                  onChange={(e) =>
                    setFormState({
                      ...formState,
                      validMinutes: e.currentTarget.value ? Number(e.currentTarget.value) : undefined,
                    })
                  }
                />
              </div>
            </s-stack>
          </s-section>

          <s-section heading="Design Settings">
            <s-stack gap="base" direction="inline" justifyContent="space-between">
              <input
                aria-label="QR Code Color"
                type="color"
                name="colorDark"
                value={formState.colorDark || "#000000"}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    colorDark: e.currentTarget.value,
                  })
                }
              />
              
              <input
                aria-label="Background Color"
                type="color"
                name="colorLight"
                value={formState.colorLight || "#ffffff"}
                onChange={(e) =>
                  setFormState({
                    ...formState,
                    colorLight: e.currentTarget.value,
                  })
                }
              />
            </s-stack>
          </s-section>

          <s-box slot="aside">
            <s-section heading="Preview">
              <s-stack gap="base">
                <s-box
                  padding="small-200"
                  border="base"
                  borderRadius="base"
                  background="subdued"
                >
                  {initialFormState.image ? (
                    <s-image
                      aspectRatio="1/0.8"
                      src={initialFormState.image}
                      alt="The QR Code for the current form"
                    />
                  ) : (
                    <s-stack
                      direction="inline"
                      alignItems="center"
                      justifyContent="center"
                      blockSize="198px"
                    >
                      <s-text color="subdued">
                        See a preview once you save
                      </s-text>
                    </s-stack>
                  )}
                </s-box>
                <s-stack
                  gap="small"
                  direction="inline"
                  alignItems="center"
                  justifyContent="space-between"
                >
                  <s-button
                    disabled={!initialFormState.handle}
                    href={`/qrcodes/${initialFormState.handle}?shop=${loaderData.shop}`}
                    target="_blank"
                  >
                    Go to public URL
                  </s-button>
                  <s-button
                    disabled={!initialFormState?.image}
                    href={initialFormState?.image}
                    download="qr-code.png"
                    variant="primary"
                  >
                    Download
                  </s-button>
                </s-stack>
              </s-stack>
            </s-section>
          </s-box>
        </s-page>
      </form>
    </>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
