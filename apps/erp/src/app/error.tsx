"use client";
import { RouteError } from "@poweros/ui";
export default function Error(p: { error: Error & { digest?: string }; reset: () => void }) { return <RouteError {...p} home="/" />; }
