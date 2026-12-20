import { Link } from 'react-router-dom';

export function Footer() {
  const links = [
    { to: '/about', label: 'About' },
    { to: '/help', label: 'Help' },
    { to: '/feedback', label: 'Feedback' },
    { to: '/updates', label: 'Updates' },
    { to: '/terms', label: 'Terms' },
    { to: '/privacy', label: 'Privacy' },
  ];

  return (
    <footer className="mt-8 pb-6 text-center text-xs text-surface-muted">
      <nav
        aria-label="Footer navigation"
        className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1"
      >
        {links.map((item, idx) => (
          <span key={item.to} className="inline-flex items-center gap-2">
            {idx > 0 && <span aria-hidden="true">·</span>}
            <Link
              to={item.to}
              className="rounded px-1 py-0.5 transition hover:text-surface-text hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-success"
            >
              {item.label}
            </Link>
          </span>
        ))}
      </nav>
    </footer>
  );
}
