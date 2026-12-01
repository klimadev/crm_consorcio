import { createHmac, randomBytes } from "node:crypto";
import { contextoMcp } from "@/lib/contexto-operacao";
import type { ContextoOperacao, TipoTitular } from "@/lib/dominio";
import { prisma } from "@/lib/prisma";
import type { SessaoToken } from "@/lib/tipos";
import { resolverTitularSessao, sessaoDoFuncionario } from "@/lib/mcp/identidade";

const PEPPER_DESENVOLVIMENTO = "crm-api-key-pepper-apenas-desenvolvimento";

export class ErroChaveApi extends Error {
  constructor(
    public readonly status: 400 | 401 | 403 | 404 | 409 | 503,
    public readonly codigo: string,
    message: string,
  ) {
    super(message);
    this.name = "ErroChaveApi";
  }
}

function obterPepper(pepper?: string) {
  const configurado = pepper ?? process.env.API_KEY_PEPPER;
  if (configurado && configurado.length >= 32) return configurado;
  if (process.env.NODE_ENV !== "production" && !pepper) {
    return PEPPER_DESENVOLVIMENTO;
  }
  throw new ErroChaveApi(
    503,
    "API_KEY_DESABILITADA",
    "API_KEY_PEPPER seguro (mínimo de 32 caracteres) não configurado.",
  );
}

export function calcularHashChaveApi(segredo: string, pepper?: string) {
  return createHmac("sha256", obterPepper(pepper)).update(segredo).digest("hex");
}

export function criarMaterialChaveApi(options?: { pepper?: string }) {
  const prefixo = randomBytes(6).toString("hex");
  const secreto = randomBytes(32).toString("base64url");
  const segredo = `mcp_${prefixo}_${secreto}`;
  return {
    segredo,
    prefixo,
    hash: calcularHashChaveApi(segredo, options?.pepper),
  };
}

export function extrairBearerChaveApi(header: string | null) {
  const match = header?.match(/^Bearer (mcp_[a-f0-9]{12}_[A-Za-z0-9_-]{43})$/);
  return match?.[1] ?? null;
}

type ChaveResolvida = {
  id: string;
  id_empresa: string;
  id_titular: string;
  tipo_titular: string;
  agente_padrao_id: string | null;
  estado: string;
  expira_em: Date | null;
};

export type ResultadoResolverChaveApi =
  | { ok: true; contexto: ContextoOperacao; chave: ChaveResolvida }
  | { ok: false; status: 401 | 403 | 503; codigo: string; erro: string };

function negarResolver(
  status: 401 | 403 | 503,
  codigo: string,
  erro: string,
): ResultadoResolverChaveApi {
  return { ok: false, status, codigo, erro };
}

export async function resolverChaveApi(
  segredo: string,
  options?: { correlationId?: string; idAgente?: string; agora?: Date },
): Promise<ResultadoResolverChaveApi> {
  let chave: ChaveResolvida | null;
  try {
    chave = await prisma.chaveApi.findUnique({
      where: { hash_segredo: calcularHashChaveApi(segredo) },
      select: {
        id: true,
        id_empresa: true,
        id_titular: true,
        tipo_titular: true,
        agente_padrao_id: true,
        estado: true,
        expira_em: true,
      },
    });
  } catch (erro) {
    if (erro instanceof ErroChaveApi) {
      return negarResolver(erro.status as 503, erro.codigo, erro.message);
    }
    throw erro;
  }

  const agora = options?.agora ?? new Date();
  if (
    !chave ||
    chave.estado !== "ATIVA" ||
    (chave.expira_em !== null && chave.expira_em.getTime() <= agora.getTime())
  ) {
    return negarResolver(401, "NAO_AUTENTICADO", "Credencial inválida ou expirada.");
  }

  let sessao: SessaoToken;
  let tipoTitular: TipoTitular;
  if (chave.tipo_titular === "FUNCIONARIO") {
    const funcionario = await prisma.funcionario.findFirst({
      where: { id: chave.id_titular, id_empresa: chave.id_empresa, ativo: true },
      select: { id: true, id_empresa: true, cargo: true, id_pdv: true },
    });
    if (!funcionario) {
      return negarResolver(401, "NAO_AUTENTICADO", "Credencial inválida ou expirada.");
    }
    sessao = sessaoDoFuncionario(funcionario);
    tipoTitular = "FUNCIONARIO";
  } else if (chave.tipo_titular === "CONTA_EMPRESA") {
    const empresa = await prisma.empresa.findFirst({
      where: { id: chave.id_titular, AND: { id: chave.id_empresa } },
      select: { id: true },
    });
    if (!empresa) {
      return negarResolver(401, "NAO_AUTENTICADO", "Credencial inválida ou expirada.");
    }
    sessao = {
      id_usuario: empresa.id,
      id_empresa: empresa.id,
      perfil: "EMPRESA",
      id_pdv: null,
    };
    tipoTitular = "CONTA_EMPRESA";
  } else {
    return negarResolver(401, "NAO_AUTENTICADO", "Credencial inválida ou expirada.");
  }

  if (sessao.perfil === "GERENTE" && !sessao.id_pdv) {
    return negarResolver(403, "SEM_PERMISSAO", "Titular sem escopo de PDV.");
  }

  await prisma.chaveApi.update({
    where: { id: chave.id },
    data: { ultimo_uso_em: agora },
  });

  return {
    ok: true,
    chave,
    contexto: contextoMcp({
      sessao,
      titular: { id: chave.id_titular, tipo: tipoTitular },
      idChaveApi: chave.id,
      idAgente: options?.idAgente ?? chave.agente_padrao_id,
      correlationId: options?.correlationId,
    }),
  };
}

export type ChaveApiPublica = {
  id: string;
  id_empresa: string;
  id_titular: string;
  tipo_titular: string;
  agente_padrao_id: string | null;
  prefixo: string;
  nome: string;
  estado: string;
  expira_em: Date | null;
  ultimo_uso_em: Date | null;
  revogada_em: Date | null;
  criado_em: Date;
  atualizado_em: Date;
};

function publicarChave(chave: ChaveApiPublica & { hash_segredo?: string }): ChaveApiPublica {
  return {
    id: chave.id,
    id_empresa: chave.id_empresa,
    id_titular: chave.id_titular,
    tipo_titular: chave.tipo_titular,
    agente_padrao_id: chave.agente_padrao_id,
    prefixo: chave.prefixo,
    nome: chave.nome,
    estado: chave.estado,
    expira_em: chave.expira_em,
    ultimo_uso_em: chave.ultimo_uso_em,
    revogada_em: chave.revogada_em,
    criado_em: chave.criado_em,
    atualizado_em: chave.atualizado_em,
  };
}

async function identidadeObrigatoria(sessao: SessaoToken) {
  const identidade = await resolverTitularSessao(sessao);
  if (!identidade) {
    throw new ErroChaveApi(401, "NAO_AUTENTICADO", "Não autenticado.");
  }
  return identidade;
}

function validarNome(nome: string) {
  const normalizado = nome.trim();
  if (!normalizado || normalizado.length > 80) {
    throw new ErroChaveApi(400, "VALIDACAO", "Nome deve ter entre 1 e 80 caracteres.");
  }
  return normalizado;
}

export async function criarChaveApi(
  sessao: SessaoToken,
  entrada: {
    nome: string;
    expira_em?: Date | null;
    agente_padrao_id?: string | null;
    id_titular?: string;
    tipo_titular?: TipoTitular;
  },
) {
  const identidade = await identidadeObrigatoria(sessao);
  if (
    (entrada.id_titular && entrada.id_titular !== identidade.titular.id) ||
    (entrada.tipo_titular && entrada.tipo_titular !== identidade.titular.tipo)
  ) {
    throw new ErroChaveApi(403, "SEM_PERMISSAO", "Não é permitido criar key para outro titular.");
  }
  if (entrada.expira_em && entrada.expira_em.getTime() <= Date.now()) {
    throw new ErroChaveApi(400, "VALIDACAO", "Expiração deve estar no futuro.");
  }
  if (entrada.agente_padrao_id) {
    const agente = await prisma.agente.findFirst({
      where: {
        id: entrada.agente_padrao_id,
        id_empresa: identidade.sessao.id_empresa,
        estado: "PUBLICADO",
        OR: [
          { visibilidade: "EMPRESA" },
          {
            visibilidade: "PESSOAL",
            id_criador: identidade.titular.id,
            tipo_criador: identidade.titular.tipo,
          },
        ],
      },
      select: { id: true },
    });
    if (!agente) {
      throw new ErroChaveApi(400, "VALIDACAO", "Agente padrão inválido.");
    }
  }

  const material = criarMaterialChaveApi();
  const chave = await prisma.chaveApi.create({
    data: {
      id_empresa: identidade.sessao.id_empresa,
      id_titular: identidade.titular.id,
      tipo_titular: identidade.titular.tipo,
      agente_padrao_id: entrada.agente_padrao_id ?? null,
      prefixo: material.prefixo,
      hash_segredo: material.hash,
      nome: validarNome(entrada.nome),
      estado: "ATIVA",
      expira_em: entrada.expira_em ?? null,
    },
  });
  return { chave: publicarChave(chave), segredo: material.segredo };
}

export async function listarChavesApi(
  sessao: SessaoToken,
  filtro?: { escopo?: "empresa"; id_titular?: string },
) {
  const identidade = await identidadeObrigatoria(sessao);
  const administrativo = filtro?.escopo === "empresa" || Boolean(filtro?.id_titular);
  if (administrativo && identidade.sessao.perfil !== "EMPRESA") {
    throw new ErroChaveApi(403, "SEM_PERMISSAO", "Sem permissão.");
  }
  const chaves = await prisma.chaveApi.findMany({
    where: administrativo
      ? {
          id_empresa: identidade.sessao.id_empresa,
          tipo_titular: "FUNCIONARIO",
          ...(filtro?.id_titular ? { id_titular: filtro.id_titular } : {}),
        }
      : {
          id_empresa: identidade.sessao.id_empresa,
          id_titular: identidade.titular.id,
          tipo_titular: identidade.titular.tipo,
        },
    orderBy: { criado_em: "desc" },
  });
  return chaves.map(publicarChave);
}

async function buscarParaGestao(sessao: SessaoToken, id: string) {
  const identidade = await identidadeObrigatoria(sessao);
  const chave = await prisma.chaveApi.findFirst({
    where: { id, id_empresa: identidade.sessao.id_empresa },
  });
  if (!chave) throw new ErroChaveApi(404, "NAO_ENCONTRADO", "Recurso não encontrado.");
  const propria =
    chave.id_titular === identidade.titular.id &&
    chave.tipo_titular === identidade.titular.tipo;
  return { identidade, chave, propria };
}

export async function revogarChaveApi(sessao: SessaoToken, id: string) {
  const { identidade, chave, propria } = await buscarParaGestao(sessao, id);
  if (!propria && (identidade.sessao.perfil !== "EMPRESA" || chave.tipo_titular !== "FUNCIONARIO")) {
    throw new ErroChaveApi(403, "SEM_PERMISSAO", "Sem permissão.");
  }
  await prisma.chaveApi.updateMany({
    where: { id: chave.id, estado: "ATIVA" },
    data: { estado: "REVOGADA", revogada_em: new Date() },
  });
  return { id: chave.id, estado: "REVOGADA" as const };
}

export async function renomearChaveApi(sessao: SessaoToken, id: string, nome: string) {
  const { chave, propria } = await buscarParaGestao(sessao, id);
  if (!propria) throw new ErroChaveApi(403, "SEM_PERMISSAO", "Sem permissão.");
  const atualizada = await prisma.chaveApi.update({
    where: { id: chave.id },
    data: { nome: validarNome(nome) },
  });
  return publicarChave(atualizada);
}

export async function rotacionarChaveApi(sessao: SessaoToken, id: string) {
  const { chave, propria } = await buscarParaGestao(sessao, id);
  if (!propria) {
    throw new ErroChaveApi(403, "SEM_PERMISSAO", "Não é permitido rotacionar key de outro titular.");
  }
  if (chave.estado !== "ATIVA") {
    throw new ErroChaveApi(409, "CONFLITO", "Somente keys ativas podem ser rotacionadas.");
  }
  const material = criarMaterialChaveApi();
  return prisma.$transaction(async (tx) => {
    const revogada = await tx.chaveApi.updateMany({
      where: { id: chave.id, estado: "ATIVA" },
      data: { estado: "REVOGADA", revogada_em: new Date() },
    });
    if (revogada.count !== 1) {
      throw new ErroChaveApi(409, "CONFLITO", "A key já foi revogada ou rotacionada.");
    }
    const nova = await tx.chaveApi.create({
      data: {
        id_empresa: chave.id_empresa,
        id_titular: chave.id_titular,
        tipo_titular: chave.tipo_titular,
        agente_padrao_id: chave.agente_padrao_id,
        prefixo: material.prefixo,
        hash_segredo: material.hash,
        nome: chave.nome,
        estado: "ATIVA",
        expira_em: chave.expira_em,
      },
    });
    return { chave: publicarChave(nova), segredo: material.segredo };
  });
}
