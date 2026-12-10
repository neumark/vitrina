// Shared, parameter-only FTS query preparation ([VIT-21](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-21.md)).
export const SQL = `SELECT p.path, p.kind, p.start_ms AS startMs,
  snippet(passages_fts, 0, '', '', '…', 12) AS snippet
  FROM passages_fts JOIN passages p ON p.id=passages_fts.rowid
  WHERE passages_fts MATCH ? ORDER BY bm25(passages_fts) LIMIT 200`;

export function matchQuery(query) {
  const words = String(query).normalize('NFKC').match(/[\p{L}\p{N}]+/gu)?.slice(0, 8) || [];
  return words.map(word => '"' + word + '"').join(' AND ');
}

export function collectHits(rows, limit = 10) {
  const seen = new Set(), result = [];
  for (const row of rows) {
    if (seen.has(row.path)) continue;
    seen.add(row.path);
    result.push({ path: row.path, kind: row.kind, startMs: row.startMs, snippet: row.snippet });
    if (result.length >= Math.max(1, Math.min(20, limit))) break;
  }
  return result;
}
