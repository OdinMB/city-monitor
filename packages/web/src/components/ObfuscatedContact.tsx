import { Fragment, useMemo } from 'react';
import { siteIdentity, operatorAddress, operatorEmail } from '../site-identity.js';

// The operator's address and email are kept backwards in site-identity.ts to
// deter naïve scrapers, and turned around only here, as the page renders.

export function ObfuscatedEmail({ className }: { className?: string }) {
  const addr = useMemo(() => operatorEmail(siteIdentity), []);

  return (
    <a href={`mailto:${addr}`} className={className}>
      {addr}
    </a>
  );
}

export function ObfuscatedAddress() {
  const lines = useMemo(() => operatorAddress(siteIdentity), []);

  return (
    <address className="not-italic text-sm leading-relaxed">
      {lines.map((line, i) => (
        <Fragment key={i}>
          {line}
          {i < lines.length - 1 && <br />}
        </Fragment>
      ))}
    </address>
  );
}
