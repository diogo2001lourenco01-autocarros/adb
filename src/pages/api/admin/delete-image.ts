import type { APIRoute } from 'astro';

export const prerender = false;

const ALLOWED_FOLDERS = new Set(['fotos', 'artigos']);

function jsonErr(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function isAuthorized(cookies: Parameters<APIRoute>[0]['cookies'], locals: unknown): boolean {
  const runtimeEnv = (locals as any)?.runtime?.env ?? (locals as any)?.cloudflare?.env;
  const expectedSecret = runtimeEnv?.ADMIN_SESSION_SECRET ?? import.meta.env.ADMIN_SESSION_SECRET;
  const sessionCookie = cookies.get('adb_admin_session')?.value;
  return Boolean(sessionCookie && expectedSecret && sessionCookie === expectedSecret);
}

function getGithubConfig(locals: unknown) {
  const runtimeEnv = (locals as any)?.runtime?.env ?? (locals as any)?.cloudflare?.env;
  return {
    token: runtimeEnv?.GITHUB_TOKEN ?? import.meta.env.GITHUB_TOKEN,
    repo: runtimeEnv?.GITHUB_REPO ?? import.meta.env.GITHUB_REPO,
    branch: runtimeEnv?.GITHUB_BRANCH ?? import.meta.env.GITHUB_BRANCH ?? 'main',
  };
}

function normalizeRepoImagePath(input: { path?: string; folder?: string; filename?: string }): string | null {
  if (input.path) {
    let clean = String(input.path).trim().replace(/^\/+/, '');
    if (clean.startsWith('static/images/')) clean = `public/${clean}`;
    const match = clean.match(/^public\/static\/images\/(fotos|artigos)\/([A-Za-z0-9._-]+)$/);
    return match ? clean : null;
  }

  const folder = String(input.folder || '').trim();
  const filename = String(input.filename || '').trim();
  if (!ALLOWED_FOLDERS.has(folder) || !/^[A-Za-z0-9._-]+$/.test(filename)) {
    return null;
  }
  return `public/static/images/${folder}/${filename}`;
}

export const DELETE: APIRoute = async ({ request, cookies, locals }) => {
  if (!isAuthorized(cookies, locals)) return jsonErr('Não autorizado.', 401);

  const { token, repo, branch } = getGithubConfig(locals);
  if (!token || !repo) return jsonErr('Credenciais GitHub em falta.', 500);

  let body: { path?: string; folder?: string; filename?: string };
  try {
    body = (await request.json()) as { path?: string; folder?: string; filename?: string };
  } catch {
    return jsonErr('JSON inválido.', 400);
  }

  const repoPath = normalizeRepoImagePath(body);
  if (!repoPath) {
    return jsonErr('Caminho de imagem inválido ou fora das pastas permitidas (fotos/artigos).', 400);
  }

  const encodedPath = repoPath.split('/').map(encodeURIComponent).join('/');
  const apiUrl = `https://api.github.com/repos/${repo}/contents/${encodedPath}`;
  const ghHeaders = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Portal-AdB-Admin',
    'Content-Type': 'application/json',
  };

  try {
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, { headers: ghHeaders });
    if (!getRes.ok) {
      return jsonErr(
        getRes.status === 404 ? 'Imagem não encontrada no GitHub.' : 'Falha ao consultar imagem no GitHub.',
        getRes.status
      );
    }

    const fileInfo = (await getRes.json()) as { sha?: string };
    if (!fileInfo?.sha) return jsonErr('SHA da imagem não encontrado.', 500);

    const delRes = await fetch(apiUrl, {
      method: 'DELETE',
      headers: ghHeaders,
      body: JSON.stringify({
        message: `chore(arquivo): remover imagem ${repoPath.split('/').pop()}`,
        sha: fileInfo.sha,
        branch,
      }),
    });

    const delData = (await delRes.json()) as { message?: string; commit?: { html_url?: string } };
    if (!delRes.ok) {
      return jsonErr(delData?.message || 'Erro ao apagar imagem no GitHub.', delRes.status);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        path: repoPath,
        url: delData?.commit?.html_url ?? null,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  } catch (err: any) {
    return jsonErr(err?.message || 'Erro interno ao apagar imagem.', 500);
  }
};