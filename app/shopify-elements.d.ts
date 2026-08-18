import type { ReactNode } from "react";

declare global {
  // Allow unknown `s-` prefixed Shopify Elements used in JSX by treating them as any.
  // This avoids many TS errors for the library's custom elements until proper typings are added.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      [elemName: string]: any;
    }
  }

  interface UISaveBarElement {
    show(): void;
    hide(): void;
  }
}
