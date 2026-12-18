import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, useRouter } from "../router";
import { Close, Menu, Moon, Sun } from "../icons";

const NAV = [
  { to: "/judges", label: "Live demo" },
  { to: "/try", label: "Be Maya" },
  { to: "/proof", label: "Receipts" },
  { to: "/docs", label: "How it works" },
];

/** The approved mark (light and dark versions, switched in CSS) next to the lowercase wordmark. */
function Wordmark() {
  return (
    <span className="inline-flex items-center gap-2">
      <img src="/brand/logo-mark.png" alt="" width={36} height={36} className="logo-light h-9 w-9" />
      <img src="/brand/logo-mark-dark.png" alt="" width={36} height={36} className="logo-dark h-9 w-9" />
      <span className="font-display text-[1.6rem] font-semibold leading-none tracking-tight">
        styca<span className="text-paid">.</span>
      </span>
    </span>
  );
}

function ThemeToggle() {
  const [dark, setDark] = useState(() => {
    const t = document.documentElement.dataset.theme;
    if (t) return t === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const flip = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("styca-theme", next);
    } catch {
      // storage can be blocked; the toggle still works for this visit
    }
    setDark(!dark);
  };
  return (
    <button type="button" onClick={flip} className="btn btn-ghost btn-sm !px-0 w-11" aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}>
      {dark ? <Sun /> : <Moon />}
    </button>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { path } = useRouter();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="sticky top-0 z-30 border-b border-line bg-bg/95 backdrop-blur supports-[backdrop-filter]:bg-bg/85">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link to="/" className="flex min-h-11 items-center no-underline" aria-current={path === "/" ? "page" : undefined}>
            <Wordmark />
            <span className="sr-only">Styca home</span>
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
            {NAV.map((n) => (
              <Link key={n.to} to={n.to} aria-current={path === n.to ? "page" : undefined}
                className={`flex min-h-11 items-center rounded-md px-3 text-[0.95rem] font-medium no-underline hover:underline ${path === n.to ? "text-paid underline" : ""}`}>
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <button type="button" className="btn btn-ghost btn-sm !px-0 w-11 md:hidden" aria-expanded={open} aria-controls="mobile-nav"
              aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen(!open)}>
              {open ? <Close /> : <Menu />}
            </button>
          </div>
        </div>
        {open && (
          <nav id="mobile-nav" aria-label="Main" className="border-t border-line bg-bg px-4 pb-4 md:hidden">
            {NAV.map((n) => (
              <Link key={n.to} to={n.to} aria-current={path === n.to ? "page" : undefined}
                className={`flex min-h-12 items-center border-b border-line text-lg no-underline ${path === n.to ? "text-paid font-semibold" : ""}`}>
                {n.label}
              </Link>
            ))}
          </nav>
        )}
      </header>
      <main id="main" className="flex-1">{children}</main>
      <footer className="mt-20 border-t border-line pb-24">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
          <div>
            <Wordmark />
            <p className="mt-3 max-w-sm text-muted">Get paid for every hour you work, the moment the hour ends. No fees.</p>
            <p className="mt-3 text-sm text-muted">
              Runs on CKB testnet through Fiber Network. Test money only, nothing here is real currency.
            </p>
          </div>
          <div>
            <h2 className="font-sans text-sm font-semibold uppercase tracking-wide text-muted">Product</h2>
            <ul className="mt-3 space-y-1">
              {NAV.map((n) => (
                <li key={n.to}><Link to={n.to} className="inline-flex min-h-11 items-center">{n.label}</Link></li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="font-sans text-sm font-semibold uppercase tracking-wide text-muted">About</h2>
            <ul className="mt-3 space-y-1">
              <li><Link to="/docs#honesty" className="inline-flex min-h-11 items-center">What is real</Link></li>
              <li><Link to="/privacy" className="inline-flex min-h-11 items-center">Privacy</Link></li>
              <li><Link to="/terms" className="inline-flex min-h-11 items-center">Terms</Link></li>
              <li><a href="https://x.com/levithefirst" rel="noopener" className="inline-flex min-h-11 items-center">Contact on X</a></li>
            </ul>
          </div>
        </div>
        <p className="mx-auto max-w-6xl px-4 text-sm text-muted sm:px-6">© 2026 Styca. Built for the Nervos Fiber Network hackathon.</p>
      </footer>
    </div>
  );
}
