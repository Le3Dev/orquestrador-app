import { ehModeloClaude } from "../orquestracao/ModeloClaude";
import { ErroDeComandoPorVoz } from "./ErroDeComandoPorVoz";

export interface DadosDaConfiguracaoDoComandoPorVoz {
  /** A tela lê em voz alta a frase curta do fim da resposta. */
  respostaFalada: boolean;
  /** Modelo do Claude Code do Assistente do computador (apelido: opus, sonnet...). */
  modelo: string;
  /** O Orquestrador "Assistente do computador", depois de criado. */
  orquestradorId: string | null;
}

export type AlteracoesDaConfiguracaoDoComandoPorVoz = Partial<
  Pick<DadosDaConfiguracaoDoComandoPorVoz, "respostaFalada" | "modelo">
>;

/** O modelo usado quando o usuário não escolheu outro (o Sonnet, como na execução do app). */
export const MODELO_PADRAO_DO_COMANDO_POR_VOZ = "sonnet";

/**
 * Objeto de valor imutável: como o comando por voz se comporta e qual é o
 * Orquestrador que recebe os pedidos. Para alterar, `alterar` devolve outro.
 */
export class ConfiguracaoDoComandoPorVoz {
  private constructor(
    public readonly respostaFalada: boolean,
    public readonly modelo: string,
    public readonly orquestradorId: string | null,
  ) {
    Object.freeze(this);
  }

  static padrao(): ConfiguracaoDoComandoPorVoz {
    return new ConfiguracaoDoComandoPorVoz(true, MODELO_PADRAO_DO_COMANDO_POR_VOZ, null);
  }

  /** Lê dados gravados; campos ausentes ou inválidos valem o padrão. */
  static de(dados: Partial<Record<keyof DadosDaConfiguracaoDoComandoPorVoz, unknown>>): ConfiguracaoDoComandoPorVoz {
    return new ConfiguracaoDoComandoPorVoz(
      typeof dados.respostaFalada === "boolean" ? dados.respostaFalada : true,
      ehModeloClaude(dados.modelo) ? dados.modelo : MODELO_PADRAO_DO_COMANDO_POR_VOZ,
      typeof dados.orquestradorId === "string" && dados.orquestradorId !== "" ? dados.orquestradorId : null,
    );
  }

  alterar(alteracoes: AlteracoesDaConfiguracaoDoComandoPorVoz): ConfiguracaoDoComandoPorVoz {
    if (alteracoes.respostaFalada !== undefined && typeof alteracoes.respostaFalada !== "boolean") {
      throw new ErroDeComandoPorVoz("dados-invalidos", 'A opção "Resposta falada" deve ser verdadeira ou falsa.');
    }
    if (alteracoes.modelo !== undefined && !ehModeloClaude(alteracoes.modelo)) {
      throw new ErroDeComandoPorVoz("dados-invalidos", "Modelo inválido. Use opus, sonnet ou haiku.");
    }
    return new ConfiguracaoDoComandoPorVoz(
      alteracoes.respostaFalada ?? this.respostaFalada,
      alteracoes.modelo ?? this.modelo,
      this.orquestradorId,
    );
  }

  comOrquestrador(orquestradorId: string): ConfiguracaoDoComandoPorVoz {
    return new ConfiguracaoDoComandoPorVoz(this.respostaFalada, this.modelo, orquestradorId);
  }

  paraDados(): DadosDaConfiguracaoDoComandoPorVoz {
    return { respostaFalada: this.respostaFalada, modelo: this.modelo, orquestradorId: this.orquestradorId };
  }
}

/** Onde a configuração do comando por voz fica guardada. */
export interface RepositorioDaConfiguracaoDoComandoPorVoz {
  atual(): ConfiguracaoDoComandoPorVoz;
  salvar(configuracao: ConfiguracaoDoComandoPorVoz): Promise<void>;
}
