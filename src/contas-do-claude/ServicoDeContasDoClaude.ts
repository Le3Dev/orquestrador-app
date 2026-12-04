import { ErroDeContaDoClaude } from "./ErroDeContaDoClaude";
import {
  CONTAS_DO_CLAUDE,
  ContaDoClaude,
  ContaEscolhida,
  ehContaDoClaude,
  rotuloDaConta,
  SituacaoDaConta,
} from "./ContaDoClaude";

/** O que o `claude auth status --json` diz de uma pasta de configuração. */
export interface StatusDeAutenticacao {
  conectada: boolean;
  email: string | null;
  plano: string | null;
}

/** Porta: o login das contas, pelo CLI do Claude Code (o app nunca vê o token). */
export interface AutenticacaoDoClaude {
  status(pastaDeConfiguracao: string): Promise<StatusDeAutenticacao>;
  /** Dispara `claude auth login --claudeai` desacoplado; o navegador abre sozinho. Resolve ao disparar, não ao terminar o login. */
  iniciarLogin(pastaDeConfiguracao: string): Promise<void>;
  sair(pastaDeConfiguracao: string): Promise<void>;
}

/** Repositório das contas: onde ficam as pastas de configuração e até quando cada uma está esgotada. */
export interface RepositorioDeContasDoClaude {
  pastaDeConfiguracao(conta: ContaDoClaude): string;
  /** ISO, ou `null` se não há horário guardado. */
  esgotadaAte(conta: ContaDoClaude): string | null;
  registrarEsgotada(conta: ContaDoClaude, ate: string): Promise<void>;
  limparEsgotada(conta: ContaDoClaude): Promise<void>;
}

/** Por quanto tempo vale o último status lido: o pedido não pode esperar um processo a cada mensagem. */
export const VALIDADE_DO_STATUS_DA_CONTA_MS = 60_000;

const DESCONECTADA: StatusDeAutenticacao = { conectada: false, email: null, plano: null };

/**
 * Serviço de domínio das contas do Claude: sabe quais estão conectadas, quais
 * estão esgotadas e qual deve atender o próximo pedido. Não guarda conversa
 * nenhuma: só o estado das contas (o horário de renovação vai ao repositório).
 *
 * A escolha é sempre pela principal; a secundária só atende enquanto a
 * principal está esgotada (ou desconectada). Com nenhuma conta conectada, não
 * há escolha — o Claude Code segue com o login padrão da máquina (`~/.claude`).
 */
export class ServicoDeContasDoClaude {
  private readonly statusLidos = new Map<ContaDoClaude, { lidoEm: number; status: StatusDeAutenticacao }>();

  constructor(
    private readonly autenticacao: AutenticacaoDoClaude,
    private readonly repositorio: RepositorioDeContasDoClaude,
    private readonly agora: () => Date = () => new Date(),
  ) {}

  /** O id vindo de fora (rota) como conta, ou erro claro. */
  contaDe(id: string): ContaDoClaude {
    if (!ehContaDoClaude(id)) {
      throw new ErroDeContaDoClaude("invalida", 'A conta deve ser "principal" ou "secundaria".');
    }
    return id;
  }

  pastaDe(conta: ContaDoClaude): ContaEscolhida {
    return { id: conta, pastaDeConfiguracao: this.repositorio.pastaDeConfiguracao(conta) };
  }

  /** Até quando a conta está esgotada, se ainda está (um horário que já passou vale como livre). */
  esgotadaAte(conta: ContaDoClaude, instante: Date = this.agora()): string | null {
    const ate = this.repositorio.esgotadaAte(conta);
    return ate !== null && Date.parse(ate) > instante.getTime() ? ate : null;
  }

  async listar(): Promise<SituacaoDaConta[]> {
    return Promise.all(CONTAS_DO_CLAUDE.map((conta) => this.situacaoDe(conta, true)));
  }

  async situacaoDe(conta: ContaDoClaude, relerStatus = false): Promise<SituacaoDaConta> {
    const status = await this.statusDe(conta, relerStatus);
    return {
      id: conta,
      rotulo: rotuloDaConta(conta),
      conectada: status.conectada,
      email: status.email,
      plano: status.plano,
      esgotadaAte: this.esgotadaAte(conta),
    };
  }

  /** Abre o login da assinatura da conta. */
  async entrar(conta: ContaDoClaude): Promise<void> {
    try {
      await this.autenticacao.iniciarLogin(this.repositorio.pastaDeConfiguracao(conta));
    } catch (erro) {
      throw new ErroDeContaDoClaude(
        "falhou",
        `Não foi possível abrir o login da conta ${rotuloDaConta(conta).toLowerCase()}: ${descreverErro(erro)}`,
      );
    } finally {
      this.statusLidos.delete(conta);
    }
  }

  /** Sai da conta e esquece o limite dela. */
  async sair(conta: ContaDoClaude): Promise<SituacaoDaConta> {
    try {
      await this.autenticacao.sair(this.repositorio.pastaDeConfiguracao(conta));
    } catch (erro) {
      throw new ErroDeContaDoClaude(
        "falhou",
        `Não foi possível sair da conta ${rotuloDaConta(conta).toLowerCase()}: ${descreverErro(erro)}`,
      );
    } finally {
      this.statusLidos.delete(conta);
    }
    await this.repositorio.limparEsgotada(conta);
    return this.situacaoDe(conta, true);
  }

  /**
   * A conta de um pedido novo: a principal, se conectada e livre (a volta
   * automática); senão a secundária, se conectada e livre; com as duas
   * esgotadas, a primeira conectada — o pedido tenta e espera como sempre.
   * `null`: nenhuma conta conectada, vale o login padrão da máquina.
   */
  async escolherParaPedidoNovo(instante: Date): Promise<ContaEscolhida | null> {
    const conectadas = await this.contasConectadas();
    const livre = conectadas.find((conta) => this.esgotadaAte(conta, instante) === null);
    const escolhida = livre ?? conectadas[0];
    return escolhida === undefined ? null : this.pastaDe(escolhida);
  }

  /** Marca a conta esgotada até `liberaEm`. Sem horário (ou ilegível), nada é guardado: o pedido seguinte tenta a conta de novo. */
  async registrarEsgotada(conta: ContaDoClaude, liberaEm: string | null): Promise<void> {
    if (liberaEm === null || Number.isNaN(Date.parse(liberaEm))) {
      return;
    }
    await this.repositorio.registrarEsgotada(conta, liberaEm);
  }

  /** A conta respondeu bem: o limite que se conhecia dela já não vale. */
  async registrarRespostaBoa(conta: ContaDoClaude): Promise<void> {
    if (this.repositorio.esgotadaAte(conta) !== null) {
      await this.repositorio.limparEsgotada(conta);
    }
  }

  /** Outra conta conectada e livre que o pedido ainda não tentou, ou `null`. */
  async alternativaA(
    conta: ContaDoClaude,
    jaTentadas: readonly ContaDoClaude[],
    instante: Date,
  ): Promise<ContaEscolhida | null> {
    const conectadas = await this.contasConectadas();
    const outra = conectadas.find(
      (candidata) => candidata !== conta && !jaTentadas.includes(candidata) && this.esgotadaAte(candidata, instante) === null,
    );
    return outra === undefined ? null : this.pastaDe(outra);
  }

  /**
   * Quando a primeira das contas conectadas libera, se TODAS estão esgotadas
   * com horário conhecido; senão `null` (alguma pode atender, ou não se sabe quando).
   */
  async primeiraLiberacao(instante: Date): Promise<string | null> {
    const conectadas = await this.contasConectadas();
    const horarios = conectadas.map((conta) => this.esgotadaAte(conta, instante));
    if (horarios.length === 0 || horarios.some((horario) => horario === null)) {
      return null;
    }
    return horarios.filter((horario): horario is string => horario !== null).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
  }

  private async contasConectadas(): Promise<ContaDoClaude[]> {
    const status = await Promise.all(CONTAS_DO_CLAUDE.map((conta) => this.statusDe(conta, false)));
    return CONTAS_DO_CLAUDE.filter((_conta, indice) => status[indice]?.conectada === true);
  }

  private async statusDe(conta: ContaDoClaude, reler: boolean): Promise<StatusDeAutenticacao> {
    const guardado = this.statusLidos.get(conta);
    const agora = this.agora().getTime();
    if (!reler && guardado !== undefined && agora - guardado.lidoEm < VALIDADE_DO_STATUS_DA_CONTA_MS) {
      return guardado.status;
    }
    try {
      const status = await this.autenticacao.status(this.repositorio.pastaDeConfiguracao(conta));
      this.statusLidos.set(conta, { lidoEm: agora, status });
      return status;
    } catch (erro) {
      // Sem conseguir ler o status, a conta vale como desconectada (o pedido segue com a outra ou com o login padrão).
      console.warn(`[contas-do-claude] Não foi possível ler o status da conta ${conta}:`, descreverErro(erro));
      return DESCONECTADA;
    }
  }
}

function descreverErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}
