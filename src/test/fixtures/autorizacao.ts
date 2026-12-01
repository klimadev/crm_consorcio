import type { CargoFuncionario, SessaoToken } from "@/lib/tipos";
import type { TipoTitular } from "@/lib/dominio";

export type IdentidadeTeste = {
  id_titular: string;
  tipo_titular: TipoTitular;
  cargo: CargoFuncionario | "CONTA_EMPRESA";
  ativo: boolean;
  sessao: SessaoToken;
};

export const EMPRESAS_TESTE = {
  EMPRESA_A: "empresa-teste-a",
  EMPRESA_B: "empresa-teste-b",
} as const;

export const PDVS_TESTE = {
  PDV_A1: "pdv-teste-a1",
  PDV_A2: "pdv-teste-a2",
  PDV_B1: "pdv-teste-b1",
} as const;

function identidade({
  id,
  tipo,
  cargo,
  idEmpresa,
  idPdv,
  ativo = true,
}: {
  id: string;
  tipo: TipoTitular;
  cargo: IdentidadeTeste["cargo"];
  idEmpresa: string;
  idPdv: string | null;
  ativo?: boolean;
}): IdentidadeTeste {
  return {
    id_titular: id,
    tipo_titular: tipo,
    cargo,
    ativo,
    sessao: {
      id_usuario: id,
      id_empresa: idEmpresa,
      perfil: cargo === "CONTA_EMPRESA" || cargo === "ADMINISTRADOR"
        ? "EMPRESA"
        : cargo,
      id_pdv: idPdv,
    },
  };
}

export const IDENTIDADES_TESTE = {
  CONTA_EMPRESA: identidade({
    id: "conta-empresa-a",
    tipo: "CONTA_EMPRESA",
    cargo: "CONTA_EMPRESA",
    idEmpresa: EMPRESAS_TESTE.EMPRESA_A,
    idPdv: null,
  }),
  ADMINISTRADOR: identidade({
    id: "funcionario-admin-a",
    tipo: "FUNCIONARIO",
    cargo: "ADMINISTRADOR",
    idEmpresa: EMPRESAS_TESTE.EMPRESA_A,
    idPdv: PDVS_TESTE.PDV_A1,
  }),
  GERENTE: identidade({
    id: "gerente-a1",
    tipo: "FUNCIONARIO",
    cargo: "GERENTE",
    idEmpresa: EMPRESAS_TESTE.EMPRESA_A,
    idPdv: PDVS_TESTE.PDV_A1,
  }),
  COLABORADOR: identidade({
    id: "colaborador-a1",
    tipo: "FUNCIONARIO",
    cargo: "COLABORADOR",
    idEmpresa: EMPRESAS_TESTE.EMPRESA_A,
    idPdv: PDVS_TESTE.PDV_A1,
  }),
  GERENTE_SEM_PDV: identidade({
    id: "gerente-sem-pdv-a",
    tipo: "FUNCIONARIO",
    cargo: "GERENTE",
    idEmpresa: EMPRESAS_TESTE.EMPRESA_A,
    idPdv: null,
  }),
  INATIVO: identidade({
    id: "funcionario-inativo-a",
    tipo: "FUNCIONARIO",
    cargo: "COLABORADOR",
    idEmpresa: EMPRESAS_TESTE.EMPRESA_A,
    idPdv: PDVS_TESTE.PDV_A2,
    ativo: false,
  }),
  EMPRESA_B: identidade({
    id: "conta-empresa-b",
    tipo: "CONTA_EMPRESA",
    cargo: "CONTA_EMPRESA",
    idEmpresa: EMPRESAS_TESTE.EMPRESA_B,
    idPdv: null,
  }),
  COLABORADOR_B: identidade({
    id: "colaborador-b1",
    tipo: "FUNCIONARIO",
    cargo: "COLABORADOR",
    idEmpresa: EMPRESAS_TESTE.EMPRESA_B,
    idPdv: PDVS_TESTE.PDV_B1,
  }),
} as const;
