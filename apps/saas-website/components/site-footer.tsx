import Link from "next/link";

const groups = [
  {
    title: "Product",
    links: [
      ["/product", "Product"],
      ["/integrations", "Integrations"],
      ["/pricing", "Pricing"],
      ["/why-us", "Why PowerOS"],
    ],
  },
  {
    title: "Solutions",
    links: [
      ["/solutions", "Solutions"],
      ["/about", "About"],
      ["/demo", "Book a demo"],
      ["/contact", "Contact sales"],
    ],
  },
  {
    title: "Resources",
    links: [
      ["/help", "Help centre"],
      ["/faq", "FAQ"],
      ["/status", "System status"],
      ["/support", "Support tickets"],
      ["/dashboard", "Customer portal"],
    ],
  },
  {
    title: "Legal",
    links: [
      ["/legal/terms", "Terms"],
      ["/legal/privacy", "Privacy"],
      ["/legal/refund", "Refunds"],
      ["/legal/dpa", "DPA"],
    ],
  },
] as const;

export function SiteFooter() {
  return (
    <footer className="border-t bg-navy-900 text-navy-100">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:grid-cols-2 lg:grid-cols-5 sm:px-6 lg:px-8">
        <div>
          <p className="text-lg font-semibold text-white">PowerOS</p>
          <p className="mt-2 text-sm text-navy-200">One operating system for optical retail.</p>
        </div>
        {groups.map((group) => (
          <div key={group.title}>
            <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-gold-400">{group.title}</p>
            <ul className="space-y-2 text-sm">
              {group.links.map(([href, label]) => (
                <li key={href}>
                  <Link href={href} className="hover:text-white hover:underline">{label}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-white/10 px-4 py-5 text-center text-xs text-navy-200">
        © {new Date().getFullYear()} PowerOS. Built for optical businesses.
      </div>
    </footer>
  );
}
