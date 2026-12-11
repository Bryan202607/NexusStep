/** Mini-rendu Markdown sans HTML brut (sûr par construction) : paragraphes, listes, tableaux, blocs de code, **gras**, `code`. */
export type Inline = { t: "text" | "bold" | "code"; v: string };
export type Block =
  | { k: "p"; inl: Inline[] }
  | { k: "ul" | "ol"; items: Inline[][] }
  | { k: "code"; text: string }
  | { k: "table"; head: Inline[][]; rows: Inline[][][] };

export function inline(s: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ t: "text", v: s.slice(last, m.index) });
    out.push(m[1] !== undefined ? { t: "bold", v: m[1] } : { t: "code", v: m[2] ?? "" });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ t: "text", v: s.slice(last) });
  return out;
}

const cells = (l: string) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => inline(c.trim()));

export function parse(md: string): Block[] {
  const lines = md.split("\n"), out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i] ?? "";
    if (!l.trim()) { i++; continue; }
    if (l.startsWith("```")) {
      const buf: string[] = []; i++;
      while (i < lines.length && !(lines[i] ?? "").startsWith("```")) buf.push(lines[i++] ?? "");
      i++; out.push({ k: "code", text: buf.join("\n") }); continue;
    }
    if (l.startsWith("|")) {
      const rows: string[] = [];
      while (i < lines.length && (lines[i] ?? "").startsWith("|")) rows.push(lines[i++] ?? "");
      out.push({ k: "table", head: cells(rows[0] ?? ""), rows: rows.slice(2).map(cells) }); continue;
    }
    const ol = /^\d+\.\s+/, ul = /^[-*]\s+/;
    if (ol.test(l) || ul.test(l)) {
      const re = ol.test(l) ? ol : ul, items: Inline[][] = [];
      while (i < lines.length && re.test(lines[i] ?? "")) items.push(inline((lines[i++] ?? "").replace(re, "")));
      out.push({ k: re === ol ? "ol" : "ul", items }); continue;
    }
    const buf: string[] = [];
    while (i < lines.length && (lines[i] ?? "").trim() && !(lines[i] ?? "").startsWith("|") && !(lines[i] ?? "").startsWith("```")) buf.push((lines[i++] ?? "").trim());
    out.push({ k: "p", inl: inline(buf.join(" ")) });
  }
  return out;
}
