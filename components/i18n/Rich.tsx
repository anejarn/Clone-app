import type { ReactNode } from "react";

/**
 * A catalog text with its light markup, as React nodes: <b>…</b> is bold, <a:name>…</a> a link built by
 * `links[name]` (the text between the tags is the link's label). Anything else is plain text: nothing from a
 * catalog or a placeholder value is ever interpreted as HTML. Values are filled before parsing, so a value must not
 * contain the tags (they are numbers, dates and names of this site's own data).
 */
export function Rich({ text, links = {} }: { text: string; links?: Record<string, (label: ReactNode) => ReactNode> }) {
  const out: ReactNode[] = [];
  const re = /<b>([\s\S]*?)<\/b>|<a:([a-z]+)>([\s\S]*?)<\/a>/g;
  let last = 0;
  let key = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] !== undefined) out.push(<strong key={key++}>{m[1]}</strong>);
    else {
      const link = links[m[2]];
      out.push(link ? <span key={key++}>{link(m[3])}</span> : m[3]);
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}
