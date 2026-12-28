'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';

const LINKS = [
  { href: '/', label: 'Lookup' },
  { href: '/guide', label: 'Guide' },
  { href: '/methodology', label: 'Methodology' },
  { href: '/limitations', label: 'Limitations' },
  { href: '/registry', label: 'Registry' },
  { href: '/patterns', label: 'Patterns' },
  { href: '/disclosure', label: 'Disclosure' },
];

/** The same links twice: in a row when there is room, behind "Menu" when there is not. CSS shows one. */
export function Nav() {
  const pathname = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);

  // <details> has no idea it is a menu, so Escape and a tap outside need saying.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !menu.current?.open) return;
      menu.current.open = false;
      menu.current.querySelector('summary')?.focus();
    };
    const onPointer = (e: PointerEvent) => {
      if (menu.current?.open && !menu.current.contains(e.target as Node)) menu.current.open = false;
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, []);

  const links = (
    <nav className="nav" aria-label="Main">
      {LINKS.map(({ href, label }) => {
        // Lookup reloads, or it would do nothing while a report is open.
        const Tag = href === '/' ? 'a' : Link;
        return (
          <Tag key={href} href={href} aria-current={pathname === href ? 'page' : undefined}>
            {label}
          </Tag>
        );
      })}
    </nav>
  );

  return (
    <>
      {links}
      {/* Keyed on the page, so following a link closes it. */}
      <details className="menu" key={pathname} ref={menu}>
        <summary>Menu</summary>
        {links}
      </details>
    </>
  );
}
