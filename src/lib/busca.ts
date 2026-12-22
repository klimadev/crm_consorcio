// Util puro de busca sem acento/caixa (client-safe, zero imports).
export function normalizarTextoParaBusca(valor: string): string {
  if (!valor) return "";
  return valor
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function correspondeBusca(valor: string | null | undefined, termoNormalizado: string): boolean {
  if (!valor) return false;
  const termo = normalizarTextoParaBusca(termoNormalizado);
  if (!termo) return true;
  return normalizarTextoParaBusca(valor).includes(termo);
}
