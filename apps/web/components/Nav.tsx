'use client';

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
  const links = (
    <nav className="nav" aria-label="Main">
      {LINKS.map(({ href, label }) => (
        <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );

  return (
    <>
      {links}
      {/* Keyed on the page, so following a link closes it. */}
      <details className="menu" key={pathname}>
        <summary>Menu</summary>
        {links}
      </details>
    </>
  );
}
