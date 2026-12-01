import type { ResultadoOperacao } from "@/lib/dominio";

export function erroInterno<T>(erro: string): ResultadoOperacao<T> {
  return { ok: false, erro, codigo: "ERRO_INTERNO" };
}

export function semPermissao<T>(erro = "Sem permissão."): ResultadoOperacao<T> {
  return { ok: false, erro, codigo: "SEM_PERMISSAO" };
}

export function validacao<T>(erro: string): ResultadoOperacao<T> {
  return { ok: false, erro, codigo: "VALIDACAO" };
}

export function naoEncontrado<T>(erro: string): ResultadoOperacao<T> {
  return { ok: false, erro, codigo: "NAO_ENCONTRADO" };
}

export function conflito<T>(erro: string): ResultadoOperacao<T> {
  return { ok: false, erro, codigo: "CONFLITO" };
}
