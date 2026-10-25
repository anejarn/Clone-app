"use client";

import { useEffect } from "react";

/**
 * Keeps the document titled while a page's own title is on its way. Next.js streams a page's metadata: after a
 * client-side navigation or a server action's refresh(), React removes the previous page's <title> as soon as the new
 * tree commits, and the new <title> only arrives with the streamed metadata, sometimes after the page's content is on
 * screen — meanwhile the document has no title (WCAG 2.4.2, axe « document-title »; a screen reader announces
 * nothing).
 *
 * This puts one plain <title> at the end of <head>, outside React. Page titles always win: document.title is the first
 * <title> of the document, and React inserts every new page title before the first one in <head> (react-dom
 * mountHoistable), i.e. before this one. It is only read when no page title is present.
 */
export function TitleFallback({ title }: { title: string }) {
  useEffect(() => {
    const head = document.head;
    const el = document.createElement("title");
    el.dataset.titleFallback = "";
    el.textContent = title;
    const ensure = () => {
      if (el.parentNode !== head || head.lastElementChild !== el) head.appendChild(el);
    };
    ensure();
    const observer = new MutationObserver(ensure);
    observer.observe(head, { childList: true });
    return () => {
      observer.disconnect();
      el.remove();
    };
  }, [title]);
  return null;
}
