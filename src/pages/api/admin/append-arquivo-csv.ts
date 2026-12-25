import type { APIRoute } from 'astro';

export const prerender = false;

const CSV_HEADER =
  'Ref;Data;Autor;Linha;Matrícula;Veículo;Estado;Modelo;Bandeira;Local;Observações;Paragens visíveis;Publicação FB;Publicação site';

// Caminho do CSV dentro do teu repositório no GitHub
const REPO_CSV_PATH = 'public/static/images/fotos/Fotografias AdB.csv';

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
    const body = (await request.json()) as { row?: string; ref?: string };
    const newRow = String(body?.row || '').trim();
    const refLabel = String(body?.ref || 'nova-entrada').trim();

    if (!newRow) {
      return new Response(JSON.stringify({ error: 'Linha CSV vazia.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const encodedPath = REPO_CSV_PATH.split('/').map(encodeURIComponent).join('/');
    const apiUrl = `https://api.github.com/repos/${githubRepo}/contents/${encodedPath}`;

    const headers = {
      Authorization: `Bearer ${githubToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Portal-AdB-Admin',
      'Content-Type': 'application/json',
    };

    let currentContent = CSV_HEADER + '\n';
    let sha: string | undefined;

    const checkRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(githubBranch)}`, { headers });
    if (checkRes.ok) {
      const existing = (await checkRes.json()) as { content?: string; sha?: string };
      sha = existing?.sha;
      if (existing?.content) {
        currentContent = fromBase64Utf8(existing.content);
      }
    }

    // Garante quebra de linha antes de adicionar o novo registo
    const trimmed = currentContent.replace(/\r?\n$/, '');
    const updatedContent = `${trimmed}\n${newRow}\n`;

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: `data(arquivo): adicionar registo ${refLabel} ao CSV`,
        content: toBase64Utf8(updatedContent),
        branch: githubBranch,
        ...(sha ? { sha } : {}),
      }),
    });

    const putData = (await putRes.json()) as { message?: string; content?: { html_url?: string } };

    if (!putRes.ok) {
      return new Response(
        JSON.stringify({ error: putData?.message || 'Erro ao gravar CSV no GitHub.' }),
        { status: putRes.status, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        ok: true,
        path: REPO_CSV_PATH,
        url: putData?.content?.html_url || null,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Erro interno ao atualizar CSV.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};