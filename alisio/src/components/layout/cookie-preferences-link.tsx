"use client";

import { openConsentPreferences } from "@/components/providers/consent-manager";

export function CookiePreferencesLink() {
  return (
    <button type="button" onClick={openConsentPreferences} className="hover:text-white hover:underline">
      Preferências de cookies
    </button>
  );
}
