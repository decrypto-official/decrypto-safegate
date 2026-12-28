'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';

const NAV = [
  { section: 'Analyse', items: [{ href: '/', label: 'Lookup' }] },
  {
    section: 'The data',
    items: [
      { href: '/registry', label: 'Registry' },
      { href: '/patterns', label: 'Patterns' },
    ],
  },
  {
    section: 'How it works',
    items: [
      { href: '/guide', label: 'Guide' },
      { href: '/methodology', label: 'Methodology' },
      { href: '/limitations', label: 'Limitations' },
      { href: '/disclosure', label: 'Disclosure' },
    ],
  },
];

/** `variant="bar"` is the same links as one strip, for viewports where the sidebar is hidden. */
export function Nav({ variant = 'sidebar' }: { variant?: 'sidebar' | 'bar' }) {
  const pathname = usePathname();

  if (variant === 'bar') {
    const items = NAV.flatMap((group) => group.items);
    return (
      <nav className="nav-bar" aria-label="Main">
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="nav-item"
            aria-current={pathname === item.href ? 'page' : undefined}
          >
            {item.label}
          </Link>
        ))}
      </nav>
    );
  }

  return (
    <nav className="nav" aria-label="Main">
      {NAV.map((group) => (
        <div key={group.section}>
          <div className="nav-label">{group.section}</div>
          {group.items.map((item) => (
            <Link
              key={item.href}
              className="nav-item"
              href={item.href}
              aria-current={pathname === item.href ? 'page' : undefined}
            >
              {item.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
