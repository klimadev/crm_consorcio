import { normalizarTextoParaBusca } from "./busca";
import { Prisma } from "@prisma/client";

const COLUNA_RE = /^[a-z_]\.[a-z_]+$/;

const SUBSTITUICOES: [string, string][] = [
  ["á", "a"], ["à", "a"], ["â", "a"], ["ã", "a"], ["ä", "a"],
  ["é", "e"], ["è", "e"], ["ê", "e"], ["ë", "e"],
  ["í", "i"], ["ì", "i"], ["î", "i"], ["ï", "i"],
  ["ó", "o"], ["ò", "o"], ["ô", "o"], ["õ", "o"], ["ö", "o"],
  ["ú", "u"], ["ù", "u"], ["û", "u"], ["ü", "u"],
  ["ç", "c"],
];

export function semAcentoSql(coluna: string): Prisma.Sql {
  if (!COLUNA_RE.test(coluna)) {
    throw new Error(`Coluna invalida para semAcentoSql: ${coluna}`);
  }
  const c = Prisma.raw(coluna);
  let sql: Prisma.Sql = Prisma.sql`LOWER(${c})`;
  for (const [de, para] of SUBSTITUICOES) {
    sql = Prisma.sql`REPLACE(${sql}, ${de}, ${para})`;
  }
  return sql;
}

export function termoLikeSemAcento(termo: string): string {
  return `%${normalizarTextoParaBusca(termo)}%`;
}
