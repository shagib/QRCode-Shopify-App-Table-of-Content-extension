import type { HeadersArgs } from "@shopify/shopify-app-react-router/server";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { useLoaderData } from "react-router";
import type { LoaderFunctionArgs } from "react-router";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

import { getQRCodePage, getQRCodeScanCounts, getDailyScanCounts } from "../models/QRCode.server";
import type { QRCode } from "../models/QRCode.server";
import { authenticate } from "../shopify.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);
  const scanCounts = await getQRCodeScanCounts(session.shop);
  const after = new URL(request.url).searchParams.get("after") ?? undefined;
  const { qrCodes, pageInfo } = await getQRCodePage(
    admin.graphql,
    session.shop,
    scanCounts,
    after,
  );
  const dailyScans = await getDailyScanCounts(session.shop, 7);
  const totalScans = qrCodes.reduce((sum, qr) => sum + qr.scans, 0);
  const todayKey = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const todayScans = dailyScans.find((d) => d.date === todayKey)?.scans ?? 0;
  const topCode = qrCodes.reduce<QRCode | null>((top, qr) => (!top || qr.scans > top.scans ? qr : top), null);

  return { qrCodes, pageInfo, dailyScans, totalScans, todayScans, topCode };
}

const EmptyQRCodeState = () => (
  <s-section accessibilityLabel="Empty state section">
    <s-grid gap="base" justifyItems="center" paddingBlock="large-400">
      <s-box maxInlineSize="200px" maxBlockSize="200px">
        <s-image
          aspectRatio="1/0.5"
          src="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
          alt="A stylized graphic of a document"
        />
      </s-box>
      <s-grid justifyItems="center" maxBlockSize="450px" maxInlineSize="450px">
        <s-heading>Create unique QR codes for your products</s-heading>
        <s-paragraph>
          Allow customers to scan codes and buy products using their phones.
        </s-paragraph>
        <s-stack
          gap="small-200"
          justifyContent="center"
          padding="base"
          paddingBlockEnd="none"
          direction="inline"
        >
          <s-button href="/app/qrcodes/new" variant="primary">
            Create QR code
          </s-button>
        </s-stack>
      </s-grid>
    </s-grid>
  </s-section>
);

function truncate(value: string | undefined, length = 25): string {
  if (!value || value.length <= length) return value ?? "";
  return `${value.slice(0, length)}…`;
}

function QRTable({ qrCodes }: { qrCodes: QRCode[] }) {
  return (
    <s-section padding="none" accessibilityLabel="QR code table">
      <s-table>
        <s-table-header-row>
          <s-table-header listSlot="primary">Title</s-table-header>
          <s-table-header>Product</s-table-header>
          <s-table-header>Date created</s-table-header>
          <s-table-header>Scans</s-table-header>
        </s-table-header-row>
        <s-table-body>
          {qrCodes.map((qrCode) => (
            <QRTableRow key={qrCode.handle} qrCode={qrCode} />
          ))}
        </s-table-body>
      </s-table>
    </s-section>
  );
}

function QRTableRow({ qrCode }: { qrCode: QRCode }) {
  return (
    <s-table-row id={qrCode.handle}>
      <s-table-cell>
        <s-stack direction="inline" gap="small" alignItems="center">
          <s-clickable
            href={`/app/qrcodes/${qrCode.handle}`}
            accessibilityLabel={`Open QR code ${qrCode.title}`}
            border="base"
            borderRadius="base"
            overflow="hidden"
            inlineSize="20px"
            blockSize="20px"
          >
            {qrCode.productImage ? (
              <s-image objectFit="cover" src={qrCode.productImage} alt="" />
            ) : (
              <s-icon size="large" type="image" />
            )}
          </s-clickable>
          <s-link href={`/app/qrcodes/${qrCode.handle}`}>
            {truncate(qrCode.title)}
          </s-link>
        </s-stack>
      </s-table-cell>
      <s-table-cell>
        {qrCode.productDeleted ? (
          <s-badge icon="alert-diamond" tone="critical">
            Product has been deleted
          </s-badge>
        ) : (
          truncate(qrCode.productTitle)
        )}
      </s-table-cell>
      <s-table-cell>{new Date(qrCode.createdAt).toDateString()}</s-table-cell>
      <s-table-cell>{qrCode.scans}</s-table-cell>
    </s-table-row>
  );
}

function AnalyticsDashboard({
  totalScans,
  todayScans,
  topCode,
  dailyScans,
}: {
  totalScans: number;
  todayScans: number;
  topCode: QRCode | null;
  dailyScans: { date: string; scans: number }[];
}) {
  return (
    <div style={{ marginBottom: "20px" }}>
      {/* Overview Cards */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          gap: "16px",
          marginBottom: "20px",
        }}
      >
        <div
          style={{
            background: "white",
            borderRadius: "8px",
            padding: "20px",
            boxShadow: "0 1px 3px rgba(0,0,0,0.1)",
            borderLeft: "4px solid #008060",
          }}
        >
          <p style={{ margin: 0, fontSize: "13px", color: "#6d7175", textTransform: "uppercase", letterSpacing: "0.5px" }}>Total Scans</p>
          <p style={{ margin: "8px 0 0 0", fontSize: "32px", fontWeight: "700", color: "#202223" }}>{totalScans}</p>
        </div>
        <div
          style={{
            background: "white",
            borderRadius: "8px",
            padding: "20px",
            boxShadow: "0 1px 3px rgba(0,0,0,0.1)",
            borderLeft: "4px solid #2c6ecb",
          }}
        >
          <p style={{ margin: 0, fontSize: "13px", color: "#6d7175", textTransform: "uppercase", letterSpacing: "0.5px" }}>Today's Scans</p>
          <p style={{ margin: "8px 0 0 0", fontSize: "32px", fontWeight: "700", color: "#202223" }}>{todayScans}</p>
        </div>
        <div
          style={{
            background: "white",
            borderRadius: "8px",
            padding: "20px",
            boxShadow: "0 1px 3px rgba(0,0,0,0.1)",
            borderLeft: "4px solid #e07d10",
          }}
        >
          <p style={{ margin: 0, fontSize: "13px", color: "#6d7175", textTransform: "uppercase", letterSpacing: "0.5px" }}>Top QR Code</p>
          <p
            style={{
              margin: "8px 0 0 0",
              fontSize: "16px",
              fontWeight: "700",
              color: "#202223",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {topCode ? `${topCode.title} (${topCode.scans})` : "—"}
          </p>
        </div>
      </div>

      {/* Line Chart */}
      <div
        style={{
          background: "white",
          borderRadius: "8px",
          padding: "24px",
          boxShadow: "0 1px 3px rgba(0,0,0,0.1)",
        }}
      >
        <p
          style={{
            margin: "0 0 20px 0",
            fontSize: "15px",
            fontWeight: "600",
            color: "#202223",
          }}
        >
          Scans — Last 7 Days
        </p>
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={dailyScans} margin={{ top: 5, right: 20, left: -10, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
            <XAxis dataKey="date" tick={{ fontSize: 12, fill: "#6d7175" }} />
            <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: "#6d7175" }} />
            <Tooltip
              contentStyle={{
                background: "white",
                border: "1px solid #e1e3e5",
                borderRadius: "6px",
                fontSize: "13px",
              }}
            />
            <Line
              type="monotone"
              dataKey="scans"
              stroke="#008060"
              strokeWidth={2.5}
              dot={{ r: 4, fill: "#008060" }}
              activeDot={{ r: 6 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export default function Index() {
  const { pageInfo, qrCodes, dailyScans, totalScans, todayScans, topCode } =
    useLoaderData<typeof loader>();

  return (
    <s-page heading="QR codes">
      <s-link slot="secondary-actions" href="/app/qrcodes/bulk">
        Bulk Generate
      </s-link>
      <s-link slot="secondary-actions" href="/app/qrcodes/new">
        Create QR code
      </s-link>
      {qrCodes.length > 0 && (
        <AnalyticsDashboard
          totalScans={totalScans}
          todayScans={todayScans}
          topCode={topCode}
          dailyScans={dailyScans}
        />
      )}
      {qrCodes.length === 0 ? <EmptyQRCodeState /> : <QRTable qrCodes={qrCodes} />}
      {pageInfo.hasNextPage && pageInfo.endCursor ? (
        <s-link href={`/app?after=${encodeURIComponent(pageInfo.endCursor)}`}>
          Next page
        </s-link>
      ) : null}
    </s-page>
  );
}

export const headers = (headersArgs: HeadersArgs) => {
  return boundary.headers(headersArgs);
};
