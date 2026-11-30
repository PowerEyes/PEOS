"use client";
import { MotionConfig } from "framer-motion";

/**
 * Honours the OS "reduce motion" setting for JS-driven Framer Motion
 * animations too — the global CSS rule only affects CSS transitions/keyframes.
 */
export function MotionPreferences({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
