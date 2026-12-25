import { EventoDeOrquestracao } from "../orquestracao/EventoDeOrquestracao";
import { Orquestrador } from "../orquestracao/Orquestrador";
import { ConexaoDaPonte, OuvinteDaConexao } from "./ConexaoComAPonte";
import { ErroDoCelular, MENSAGEM_SEM_LICENCA, MENSAGEM_SEM_SERVICO } from "./ErroDoCelular";
import { DisponibilidadeDaPonte, PonteDoCelular } from "./FachadaDaPonte";
import { alterarPreferencias, PreferenciasDoCelular } from "./PreferenciasDoCelular";
import { PresencaDoUsuario, presencaInformada, usuarioEstaLonge } from "./PresencaDoUsuario";
import {
  AvisoDoCelular,
  calcularCodigoDeConferencia,
  CATEGORIA_PLANO_PARA_APROVAR,
  cifrar,
  codificarQr,
  CotaNoCelular,
  decifrar,
  Envelope,
  envelopeValido,
  escreverMensagem,
  FrameDeControle,
  gerarParDeChaves,
  IdiomaDoAviso,
  lerFrameDaPonte,
  lerMensagemDoCelular,
  MensagemDoCelular,
  MensagemDoComputador,
  ParDeChaves,
  PlataformaDoCelular,
  RespostaDeConsultarPareamento,
  SituacaoDoPareamento,
  textoDoAviso,
  TipoDeAviso,
  VERSAO_DO_PROTOCOLO,
} from "./protocolo";
import { CelularPareado, DadosDoCelular, RepositorioDoCelular } from "./RepositorioDoCelular";
import {
  erroDoPedido,
  markdownDoTurno,
  resumoDoOrquestrador,
  turnoDoOrquestrador,
  turnosNoCelular,
} from "./TradutorDaOrquestracao";

/** Porta: o que o celular usa da orquestração (a composição liga ao `ServicoDeOrquestracao` e ao repositório). */
export interface OrquestracaoDoCelular {
  listar(): readonly Orquestrador[];
  buscar(id: string): Orquestrador | null;
  enviarMensagem(id: string, texto: string): Promise<unknown>;
  aprovarPlano(id: string, observacoes: string): Promise<unknown>;
  descartarPlano(id: string): Promise<void>;
  cancelar(id: string): Promise<void>;
}

export interface DependenciasDoServicoDoCelular {
  repositorio: RepositorioDoCelular;
  ponte: PonteDoCelular;
  /** Cria a conexão com a ponte; o serviço a liga só com celular pareado, licença e serviço. */
  criarConexao: (ouvinte: OuvinteDaConexao) => ConexaoDaPonte;
  orquestracao: OrquestracaoDoCelular;
  /** As últimas cotas das assinaturas, já no formato do protocolo. */
  cotas: () => readonly CotaNoCelular[];
  /** SVG do QR do texto (pacote `qrcode`). */
  gerarSvgDoQr: (texto: string) => Promise<string>;
  nomeDoComputador: string;
  versaoDoApp: string;
  idioma: () => IdiomaDoAviso;
  agora: () => Date;
  gerarId: () => string;
  /** Agenda uma ação; devolve a função que a cancela. Padrão: `setTimeout`. */
  agendar?: (acao: () => void, ms: number) => () => void;
  /** Quanto as mudanças de um Orquestrador esperam para ir juntas ao celular. Padrão: 1 s. */
  esperaDoAgrupamentoMs?: number;
  registrar?: (texto: string, erro?: unknown) => void;
}

/** Um celular pareado, como a tela do computador o mostra. */
export interface DispositivoNaTela {
  id: string;
  nomeDoAparelho: string;
  plataforma: PlataformaDoCelular;
  criadoEm: string;
  ultimoAcessoEm: string | null;
  conectadoAgora: boolean;
}

/** `GET /api/celular`. */
export interface SituacaoDoCelular {
  disponivel: boolean;
  motivoIndisponivel?: "sem-licenca" | "sem-servico";
  conectado: boolean;
  dispositivos: DispositivoNaTela[];
  preferencias: PreferenciasDoCelular;
}

export interface PareamentoCriado {
  pareamentoId: string;
  qrSvg: string;
  expiraEm: string;
}

export interface SituacaoDoPareamentoNaTela {
  situacao: SituacaoDoPareamento;
  celular?: { nomeDoAparelho: string; plataforma: PlataformaDoCelular };
  codigoDeConferencia?: string;
}

/** Um pareamento em andamento: só em memória (o QR vale 10 minutos). */
interface PareamentoEmAndamento {
  segredo: string;
  expiraEm: string;
  celular: NonNullable<RespostaDeConsultarPareamento["celular"]> | null;
  codigoDeConferencia: string | null;
  dispositivoId: string | null;
}

/** Turnos devolvidos ao abrir a conversa, se o celular não disser quantos. */
export const TURNOS_POR_PADRAO = 20;
const MAXIMO_DE_TURNOS = 100;
const ESPERA_DO_AGRUPAMENTO_MS = 1_000;
/** De quanto em quanto tempo a lista de celulares é conferida na ponte (para ver quem desfez o pareamento). */
const INTERVALO_DA_SINCRONIZACAO_MS = 30_000;
/** O último acesso de cada celular vai ao disco no máximo uma vez por minuto. */
const INTERVALO_DO_ULTIMO_ACESSO_MS = 60_000;

/** Eventos que mudam o que o celular mostra (situação, pendência, subagentes ou turno). */
const EVENTOS_QUE_MUDAM_O_CELULAR: ReadonlySet<EventoDeOrquestracao["tipo"]> = new Set([
  "turno_iniciado",
  "turno_concluido",
  "turno_cancelado",
  "turno_falhou",
  "turno_interrompido",
  "plano_aprovado",
  "plano_descartado",
  "subagente_iniciado",
  "subagente_concluido",
  "orquestrador_pausado",
  "orquestrador_continuado",
  "configuracao_alterada",
  "orquestrador_renomeado",
  "conversa_limpa",
]);

const MENSAGEM_PLANO_MUDOU = "O plano mudou desde o aviso. Abra a conversa e confira o plano atual.";
const MENSAGEM_PERGUNTA_MUDOU = "Esta pergunta não é mais a última da conversa. Abra a conversa e confira.";
const MENSAGEM_ORQUESTRADOR_NAO_ENCONTRADO = "Este Orquestrador não existe mais no computador.";
const MENSAGEM_TURNO_NAO_ENCONTRADO = "Este pedido não existe mais na conversa.";

/** O tipo de aviso que um evento dispara, ou `null`. */
export function tipoDeAvisoDoEvento(evento: EventoDeOrquestracao): TipoDeAviso | null {
  if (evento.tipo === "turno_concluido") {
    if (evento.planoPendente) return "plano-para-aprovar";
    if ((evento.perguntas ?? []).length > 0) return "pergunta";
    return "pedido-concluido";
  }
  return evento.tipo === "turno_falhou" ? "pedido-falhou" : null;
}

/**
 * Serviço de aplicação do controle pelo celular (ver ADR-72): pareamento por QR,
 * celulares pareados, mensagens cifradas de ponta a ponta pela ponte, mudanças
 * enviadas ao celular conectado e avisos (push) quando a pessoa está longe.
 *
 * Os dados duráveis ficam no repositório; o que é só da sessão (pareamentos em
 * andamento, celulares conectados agora, presença, conexão com a ponte e as
 * mudanças à espera de envio) fica em memória.
 */
export class ServicoDoCelular {
  private readonly pareamentos = new Map<string, PareamentoEmAndamento>();
  private readonly conectados = new Set<string>();
  private readonly mudancas = new Map<string, Set<string>>();
  private cancelarAgrupamento: (() => void) | null = null;
  private conexao: ConexaoDaPonte | null = null;
  private presenca: PresencaDoUsuario | null = null;
  private sincronizadoEm = 0;
  private readonly ultimoAcessoGravadoEm = new Map<string, number>();
  private encerrado = false;

  constructor(private readonly dep: DependenciasDoServicoDoCelular) {}

  /** Liga a conexão se já houver celular pareado. */
  iniciar(): void {
    this.ajustarConexao();
  }

  encerrar(): void {
    this.encerrado = true;
    this.cancelarAgrupamento?.();
    this.cancelarAgrupamento = null;
    this.mudancas.clear();
    this.conexao?.desligar();
    this.conexao = null;
    this.conectados.clear();
  }

  // ---------- Tela do computador ----------

  async situacao(): Promise<SituacaoDoCelular> {
    const disponibilidade = this.dep.ponte.disponibilidade();
    if (disponibilidade === "disponivel") await this.sincronizarCelulares();
    this.ajustarConexao();
    const { celulares, preferencias } = this.dados();
    return {
      disponivel: disponibilidade === "disponivel",
      ...(disponibilidade === "disponivel" ? {} : { motivoIndisponivel: disponibilidade }),
      conectado: this.conexao?.conectada ?? false,
      dispositivos: celulares.map((celular) => ({
        id: celular.id,
        nomeDoAparelho: celular.nomeDoAparelho,
        plataforma: celular.plataforma,
        criadoEm: celular.criadoEm,
        ultimoAcessoEm: celular.ultimoAcessoEm,
        conectadoAgora: this.conectados.has(celular.id),
      })),
      preferencias,
    };
  }

  async criarPareamento(): Promise<PareamentoCriado> {
    this.exigirDisponivel();
    const urlDaPonte = this.dep.ponte.urlDaPonte();
    if (urlDaPonte === null) throw new ErroDoCelular(503, "sem-servico", MENSAGEM_SEM_SERVICO);
    const chaves = await this.garantirChaves();
    const { nomeDoComputador } = this.dep;
    const criado = await this.dep.ponte.criarPareamento({ nomeDoComputador });
    const texto = codificarQr({
      v: VERSAO_DO_PROTOCOLO,
      ponte: urlDaPonte,
      pareamentoId: criado.pareamentoId,
      segredo: criado.segredo,
      chavePublicaDoComputador: chaves.chavePublica,
      nomeDoComputador,
    });
    let qrSvg: string;
    try {
      qrSvg = await this.dep.gerarSvgDoQr(texto);
    } catch (erro) {
      this.registrar("[celular] Falha ao gerar o QR do pareamento:", erro);
      throw new ErroDoCelular(500, "qr-indisponivel", "Não foi possível gerar o QR do pareamento. Tente de novo.");
    }
    this.esquecerPareamentosVencidos();
    this.pareamentos.set(criado.pareamentoId, {
      segredo: criado.segredo,
      expiraEm: criado.expiraEm,
      celular: null,
      codigoDeConferencia: null,
      dispositivoId: null,
    });
    return { pareamentoId: criado.pareamentoId, qrSvg, expiraEm: criado.expiraEm };
  }

  /** Consulta a ponte (a tela chama a cada 2 s). Em "lido", devolve o código de conferência. */
  async consultarPareamento(pareamentoId: string): Promise<SituacaoDoPareamentoNaTela> {
    const pareamento = this.pareamentoEmAndamento(pareamentoId);
    if (pareamento.dispositivoId !== null) {
      return { situacao: "confirmado", ...this.celularDoPareamento(pareamento) };
    }
    if (Date.parse(pareamento.expiraEm) <= this.dep.agora().getTime()) {
      this.pareamentos.delete(pareamentoId);
      return { situacao: "expirado" };
    }
    let resposta: RespostaDeConsultarPareamento;
    try {
      resposta = await this.dep.ponte.consultarPareamento(pareamentoId);
    } catch (erro) {
      if (erro instanceof ErroDoCelular && ["pareamento-expirado", "pareamento-nao-encontrado"].includes(erro.motivo)) {
        this.pareamentos.delete(pareamentoId);
        return { situacao: "expirado" };
      }
      throw erro;
    }
    if (resposta.situacao === "expirado") {
      this.pareamentos.delete(pareamentoId);
      return { situacao: "expirado" };
    }
    if (resposta.celular !== undefined) {
      const chaves = this.dados().chaves;
      const codigo =
        chaves === null
          ? null
          : calcularCodigoDeConferencia(chaves.chavePublica, resposta.celular.chavePublica, pareamento.segredo);
      if (codigo === null) {
        throw new ErroDoCelular(502, "chave-do-celular-invalida", "O celular mandou uma chave inválida. Gere um QR novo.");
      }
      pareamento.celular = resposta.celular;
      pareamento.codigoDeConferencia = codigo;
    }
    return {
      situacao: resposta.situacao,
      ...this.celularDoPareamento(pareamento),
      ...(resposta.situacao === "lido" && pareamento.codigoDeConferencia !== null
        ? { codigoDeConferencia: pareamento.codigoDeConferencia }
        : {}),
    };
  }

  /** A pessoa conferiu o código nas duas telas e confirmou no computador. */
  async confirmarPareamento(pareamentoId: string): Promise<{ dispositivoId: string }> {
    const pareamento = this.pareamentoEmAndamento(pareamentoId);
    if (pareamento.dispositivoId !== null) return { dispositivoId: pareamento.dispositivoId };
    const celular = pareamento.celular;
    if (celular === null) {
      throw new ErroDoCelular(409, "pareamento-nao-lido", "O celular ainda não leu o QR. Aponte a câmera para o QR e espere o código aparecer.");
    }
    this.exigirDisponivel();
    const { dispositivoId } = await this.dep.ponte.confirmarPareamento(pareamentoId);
    const dados = this.dados();
    const novo: CelularPareado = Object.freeze({
      id: dispositivoId,
      nomeDoAparelho: celular.nomeDoAparelho,
      plataforma: celular.plataforma,
      chavePublica: celular.chavePublica,
      criadoEm: this.dep.agora().toISOString(),
      ultimoAcessoEm: null,
    });
    await this.salvar({ ...dados, celulares: [...dados.celulares.filter((c) => c.id !== dispositivoId), novo] });
    pareamento.dispositivoId = dispositivoId;
    this.ajustarConexao();
    return { dispositivoId };
  }

  /** Desfaz o pareamento: revoga na ponte e esquece o celular. Sem licença ou serviço, só esquece. */
  async removerDispositivo(dispositivoId: string): Promise<void> {
    const dados = this.dados();
    if (!dados.celulares.some((c) => c.id === dispositivoId)) {
      throw new ErroDoCelular(404, "dispositivo-nao-encontrado", "Este celular não está pareado com o computador.");
    }
    if (this.dep.ponte.disponibilidade() === "disponivel") {
      try {
        await this.dep.ponte.revogarDispositivo(dispositivoId);
      } catch (erro) {
        const jaSaiu =
          erro instanceof ErroDoCelular &&
          (erro.status === 404 || erro.motivo === "dispositivo-nao-encontrado" || erro.motivo === "dispositivo-revogado");
        if (!jaSaiu) throw erro;
      }
    }
    await this.esquecerCelular(dispositivoId);
  }

  preferencias(): PreferenciasDoCelular {
    return this.dados().preferencias;
  }

  async alterarPreferencias(alteracoes: unknown): Promise<PreferenciasDoCelular> {
    const dados = this.dados();
    const preferencias = alterarPreferencias(dados.preferencias, alteracoes);
    await this.salvar({ ...dados, preferencias });
    return preferencias;
  }

  /** O Electron informa o foco e o tempo ocioso (a cada 30 s e quando o foco muda). */
  registrarPresenca(corpo: unknown): void {
    this.presenca = presencaInformada(corpo, this.dep.agora());
    // Também pega a licença ativada (ou removida) com o app aberto, sem laço próprio.
    this.ajustarConexao();
  }

  /** Se a pessoa está longe do computador agora (sem foco, parada ou sem informe recente). */
  usuarioLonge(): boolean {
    return usuarioEstaLonge(this.presenca, this.dep.agora(), this.dados().preferencias.longeAposMinutos);
  }

  // ---------- Eventos da orquestração ----------

  /** Recebe cada evento do histórico dos Orquestradores: dispara o aviso e junta as mudanças para o celular. */
  async aoEventoDaOrquestracao(orquestradorId: string, evento: EventoDeOrquestracao): Promise<void> {
    if (this.encerrado) return;
    try {
      if (EVENTOS_QUE_MUDAM_O_CELULAR.has(evento.tipo) && this.conectados.size > 0) {
        this.marcarMudanca(orquestradorId, "turnoId" in evento ? evento.turnoId : null);
      }
      const tipo = tipoDeAvisoDoEvento(evento);
      if (tipo !== null) await this.avisar(orquestradorId, tipo, "turnoId" in evento ? evento.turnoId : null);
    } catch (erro) {
      this.registrar("[celular] Falha ao tratar um evento da orquestração:", erro);
    }
  }

  private async avisar(orquestradorId: string, tipo: TipoDeAviso, turnoId: string | null): Promise<void> {
    const orquestrador = this.dep.orquestracao.buscar(orquestradorId);
    if (orquestrador === null || !orquestrador.configuracao.avisarNoCelular) return;
    const { celulares, preferencias } = this.dados();
    if (celulares.length === 0 || this.dep.ponte.disponibilidade() !== "disponivel") return;
    if (!preferencias.avisarSempre && !this.usuarioLonge()) return;
    // Só ids e o nome do Orquestrador: o aviso passa em claro pelo serviço de push, nunca leva conteúdo.
    const aviso: AvisoDoCelular = {
      tipo,
      orquestradorId,
      nomeDoOrquestrador: orquestrador.nome,
      ...(turnoId === null ? {} : { turnoId }),
    };
    const { titulo, corpo } = textoDoAviso(aviso, this.dep.idioma());
    const comAcoes = tipo === "plano-para-aprovar" && preferencias.acoesRapidas;
    try {
      await this.dep.ponte.enviarAviso({
        dispositivoIds: celulares.map((c) => c.id),
        titulo,
        corpo,
        dados: aviso,
        ...(comAcoes ? { categoria: CATEGORIA_PLANO_PARA_APROVAR } : {}),
      });
    } catch (erro) {
      this.registrar("[celular] Não foi possível enviar o aviso ao celular:", erro);
    }
  }

  private marcarMudanca(orquestradorId: string, turnoId: string | null): void {
    const turnos = this.mudancas.get(orquestradorId) ?? new Set<string>();
    if (turnoId !== null) turnos.add(turnoId);
    this.mudancas.set(orquestradorId, turnos);
    if (this.cancelarAgrupamento !== null) return;
    this.cancelarAgrupamento = this.agendar(() => {
      this.cancelarAgrupamento = null;
      this.enviarMudancas();
    }, this.dep.esperaDoAgrupamentoMs ?? ESPERA_DO_AGRUPAMENTO_MS);
  }

  /** Manda as mudanças juntadas: `orquestrador-mudou` e um `turno-atualizado` por turno, a cada celular conectado. */
  enviarMudancas(): void {
    const mudancas = [...this.mudancas];
    this.mudancas.clear();
    const destinos = this.dados().celulares.filter((c) => this.conectados.has(c.id));
    if (destinos.length === 0) return;
    for (const [orquestradorId, turnoIds] of mudancas) {
      const orquestrador = this.dep.orquestracao.buscar(orquestradorId);
      if (orquestrador === null) continue;
      const mensagens: MensagemDoComputador[] = [{ tipo: "orquestrador-mudou", resumo: resumoDoOrquestrador(orquestrador) }];
      for (const turnoId of turnoIds) {
        const turno = turnoDoOrquestrador(orquestrador, turnoId);
        if (turno !== null) mensagens.push({ tipo: "turno-atualizado", orquestradorId, turno });
      }
      for (const celular of destinos) {
        for (const mensagem of mensagens) this.enviarAoCelular(celular, mensagem);
      }
    }
  }

  // ---------- Conexão com a ponte ----------

  /** Conecta só com pelo menos um celular pareado, licença e serviço; senão, desliga. */
  private ajustarConexao(): void {
    if (this.encerrado) return;
    const deveConectar =
      this.dados().celulares.length > 0 && this.dados().chaves !== null && this.dep.ponte.disponibilidade() === "disponivel";
    if (deveConectar && this.conexao === null) {
      this.conexao = this.dep.criarConexao({
        aoReceber: (texto) => this.aoReceber(texto),
        aoMudarSituacao: (conectada) => {
          if (!conectada) this.conectados.clear();
        },
      });
      this.conexao.ligar();
    } else if (!deveConectar && this.conexao !== null) {
      this.conexao.desligar();
      this.conexao = null;
      this.conectados.clear();
    }
  }

  /** Um frame chegou da ponte. Público para os testes simularem a ponte. */
  aoReceber(texto: string): void {
    const frame = lerFrameDaPonte(texto);
    if (frame === null) {
      this.registrar("[celular] Frame inválido recebido da ponte; ignorado.");
      return;
    }
    if ("tipo" in frame) {
      void this.aoControle(frame);
      return;
    }
    void this.aoEnvelope(frame);
  }

  private async aoControle(frame: FrameDeControle): Promise<void> {
    const id = frame.dispositivoId;
    if (id === undefined) return;
    try {
      if (frame.evento === "celular-conectado" && this.celular(id) !== null) this.conectados.add(id);
      else if (frame.evento === "celular-desconectado") this.conectados.delete(id);
      else if (frame.evento === "dispositivo-revogado" && this.celular(id) !== null) await this.esquecerCelular(id);
    } catch (erro) {
      this.registrar("[celular] Falha ao tratar um aviso da ponte:", erro);
    }
  }

  private async aoEnvelope(envelope: Envelope): Promise<void> {
    if (envelope.sentido !== "ao-computador") return;
    const celular = this.celular(envelope.dispositivoId);
    const chaves = this.dados().chaves;
    if (celular === null || chaves === null) {
      this.registrar("[celular] Mensagem de um celular desconhecido recusada.");
      return;
    }
    const texto = decifrar(envelope, celular.chavePublica, chaves.chaveSecreta);
    const mensagem = texto === null ? null : lerMensagemDoCelular(texto);
    if (mensagem === null) {
      this.registrar("[celular] Mensagem do celular que não decifra ou está malformada; ignorada.");
      return;
    }
    this.conectados.add(celular.id);
    void this.registrarAcesso(celular.id);
    await this.atender(celular, mensagem);
  }

  /** Atende um pedido do celular; sempre responde com o mesmo `pedidoId`. */
  async atender(celular: CelularPareado, mensagem: MensagemDoCelular): Promise<void> {
    const { pedidoId } = mensagem;
    const responder = (m: MensagemDoComputador): void => this.enviarAoCelular(celular, m);
    const falhar = (codigo: string, texto: string): void =>
      responder({ tipo: "resultado", pedidoId, ok: false, erro: { codigo, mensagem: texto } });
    try {
      if (mensagem.tipo === "ola") {
        responder({ tipo: "ola", nomeDoComputador: this.dep.nomeDoComputador, versaoDoApp: this.dep.versaoDoApp });
        return;
      }
      if (mensagem.tipo === "listar-orquestradores") {
        responder({
          tipo: "orquestradores",
          pedidoId,
          lista: this.dep.orquestracao.listar().map(resumoDoOrquestrador),
          cotas: [...this.dep.cotas()],
          atualizadoEm: this.dep.agora().toISOString(),
        });
        return;
      }
      const orquestrador = this.dep.orquestracao.buscar(mensagem.orquestradorId);
      if (orquestrador === null) {
        falhar("orquestrador-nao-encontrado", MENSAGEM_ORQUESTRADOR_NAO_ENCONTRADO);
        return;
      }
      const ok = (): void => responder({ tipo: "resultado", pedidoId, ok: true });
      switch (mensagem.tipo) {
        case "abrir-conversa": {
          const limite = Math.min(MAXIMO_DE_TURNOS, mensagem.limite ?? TURNOS_POR_PADRAO);
          responder({
            tipo: "conversa",
            pedidoId,
            orquestradorId: orquestrador.id,
            turnos: turnosNoCelular(orquestrador, limite),
          });
          return;
        }
        case "ver-sintese-completa":
        case "ver-plano-completo": {
          const qual = mensagem.tipo === "ver-plano-completo" ? "plano" : "sintese";
          const markdown = markdownDoTurno(orquestrador, mensagem.turnoId, qual);
          if (markdown === null) {
            falhar("turno-nao-encontrado", MENSAGEM_TURNO_NAO_ENCONTRADO);
            return;
          }
          const base = { pedidoId, orquestradorId: orquestrador.id, turnoId: mensagem.turnoId, markdown };
          responder(qual === "plano" ? { tipo: "plano-completo", ...base } : { tipo: "sintese-completa", ...base });
          return;
        }
        case "enviar-pedido":
          await this.dep.orquestracao.enviarMensagem(orquestrador.id, mensagem.texto);
          ok();
          return;
        case "aprovar-plano":
        case "descartar-plano": {
          // Aviso atrasado: só decide o plano que o celular viu, nunca um plano mais novo.
          if (orquestrador.turnoComPlanoPendente?.id !== mensagem.turnoId) {
            falhar("plano-mudou", MENSAGEM_PLANO_MUDOU);
            return;
          }
          if (mensagem.tipo === "aprovar-plano") {
            await this.dep.orquestracao.aprovarPlano(orquestrador.id, mensagem.observacoes ?? "");
          } else {
            await this.dep.orquestracao.descartarPlano(orquestrador.id);
          }
          ok();
          return;
        }
        case "responder-pergunta":
          if (orquestrador.ultimoTurno?.id !== mensagem.turnoId) {
            falhar("pergunta-mudou", MENSAGEM_PERGUNTA_MUDOU);
            return;
          }
          await this.dep.orquestracao.enviarMensagem(orquestrador.id, mensagem.resposta);
          ok();
          return;
        case "cancelar":
          await this.dep.orquestracao.cancelar(orquestrador.id);
          ok();
          return;
      }
    } catch (erro) {
      const { codigo, mensagem: texto } = erroDoPedido(erro);
      if (codigo === "erro-interno") this.registrar("[celular] Erro ao atender um pedido do celular:", erro);
      falhar(codigo, texto);
    }
  }

  /** Cifra para o celular e manda pela ponte. Resposta grande demais vira um `resultado` com erro. */
  private enviarAoCelular(celular: CelularPareado, mensagem: MensagemDoComputador): void {
    const chaves = this.dados().chaves;
    if (chaves === null || this.conexao === null) return;
    try {
      let envelope = this.envelopar(celular, mensagem, chaves);
      if (!envelopeValido(envelope) && "pedidoId" in mensagem && mensagem.pedidoId !== undefined) {
        envelope = this.envelopar(
          celular,
          {
            tipo: "resultado",
            pedidoId: mensagem.pedidoId,
            ok: false,
            erro: { codigo: "resposta-grande-demais", mensagem: "A resposta é grande demais para o celular. Veja no computador." },
          },
          chaves,
        );
      }
      if (!envelopeValido(envelope)) return;
      this.conexao.enviar(JSON.stringify(envelope));
    } catch (erro) {
      this.registrar("[celular] Falha ao cifrar a mensagem para o celular:", erro);
    }
  }

  private envelopar(celular: CelularPareado, mensagem: MensagemDoComputador, chaves: ParDeChaves): Envelope {
    const cifrada = cifrar(escreverMensagem(mensagem), celular.chavePublica, chaves.chaveSecreta);
    return {
      v: VERSAO_DO_PROTOCOLO,
      id: this.dep.gerarId(),
      dispositivoId: celular.id,
      sentido: "ao-celular",
      enviadoEm: this.dep.agora().toISOString(),
      ...cifrada,
    };
  }

  // ---------- Apoio ----------

  private dados(): DadosDoCelular {
    return this.dep.repositorio.ler();
  }

  private async salvar(dados: DadosDoCelular): Promise<void> {
    try {
      await this.dep.repositorio.salvar(dados);
    } catch (erro) {
      this.registrar("[celular] Falha ao gravar celular.json:", erro);
      throw new ErroDoCelular(500, "falha-ao-gravar", "Não foi possível gravar os dados do celular no computador.");
    }
  }

  private celular(id: string): CelularPareado | null {
    return this.dados().celulares.find((c) => c.id === id) ?? null;
  }

  private async garantirChaves(): Promise<ParDeChaves> {
    const dados = this.dados();
    if (dados.chaves !== null) return dados.chaves;
    const chaves = gerarParDeChaves();
    await this.salvar({ ...dados, chaves });
    return chaves;
  }

  private exigirDisponivel(): void {
    const disponibilidade: DisponibilidadeDaPonte = this.dep.ponte.disponibilidade();
    if (disponibilidade === "sem-servico") throw new ErroDoCelular(503, "sem-servico", MENSAGEM_SEM_SERVICO);
    if (disponibilidade === "sem-licenca") throw new ErroDoCelular(401, "sem-licenca", MENSAGEM_SEM_LICENCA);
  }

  private pareamentoEmAndamento(pareamentoId: string): PareamentoEmAndamento {
    const pareamento = this.pareamentos.get(pareamentoId);
    if (pareamento === undefined) {
      throw new ErroDoCelular(404, "pareamento-nao-encontrado", "Este pareamento não existe mais. Gere um QR novo.");
    }
    return pareamento;
  }

  private celularDoPareamento(pareamento: PareamentoEmAndamento): Pick<SituacaoDoPareamentoNaTela, "celular"> {
    return pareamento.celular === null
      ? {}
      : { celular: { nomeDoAparelho: pareamento.celular.nomeDoAparelho, plataforma: pareamento.celular.plataforma } };
  }

  private esquecerPareamentosVencidos(): void {
    const agora = this.dep.agora().getTime();
    for (const [id, pareamento] of this.pareamentos) {
      if (Date.parse(pareamento.expiraEm) <= agora) this.pareamentos.delete(id);
    }
  }

  private async esquecerCelular(dispositivoId: string): Promise<void> {
    const dados = this.dados();
    await this.salvar({ ...dados, celulares: dados.celulares.filter((c) => c.id !== dispositivoId) });
    this.conectados.delete(dispositivoId);
    this.ultimoAcessoGravadoEm.delete(dispositivoId);
    this.ajustarConexao();
  }

  /** Confere na ponte quem continua pareado (o celular pode ter desfeito sozinho) e o último acesso. Sem rede, segue com o local. */
  private async sincronizarCelulares(): Promise<void> {
    const agora = this.dep.agora().getTime();
    if (this.dados().celulares.length === 0 || agora - this.sincronizadoEm < INTERVALO_DA_SINCRONIZACAO_MS) return;
    this.sincronizadoEm = agora;
    try {
      const { dispositivos } = await this.dep.ponte.listarDispositivos();
      const naPonte = new Map(dispositivos.map((d) => [d.id, d]));
      const dados = this.dados();
      const celulares = dados.celulares
        .filter((c) => naPonte.has(c.id))
        .map((c) => {
          const remoto = naPonte.get(c.id)?.ultimoAcessoEm ?? null;
          const ultimo = remoto !== null && (c.ultimoAcessoEm === null || remoto > c.ultimoAcessoEm) ? remoto : c.ultimoAcessoEm;
          return ultimo === c.ultimoAcessoEm ? c : Object.freeze({ ...c, ultimoAcessoEm: ultimo });
        });
      const mudou = celulares.length !== dados.celulares.length || celulares.some((c, i) => c !== dados.celulares[i]);
      if (mudou) {
        await this.salvar({ ...dados, celulares });
        for (const id of this.conectados) if (!naPonte.has(id)) this.conectados.delete(id);
      }
    } catch (erro) {
      this.registrar("[celular] Não foi possível conferir os celulares na ponte:", erro);
    }
  }

  private async registrarAcesso(dispositivoId: string): Promise<void> {
    const agora = this.dep.agora();
    if (agora.getTime() - (this.ultimoAcessoGravadoEm.get(dispositivoId) ?? 0) < INTERVALO_DO_ULTIMO_ACESSO_MS) return;
    this.ultimoAcessoGravadoEm.set(dispositivoId, agora.getTime());
    const dados = this.dados();
    try {
      await this.dep.repositorio.salvar({
        ...dados,
        celulares: dados.celulares.map((c) => (c.id === dispositivoId ? Object.freeze({ ...c, ultimoAcessoEm: agora.toISOString() }) : c)),
      });
    } catch (erro) {
      this.registrar("[celular] Falha ao gravar o último acesso do celular:", erro);
    }
  }

  private agendar(acao: () => void, ms: number): () => void {
    if (this.dep.agendar !== undefined) return this.dep.agendar(acao, ms);
    const temporizador = setTimeout(acao, ms);
    temporizador.unref?.();
    return () => clearTimeout(temporizador);
  }

  private registrar(texto: string, erro?: unknown): void {
    (this.dep.registrar ?? ((t: string, e?: unknown) => (e === undefined ? console.warn(t) : console.warn(t, e))))(texto, erro);
  }
}
