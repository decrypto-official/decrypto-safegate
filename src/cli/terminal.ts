/** What every command shares: colours, and running only when invoked directly. */

import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const RESET = '\x1b[0m';
export const DIM = '\x1b[2m';
export const BOLD = '\x1b[1m';
export const RED = '\x1b[31m';
export const YELLOW = '\x1b[33m';
export const GREEN = '\x1b[32m';
export const BLUE = '\x1b[34m';

/**
 * Run a command's main only when its file is the entry point.
 *
 * The tests import pure functions out of these files. An unguarded main() ran
 * on import: `npm test` rewrote DISCLOSURE.md, which hid a stale copy from the
 * check meant to catch one, and started a live census in the background.
 */
export function runIfEntry(moduleUrl: string, main: () => Promise<void>, failure: string): void {
  const entry = process.argv[1];
  // argv[1] is not always a file: under `node -e` it is the first argument.
  if (!entry || !existsSync(entry) || realpathSync(entry) !== fileURLToPath(moduleUrl)) return;
  main().catch((err) => {
    console.error(`\n${RED}${failure}:${RESET} ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
