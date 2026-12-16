import { AlteracoesDaConfiguracao, ConfiguracaoDoOrquestrador, DadosDaConfiguracao } from "./ConfiguracaoDoOrquestrador";
import { modeloPadraoDoMotor } from "./ModeloDoMotor";

export type NomeDaPredefinicao = "automatico" | "economico";

export interface DadosDaPredefinicao {
  nome: NomeDaPredefinicao;
  rotulo: string;
  descricao: string;
  configuracao: AlteracoesDaConfiguracao;
}

function congelar(alteracoes: AlteracoesDaConfiguracao): AlteracoesDaConfiguracao {
  const copia: AlteracoesDaConfiguracao = { ...alteracoes };
  if (copia.quantidadeDeSubagentes !== undefined) {
    copia.quantidadeDeSubagentes = Object.freeze({ ...copia.quantidadeDeSubagentes });
  }
  return Object.freeze(copia);
}

/**
 * Um conjunto pronto de escolhas de configuração, aplicado de uma vez. Só os
 * campos da predefinição mudam; o resto da configuração fica como estava, e
 * tudo continua editável depois. Objeto de valor.
 */
export class PredefinicaoDeConfiguracao {
  public readonly alteracoes: AlteracoesDaConfiguracao;

  constructor(
    public readonly nome: NomeDaPredefinicao,
    public readonly rotulo: string,
    public readonly descricao: string,
    alteracoes: AlteracoesDaConfiguracao,
  ) {
    this.alteracoes = congelar(alteracoes);
    Object.freeze(this);
  }

  /**
   * O que ela muda nesta configuração (ver ADR-55): os motores ficam como
   * estão. As predefinições falam em modelos do Claude (Opus, Sonnet), então
   * um papel fora do Claude Code fica no modelo do próprio CLI (`padrao`); o
   * resto (esforço, quantidade de Subagentes) vale em qualquer motor.
   */
  alteracoesPara(configuracao: ConfiguracaoDoOrquestrador): AlteracoesDaConfiguracao {
    const alteracoes: AlteracoesDaConfiguracao = { ...this.alteracoes };
    const { motorDoOrquestrador, motorDosSubagentes } = configuracao;
    if (alteracoes.modeloDoOrquestrador !== undefined && motorDoOrquestrador !== "claude-code") {
      alteracoes.modeloDoOrquestrador = modeloPadraoDoMotor(motorDoOrquestrador, "orquestrador");
    }
    if (alteracoes.modeloDosSubagentes !== undefined && motorDosSubagentes !== "claude-code") {
      alteracoes.modeloDosSubagentes = modeloPadraoDoMotor(motorDosSubagentes, "subagentes");
    }
    return alteracoes;
  }

  /** Aplica mantendo o motor de cada papel (`alteracoesPara`). */
  aplicarEm(configuracao: ConfiguracaoDoOrquestrador): ConfiguracaoDoOrquestrador {
    return configuracao.com(this.alteracoesPara(configuracao));
  }

  /**
   * Se todos os campos da predefinição estão com o valor dela nesta
   * configuração, no motor de cada papel: fora do Claude Code, o modelo dela é
   * o padrão do CLI.
   */
  correspondeA(configuracao: ConfiguracaoDoOrquestrador): boolean {
    const atual = configuracao.paraDados();
    const esperadas = this.alteracoesPara(configuracao);
    return (Object.keys(esperadas) as Array<keyof DadosDaConfiguracao>).every((campo) => {
      const esperado = esperadas[campo];
      return esperado === undefined || JSON.stringify(esperado) === JSON.stringify(atual[campo]);
    });
  }

  paraDados(): DadosDaPredefinicao {
    const configuracao: AlteracoesDaConfiguracao = { ...this.alteracoes };
    if (configuracao.quantidadeDeSubagentes !== undefined) {
      configuracao.quantidadeDeSubagentes = { ...configuracao.quantidadeDeSubagentes };
    }
    return { nome: this.nome, rotulo: this.rotulo, descricao: this.descricao, configuracao };
  }
}

/**
 * "Modo econômico": o modo orquestrador chegou a gastar de 1,1× a 2,2× o
 * Claude Code direto no benchmark. Esta predefinição corta o que mais pesa —
 * esforço alto e muitos Subagentes — sem mexer em permissões nem em commit e
 * push. Fazer o trivial sozinho e propor plano em pedidos grandes valem
 * sempre, também aqui (ADR-28).
 */
const ECONOMICO = new PredefinicaoDeConfiguracao(
  "economico",
  "Modo econômico",
  "Orquestrador no Opus e subagentes no Sonnet, os dois com esforço médio; no máximo 1 subagente. " +
    "O motor de cada papel não muda: fora do Claude Code, o modelo fica no padrão do CLI. " +
    "Permissões e commit/push não mudam.",
  {
    modeloDoOrquestrador: "opus",
    esforcoDoOrquestrador: "medio",
    modeloDosSubagentes: "sonnet",
    esforcoDosSubagentes: "medio",
    quantidadeDeSubagentes: { modo: "automatica", limite: 1 },
    // Opus fixo no orquestrador: sem a escolha por tarefa do Automático.
    modelosAutomaticos: false,
  },
);

/**
 * "Automático": o modelo e o esforço seguem o tipo de tarefa (ver
 * `EscolhaDeModelo`). É o padrão dos Orquestradores novos; os existentes não
 * mudam. Os campos de modelo e esforço guardam o que vale na execução; o
 * planejamento sobe para Opus/alto por turno.
 */
const AUTOMATICO = new PredefinicaoDeConfiguracao(
  "automatico",
  "Automático",
  "O modelo segue a tarefa: Opus com esforço alto no planejamento e Sonnet com esforço médio na execução; " +
    "o executor roda no Sonnet e um agente explorador (Haiku, só leitura) cuida das buscas amplas. " +
    "O orquestrador pode pedir outro modelo para um subagente pontual. " +
    "Trocar o modelo entre turnos invalida o cache do histórico naquele turno. " +
    "Só vale no Claude Code; permissões e commit/push não mudam.",
  {
    modelosAutomaticos: true,
    modeloDoOrquestrador: "sonnet",
    esforcoDoOrquestrador: "medio",
    modeloDosSubagentes: "sonnet",
    esforcoDosSubagentes: "medio",
  },
);

export const PREDEFINICOES: readonly PredefinicaoDeConfiguracao[] = Object.freeze([AUTOMATICO, ECONOMICO]);

export function predefinicaoPorNome(nome: string): PredefinicaoDeConfiguracao | null {
  return PREDEFINICOES.find((predefinicao) => predefinicao.nome === nome) ?? null;
}

/** A primeira predefinição cujos campos batem com a configuração, ou `null`. */
export function predefinicaoCorrespondente(configuracao: ConfiguracaoDoOrquestrador): NomeDaPredefinicao | null {
  return PREDEFINICOES.find((predefinicao) => predefinicao.correspondeA(configuracao))?.nome ?? null;
}
