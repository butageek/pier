"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, EyeOff, Info, Palette, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { HiddenLinks } from "@/components/hidden-links";
import { ThemeSettings } from "@/components/theme-settings";
import { VersionSettings } from "@/components/version-settings";
import { readJson } from "@/lib/fetch";
import type { EnrichedTile } from "@/lib/tiles";
import type { VersionInfo } from "@/lib/version";
import { cn } from "@/lib/utils";

type SectionId = "appearance" | "hidden" | "version";

const SECTIONS: { id: SectionId; label: string; icon: typeof EyeOff }[] = [
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "hidden", label: "Hidden links", icon: EyeOff },
  { id: "version", label: "Version", icon: Info },
];

/** Settings hub: sections on the left, the selected section's panel on the right. */
export default function SettingsPage() {
  const [tiles, setTiles] = useState<EnrichedTile[] | null>(null);
  const [groupOrder, setGroupOrder] = useState<string[]>([]);
  const [section, setSection] = useState<SectionId>("appearance");
  const [versionInfo, setVersionInfo] = useState<VersionInfo | null>(null);
  const [checkingVersion, setCheckingVersion] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/tiles");
      if (!res.ok) return;
      const data = await readJson<{ tiles: EnrichedTile[]; groupOrder: string[] }>(res);
      setTiles(data.tiles);
      setGroupOrder(data.groupOrder ?? []);
    } catch {
      /* transient */
    }
  }, []);

  const checkVersion = useCallback(async (force = false) => {
    setCheckingVersion(true);
    try {
      const res = await fetch(force ? "/api/version?refresh=1" : "/api/version");
      if (!res.ok) return;
      const data = await readJson<VersionInfo>(res);
      setVersionInfo(data);
      if (force) {
        if (data.error) toast.error(data.error);
        else if (data.updateAvailable && data.latest) toast.info(`Pier v${data.latest} is available`);
        else toast.success(`Pier v${data.version} is up to date`);
      }
    } catch {
      if (force) toast.error("Failed to check for updates");
    } finally {
      setCheckingVersion(false);
    }
  }, []);

  useEffect(() => {
    // Initial load (setState happens asynchronously once data arrives).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh();
    checkVersion(false);
  }, [refresh, checkVersion]);

  const hidden = tiles?.filter((t) => t.hidden) ?? null;
  const groups = [
    ...new Set([
      ...groupOrder,
      ...(tiles ?? []).map((t) => t.group_name).filter(Boolean),
    ]),
  ];

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-foreground">Settings</h1>
            {versionInfo?.version && (
              <button
                type="button"
                onClick={() => setSection("version")}
                className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-muted/60 px-2.5 py-0.5 font-mono text-xs text-muted-foreground transition-colors hover:border-border hover:text-foreground cursor-pointer"
                title="View version & update status"
              >
                <span>v{versionInfo.version}</span>
                {versionInfo.updateAvailable && versionInfo.latest && (
                  <span className="inline-flex items-center gap-0.5 text-[11px] font-sans font-semibold text-amber-500">
                    <Sparkles className="size-3" />
                    v{versionInfo.latest} available
                  </span>
                )}
              </button>
            )}
          </div>
          <p className="text-sm text-muted-foreground mt-0.5">Manage Pier&apos;s appearance, hidden links, and updates.</p>
        </div>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          Dashboard
        </Link>
      </div>

      <div className="flex flex-col gap-6 md:flex-row">
        <nav aria-label="Settings sections" className="shrink-0 md:w-52">
          <ul className="flex gap-2 overflow-x-auto md:flex-col md:gap-1 md:overflow-visible">
            {SECTIONS.map((s) => {
              const active = s.id === section;
              const count = s.id === "hidden" ? hidden?.length : undefined;
              const hasUpdate = s.id === "version" && !!versionInfo?.updateAvailable;
              return (
                <li key={s.id} className="md:list-item">
                  <button
                    type="button"
                    onClick={() => setSection(s.id)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex w-full shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors cursor-pointer",
                      active
                        ? "bg-muted font-medium text-foreground"
                        : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                    )}
                  >
                    <s.icon className="size-4 shrink-0" />
                    <span className="truncate">{s.label}</span>
                    {count != null && count > 0 && (
                      <Badge variant="secondary" className="ml-auto shrink-0">
                        {count}
                      </Badge>
                    )}
                    {hasUpdate && (
                      <Badge className="ml-auto shrink-0 bg-amber-500/15 text-amber-500 border border-amber-500/30">
                        Update
                      </Badge>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="min-w-0 flex-1">
          {section === "appearance" && <ThemeSettings />}
          {section === "hidden" &&
            (hidden === null ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : (
              <HiddenLinks tiles={hidden} groups={groups} onChanged={refresh} />
            ))}
          {section === "version" && (
            <VersionSettings
              info={versionInfo}
              checking={checkingVersion}
              onCheckNow={() => checkVersion(true)}
            />
          )}
        </div>
      </div>

      <p className="pt-4 text-center text-xs text-muted-foreground/70">
        Pier {versionInfo?.version && `v${versionInfo.version}`} — self-hosted from your own server.
      </p>
    </div>
  );
}
