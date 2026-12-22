import { ErroDeOrquestracao } from "../orquestracao/ErroDeOrquestracao";
import { Orquestrador } from "../orquestracao/Orquestrador";
import { PastaDeTrabalho } from "../orquestracao/PastaDeTrabalho";
import { RepositorioDeOrquestradores } from "../orquestracao/RepositorioDeOrquestradores";
import { ServicoDeOrquestracao } from "../orquestracao/ServicoDeOrquestracao";
import {
  AlteracoesDaConfiguracaoDoComandoPorVoz,
  ConfiguracaoDoComandoPorVoz,
  DadosDaConfiguracaoDoComandoPorVoz,
  RepositorioDaConfiguracaoDoComandoPorVoz,
} from "./ConfiguracaoDoComandoPorVoz";
import { ErroDeComandoPorVoz } from "./ErroDeComandoPorVoz";

export const NOME_DO_ASSISTENTE = "Assistente do computador";

/** Vai ao fim de todo pedido falado: a primeira frase da resposta é lida em voz alta pelo painel. */
export const INSTRUCAO_DA_RESPOSTA_FALADA =
  "(Pedido feito por voz. Ao terminar, responda primeiro com UMA frase curta, sem Markdown, que será lida em voz alta.)";

export const MENSAGEM_DE_OCUPADO = "O assistente ainda está trabalhando no pedido anterior.";

export interface DependenciasDoComandoPorVoz {
  orquestracao: Pick<ServicoDeOrquestracao, "criarOrquestrador" | "enviarMensagem" | "alterarConfiguracao">;
  orquestradores: Pick<RepositorioDeOrquestradores, "buscarPorId" | "listar">;
  configuracoes: RepositorioDaConfiguracaoDoComandoPorVoz;
  /** Pasta de trabalho do assistente (absoluta); quem monta garante que existe. */
  pastaDoAssistente: string;
}

/**
 * Comando por voz: manda o que o usuário falou ao Orquestrador dedicado
 * "Assistente do computador", com o controle do computador ligado. Sem
 * estado: o id do assistente fica na configuração persistida, e uma criação
 * concorrente cai na regra de nome único da pasta (o perdedor reaproveita o
 * que o outro criou).
 */
export class ServicoDeComandoPorVoz {
  constructor(private readonly dependencias: DependenciasDoComandoPorVoz) {}

  configuracao(): DadosDaConfiguracaoDoComandoPorVoz {
    return this.dependencias.configuracoes.atual().paraDados();
  }

  async alterarConfiguracao(alteracoes: AlteracoesDaConfiguracaoDoComandoPorVoz): Promise<DadosDaConfiguracaoDoComandoPorVoz> {
    const nova = this.dependencias.configuracoes.atual().alterar(alteracoes);
    await this.dependencias.configuracoes.salvar(nova);
    return nova.paraDados();
  }

  /** Envia o pedido falado; cria o assistente na primeira vez. Devolve o id do assistente. */
  async enviarPedido(texto: string): Promise<{ orquestradorId: string }> {
    const pedido = typeof texto === "string" ? texto.trim() : "";
    if (pedido === "") {
      throw new ErroDeComandoPorVoz("texto-vazio", "Não entendi o pedido: nada foi falado.");
    }
    const configuracao = this.dependencias.configuracoes.atual();
    const assistente = await this.assistente(configuracao);
    if (assistente.turnoEmAndamento !== null) {
      throw new ErroDeComandoPorVoz("ocupado", MENSAGEM_DE_OCUPADO);
    }
    await this.ajustarConfiguracao(assistente, configuracao);
    await this.dependencias.orquestracao.enviarMensagem(assistente.id, `${pedido}\n\n${INSTRUCAO_DA_RESPOSTA_FALADA}`);
    return { orquestradorId: assistente.id };
  }

  private async assistente(configuracao: ConfiguracaoDoComandoPorVoz): Promise<Orquestrador> {
    const { orquestradores, configuracoes } = this.dependencias;
    const guardado = configuracao.orquestradorId === null ? null : orquestradores.buscarPorId(configuracao.orquestradorId);
    if (guardado !== null) {
      return guardado;
    }
    const assistente = this.procurarPeloNome() ?? (await this.criar(configuracao));
    await configuracoes.salvar(configuracoes.atual().comOrquestrador(assistente.id));
    return assistente;
  }

  private procurarPeloNome(): Orquestrador | null {
    const pasta = PastaDeTrabalho.qualquer(this.dependencias.pastaDoAssistente).caminho;
    return (
      this.dependencias.orquestradores
        .listar()
        .find((orquestrador) => orquestrador.nome === NOME_DO_ASSISTENTE && orquestrador.pastaDeTrabalho.caminho === pasta) ??
      null
    );
  }

  private async criar(configuracao: ConfiguracaoDoComandoPorVoz): Promise<Orquestrador> {
    try {
      return await this.dependencias.orquestracao.criarOrquestrador({
        nome: NOME_DO_ASSISTENTE,
        pastaDeTrabalho: PastaDeTrabalho.qualquer(this.dependencias.pastaDoAssistente),
        configuracao: {
          motorDoOrquestrador: "claude-code",
          motorDosSubagentes: "claude-code",
          modeloDoOrquestrador: configuracao.modelo,
          modeloDosSubagentes: "sonnet",
          quantidadeDeSubagentes: { modo: "automatica", limite: 1 },
          // A pasta do assistente não é um projeto: só lê; o trabalho é pelas ferramentas `computador_*`.
          nivelDePermissao: "leitura",
          controleDoComputador: true,
        },
      });
    } catch (erro) {
      // Outro pedido criou no meio do caminho: reaproveita.
      const existente = erro instanceof ErroDeOrquestracao && erro.motivo === "nome_repetido" ? this.procurarPeloNome() : null;
      if (existente === null) {
        throw erro;
      }
      return existente;
    }
  }

  /** O modelo escolhido na configuração e o controle do computador ligado, sem mexer no resto. */
  private async ajustarConfiguracao(assistente: Orquestrador, configuracao: ConfiguracaoDoComandoPorVoz): Promise<void> {
    const atual = assistente.configuracao;
    // O modelo da configuração é do Claude Code: se o usuário trocou o motor do assistente, fica o dele.
    const trocarModelo = atual.motorDoOrquestrador === "claude-code" && atual.modeloDoOrquestrador !== configuracao.modelo;
    if (!trocarModelo && atual.controleDoComputador) {
      return;
    }
    await this.dependencias.orquestracao.alterarConfiguracao(assistente.id, {
      ...(trocarModelo ? { modeloDoOrquestrador: configuracao.modelo } : {}),
      controleDoComputador: true,
    });
  }
}
