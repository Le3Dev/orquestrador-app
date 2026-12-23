import { ErroDeOrquestracao } from "./ErroDeOrquestracao";
import { instrucoesValidas } from "./InstrucoesPersonalizadas";
import { ModoDoApp, modoDoAppEfetivo, modoDoAppValido } from "./ModoDoApp";
import { ehMotor, Motor, motorGravado } from "./Motor";

import { DadosDoPerfilDeInstrucoes, perfisDeInstrucoesValidos } from "./PerfisDeInstrucoes";
import { DadosDoSubagentePronto, subagentesProntosValidos } from "./SubagentesProntos";

/**
 * O motor preferido para os novos Orquestradores, ou `null` (Automático). Só a
 * forma do id é conferida aqui: se o motor existe é da rota, que conhece o
 * catálogo; se ele está pronto, do `ServicoDoMotorPadrao`, a cada uso.
 */
function motorPadraoValido(gravado: unknown): Motor | null {
  if (gravado === undefined || gravado === null) {
    return null;
  }
  const valor = motorGravado(gravado);
  if (!ehMotor(valor)) {
    throw new ErroDeOrquestracao("dados_invalidos", "Motor padrão inválido.");
  }
  return valor;
}

export interface DadosDasPreferencias {
  /**
   * Instruções que valem para todo Orquestrador sem instruções próprias.
   * Ausentes num arquivo gravado antes de existirem: vale `""`.
   */
  instrucoesPadrao?: string | undefined;
  /**
   * Biblioteca de subagentes prontos, disponível a todos os Orquestradores.
   * Ausente num arquivo gravado antes de existir: vale lista vazia.
   */
  subagentesProntos?: DadosDoSubagentePronto[] | undefined;
  /**
   * Textos de instruções com nome, que a tela copia para as instruções de um
   * Orquestrador. Ausente num arquivo gravado antes de existir: vale lista vazia.
   */
  perfisDeInstrucoes?: DadosDoPerfilDeInstrucoes[] | undefined;
  /**
   * O app encerra o turno parado e o retoma sozinho, e retoma os que caíram
   * por limite de uso, sobrecarga ou rede (ver ADR-36). Ausente num arquivo
   * gravado antes de existir: vale `true`.
   */
  autorrecuperacao?: boolean | undefined;
  /**
   * O motor dos novos Orquestradores criados sem motor (ver ADR-55): um id, ou
   * `null` para o Automático (o primeiro motor pronto, na ordem do catálogo).
   * Ausente num arquivo gravado antes de existir: vale `null`.
   */
  motorPadrao?: Motor | null | undefined;
  /**
   * O Modo do app escolhido pela pessoa, ou `null` (ainda não escolhido: vale
   * `modoDoAppEfetivo`). Ausente num arquivo gravado antes de existir: `null`.
   */
  modoDoApp?: ModoDoApp | null | undefined;
}

/** O que vai para o disco: o `modoDoApp` só aparece depois de escolhido. */
export type DadosGravadosDasPreferencias = Required<Omit<DadosDasPreferencias, "modoDoApp">> & {
  modoDoApp?: ModoDoApp;
};

/**
 * Só os campos informados mudam; os ausentes mantêm o valor atual. As listas
 * de subagentes prontos e de perfis trocam inteiras e são validadas aqui
 * (`subagentesProntosValidos`, `perfisDeInstrucoesValidos`). `motorPadrao`
 * `null` volta ao Automático; só a ausência mantém o atual.
 */
export interface AlteracoesDasPreferencias {
  instrucoesPadrao?: string | undefined;
  subagentesProntos?: readonly unknown[] | undefined;
  perfisDeInstrucoes?: readonly unknown[] | undefined;
  autorrecuperacao?: boolean | undefined;
  motorPadrao?: Motor | null | undefined;
  modoDoApp?: ModoDoApp | null | undefined;
}

/**
 * Preferências que valem para todos os Orquestradores, e não para um só.
 * Objeto de valor: alterar produz outro.
 */
export class PreferenciasGlobais {
  private constructor(
    public readonly instrucoesPadrao: string,
    public readonly subagentesProntos: readonly DadosDoSubagentePronto[],
    public readonly perfisDeInstrucoes: readonly DadosDoPerfilDeInstrucoes[],
    public readonly autorrecuperacao: boolean,
    /** `null`: Automático (ver `ServicoDoMotorPadrao`). */
    public readonly motorPadrao: Motor | null,
    /** `null`: ainda não escolhido (ver `modoDoAppEfetivo`). */
    public readonly modoDoApp: ModoDoApp | null,
  ) {}

  static vazias(): PreferenciasGlobais {
    return new PreferenciasGlobais("", [], [], true, null, null);
  }

  /** O modo que vale agora: o escolhido; sem ele, o inicial do ambiente; sem nenhum, o Avançado. */
  modoDoAppEfetivo(inicial: string | undefined): ModoDoApp {
    return modoDoAppEfetivo(this.modoDoApp, inicial);
  }

  static de(dados: DadosDasPreferencias | AlteracoesDasPreferencias): PreferenciasGlobais {
    return new PreferenciasGlobais(
      instrucoesValidas(dados.instrucoesPadrao, "As instruções gerais"),
      subagentesProntosValidos(dados.subagentesProntos),
      perfisDeInstrucoesValidos(dados.perfisDeInstrucoes),
      // Só `false` desliga: ausente (arquivo antigo) ou qualquer outra coisa liga.
      dados.autorrecuperacao !== false,
      motorPadraoValido(dados.motorPadrao),
      modoDoAppValido(dados.modoDoApp),
    );
  }

  com(alteracoes: AlteracoesDasPreferencias): PreferenciasGlobais {
    return PreferenciasGlobais.de({
      instrucoesPadrao: alteracoes.instrucoesPadrao ?? this.instrucoesPadrao,
      subagentesProntos: alteracoes.subagentesProntos ?? this.subagentesProntos.map((subagente) => ({ ...subagente })),
      perfisDeInstrucoes: alteracoes.perfisDeInstrucoes ?? this.perfisDeInstrucoes.map((perfil) => ({ ...perfil })),
      autorrecuperacao: alteracoes.autorrecuperacao ?? this.autorrecuperacao,
      // `null` (Automático) é um valor: só a ausência mantém o atual.
      motorPadrao: alteracoes.motorPadrao === undefined ? this.motorPadrao : alteracoes.motorPadrao,
      modoDoApp: alteracoes.modoDoApp === undefined ? this.modoDoApp : alteracoes.modoDoApp,
    });
  }

  paraDados(): DadosGravadosDasPreferencias {
    return {
      instrucoesPadrao: this.instrucoesPadrao,
      subagentesProntos: this.subagentesProntos.map((subagente) => ({ ...subagente })),
      perfisDeInstrucoes: this.perfisDeInstrucoes.map((perfil) => ({ ...perfil })),
      autorrecuperacao: this.autorrecuperacao,
      motorPadrao: this.motorPadrao,
      ...(this.modoDoApp === null ? {} : { modoDoApp: this.modoDoApp }),
    };
  }
}
