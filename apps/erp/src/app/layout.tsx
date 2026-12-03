import "./globals.css";
import { ConfirmProvider, ToastProvider } from "@poweros/ui";
export const metadata = { title: "PowerOS", manifest: "/manifest.json", themeColor: "#0A2240", icons: { apple: "/icon-192.png" } };
export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="en"><head><link rel="preconnect" href="https://api.fontshare.com" /><link href="https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600,700&display=swap" rel="stylesheet" /></head><body className="font-sans"><ToastProvider><ConfirmProvider>{children}</ConfirmProvider></ToastProvider></body></html>;
}
