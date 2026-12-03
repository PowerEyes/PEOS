"use client";
import { createContext, useContext } from "react";
const Ctx = createContext<string | null>(null);
/** Current branch scope (null = all branches) for client components. UI filter only; the database enforces access. */
export const ScopeProvider = Ctx.Provider;
export const useScope = () => useContext(Ctx);
const NameCtx = createContext<string>("");
/** Display name of the logged-in staff member (used to autofill "Examined by" etc.). */
export const UserNameProvider = NameCtx.Provider;
export const useCurrentUserName = () => useContext(NameCtx);
