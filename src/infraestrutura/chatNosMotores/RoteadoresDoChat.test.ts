import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { HISTORICO_VAZIO } from "../../chat/HistoricoDoChat";
import type { MotorDeChat, PerguntaAoMotorDeChat } from "../../chat/MotorDeChat";
import type { ClassificadorDePergunta } from "../../escuta/ClassificadorDePergunta";
import type { MotorDeMelhoriaDePrompt } from "../../prompts/MotorDeMelhoriaDePrompt";
import {
  comandoCitaArquivoDeAmbiente,
  contextoDePermissaoDoChat,
  contextoDosArgumentosDoChat,
  ehArquivoDeAmbiente,
  PoliticaDoChatNosMotores,
} from "./PoliticaDoChatNosMotores";
import { RoteadorDaMelhoriaDePrompt, RoteadorDoClassificadorDePergunta, RoteadorDoMotorDeChat } from "./RoteadoresDoChat";

const sinal = new AbortController().signal;
const uso = { duracaoMs: 1, tokensDeEntrada: 0, tokensDeSaida: 0, modeloUsado: null };

function pergunta(motor: string): PerguntaAoMotorDeChat {
  return {
    motor,
    sessaoId: "s",
    sessaoIniciada: false,
    sessaoDoMotor: null,
    historico: HISTORICO_VAZIO,
    mensagem: "oi",
    instrucoes: "",
    anexos: [],
    pastaDosAnexos: null,
    pastaDaSessao: "/s",
    pastaDosProjetos: path.resolve("/projetos"),
    pastaDeArtefatos: path.resolve("/artefatos"),
    modelo: "padrao",
    esforco: "medio",
    permitirArtefatosOnline: false,
    alteracoesAutorizadas: false,
  };
}

function motorQueResponde(nome: string): MotorDeChat {
  return { responder: async () => ({ sucesso: true, resposta: nome, uso, autorizacaoPendente: null, avisos: [] }) };
}

describe("roteadores do chat, da melhoria e da escuta", () => {
  it("o chat vai ao motor da pergunta, montado a cada uma; o desconhecido falha sem rejeitar", async () => {
    const motorDe = vi.fn((motor: string) => (motor === "desconhecido" ? null : motorQueResponde(motor)));
    const roteador = new RoteadorDoMotorDeChat({ motorDe });

    expect(await roteador.responder(pergunta("codex"), () => undefined, sinal)).toMatchObject({ sucesso: true, resposta: "codex" });
    expect(await roteador.responder(pergunta("gemini"), () => undefined, sinal)).toMatchObject({ resposta: "gemini" });
    expect(await roteador.responder(pergunta("desconhecido"), () => undefined, sinal)).toEqual({
      sucesso: false,
      motivo: "O agente desconhecido não está cadastrado.",
      uso: null,
    });
    expect(motorDe).toHaveBeenCalledTimes(3);

    const quebrado = new RoteadorDoMotorDeChat({
      motorDe: () => {
        throw new Error("perfil inválido");
      },
    });
    expect(await quebrado.responder(pergunta("x"), () => undefined, sinal)).toMatchObject({
      sucesso: false,
      motivo: "Não foi possível preparar o motor do chat: perfil inválido",
    });
  });

  describe("processo pronto da escuta", () => {
    const { mensagem: _mensagem, anexos: _anexos, pastaDosAnexos: _pastaDosAnexos, ...preparo } = pergunta("codex");

    /** Motor com as operações opcionais, que registra o que recebe. */
    function motorComProcessoPronto(nome: string, registro: string[]): MotorDeChat {
      return {
        ...motorQueResponde(nome),
        preparar: async () => {
          registro.push(`preparar:${nome}`);
        },
        liberar: async () => {
          registro.push(`liberar:${nome}`);
        },
      };
    }

    it("preparar e liberar vão ao motor certo; as perguntas do motor pronto reusam a mesma instância", async () => {
      const registro: string[] = [];
      const motorDe = vi.fn((motor: string) => motorComProcessoPronto(motor, registro));
      const roteador = new RoteadorDoMotorDeChat({ motorDe, instrucoesDoUsuario: () => "<bloco/>" });

      await roteador.preparar(preparo);
      await roteador.responder(pergunta("codex"), () => undefined, sinal);
      expect(motorDe).toHaveBeenCalledTimes(1);

      await roteador.liberar();
      await roteador.liberar();
      expect(registro).toEqual(["preparar:codex", "liberar:codex"]);
    });

    it("preparar em outro motor ou perguntar em outro motor libera o anterior", async () => {
      const registro: string[] = [];
      const roteador = new RoteadorDoMotorDeChat({ motorDe: (motor) => motorComProcessoPronto(motor, registro) });

      await roteador.preparar(preparo);
      await roteador.preparar({ ...preparo, motor: "gemini" });
      await roteador.responder(pergunta("claude-code"), () => undefined, sinal);

      expect(registro).toEqual(["preparar:codex", "liberar:codex", "preparar:gemini", "liberar:gemini"]);
    });

    it("motor sem as operações opcionais: preparar e liberar não fazem nada; motor desconhecido ou falha rejeitam com mensagem", async () => {
      const roteador = new RoteadorDoMotorDeChat({ motorDe: (motor) => (motor === "desconhecido" ? null : motorQueResponde(motor)) });

      await expect(roteador.preparar(preparo)).resolves.toBeUndefined();
      await expect(roteador.liberar()).resolves.toBeUndefined();
      await expect(roteador.preparar({ ...preparo, motor: "desconhecido" })).rejects.toThrow("O agente desconhecido não está cadastrado.");

      const falha = new RoteadorDoMotorDeChat({
        motorDe: () => ({
          ...motorQueResponde("x"),
          preparar: async () => {
            throw new Error("sem rede");
          },
        }),
      });
      await expect(falha.preparar(preparo)).rejects.toThrow("sem rede");
    });
  });

  it("o chat fora do Claude Code recebe <instrucoes-do-usuario> da pasta do projeto; o do Claude Code, não", async () => {
    const recebidas: PerguntaAoMotorDeChat[] = [];
    const motorDe = (): MotorDeChat => ({
      responder: async (enviada) => {
        recebidas.push(enviada);
        return { sucesso: true, resposta: "", uso, autorizacaoPendente: null, avisos: [] };
      },
    });
    const instrucoesDoUsuario = vi.fn((pasta: string | null) => `<instrucoes-do-usuario>${pasta ?? "global"}</instrucoes-do-usuario>`);
    const roteador = new RoteadorDoMotorDeChat({ motorDe, instrucoesDoUsuario });

    await roteador.responder(pergunta("codex"), () => undefined, sinal);
    await roteador.responder({ ...pergunta("gemini"), pastaDoProjeto: "/projetos/app" }, () => undefined, sinal);
    await roteador.responder({ ...pergunta("claude-code"), pastaDoProjeto: "/projetos/app" }, () => undefined, sinal);

    expect(recebidas.map((enviada) => enviada.instrucoesDoUsuario)).toEqual([
      "<instrucoes-do-usuario>global</instrucoes-do-usuario>",
      "<instrucoes-do-usuario>/projetos/app</instrucoes-do-usuario>",
      undefined,
    ]);
    expect(instrucoesDoUsuario).toHaveBeenCalledTimes(2);
  });

  it("a melhoria e a escuta escolhem o motor e o modelo a cada chamada", async () => {
    let escolha = { motor: "codex", modelo: "gpt-5-mini" };
    const usados: string[] = [];
    const melhoria = new RoteadorDaMelhoriaDePrompt({
      escolher: async () => escolha,
      motorDe: (motor, modelo): MotorDeMelhoriaDePrompt => ({
        melhorar: async () => {
          usados.push(`${motor}/${modelo}`);
          return { sucesso: true, texto: motor, uso: { entrada: 0, criacaoDeCache: 0, leituraDeCache: 0, saida: 0 } };
        },
      }),
    });
    expect(await melhoria.melhorar({ texto: "a", instrucoes: "b" }, sinal)).toMatchObject({ sucesso: true, texto: "codex" });
    escolha = { motor: "claude-code", modelo: "sonnet" };
    expect(await melhoria.melhorar({ texto: "a", instrucoes: "b" }, sinal)).toMatchObject({ texto: "claude-code" });
    expect(usados).toEqual(["codex/gpt-5-mini", "claude-code/sonnet"]);

    const escuta = new RoteadorDoClassificadorDePergunta({
      escolher: async () => ({ motor: "sumido", modelo: "padrao" }),
      motorDe: (): ClassificadorDePergunta | null => null,
    });
    expect(await escuta.classificar({ trecho: "x", contexto: null, instrucoes: "y" }, sinal)).toEqual({
      sucesso: false,
      motivo: "O agente sumido não está cadastrado.",
    });

    const semEscolha = new RoteadorDoClassificadorDePergunta({
      escolher: async () => {
        throw new Error("catálogo fora do ar");
      },
      motorDe: () => null,
    });
    expect(await semEscolha.classificar({ trecho: "x", contexto: null, instrucoes: "y" }, sinal)).toEqual({
      sucesso: false,
      motivo: "Não foi possível escolher o motor: catálogo fora do ar",
    });
  });
});

describe("política do chat nos motores", () => {
  const projetos = path.resolve("/projetos");
  const artefatos = path.resolve("/artefatos");

  it("sem autorização: leitura e artefatos passam; a primeira edição ou comando vira o pedido de autorização", () => {
    const contexto = contextoDePermissaoDoChat(pergunta("codex"), artefatos);
    expect(contexto).toMatchObject({ nivel: "leitura", pastaDeTrabalho: projetos, permiteCommitEPush: false });
    const politica = new PoliticaDoChatNosMotores(contexto);

    expect(politica.julgar({ acao: { tipo: "leitura" }, ferramenta: "Read", detalhe: "a.ts" }).permitido).toBe(true);
    expect(politica.julgar({ acao: { tipo: "web" }, ferramenta: "WebFetch", detalhe: "x" }).permitido).toBe(true);
    const artefato = path.join(artefatos, "p.html");
    expect(politica.julgar({ acao: { tipo: "escrita", caminhos: [artefato] }, ferramenta: "Edit", detalhe: artefato }).permitido).toBe(true);
    expect(politica.julgar({ acao: { tipo: "comando", comando: "npm test" }, ferramenta: "Bash", detalhe: "npm test" }).permitido).toBe(false);
    const arquivo = path.join(projetos, "a.ts");
    expect(politica.julgar({ acao: { tipo: "escrita", caminhos: [arquivo] }, ferramenta: "Edit", detalhe: arquivo }).permitido).toBe(false);
    expect(politica.julgar({ acao: { tipo: "mudar_de_modo" }, ferramenta: "Mode", detalhe: "yolo" }).permitido).toBe(false);

    expect(politica.autorizacaoPendente).toEqual({ acao: "rodar_comando", detalhe: "npm test" });
    expect(politica.avisos).toEqual(["Bloqueado pelas permissões do chat: Mode · yolo"]);
  });

  it("com autorização: edita e roda comandos na raiz dos projetos, com commit; push forçado, fora dos projetos e .env viram aviso", () => {
    const contexto = contextoDePermissaoDoChat({ ...pergunta("codex"), alteracoesAutorizadas: true }, artefatos);
    expect(contexto).toMatchObject({ nivel: "edicao_e_comandos", permiteCommitEPush: true });
    const politica = new PoliticaDoChatNosMotores(contexto);

    expect(politica.julgar({ acao: { tipo: "comando", comando: "git commit -m x" }, ferramenta: "Bash", detalhe: "" }).permitido).toBe(true);
    expect(politica.julgar({ acao: { tipo: "comando", comando: "git push --force" }, ferramenta: "Bash", detalhe: "git push --force" }).permitido).toBe(false);
    const fora = path.resolve("/outra/a.ts");
    expect(politica.julgar({ acao: { tipo: "escrita", caminhos: [fora] }, ferramenta: "Edit", detalhe: fora }).permitido).toBe(false);
    const env = path.join(projetos, "app", ".env");
    expect(politica.julgar({ acao: { tipo: "leitura" }, ferramenta: "Read", detalhe: env, caminhos: [env] }).permitido).toBe(false);

    expect(politica.autorizacaoPendente).toBeNull();
    expect(politica.avisos).toHaveLength(3);
  });

  it("os argumentos do CLI vão com o contexto de quem pode tudo", () => {
    const contexto = contextoDePermissaoDoChat(pergunta("copilot"), artefatos);
    expect(contextoDosArgumentosDoChat(contexto)).toMatchObject({ nivel: "edicao_e_comandos", permiteCommitEPush: true, pastaDeTrabalho: projetos });
  });

  it("reconhece os arquivos de ambiente pelo nome e nos comandos", () => {
    expect(ehArquivoDeAmbiente("/app/.env")).toBe(true);
    expect(ehArquivoDeAmbiente("C:\\app\\.env.production")).toBe(true);
    expect(ehArquivoDeAmbiente("/app/env.ts")).toBe(false);
    expect(ehArquivoDeAmbiente("/app/.environment-notes/")).toBe(true);
    expect(comandoCitaArquivoDeAmbiente("cat .env")).toBe(true);
    expect(comandoCitaArquivoDeAmbiente('Get-Content "C:\\app\\.env.local"')).toBe(true);
    expect(comandoCitaArquivoDeAmbiente("node -e \"console.log(process.env.HOME)\"")).toBe(false);
    expect(comandoCitaArquivoDeAmbiente("$env:PATH")).toBe(false);
  });
});
