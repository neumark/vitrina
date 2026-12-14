// Reads readable folder names from committed index files ([VIT-59](../tickets/VIT-59.md)).
import { marked } from 'marked';
import { frontmatter, parseHTML } from './sources.mjs';

const clean = (value, limit) => value.replace(/\s+/g, ' ').trim().slice(0, limit);

/** Maps each folder path to the first heading and opening paragraph of its index.md. */
export function folderLabels(committed) {
  const labels = new Map();
  for (const path of committed.paths) {
    if (!path.endsWith('/index.md')) continue;
    const { body } = frontmatter(new TextDecoder().decode(committed.read(path)));
    const document = parseHTML(`<html><body>${marked.parse(body)}</body></html>`);
    const first = [...document.body.children].slice(0, 2);
    const heading = first[0]?.tagName === 'H1' ? first[0] : null;
    const paragraph = heading && first[1]?.tagName === 'P' ? first[1] : null;
    const title = clean(heading?.textContent || '', 200);
    if (title) labels.set(path.slice(0, -'index.md'.length), { title, about: clean(paragraph?.textContent || '', 400) });
  }
  return labels;
}
