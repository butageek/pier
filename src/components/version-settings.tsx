"use client";

import { useState } from "react";
import { ArrowUpRight, Check, CheckCircle2, Copy, RefreshCw, Sparkles, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { copyToClipboard } from "@/lib/clipboard";
import { timeAgo } from "@/lib/format";
import { safeHref } from "@/lib/url";
import type { VersionInfo } from "@/lib/version";

const UPGRADE_CMD = "docker compose pull && docker compose up -d";

export function VersionSettings({
  info,
  checking,
  onCheckNow,
}: {
  info: VersionInfo | null;
  checking: boolean;
  onCheckNow: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const releaseHref = safeHref(info?.releaseUrl);
  const checkedIso = info?.checkedAt ? new Date(info.checkedAt).toISOString() : null;

  const copyUpgrade = async () => {
    if (await copyToClipboard(UPGRADE_CMD)) {
      setCopied(true);
      toast.success("Upgrade command copied");
      setTimeout(() => setCopied(false), 2000);
    } else {
      toast.error("Couldn't copy command");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">Version &amp; Updates</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Pier automatically checks GitHub Releases for newer versions.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={onCheckNow} disabled={checking}>
          <RefreshCw data-icon="inline-start" className={`size-3.5 ${checking ? "animate-spin" : ""}`} />
          {checking ? "Checking…" : "Check now"}
        </Button>
      </div>

      {/* Status Card */}
      <div className="theme-card rounded-xl border border-border/70 bg-card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-xs font-medium text-muted-foreground">Installed version</div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-lg font-bold text-foreground">
                {info ? `v${info.version}` : "Loading…"}
              </span>
              {info && !info.error && (
                info.updateAvailable ? (
                  <Badge className="gap-1 bg-amber-500/15 text-amber-500 border border-amber-500/30 hover:bg-amber-500/20">
                    <Sparkles className="size-3" />
                    Update available
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="gap-1 text-emerald-500">
                    <CheckCircle2 className="size-3" />
                    Up to date
                  </Badge>
                )
              )}
              {info?.error && (
                <Badge variant="outline" className="gap-1 text-muted-foreground">
                  <AlertCircle className="size-3" />
                  Check unavailable
                </Badge>
              )}
            </div>
          </div>

          {info?.latest && (
            <div className="text-left sm:text-right space-y-1">
              <div className="text-xs font-medium text-muted-foreground">Latest release</div>
              <div className="flex items-center sm:justify-end gap-2">
                <span className="font-mono text-sm font-semibold text-foreground">v{info.latest}</span>
                {releaseHref && (
                  <a
                    href={releaseHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-xs font-medium text-primary hover:underline"
                  >
                    Release notes
                    <ArrowUpRight className="size-3" aria-hidden />
                  </a>
                )}
              </div>
              {info.publishedAt && (
                <div className="text-[11px] text-muted-foreground">
                  Published {timeAgo(info.publishedAt)}
                </div>
              )}
            </div>
          )}
        </div>

        {info?.error && (
          <p className="rounded-lg border border-border/60 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            {info.error}. Your installed version is still shown above — click <strong>Check now</strong> to retry.
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-3 text-xs text-muted-foreground">
          <span>
            {checkedIso ? `Last checked ${timeAgo(checkedIso)}` : "Checking for updates…"}
          </span>
          <a
            href="https://github.com/butageek/pier/releases"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
          >
            All releases on GitHub
            <ArrowUpRight className="size-3" aria-hidden />
          </a>
        </div>
      </div>

      {/* Upgrade instructions (highlighted when update is available) */}
      <div className="rounded-xl border border-border/70 bg-muted/30 p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold text-foreground">
            {info?.updateAvailable
              ? `Upgrade to v${info.latest}`
              : "How to upgrade"}
          </div>
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={copyUpgrade}>
            {copied ? (
              <>
                <Check className="size-3.5 text-emerald-500" /> Copied
              </>
            ) : (
              <>
                <Copy className="size-3.5" /> Copy
              </>
            )}
          </Button>
        </div>
        <pre className="overflow-x-auto rounded-lg bg-background/80 px-3 py-2 font-mono text-xs text-foreground border border-border/60">
          {UPGRADE_CMD}
        </pre>
        <p className="text-xs text-muted-foreground">
          For bare-metal systemd installs, re-run <span className="font-mono">install.sh</span> — your SQLite database and uploaded icons in <span className="font-mono">data/</span> are preserved.
        </p>
      </div>
    </div>
  );
}
