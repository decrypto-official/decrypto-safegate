'use client';

/**
 * The error boundary for every page under app/.
 *
 * Most pages read the engine's data at render time, and its loaders throw
 * rather than return an empty list. Without a boundary Next renders a generic
 * 500.
 *
 * The rule this page exists to uphold is the same one the scorer applies to
 * token capabilities: an absence must never be presentable as a clean result.
 * A blank registry page and a registry page that could not load look identical
 * to a reader, and only one of them means "there is nothing here".
 *
 * Note on the message: React strips error messages from client boundaries in
 * production builds, replacing them with an opaque `digest`. So this component
 * cannot echo the loader's carefully written explanation to the reader, and
 * does not try. It states what is certainly true in either case, and surfaces
 * the digest so the real message can be found in the server log.
 */

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="notice">
      <h2>This page could not be loaded</h2>
      <p>Something failed on our side. Do not read this as an empty result: nothing was checked.</p>
      {error.digest && <p className="mono source">Reference {error.digest}</p>}
      <button type="button" className="link-button" onClick={reset}>
        Try again
      </button>
    </div>
  );
}
