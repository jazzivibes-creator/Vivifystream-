import React, { useEffect, useRef, useState } from 'react';

declare global {
  interface Window {
    turnstile?: { render: (el: HTMLElement, options: Record<string, unknown>) => string; remove: (id: string) => void };
  }
}

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;
const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/** False when no site key is set, so local development works without a CAPTCHA. */
export const HAS_CAPTCHA = Boolean(SITE_KEY);

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let el = document.querySelector<HTMLScriptElement>(`script[src="${SRC}"]`);
    if (!el) { el = document.createElement('script'); el.src = SRC; el.async = true; document.head.appendChild(el); }
    el.addEventListener('load', () => resolve());
    el.addEventListener('error', () => reject(new Error('captcha script failed')));
  });
}

/** Turnstile tokens work once. Remount this component (change its `key`) after every submit to get a fresh one. */
export const Captcha: React.FC<{ onToken: (token: string | undefined) => void }> = ({ onToken }) => {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!SITE_KEY) return;
    let widgetId: string | undefined;
    loadScript().then(() => {
      if (!box.current || !window.turnstile) return;
      widgetId = window.turnstile.render(box.current, {
        sitekey: SITE_KEY, theme: 'dark',
        callback: (t: string) => onToken(t),
        'expired-callback': () => onToken(undefined),
        'error-callback': () => onToken(undefined),
      });
    }).catch(() => setFailed(true));
    return () => { if (widgetId) window.turnstile?.remove(widgetId); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!SITE_KEY) return null;
  return (
    <>
      <div ref={box} />
      {failed && <p role="alert" className="text-sm text-rose-400">The security check could not load. Reload the page and try again.</p>}
    </>
  );
};
