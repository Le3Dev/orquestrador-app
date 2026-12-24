import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EventoDoMotor } from "../../orquestracao/EventoDeOrquestracao";
import { PedidoDeTurno, ResultadoDoTurno } from "../../orquestracao/MotorDeAgentes";
import { PonteParaOServidorMcp } from "../motores/ApoioDosMotores";
import { configuracaoDeTeste, criarPastasDeTeste, PastasDeTeste, pedidoDeTeste } from "../motores/fixtures/pedidoDeTeste";
import { ContextoDePermissao } from "../motores/PoliticaDePermissao";
import { RegistroDeProcessos } from "../sistema/RegistroDeProcessos";
import { ChamadaDeFerramentaAcp } from "./AdaptadorDeEventosAcp";
import { AVISO_SEM_FERRAMENTAS_DO_APP, MotorAcp } from "./MotorAcp";
import { AgenteParaOPerfil, criarPerfilAcpGenerico } from "./PerfilAcpGenerico";
import { verificarAgenteAcp } from "./VerificadorDeAgenteAcp";

const AGENTE_FALSO = path.join(__dirname, "fixtures", "agenteAcpFalso.cjs");

const CONTEXTO: ContextoDePermissao = {
  nivel: "leitura",
  modo: "planejamento",
  pastaDeTrabalho: "/projeto",
  pastaDeArtefatos: "/artefatos",
  pastaDosAnexos: "/anexos",
  permiteCommitEPush: false,
};

const QWEN: AgenteParaOPerfil = {
  id: "qwen-code",
  nome: "Qwen Code",
  comando: "qwen",
  argumentos: ["--acp"],
  comoInstalar: "npm install -g @qwen-code/qwen-code",
  comoEntrar: "qwen",
};

const chamada = (titulo: string, tipo: ChamadaDeFerramentaAcp["tipo"] = "other"): ChamadaDeFerramentaAcp => ({
  id: "1",
  titulo,
  tipo,
  entrada: {},
  caminhos: [],
});

describe("PerfilAcpGenerico", () => {
  const perfil = criarPerfilAcpGenerico(QWEN);

  it("é o motor do agente, com o nome dele, e inicia o comando com os argumentos do cadastro", () => {
    expect(perfil.motor).toBe("qwen-code");
    expect(perfil.nomeDoCli).toBe("Qwen Code");
    expect(perfil.comando()).toEqual({ executavel: "qwen", argumentosIniciais: ["--acp"] });
  });

  it("resolve o executável a cada turno quando recebe uma função", () => {
    let atual = "qwen";
    const dinamico = criarPerfilAcpGenerico(QWEN, { executavel: () => atual });
    atual = "C:\\npm\\qwen.cmd";
    expect(dinamico.comando().executavel).toBe("C:\\npm\\qwen.cmd");
  });

  it("não acrescenta flags de política, de modelo nem de pastas, em nenhum nível", () => {
    expect(perfil.argumentosDoTurno({ contexto: CONTEXTO, modelo: "qwen3-coder" })).toEqual([]);
    expect(perfil.argumentosDoTurno({ contexto: { ...CONTEXTO, nivel: "edicao_e_comandos", modo: "execucao" }, modelo: "padrao" })).toEqual([]);
    expect(perfil.mcpPorArquivo).toBeUndefined();
    expect(perfil.configuracaoPorArquivo).toBeUndefined();
  });

  it("usa o ambiente do usuário como veio", () => {
    const base = { PATH: "/bin", DASHSCOPE_API_KEY: "chave", HOME: "/home/ana" };
    expect(perfil.ambiente(base)).toEqual(base);
    expect(perfil.ambiente(base)).not.toBe(base);
  });

  it("só oferece o MCP do app com o anúncio do agente e guarda o executável no registro de processos", () => {
    expect(perfil.mcpSoComHttpAnunciado).toBe(true);
    expect(perfil.registrarExecutavel).toBe(true);
  });

  it("reconhece 'não logado' pelo erro de autenticação do ACP (-32000)", () => {
    expect(perfil.ehFaltaDeLogin("Authentication required", -32000)).toBe(true);
    expect(perfil.ehFaltaDeLogin("qualquer texto", -32000)).toBe(true);
    expect(perfil.ehFaltaDeLogin("Authentication required", -32603)).toBe(false);
  });

  it("reconhece as ferramentas do app pelo nome, só no tipo `other`", () => {
    expect(perfil.ehFerramentaDoApp(chamada("delegar_subtarefas"))).toBe(true);
    expect(perfil.ehFerramentaDoApp(chamada("mcp__orquestrador__delegar_subtarefas"))).toBe(true);
    expect(perfil.ehFerramentaDoApp(chamada("delegar_subtarefas", "execute"))).toBe(false);
    expect(perfil.ehFerramentaDoApp(chamada("outra_ferramenta"))).toBe(false);
    const comNavegador = criarPerfilAcpGenerico(QWEN, { ferramentasDoApp: ["delegar_subtarefas", "navegador_abrir"] });
    expect(comNavegador.ehFerramentaDoApp(chamada("navegador_abrir"))).toBe(true);
  });

  it("sem as instruções do cadastro, entrar é rodar o próprio comando e instalar é conferir o comando", () => {
    const semInstrucoes = criarPerfilAcpGenerico({ ...QWEN, comoInstalar: null, comoEntrar: null });
    expect(semInstrucoes.comoEntrar).toBe("qwen");
    expect(semInstrucoes.comoInstalar).toContain('"qwen"');
    expect(perfil.comoEntrar).toBe("qwen");
    expect(perfil.comoInstalar).toBe("npm install -g @qwen-code/qwen-code");
  });
});

interface LinhaDoLog {
  tipo: string;
  method?: string;
  params?: Record<string, unknown>;
  argv?: string[];
  chamada?: string;
  resposta?: { outcome?: { outcome?: string; optionId?: string } };
}

describe("PerfilAcpGenerico com o agente ACP falso", () => {
  let pastas: PastasDeTeste;
  let arquivoDeLog: string;
  let ambienteDoAgente: Record<string, string>;
  const AGENTE_FALSO_CADASTRADO: AgenteParaOPerfil = {
    id: "falso-acp",
    nome: "Falso ACP",
    comando: process.execPath,
    argumentos: [AGENTE_FALSO],
    comoInstalar: null,
    comoEntrar: "falso login",
  };

  beforeEach(() => {
    pastas = criarPastasDeTeste();
    arquivoDeLog = path.join(pastas.raiz, "agente.log");
    ambienteDoAgente = {};
  });

  afterEach(() => {
    rmSync(pastas.raiz, { recursive: true, force: true });
  });

  function criarMotor(opcoes: { servidorMcp?: PonteParaOServidorMcp; registro?: RegistroDeProcessos } = {}): MotorAcp {
    const perfil = criarPerfilAcpGenerico(AGENTE_FALSO_CADASTRADO);
    return new MotorAcp({
      // O log e o comportamento do agente falso vão por variáveis, por cima do ambiente do usuário.
      perfil: { ...perfil, ambiente: (base) => ({ ...perfil.ambiente(base), FALSO_LOG: arquivoDeLog, ...ambienteDoAgente }) },
      sondar: async () => false,
      plataforma: "windows",
      ...(opcoes.servidorMcp === undefined ? {} : { servidorMcp: opcoes.servidorMcp }),
      ...(opcoes.registro === undefined ? {} : { registro: opcoes.registro }),
    });
  }

  function lerLog(): LinhaDoLog[] {
    return existsSync(arquivoDeLog)
      ? readFileSync(arquivoDeLog, "utf8")
          .split("\n")
          .filter((linha) => linha.trim() !== "")
          .map((linha) => JSON.parse(linha) as LinhaDoLog)
      : [];
  }

  const recebidos = (metodo: string): LinhaDoLog[] => lerLog().filter((linha) => linha.tipo === "recebido" && linha.method === metodo);

  function textoDoPrompt(): string {
    const parametros = recebidos("session/prompt")[0]?.params as { prompt: Array<{ text?: string }> } | undefined;
    return parametros?.prompt.map((parte) => parte.text ?? "").join("\n") ?? "";
  }

  async function executar(pedido: PedidoDeTurno, motor: MotorAcp): Promise<{ resultado: ResultadoDoTurno; eventos: EventoDoMotor[] }> {
    const eventos: EventoDoMotor[] = [];
    const resultado = await motor.executarTurno(pedido, (evento) => eventos.push(evento), new AbortController().signal);
    return { resultado, eventos };
  }

  const pedidoCom = (texto: string, sobrepor: Partial<PedidoDeTurno> = {}): PedidoDeTurno =>
    pedidoDeTeste(pastas, "falso-acp", { texto, ...sobrepor });

  const servidorMcp = (): PonteParaOServidorMcp => ({
    registrarTurno: vi.fn(() => ({ url: "http://127.0.0.1:9999/mcp", token: "tok-123", encerrar: vi.fn() })),
  });

  it("roda o turno com o comando e os argumentos do cadastro, sem nada a mais", async () => {
    const { resultado } = await executar(pedidoCom("Faça o trabalho."), criarMotor());

    expect(resultado.sucesso).toBe(true);
    expect(lerLog().find((linha) => linha.tipo === "argv")?.argv).toEqual([]);
  });

  it("com o anúncio de MCP por HTTP, leva a delegação no session/new e trata a chamada dela como do app", async () => {
    const configuracao = configuracaoDeTeste({ motorDoOrquestrador: "falso-acp", motorDosSubagentes: "falso-acp", nivelDePermissao: "edicao" });

    const { resultado } = await executar(pedidoCom("[[MCP]]", { configuracao }), criarMotor({ servidorMcp: servidorMcp() }));

    expect(resultado.sucesso).toBe(true);
    expect(recebidos("session/new")[0]?.params).toMatchObject({
      mcpServers: [{ type: "http", name: "orquestrador", url: "http://127.0.0.1:9999/mcp" }],
    });
    expect(textoDoPrompt()).not.toContain(AVISO_SEM_FERRAMENTAS_DO_APP);
    expect(lerLog().find((linha) => linha.tipo === "permissao")?.resposta?.outcome?.optionId).toBe("allow_once");
  });

  it("sem o anúncio, segue sem as ferramentas do app: session/new sem MCP, aviso nas regras e nada passa por ferramenta do app", async () => {
    ambienteDoAgente = { FALSO_SEM_MCP_HTTP: "1" };
    const configuracao = configuracaoDeTeste({ motorDoOrquestrador: "falso-acp", motorDosSubagentes: "falso-acp", nivelDePermissao: "edicao" });

    const { resultado, eventos } = await executar(pedidoCom("[[MCP]]", { configuracao }), criarMotor({ servidorMcp: servidorMcp() }));

    expect(resultado.sucesso).toBe(true);
    expect(recebidos("session/new")[0]?.params).toMatchObject({ mcpServers: [] });
    const prompt = textoDoPrompt();
    expect(prompt).toContain(AVISO_SEM_FERRAMENTAS_DO_APP);
    // O aviso vem logo depois das regras do Orquestrador, antes do pedido.
    expect(prompt.indexOf(AVISO_SEM_FERRAMENTAS_DO_APP)).toBeGreaterThan(prompt.indexOf("</regras-do-orquestrador>"));
    expect(prompt.indexOf(AVISO_SEM_FERRAMENTAS_DO_APP)).toBeLessThan(prompt.lastIndexOf("[[MCP]]"));
    // Sem comandos no nível, uma ferramenta desconhecida é recusada pela política do app.
    expect(lerLog().find((linha) => linha.tipo === "permissao")?.resposta?.outcome?.optionId).toBe("reject_once");
    expect(eventos).toContainEqual(expect.objectContaining({ tipo: "permissao_negada", ferramenta: "delegar_subtarefas" }));
  });

  it("a permissão é sempre da política do app: libera a escrita na pasta e recusa o push sem a opção ligada", async () => {
    const arquivo = path.join(pastas.trabalho, "a.txt");

    await executar(pedidoCom(`[[ESCREVER=${arquivo}]] [[COMANDO=git push]]`), criarMotor());

    const permissoes = lerLog().filter((linha) => linha.tipo === "permissao");
    expect(permissoes.map((linha) => [linha.chamada, linha.resposta?.outcome?.optionId])).toEqual([
      ["Create file", "allow_once"],
      ["Run command", "reject_once"],
    ]);
  });

  it("sem login, diz como entrar com o 'como entrar' do cadastro", async () => {
    ambienteDoAgente = { FALSO_SEM_LOGIN: "1" };

    const { resultado } = await executar(pedidoCom("Oi."), criarMotor());

    expect(resultado.sucesso).toBe(false);
    if (resultado.sucesso) return;
    expect(resultado.motivo).toBe('O Falso ACP não está logado. Rode "falso login" no terminal e tente de novo.');
  });

  it("o limite de uso aciona a reserva, com o nome do agente na mensagem", async () => {
    const { resultado } = await executar(pedidoCom("[[LIMITE]]"), criarMotor());

    expect(resultado.sucesso).toBe(false);
    if (resultado.sucesso) return;
    expect(resultado.causa).toBe("limite_de_uso");
    expect(resultado.motivo).toMatch(/^Limite de uso do Falso ACP atingido/);
  });

  it("guarda o executável do agente no registro de processos", async () => {
    const registro = new RegistroDeProcessos(null);
    const registrar = vi.spyOn(registro, "registrar");

    await executar(pedidoCom("Oi."), criarMotor({ registro }));

    expect(registrar).toHaveBeenCalledWith(expect.objectContaining({ orquestradorId: "orq-1", executavel: "node" }));
  });
});

describe("verificarAgenteAcp com o agente ACP falso", () => {
  const AGENTE: AgenteParaOPerfil = {
    id: "falso-acp",
    nome: "Falso ACP",
    comando: process.execPath,
    argumentos: [AGENTE_FALSO],
    comoInstalar: null,
    comoEntrar: null,
  };

  afterEach(() => {
    delete process.env["FALSO_SEM_LOGIN"];
  });

  it("logado: abre e fecha uma sessão sem prompt e devolve a versão do initialize", async () => {
    expect(await verificarAgenteAcp(process.execPath, AGENTE)).toEqual({ versao: "0.0.1", logado: true, erro: null });
  });

  it("sem login: o erro de autenticação do ACP vira 'não logado'", async () => {
    process.env["FALSO_SEM_LOGIN"] = "1";

    expect(await verificarAgenteAcp(process.execPath, AGENTE)).toEqual({ versao: "0.0.1", logado: false, erro: null });
  });

  it("um comando que não fala ACP: não dá para saber o login, e o erro vem junto", async () => {
    const resultado = await verificarAgenteAcp(process.execPath, { ...AGENTE, argumentos: ["-e", "process.exit(2)"] });

    expect(resultado.logado).toBeNull();
    expect(resultado.erro).not.toBeNull();
  });
});
