import type { APIRoute } from 'astro';

export const prerender = false;

interface UploadBody {
  filename?: string;
  folder?: string; // ex.: 'artigos' ou 'arquivo'
  base64?: string;
}

interface GitHubCheckRes {
  sha?: string;
}

export const POST: APIRoute = async ({ request, cookies, locals }) => {
  const runtimeEnv = (locals as any)?.runtime?.env;
  const expectedSecret = runtimeEnv?.ADMIN_SESSION_SECRET ?? import.meta.env.ADMIN_SESSION_SECRET;
  const sessionCookie = cookies.get('adb_admin_session')?.value;

  if (!sessionCookie || !expectedSecret || sessionCookie !== expectedSecret) {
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
    const body = (await request.json()) as UploadBody;
    const rawName = String(body?.filename || '').trim();
    const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, '-');
    const folder = body?.folder === 'arquivo' ? 'arquivo' : 'artigos';
    const rawBase64 = String(body?.base64 || '');
    const cleanBase64 = rawBase64.includes(',') ? rawBase64.split(',')[1] : rawBase64;

    if (!safeName || !cleanBase64) {
      return new Response(JSON.stringify({ error: 'Ficheiro inválido.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const repoPath = `public/static/images/${folder}/${safeName}`;
    const publicPath = `/static/images/${folder}/${safeName}`;
    const apiUrl = `https://api.github.com/repos/${githubRepo}/contents/${repoPath}`;

    const headers = {
      Authorization: `Bearer ${githubToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Portal-AdB-Admin',
      'Content-Type': 'application/json',
    };

    let sha: string | undefined;
    const checkRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(githubBranch)}`, { headers });
    if (checkRes.ok) {
      const existing = (await checkRes.json()) as GitHubCheckRes;
      sha = existing?.sha;
    }

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: `media(${folder}): upload ${safeName}`,
        content: cleanBase64,
        branch: githubBranch,
        ...(sha ? { sha } : {}),
      }),
    });

    if (!putRes.ok) {
      const errData = (await putRes.json()) as { message?: string };
      return new Response(JSON.stringify({ error: errData?.message || 'Erro no upload.' }), {
        status: putRes.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(
      JSON.stringify({ ok: true, publicPath, repoPath, updated: Boolean(sha) }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Erro interno.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};