import { IDS_DE_INTEGRACAO, IdDaIntegracao } from "../../../integracoes/tipos";
import { GrupoDeFerramentasMcp } from "../GrupoDeFerramentasMcp";
import { FerramentasDoTurno } from "../ServidorMcpDoApp";
import { criarGrupoDaAgenda } from "./agenda";
import { DependenciasDaIntegracao } from "./DependenciasDaIntegracao";
import { criarGrupoDoConfluence } from "./confluence";
import { criarGrupoDosDocs } from "./docs";
import { criarGrupoDoDrive } from "./drive";
import { criarGrupoDoGithub } from "./github";
import { criarGrupoDoGmail } from "./gmail";
import { criarGrupoDoJira } from "./jira";
import { criarGrupoDoNetlify } from "./netlify";
import { criarGrupoDoNotion } from "./notion";
import { criarGrupoDoOutlook } from "./outlook";
import { criarGrupoDasPlanilhas } from "./planilhas";
import { criarGrupoDoSlack } from "./slack";

type Fabrica = (deps: DependenciasDaIntegracao) => GrupoDeFerramentasMcp;

/** Uma fábrica por integração; o nome do grupo no servidor MCP é o próprio id da integração. */
export const FABRICAS_DAS_INTEGRACOES: Readonly<Record<IdDaIntegracao, Fabrica>> = {
  gmail: criarGrupoDoGmail,
  agenda: criarGrupoDaAgenda,
  github: criarGrupoDoGithub,
  slack: criarGrupoDoSlack,
  notion: criarGrupoDoNotion,
  drive: criarGrupoDoDrive,
  docs: criarGrupoDosDocs,
  planilhas: criarGrupoDasPlanilhas,
  outlook: criarGrupoDoOutlook,
  jira: criarGrupoDoJira,
  confluence: criarGrupoDoConfluence,
  netlify: criarGrupoDoNetlify,
};

export interface RegistroDosGrupos {
  registrarGrupoDeFerramentas(nome: string, grupo: GrupoDeFerramentasMcp): void;
}

/** Registra um grupo por integração no servidor MCP do app. */
export function registrarGruposDasIntegracoes(servidor: RegistroDosGrupos, deps: DependenciasDaIntegracao): void {
  for (const id of IDS_DE_INTEGRACAO) {
    servidor.registrarGrupoDeFerramentas(id, FABRICAS_DAS_INTEGRACOES[id](deps));
  }
}

const nomesEmCache = new Map<IdDaIntegracao, readonly string[]>();

/** Os nomes (sem o prefixo `mcp__orquestrador__`) das ferramentas de uma integração. */
export function nomesDasFerramentasDaIntegracao(id: IdDaIntegracao): readonly string[] {
  let nomes = nomesEmCache.get(id);
  if (nomes === undefined) {
    const recusa = (): never => {
      throw new Error("Dependência não disponível ao listar as ferramentas.");
    };
    const grupo = FABRICAS_DAS_INTEGRACOES[id]({
      tokenValido: () => Promise.reject(new Error("Sem token ao listar as ferramentas.")),
      confirmarEscrita: () => Promise.resolve(false),
      fetch: recusa as unknown as typeof fetch,
    });
    nomes = grupo.ferramentas.map((ferramenta) => ferramenta.nome);
    nomesEmCache.set(id, nomes);
  }
  return nomes;
}

/** As integrações que o turno liga (`FerramentasDoTurno` com o id da integração como chave). */
export function integracoesDoTurno(ferramentasDoApp: FerramentasDoTurno): IdDaIntegracao[] {
  return IDS_DE_INTEGRACAO.filter((id) => ferramentasDoApp[id] === true);
}
