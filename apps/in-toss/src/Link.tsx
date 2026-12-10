import type { AnchorHTMLAttributes } from "react";

let locked = false;
export function lockNavigation(value: boolean) {
  locked = value;
}
export function navigate(path: string, replace = false) {
  if (locked) return;
  if (replace) history.replaceState(null, "", path);
  else history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}

export default function Link({
  href,
  onClick,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (
          !event.defaultPrevented &&
          href.startsWith("/") &&
          !event.metaKey &&
          !event.ctrlKey
        ) {
          event.preventDefault();
          navigate(href);
        }
      }}
    />
  );
}
