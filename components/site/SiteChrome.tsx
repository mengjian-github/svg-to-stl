"use client";

// The site's own chrome: header and footer, styled in app/site.css.
// SiteHeader/SiteFooter take the serializable site config as props and never
// import lib/site-config. aria-current follows currentPath when the page
// passes it, else the live pathname.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { SiteConfig } from "@/lib/site-config";
import { uiStringsFor } from "@/lib/ui-strings";
import { SiteEvents } from "@/components/SiteEvents";

type HeaderProps = { config: SiteConfig; currentPath?: string };
type FooterProps = { config: SiteConfig };

export function SiteHeader({ config, currentPath }: HeaderProps) {
  const pathname = usePathname();
  const active = currentPath ?? pathname ?? "/";
  const t = uiStringsFor(config.language);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [active]);

  const nav = config.nav ?? [];
  const groups = config.navGroups ?? [];
  const links = [
    ...nav.map((l) => ({ ...l, group: "" })),
    ...groups.flatMap((g) => g.items.map((l) => ({ ...l, group: g.label }))),
  ];
  const isCurrent = (href: string) =>
    active === href || (href !== "/" && active.startsWith(href));

  return (
    <header
      className="sv-header"
      onKeyDown={(event) => {
        if (!open || event.key !== "Escape") return;
        event.preventDefault();
        setOpen(false);
        event.currentTarget.querySelector<HTMLButtonElement>(".sv-menu-button")?.focus({ preventScroll: true });
      }}
    >
      <div className="sv-header-inner">
        <Link href="/" className="sv-brand" aria-label={config.brandName}>
          {config.brandLogo ? (
            <img
              src={config.brandLogo}
              className="brand-logo"
              alt={config.brandName}
              width={28}
              height={28}
            />
          ) : null}
          <span className="sv-brand-name">{config.brandName}</span>
        </Link>
        <nav className="sv-nav" aria-label={t.navLabel}>
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="sv-nav-link"
              aria-current={isCurrent(l.href) ? "page" : undefined}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="sv-header-end">
          <Link href="/#converter" className="sv-button sv-header-cta">
            {t.convertCta}
          </Link>
          <button
            type="button"
            className="sv-menu-button"
            aria-expanded={open}
            aria-controls="sv-mobile-menu"
            onClick={() => setOpen((v) => !v)}
          >
            {t.menu}
          </button>
        </div>
      </div>
      {open ? (
        <div id="sv-mobile-menu" className="sv-mobile-menu">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="sv-mobile-link"
              aria-current={isCurrent(l.href) ? "page" : undefined}
              onClick={() => setOpen(false)}
            >
              {l.label}
            </Link>
          ))}
          <Link href="/#converter" className="sv-mobile-link sv-mobile-cta" onClick={() => setOpen(false)}>
            {t.convertCta}
          </Link>
        </div>
      ) : null}
    </header>
  );
}

export function SiteFooter({ config }: FooterProps) {
  const groups = config.footerGroups ?? [];
  return (
    <footer className="sv-footer">
      <div className="sv-footer-inner">
        <div className="sv-footer-brand">
          {config.brandLogo ? (
            <img src={config.brandLogo} className="brand-logo" alt={config.brandName} width={24} height={24} />
          ) : null}
          <span>{config.brandName}</span>
        </div>
        {groups.map((g) => (
          <div key={g.title} className="sv-footer-group">
            <p className="sv-footer-title">{g.title}</p>
            <ul>
              {g.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href}>{l.label}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {config.footerNote ? <p className="sv-footer-note">{config.footerNote}</p> : null}
    </footer>
  );
}

export function SiteChrome({
  config,
  children,
}: HeaderProps & { children: React.ReactNode }) {
  const t = uiStringsFor(config.language);
  return (
    <>
      <a className="sv-skip" href="#main">
        {t.skip}
      </a>
      <SiteHeader config={config} />
      <main id="main">{children}</main>
      <SiteFooter config={config} />
      <SiteEvents />
    </>
  );
}
