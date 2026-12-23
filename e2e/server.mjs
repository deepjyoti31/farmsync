/**
 * Serves the production build together with a stand-in for Supabase, for the
 * browser tests. It keeps rows in memory, separately for every signed-in user,
 * so tests do not see each other's data and can run at the same time.
 *
 * Like the real one it returns at most 1,000 rows per request, reports the
 * total in Content-Range, and refuses to insert the same id twice. It knows
 * nothing about row level security: that is what supabase/tests is for.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const PORT = Number(process.env.E2E_PORT ?? 5055);
const DIST = path.resolve(process.env.E2E_DIST ?? 'dist-e2e');
const MAX_ROWS = 1000;

/** Rows by user, then table. */
const databases = new Map();
/** What each user's app has sent, for tests that check how often. */
const requests = new Map();
const tableOf = (user, name) => {
  if (!databases.has(user)) databases.set(user, {});
  return (databases.get(user)[name] ??= []);
};

/** Embedded resources: alias in the select, table, and the column holding its id. */
const RELATIONS = {
  field_crops: [['crop', 'crops', 'crop_id'], ['crops', 'crops', 'crop_id'], ['field', 'fields', 'field_id'], ['fields', 'fields', 'field_id']],
  harvests: [['field_crops', 'field_crops', 'field_crop_id']],
  fields: [['farm', 'farms', 'farm_id'], ['farms', 'farms', 'farm_id']],
  financial_transactions: [['category', 'financial_categories', 'category_id'], ['financial_categories', 'financial_categories', 'category_id']],
  inventory: [['category', 'inventory_categories', 'category_id']],
  livestock: [['livestock_type', 'livestock_types', 'livestock_type_id']],
  livestock_health_records: [['livestock', 'livestock', 'livestock_id']],
  organization_members: [['organization', 'organizations', 'organization_id']],
  sustainability_logs: [['fields', 'fields', 'field_id']],
  water_usage: [['fields', 'fields', 'field_id']],
};
/** Column defaults, for rows added without them. */
const DEFAULTS = { notifications: { read: false, dismissed: false, params: {} } };
const embed = (user, table, row, depth = 0) => {
  const full = { ...row };
  if (depth > 3) return full;
  for (const [alias, target, column] of RELATIONS[table] ?? []) {
    const related = tableOf(user, target).find((r) => r.id === row[column]);
    full[alias] = related ? embed(user, target, related, depth + 1) : null;
  }
  return full;
};

const valueAt = (row, column) => column.split('.').reduce((value, key) => value?.[key], row);
const plain = (text) => text.replace(/^"|"$/g, '');
const matches = (row, column, condition) => {
  const [, not, op, wanted] = /^(not\.)?(\w+)\.(.*)$/s.exec(condition);
  const value = valueAt(row, column);
  const text = value === null || value === undefined ? null : String(value);
  const result = {
    eq: () => text === plain(wanted),
    neq: () => text !== plain(wanted),
    is: () => (wanted === 'null' ? text === null : text === wanted),
    ilike: () => text !== null && text.toLowerCase().includes(plain(wanted).replace(/%/g, '').toLowerCase()),
    in: () => wanted.slice(1, -1).split(',').map(plain).includes(text),
    gt: () => text !== null && text > plain(wanted),
    gte: () => text !== null && text >= plain(wanted),
    lt: () => text !== null && text < plain(wanted),
    lte: () => text !== null && text <= plain(wanted),
  }[op]?.();
  if (result === undefined) throw new Error(`e2e/server.mjs does not know the filter "${condition}"`);
  return not ? !result : result;
};
/** Split "a,and(b,in.(c,d))" at the commas that are not inside brackets. */
const splitList = (text) => {
  const parts = [''];
  let depth = 0;
  for (const char of text) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += char;
  }
  return parts;
};
const matchesList = (row, text, combine) =>
  splitList(text)[combine]((part) => {
    if (part.startsWith('and(')) return matchesList(row, part.slice(4, -1), 'every');
    const [column, ...condition] = part.split('.');
    return matches(row, column, condition.join('.'));
  });

const NOT_FILTERS = new Set(['select', 'order', 'limit', 'offset', 'columns', 'on_conflict']);
const select = (user, table, params) => {
  let rows = tableOf(user, table).map((row) => embed(user, table, row));
  for (const [key, value] of params) {
    if (NOT_FILTERS.has(key)) continue;
    rows = key === 'or' ? rows.filter((row) => matchesList(row, value.slice(1, -1), 'some')) : rows.filter((row) => matches(row, key, value));
  }
  for (const order of (params.get('order') ?? '').split(',').filter(Boolean).reverse()) {
    const [column, ...how] = order.split('.');
    const sign = how.includes('desc') ? -1 : 1;
    const nullsLast = how.includes('nullslast') || (sign === 1 && !how.includes('nullsfirst'));
    rows.sort((a, b) => {
      const [x, y] = [a[column] ?? null, b[column] ?? null];
      if (x === null || y === null) return x === y ? 0 : (x === null) === nullsLast ? 1 : -1;
      return sign * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y)));
    });
  }
  return rows;
};

const jwt = (user, secondsLeft) =>
  [{ alg: 'HS256', typ: 'JWT' }, { sub: user, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + secondsLeft }]
    .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
    .join('.') + '.signature';
const userOf = (request) => {
  try {
    return JSON.parse(Buffer.from(request.headers.authorization.split('.')[1], 'base64url')).sub;
  } catch {
    return 'anon';
  }
};
const account = (user) => ({ id: user, email: `${user.slice(0, 8)}@example.com`, user_metadata: tableOf(user, '_metadata')[0] ?? {}, app_metadata: {}, aud: 'authenticated', created_at: '2026-01-01T00:00:00Z' });
const session = (user) => ({ access_token: jwt(user, 3600), refresh_token: user, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: account(user) });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

const handle = (request, response, body) => {
  const url = new URL(request.url, 'http://localhost');
  const json = (status, data, headers = {}) => {
    response.writeHead(status, { 'content-type': 'application/json', ...headers });
    response.end(request.method === 'HEAD' || data === undefined ? undefined : JSON.stringify(data));
  };
  const user = userOf(request);

  // For the tests: fill in, read and count.
  if (url.pathname === '/__seed') {
    const { user: owner, tables } = JSON.parse(body);
    for (const [name, rows] of Object.entries(tables)) tableOf(owner, name).push(...rows);
    return json(200, session(owner));
  }
  if (url.pathname === '/__rows') return json(200, tableOf(url.searchParams.get('user'), url.searchParams.get('table')));
  if (url.pathname === '/__requests') return json(200, requests.get(url.searchParams.get('user')) ?? []);

  if (url.pathname.startsWith('/auth/v1/')) {
    const call = url.pathname.slice('/auth/v1/'.length);
    if (call === 'token') {
      const { email, refresh_token: owner } = JSON.parse(body);
      if (url.searchParams.get('grant_type') === 'refresh_token') return json(200, session(owner));
      const found = [...databases.keys()].find((id) => account(id).email === email);
      return found ? json(200, session(found)) : json(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    }
    if (call === 'user') {
      if (request.method === 'PUT') {
        const { data, password } = JSON.parse(body);
        const metadata = tableOf(user, '_metadata');
        metadata[0] = { ...metadata[0], ...data };
        if (password) tableOf(user, '_passwords').push({ password });
      }
      return json(200, account(user));
    }
    if (call === 'recover') tableOf('anon', '_recovery').push({ email: JSON.parse(body).email, redirect_to: url.searchParams.get('redirect_to') });
    return json(200, {});
  }

  if (url.pathname.startsWith('/rest/v1/')) {
    const table = url.pathname.slice('/rest/v1/'.length);
    if (!requests.has(user)) requests.set(user, []);
    requests.get(user).push(`${request.method} ${table}`);
    if (table === 'rpc/mandi_states') return json(200, [...new Set(tableOf(user, '_mandi_board').map((row) => row.state))].sort());
    if (table === 'rpc/mandi_board') {
      const { p_state: state } = JSON.parse(body || '{}');
      return json(200, tableOf(user, '_mandi_board').filter((row) => !state || row.state === state));
    }
    if (table.startsWith('rpc/')) return json(200, null);

    const rows = tableOf(user, table);
    const wantsRows = (request.headers.prefer ?? '').includes('return=representation');
    if (request.method === 'POST') {
      const added = [JSON.parse(body)].flat().map((row) => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...DEFAULTS[table], ...row }));
      // An upsert that ignores duplicates answers with the rows it did add.
      const unique = url.searchParams.get('on_conflict')?.split(',');
      if (unique) {
        if ((request.headers.prefer ?? '').includes('resolution=merge-duplicates')) {
          for (const row of added) {
            const known = rows.find((r) => unique.every((column) => r[column] === row[column]));
            if (known) Object.assign(known, row, { id: known.id, created_at: known.created_at });
            else rows.push(row);
          }
          return json(201, wantsRows ? added : undefined);
        }
        const fresh = added.filter((row) => !rows.some((r) => unique.every((column) => r[column] === row[column])));
        rows.push(...fresh);
        return json(201, wantsRows ? fresh : undefined);
      }
      const taken = added.find((row) => rows.some((r) => r.id === row.id));
      if (taken) return json(409, { code: '23505', message: `duplicate key value violates unique constraint "${table}_pkey"`, details: `Key (id)=(${taken.id}) already exists.` });
      rows.push(...added);
      return json(201, wantsRows ? added : undefined);
    }
    const found = select(user, table, url.searchParams);
    if (request.method === 'PATCH' || request.method === 'DELETE') {
      const ids = new Set(found.map((row) => row.id));
      if (request.method === 'PATCH') rows.filter((row) => ids.has(row.id)).forEach((row) => Object.assign(row, JSON.parse(body)));
      else databases.get(user)[table] = rows.filter((row) => !ids.has(row.id));
      return json(200, wantsRows ? found : undefined);
    }
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const page = found.slice(offset, offset + Math.min(Number(url.searchParams.get('limit') ?? MAX_ROWS), MAX_ROWS));
    const one = (request.headers.accept ?? '').includes('vnd.pgrst.object');
    if (one && page.length !== 1) return json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' });
    return json(200, one ? page[0] : page, { 'content-range': `${page.length ? `${offset}-${offset + page.length - 1}` : '*'}/${found.length}` });
  }

  if (url.pathname === '/functions/v1/send-alerts') return json(200, { sent: tableOf(user, 'push_subscriptions').length });
  if (url.pathname === '/functions/v1/get-weather') {
    const [weather] = tableOf(user, '_weather');
    return weather ? json(200, weather) : json(500, { error: 'Internal server error' });
  }

  let file = path.join(DIST, path.normalize(url.pathname));
  const missing = !file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory();
  if (missing && url.pathname.startsWith('/assets/')) return json(404, { error: 'gone' });
  if (missing) file = path.join(DIST, 'index.html');
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(response);
};

http
  .createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      try {
        handle(request, response, Buffer.concat(chunks).toString());
      } catch (error) {
        console.error(request.method, request.url, error);
        response.writeHead(500, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ message: String(error) }));
      }
    });
  })
  .listen(PORT, () => console.log(`FarmSync test server on http://localhost:${PORT}`));
