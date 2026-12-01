"use client"

import { useSyncExternalStore } from "react"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"
import { getThemeConfigSnapshot, subscribeTheme, type ThemeConfig } from "@/lib/theme"

const SERVER_THEME_CONFIG: ThemeConfig = {
  mode: "system",
  darkTheme: "monokai-synth",
  lightTheme: "opal-glass",
  effectiveTheme: "monokai-synth",
  isDark: true,
}

const Toaster = ({ ...props }: ToasterProps) => {
  const config = useSyncExternalStore(
    subscribeTheme,
    getThemeConfigSnapshot,
    () => SERVER_THEME_CONFIG
  )

  return (
    <Sonner
      theme={config.isDark ? "dark" : "light"}
      className="toaster group"
      icons={{
        success: (
          <CircleCheckIcon className="size-4" />
        ),
        info: (
          <InfoIcon className="size-4" />
        ),
        warning: (
          <TriangleAlertIcon className="size-4" />
        ),
        error: (
          <OctagonXIcon className="size-4" />
        ),
        loading: (
          <Loader2Icon className="size-4 animate-spin" />
        ),
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
