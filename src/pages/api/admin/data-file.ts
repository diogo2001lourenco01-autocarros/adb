import type { APIRoute } from 'astro';

export const prerender = false;

const ALLOWED_FILES = new Set(['linhas.json', 'frota.json', 'series.json']);

function toBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64Utf8(b64: string): string {
  const clean = b64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function getAuth(cookies: any, locals: any) {
  const runtimeEnv = (locals as any)?.runtime?.env;
  const expectedSecret = runtimeEnv?.ADMIN_SESSION_SECRET ?? import.meta.env.ADMIN_SESSION_SECRET;
  const sessionCookie = cookies.get('adb_admin_session')?.value;
  const ok = Boolean(sessionCookie && expectedSecret && sessionCookie === expectedSecret);
  return { ok, runtimeEnv };
}

export const GET: APIRoute = async ({ url, cookies, locals }) => {
  const { ok, runtimeEnv } = getAuth(cookies, locals);
  if (!ok) {
    return new Response(JSON.stringify({ error: 'Não autorizado.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const file = String(url.searchParams.get('file') || '').trim();
  if (!ALLOWED_FILES.has(file)) {
    return new Response(JSON.stringify({ error: 'Ficheiro inválido.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const githubToken = runtimeEnv?.GITHUB_TOKEN ?? import.meta.env.GITHUB_TOKEN;
  const githubRepo = runtimeEnv?.GITHUB_REPO ?? import.meta.env.GITHUB_REPO;
  const githubBranch = runtimeEnv?.GITHUB_BRANCH ?? import.meta.env.GITHUB_BRANCH ?? 'main';

  if (!githubToken || !githubRepo) {
    return new Response(JSON.stringify({ error: 'Credenciais GitHub em falta.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const apiUrl = `https://api.github.com/repos/${githubRepo}/contents/src/data/${file}?ref=${encodeURIComponent(githubBranch)}`;
    const res = await fetch(apiUrl, {
      headers: {
        Authorization: `Bearer ${githubToken}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Portal-AdB-Admin',
      },
    });

    if (res.status === 404) {
      return new Response(JSON.stringify({ ok: true, exists: false, data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (!res.ok) {
      return new Response(JSON.stringify({ error: 'Erro ao ler ficheiro no GitHub.' }), {
        status: res.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const json = (await res.json()) as { content?: string; sha?: string };
    const decoded = json.content ? fromBase64Utf8(json.content) : '[]';
    return new Response(
      JSON.stringify({ ok: true, exists: true, data: JSON.parse(decoded), sha: json.sha }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Erro interno.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};

export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const { ok, runtimeEnv } = getAuth(cookies, locals);
  if (!ok) {
    return new Response(JSON.stringify({ error: 'Não autorizado.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const githubToken = runtimeEnv?.GITHUB_TOKEN ?? import.meta.env.GITHUB_TOKEN;
  const githubRepo = runtimeEnv?.GITHUB_REPO ?? import.meta.env.GITHUB_REPO;
  const githubBranch = runtimeEnv?.GITHUB_BRANCH ?? import.meta.env.GITHUB_BRANCH ?? 'main';

  if (!githubToken || !githubRepo) {
    return new Response(JSON.stringify({ error: 'Credenciais GitHub em falta.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const body = (await request.json()) as { file?: string; data?: any; message?: string };
    const file = String(body?.file || '').trim();
    if (!ALLOWED_FILES.has(file)) {
      return new Response(JSON.stringify({ error: 'Ficheiro inválido.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const apiUrl = `https://api.github.com/repos/${githubRepo}/contents/src/data/${file}`;
    const headers = {
      Authorization: `Bearer ${githubToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Portal-AdB-Admin',
      'Content-Type': 'application/json',
    };

    let sha: string | undefined;
    const checkRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(githubBranch)}`, { headers });
    if (checkRes.ok) {
      const existing = (await checkRes.json()) as { sha?: string };
      sha = existing?.sha;
    }

    const contentStr = JSON.stringify(body.data ?? [], null, 2) + '\n';
    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: body?.message || `data: atualizar ${file}`,
        content: toBase64Utf8(contentStr),
        branch: githubBranch,
        ...(sha ? { sha } : {}),
      }),
    });

    if (!putRes.ok) {
      const errData = (await putRes.json()) as { message?: string };
      return new Response(JSON.stringify({ error: errData?.message || 'Erro ao gravar no GitHub.' }), {
        status: putRes.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ ok: true, file, updated: Boolean(sha) }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Erro interno.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};