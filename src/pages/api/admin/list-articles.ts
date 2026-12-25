import type { APIRoute } from 'astro';

export const prerender = false;

interface GitHubFile {
  name: string;
  path: string;
  sha: string;
  type: string;
}

interface GitHubContentRes {
  content?: string;
  encoding?: string;
  sha?: string;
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

  const githubToken = runtimeEnv?.GITHUB_TOKEN ?? import.meta.env.GITHUB_TOKEN;
  const githubRepo = runtimeEnv?.GITHUB_REPO ?? import.meta.env.GITHUB_REPO;
  const githubBranch = runtimeEnv?.GITHUB_BRANCH ?? import.meta.env.GITHUB_BRANCH ?? 'main';

  if (!githubToken || !githubRepo) {
    return new Response(JSON.stringify({ error: 'Credenciais GitHub em falta.' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const headers = {
    Authorization: `Bearer ${githubToken}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Portal-AdB-Admin',
  };

  const fileParam = url.searchParams.get('file');

  try {
    // Se pedir um ficheiro específico, devolve o conteúdo
    if (fileParam) {
      const safeName = fileParam.replace(/[^a-zA-Z0-9._-]/g, '-');
      const apiUrl = `https://api.github.com/repos/${githubRepo}/contents/src/content/radar/${safeName}?ref=${encodeURIComponent(githubBranch)}`;
      const res = await fetch(apiUrl, { headers });
      if (!res.ok) {
        return new Response(JSON.stringify({ error: 'Artigo não encontrado.' }), {
          status: res.status,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const data = (await res.json()) as GitHubContentRes;
      const content = data.content ? fromBase64Utf8(data.content) : '';
      return new Response(JSON.stringify({ ok: true, filename: safeName, content }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Caso contrário, lista todos os .md em src/content/radar/
    const listUrl = `https://api.github.com/repos/${githubRepo}/contents/src/content/radar?ref=${encodeURIComponent(githubBranch)}`;
    const res = await fetch(listUrl, { headers });
    if (!res.ok) {
      return new Response(JSON.stringify({ error: 'Não foi possível listar artigos.' }), {
        status: res.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const items = (await res.json()) as GitHubFile[];
    const files = items
      .filter((f) => f.type === 'file' && f.name.endsWith('.md'))
      .map((f) => f.name)
      .sort()
      .reverse();

    return new Response(JSON.stringify({ ok: true, files }), {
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