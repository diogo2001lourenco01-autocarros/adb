import frotaTub from '../data/frota-tub.json';

export type EstadoVeiculo = 'ativo' | 'inativo' | 'abatido' | string;

export interface VeiculoFrota {
  numero_frota: string;
  matricula: string;
  modelo: string;
  estado: EstadoVeiculo;
  observacoes: string;
  ano_primeira_matricula: number | null;
}

export interface FotoArquivo {
  id: string;
  ficheiro: string;
  numero_frota?: string;
  matricula?: string;
  linha?: string;
  data?: string;
  legenda?: string;
}

export interface FotoEnriquecida extends FotoArquivo {
  veiculo: VeiculoFrota | null;
}

const listaFrota = frotaTub as VeiculoFrota[];

const porFrota = new Map<string, VeiculoFrota[]>();
const porMatricula = new Map<string, VeiculoFrota>();

function normalizarMatricula(matricula?: string): string {
  return (matricula || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

for (const veiculo of listaFrota) {
  const frotaKey = String(veiculo.numero_frota ?? '').trim();
  if (frotaKey) {
    if (!porFrota.has(frotaKey)) porFrota.set(frotaKey, []);
    porFrota.get(frotaKey)!.push(veiculo);
  }

  const matKey = normalizarMatricula(veiculo.matricula);
  if (matKey && !porMatricula.has(matKey)) {
    porMatricula.set(matKey, veiculo);
  }
}

export function encontrarVeiculo(
  numeroFrota?: string | number | null,
  matricula?: string | null
): VeiculoFrota | null {
  const matKey = normalizarMatricula(matricula ?? undefined);
  if (matKey) {
    const porMat = porMatricula.get(matKey);
    if (porMat) return porMat;
  }

  const frotaKey = String(numeroFrota ?? '').trim();
  if (frotaKey) {
    const candidatas = porFrota.get(frotaKey);
    if (candidatas && candidatas.length > 0) {
      return candidatas[0];
    }
  }

  return null;
}

export function enriquecerFoto(foto: FotoArquivo): FotoEnriquecida {
  const veiculo = encontrarVeiculo(foto.numero_frota, foto.matricula);
  return {
    ...foto,
    veiculo,
  };
}