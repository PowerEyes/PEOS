import { ImageResponse } from "next/og";

export const runtime = "edge";
export const size = { width: 64, height: 64 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", borderRadius: 14, background: "#0b1b33", color: "#f5c451", alignItems: "center", justifyContent: "center", fontSize: 34, fontWeight: 800 }}>
        P
      </div>
    ),
    size,
  );
}
