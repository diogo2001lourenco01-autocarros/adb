import type { APIRoute } from 'astro';

export const prerender = false;

function toBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

interface PublishBody {
  filename?: string;
  content?: string;
  message?: string;
}

interface GitHubCheckResponse {
  sha?: string;
}

interface GitHubPutResponse {
  message?: string;
  content?: {
    html_url?: string;
  };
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
    return new Response(
      JSON.stringify({ error: 'GITHUB_TOKEN ou GITHUB_REPO não configurados na Cloudflare.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = (await request.json()) as PublishBody;
    const filename = String(body?.filename || '').trim().replace(/[^a-zA-Z0-9._-]/g, '-');
    const content = String(body?.content || '');
    const commitMessage = String(body?.message || `docs(radar): publicar ${filename}`);

    if (!filename || !filename.endsWith('.md') || !content) {
      return new Response(
        JSON.stringify({ error: 'Nome de ficheiro (.md) e conteúdo são obrigatórios.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const filePath = `src/content/radar/${filename}`;
    const apiUrl = `https://api.github.com/repos/${githubRepo}/contents/${filePath}`;

    const headers = {
      Authorization: `Bearer ${githubToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Portal-AdB-Admin',
      'Content-Type': 'application/json',
    };

    // Verifica se o ficheiro já existe para obter o SHA (necessário para atualizar)
    let sha: string | undefined;
    const checkRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(githubBranch)}`, { headers });
    if (checkRes.ok) {
      const existing = (await checkRes.json()) as GitHubCheckResponse;
      sha = existing?.sha;
    }

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: commitMessage,
        content: toBase64Utf8(content),
        branch: githubBranch,
        ...(sha ? { sha } : {}),
      }),
    });

    const putData = (await putRes.json()) as GitHubPutResponse;

    if (!putRes.ok) {
      return new Response(
        JSON.stringify({ error: putData?.message || 'Erro ao gravar no GitHub.' }),
        { status: putRes.status, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        ok: true,
        updated: Boolean(sha),
        path: filePath,
        url: putData?.content?.html_url || null,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Erro interno ao publicar artigo.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};