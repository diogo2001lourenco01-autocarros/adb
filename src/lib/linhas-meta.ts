import linhasMetaRaw from '../data/arquivo-linhas/linhas-meta.json';

export type PeriodoLinha = 'especiais' | 'diurnas-uteis' | 'diurnas-fds' | 'noturnas' | 'previstas';

export interface LinhaMeta {
  cor: string;
  darkText: boolean;
  tipo: string;
  zonas: string[];
  periodos: PeriodoLinha[];
  origem: string;
  destino: string;
}

interface LinhasMetaFile {
  default: LinhaMeta;
  linhas: Record<string, Partial<LinhaMeta>>;
}

const data = linhasMetaRaw as LinhasMetaFile;

export function getLinhaMeta(codigo: string | number | null | undefined): LinhaMeta {
  const key = String(codigo ?? '').trim();
  const override = data.linhas[key] ?? {};
  return {
    cor: override.cor ?? data.default.cor,
    darkText: override.darkText ?? data.default.darkText,
    tipo: override.tipo ?? data.default.tipo,
    zonas: override.zonas ?? data.default.zonas,
    periodos: override.periodos ?? data.default.periodos,
    origem: override.origem ?? data.default.origem,
    destino: override.destino ?? data.default.destino,
  };
}