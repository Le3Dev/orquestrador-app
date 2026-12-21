import path from "node:path";

import { PermissaoDoComputador } from "../computador/ComandoDoComputador";
import { CausaDaTrocaDeConta, ContaDoClaude, ContaEscolhida } from "../contas-do-claude/ContaDoClaude";
import { ErroDeIntegracao, IdDaIntegracao, integracoesParaPedir, liberarIntegracao } from "../integracoes";
import {
  alteracoesParaAtivar,
  ehOProprioApp,
  normalizarAplicativo,
  NOMES_DAS_OPCOES,
  opcoesParaPedir,
  PedidoDePermissao,
  PermissaoPedida,
  separarPermissoesDoApp,
} from "../integracoes/PermissaoDoApp";
import { separarPerguntasDoApp } from "../perguntas/PerguntaDoApp";
import { separarPreviasDoApp } from "../previas/PreviaDoApp";
import { separarBlocosDeVinculo, VinculadoNoPrompt } from "../vinculos/BlocosDeVinculo";
import { Anexo } from "./Anexo";
import { ArmazemDeAnexos } from "./ArmazemDeAnexos";
import type { ComandoDoTurno } from "./ComandosDoMotor";
import {
  AlteracoesDaConfiguracao,
  ConfiguracaoDoOrquestrador,
  DadosDaConfiguracao,
} from "./ConfiguracaoDoOrquestrador";
import { ContasParaOsTurnos } from "./ContasParaOsTurnos";
import { ControleDeExecucoes, PublicadorDeEventos } from "./ControleDeExecucoes";
import { DiagnosticadorDoClaude } from "./DiagnosticoDoClaude";
import { ErroDeOrquestracao } from "./ErroDeOrquestracao";
import { EsforcoDaMaquina } from "./EsforcoDaMaquina";
import { EsforcoHerdado } from "./EsforcoHerdado";
import {
  CausaDaRecuperacao,
  CausaDaTrocaDeMotor,
  ComunicacaoDoVinculo,
  EtapaDaRecuperacao,
  EventoDeOrquestracao,
  EventoDoMotor,
} from "./EventoDeOrquestracao";
import { ItemLigado, mensagemDeAprovacaoDoPlano, separarPropostaDePlano } from "./InstrucoesDoOrquestrador";
import { aplicarVariaveis, InstrucoesAplicadas, resolverInstrucoes } from "./InstrucoesPersonalizadas";
import { MedidorDeConsumo, PeriodoDoTurno } from "./MedidorDeConsumo";
import { comoModeloClaude, ModeloDoMotor } from "./ModeloDoMotor";
import { ModoDoTurno } from "./ModoDoTurno";
import { Motor, MOTOR_PADRAO, nomeCurtoDoMotor } from "./Motor";
import { ABORTO_POR_SILENCIO, CausaDaFalha, MotorDeAgentes, PedidoDeTurno, ResultadoDoTurno } from "./MotorDeAgentes";
import { DadosDaRetomadaPendente, Orquestrador, TAMANHO_MAXIMO_DA_MENSAGEM } from "./Orquestrador";
import { PastaDeTrabalho } from "./PastaDeTrabalho";
import { DadosDaPausa, mensagemDeContinuacao, ModoDaPausa } from "./Pausa";
import { NovoPedidoNaFila, OrigemDoPedido, PedidoNaFila } from "./PedidoNaFila";
import { predefinicaoPorNome } from "./PredefinicaoDeConfiguracao";
import { GerenciadorDeWorktrees } from "./PreparoDeWorktree";
import {
  descreverCausa,
  descreverEsperas,
  ehRecuperavel,
  esperaAntesDaTentativa,
  formatarHora,
  maximoDeTentativas,
  mensagemDeRetomada,
  resumoDaEspera,
} from "./RecuperacaoDoTurno";
import { RepositorioDeOrquestradores } from "./RepositorioDeOrquestradores";
import { RepositorioDePreferencias } from "./RepositorioDePreferencias";
import { ServicoDoMotorPadrao } from "./ServicoDoMotorPadrao";
import { DadosDoSubagentePronto, subagentesProntosSelecionados } from "./SubagentesProntos";
import { OrigemDoTurno } from "./Turno";
import { AgendadorDeTarefas, agendadorDoRelogio, VigiaDoTurno } from "./VigiaDoTurno";
import { VinculosDoOrquestrador } from "./VinculosDoOrquestrador";

export interface DependenciasDoServico {
  repositorio: RepositorioDeOrquestradores;
  motor: MotorDeAgentes;
  execucoes: ControleDeExecucoes;
  publicador: PublicadorDeEventos;
  anexos: ArmazemDeAnexos;
  worktrees: GerenciadorDeWorktrees;
  /**
   * Pasta de entrada dos artefatos de cada Orquestrador, absoluta
   * (`<PASTA_DADOS>/artefatos/entrada/orquestradores/<id>`): vai em cada
   * pedido ao motor.
   */
  pastaDeArtefatos: (orquestradorId: string) => string;
  /** De onde vêm as instruções padrão, para Orquestradores sem instruções próprias. */
  preferencias: RepositorioDePreferencias;
  gerarId: () => string;
  agora: () => Date;
  /** Mede o gasto de cada turno ao fim dele. Sem medidor, nenhum consumo é registrado. */
  medidor?: MedidorDeConsumo | undefined;
  /** Lê o esforço que o Claude Code da máquina usa no "Padrão". Sem ele, nada é herdado. */
  esforcoDaMaquina?: EsforcoDaMaquina | undefined;
  /**
   * Examina o motor de um turno que ficou em silêncio, em qualquer motor (ver ADR-36). Sem ele,
   * não há vigia: o turno espera o quanto for. As falhas por limite de uso,
   * sobrecarga e rede são retomadas do mesmo jeito.
   */
  diagnosticador?: DiagnosticadorDoClaude | undefined;
  /** Marca as esperas da vigia e da retomada. Sem ele, `setTimeout`. */
  agendador?: AgendadorDeTarefas | undefined;
  /**
   * Chamado depois que um Orquestrador é removido, para encerrar o que ficou
   * ligado a ele fora do agregado (os processos que os agentes deixaram
   * rodando, os terminais do canvas). Não é esperado: uma falha só vai para o
   * log e a remoção vale do mesmo jeito.
   */
  aoRemover?: ((orquestradorId: string) => Promise<void>) | undefined;
  /**
   * Os vínculos entre Orquestradores: contexto no prompt, mensagens e notas
   * escritas pelos agentes e limpeza ao remover. Sem ele, ninguém tem vínculos.
   */
  vinculos?: VinculosDoOrquestrador | undefined;
  /**
   * O motor de um papel ainda sem motor num Orquestrador que está nascendo
   * (ver ADR-55). Sem ele, o Claude Code.
   */
  motorPadrao?: Pick<ServicoDoMotorPadrao, "efetivo"> | undefined;
  /**
   * As contas do Claude (principal e secundária): escolhem a conta de cada
   * turno no Claude Code e trocam de conta quando uma bate o limite de uso
   * (ver ADR-62). Sem ele, ou sem conta conectada, vale o login padrão da máquina.
   */
  contasDoClaude?: ContasParaOsTurnos | undefined;
}

/** O esforço que cada papel herda da máquina quando a configuração está em "Padrão". */
export interface EsforcoHerdadoDosPapeis {
  orquestrador: EsforcoHerdado | null;
  subagentes: EsforcoHerdado | null;
}

/**
 * Os motores, os modelos e a pasta de um Orquestrador ainda não criado
 * (formulário de criação). Sem motor: o motor padrão efetivo (ver ADR-55); só
 * o Claude Code herda esforço.
 */
export interface ConsultaDeEsforcoDosPapeis {
  motorDoOrquestrador?: Motor | undefined;
  motorDosSubagentes?: Motor | undefined;
  modeloDoOrquestrador: ModeloDoMotor;
  modeloDosSubagentes: ModeloDoMotor;
  pastaDoProjeto: string;
}

/** Por que um turno falhou, para decidir se ele é retomado (ver ADR-36). */
interface FalhaDoTurno {
  causa: CausaDaFalha;
  liberaEm: string | null;
  /** O motivo gravado no `turno_falhou`. */
  motivo: string;
}

/**
 * O pedido como foi enviado ao motor: o que a reserva reenvia a outro motor
 * quando o turno falha por limite de uso ou sobrecarga. Os anexos já estão
 * guardados (o pedido reenviado usa os mesmos arquivos).
 */
interface PedidoEnviado {
  texto: string;
  modo: ModoDoTurno;
  anexos: readonly Anexo[];
  itensLigados: readonly ItemLigado[];
  previasAbertas: readonly string[];
  /** De quem veio, se for uma mensagem de vínculo: a reserva a reenvia com a mesma origem (e os mesmos saltos). */
  origem: OrigemDoPedido | null;
  /** O comando de barra do turno (texto cru ao motor); ausente ou nulo nos pedidos normais. Nunca é retomado. */
  comando?: ComandoDoTurno | null;
}

/** O motor que executa um turno e por onde o pedido já passou. */
interface DestinoDoTurno {
  motor: Motor;
  /**
   * Os motores já tentados neste pedido, na ordem, o do turno por último: a
   * reserva só recorre a um motor que não está aqui.
   */
  motoresTentados: readonly Motor[];
  /**
   * O pedido passou para `motor` por causa de um limite: vira o evento
   * `motor_trocado`, publicado antes do `turno_iniciado`. `turnoId` é o do
   * turno que falhou; sem ele, o do turno que começa.
   */
  troca?: {
    turnoId?: string;
    de: Motor;
    causa: CausaDaTrocaDeMotor;
    liberaEm: string | null;
  };
  /**
   * A conta do Claude que atende o turno (só no Claude Code); ausente: o login
   * padrão da máquina.
   */
  conta?: ContaEscolhida | null;
  /** As contas já tentadas neste pedido, a do turno por último: a troca de conta só recorre a uma que não está aqui. */
  contasTentadas?: readonly ContaDoClaude[];
  /**
   * O pedido passou de uma conta do Claude para a outra: vira o evento
   * `conta_do_claude_trocada`, publicado antes do `turno_iniciado`. `turnoId` é
   * o do turno que falhou; sem ele, o do turno que começa.
   */
  trocaDeConta?: {
    turnoId?: string;
    de: ContaDoClaude;
    para: ContaDoClaude;
    causa: CausaDaTrocaDeConta;
    esgotadaAte: string | null;
  };
  /** O pedido reenviado: os anexos do pedido original, já guardados; os recebidos agora vêm depois deles. */
  anexosGuardados?: readonly Anexo[];
  /** O pedido reenviado: a origem (vínculo) do pedido original, que não vem da fila desta vez. */
  origem?: OrigemDoPedido | null;
}

/** O que a medição e a autorrecuperação precisam saber do turno que acabou de terminar. */
interface TurnoEncerrado {
  turnoId: string;
  periodo: PeriodoDoTurno;
  modo: ModoDoTurno;
  /** O motor que executou o turno. */
  motor: Motor;
  /** Os motores já tentados neste pedido (ver `DestinoDoTurno`). */
  motoresTentados: readonly Motor[];
  /** A conta do Claude que atendeu o turno; `null` no login padrão e nos outros motores. */
  conta: ContaEscolhida | null;
  /** As contas já tentadas neste pedido (ver `DestinoDoTurno`). */
  contasTentadas: readonly ContaDoClaude[];
  /** Para a reserva reenviar o pedido a outro motor. */
  pedido: PedidoEnviado;
  /** Nula quando o turno foi concluído ou cancelado. */
  falha: FalhaDoTurno | null;
}

/** Uma retomada marcada para daqui a pouco, que o usuário ainda pode cancelar. */
interface RetomadaAgendada {
  /** O turno que travou ou falhou. */
  turnoId: string;
  causa: CausaDaRecuperacao;
  tentativa: number;
  de: number;
  modo: ModoDoTurno;
  /** A retomada continua a sessão do motor do turno que falhou. */
  motor: Motor;
  motoresTentados: readonly Motor[];
  desmarcar: () => void;
}

/** Uma mensagem (ou um pedido da fila enviado agora) que chega com o Orquestrador pausado. */
interface MensagemDuranteAPausa {
  texto: string;
  anexosRecebidos: readonly AnexoRecebido[];
  modo: ModoDoTurno;
  itensLigados: readonly ItemLigado[];
  previasAbertas: readonly string[];
  /** O pedido da fila, no "enviar agora"; nulo numa mensagem. */
  pedidoDaFila: PedidoNaFila | null;
}

/**
 * Retomada vencida durante o reinício: espera ao menos isto, multiplicado
 * pela ordem dela, para várias não abrirem o Claude ao mesmo tempo.
 */
export const ATRASO_DA_RETOMADA_APOS_REINICIO_MS = 10_000;

/** Arquivo (imagem ou documento) como chega do usuário, antes de virar Anexo. */
export interface AnexoRecebido {
  nome: string;
  tipoDeMidia: string;
  conteudo: Uint8Array;
}

export interface NovoPedidoDeOrquestrador {
  nome: string;
  pastaDeTrabalho: PastaDeTrabalho;
  configuracao: DadosDaConfiguracao;
}

export interface MensagemEnviada {
  turnoId: string;
  /** Resolve quando o turno termina (concluído, cancelado ou com falha). Nunca rejeita. */
  conclusao: Promise<void>;
  /**
   * Resolve depois da `conclusao`, quando a medição do consumo do turno
   * termina (com ou sem evento). Nunca rejeita. Ninguém precisa esperá-la.
   */
  medicao: Promise<void>;
  /**
   * Resolve depois da `conclusao`, quando o envio automático do próximo
   * pedido da fila foi decidido — e, se ele saiu, quando o turno dele já
   * começou. Nunca rejeita. Ninguém precisa esperá-la.
   */
  envioDaFila: Promise<void>;
  /**
   * Resolve depois da `conclusao`, quando a autorrecuperação decidiu o que
   * fazer com o turno (nada, agendar a retomada ou desistir; ver ADR-36). Não
   * espera a retomada em si. Nunca rejeita. Ninguém precisa esperá-la.
   */
  recuperacao: Promise<void>;
  /**
   * Só na mensagem mandada com o Orquestrador congelado (ver ADR-51): ela
   * entrou na frente da fila com este id e sai assim que o turno em andamento
   * (`turnoId`) terminar. As promessas são as desse turno.
   */
  pedidoId?: string;
}

export interface PedidoEnfileirado {
  pedidoId: string;
}

/**
 * O arquivo de um artefato como a tela o conhece: relativo à pasta de entrada
 * dos artefatos, onde os agentes o gravaram (`orquestradores/<id>/<arquivo>`
 * ou `chat/<arquivo>`). Só um nível de pasta e nada de ".." no nome.
 */
const ARQUIVO_DE_ARTEFATO_NA_ENTRADA = /^(?:chat|orquestradores\/[A-Za-z0-9_-]{1,100})\/[^/\\.][^/\\]*$/;

function descreverErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

/** Compara pastas sem diferenciar maiúsculas, separadores nem a barra final (o critério do chat). */
function mesmaPasta(a: string, b: string): boolean {
  const normalizar = (pasta: string) => path.resolve(pasta).replace(/\\/g, "/").toLocaleLowerCase("pt-BR");
  return normalizar(a) === normalizar(b);
}

/** O nome como é comparado com o dos outros: aparado e sem diferenciar maiúsculas. */
function chaveDoNome(nome: string): string {
  return nome.trim().toLocaleLowerCase("pt-BR");
}

/**
 * Casos de uso da orquestração: criar Orquestradores, conversar com eles,
 * enfileirar pedidos, decidir os Planos que entregarem, limpar a conversa e
 * cancelar o que estiverem fazendo.
 *
 * Os Orquestradores vêm do repositório, e os turnos em execução ficam no
 * `ControleDeExecucoes`. O único estado daqui é o da autorrecuperação (ver
 * ADR-36): o relógio de cada retomada agendada e a contagem de tentativas. A
 * retomada em si (turno, causa, tentativa e horário) fica no agregado e vai
 * para o disco; ao subir, `reagendarRetomadasPendentes` volta a marcá-las.
 */
export class ServicoDeOrquestracao {
  /** Tentativas de retomada já feitas, por Orquestrador e por causa. Zeram quando um turno conclui. */
  private readonly tentativas = new Map<string, Map<CausaDaRecuperacao, number>>();
  /** No máximo uma por Orquestrador. */
  private readonly retomadas = new Map<string, RetomadaAgendada>();
  /**
   * De quem veio o pedido de cada turno em andamento que nasceu de uma
   * mensagem de vínculo: o turno herda os saltos dela ao enviar as suas.
   * Só em memória: some quando o turno termina.
   */
  private readonly origensDosTurnos = new Map<string, OrigemDoPedido>();
  /** A vigia do turno em andamento de cada Orquestrador: fica parada enquanto ele está congelado (ADR-51). */
  private readonly vigias = new Map<string, VigiaDoTurno>();
  /** O turno em andamento de cada Orquestrador, para esperar o fim dele (pausa no modo retomada). */
  private readonly turnosEmExecucao = new Map<string, MensagemEnviada>();
  /**
   * A mensagem mandada com o Orquestrador congelado, por Orquestrador: sai da
   * fila assim que o turno `turnoId` terminar, mesmo que a fila normalmente
   * parasse (ver ADR-51). Só em memória.
   */
  private readonly prioridadesDaFila = new Map<string, { turnoId: string; pedidoId: string }>();

  constructor(private readonly dependencias: DependenciasDoServico) {}

  async criarOrquestrador(pedido: NovoPedidoDeOrquestrador): Promise<Orquestrador> {
    const { repositorio, gerarId, agora } = this.dependencias;
    this.garantirNomeLivre(pedido.nome, pedido.pastaDeTrabalho.caminho, null);

    const orquestrador = Orquestrador.criar({
      id: gerarId(),
      nome: pedido.nome,
      pastaDeTrabalho: pedido.pastaDeTrabalho,
      sessaoId: gerarId(),
      configuracao: ConfiguracaoDoOrquestrador.de(pedido.configuracao),
      agora: agora(),
    });
    await repositorio.salvar(orquestrador);
    return orquestrador;
  }

  /**
   * As instruções personalizadas que um pedido com esta configuração
   * receberia agora: as próprias, se houver; senão o padrão global. Ainda com
   * `{{pasta}}` e `{{nome}}`: são trocadas no turno (`executar`), quando a
   * pasta do turno já é conhecida.
   */
  instrucoesPara(configuracao: ConfiguracaoDoOrquestrador): InstrucoesAplicadas | null {
    return resolverInstrucoes(
      configuracao.instrucoesPersonalizadas,
      this.dependencias.preferencias.atuais().instrucoesPadrao,
    );
  }

  /**
   * Os subagentes prontos que um pedido com esta configuração receberia
   * agora: os da biblioteca das preferências que a seleção do Orquestrador
   * deixa passar.
   */
  subagentesProntosPara(configuracao: ConfiguracaoDoOrquestrador): readonly DadosDoSubagentePronto[] {
    return subagentesProntosSelecionados(
      this.dependencias.preferencias.atuais().subagentesProntos,
      configuracao.subagentesProntos,
    );
  }

  async alterarConfiguracao(id: string, alteracoes: AlteracoesDaConfiguracao): Promise<Orquestrador> {
    const orquestrador = this.buscar(id);
    this.publicar(orquestrador, orquestrador.alterarConfiguracao(alteracoes));
    await this.dependencias.repositorio.salvar(orquestrador);
    return orquestrador;
  }

  /**
   * Troca o nome do Orquestrador; vale também durante um turno. Trocar pelo
   * mesmo nome não grava nem avisa as telas. O nome não pode ser o de outro
   * Orquestrador da mesma pasta.
   */
  async renomear(id: string, nome: string): Promise<Orquestrador> {
    const orquestrador = this.buscar(id);
    this.garantirNomeLivre(nome, orquestrador.pastaDeTrabalho.caminho, orquestrador.id);
    const evento = orquestrador.renomear(nome);
    if (evento === null) {
      return orquestrador;
    }
    this.publicar(orquestrador, evento);
    await this.dependencias.repositorio.salvar(orquestrador);
    return orquestrador;
  }

  /**
   * Aplica uma predefinição de configuração (ex.: "economico"). Como uma
   * alteração de configuração: vale a partir do próximo turno e continua
   * editável campo a campo depois.
   */
  async aplicarPredefinicao(id: string, nome: string): Promise<Orquestrador> {
    const predefinicao = predefinicaoPorNome(nome);
    if (predefinicao === null) {
      throw new ErroDeOrquestracao("dados_invalidos", "Predefinição desconhecida.");
    }
    const orquestrador = this.buscar(id);
    this.publicar(orquestrador, orquestrador.aplicarPredefinicao(predefinicao));
    await this.dependencias.repositorio.salvar(orquestrador);
    return orquestrador;
  }

  /**
   * O esforço que cada papel herda da máquina quando está em "Padrão", com
   * os modelos da configuração atual. O modelo real do Orquestrador é o do
   * último consumo medido na conversa, se houver.
   */
  async esforcoHerdadoDe(id: string): Promise<EsforcoHerdadoDosPapeis> {
    const orquestrador = this.buscar(id);
    const configuracao = orquestrador.configuracao;
    const pastaDoProjeto = orquestrador.pastaDeTrabalho.caminho;
    const [doOrquestrador, dosSubagentes] = await Promise.all([
      this.esforcoHerdado({
        motor: configuracao.motorDoOrquestrador,
        modelo: configuracao.modeloDoOrquestrador,
        pastaDoProjeto,
        modeloReal: this.ultimoModeloMedido(orquestrador.id),
      }),
      this.esforcoHerdado({
        motor: configuracao.motorDosSubagentes,
        modelo: configuracao.modeloDosSubagentes,
        pastaDoProjeto,
        modeloReal: null,
      }),
    ]);
    return { orquestrador: doOrquestrador, subagentes: dosSubagentes };
  }

  /** O mesmo, para um Orquestrador ainda no formulário de criação. */
  async esforcoHerdadoPara(consulta: ConsultaDeEsforcoDosPapeis): Promise<EsforcoHerdadoDosPapeis> {
    // Só pergunta pelo motor padrão se algum papel veio sem motor.
    const padrao =
      consulta.motorDoOrquestrador === undefined || consulta.motorDosSubagentes === undefined
        ? await this.motorPadraoEfetivo()
        : MOTOR_PADRAO;
    const [doOrquestrador, dosSubagentes] = await Promise.all([
      this.esforcoHerdado({
        motor: consulta.motorDoOrquestrador ?? padrao,
        modelo: consulta.modeloDoOrquestrador,
        pastaDoProjeto: consulta.pastaDoProjeto,
        modeloReal: null,
      }),
      this.esforcoHerdado({
        motor: consulta.motorDosSubagentes ?? padrao,
        modelo: consulta.modeloDosSubagentes,
        pastaDoProjeto: consulta.pastaDoProjeto,
        modeloReal: null,
      }),
    ]);
    return { orquestrador: doOrquestrador, subagentes: dosSubagentes };
  }

  /** O motor de um papel sem motor num Orquestrador que está nascendo (ver ADR-55); sem a dependência, o Claude Code. */
  private async motorPadraoEfetivo(): Promise<Motor> {
    return (await this.dependencias.motorPadrao?.efetivo()) ?? MOTOR_PADRAO;
  }

  /**
   * Inicia um turno e devolve assim que ele começa; o trabalho segue em
   * segundo plano e é acompanhado pelos eventos.
   *
   * No modo `planejamento` o turno só investiga e responde com um Plano, que
   * fica pendente até `aprovarPlano` ou `descartarPlano`. Na `execucao`, com
   * a opção de propor plano em pedidos grandes ligada, o Orquestrador pode
   * responder com um Plano em vez de executar — ele fica pendente do mesmo jeito.
   */
  async enviarMensagem(
    id: string,
    texto: string,
    anexosRecebidos: readonly AnexoRecebido[] = [],
    modo: ModoDoTurno = "execucao",
    itensLigados: readonly ItemLigado[] = [],
    previasAbertas: readonly string[] = [],
  ): Promise<MensagemEnviada> {
    // Mensagem do usuário: encerra o pedido anterior, e com ele os aplicativos liberados ao controle do computador.
    this.buscar(id).limparAplicativosLiberados();
    return this.enviarMensagemInterna(id, texto, anexosRecebidos, modo, itensLigados, previasAbertas);
  }

  /** O app liberado ao controle do computador neste pedido (nome normalizado)? Usado pelas ferramentas `computador_*`. */
  aplicativoPermitido(orquestradorId: string, aplicativo: string): boolean {
    const nome = normalizarAplicativo(aplicativo);
    return !ehOProprioApp(nome) && this.buscar(orquestradorId).aplicativoLiberado(nome);
  }

  /**
   * Um comando do computador falhou por falta de uma permissão do macOS: registra no pedido em andamento o
   * evento que leva a tela a mostrar o cartão dos Ajustes. Sem pedido em andamento (ou Orquestrador que não
   * existe mais), não faz nada.
   */
  avisarPermissaoDoComputadorFaltando(orquestradorId: string, permissao: PermissaoDoComputador): void {
    const orquestrador = this.dependencias.repositorio.buscarPorId(orquestradorId);
    const turno = orquestrador?.turnoEmAndamento ?? null;
    if (orquestrador === null || turno === null) return;
    this.registrarDoMotor(orquestrador, turno.id, { tipo: "permissao_do_computador_faltando", permissao });
  }

  private async enviarMensagemInterna(
    id: string,
    texto: string,
    anexosRecebidos: readonly AnexoRecebido[] = [],
    modo: ModoDoTurno = "execucao",
    itensLigados: readonly ItemLigado[] = [],
    previasAbertas: readonly string[] = [],
    origemDoTurno: OrigemDoTurno = "usuario",
  ): Promise<MensagemEnviada> {
    const orquestrador = this.buscar(id);
    const itens = this.itensComCaminhos(orquestrador, itensLigados);
    if (orquestrador.pausa !== null) {
      return this.enviarDuranteAPausa(orquestrador, { texto, anexosRecebidos, modo, itensLigados: itens, previasAbertas, pedidoDaFila: null });
    }
    return this.iniciarTurno(orquestrador, texto, anexosRecebidos, modo, null, null, itens, previasAbertas, null, null, null, origemDoTurno);
  }

  /**
   * Executa um comando de barra (`/compact`, `/context`, uma skill...) num
   * turno próprio, no motor principal do Orquestrador: o texto vai cru ao
   * motor (ou vira a chamada do protocolo, no Codex), sem o bloco de
   * configuração e sem mexer no estado dele nem nas instruções já enviadas.
   *
   * Comandos não entram na fila: com um turno em andamento, o Orquestrador
   * pausado ou uma retomada marcada, são recusados (409) e o usuário manda de
   * novo quando ele estiver livre. Um turno de comando nunca é retomado nem
   * passa para outra conta ou motor, e não conta como conversa para o
   * contexto da troca de motor.
   */
  async enviarComando(
    id: string,
    texto: string,
    comando: ComandoDoTurno,
    modo: ModoDoTurno = "execucao",
  ): Promise<MensagemEnviada> {
    const orquestrador = this.buscar(id);
    if (orquestrador.retomadaPendente !== null) {
      throw new ErroDeOrquestracao(
        "turno_em_andamento",
        `"${orquestrador.nome}" vai retomar o pedido anterior em instantes. Aguarde ou cancele a retomada antes do comando.`,
      );
    }
    const destino = await this.destinoDoComando(orquestrador);
    return this.iniciarTurno(orquestrador, texto, [], modo, null, null, [], [], destino, null, comando);
  }

  /**
   * O destino de um comando: sempre o motor principal (o comando é dele), sem
   * reserva. No Claude Code, a conta que um pedido novo usaria (a sessão é a
   * dela), sem anunciar troca de conta: o comando não leva contexto.
   */
  private async destinoDoComando(orquestrador: Orquestrador): Promise<DestinoDoTurno> {
    const principal = orquestrador.configuracao.motorDoOrquestrador;
    const destino: DestinoDoTurno = { motor: principal, motoresTentados: [principal] };
    if (principal !== "claude-code") {
      return destino;
    }
    const { trocaDeConta: _ignorada, ...comConta } = await this.comAContaDoPedidoNovo(orquestrador, destino, this.dependencias.agora());
    return comConta;
  }

  /**
   * Guarda um pedido na fila do Orquestrador, com ou sem turno em andamento.
   * Ele sai sozinho quando um turno terminar bem, ou com `enviarDaFila`. Os
   * itens ligados e as prévias abertas vão congelados no pedido, como estavam
   * ao enfileirar.
   */
  async enfileirarPedido(
    id: string,
    texto: string,
    modo: ModoDoTurno = "execucao",
    itensLigados: readonly ItemLigado[] = [],
    previasAbertas: readonly string[] = [],
    origem: OrigemDoPedido | null = null,
    anexosRecebidos: readonly AnexoRecebido[] = [],
  ): Promise<PedidoEnfileirado> {
    // Pedido do usuário (ou de vínculo/agenda): também encerra o pedido anterior.
    this.buscar(id).limparAplicativosLiberados();
    return this.enfileirarPedidoInterno(id, texto, modo, itensLigados, previasAbertas, origem, anexosRecebidos);
  }

  private async enfileirarPedidoInterno(
    id: string,
    texto: string,
    modo: ModoDoTurno = "execucao",
    itensLigados: readonly ItemLigado[] = [],
    previasAbertas: readonly string[] = [],
    origem: OrigemDoPedido | null = null,
    anexosRecebidos: readonly AnexoRecebido[] = [],
    continuacao = false,
  ): Promise<PedidoEnfileirado> {
    const { repositorio, gerarId, agora } = this.dependencias;
    const orquestrador = this.buscar(id);
    // Os arquivos vão para o disco já ao enfileirar: o pedido sai mais tarde com eles.
    const pedido = await this.criarPedidoComAnexos(
      id,
      {
        id: gerarId(),
        texto,
        modo,
        enfileiradoEm: agora(),
        itensLigados: this.itensComCaminhos(orquestrador, itensLigados),
        previasAbertas,
        origem,
        continuacao,
      },
      anexosRecebidos,
    );
    try {
      this.publicar(orquestrador, orquestrador.enfileirarPedido(pedido));
      await repositorio.salvar(orquestrador);
    } catch (erro) {
      await this.apagarAnexosDoPedido(id, pedido);
      throw erro;
    }
    return { pedidoId: pedido.id };
  }

  /**
   * Cria o pedido da fila e grava no disco os arquivos recebidos. A validação
   * (formato, tamanho e limites) vem antes de qualquer gravação; se gravar
   * falhar, o que já foi gravado é apagado.
   */
  private async criarPedidoComAnexos(
    orquestradorId: string,
    novo: Omit<NovoPedidoNaFila, "anexos">,
    anexosRecebidos: readonly AnexoRecebido[],
  ): Promise<PedidoNaFila> {
    const { anexos, gerarId } = this.dependencias;
    const novosAnexos = anexosRecebidos.map((recebido) =>
      Anexo.de({
        id: gerarId(),
        nome: recebido.nome,
        tipoDeMidia: recebido.tipoDeMidia,
        tamanhoEmBytes: recebido.conteudo.byteLength,
      }),
    );
    const pedido = PedidoNaFila.criar({ ...novo, anexos: novosAnexos });
    try {
      for (const [indice, anexo] of novosAnexos.entries()) {
        await anexos.guardar(orquestradorId, anexo, anexosRecebidos[indice]?.conteudo ?? new Uint8Array());
      }
    } catch (erro) {
      await this.apagarAnexosDoPedido(orquestradorId, pedido);
      throw erro;
    }
    return pedido;
  }

  /** Apaga do disco os arquivos dos anexos de um pedido que não vai virar turno. Nunca rejeita. */
  private async apagarAnexosDoPedido(orquestradorId: string, pedido: PedidoNaFila): Promise<void> {
    for (const anexo of pedido.anexos) {
      try {
        await this.dependencias.anexos.remover(orquestradorId, anexo);
      } catch (falha) {
        console.warn(`[orquestracao] Não foi possível apagar o anexo "${anexo.nome}" do pedido ${pedido.id}:`, descreverErro(falha));
      }
    }
  }

  /**
   * Recebe a mensagem de um Orquestrador vinculado: entra direto na fila deste,
   * sem aprovação, marcada com quem enviou. Se ele está livre (sem turno, sem
   * fila, sem Plano esperando decisão nem retomada marcada), o pedido já sai
   * como turno; senão espera a vez, como qualquer pedido da fila.
   */
  async receberDeVinculado(id: string, texto: string, origem: OrigemDoPedido): Promise<void> {
    const orquestrador = this.buscar(id);
    const livre =
      orquestrador.pausa === null &&
      orquestrador.turnoEmAndamento === null &&
      orquestrador.fila.length === 0 &&
      orquestrador.turnoComPlanoPendente === null &&
      orquestrador.retomadaPendente === null;
    const { pedidoId } = await this.enfileirarPedido(id, texto, "execucao", [], [], origem);
    if (!livre) {
      return;
    }
    try {
      await this.enviarDaFila(id, pedidoId);
    } catch (falha) {
      // O pedido segue na fila: o usuário o envia quando quiser.
      console.warn(
        `[orquestracao] Mensagem de vínculo mantida na fila do orquestrador ${id}:`,
        descreverErro(falha),
      );
    }
  }

  /**
   * Registra no histórico dos dois lados que o vínculo levou uma mensagem ou
   * regravou as notas, para a tela acender a linha. Lado que já não existe
   * fica de fora.
   */
  registrarComunicacaoDeVinculo(comunicacao: ComunicacaoDoVinculo): void {
    const { vinculoId, deId, paraId, natureza, quando } = comunicacao;
    const evento: EventoDeOrquestracao = { tipo: "comunicacao_do_vinculo", vinculoId, deId, paraId, natureza, quando };
    for (const id of [deId, paraId]) {
      const orquestrador = this.dependencias.repositorio.buscarPorId(id);
      if (orquestrador !== null) {
        this.publicar(orquestrador, evento);
      }
    }
  }

  async removerDaFila(id: string, pedidoId: string): Promise<void> {
    const orquestrador = this.buscar(id);
    const pedido = orquestrador.pedidoDaFila(pedidoId);
    this.publicar(orquestrador, orquestrador.retirarDaFila(pedidoId, "removido"));
    await this.dependencias.repositorio.salvar(orquestrador);
    await this.apagarAnexosDoPedido(id, pedido);
  }

  /**
   * Envia agora um pedido da fila, com o texto e o modo dele, como se fosse
   * uma mensagem. Com um turno em andamento, é recusado como uma mensagem
   * seria — e o pedido continua na fila.
   */
  async enviarDaFila(id: string, pedidoId: string): Promise<MensagemEnviada> {
    const orquestrador = this.buscar(id);
    const pedido = orquestrador.pedidoDaFila(pedidoId);
    if (orquestrador.pausa !== null) {
      return this.enviarDuranteAPausa(orquestrador, {
        texto: pedido.texto,
        anexosRecebidos: [],
        modo: pedido.modo,
        itensLigados: pedido.itensLigados,
        previasAbertas: pedido.previasAbertas,
        pedidoDaFila: pedido,
      });
    }
    // Os anexos do pedido já estão em disco: vão ao turno como guardados, sem regravar.
    const destino = pedido.anexos.length === 0
      ? null
      : { ...(await this.destinoDoPedidoNovo(orquestrador)), anexosGuardados: pedido.anexos };
    return this.iniciarTurno(orquestrador, pedido.texto, [], pedido.modo, pedido, null, pedido.itensLigados, pedido.previasAbertas, destino);
  }

  /**
   * Pausa o turno em andamento (ver ADR-51). No Mac e no Linux, congela os
   * processos (SIGSTOP) e a vigia do turno para: continuar segue exatamente de
   * onde parou. Sem processo para congelar (Windows, ou nenhum vivo agora), a
   * pausa é `retomada`: o processo é encerrado com o motivo "pausa", o turno
   * termina `pausado` e continuar abre outro na mesma sessão.
   */
  async pausar(id: string): Promise<DadosDaPausa> {
    const { repositorio, execucoes, agora } = this.dependencias;
    const orquestrador = this.buscar(id);
    orquestrador.conferirPausa();
    const turno = orquestrador.turnoEmAndamento as NonNullable<Orquestrador["turnoEmAndamento"]>;

    const congelado = execucoes.congelar(id);
    if (congelado) {
      this.vigias.get(id)?.desligar();
    }
    this.publicar(orquestrador, orquestrador.pausar(congelado ? "congelado" : "retomada", agora()));
    const pausa = orquestrador.pausa as DadosDaPausa;
    if (!congelado && !execucoes.cancelar(id, "pausa")) {
      // Turno marcado como em andamento sem processo por trás: já termina pausado.
      orquestrador.encerrarTurnoPausado(turno.id, agora());
    }
    await repositorio.salvar(orquestrador);
    return pausa;
  }

  /**
   * Tira o Orquestrador da pausa (ver ADR-51). `congelado`: SIGCONT nos
   * processos e a vigia volta do zero. `retomada`: abre um turno novo na mesma
   * sessão, pedindo para conferir a pasta e continuar de onde parou (ou com o
   * pedido de novo, se ele não chegou ao motor; ver `continuarRetomada`). A fila
   * volta a andar quando esse turno concluir.
   */
  async continuar(id: string): Promise<{ modo: ModoDaPausa }> {
    const orquestrador = this.buscar(id);
    const pausa = orquestrador.pausa;
    if (pausa === null) {
      throw new ErroDeOrquestracao("sem_pausa", `"${orquestrador.nome}" não está pausado.`);
    }
    if (pausa.modo === "congelado") {
      await this.continuarCongelado(orquestrador);
      return { modo: "congelado" };
    }
    await this.continuarRetomada(orquestrador, null);
    return { modo: "retomada" };
  }

  /** SIGCONT nos processos do turno congelado, a vigia volta do zero, e a pausa sai. */
  private async continuarCongelado(orquestrador: Orquestrador): Promise<void> {
    this.dependencias.execucoes.descongelar(orquestrador.id);
    this.vigias.get(orquestrador.id)?.ligar();
    this.publicar(orquestrador, orquestrador.continuar());
    await this.dependencias.repositorio.salvar(orquestrador);
  }

  /**
   * Abre o turno que continua uma pausa no modo retomada, na sessão do motor do
   * turno pausado. `mensagem`: o que o usuário mandou junto (vai no mesmo
   * texto, depois da nota de continuação); com ela vêm o modo, os anexos e os
   * itens dela. Se o processo do turno pausado ainda está terminando, espera.
   *
   * A nota só vale se o motor chegou a ver o pedido pausado: se a pausa veio
   * antes de o processo nascer ou de ele anunciar a sessão neste turno, o
   * pedido vai de novo (texto, modo e anexos dele), em vez da nota. Uma sessão
   * iniciada em turnos anteriores não conta: ela não contém este pedido.
   */
  private async continuarRetomada(orquestrador: Orquestrador, mensagem: MensagemDuranteAPausa | null): Promise<MensagemEnviada> {
    const emAndamento = this.turnosEmExecucao.get(orquestrador.id);
    if (orquestrador.turnoEmAndamento !== null && emAndamento !== undefined) {
      await emAndamento.conclusao;
    }
    const pausa = orquestrador.pausa;
    if (pausa === null) {
      throw new ErroDeOrquestracao("sem_pausa", `"${orquestrador.nome}" não está pausado.`);
    }
    const ultimo = orquestrador.ultimoTurno;
    const pausado = ultimo?.situacao === "pausado" ? ultimo : null;
    const motor = pausado?.motor ?? orquestrador.configuracao.motorDoOrquestrador;
    // O pedido chegou ao motor se a sessão dele existe e foi anunciada no turno
    // pausado. Turno gravado antes dessa marca (null): vale a sessão do motor.
    const pedidoNaoChegou =
      pausado !== null && !(orquestrador.sessaoDoMotor(motor, pausado.conta).iniciada && (pausado.sessaoIniciada ?? true));
    const base = pedidoNaoChegou ? pausado.texto : mensagemDeContinuacao(orquestrador.worktree !== null);
    const extra = mensagem?.texto.trim() ?? "";
    const texto = extra === "" ? base : `${base}\n\nMensagem do usuário ao continuar:\n${extra}`;
    const destino = await this.destinoDoPedidoNovo(orquestrador, motor);
    const anexosJaGuardados: readonly Anexo[] = [
      ...(pedidoNaoChegou ? pausado.anexos.map((dados) => Anexo.reconstituir(dados)) : []),
      ...(mensagem?.pedidoDaFila?.anexos ?? []),
    ];
    return this.iniciarTurno(
      orquestrador,
      texto,
      mensagem?.anexosRecebidos ?? [],
      mensagem?.modo ?? pausado?.modo ?? "execucao",
      mensagem?.pedidoDaFila ?? null,
      null,
      mensagem?.itensLigados ?? [],
      mensagem?.previasAbertas ?? [],
      // O pedido reenviado leva os anexos dele, já guardados, antes dos da mensagem.
      anexosJaGuardados.length > 0 ? { ...destino, anexosGuardados: anexosJaGuardados } : destino,
      pausa,
    );
  }

  /**
   * Uma mensagem (ou "enviar agora" de um pedido da fila) com o Orquestrador
   * pausado: tira da pausa e manda junto (ver ADR-51). Congelado: SIGCONT, e a
   * mensagem entra na frente da fila (o pedido da fila fica onde está), para
   * sair assim que o turno em andamento terminar. Retomada: abre o turno de
   * continuação com a nota (ou o pedido pausado, se ele não chegou ao motor) e
   * a mensagem no mesmo texto.
   */
  private async enviarDuranteAPausa(orquestrador: Orquestrador, mensagem: MensagemDuranteAPausa): Promise<MensagemEnviada> {
    const pausa = orquestrador.pausa as DadosDaPausa;
    if (pausa.modo === "retomada") {
      return this.continuarRetomada(orquestrador, mensagem);
    }
    const turno = orquestrador.turnoEmAndamento;
    const emExecucao = this.turnosEmExecucao.get(orquestrador.id);
    if (turno === null || emExecucao === undefined) {
      // Congelado sem turno rodando: não deveria acontecer; segue como retomada.
      return this.continuarRetomada(orquestrador, mensagem);
    }
    let pedidoId: string;
    let novoPedido: PedidoNaFila | null = null;
    if (mensagem.pedidoDaFila !== null) {
      pedidoId = mensagem.pedidoDaFila.id;
    } else {
      const { gerarId, agora } = this.dependencias;
      // Os anexos da mensagem vão para o disco e entram na fila junto com ela.
      novoPedido = await this.criarPedidoComAnexos(
        orquestrador.id,
        {
          id: gerarId(),
          texto: mensagem.texto,
          modo: mensagem.modo,
          enfileiradoEm: agora(),
          itensLigados: mensagem.itensLigados,
          previasAbertas: mensagem.previasAbertas,
          origem: null,
        },
        mensagem.anexosRecebidos,
      );
      pedidoId = novoPedido.id;
    }
    try {
      if (novoPedido !== null) {
        this.publicar(orquestrador, orquestrador.enfileirarPedido(novoPedido, true));
      }
      this.prioridadesDaFila.set(orquestrador.id, { turnoId: turno.id, pedidoId });
      await this.continuarCongelado(orquestrador);
    } catch (erro) {
      if (novoPedido !== null) {
        await this.apagarAnexosDoPedido(orquestrador.id, novoPedido);
      }
      throw erro;
    }
    return { ...emExecucao, pedidoId };
  }

  /**
   * Os itens ligados com o arquivo de cada artefato em caminho absoluto: a
   * tela o manda relativo à pasta de entrada dos artefatos (a mãe de
   * `orquestradores/<id>`, a pasta de artefatos de cada Orquestrador). Um
   * caminho fora desse formato sai do item.
   */
  private itensComCaminhos(orquestrador: Orquestrador, itens: readonly ItemLigado[]): ItemLigado[] {
    const entrada = path.dirname(path.dirname(this.dependencias.pastaDeArtefatos(orquestrador.id)));
    return itens.map((item) => {
      if (item.tipo !== "artefato" || item.caminho === undefined) {
        return item;
      }
      const { caminho, ...semCaminho } = item;
      return ARQUIVO_DE_ARTEFATO_NA_ENTRADA.test(caminho)
        ? { ...semCaminho, caminho: path.join(entrada, ...caminho.split("/")) }
        : semCaminho;
    });
  }

  /**
   * Inicia um turno, vindo de uma mensagem ou de um pedido da fila
   * (`pedidoDaFila`).
   *
   * O pedido só sai da fila depois que o agregado aceitou o turno, e sem
   * espera entre uma coisa e outra: se o turno for recusado (ex.: outro em
   * andamento), o pedido continua na fila; uma vez aceito, nada se intercala.
   * Se depois disso a gravação falhar, o turno fica registrado como falho
   * com o texto do pedido — que não se perde, fica no histórico da conversa.
   *
   * `retomada`: o turno é o app retomando sozinho um que travou ou falhou
   * (ver ADR-36). Qualquer outro turno que começa cancela a retomada que
   * estivesse agendada: o usuário assumiu.
   *
   * `itensLigados`: o contexto que o usuário ligou ao Orquestrador no canvas;
   * vai só na mensagem deste turno ao motor, não no histórico.
   *
   * `previasAbertas`: os endereços das prévias ao vivo abertas no canvas
   * quando o pedido saiu; também só na mensagem deste turno ao motor.
   *
   * `destino`: o motor do turno e por onde o pedido já passou. Sem ele, é um
   * pedido novo: começa no motor do Orquestrador, ou no da reserva se o limite
   * de uso do principal ainda não liberou (`destinoDoPedidoNovo`).
   *
   * `pausaContinuada`: o turno continua uma pausa no modo retomada (ver
   * ADR-51). O agregado tira a pausa ao aceitar o turno, e o
   * `orquestrador_continuado` sai logo antes do `turno_iniciado`.
   */
  private async iniciarTurno(
    orquestrador: Orquestrador,
    texto: string,
    anexosRecebidos: readonly AnexoRecebido[],
    modo: ModoDoTurno,
    pedidoDaFila: PedidoNaFila | null,
    retomada: { deTurnoId: string; tentativa: number } | null = null,
    itensLigados: readonly ItemLigado[] = [],
    previasAbertas: readonly string[] = [],
    destinoEscolhido: DestinoDoTurno | null = null,
    pausaContinuada: DadosDaPausa | null = null,
    comando: ComandoDoTurno | null = null,
    origemSolicitada: OrigemDoTurno = "usuario",
  ): Promise<MensagemEnviada> {
    const { repositorio, execucoes, anexos, gerarId, agora } = this.dependencias;
    const origemDoTurno: OrigemDoTurno = pedidoDaFila?.continuacao === true ? "continuacao" : origemSolicitada;
    const turnoId = gerarId();
    const destino = destinoEscolhido ?? (await this.destinoDoPedidoNovo(orquestrador));

    const anexosNovos = anexosRecebidos.map((recebido) =>
      Anexo.de({
        id: gerarId(),
        nome: recebido.nome,
        tipoDeMidia: recebido.tipoDeMidia,
        tamanhoEmBytes: recebido.conteudo.byteLength,
      }),
    );
    const anexosDoTurno: readonly Anexo[] = [...(destino.anexosGuardados ?? []), ...anexosNovos];
    const aceito = orquestrador.iniciarTurno(
      turnoId,
      texto,
      agora(),
      anexosDoTurno,
      modo,
      destino.motor,
      pausaContinuada !== null,
      destino.conta?.id ?? null,
      comando?.nome ?? null,
      origemDoTurno,
    );
    // De quem veio o pedido (uma mensagem de vínculo): na fila, ou, no pedido reenviado a outro motor, a do original.
    const origemDoPedido = pedidoDaFila?.origem ?? destino.origem ?? null;
    if (origemDoPedido !== null) {
      this.origensDosTurnos.set(turnoId, { ...origemDoPedido });
    }
    const inicio: EventoDeOrquestracao =
      retomada !== null && aceito.tipo === "turno_iniciado" ? { ...aceito, retomada } : aceito;
    if (retomada === null) {
      // Só depois de o agregado aceitar: um pedido recusado não cancela nada.
      this.cancelarRetomada(orquestrador, "um novo pedido começou");
    }
    const retirada = pedidoDaFila === null ? null : orquestrador.retirarDaFila(pedidoDaFila.id, "enviado");
    // A mesma do evento `turno_iniciado`: o turno segue com ela até o fim,
    // mesmo que o usuário altere a configuração enquanto ele roda. Num motor
    // de reserva, com os papéis e os modelos dele.
    const configuracaoDoTurno = orquestrador.configuracao.paraMotor(destino.motor);
    // Resolvidas agora, junto com a configuração: mudar o padrão global com o
    // turno rodando também só vale a partir do próximo.
    const instrucoesDoTurno = this.instrucoesPara(configuracaoDoTurno);
    // O comando vai cru: não leva instruções, nem conta como pedido que as levou.
    const { revogarAnteriores } =
      comando === null ? orquestrador.registrarInstrucoesDoPedido(instrucoesDoTurno !== null) : { revogarAnteriores: false };
    // O sinal nasce antes de qualquer espera: um cancelamento que chegue
    // enquanto o turno é gravado já encontra a execução registrada.
    const sinal = execucoes.iniciar(orquestrador.id);
    // A tela vê o pedido sair da fila antes de o turno dele aparecer.
    if (retirada !== null) {
      this.publicar(orquestrador, retirada);
    }
    if (pausaContinuada !== null) {
      this.publicar(orquestrador, {
        tipo: "orquestrador_continuado",
        orquestradorId: orquestrador.id,
        modo: pausaContinuada.modo,
      });
    }
    // A troca de motor aparece antes do turno que ela abre.
    if (destino.troca !== undefined) {
      const { turnoId: turnoDaTroca, de, causa, liberaEm } = destino.troca;
      this.publicar(orquestrador, {
        tipo: "motor_trocado",
        turnoId: turnoDaTroca ?? turnoId,
        de,
        para: destino.motor,
        causa,
        ...(liberaEm === null ? {} : { liberaEm }),
      });
    }
    // A troca de conta do Claude também aparece antes do turno que ela abre.
    if (destino.trocaDeConta !== undefined) {
      const { turnoId: turnoDaTroca, de, para, causa, esgotadaAte } = destino.trocaDeConta;
      this.publicar(orquestrador, {
        tipo: "conta_do_claude_trocada",
        turnoId: turnoDaTroca ?? turnoId,
        de,
        para,
        causa,
        ...(esgotadaAte === null ? {} : { esgotadaAte }),
      });
    }
    this.publicar(orquestrador, inicio);

    try {
      // Só os recebidos agora: os do pedido reenviado já estão guardados, e gravar de novo os esvaziaria.
      for (const [indice, anexo] of anexosNovos.entries()) {
        await anexos.guardar(orquestrador.id, anexo, anexosRecebidos[indice]?.conteudo ?? new Uint8Array());
      }
      await repositorio.salvar(orquestrador);
    } catch (erro) {
      execucoes.encerrar(orquestrador.id);
      this.publicar(orquestrador, orquestrador.falharTurno(turnoId, descreverErro(erro), agora()));
      throw erro;
    }

    const pedido: PedidoEnviado = {
      texto,
      modo,
      anexos: anexosDoTurno,
      itensLigados,
      previasAbertas,
      origem: origemDoPedido,
      comando,
    };
    const execucao = this.executar(
      orquestrador,
      turnoId,
      sinal,
      configuracaoDoTurno,
      {
        instrucoes: instrucoesDoTurno,
        revogarInstrucoesAnteriores: revogarAnteriores,
        subagentesProntos: this.subagentesProntosPara(configuracaoDoTurno),
        itensLigados,
        previasAbertas,
        vinculados: this.vinculadosDe(orquestrador),
        origemDaMensagem: origemDoPedido,
      },
      destino,
      pedido,
    ).finally(() => {
      this.origensDosTurnos.delete(turnoId);
      execucoes.encerrar(orquestrador.id);
    });
    const conclusao = execucao.then(() => undefined);
    // Em segundo plano, depois do fim do turno: não segura a resposta nem o
    // próximo pedido, e o evento do consumo sempre vem depois do de fim.
    const medicao = execucao
      .then((encerrado) => (encerrado === null ? undefined : this.medirConsumo(orquestrador, encerrado)))
      .catch((falha: unknown) =>
        console.warn(`[orquestracao] Não foi possível medir o consumo do turno ${turnoId}:`, descreverErro(falha)),
      );
    // Depois do `encerrar`: o turno que sair da fila registra a própria
    // execução sem que o fim deste a apague. Turno que nem conseguiu ser
    // gravado como encerrado (`null`) pausa a fila.
    const envioDaFila = execucao.then(
      (encerrado) => (encerrado === null ? undefined : this.enviarProximoDaFila(orquestrador.id, turnoId)),
      // A execução falhou por fora do turno (a medição já avisa no log): a fila pausa.
      () => undefined,
    );
    // Também depois do `encerrar`: a reserva e a retomada abrem outro turno, que
    // registra a própria execução. Turno que nem foi gravado como encerrado não é retomado.
    const recuperacao = execucao.then(
      (encerrado) => (encerrado === null ? undefined : this.recuperar(orquestrador.id, encerrado)),
      () => undefined,
    );
    const enviada: MensagemEnviada = { turnoId, conclusao, medicao, envioDaFila, recuperacao };
    this.turnosEmExecucao.set(orquestrador.id, enviada);
    void conclusao.then(() => {
      if (this.turnosEmExecucao.get(orquestrador.id) === enviada) {
        this.turnosEmExecucao.delete(orquestrador.id);
      }
    });
    return enviada;
  }

  /**
   * O destino de um pedido novo: o motor do Orquestrador e, se o limite de uso
   * dele ainda não liberou, o primeiro da reserva que pode atender (a troca é
   * anunciada com o horário em que o principal libera). `preferido` é o motor
   * em que a conversa deste pedido está (a execução de um Plano).
   */
  private async destinoDoPedidoNovo(orquestrador: Orquestrador, preferido?: Motor): Promise<DestinoDoTurno> {
    const instante = this.dependencias.agora();
    const { configuracao } = orquestrador;
    const principal = configuracao.motorDoOrquestrador;
    const motor = orquestrador.motorParaComecar(instante, preferido);
    const ordem = configuracao.motoresEmOrdem;
    const liberaEm = orquestrador.limiteAtivoDoMotor(principal, instante);
    const destino: DestinoDoTurno = {
      motor,
      motoresTentados: ordem.slice(0, ordem.indexOf(motor) + 1),
      ...(motor !== principal && liberaEm !== null
        ? { troca: { de: principal, causa: "limite_de_uso" as const, liberaEm } }
        : {}),
    };
    return motor === "claude-code" ? this.comAContaDoPedidoNovo(orquestrador, destino, instante) : destino;
  }

  /**
   * No Claude Code, escolhe a conta do pedido novo: a principal sempre que está
   * livre (a volta automática, depois de a renovação passar), senão a
   * secundária. Se a conta muda em relação à do último turno do Claude Code, a
   * troca é anunciada (`conta_do_claude_trocada`) e o novo turno recebe o
   * contexto do que a sessão dela não viu. Sem conta conectada, ou se a escolha
   * falhar, o destino segue como está (o login padrão da máquina).
   */
  private async comAContaDoPedidoNovo(
    orquestrador: Orquestrador,
    destino: DestinoDoTurno,
    instante: Date,
  ): Promise<DestinoDoTurno> {
    const { contasDoClaude } = this.dependencias;
    if (contasDoClaude === undefined) {
      return destino;
    }
    try {
      const conta = await contasDoClaude.escolherParaPedidoNovo(instante);
      if (conta === null) {
        return destino;
      }
      const anterior = orquestrador.contaDoUltimoTurnoDoClaude;
      const base: DestinoDoTurno = { ...destino, conta, contasTentadas: [conta.id] };
      if (anterior === null || anterior === conta.id) {
        return base;
      }
      const esgotadaAte = contasDoClaude.esgotadaAte(anterior, instante);
      // Para a secundária, só se a anterior está mesmo esgotada (e não, por exemplo, desconectada).
      if (conta.id === "secundaria" && esgotadaAte === null) {
        return base;
      }
      return {
        ...base,
        trocaDeConta: {
          de: anterior,
          para: conta.id,
          causa: conta.id === "principal" ? "principal_liberada" : "limite_de_uso",
          esgotadaAte,
        },
      };
    } catch (erro) {
      console.warn("[orquestracao] Não foi possível escolher a conta do Claude; segue com o login padrão:", descreverErro(erro));
      return destino;
    }
  }

  /**
   * Começa uma conversa nova no mesmo Orquestrador ("/clear"): arquiva o
   * histórico atual, descarta um Plano pendente e faz o próximo turno abrir
   * outra sessão do Claude Code. Sem conversa para limpar, não faz nada.
   */
  async limparConversa(id: string): Promise<Orquestrador> {
    const { repositorio, publicador, gerarId } = this.dependencias;
    const orquestrador = this.buscar(id);
    if (orquestrador.totalDeTurnos === 0 && !orquestrador.sessaoIniciada) {
      return orquestrador;
    }

    // Recusado antes, com turno em andamento (e aí não há retomada agendada).
    if (orquestrador.turnoEmAndamento === null) {
      // Vai para o histórico que será arquivado, junto do turno que falhou.
      this.cancelarRetomada(orquestrador, "a conversa foi limpa");
    }
    // Sem espera entre limpar e arquivar: nenhum evento pode cair no meio.
    const evento = orquestrador.limparConversa(gerarId());
    const { registrado, gravacao } = repositorio.arquivarConversa(orquestrador, evento);
    publicador.publicar(orquestrador.id, registrado);
    await gravacao;
    return orquestrador;
  }

  /**
   * Aprova o Plano pendente e já abre o turno que o executa, na mesma sessão
   * do motor que o propôs (o Claude Code, ou o de reserva que o assumiu) — é
   * ela que guarda o Plano da resposta anterior.
   *
   * `commitarAoFinal` põe na mensagem o pedido de commit ao final (pela regra por feature), só
   * se a configuração libera commit e o nível tem terminal
   * (`edicao_e_comandos`); senão é ignorado.
   */
  async aprovarPlano(id: string, observacoes = "", commitarAoFinal = false): Promise<MensagemEnviada> {
    const orquestrador = this.buscar(id);
    const { configuracao } = orquestrador;
    const commitLiberado =
      configuracao.permiteCommitEPush("execucao") && configuracao.nivelDePermissao === "edicao_e_comandos";
    const texto = mensagemDeAprovacaoDoPlano(observacoes, commitarAoFinal && commitLiberado);
    // Conferido antes de aprovar: se o pedido de execução fosse recusado
    // depois, o Plano ficaria aprovado sem nada rodando.
    if (texto.length > TAMANHO_MAXIMO_DA_MENSAGEM) {
      throw new ErroDeOrquestracao(
        "dados_invalidos",
        `As observações ficaram longas demais: a mensagem de aprovação deve ter até ${TAMANHO_MAXIMO_DA_MENSAGEM} caracteres.`,
      );
    }

    const motorDoPlano = orquestrador.turnoComPlanoPendente?.motor;
    this.publicar(orquestrador, orquestrador.aprovarPlano());
    // `iniciarTurno` grava o Orquestrador, já com a decisão registrada.
    return this.iniciarTurno(
      orquestrador,
      texto,
      [],
      "execucao",
      null,
      null,
      [],
      [],
      await this.destinoDoPedidoNovo(orquestrador, motorDoPlano),
    );
  }

  /**
   * Dos pedidos de permissão que o modelo fez, só os de integração conectada e
   * ainda não liberada a este Orquestrador viram pedido (pendente).
   */
  private pedidosDePermissaoAceitos(orquestradorId: string, pedidos: readonly PermissaoPedida[]): PedidoDePermissao[] {
    const pediveis = integracoesParaPedir(orquestradorId);
    // Das opções, só as desligadas na configuração configurada (o nível do turno no planejamento é sempre leitura).
    const opcoesPediveis = opcoesParaPedir(this.buscar(orquestradorId).configuracao);
    const aceitos: PedidoDePermissao[] = [];
    const orquestrador = this.buscar(orquestradorId);
    for (const pedido of pedidos) {
      if ("aplicativo" in pedido) {
        // Só com o controle do computador ligado, e nunca o próprio app nem um já liberado.
        const aplicativo = normalizarAplicativo(pedido.aplicativo);
        if (
          orquestrador.configuracao.controleDoComputador &&
          !ehOProprioApp(aplicativo) &&
          !orquestrador.aplicativoLiberado(aplicativo) &&
          !aceitos.some((aceito) => aceito.tipo === "aplicativo" && aceito.aplicativo === aplicativo)
        ) {
          aceitos.push({
            id: this.dependencias.gerarId(),
            tipo: "aplicativo",
            aplicativo,
            motivo: pedido.motivo,
            estado: "pendente",
          });
        }
        continue;
      }
      if ("opcao" in pedido) {
        if (opcoesPediveis.some((candidata) => candidata.id === pedido.opcao)) {
          aceitos.push({
            id: this.dependencias.gerarId(),
            tipo: "opcao",
            opcao: pedido.opcao,
            nomeDaOpcao: NOMES_DAS_OPCOES[pedido.opcao],
            motivo: pedido.motivo,
            estado: "pendente",
          });
        }
        continue;
      }
      const integracao = pediveis.find((candidata) => candidata.id === pedido.integracao);
      if (integracao !== undefined) {
        aceitos.push({
          id: this.dependencias.gerarId(),
          integracao: integracao.id,
          nomeDaIntegracao: integracao.nome,
          motivo: pedido.motivo,
          estado: "pendente",
        });
      }
    }
    return aceitos;
  }

  /**
   * O usuário decide um pedido de permissão do Orquestrador. Permitida: liga a
   * integração a ele (para sempre) e o retoma com uma mensagem curta, como a
   * resposta a uma pergunta; se há turno em andamento, a mensagem entra na fila.
   * Repetir a mesma resolução devolve o pedido sem refazer nada.
   */
  async resolverPermissao(id: string, pedidoId: string, resolucao: "permitida" | "recusada"): Promise<PedidoDePermissao> {
    const orquestrador = this.buscar(id);
    const atual = orquestrador.buscarPedidoDePermissao(pedidoId);
    if (atual !== null && atual.estado === resolucao) {
      return atual;
    }
    if (atual === null) {
      throw new ErroDeOrquestracao("nao_encontrado", "Pedido de permissão não encontrado.");
    }
    if (atual.estado !== "pendente") {
      throw new ErroDeOrquestracao("dados_invalidos", `Este pedido já foi ${atual.estado === "permitida" ? "permitido" : "recusado"}.`);
    }
    if (resolucao === "permitida" && atual.tipo === "aplicativo") {
      if (!orquestrador.configuracao.controleDoComputador || ehOProprioApp(atual.aplicativo)) {
        throw new ErroDeOrquestracao("dados_invalidos", "Não é possível liberar este aplicativo.");
      }
      orquestrador.liberarAplicativo(normalizarAplicativo(atual.aplicativo));
    }
    if (resolucao === "permitida" && (atual.tipo === undefined || atual.tipo === "integracao")) {
      try {
        await liberarIntegracao(atual.integracao as IdDaIntegracao, orquestrador.id);
      } catch (erro) {
        // Por exemplo, a integração foi desconectada depois do pedido.
        throw erro instanceof ErroDeIntegracao ? new ErroDeOrquestracao("dados_invalidos", erro.message) : erro;
      }
    }
    if (resolucao === "permitida" && atual.tipo === "opcao") {
      // Muda a configuração de vez (publica o evento e grava); nunca rebaixa o nível.
      await this.alterarConfiguracao(id, alteracoesParaAtivar(atual.opcao, orquestrador.configuracao));
    }
    // O último pedido do usuário, lido antes de qualquer turno novo.
    const pedidoDoUsuario = (orquestrador.textoDoPedidoDoUsuario(pedidoId) ?? "").replace(/\s+/g, " ").trim();
    const citado = pedidoDoUsuario.length > 300 ? `${pedidoDoUsuario.slice(0, 300)}…` : pedidoDoUsuario;
    const evento = orquestrador.resolverPermissao(pedidoId, resolucao);
    if (evento.tipo !== "permissao_resolvida") {
      throw new ErroDeOrquestracao("dados_invalidos", "Não foi possível resolver o pedido.");
    }
    const { pedido } = evento;
    this.publicar(orquestrador, evento);
    const nome =
      pedido.tipo === "aplicativo"
        ? `Aplicativo "${pedido.aplicativo}"`
        : pedido.tipo === "opcao"
          ? `"${pedido.nomeDaOpcao}"`
          : `Permissão para ${pedido.nomeDaIntegracao}`;
    let texto: string;
    if (resolucao === "recusada") {
      if (pedido.tipo !== "aplicativo" && pedido.tipo !== "opcao") {
        await this.dependencias.repositorio.salvar(orquestrador);
        return pedido;
      }
      texto = `O usuário não ativou ${nome}. Continue sem isso: faça o que der por outro caminho permitido ou explique em uma frase o que não dá para fazer.`;
    } else {
      const ativado = pedido.tipo === "aplicativo" ? `${nome} liberado` : pedido.tipo === "opcao" ? `${nome} ativado` : `${nome} concedida`;
      texto = citado === "" ? `${ativado}; continue.` : `${ativado}. Retome agora o pedido do usuário: "${citado}".`;
    }
    // A continuação automática não zera os aplicativos liberados: só a mensagem do usuário.
    if (orquestrador.turnoEmAndamento !== null) {
      await this.dependencias.repositorio.salvar(orquestrador);
      await this.enfileirarPedidoInterno(id, texto, "execucao", [], [], null, [], true);
    } else {
      // `iniciarTurno` grava o Orquestrador, já com a decisão registrada.
      await this.enviarMensagemInterna(id, texto, [], "execucao", [], [], "continuacao");
    }
    return pedido;
  }

  async descartarPlano(id: string): Promise<void> {
    const orquestrador = this.buscar(id);
    this.publicar(orquestrador, orquestrador.descartarPlano());
    await this.dependencias.repositorio.salvar(orquestrador);
  }

  /**
   * Cancela o turno em andamento ou, sem turno, a retomada automática que
   * estiver agendada (ver ADR-36). Sem nenhum dos dois, `sem_turno_em_andamento`.
   */
  async cancelar(id: string): Promise<void> {
    const { repositorio, execucoes, agora } = this.dependencias;
    const orquestrador = this.buscar(id);
    const turno = orquestrador.turnoEmAndamento;

    // Cancelar durante a pausa (ver ADR-51) tira a pausa. Congelado: o
    // controle descongela antes de encerrar, e o turno é cancelado como sempre;
    // retomada: o turno já terminou pausado, só a pausa sai.
    const saidaDaPausa = orquestrador.limparPausa(true);
    if (saidaDaPausa !== null) {
      this.prioridadesDaFila.delete(id);
      this.publicar(orquestrador, saidaDaPausa);
      if (turno === null) {
        await repositorio.salvar(orquestrador);
        return;
      }
    }

    if (turno === null) {
      if (this.cancelarRetomada(orquestrador, "o usuário cancelou")) {
        await repositorio.salvar(orquestrador);
        return;
      }
      throw new ErroDeOrquestracao(
        "sem_turno_em_andamento",
        `"${orquestrador.nome}" não está trabalhando em nenhum pedido.`,
      );
    }

    if (execucoes.cancelar(id, "usuario")) {
      // O turno é encerrado por `executar`, quando o motor terminar de parar.
      return;
    }

    // Turno marcado como em andamento sem processo por trás: só falta registrar.
    this.publicar(orquestrador, orquestrador.cancelarTurno(turno.id, agora()));
    await repositorio.salvar(orquestrador);
  }

  async remover(id: string): Promise<void> {
    const orquestrador = this.buscar(id);
    if (orquestrador.turnoEmAndamento !== null) {
      throw new ErroDeOrquestracao(
        "turno_em_andamento",
        `Cancele o pedido em andamento de "${orquestrador.nome}" antes de excluí-lo.`,
      );
    }
    // Sem evento: o histórico vai embora junto.
    this.retomadas.get(id)?.desmarcar();
    this.retomadas.delete(id);
    this.tentativas.delete(id);
    await this.dependencias.repositorio.remover(id);
    await this.dependencias.anexos.removerTodos(id);
    // Sem o Orquestrador, os vínculos dele não têm mais outro lado.
    await this.dependencias.vinculos?.removerDoOrquestrador(id);
    this.dependencias
      .aoRemover?.(id)
      .catch((erro: unknown) => console.warn(`[orquestracao] Falha ao encerrar o que era de "${orquestrador.nome}":`, erro));
  }

  /**
   * Ao subir o servidor, nenhum turno pode estar de fato rodando: os
   * processos morreram junto com o servidor anterior. Devolve quantos foram
   * marcados como interrompidos.
   *
   * A fila não anda aqui: um turno interrompido pausa a fila, e os pedidos
   * esperam o usuário mandar enviar.
   */
  async interromperTurnosPendentes(): Promise<number> {
    const { repositorio, agora } = this.dependencias;
    let interrompidos = 0;

    for (const orquestrador of repositorio.listar()) {
      const evento = orquestrador.interromperTurnoEmAndamento(agora());
      if (evento !== null) {
        this.publicar(orquestrador, evento);
        await repositorio.salvar(orquestrador);
        interrompidos += 1;
      }
    }
    return interrompidos;
  }

  /**
   * Ao subir o servidor, depois de `interromperTurnosPendentes`: volta a
   * marcar as retomadas automáticas gravadas antes do reinício (ver ADR-36),
   * com a tentativa e a causa de antes, e registra no log do turno. A que já
   * venceu retoma logo, uma a cada `ATRASO_DA_RETOMADA_APOS_REINICIO_MS`.
   * Com a autorrecuperação desligada, a retomada só sai, com o registro.
   * Devolve quantas foram reagendadas.
   */
  async reagendarRetomadasPendentes(): Promise<number> {
    const { repositorio, preferencias, agora } = this.dependencias;
    let reagendadas = 0;

    for (const orquestrador of repositorio.listar()) {
      const pendente = orquestrador.retomadaPendente;
      if (pendente === null) {
        continue;
      }
      try {
        const { causa, tentativa } = pendente;
        const de = maximoDeTentativas(causa);
        const turno = orquestrador.ultimoTurno;
        if (turno === null || turno.id !== pendente.deTurnoId || turno.emAndamento) {
          // Gravada para um turno que já não é o último: não há o que retomar.
          orquestrador.limparRetomada();
        } else if (!preferencias.atuais().autorrecuperacao) {
          orquestrador.limparRetomada();
          this.publicarRecuperacao(orquestrador, turno.id, "cancelada", {
            causa,
            tentativa,
            de,
            resumo: "retomada cancelada: a autorrecuperação está desligada (o app foi reiniciado durante a espera)",
            retomaEm: null,
          });
        } else {
          const restante = Date.parse(pendente.retomarEm) - agora().getTime();
          const espera = Math.max(restante, ATRASO_DA_RETOMADA_APOS_REINICIO_MS * (reagendadas + 1));
          const retomaEm = new Date(agora().getTime() + espera);
          const retomada: DadosDaRetomadaPendente = { ...pendente, retomarEm: retomaEm.toISOString() };
          orquestrador.agendarRetomada(retomada);
          this.tentativas.set(orquestrador.id, new Map([[causa, tentativa]]));
          this.publicarRecuperacao(orquestrador, turno.id, "aguardando", {
            causa,
            tentativa,
            de,
            resumo: `retomada reagendada após o reinício do app; retoma às ${formatarHora(retomaEm)}`,
            retomaEm: retomada.retomarEm,
          });
          // Depois do reinício, o pedido recomeça a contar os motores tentados: só o do turno que falhou.
          this.marcarRetomada(orquestrador.id, retomada, turno.modo, espera, turno.motor, [turno.motor]);
          reagendadas += 1;
        }
        await repositorio.salvar(orquestrador);
      } catch (falha) {
        console.warn(
          `[orquestracao] Não foi possível reagendar a retomada do orquestrador ${orquestrador.id}:`,
          descreverErro(falha),
        );
      }
    }
    return reagendadas;
  }

  private async executar(
    orquestrador: Orquestrador,
    turnoId: string,
    sinal: AbortSignal,
    configuracaoDoTurno: ConfiguracaoDoOrquestrador,
    instrucoesDoTurno: Pick<
      PedidoDeTurno,
      | "instrucoes"
      | "revogarInstrucoesAnteriores"
      | "subagentesProntos"
      | "itensLigados"
      | "previasAbertas"
      | "vinculados"
      | "origemDaMensagem"
    >,
    destino: DestinoDoTurno,
    pedidoEnviado: PedidoEnviado,
  ): Promise<TurnoEncerrado | null> {
    const { motor, repositorio, anexos, worktrees, pastaDeArtefatos, agora } = this.dependencias;
    const motorDoTurno = destino.motor;
    const turno = orquestrador.turnoEmAndamento;
    const anexosDoTurno = turno?.anexos ?? [];
    const modo = turno?.modo ?? "execucao";
    // Capturada no início: a conversa pode ser limpa (outra sessão) antes de a medição rodar.
    // A do motor do turno: a que o app gerou (Claude Code) ou a que o próprio motor criou.
    // No Claude Code com contas, a sessão é a da conta do turno (a de outra conta não abre aqui).
    const contaDoTurno = motorDoTurno === "claude-code" ? (destino.conta ?? null) : null;
    const sessaoDoMotor = orquestrador.sessaoDoMotor(motorDoTurno, contaDoTurno?.id ?? null);
    const sessaoDoTurno = sessaoDoMotor.id;
    // O que a sessão deste motor (e desta conta) não viu da conversa; o turno que roda agora não conta.
    const contextoDaTroca = orquestrador.contextoDaTroca(motorDoTurno, contaDoTurno?.id ?? null);
    const inicioDoTurno = turno?.iniciadoEm ?? agora();

    // Worktree isolado por turno: se a pasta for repo git com HEAD, o turno
    // roda numa árvore própria; senão, na própria pasta (degradação graciosa).
    const preparo = await worktrees.preparar(orquestrador.id, orquestrador.pastaDeTrabalho.caminho);
    const pastaDoTurno =
      preparo.worktree === null
        ? orquestrador.pastaDeTrabalho
        : PastaDeTrabalho.reconstituir(preparo.cwd);
    if (preparo.worktree !== null) {
      orquestrador.usarWorktree(preparo.worktree.branch, preparo.worktree.caminho);
    } else {
      orquestrador.limparWorktree();
    }
    await repositorio.salvar(orquestrador).catch((falha: unknown) =>
      console.error("[orquestracao] Falha ao gravar o worktree:", falha),
    );

    let resultado: ResultadoDoTurno | null = null;
    let erro: unknown = null;
    // O resumo do diagnóstico, se a vigia encerrou o turno por silêncio.
    const travamento: { resumo: string | null } = { resumo: null };
    const vigia = this.vigiarTurno(
      orquestrador,
      turnoId,
      motorDoTurno,
      sessaoDoTurno,
      pastaDoTurno.caminho,
      (resumo) => {
        travamento.resumo = resumo;
      },
      contaDoTurno?.pastaDeConfiguracao,
    );
    vigia?.ligar();
    if (vigia !== null) {
      this.vigias.set(orquestrador.id, vigia);
    }

    try {
      resultado = await motor.executarTurno(
        {
          orquestradorId: orquestrador.id,
          sessaoId: sessaoDoMotor.id,
          sessaoIniciada: sessaoDoMotor.iniciada,
          motor: motorDoTurno,
          contextoDaTroca,
          blocoDaSessao: motorDoTurno === "claude-code" ? orquestrador.blocoDaSessao : null,
          aoEnviarBloco: (estado) => orquestrador.registrarBlocoDaSessao(estado),
          comando: pedidoEnviado.comando ?? null,
          pastaDeConfiguracaoDoClaude: contaDoTurno?.pastaDeConfiguracao ?? null,
          texto: turno?.texto ?? "",
          configuracao: configuracaoDoTurno,
          modo,
          pastaDeTrabalho: pastaDoTurno,
          anexos: anexosDoTurno.map((dados) => {
            const anexo = Anexo.reconstituir(dados);
            return {
              caminho: anexos.caminhoDe(orquestrador.id, anexo.arquivo),
              nome: anexo.nome,
              categoria: anexo.categoria,
              tipoDeMidia: anexo.tipoDeMidia,
              rotulo: anexo.rotulo,
              tamanhoEmBytes: anexo.tamanhoEmBytes,
              caminhoDoTexto: anexos.caminhoDoTextoDe(orquestrador.id, anexo.arquivo),
              legado: anexo.legado,
            };
          }),
          pastaDosAnexos: anexosDoTurno.length > 0 ? anexos.pastaDe(orquestrador.id) : null,
          // Do Orquestrador, e não do worktree: os artefatos sobrevivem ao turno.
          pastaDeArtefatos: pastaDeArtefatos(orquestrador.id),
          ...instrucoesDoTurno,
          // Só agora, com o worktree preparado: `{{pasta}}` é a mesma pasta que vai ao motor.
          instrucoes: aplicarVariaveis(instrucoesDoTurno.instrucoes, {
            pasta: pastaDoTurno.caminho,
            nome: orquestrador.nome,
          }),
        },
        (evento) => {
          vigia?.registrarLinha();
          this.registrarDoMotor(orquestrador, turnoId, evento);
        },
        sinal,
        () => vigia?.registrarLinha(),
      );
    } catch (falha) {
      erro = falha;
    } finally {
      vigia?.desligar();
      if (vigia !== null && this.vigias.get(orquestrador.id) === vigia) {
        this.vigias.delete(orquestrador.id);
      }
      this.dependencias.diagnosticador?.esquecer(orquestrador.id);
    }
    await this.guardarOQueOMotorInformou(orquestrador, motorDoTurno, resultado, contaDoTurno, destino.contasTentadas ?? []);

    // Auto-cleanup no espírito do CLI: worktree sem alterações é removido;
    // com trabalho, fica e deixa de estar "ativo" até o próximo turno.
    if (preparo.worktree !== null) {
      const removido = await worktrees.concluir(orquestrador.id, orquestrador.pastaDeTrabalho.caminho);
      if (removido) {
        orquestrador.limparWorktree();
      } else {
        orquestrador.liberarWorktree();
      }
    }

    const fimDoTurno = agora();
    const encerrado: TurnoEncerrado = {
      turnoId,
      periodo: {
        sessaoId: sessaoDoTurno,
        // Onde o processo do Claude Code rodou: é por ela que ele organiza as transcrições.
        pastaDeTrabalho: pastaDoTurno.caminho,
        inicio: inicioDoTurno,
        fim: fimDoTurno,
        pastaDeConfiguracao: contaDoTurno?.pastaDeConfiguracao,
      },
      modo,
      motor: motorDoTurno,
      motoresTentados: destino.motoresTentados,
      conta: contaDoTurno,
      contasTentadas: destino.contasTentadas ?? (contaDoTurno === null ? [] : [contaDoTurno.id]),
      pedido: pedidoEnviado,
      falha: null,
    };
    // Abortado pela vigia (ADR-36) é falha, não cancelamento: o turno pode ser retomado.
    const encerradoPorSilencio = sinal.aborted && sinal.reason === ABORTO_POR_SILENCIO;
    // Pausado (ADR-51): sem sucesso, o turno termina pausado, seja pela pausa
    // sem congelamento, pelo processo congelado que morreu ou pelo app que
    // fechou com ele congelado. Com sucesso (concluiu antes de a pausa valer),
    // conclui e a pausa sai. O cancelamento do usuário já tirou a pausa.
    const pausaNoFim = orquestrador.pausa;
    const concluiuNaPausa = pausaNoFim !== null && resultado !== null && resultado.sucesso;

    try {
      if (pausaNoFim !== null && !concluiuNaPausa) {
        this.dependencias.execucoes.descongelar(orquestrador.id);
        const mudouDeModo = orquestrador.encerrarTurnoPausado(turnoId, agora());
        if (mudouDeModo !== null) {
          this.publicar(orquestrador, mudouDeModo);
        }
      } else if (sinal.aborted && !encerradoPorSilencio && !concluiuNaPausa) {
        this.publicar(orquestrador, orquestrador.cancelarTurno(turnoId, agora()));
      } else if (encerradoPorSilencio) {
        const diagnostico = travamento.resumo ?? "sem saída";
        encerrado.falha = {
          causa: "silencio",
          liberaEm: null,
          motivo: `O app encerrou o turno porque o ${nomeCurtoDoMotor(motorDoTurno)} ficou sem dar notícias (${diagnostico}).`,
        };
        this.publicar(orquestrador, orquestrador.falharTurno(turnoId, encerrado.falha.motivo, agora()));
      } else if (resultado !== null && resultado.sucesso && (pedidoEnviado.comando ?? null) !== null) {
        // A saída de um comando de barra é do motor, não do Orquestrador: vai como veio, sem blocos do app nem Plano.
        this.publicar(orquestrador, orquestrador.concluirTurno(turnoId, resultado.resposta, resultado.uso, agora()));
        if (concluiuNaPausa) {
          this.dependencias.execucoes.descongelar(orquestrador.id);
          const saida = orquestrador.limparPausa(false);
          if (saida !== null) {
            this.publicar(orquestrador, saida);
          }
        }
      } else if (resultado !== null && resultado.sucesso) {
        // Só a resposta final do Orquestrador: o texto dos Subagentes nunca
        // chega aqui. Os blocos de pergunta saem do texto e viram perguntas;
        // os inválidos só são descartados (o turno não tem avisos).
        const semPerguntas = separarPerguntasDoApp(resultado.resposta);
        for (const aviso of semPerguntas.avisos) {
          console.warn(`[orquestracao] Turno ${turnoId}: ${aviso}`);
        }
        // O marcador sai sempre da resposta; só vira Plano pendente num turno
        // de execução (no planejamento, o turno já termina em Plano).
        // O bloco das prévias a fechar também sai sempre; não tem aviso, o turno nunca quebra por ele.
        // Os pedidos de permissão também saem sempre; só valem os de integração conectada e ainda não liberada.
        const semPermissoes = separarPermissoesDoApp(semPerguntas.texto);
        for (const aviso of semPermissoes.avisos) {
          console.warn(`[orquestracao] Turno ${turnoId}: ${aviso}`);
        }
        const permissoes = this.pedidosDePermissaoAceitos(orquestrador.id, semPermissoes.pedidos);
        const semPrevias = separarPreviasDoApp(semPermissoes.texto);
        // Os blocos de vínculo também saem sempre; só valem num turno de execução sem Plano pendente.
        const semVinculos = separarBlocosDeVinculo(semPrevias.texto);
        const { resposta, planoProposto } = separarPropostaDePlano(semVinculos.texto);
        const planoPendente = planoProposto && configuracaoDoTurno.propoePlanoEmPedidosGrandes(modo);
        this.publicar(
          orquestrador,
          orquestrador.concluirTurno(
            turnoId,
            resposta,
            resultado.uso,
            agora(),
            planoPendente,
            semPerguntas.perguntas,
            semPrevias.previasParaFechar,
            permissoes,
          ),
        );
        if (concluiuNaPausa) {
          this.dependencias.execucoes.descongelar(orquestrador.id);
          const saida = orquestrador.limparPausa(false);
          if (saida !== null) {
            this.publicar(orquestrador, saida);
          }
        }
        if (modo === "execucao" && !planoPendente) {
          await this.encaminharBlocosDeVinculo(orquestrador, turnoId, semVinculos);
        }
      } else {
        encerrado.falha =
          resultado !== null && !resultado.sucesso
            ? { causa: resultado.causa ?? "outro", liberaEm: resultado.liberaEm ?? null, motivo: resultado.motivo }
            : { causa: "outro", liberaEm: null, motivo: descreverErro(erro) };
        this.publicar(orquestrador, orquestrador.falharTurno(turnoId, encerrado.falha.motivo, agora(), encerrado.falha.causa));
      }
      await repositorio.salvar(orquestrador);
    } catch (falha) {
      console.error(`[orquestracao] Não foi possível encerrar o turno ${turnoId}:`, falha);
      return null;
    }
    return encerrado;
  }

  /**
   * O que o motor informou ao fim do turno, para o agregado guardar: a sessão
   * que ele criou (para retomá-la nos turnos seguintes dele) e o estado do
   * limite de uso dele — o horário em que libera, ou nenhum se respondeu bem.
   */
  private async guardarOQueOMotorInformou(
    orquestrador: Orquestrador,
    motorDoTurno: Motor,
    resultado: ResultadoDoTurno | null,
    conta: ContaEscolhida | null,
    contasTentadas: readonly ContaDoClaude[],
  ): Promise<void> {
    if (resultado === null) {
      return;
    }
    if (resultado.sessaoDoMotor !== undefined) {
      orquestrador.registrarSessaoDoMotor(motorDoTurno, resultado.sessaoDoMotor);
    }
    if (resultado.sucesso) {
      orquestrador.liberarLimiteDoMotor(motorDoTurno);
      if (conta !== null) {
        await this.guardarDaConta(() => this.dependencias.contasDoClaude?.registrarRespostaBoa(conta.id));
      }
    } else if (resultado.causa === "limite_de_uso") {
      if (conta === null || this.dependencias.contasDoClaude === undefined) {
        orquestrador.registrarLimiteDoMotor(motorDoTurno, resultado.liberaEm ?? null);
        return;
      }
      // O limite é da conta: ela fica esgotada até renovar, e o pedido pode seguir pela outra. O Claude Code
      // só fica no limite como motor (e a reserva assume os pedidos novos) quando TODAS as contas estão esgotadas.
      const contas = this.dependencias.contasDoClaude;
      await this.guardarDaConta(() => contas.registrarEsgotada(conta.id, resultado.liberaEm ?? null));
      const instante = this.dependencias.agora();
      let todasEsgotadas: string | null = null;
      try {
        todasEsgotadas = (await contas.alternativaA(conta.id, contasTentadas, instante)) === null
          ? await contas.primeiraLiberacao(instante)
          : null;
      } catch (erro) {
        console.warn("[orquestracao] Não foi possível consultar as contas do Claude:", descreverErro(erro));
      }
      orquestrador.registrarLimiteDoMotor(motorDoTurno, todasEsgotadas);
    }
  }

  /** Guardar o estado de uma conta nunca derruba o fim do turno: uma falha vai só para o log. */
  private async guardarDaConta(guardar: () => Promise<void> | undefined): Promise<void> {
    try {
      await guardar();
    } catch (erro) {
      console.warn("[orquestracao] Não foi possível guardar o estado da conta do Claude:", descreverErro(erro));
    }
  }

  /**
   * A vigia do turno (ver ADR-36), ou `null` sem diagnosticador. Durante o
   * silêncio publica o diagnóstico como sinal de vida; se o turno travar e a
   * autorrecuperação estiver ligada, publica a etapa "encerrado" e aborta a
   * execução com o motivo "silencio". Vale em qualquer motor: o diagnóstico
   * acha o processo dele no registro pela sessão do motor; só no Claude Code
   * também lê as transcrições.
   */
  private vigiarTurno(
    orquestrador: Orquestrador,
    turnoId: string,
    motorDoTurno: Motor,
    sessaoId: string,
    pastaDoTurno: string,
    aoTravar: (resumo: string) => void,
    pastaDeConfiguracao?: string,
  ): VigiaDoTurno | null {
    const { diagnosticador, agendador, preferencias, publicador, execucoes, agora } = this.dependencias;
    if (diagnosticador === undefined) {
      return null;
    }
    return new VigiaDoTurno({
      alvo: { orquestradorId: orquestrador.id, sessaoId, pastaDoTurno, motor: motorDoTurno, pastaDeConfiguracao },
      diagnosticador,
      agendador: agendador ?? agendadorDoRelogio,
      agora,
      podeAgir: () => preferencias.atuais().autorrecuperacao,
      aoDiagnosticar: (diagnostico) =>
        publicador.sinalizar(orquestrador.id, {
          turnoId,
          em: agora().toISOString(),
          tokensPensando: 0,
          diagnostico,
        }),
      aoTravar: (resumo) => {
        aoTravar(resumo);
        const de = maximoDeTentativas("silencio");
        this.publicarRecuperacao(orquestrador, turnoId, "encerrado", {
          causa: "silencio",
          // A tentativa que vem a seguir; se já se esgotaram, a desistência vem depois do fim do turno.
          tentativa: Math.min(this.tentativasFeitas(orquestrador.id, "silencio") + 1, de),
          de,
          resumo,
          retomaEm: null,
        });
        execucoes.cancelar(orquestrador.id, ABORTO_POR_SILENCIO);
      },
    });
  }

  private tentativasFeitas(orquestradorId: string, causa: CausaDaRecuperacao): number {
    return this.tentativas.get(orquestradorId)?.get(causa) ?? 0;
  }

  /**
   * O que fazer com um turno que terminou: se falhou por limite de uso ou
   * sobrecarga e a reserva tem um motor que ainda não foi tentado neste
   * pedido, o pedido passa para ele em vez de esperar; senão, a
   * autorrecuperação de sempre (`decidirRecuperacao`). Nunca rejeita.
   */
  private async recuperar(orquestradorId: string, encerrado: TurnoEncerrado): Promise<void> {
    // Um comando de barra que falhou não é retomado nem reenviado: o usuário manda de novo se quiser.
    if ((encerrado.pedido.comando ?? null) !== null) {
      return;
    }
    if (await this.passarParaAOutraConta(orquestradorId, encerrado)) {
      return;
    }
    if (await this.passarParaOProximoMotor(orquestradorId, encerrado)) {
      return;
    }
    this.decidirRecuperacao(orquestradorId, encerrado);
  }

  /**
   * A troca de conta do Claude: o turno falhou por limite de uso numa conta e
   * há outra conectada, livre e ainda não tentada neste pedido; o mesmo pedido
   * é reenviado por ela (o `conta_do_claude_trocada` sai antes do turno novo),
   * no mesmo motor, com o contexto do que a sessão da outra conta não viu. Vem
   * antes da reserva de motor: trocar de conta custa menos que trocar de motor.
   * Devolve se o pedido passou para a outra conta; se não, nada foi feito.
   */
  private async passarParaAOutraConta(orquestradorId: string, encerrado: TurnoEncerrado): Promise<boolean> {
    const { falha, conta } = encerrado;
    const { contasDoClaude } = this.dependencias;
    if (falha === null || falha.causa !== "limite_de_uso" || conta === null || contasDoClaude === undefined) {
      return false;
    }
    try {
      const orquestrador = this.dependencias.repositorio.buscarPorId(orquestradorId);
      // Excluído, ou o usuário já abriu outro turno: o pedido é dele agora.
      if (orquestrador === null || orquestrador.ultimoTurno?.id !== encerrado.turnoId) {
        return false;
      }
      const outra = await contasDoClaude.alternativaA(conta.id, encerrado.contasTentadas, this.dependencias.agora());
      if (outra === null) {
        return false;
      }
      const { pedido } = encerrado;
      await this.iniciarTurno(
        orquestrador,
        pedido.texto,
        [],
        pedido.modo,
        null,
        null,
        pedido.itensLigados,
        pedido.previasAbertas,
        {
          motor: encerrado.motor,
          motoresTentados: encerrado.motoresTentados,
          conta: outra,
          contasTentadas: [...encerrado.contasTentadas, outra.id],
          trocaDeConta: {
            turnoId: encerrado.turnoId,
            de: conta.id,
            para: outra.id,
            causa: "limite_de_uso",
            esgotadaAte: falha.liberaEm,
          },
          anexosGuardados: pedido.anexos,
          origem: pedido.origem,
        },
      );
      return true;
    } catch (erro) {
      // Sem o novo turno, vale a reserva de motor ou a autorrecuperação.
      console.warn(
        `[orquestracao] Não foi possível passar o pedido do turno ${encerrado.turnoId} para a outra conta do Claude:`,
        descreverErro(erro),
      );
      return false;
    }
  }

  /**
   * A reserva automática: reenvia o mesmo pedido, com o contexto do que o novo
   * motor não viu, ao próximo motor da `ordemDeReserva` que ainda não foi
   * tentado neste pedido (o `motor_trocado` sai antes do turno novo). Vale
   * mesmo com a autorrecuperação desligada: a reserva é uma escolha explícita
   * da configuração do Orquestrador. Devolve se o pedido passou para outro
   * motor; se não, nada foi feito e a autorrecuperação decide.
   */
  private async passarParaOProximoMotor(orquestradorId: string, encerrado: TurnoEncerrado): Promise<boolean> {
    const { falha } = encerrado;
    if (falha === null || (falha.causa !== "limite_de_uso" && falha.causa !== "sobrecarga")) {
      return false;
    }
    try {
      const orquestrador = this.dependencias.repositorio.buscarPorId(orquestradorId);
      // Excluído, ou o usuário já abriu outro turno: o pedido é dele agora.
      if (orquestrador === null || orquestrador.ultimoTurno?.id !== encerrado.turnoId) {
        return false;
      }
      const para = orquestrador.configuracao.proximoMotorDeReserva(encerrado.motoresTentados);
      if (para === null) {
        return false;
      }
      const { pedido } = encerrado;
      await this.iniciarTurno(
        orquestrador,
        pedido.texto,
        [],
        pedido.modo,
        null,
        null,
        pedido.itensLigados,
        pedido.previasAbertas,
        {
          motor: para,
          motoresTentados: [...encerrado.motoresTentados, para],
          troca: {
            turnoId: encerrado.turnoId,
            de: encerrado.motor,
            causa: falha.causa,
            liberaEm: falha.liberaEm,
          },
          anexosGuardados: pedido.anexos,
          origem: pedido.origem,
        },
      );
      return true;
    } catch (erro) {
      // Sem o novo turno, vale o que a autorrecuperação decidir.
      console.warn(
        `[orquestracao] Não foi possível passar o pedido do turno ${encerrado.turnoId} para outro motor:`,
        descreverErro(erro),
      );
      return false;
    }
  }

  /**
   * Terminado o turno (e já fora do `ControleDeExecucoes`), decide a
   * autorrecuperação: um turno concluído zera as tentativas; um que falhou
   * por silêncio, limite de uso, sobrecarga ou rede, com a preferência
   * ligada, ganha uma retomada agendada, ou a desistência se as tentativas
   * da causa se esgotaram. Nunca lança.
   */
  private decidirRecuperacao(orquestradorId: string, encerrado: TurnoEncerrado): void {
    const { repositorio, preferencias, agora } = this.dependencias;
    try {
      const { falha } = encerrado;
      if (falha === null) {
        this.tentativas.delete(orquestradorId);
        return;
      }
      if (!ehRecuperavel(falha.causa) || !preferencias.atuais().autorrecuperacao) {
        return;
      }
      const orquestrador = repositorio.buscarPorId(orquestradorId);
      // Excluído, ou o usuário já abriu outro turno: não há o que retomar.
      if (orquestrador === null || orquestrador.ultimoTurno?.id !== encerrado.turnoId) {
        return;
      }

      const causa = falha.causa;
      const de = maximoDeTentativas(causa);
      const tentativa = this.tentativasFeitas(orquestradorId, causa) + 1;
      if (tentativa > de) {
        this.tentativas.delete(orquestradorId);
        this.publicarRecuperacao(orquestrador, encerrado.turnoId, "desistiu", {
          causa,
          tentativa: de,
          de,
          resumo:
            `O app desistiu de retomar sozinho: ${descreverCausa(causa, encerrado.motor)}. ` +
            `Retomou a mesma sessão ${de} ${de === 1 ? "vez" : "vezes"}, ${descreverEsperas(causa)}, ` +
            `e o turno falhou de novo. Última falha: ${falha.motivo}`,
          retomaEm: null,
        });
        return;
      }

      const contagem = this.tentativas.get(orquestradorId) ?? new Map<CausaDaRecuperacao, number>();
      contagem.set(causa, tentativa);
      this.tentativas.set(orquestradorId, contagem);

      const espera = esperaAntesDaTentativa(causa, tentativa, falha.liberaEm, agora());
      const retomaEm = new Date(agora().getTime() + espera);
      this.publicarRecuperacao(orquestrador, encerrado.turnoId, "aguardando", {
        causa,
        tentativa,
        de,
        resumo: resumoDaEspera(causa, falha.liberaEm, retomaEm, encerrado.motor),
        retomaEm: retomaEm.toISOString(),
      });
      const retomada: DadosDaRetomadaPendente = {
        deTurnoId: encerrado.turnoId,
        causa,
        tentativa,
        retomarEm: retomaEm.toISOString(),
      };
      // Gravada para sobreviver a um reinício durante a espera.
      orquestrador.agendarRetomada(retomada);
      repositorio
        .salvar(orquestrador)
        .catch((erro: unknown) => console.error("[orquestracao] Falha ao gravar a retomada agendada:", erro));
      this.marcarRetomada(orquestradorId, retomada, encerrado.modo, espera, encerrado.motor, encerrado.motoresTentados);
    } catch (falha) {
      console.warn(
        `[orquestracao] Não foi possível decidir a autorrecuperação do turno ${encerrado.turnoId}:`,
        descreverErro(falha),
      );
    }
  }

  /**
   * Chegou a hora: publica "retomando" no turno que falhou e abre outro na
   * mesma sessão, pedindo ao Claude para continuar de onde parou. Nada na
   * pasta de trabalho é tocado. Nunca rejeita.
   */
  private async retomar(orquestradorId: string): Promise<void> {
    const agendada = this.retomadas.get(orquestradorId);
    if (agendada === undefined) {
      return;
    }
    this.retomadas.delete(orquestradorId);
    const { repositorio } = this.dependencias;
    const orquestrador = repositorio.buscarPorId(orquestradorId);
    if (orquestrador === null) {
      return;
    }
    // O turno que abre também a limparia; fica limpa mesmo se ele for recusado.
    orquestrador.limparRetomada();
    const { turnoId, causa, tentativa, de, modo } = agendada;
    try {
      this.publicarRecuperacao(orquestrador, turnoId, "retomando", {
        causa,
        tentativa,
        de,
        resumo: `retomando a mesma sessão (tentativa ${tentativa} de ${de})`,
        retomaEm: null,
      });
      // Na sessão do motor do turno que falhou, com o que o pedido já tentou.
      await this.iniciarTurno(
        orquestrador,
        mensagemDeRetomada(causa, orquestrador.worktree !== null),
        [],
        modo,
        null,
        { deTurnoId: turnoId, tentativa },
        [],
        [],
        this.destinoDaRetomada(orquestrador, agendada),
      );
    } catch (falha) {
      console.warn(
        `[orquestracao] Não foi possível retomar o turno ${turnoId} do orquestrador ${orquestradorId}:`,
        descreverErro(falha),
      );
      this.tentativas.delete(orquestradorId);
      repositorio
        .salvar(orquestrador)
        .catch((erro: unknown) => console.error("[orquestracao] Falha ao gravar a retomada desfeita:", erro));
      try {
        this.publicarRecuperacao(orquestrador, turnoId, "desistiu", {
          causa,
          tentativa,
          de,
          resumo: `O app não conseguiu retomar o turno (${descreverCausa(causa, agendada.motor)}): ${descreverErro(falha)}`,
          retomaEm: null,
        });
      } catch {
        // Sem histórico onde registrar: o aviso acima basta.
      }
    }
  }

  /**
   * A retomada continua a sessão do turno que falhou: no mesmo motor e, no
   * Claude Code, na mesma conta (a sessão não abre em outra).
   */
  private destinoDaRetomada(orquestrador: Orquestrador, agendada: RetomadaAgendada): DestinoDoTurno {
    const destino: DestinoDoTurno = { motor: agendada.motor, motoresTentados: agendada.motoresTentados };
    const contasDoClaude = this.dependencias.contasDoClaude;
    const idDaConta = agendada.motor === "claude-code" ? orquestrador.contaDoTurno(agendada.turnoId) : null;
    if (contasDoClaude === undefined || idDaConta === null) {
      return destino;
    }
    return { ...destino, conta: contasDoClaude.pastaDe(idDaConta), contasTentadas: [idDaConta] };
  }

  /** Marca no relógio a retomada já registrada no agregado. */
  private marcarRetomada(
    orquestradorId: string,
    retomada: DadosDaRetomadaPendente,
    modo: ModoDoTurno,
    espera: number,
    motor: Motor,
    motoresTentados: readonly Motor[],
  ): void {
    const desmarcar = (this.dependencias.agendador ?? agendadorDoRelogio).agendar(espera, () => {
      void this.retomar(orquestradorId);
    });
    this.retomadas.set(orquestradorId, {
      turnoId: retomada.deTurnoId,
      causa: retomada.causa,
      tentativa: retomada.tentativa,
      de: maximoDeTentativas(retomada.causa),
      modo,
      motor,
      motoresTentados,
      desmarcar,
    });
  }

  /**
   * Cancela a retomada agendada do Orquestrador, se houver, e publica
   * "cancelada" com o porquê. As tentativas zeram: o usuário assumiu. Tira a
   * retomada do agregado; gravar fica com quem chama.
   */
  private cancelarRetomada(orquestrador: Orquestrador, porque: string): boolean {
    const agendada = this.retomadas.get(orquestrador.id);
    if (agendada === undefined) {
      return false;
    }
    agendada.desmarcar();
    this.retomadas.delete(orquestrador.id);
    this.tentativas.delete(orquestrador.id);
    orquestrador.limparRetomada();
    this.publicarRecuperacao(orquestrador, agendada.turnoId, "cancelada", {
      causa: agendada.causa,
      tentativa: agendada.tentativa,
      de: agendada.de,
      resumo: `retomada cancelada: ${porque}`,
      retomaEm: null,
    });
    return true;
  }

  private publicarRecuperacao(
    orquestrador: Orquestrador,
    turnoId: string,
    etapa: EtapaDaRecuperacao,
    dados: { causa: CausaDaRecuperacao; tentativa: number; de: number; resumo: string; retomaEm: string | null },
  ): void {
    this.publicar(orquestrador, { tipo: "recuperacao_do_turno", turnoId, etapa, ...dados });
  }

  /**
   * A fila anda sozinha: terminado o turno `turnoId`, envia o primeiro pedido
   * dela se o agregado deixar (ver `proximoDaFilaApos`). Se o usuário já
   * iniciou outro turno, nada sai — e o pedido segue na fila. Nunca rejeita:
   * um erro aqui só vira aviso no log, sem afetar o turno que terminou.
   */
  private async enviarProximoDaFila(orquestradorId: string, turnoId: string): Promise<void> {
    try {
      // Excluído enquanto o turno terminava: nada a enviar.
      const orquestrador = this.dependencias.repositorio.buscarPorId(orquestradorId);
      const prioridade = this.prioridadesDaFila.get(orquestradorId);
      if (prioridade !== undefined && prioridade.turnoId === turnoId) {
        this.prioridadesDaFila.delete(orquestradorId);
        // A mensagem mandada com o Orquestrador congelado (ADR-51) sai mesmo
        // que a fila parasse; não se o usuário cancelou, pausou de novo ou já
        // abriu outro turno, nem se o pedido saiu da fila.
        const ultimo = orquestrador?.ultimoTurno ?? null;
        if (
          orquestrador !== null &&
          orquestrador !== undefined &&
          orquestrador.pausa === null &&
          ultimo?.id === turnoId &&
          ultimo.situacao !== "cancelado" &&
          orquestrador.fila.some((pedido) => pedido.id === prioridade.pedidoId)
        ) {
          await this.enviarDaFila(orquestradorId, prioridade.pedidoId);
          return;
        }
      }
      const proximo = orquestrador?.proximoDaFilaApos(turnoId) ?? null;
      if (proximo === null) {
        return;
      }
      await this.enviarDaFila(orquestradorId, proximo.id);
    } catch (falha) {
      console.warn(
        `[orquestracao] Não foi possível enviar sozinho o próximo pedido da fila do orquestrador ${orquestradorId}:`,
        descreverErro(falha),
      );
    }
  }

  /**
   * Lê quanto o turno gastou e registra o consumo. Nunca afeta o turno: sem
   * medidor, sem transcrição ou com erro na leitura, não há evento.
   */
  private async medirConsumo(orquestrador: Orquestrador, encerrado: TurnoEncerrado): Promise<void> {
    const { medidor, repositorio } = this.dependencias;
    // O medidor lê as transcrições do Claude Code: os outros motores não têm medição.
    if (medidor === undefined || encerrado.motor !== "claude-code") {
      return;
    }
    try {
      const consumo = await medidor.medirTurno(encerrado.periodo);
      // Excluído enquanto a medição rodava: nada a registrar.
      if (consumo === null || repositorio.buscarPorId(orquestrador.id) === null) {
        return;
      }
      // Falha se a conversa foi limpa no meio (o turno já não é desta conversa).
      this.publicar(orquestrador, orquestrador.registrarConsumoDoTurno(encerrado.turnoId, consumo));
    } catch (falha) {
      console.warn(
        `[orquestracao] Não foi possível medir o consumo do turno ${encerrado.turnoId}:`,
        descreverErro(falha),
      );
    }
  }

  /** O esforço que o papel herda da máquina: só o Claude Code o tem; os outros motores, `null`. */
  private async esforcoHerdado(consulta: {
    motor: Motor;
    modelo: ModeloDoMotor;
    pastaDoProjeto: string;
    modeloReal: string | null;
  }): Promise<EsforcoHerdado | null> {
    const { esforcoDaMaquina } = this.dependencias;
    if (esforcoDaMaquina === undefined || consulta.motor !== "claude-code") {
      return null;
    }
    const { modelo, pastaDoProjeto, modeloReal } = consulta;
    try {
      return await esforcoDaMaquina.herdadoPara({ modelo: comoModeloClaude(modelo), pastaDoProjeto, modeloReal });
    } catch (falha) {
      // Só um aviso na tela depende disso: melhor não avisar do que quebrar.
      console.warn(
        `[orquestracao] Não foi possível ler o esforço herdado do Claude Code para "${consulta.modelo}":`,
        descreverErro(falha),
      );
      return null;
    }
  }

  /** O modelo que o Orquestrador usou de fato no último turno medido desta conversa. */
  private ultimoModeloMedido(orquestradorId: string): string | null {
    const eventos = this.dependencias.repositorio.lerEventos(orquestradorId, 0);
    for (let indice = eventos.length - 1; indice >= 0; indice -= 1) {
      const evento = eventos[indice];
      if (evento?.tipo === "consumo_do_turno_medido") {
        return evento.consumo.modeloDoPrincipal;
      }
    }
    return null;
  }

  private registrarDoMotor(orquestrador: Orquestrador, turnoId: string, evento: EventoDoMotor): void {
    if (evento.tipo === "sinal_de_vida") {
      // Não muda o turno nem vai para o histórico: só avisa a tela que o
      // Claude segue raciocinando.
      this.dependencias.publicador.sinalizar(orquestrador.id, {
        turnoId,
        em: this.dependencias.agora().toISOString(),
        tokensPensando: evento.tokensPensando,
      });
      return;
    }

    try {
      this.publicar(orquestrador, orquestrador.registrarDoMotor(turnoId, evento));
    } catch (erro) {
      // Só acontece com eventos que chegam depois de o turno ter sido encerrado.
      console.warn(`[orquestracao] Evento "${evento.tipo}" ignorado:`, descreverErro(erro));
      return;
    }

    if (evento.tipo === "sessao_iniciada") {
      // Gravado já, e não só no fim do turno: se o servidor cair no meio, o
      // próximo turno precisa saber que deve retomar a sessão, não criar outra.
      this.dependencias.repositorio
        .salvar(orquestrador)
        .catch((erro: unknown) => console.error("[orquestracao] Falha ao gravar a sessão:", erro));
    }
  }

  /** Os vinculados do Orquestrador como o prompt os vê; vínculo com quem já não existe fica de fora. */
  private vinculadosDe(orquestrador: Orquestrador): VinculadoNoPrompt[] {
    const { vinculos, repositorio } = this.dependencias;
    return (vinculos?.doOrquestrador(orquestrador.id) ?? []).flatMap((vinculo) => {
      const parceiro = repositorio.buscarPorId(vinculo.parceiroId);
      return parceiro === null
        ? []
        : [{ id: parceiro.id, nome: parceiro.nome, pasta: parceiro.pastaDeTrabalho.caminho, notas: vinculo.notas }];
    });
  }

  /**
   * Entrega as mensagens e grava as notas que o Orquestrador pediu no fim da
   * resposta, e registra no histórico dele um aviso para cada bloco que não
   * valeu. Nunca rejeita: o turno já terminou bem.
   */
  private async encaminharBlocosDeVinculo(
    orquestrador: Orquestrador,
    turnoId: string,
    blocos: ReturnType<typeof separarBlocosDeVinculo>,
  ): Promise<void> {
    const { vinculos } = this.dependencias;
    const avisos = [...blocos.avisos];
    try {
      if (vinculos !== undefined && (blocos.mensagens.length > 0 || blocos.notas.length > 0)) {
        avisos.push(
          ...(await vinculos.processarBlocos(orquestrador.id, blocos, this.origensDosTurnos.get(turnoId) ?? null)),
        );
      } else if (vinculos === undefined && (blocos.mensagens.length > 0 || blocos.notas.length > 0)) {
        avisos.push("Blocos de vínculo ignorados: os vínculos não estão disponíveis.");
      }
    } catch (falha) {
      avisos.push(`Não foi possível processar os blocos de vínculo: ${descreverErro(falha)}`);
    }
    for (const mensagem of avisos) {
      this.publicar(orquestrador, { tipo: "aviso_de_vinculo", mensagem });
    }
  }

  private publicar(orquestrador: Orquestrador, evento: EventoDeOrquestracao): void {
    const registrado = this.dependencias.repositorio.anexarEvento(orquestrador.id, evento);
    this.dependencias.publicador.publicar(orquestrador.id, registrado);
  }

  /**
   * Recusa um nome já usado por outro Orquestrador da mesma pasta, sem
   * diferenciar maiúsculas nem espaços nas pontas (`excetoId` é o que está
   * sendo renomeado). Vale só ao criar e ao renomear: homônimos gravados antes
   * da regra continuam carregando.
   */
  private garantirNomeLivre(nome: string, pasta: string, excetoId: string | null): void {
    const chave = chaveDoNome(nome);
    const repetido = this.dependencias.repositorio
      .listar()
      .some(
        (outro) =>
          outro.id !== excetoId &&
          chaveDoNome(outro.nome) === chave &&
          mesmaPasta(outro.pastaDeTrabalho.caminho, pasta),
      );
    if (repetido) {
      throw new ErroDeOrquestracao("nome_repetido", `Já existe um orquestrador chamado "${nome.trim()}" nesta pasta.`);
    }
  }

  private buscar(id: string): Orquestrador {
    const orquestrador = this.dependencias.repositorio.buscarPorId(id);
    if (orquestrador === null) {
      throw new ErroDeOrquestracao("nao_encontrado", "Orquestrador não encontrado.");
    }
    return orquestrador;
  }
}
