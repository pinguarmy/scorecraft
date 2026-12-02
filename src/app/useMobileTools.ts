import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

/** Keep in sync with the narrow-screen breakpoint in the stylesheet. */
const COMPACT_QUERY = '(max-width: 999px)';
const STACKED_QUERY = '(max-width: 760px)';

/** Async handlers need the current layout, not the layout from their first render. */
export const isCompactLayout = () => window.matchMedia(COMPACT_QUERY).matches;

const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], summary, [tabindex="0"]';

/** The tools target scrolls below practice without expanding any one section. */
export type ToolsSection = 'practice' | 'tools' | 'review' | 'sound' | 'export';

/** The mobile panel's ID is also used by its trigger's aria-controls attribute. */
export const TOOLS_PANEL_ID = 'practice-tools';

/**
 * On narrow screens, lock page scrolling and keep focus inside the open tools panel,
 * then return focus to its trigger. On wide screens, scroll to the requested section.
 */
export function useMobileTools(reviewRef: RefObject<HTMLDetailsElement | null>) {
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [compactLayout, setCompactLayout] = useState(isCompactLayout);
  const [stackedLayout, setStackedLayout] = useState(() => window.matchMedia(STACKED_QUERY).matches);
  // Scan completion can call openTools from an earlier render. Read the current panel state.
  const openRef = useRef(false);
  openRef.current = mobileToolsOpen;
  const toolsRef = useRef<HTMLDivElement>(null);
  const practiceTriggerRef = useRef<HTMLButtonElement>(null);
  const toolsTriggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const media = window.matchMedia(COMPACT_QUERY);
    const update = () => {
      setCompactLayout(media.matches);
      if (!media.matches) setMobileToolsOpen(false);
    };
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const media = window.matchMedia(STACKED_QUERY);
    const update = () => setStackedLayout(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!compactLayout || !mobileToolsOpen) return;
    const panel = toolsRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // A collapsed section exposes only its own summary to the focus trap.
    const focusable = () =>
      Array.from(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter((element) => {
        if (!element.checkVisibility()) return false;
        for (let ancestor = element.parentElement; ancestor && ancestor !== panel; ancestor = ancestor.parentElement) {
          if (
            ancestor instanceof HTMLDetailsElement &&
            !ancestor.open &&
            ancestor.querySelector(':scope > summary') !== element
          ) {
            return false;
          }
        }
        return true;
      });
    const frame = requestAnimationFrame(() => (focusable()[0] ?? panel)?.focus());
    const handleKey = (event: KeyboardEvent) => {
      // The shortcuts dialog can open over this sheet; only the top modal handles keys.
      if (event.target instanceof Element && event.target.closest('dialog:modal')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setMobileToolsOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      const first = items[0];
      const last = items.at(-1);
      if (!first || !last) {
        event.preventDefault();
        panel?.focus();
        return;
      }
      if (event.shiftKey && (document.activeElement === first || !panel?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !panel?.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKey, true);
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKey, true);
      toolsTriggerRef.current?.focus({ preventScroll: true });
    };
  }, [compactLayout, mobileToolsOpen]);

  /** Open the panel or scroll to the section, and expand its details. */
  function openTools(section: ToolsSection = 'practice') {
    const compact = isCompactLayout();
    if (!openRef.current) {
      toolsTriggerRef.current =
        document.activeElement instanceof HTMLElement && document.activeElement !== document.body
          ? document.activeElement
          : practiceTriggerRef.current;
    }
    if (section === 'review' && reviewRef.current) reviewRef.current.open = true;
    if (section === 'sound') {
      const target = document.querySelector<HTMLDetailsElement>('.sound-settings');
      if (target) target.open = true;
    }
    if (section === 'export') {
      const target = document.querySelector<HTMLDetailsElement>('.export-settings');
      if (target) target.open = true;
    }
    if (compact) {
      openRef.current = true;
      setMobileToolsOpen(true);
    }
    const id =
      section === 'practice' ? 'current-practice' : section === 'tools' ? 'sound-settings' : section + '-settings';
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        // The inspector mounts with the score, so a section requested while the score opens is expanded here.
        if (section === 'review' || section === 'sound' || section === 'export') {
          const details = reviewRef.current && section === 'review' ? reviewRef.current : document.getElementById(id);
          if (details instanceof HTMLDetailsElement) details.open = true;
        }
        const target = document.getElementById(id);
        if (isCompactLayout()) {
          const panel = toolsRef.current;
          if (panel && target) {
            const headerHeight = panel.querySelector('.mobile-tools-header')?.getBoundingClientRect().height ?? 0;
            panel.scrollTop +=
              target.getBoundingClientRect().top - panel.getBoundingClientRect().top - headerHeight - 12;
          }
        } else {
          target?.scrollIntoView({ block: 'start', behavior: 'instant' });
        }
      }),
    );
  }

  /** Content outside an open mobile panel is inert. */
  const sheetOpen = compactLayout && mobileToolsOpen;

  return {
    compactLayout,
    stackedLayout,
    mobileToolsOpen,
    setMobileToolsOpen,
    sheetOpen,
    toolsRef,
    practiceTriggerRef,
    openTools,
  };
}

export type MobileTools = ReturnType<typeof useMobileTools>;
