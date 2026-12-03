export const SITE_SESSION_COOKIE = "poweros_site_session";
export const SITE_REFRESH_COOKIE = "poweros_site_refresh";
export const SITE_CONSENT_COOKIE = "poweros_cookie_consent";
export const SITE_ORG_COOKIE = "poweros_site_org";

export const SITE_COOKIE_BASE = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

export const SITE_ACCESS_TOKEN_MAX_AGE = 60 * 60;
export const SITE_REFRESH_TOKEN_MAX_AGE = 60 * 60 * 24 * 30;
