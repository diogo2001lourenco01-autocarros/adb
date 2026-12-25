import type { APIRoute } from 'astro';

export const prerender = false;

const ALLOWED_LINES = new Set([
  '44', '122', '700',
  '2', '3', '5', '6', '7', '8', '9', '12', '13', '14', '18', '19', '20', '21',
  '23', '24', '31', '32', '33', '34', '35', '36', '37', '38', '39', '40', '41',
  '42', '43', '45', '46', '50', '52', '53', '54', '57', '58', '59', '60', '63',
  '66', '70', '72', '73', '74', '76', '80', '81', '83', '84', '85', '87', '88',
  '89', '90', '91', '92', '93', '94', '95', '96', '97', '98', '99', '315', '501',
  '900', '907', '911', '914', '920', '928', '933', '935', '937', '942', '943',
  '945', '949', '995',
]);

export const GET: APIRoute = async ({ url, cookies, locals }) => {
  const runtimeEnv = (locals as any)?.runtime?.env;
  const expectedSecret = runtimeEnv?.ADMIN_SESSION_SECRET ?? import.meta.env.ADMIN_SESSION_SECRET;
  const sessionCookie = cookies.get('adb_admin_session')?.value;

  if (!sessionCookie || !expectedSecret || sessionCookie !== expectedSecret) {
    return new Response(JSON.stringify({ error: 'Não autorizado.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const db = runtimeEnv?.DB;
  if (!db) {
    return new Response(JSON.stringify({ error: 'Base de dados D1 (DB) não encontrada.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const date = url.searchParams.get('date');
  const start = url.searchParams.get('start') || date;
  const end = url.searchParams.get('end') || date;
  const onlyOfficial = url.searchParams.get('official') !== '0';

  if (!start || !end) {
    return new Response(JSON.stringify({ error: 'Parâmetros de data em falta.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const res = await db.prepare(`
      SELECT date, bus_id, line_id
      FROM vehicle_daily_alloc
      WHERE date >= ? AND date <= ?
        AND line_id IS NOT NULL
      ORDER BY date ASC, line_id ASC, bus_id ASC
    `).bind(start, end).all();

    const byDate: Record<string, Array<{ carro: string; linha: string }>> = {};

    for (const row of res.results || []) {
      const d = String(row.date);
      const linha = String(row.line_id).trim();
      const carro = String(row.bus_id).trim();

      if (onlyOfficial && !ALLOWED_LINES.has(linha)) continue;

      if (!byDate[d]) byDate[d] = [];
      byDate[d].push({ carro, linha });
    }

    return new Response(JSON.stringify({ ok: true, start, end, days: byDate }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Erro ao ler base de dados D1.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};