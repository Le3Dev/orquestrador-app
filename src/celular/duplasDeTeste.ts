import path from "node:path";

import { ConfiguracaoDoOrquestrador } from "../orquestracao/ConfiguracaoDoOrquestrador";
import { Orquestrador } from "../orquestracao/Orquestrador";
import { PastaDeTrabalho } from "../orquestracao/PastaDeTrabalho";
import { ConexaoDaPonte, OuvinteDaConexao } from "./ConexaoComAPonte";
import { ErroDoCelular } from "./ErroDoCelular";
import { DisponibilidadeDaPonte, PonteDoCelular } from "./FachadaDaPonte";
import {
  cifrar,
  CorpoDeCriarPareamento,
  CorpoDeEnviarAviso,
  decifrar,
  Envelope,
  gerarParDeChaves,
  lerMensagemDoComputador,
  MensagemDoCelular,
  MensagemDoComputador,
  ParDeChaves,
  RespostaDeConsultarPareamento,
  RespostaDeListarDispositivos,
  VERSAO_DO_PROTOCOLO,
} from "./protocolo";
import { RepositorioDoCelularEmMemoria } from "./RepositorioDoCelular";
import { OrquestracaoDoCelular, ServicoDoCelular } from "./ServicoDoCelular";

/** Só para os testes: a ponte falsa, a conexão em memória, a orquestração em memória e um celular simulado. */

export const URL_DA_PONTE = "https://licencas.exemplo.com";

/** Deixa rodar o que está pendente nas filas de microtarefas. */
export function esvaziarFilas(): Promise<void> {
  return new Promise((resolver) => setImmediate(resolver));
}

/** A ponte em memória: guarda as chamadas e responde o que o teste definir. */
export class PonteFalsa implements PonteDoCelular {
  disponivel: DisponibilidadeDaPonte = "disponivel";
  situacaoDoPareamento: RespostaDeConsultarPareamento = { situacao: "aguardando" };
  dispositivos: RespostaDeListarDispositivos["dispositivos"] | null = null;
  erroAoRevogar: ErroDoCelular | null = null;
  readonly pareamentosCriados: CorpoDeCriarPareamento[] = [];
  readonly confirmados: string[] = [];
  readonly revogados: string[] = [];
  readonly avisos: CorpoDeEnviarAviso[] = [];
  private contador = 0;

  disponibilidade(): DisponibilidadeDaPonte {
    return this.disponivel;
  }

  urlDaPonte(): string | null {
    return this.disponivel === "sem-servico" ? null : URL_DA_PONTE;
  }

  async criarPareamento(corpo: CorpoDeCriarPareamento) {
    this.pareamentosCriados.push(corpo);
    this.contador += 1;
    return { pareamentoId: `par-${this.contador}`, segredo: `segredo-${this.contador}`, expiraEm: "2026-12-23T12:10:00.000Z" };
  }

  async consultarPareamento(_pareamentoId: string) {
    return this.situacaoDoPareamento;
  }

  async confirmarPareamento(pareamentoId: string) {
    this.confirmados.push(pareamentoId);
    return { dispositivoId: "cel-1" };
  }

  async listarDispositivos() {
    if (this.dispositivos === null) throw new ErroDoCelular(503, "servidor-indisponivel", "sem rede");
    return { dispositivos: this.dispositivos };
  }

  async revogarDispositivo(dispositivoId: string) {
    if (this.erroAoRevogar !== null) throw this.erroAoRevogar;
    this.revogados.push(dispositivoId);
  }

  async criarConexao() {
    return { ticket: "ticket-1", expiraEm: "2026-12-23T12:01:00.000Z" };
  }

  urlDaConexao(ticket: string): string {
    return `wss://licencas.exemplo.com/v1/celular/conexao?ticket=${ticket}`;
  }

  async enviarAviso(corpo: CorpoDeEnviarAviso) {
    this.avisos.push(corpo);
    return { enviados: corpo.dispositivoIds?.length ?? 0 };
  }
}

/** A conexão em memória: guarda os frames enviados; o teste entrega os recebidos pelo `ouvinte`. */
export class ConexaoEmMemoria implements ConexaoDaPonte {
  ligada = false;
  conectada = false;
  readonly enviados: string[] = [];

  constructor(readonly ouvinte: OuvinteDaConexao) {}

  ligar(): void {
    this.ligada = true;
    this.conectada = true;
    this.ouvinte.aoMudarSituacao(true);
  }

  desligar(): void {
    this.ligada = false;
    this.conectada = false;
  }

  enviar(texto: string): boolean {
    this.enviados.push(texto);
    return this.conectada;
  }
}

/** A orquestração em memória: Orquestradores de verdade e as ações gravadas. */
export class OrquestracaoEmMemoria implements OrquestracaoDoCelular {
  readonly orquestradores = new Map<string, Orquestrador>();
  readonly acoes: string[] = [];

  listar(): readonly Orquestrador[] {
    return [...this.orquestradores.values()];
  }

  buscar(id: string): Orquestrador | null {
    return this.orquestradores.get(id) ?? null;
  }

  async enviarMensagem(id: string, texto: string): Promise<unknown> {
    this.acoes.push(`enviar:${id}:${texto}`);
    return undefined;
  }

  async aprovarPlano(id: string, observacoes: string): Promise<unknown> {
    this.acoes.push(`aprovar:${id}:${observacoes}`);
    return undefined;
  }

  async descartarPlano(id: string): Promise<void> {
    this.acoes.push(`descartar:${id}`);
  }

  async cancelar(id: string): Promise<void> {
    this.acoes.push(`cancelar:${id}`);
  }
}

export const AGORA = new Date("2026-12-23T12:00:00.000Z");
const uso = { duracaoMs: 1000, tokensDeEntrada: 10, tokensDeSaida: 5, subagentesLancados: 0 };

/** Um Orquestrador com um turno de planejamento concluído (plano pendente no turno `t1`). */
export function orquestradorComPlano(opcoes: { id?: string; avisarNoCelular?: boolean } = {}): Orquestrador {
  const orquestrador = Orquestrador.criar({
    id: opcoes.id ?? "o1",
    nome: "Painel",
    pastaDeTrabalho: PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel"),
    sessaoId: "s1",
    configuracao: ConfiguracaoDoOrquestrador.de({
      modeloDoOrquestrador: "opus",
      modeloDosSubagentes: "sonnet",
      quantidadeDeSubagentes: { modo: "automatica", limite: 3 },
      nivelDePermissao: "leitura",
      ...(opcoes.avisarNoCelular === undefined ? {} : { avisarNoCelular: opcoes.avisarNoCelular }),
    }),
    agora: AGORA,
  });
  orquestrador.iniciarTurno("t1", "refatore o login", AGORA, [], "planejamento");
  orquestrador.concluirTurno("t1", "Plano secreto: trocar a senha do banco.\n\n- passo 1\n- passo 2", uso, AGORA, true);
  return orquestrador;
}

/** O celular do outro lado: cifra o que manda e decifra o que recebe. */
export class CelularSimulado {
  readonly chaves: ParDeChaves = gerarParDeChaves();
  private contador = 0;

  constructor(readonly id = "cel-1") {}

  envelope(mensagem: MensagemDoCelular, chavePublicaDoComputador: string, dispositivoId = this.id): string {
    this.contador += 1;
    const cifrada = cifrar(JSON.stringify(mensagem), chavePublicaDoComputador, this.chaves.chaveSecreta);
    const envelope: Envelope = {
      v: VERSAO_DO_PROTOCOLO,
      id: `env-${this.contador}`,
      dispositivoId,
      sentido: "ao-computador",
      enviadoEm: AGORA.toISOString(),
      ...cifrada,
    };
    return JSON.stringify(envelope);
  }

  ler(frames: readonly string[], chavePublicaDoComputador: string): MensagemDoComputador[] {
    return frames.map((frame) => {
      const envelope = JSON.parse(frame) as Envelope;
      const texto = decifrar(envelope, chavePublicaDoComputador, this.chaves.chaveSecreta);
      const mensagem = texto === null ? null : lerMensagemDoComputador(texto);
      if (mensagem === null) throw new Error("O celular não conseguiu ler a mensagem do computador.");
      return mensagem;
    });
  }
}

export interface Montagem {
  servico: ServicoDoCelular;
  ponte: PonteFalsa;
  orquestracao: OrquestracaoEmMemoria;
  repositorio: RepositorioDoCelularEmMemoria;
  conexoes: ConexaoEmMemoria[];
  agendados: (() => void)[];
  relogio: { agora: Date };
}

/** O serviço montado com as duplas; o agrupamento das mudanças só roda quando o teste chama `agendados`. */
export function montarServico(): Montagem {
  const ponte = new PonteFalsa();
  const orquestracao = new OrquestracaoEmMemoria();
  const repositorio = new RepositorioDoCelularEmMemoria();
  const conexoes: ConexaoEmMemoria[] = [];
  const agendados: (() => void)[] = [];
  const relogio = { agora: AGORA };
  let id = 0;
  const servico = new ServicoDoCelular({
    repositorio,
    ponte,
    criarConexao: (ouvinte) => {
      const conexao = new ConexaoEmMemoria(ouvinte);
      conexoes.push(conexao);
      return conexao;
    },
    orquestracao,
    cotas: () => [{ motor: "claude-code", nome: "5 horas", utilizacao: 0.4, renovaEm: null }],
    gerarSvgDoQr: async (texto) => `<svg data-qr="${texto}"></svg>`,
    nomeDoComputador: "PC-TESTE",
    versaoDoApp: "9.9.9",
    idioma: () => "pt",
    agora: () => relogio.agora,
    gerarId: () => `id-${++id}`,
    agendar: (acao) => {
      agendados.push(acao);
      return () => undefined;
    },
    registrar: () => undefined,
  });
  return { servico, ponte, orquestracao, repositorio, conexoes, agendados, relogio };
}

/** Pareia o celular simulado pelo fluxo completo (QR, leitura e confirmação). */
export async function parear(montagem: Montagem, celular: CelularSimulado): Promise<string> {
  const { pareamentoId } = await montagem.servico.criarPareamento();
  montagem.ponte.situacaoDoPareamento = {
    situacao: "lido",
    celular: { nomeDoAparelho: "iPhone de Ana", plataforma: "ios", chavePublica: celular.chaves.chavePublica },
  };
  await montagem.servico.consultarPareamento(pareamentoId);
  await montagem.servico.confirmarPareamento(pareamentoId);
  const chaves = montagem.repositorio.ler().chaves;
  if (chaves === null) throw new Error("O computador deveria ter gerado o par de chaves.");
  return chaves.chavePublica;
}
