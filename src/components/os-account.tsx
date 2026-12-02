"use client";

import { useEffect, useRef, useState } from "react";

/*
 * Hemparshwa OS's Chat and profile buttons, for the header of every Deepam app (owner, 2 Dec 2026). The same file is
 * copied into CRM, Vendor Intelligence, RC Dashboard and WalkTrack; keep the copies identical.
 *
 * The browser asks the OS (GET <os>/api/me, with the OS cookie) who is signed in: the menu shows that name and Chat
 * shows the unread count. os = "" on hemparshwa.com, where the OS is the site root of the same host. Signed out, the
 * buttons still lead to the OS, which asks for sign-in. Styles are self-contained (hos-acct-*), so the apps' different CSS doesn't matter.
 */

type Me = { signedIn: false } | { signedIn: true; name: string; unread: number; deskOnly: boolean; admin: boolean };

const CSS = `
.hos-acct{--a-surface:#fcfcfb;--a-inset:#f4f3f0;--a-ink:#0b0b0b;--a-ink2:#52514e;--a-muted:#898781;--a-line:rgba(11,11,11,.1);--a-accent:#2a78d6;--a-page:#f9f9f7;
  position:relative;display:flex;align-items:center;gap:8px;font:14px/1.4 inherit;font-family:inherit}
:root[data-theme=dark] .hos-acct,.dark .hos-acct{--a-surface:#1a1a19;--a-inset:#222220;--a-ink:#fff;--a-ink2:#c3c2b7;--a-muted:#898781;--a-line:rgba(255,255,255,.1);--a-accent:#3987e5;--a-page:#0d0d0d}
@media(prefers-color-scheme:dark){:root:not([data-theme=light]):not(.light) .hos-acct{--a-surface:#1a1a19;--a-inset:#222220;--a-ink:#fff;--a-ink2:#c3c2b7;--a-line:rgba(255,255,255,.1);--a-accent:#3987e5;--a-page:#0d0d0d}}
.hos-acct-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;padding:0;border-radius:999px;border:1px solid var(--a-line);
  background:var(--a-surface);color:var(--a-ink2);box-shadow:0 1px 2px rgba(0,0,0,.05);cursor:pointer;text-decoration:none;transition:background .15s,color .15s}
.hos-acct-btn:hover{background:var(--a-inset);color:var(--a-ink)}
.hos-acct-btn:focus-visible,.hos-acct-item:focus-visible{outline:2px solid var(--a-accent);outline-offset:2px}
.hos-acct-btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.hos-acct-badge{position:absolute;right:-6px;top:-6px;min-width:20px;padding:0 4px;border-radius:999px;border:2px solid var(--a-page);background:var(--a-accent);
  color:#fff;font-size:10px;font-weight:600;line-height:16px;text-align:center;font-variant-numeric:tabular-nums}
.hos-acct-menu{position:absolute;right:0;top:44px;z-index:50;width:256px;padding:6px;border-radius:12px;border:1px solid var(--a-line);background:var(--a-surface);
  box-shadow:0 10px 30px -10px rgba(0,0,0,.25);text-align:left}
.hos-acct-head{padding:8px 12px 10px;border-bottom:1px solid var(--a-line)}
.hos-acct-name{margin:0;font-size:14px;font-weight:600;color:var(--a-ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hos-acct-sub{margin:0;font-size:12px;color:var(--a-muted)}
.hos-acct-group{padding:4px 0}.hos-acct-group+.hos-acct-group,.hos-acct-group+form{border-top:1px solid var(--a-line)}
.hos-acct-label{margin:0;padding:6px 12px 4px;font-size:11px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--a-muted)}
.hos-acct-item{display:flex;width:100%;align-items:center;gap:10px;padding:8px 12px;border:0;border-radius:8px;background:none;color:var(--a-ink2);
  font:inherit;font-size:14px;text-align:left;text-decoration:none;cursor:pointer;box-sizing:border-box}
.hos-acct-item:hover{background:var(--a-inset);color:var(--a-ink)}
.hos-acct-item svg{width:16px;height:16px;flex-shrink:0;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
`;

const UserIcon = () => <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="3.5" /><path d="M5 19.5c1.2-3.2 3.8-5 7-5s5.8 1.8 7 5" /></svg>;

/** The theme switch most apps use: data-theme on <html>, saved as deepam-theme (as the OS does). */
function defaultToggleTheme() {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  const next = dark ? "light" : "dark";
  root.dataset.theme = next;
  try { window.localStorage.setItem("deepam-theme", next); } catch {}
  window.dispatchEvent(new Event("deepam-theme-change"));
}

export function OsAccount({ os, toggleTheme = defaultToggleTheme }: { os: string; toggleTheme?: () => void }) {
  const base = os.replace(/\/$/, "");
  const [me, setMe] = useState<Me | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  // Who is signed in, and the unread count every minute while the page is open.
  useEffect(() => {
    let live = true;
    const load = () => fetch(`${base}/api/me`, { credentials: "include", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { signedIn: false }))
      .then((m: Me) => { if (live) setMe(m); })
      .catch(() => { if (live) setMe({ signedIn: false }); });
    load();
    const t = window.setInterval(load, 60_000);
    return () => { live = false; window.clearInterval(t); };
  }, [base]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  const signedIn = me?.signedIn === true ? me : null;
  const unread = signedIn?.unread ?? 0;

  return (
    <div ref={box} className="hos-acct">
      <style>{CSS}</style>
      <a href={`${base}/chat`} title="Chat" aria-label={unread > 0 ? `Chat, ${unread} unread` : "Chat"} className="hos-acct-btn">
        <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 5h16v11H8l-4 4V5Z" /></svg>
        {unread > 0 && <span className="hos-acct-badge">{unread > 99 ? "99+" : unread}</span>}
      </a>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}
        title={signedIn?.name ?? "Your profile"} aria-label="Your profile and settings" className="hos-acct-btn">
        <UserIcon />
      </button>

      {open && (
        <div role="menu" className="hos-acct-menu">
          <div className="hos-acct-head">
            <p className="hos-acct-name">{signedIn ? signedIn.name : "Hemparshwa OS"}</p>
            <p className="hos-acct-sub">{signedIn ? "Signed in" : "Not signed in"}</p>
          </div>
          <div className="hos-acct-group">
            {signedIn && !signedIn.deskOnly && <a href={`${base}/account`} role="menuitem" className="hos-acct-item"><UserIcon />My account</a>}
            {!signedIn && (
              <a href={`${base}/signin`} role="menuitem" className="hos-acct-item">
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 4H5v16h4M14 8l4 4-4 4M18 12H8" /></svg>Sign in
              </a>
            )}
            <button type="button" role="menuitem" className="hos-acct-item" onClick={() => toggleTheme()}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" /></svg>Light / dark
            </button>
          </div>
          {signedIn?.admin && (
            <div className="hos-acct-group">
              <p className="hos-acct-label">Admin</p>
              <a href={`${base}/dashboard`} role="menuitem" className="hos-acct-item">
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 20h16M7 16v-5M12 16V6M17 16v-8" /></svg>Group Dashboard
              </a>
              <a href={`${base}/data/imports`} role="menuitem" className="hos-acct-item">
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 15V4M8 8l4-4 4 4M5 15v4h14v-4" /></svg>Data &amp; Integrations
              </a>
              <a href={`${base}/settings`} role="menuitem" className="hos-acct-item">
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>Organisation settings
              </a>
            </div>
          )}
          {signedIn && (
            <form method="post" action={`${base}/api/me/signout`} style={{ margin: 0, paddingTop: 4 }}>
              <button type="submit" role="menuitem" className="hos-acct-item">
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" /></svg>Sign out
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
