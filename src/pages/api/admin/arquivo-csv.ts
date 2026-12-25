import type { APIRoute } from 'astro';

export const prerender = false;

const CSV_HEADER =
  'Ref;Data;Autor;Linha;Matrícula;Veículo;Estado;Modelo;Bandeira;Local;Observações;Paragens visíveis;Publicação FB;Publicação site';

const REPO_CSV_PATH = 'public/static/images/fotos/Fotografias AdB.csv';

function toBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function fromBase64Utf8(b64: string): string {
  const clean = b64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ';' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function isAuthorized(cookies: Parameters<APIRoute>[0]['cookies'], locals: unknown): boolean {
  const runtimeEnv = (locals as any)?.runtime?.env;
  const expectedSecret = runtimeEnv?.ADMIN_SESSION_SECRET ?? import.meta.env.ADMIN_SESSION_SECRET;
  const sessionCookie = cookies.get('adb_admin_session')?.value;
  return Boolean(sessionCookie && expectedSecret && sessionCookie === expectedSecret);
}

function getGithubConfig(locals: unknown) {
  const runtimeEnv = (locals as any)?.runtime?.env;
  return {
    token: runtimeEnv?.GITHUB_TOKEN ?? import.meta.env.GITHUB_TOKEN,
    repo: runtimeEnv?.GITHUB_REPO ?? import.meta.env.GITHUB_REPO,
    branch: runtimeEnv?.GITHUB_BRANCH ?? import.meta.env.GITHUB_BRANCH ?? 'main',
  };
}

function csvContentsUrl(repo: string, branch: string) {
  const encodedPath = REPO_CSV_PATH.split('/').map(encodeURIComponent).join('/');
  return {
    apiUrl: `https://api.github.com/repos/${repo}/contents/${encodedPath}`,
    refQuery: `?ref=${encodeURIComponent(branch)}`,
  };
}

function jsonErr(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export const GET: APIRoute = async ({ cookies, locals }) => {
  if (!isAuthorized(cookies, locals)) return jsonErr('Não autorizado.', 401);
  const { token, repo, branch } = getGithubConfig(locals);
  if (!token || !repo) return jsonErr('Credenciais GitHub em falta.', 500);

  const { apiUrl, refQuery } = csvContentsUrl(repo, branch);
  const res = await fetch(`${apiUrl}${refQuery}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Portal-AdB-Admin',
    },
  });
  if (!res.ok) return jsonErr('Falha ao ler CSV no GitHub.', res.status);

  const data = (await res.json()) as { content?: string; sha?: string };
  const raw = data.content ? fromBase64Utf8(data.content) : CSV_HEADER;
  const lines = raw.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim().length > 0);
  const headers = splitCsvLine(lines[0] || CSV_HEADER);
  const rows = lines.slice(1).map((line, index) => {
    const cells = splitCsvLine(line);
    const record: Record<string, string> = { _lineIndex: String(index + 1), _raw: line };
    headers.forEach((h, i) => {
      record[h] = cells[i] ?? '';
    });
    return record;
  });

  return new Response(JSON.stringify({ headers, rows, sha: data.sha }), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};

export const PATCH: APIRoute = async ({ request, cookies, locals }) => {
  if (!isAuthorized(cookies, locals)) return jsonErr('Não autorizado.', 401);
  const { token, repo, branch } = getGithubConfig(locals);
  if (!token || !repo) return jsonErr('Credenciais GitHub em falta.', 500);

  const body = (await request.json()) as { ref?: string; row?: string; expectedSha?: string };
  const ref = String(body?.ref || '').trim();
  const newRow = String(body?.row || '').trim();
  if (!ref || !newRow) return jsonErr('Ref e linha CSV são obrigatórios.', 400);

  const { apiUrl, refQuery } = csvContentsUrl(repo, branch);
  const ghHeaders = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Portal-AdB-Admin',
    'Content-Type': 'application/json',
  };

  const currentRes = await fetch(`${apiUrl}${refQuery}`, { headers: ghHeaders });
  if (!currentRes.ok) return jsonErr('CSV não encontrado no GitHub.', currentRes.status);

  const current = (await currentRes.json()) as { content: string; sha: string };
  if (body.expectedSha && current.sha !== body.expectedSha) {
    return jsonErr('Conflito de versão: recarrega o CSV antes de guardar.', 409);
  }

  const lines = fromBase64Utf8(current.content).replace(/\r\n/g, '\n').split('\n');
  const header = lines[0] || CSV_HEADER;
  const dataLines = lines.slice(1).filter((l) => l.trim().length > 0);
  const idx = dataLines.findIndex((l) => splitCsvLine(l)[0]?.trim() === ref);
  if (idx === -1) return jsonErr(`Registo ${ref} não encontrado.`, 404);

  dataLines[idx] = newRow;
  const updated = `${[header, ...dataLines].join('\n')}\n`;

  const putRes = await fetch(apiUrl, {
    method: 'PUT',
    headers: ghHeaders,
    body: JSON.stringify({
      message: `data(arquivo): editar registo ${ref}`,
      content: toBase64Utf8(updated),
      sha: current.sha,
      branch,
    }),
  });
  const putJson = (await putRes.json()) as { message?: string; content?: { html_url?: string } };
  if (!putRes.ok) return jsonErr(putJson?.message || 'Erro ao atualizar CSV.', putRes.status);

  return new Response(JSON.stringify({ ok: true, url: putJson?.content?.html_url ?? null }), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};

export const DELETE: APIRoute = async ({ request, cookies, locals }) => {
  if (!isAuthorized(cookies, locals)) return jsonErr('Não autorizado.', 401);
  const { token, repo, branch } = getGithubConfig(locals);
  if (!token || !repo) return jsonErr('Credenciais GitHub em falta.', 500);

  const body = (await request.json()) as { ref?: string; expectedSha?: string };
  const ref = String(body?.ref || '').trim();
  if (!ref) return jsonErr('Ref obrigatório.', 400);

  const { apiUrl, refQuery } = csvContentsUrl(repo, branch);
  const ghHeaders = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Portal-AdB-Admin',
    'Content-Type': 'application/json',
  };

  const currentRes = await fetch(`${apiUrl}${refQuery}`, { headers: ghHeaders });
  if (!currentRes.ok) return jsonErr('CSV não encontrado no GitHub.', currentRes.status);

  const current = (await currentRes.json()) as { content: string; sha: string };
  if (body.expectedSha && current.sha !== body.expectedSha) {
    return jsonErr('Conflito de versão: recarrega o CSV antes de apagar.', 409);
  }

  const lines = fromBase64Utf8(current.content).replace(/\r\n/g, '\n').split('\n');
  const header = lines[0] || CSV_HEADER;
  const dataLines = lines.slice(1).filter((l) => l.trim().length > 0);
  const filtered = dataLines.filter((l) => splitCsvLine(l)[0]?.trim() !== ref);
  if (filtered.length === dataLines.length) return jsonErr(`Registo ${ref} não encontrado.`, 404);

  const updated = `${[header, ...filtered].join('\n')}\n`;

  const putRes = await fetch(apiUrl, {
    method: 'PUT',
    headers: ghHeaders,
    body: JSON.stringify({
      message: `data(arquivo): remover registo ${ref}`,
      content: toBase64Utf8(updated),
      sha: current.sha,
      branch,
    }),
  });
  const putJson = (await putRes.json()) as { message?: string; content?: { html_url?: string } };
  if (!putRes.ok) return jsonErr(putJson?.message || 'Erro ao apagar do CSV.', putRes.status);

  return new Response(JSON.stringify({ ok: true, url: putJson?.content?.html_url ?? null }), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};