import { useRef } from 'react';
import { flushSync } from 'react-dom';

/**
 * Moving between a list and the detail of the row chosen in it.
 *
 * On a narrow screen the detail sits below the whole list, so choosing a row
 * would seem to do nothing. There, go to the detail, and offer the way back.
 */
export function useDetail(select: (id: string) => void) {
  const list = useRef<HTMLElement>(null);
  const detail = useRef<HTMLDivElement>(null);

  const go = (target: HTMLElement | null) => {
    target?.scrollIntoView({ block: 'start' });
    target?.focus({ preventScroll: true });
  };

  return {
    list,
    detail,
    choose: (id: string) => {
      flushSync(() => select(id));
      if (window.matchMedia('(max-width: 60rem)').matches) go(detail.current);
    },
    back: () => go(list.current),
  };
}
