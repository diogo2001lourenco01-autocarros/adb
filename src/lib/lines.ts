export interface LineGroup {
  name: string;
  cls: string;
  color: string;
  darkText: boolean;
  lines: number[];
}

export const TERMINAL_GROUPS: LineGroup[] = [
  { name: 'Linhas Especiais', cls: 'term-especiais', color: '#ffffff', darkText: true, lines: [44, 122, 700] },
  { name: 'Avenida Central', cls: 'term-central', color: '#d62828', darkText: false, lines: [3, 33, 72, 73, 81, 92, 93, 99, 315, 501, 900, 911, 914, 920, 928, 933, 935, 937, 942, 945, 949] },
  { name: 'Praça Conde de Agrolongo', cls: 'term-agrolongo', color: '#0067b8', darkText: false, lines: [14, 21, 32, 35, 46, 50, 54, 84] },
  { name: 'Rua do Raio', cls: 'term-raio', color: '#1f9d3a', darkText: false, lines: [18, 38, 39, 57, 58, 70, 88, 97] },
  { name: 'Avenida da Liberdade', cls: 'term-liberdade', color: '#f28500', darkText: true, lines: [12, 20, 34, 59, 60, 76, 83] },
  { name: 'Avenida General Norton de Matos', cls: 'term-norton', color: '#7e42b2', darkText: false, lines: [6, 13, 23, 36, 37, 53] },
  { name: 'Rua 25 de Abril', cls: 'term-25abril', color: '#f5cb00', darkText: true, lines: [8, 31, 63] },
  { name: 'Atravessam a cidade', cls: 'term-atravessam', color: '#1b242c', darkText: false, lines: [2, 5, 7, 9, 19, 24, 45, 66, 80, 89, 90, 91, 95, 96, 907, 995] },
  { name: 'Urbanas e Circulares', cls: 'term-circulares', color: '#00a3ad', darkText: false, lines: [40, 41, 42, 43, 52, 74, 85, 87, 94, 98, 943] },
];

export const NO_ROUTE_LINES = new Set(['44', '122', '700']);

export const PLANNED_LINES = [
  { short_name: '100', long_name: 'Linha prevista', cls: 'term-raio', color: '#1f9d3a', planned: true },
  { short_name: '101', long_name: 'Linha prevista', cls: 'term-raio', color: '#1f9d3a', planned: true },
  { short_name: '940', long_name: 'Linha prevista', cls: 'term-circulares', color: '#00a3ad', planned: true },
  { short_name: '941', long_name: 'Linha prevista', cls: 'term-circulares', color: '#00a3ad', planned: true },
];

const LINE_MAP = new Map<string, { cls: string; color: string; darkText: boolean }>();

for (const g of TERMINAL_GROUPS) {
  for (const num of g.lines) {
    LINE_MAP.set(String(num), { cls: g.cls, color: g.color, darkText: g.darkText });
  }
}
for (const p of PLANNED_LINES) {
  LINE_MAP.set(String(p.short_name), { cls: p.cls, color: p.color, darkText: false });
}

export function getLineMeta(linha: string | number) {
  const key = String(linha).trim();
  const found = LINE_MAP.get(key);
  if (found) return { ...found, conhecida: true, noRoute: NO_ROUTE_LINES.has(key) };
  return { cls: 'term-especiais', color: '#ffffff', darkText: true, conhecida: false, noRoute: true };
}