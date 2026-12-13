import { useEffect } from 'react';

interface TelegramWebApp {
  initData: string;
  ready?: () => void;
  openLink?: (url: string) => void;
  viewportStableHeight?: number;
  onEvent?: (event: 'viewportChanged' | 'safeAreaChanged' | 'contentSafeAreaChanged', callback: () => void) => void;
  offEvent?: (event: 'viewportChanged' | 'safeAreaChanged' | 'contentSafeAreaChanged', callback: () => void) => void;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

const telegramEvents = ['viewportChanged', 'safeAreaChanged', 'contentSafeAreaChanged'] as const;

export function useAppViewport() {
  useEffect(() => {
    const root = document.documentElement;
    const visual = window.visualViewport;
    const sdk = document.getElementById('telegram-web-app-sdk');
    let app: TelegramWebApp | undefined;
    let stableHeight = window.innerHeight;
    let stableWidth = window.innerWidth;
    let frame = 0;

    const update = () => {
      const focused = document.activeElement;
      const editable = focused?.matches('textarea, [contenteditable="true"], input:not([type=radio]):not([type=checkbox]):not([type=range]):not([type=file])');
      const telegramHeight = app?.viewportStableHeight;
      const available = typeof telegramHeight === 'number' && Number.isFinite(telegramHeight) && telegramHeight > 0
        ? telegramHeight : window.innerHeight;
      const visible = visual?.height ?? window.innerHeight;
      const sameWidth = Math.abs(window.innerWidth - stableWidth) < 24;
      const keyboard = editable && sameWidth && stableHeight - visible > 100;
      if (!keyboard && available > 0) {
        stableWidth = window.innerWidth;
        stableHeight = available;
      }
      if (stableHeight > 0) root.style.setProperty('--app-height', Math.round(stableHeight) + 'px');
      root.style.setProperty('--app-keyboard-inset', Math.round(keyboard ? Math.max(0, stableHeight - visible - (visual?.offsetTop ?? 0)) : 0) + 'px');
      root.toggleAttribute('data-keyboard-open', Boolean(keyboard));
      const scrollArea = keyboard && focused?.closest<HTMLElement>('[data-keyboard-scroll]');
      if (scrollArea && focused) {
        const field = focused.getBoundingClientRect();
        const area = scrollArea.getBoundingClientRect();
        const bottom = area.bottom - 12;
        if (field.bottom > bottom) scrollArea.scrollTop += field.bottom - bottom;
        else if (field.top < area.top + 12) scrollArea.scrollTop -= area.top + 12 - field.top;
      }
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    const bindTelegram = () => {
      const webApp = window.Telegram?.WebApp;
      const current = webApp?.initData ? webApp : undefined;
      if (current !== app) {
        for (const event of telegramEvents) app?.offEvent?.(event, schedule);
        app = current;
        for (const event of telegramEvents) app?.onEvent?.(event, schedule);
      }
      schedule();
    };

    sdk?.addEventListener('load', bindTelegram);
    window.addEventListener('resize', schedule);
    visual?.addEventListener('resize', schedule);
    visual?.addEventListener('scroll', schedule);
    document.addEventListener('focusin', schedule);
    document.addEventListener('focusout', schedule);
    bindTelegram();

    return () => {
      cancelAnimationFrame(frame);
      sdk?.removeEventListener('load', bindTelegram);
      window.removeEventListener('resize', schedule);
      visual?.removeEventListener('resize', schedule);
      visual?.removeEventListener('scroll', schedule);
      document.removeEventListener('focusin', schedule);
      document.removeEventListener('focusout', schedule);
      for (const event of telegramEvents) app?.offEvent?.(event, schedule);
      root.removeAttribute('data-keyboard-open');
      root.style.removeProperty('--app-height');
      root.style.removeProperty('--app-keyboard-inset');
    };
  }, []);
}
