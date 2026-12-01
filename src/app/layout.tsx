import type { Metadata } from "next";
import {
  Fira_Code as FiraCode,
  JetBrains_Mono as JetBrainsMono,
  Plus_Jakarta_Sans as PlusJakartaSans,
} from "next/font/google";
import Link from "next/link";
import { Toaster } from "@/components/ui/sonner";
import { Logo } from "@/components/logo";
import { SettingsNavLink } from "@/components/settings-link";
import { ThemeToggle } from "@/components/theme-toggle";
import "./globals.css";

// Theme fonts — there is no base sans (every theme overrides --font-geist-sans,
// see globals.css): Opal Glass → Plus Jakarta Sans; Monokai Synth → Fira Code
// body + JetBrains Mono headings.
const jakartaSans = PlusJakartaSans({
  variable: "--font-jakarta",
  subsets: ["latin"],
});

const firaCode = FiraCode({
  variable: "--font-fira",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrainsMono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Pier",
  description: "A dock for your self-hosted services",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${jakartaSans.variable} ${firaCode.variable} ${jetbrainsMono.variable} dark h-full antialiased`}>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var m=localStorage.getItem('pier-mode')||'system';var dt=localStorage.getItem('pier-dark-theme')||'monokai-synth';var lt=localStorage.getItem('pier-light-theme')||'opal-glass';if(dt!=='monokai-synth')dt='monokai-synth';if(lt!=='opal-glass')lt='opal-glass';var sysDark=window.matchMedia('(prefers-color-scheme: dark)').matches;var isDark=m==='dark'||(m==='system'&&sysDark);var res=isDark?dt:lt;document.documentElement.setAttribute('data-theme',res);if(isDark){document.documentElement.classList.add('dark');}else{document.documentElement.classList.remove('dark');}}catch(e){}})();`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur">
          <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex shrink-0 items-center gap-2.5">
              <Link href="/" className="group flex items-center gap-2.5" aria-label="Pier home">
                <Logo className="size-7 shrink-0 transition-transform duration-200 group-hover:scale-105" />
                <span className="text-[15px] font-semibold tracking-tight">Pier</span>
              </Link>
            </div>
            {/* Header actions: dashboard portal-renders status / search / buttons here */}
            <div id="header-actions" className="flex min-w-0 flex-1 items-center justify-end gap-2.5 empty:hidden" />
            <nav className="flex shrink-0 items-center gap-1.5 text-sm">
              <ThemeToggle />
              <SettingsNavLink />
            </nav>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">{children}</main>
        <Toaster richColors position="bottom-right" />
      </body>
    </html>
  );
}
