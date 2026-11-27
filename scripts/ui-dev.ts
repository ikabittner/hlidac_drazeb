/**
 * Lokální spuštění webové stránky nad SQLite databází (pro vývoj a variantu B).
 *   UI_PASSWORD=tajne npm run ui
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { config } from '../src/config.js';
import { openSqlite } from '../src/db/db.js';
import { handleUi } from '../src/ui/handler.js';
import { ClaudeAssessor } from '../src/core/assess-claude.js';

const db = await openSqlite(config.dbPath);
const appHtml = readFileSync(new URL('../src/ui/app.html', import.meta.url), 'utf8');
const port = Number(process.env.PORT ?? 8787);

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const request = new Request(`http://localhost:${port}${req.url}`, {
    method: req.method,
    headers: Object.entries(req.headers).flatMap(([k, v]) => (v == null ? [] : [[k, Array.isArray(v) ? v.join(', ') : v]])) as [string, string][],
    body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
  });
  const response = await handleUi(request, {
    db: () => db, password: process.env.UI_PASSWORD, appHtml,
    assessor: () => (process.env.ANTHROPIC_API_KEY ? new ClaudeAssessor() : null),
  });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, () => console.log(`Hlídač dražeb: http://localhost:${port}`));
