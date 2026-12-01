"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { readJson } from "@/lib/fetch";
import type { VersionInfo } from "@/lib/version";

const CHECK_INTERVAL_MS = 60 * 60 * 1000; // 1 hour (matches server cache)

/**
 * Header Settings link with an automatic background update check.
 * Shows a subtle indicator dot when a newer GitHub release is available.
 */
export function SettingsNavLink() {
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const res = await fetch("/api/version");
        if (!res.ok) return;
        const data = await readJson<VersionInfo>(res);
        if (active) setUpdateVersion(data.updateAvailable ? data.latest : null);
      } catch {
        /* non-fatal */
      }
    };
    check();
    const timer = setInterval(check, CHECK_INTERVAL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return (
    <Link
      href="/settings"
      title={updateVersion ? `Settings — Update available (v${updateVersion})` : "Settings"}
      aria-label={updateVersion ? `Settings (update available: v${updateVersion})` : "Settings"}
      className="relative flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      <span className="relative flex items-center">
        <svg
          viewBox="0 0 24 24"
          className="size-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
        {updateVersion && (
          <span
            className="absolute -top-1 -right-1 size-2 rounded-full bg-amber-500 ring-2 ring-background"
            aria-hidden="true"
          />
        )}
      </span>
      <span className="hidden sm:inline">Settings</span>
    </Link>
  );
}
