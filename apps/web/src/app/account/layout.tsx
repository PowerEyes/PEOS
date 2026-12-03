import { Header } from "@/components/Header";

/**
 * Portal chrome for real filesystem routes under /account. Rewritten paths
 * (/account/orders, etc.) are served by the canonical /my tree and its layout.
 */
export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50">
      <Header portal />
      {children}
    </div>
  );
}
