import { Eye, Glasses, Laptop, Percent, ShieldCheck, Sparkles, Sun, Clock, Wrench } from "lucide-react";

/** Crisp SVG frame silhouette for the "Shop by Frame Shape" cards when no CMS photo is uploaded. */
export function ShapeSilhouette({ shape }: { shape: string }) {
  const key = shape.toLowerCase().trim();
  const common = "w-20 h-9 text-navy-900";

  if (key.includes("round") || key.includes("oval")) {
    return (
      <svg viewBox="0 0 120 48" className={common} fill="none" stroke="currentColor" strokeWidth="3.2">
        <circle cx="34" cy="24" r="16" />
        <circle cx="86" cy="24" r="16" />
        <path d="M50 22c4-4 16-4 20 0M6 20h12M102 20h12" strokeLinecap="round" />
      </svg>
    );
  }
  if (key.includes("cat")) {
    return (
      <svg viewBox="0 0 120 48" className={common} fill="none" stroke="currentColor" strokeWidth="3.2">
        <path d="M12 14c12-2 32 0 40 6-2 14-12 20-24 18-10-2-16-10-16-24z" strokeLinejoin="round" />
        <path d="M108 14c-12-2-32 0-40 6 2 14 12 20 24 18 10-2 16-10 16-24z" strokeLinejoin="round" />
        <path d="M52 21c4-3 12-3 16 0M6 16l6-2M114 16l-6-2" strokeLinecap="round" />
      </svg>
    );
  }
  if (key.includes("aviator")) {
    return (
      <svg viewBox="0 0 120 48" className={common} fill="none" stroke="currentColor" strokeWidth="3">
        <path d="M16 14h34c2 14-4 24-17 24-12 0-17-10-17-24z" strokeLinejoin="round" />
        <path d="M70 14h34c0 14-5 24-17 24-13 0-19-10-17-24z" strokeLinejoin="round" />
        <path d="M46 14h28M50 20c5-3 15-3 20 0M6 16h10M104 16h10" strokeLinecap="round" />
      </svg>
    );
  }
  if (key.includes("square")) {
    return (
      <svg viewBox="0 0 120 48" className={common} fill="none" stroke="currentColor" strokeWidth="3.2">
        <rect x="16" y="10" width="36" height="28" rx="6" />
        <rect x="68" y="10" width="36" height="28" rx="6" />
        <path d="M52 20c4-3 12-3 16 0M6 18h10M104 18h10" strokeLinecap="round" />
      </svg>
    );
  }
  if (key.includes("wayfarer")) {
    return (
      <svg viewBox="0 0 120 48" className={common} fill="none" stroke="currentColor" strokeWidth="3.4">
        <path d="M14 12h38l-3 22c-1 4-5 6-10 6H24c-6 0-9-3-10-8V12z" strokeLinejoin="round" />
        <path d="M68 12h38v20c-1 5-4 8-10 8H81c-5 0-9-2-10-6l-3-22z" strokeLinejoin="round" />
        <path d="M52 17h16M6 15h8M106 15h8" strokeLinecap="round" />
      </svg>
    );
  }
  // Rectangle / default
  return (
    <svg viewBox="0 0 120 48" className={common} fill="none" stroke="currentColor" strokeWidth="3.2">
      <rect x="14" y="13" width="38" height="22" rx="5" />
      <rect x="68" y="13" width="38" height="22" rx="5" />
      <path d="M52 21c4-3 12-3 16 0M6 19h8M106 19h8" strokeLinecap="round" />
    </svg>
  );
}

export function CategoryIcon({ title, icon }: { title: string; icon?: string | null }) {
  const t = title.toLowerCase();
  if (t.includes("sun")) return <Sun size={26} className="text-amber-500" />;
  if (t.includes("contact")) return <Eye size={26} className="text-sky-600" />;
  if (t.includes("computer") || t.includes("blue")) return <Laptop size={26} className="text-indigo-600" />;
  if (t.includes("kid")) return <Sparkles size={26} className="text-rose-500" />;
  if (t.includes("lens") || t.includes("coating")) return <ShieldCheck size={26} className="text-teal-600" />;
  if (t.includes("offer") || t.includes("deal")) return <Percent size={26} className="text-rose-600" />;
  if (t.includes("test") || t.includes("eye")) return <Eye size={26} className="text-navy-900" />;
  if (icon && /\p{Emoji}/u.test(icon) && !t.includes("eye")) return <span className="text-2xl">{icon}</span>;
  return <Glasses size={26} className="text-navy-900" />;
}

export function TrustIcon({ icon }: { icon?: string | null }) {
  const k = (icon ?? "").toLowerCase();
  if (k.includes("clock") || k.includes("fast") || k.includes("delivery")) return <Clock size={24} className="text-gold-400" />;
  if (k.includes("wrench") || k.includes("repair")) return <Wrench size={24} className="text-gold-400" />;
  if (k.includes("shield") || k.includes("genuine") || k.includes("lens")) return <ShieldCheck size={24} className="text-gold-400" />;
  return <Eye size={24} className="text-gold-400" />;
}
