import { z } from "zod/v4";

/**
 * Período humanizado para tools de leitura — resolvido NO SERVIDOR, não no prompt.
 * Aceita linguagem natural ("ultimos 30 dias", "este mes", "ultimo trimestre")
 * e devolve um intervalo concreto {inicio, fim, rotulo}. Nunca inventa datas:
 * qualquer expressão não reconhecida falha com erro estruturado.
 */
export type PeriodoResolvido = { inicio: Date; fim: Date; rotulo: string };

const MESES: Record<string, number> = {
  janeiro: 0, fevereiro: 1, marco: 2, abril: 3, maio: 4, junho: 5,
  julho: 6, agosto: 7, setembro: 8, outubro: 9, novembro: 10, dezembro: 11,
};

function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

function inicioDia(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function fimDia(d: Date): Date {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}
function somarDias(d: Date, dias: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + dias);
  return x;
}
function inicioMes(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
}
function fimMes(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
}

export function resolverPeriodoHumanizado(
  expressao: string,
  agora: Date = new Date(),
): PeriodoResolvido | null {
  const t = normalizar(expressao).replace(/\s+/g, " ");
  const hoje = inicioDia(agora);
  const fimHoje = fimDia(agora);

  // ultimos N dias / ultimas N semanas / ultimos N meses (inclui hoje)
  const rel = t.match(
    /^ultim[oa]s?\s+(\d{1,4})\s+(dias?|semanas?|meses?|horas?)$/,
  );
  if (rel) {
    const n = Number(rel[1]);
    if (!Number.isFinite(n) || n < 1) return null;
    const unidade = rel[2];
    if (unidade.startsWith("dia")) {
      return { inicio: somarDias(hoje, -(n - 1)), fim: fimHoje, rotulo: `ultimos ${n} dias` };
    }
    if (unidade.startsWith("semana")) {
      return { inicio: somarDias(hoje, -(n * 7 - 1)), fim: fimHoje, rotulo: `ultimas ${n} semanas` };
    }
    if (unidade.startsWith("mes")) {
      const inicio = new Date(hoje.getFullYear(), hoje.getMonth() - (n - 1), 1, 0, 0, 0, 0);
      return { inicio, fim: fimHoje, rotulo: `ultimos ${n} meses` };
    }
    // horas: janela nas ultimas N horas ate agora
    return {
      inicio: new Date(agora.getTime() - n * 3_600_000),
      fim: agora,
      rotulo: `ultimas ${n} horas`,
    };
  }

  if (t === "hoje") return { inicio: hoje, fim: fimHoje, rotulo: "hoje" };
  if (t === "ontem") {
    const o = somarDias(hoje, -1);
    return { inicio: o, fim: fimDia(o), rotulo: "ontem" };
  }
  if (t === "esta semana" || t === "essa semana") {
    const diaSemana = hoje.getDay() || 7; // seg=1..dom=7
    const seg = somarDias(hoje, -(diaSemana - 1));
    return { inicio: seg, fim: fimDia(somarDias(seg, 6)), rotulo: "esta semana" };
  }
  if (t === "semana passada") {
    const diaSemana = hoje.getDay() || 7;
    const segPassada = somarDias(hoje, -(diaSemana - 1) - 7);
    return { inicio: segPassada, fim: fimDia(somarDias(segPassada, 6)), rotulo: "semana passada" };
  }
  if (t === "este mes" || t === "esse mes" || t === "mes atual") {
    return { inicio: inicioMes(hoje), fim: fimMes(hoje), rotulo: "este mes" };
  }
  if (t === "mes passado" || t === "ultimo mes") {
    const ant = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
    return { inicio: inicioMes(ant), fim: fimMes(ant), rotulo: "mes passado" };
  }
  if (t === "este ano" || t === "ano atual") {
    return {
      inicio: new Date(hoje.getFullYear(), 0, 1, 0, 0, 0, 0),
      fim: new Date(hoje.getFullYear(), 11, 31, 23, 59, 59, 999),
      rotulo: "este ano",
    };
  }
  if (t === "ano passado" || t === "ultimo ano") {
    const ano = hoje.getFullYear() - 1;
    return {
      inicio: new Date(ano, 0, 1, 0, 0, 0, 0),
      fim: new Date(ano, 11, 31, 23, 59, 59, 999),
      rotulo: "ano passado",
    };
  }
  // trimestres (anos civis: T1 jan-mar ...)
  const trimestreAtual = Math.floor(hoje.getMonth() / 3);
  const inicioTrim = (ano: number, trim: number) =>
    new Date(ano, trim * 3, 1, 0, 0, 0, 0);
  const fimTrim = (ano: number, trim: number) =>
    new Date(ano, trim * 3 + 3, 0, 23, 59, 59, 999);
  if (t === "este trimestre") {
    return {
      inicio: inicioTrim(hoje.getFullYear(), trimestreAtual),
      fim: fimTrim(hoje.getFullYear(), trimestreAtual),
      rotulo: "este trimestre",
    };
  }
  if (t === "trimestre passado" || t === "ultimo trimestre") {
    const total = hoje.getFullYear() * 4 + trimestreAtual - 1;
    const ano = Math.floor(total / 4);
    const trim = ((total % 4) + 4) % 4;
    return { inicio: inicioTrim(ano, trim), fim: fimTrim(ano, trim), rotulo: "trimestre passado" };
  }
  // nome de mes (opcionalmente "mes de abril", "abril de 2026")
  const mMes = t.match(/^(?:mes de )?([a-z]+)(?: de (\d{4}))?$/);
  if (mMes && mMes[1] in MESES) {
    const mes = MESES[mMes[1]];
    const ano = mMes[2] ? Number(mMes[2]) : hoje.getFullYear();
    const base = new Date(ano, mes, 1);
    return { inicio: inicioMes(base), fim: fimMes(base), rotulo: t };
  }
  // YYYY-MM
  const mIso = t.match(/^(\d{4})-(0[1-9]|1[0-2])$/);
  if (mIso) {
    const base = new Date(Number(mIso[1]), Number(mIso[2]) - 1, 1);
    return { inicio: inicioMes(base), fim: fimMes(base), rotulo: t };
  }
  // DD/MM/AAAA a DD/MM/AAAA ou YYYY-MM-DD a YYYY-MM-DD
  const mRange = t.match(
    /^(\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})\s+a\s+(\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})$/,
  );
  if (mRange) {
    const parse = (s: string) => {
      if (s.includes("/")) {
        const [d, m, a] = s.split("/").map(Number);
        return new Date(a, m - 1, d);
      }
      return new Date(`${s}T00:00:00`);
    };
    const ini = parse(mRange[1]);
    const fim = parse(mRange[2]);
    if (Number.isNaN(ini.getTime()) || Number.isNaN(fim.getTime()) || fim < ini) return null;
    return { inicio: inicioDia(ini), fim: fimDia(fim), rotulo: t };
  }
  return null;
}

/** Campo zod reutilizavel: periodo humano OU datas ISO explicitas (retrocompativel). */
export const campoPeriodoHumanizado = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .describe(
    'Periodo em linguagem natural, EX: "ultimos 30 dias", "ultimos 32 dias", "hoje", "ontem", "esta semana", "este mes", "mes passado", "ultimo trimestre", "este ano", "abril de 2026" ou "2026-04". Resolvido no servidor para datas concretas.',
  );

/**
 * Resolve data_inicial/data_final + periodo humano num intervalo unico.
 * Precedencia: periodo > mes_referencia > datas explicitas. Retorna erro estruturado se invalido.
 */
export function resolverFaixaPeriodo(args: {
  periodo?: string;
  mes_referencia?: string;
  data_inicial?: string;
  data_final?: string;
}): { faixa: PeriodoResolvido | null; erro?: string } {
  if (args.periodo) {
    const resolvido = resolverPeriodoHumanizado(args.periodo);
    if (!resolvido) {
      return {
        faixa: null,
        erro:
          'Periodo nao reconhecido. Use ex.: "ultimos 30 dias", "este mes", "mes passado", "ultimo trimestre", "2026-04" ou datas explicitas.',
      };
    }
    return { faixa: resolvido };
  }
  if (args.mes_referencia) {
    const resolvido = resolverPeriodoHumanizado(args.mes_referencia);
    if (resolvido) return { faixa: resolvido };
  }
  if (args.data_inicial || args.data_final) {
    const inicio = args.data_inicial
      ? new Date(`${args.data_inicial.slice(0, 10)}T00:00:00`)
      : undefined;
    const fim = args.data_final
      ? new Date(`${args.data_final.slice(0, 10)}T23:59:59.999`)
      : undefined;
    if (
      (inicio && Number.isNaN(inicio.getTime())) ||
      (fim && Number.isNaN(fim.getTime())) ||
      (inicio && fim && fim < inicio)
    ) {
      return { faixa: null, erro: "Janela de datas invalida." };
    }
    return {
      faixa: {
        inicio: inicio ?? new Date(1970, 0, 1),
        fim: fim ?? new Date(2100, 0, 1),
        rotulo: "datas explicitas",
      },
    };
  }
  return { faixa: null };
}

export function rotuloFaixa(faixa: PeriodoResolvido): string {
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return `${faixa.rotulo} (${iso(faixa.inicio)} a ${iso(faixa.fim)})`;
}
