import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "PowerOS — software for optical retail";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  const siteHost = (process.env.NEXT_PUBLIC_WEBSITE_URL || "http://localhost:3003")
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "");

  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", background: "linear-gradient(135deg,#0b1b33 0%,#12315c 60%,#b8860b 140%)", color: "white", padding: 72, flexDirection: "column" }}>
        <div style={{ display: "flex", fontSize: 30, fontWeight: 700, letterSpacing: 6, color: "#f5c451" }}>POWEROS</div>
        <div style={{ display: "flex", marginTop: 64, fontSize: 78, fontWeight: 800, lineHeight: 1.08, maxWidth: 980 }}>
          Optical retail, running as one.
        </div>
        <div style={{ display: "flex", marginTop: 36, fontSize: 32, color: "#d7e2f2" }}>
          POS · Prescriptions · Lab · Inventory · Website
        </div>
        <div style={{ display: "flex", marginTop: "auto", fontSize: 24, color: "#f5c451" }}>
          {siteHost}
        </div>
      </div>
    ),
    size,
  );
}
