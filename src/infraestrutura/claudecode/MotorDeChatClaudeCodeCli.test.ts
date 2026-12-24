import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { HISTORICO_VAZIO } from "../../chat/HistoricoDoChat";
import type { EventoDoMotorDeChat, PerguntaAoMotorDeChat } from "../../chat/MotorDeChat";
import { ExecucaoDoClaudeCode, FachadaClaudeCodeCli, SaidaDoClaudeCode } from "./FachadaClaudeCodeCli";
import { MotorDeChatClaudeCodeCli } from "./MotorDeChatClaudeCodeCli";

const pastaDoTeste = mkdtempSync(path.join(tmpdir(), "motor-de-chat-"));
afterAll(() => rmSync(pastaDoTeste, { recursive: true, force: true }));

type Roteiro = (
  execucao: ExecucaoDoClaudeCode,
  aoReceberMensagem: (mensagem: unknown) => void,
  sinal: AbortSignal,
) => Promise<SaidaDoClaudeCode>;

/** Fachada sem processo: entrega as mensagens do roteiro e guarda o que recebeu. */
class FachadaFalsa extends FachadaClaudeCodeCli {
  execucao: ExecucaoDoClaudeCode | null = null;
  instrucoesGravadas = "";
  configuracoesGravadas = "";

  constructor(private readonly roteiro: Roteiro) {
    super("claude-falso");
  }

  override executar(
    execucao: ExecucaoDoClaudeCode,
    aoReceberMensagem: (mensagem: unknown) => void,
    sinal: AbortSignal,
  ): Promise<SaidaDoClaudeCode> {
    this.execucao = execucao;
    this.instrucoesGravadas = readFileSync(argumentoDe(execucao, "--append-system-prompt-file"), "utf8");
    this.configuracoesGravadas = readFileSync(argumentoDe(execucao, "--settings"), "utf8");
    return this.roteiro(execucao, aoReceberMensagem, sinal);
  }
}

function argumentoDe(execucao: ExecucaoDoClaudeCode | null, opcao: string): string {
  const argumentos = execucao?.argumentos ?? [];
  return argumentos[argumentos.indexOf(opcao) + 1] ?? "";
}

function pergunta(alteracoes: Partial<PerguntaAoMotorDeChat> = {}): PerguntaAoMotorDeChat {
  return {
    motor: "claude-code",
    sessaoDoMotor: null,
    historico: HISTORICO_VAZIO,
    sessaoId: "sessao-chat",
    sessaoIniciada: false,
    mensagem: "Qual a versão do Node?",
    instrucoes: "Responda curto.",
    anexos: [],
    pastaDosAnexos: null,
    pastaDaSessao: path.join(pastaDoTeste, "sessoes", "sessao-chat"),
    pastaDosProjetos: pastaDoTeste,
    pastaDeArtefatos: path.join(pastaDoTeste, "artefatos", "entrada", "chat"),
    modelo: "haiku",
    esforco: "baixo",
    permitirArtefatosOnline: false,
    alteracoesAutorizadas: false,
    ...alteracoes,
  };
}

const RESULTADO = {
  type: "result",
  subtype: "success",
  is_error: false,
  result: "Node 26.",
  duration_ms: 10,
  modelUsage: { "claude-haiku-5-5": { inputTokens: 3, outputTokens: 4 } },
};

/** Negação de um Write, como o Claude Code manda sem a ferramenta liberada. */
const NEGACAO_DO_WRITE = [
  { type: "system", subtype: "permission_denied", tool_name: "Write", tool_use_id: "toolu_1", decision_reason_type: "mode" },
  {
    ...RESULTADO,
    result: "Preciso da autorização.",
    permission_denials: [{ tool_name: "Write", tool_use_id: "toolu_1", tool_input: { file_path: "C:\\p\\a.ts", content: "x" } }],
  },
];

describe("MotorDeChatClaudeCodeCli", () => {
  it("roda o Claude Code com dono chat, instruções em arquivo e mensagem pelo stdin", async () => {
    const fachada = new FachadaFalsa(async (_execucao, aoReceber) => {
      aoReceber({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", delta: { type: "text_delta", text: "Node 26." } } });
      aoReceber(RESULTADO);
      return { codigoDeSaida: 0, erroPadrao: "" };
    });
    const imagem = path.join(pastaDoTeste, "a.png");
    writeFileSync(imagem, Buffer.from([1, 2, 3]));
    const eventos: EventoDoMotorDeChat[] = [];

    const resultado = await new MotorDeChatClaudeCodeCli(fachada, { CLAUDECODE: "1", PATH: "x" }).responder(
      pergunta({
        anexos: [
          { caminho: imagem, nome: "a.png", categoria: "imagem", tipoDeMidia: "image/png", rotulo: "Imagem", tamanhoEmBytes: 3, caminhoDoTexto: null, legado: false },
        ],
        pastaDosAnexos: pastaDoTeste,
      }),
      (evento) => eventos.push(evento),
      new AbortController().signal,
    );

    expect(resultado).toMatchObject({ sucesso: true, resposta: "Node 26.", uso: { tokensDeSaida: 4, modeloUsado: "claude-haiku-5-5" } });
    expect(eventos).toEqual([{ tipo: "trecho_da_resposta", texto: "Node 26." }]);
    expect(fachada.execucao?.dono).toEqual({ orquestradorId: "chat", sessaoId: "sessao-chat" });
    expect(fachada.execucao?.pasta).toBe(pergunta().pastaDaSessao);
    expect(existsSync(pergunta().pastaDaSessao)).toBe(true);
    expect(fachada.execucao?.ambiente.CLAUDECODE).toBeUndefined();
    expect(fachada.instrucoesGravadas).toBe("Responda curto.");

    const entrada = JSON.parse(fachada.execucao?.entrada ?? "{}") as { message: { content: unknown[] } };
    expect(entrada.message.content).toEqual([
      { type: "text", text: "Qual a versão do Node?" },
      { type: "image", source: { type: "base64", media_type: "image/png", data: "AQID" } },
    ]);
  });

  it("só as imagens vão inline: o documento fica só no caminho e a pasta dos anexos é liberada", async () => {
    const fachada = new FachadaFalsa(async (_execucao, aoReceber) => {
      aoReceber(RESULTADO);
      return { codigoDeSaida: 0, erroPadrao: "" };
    });
    // Nem o arquivo do documento precisa existir: o motor não o lê, só o cita.
    const documento = path.join(pastaDoTeste, "relatorio.pdf");

    await new MotorDeChatClaudeCodeCli(fachada, { PATH: "x" }).responder(
      pergunta({
        anexos: [
          { caminho: documento, nome: "relatorio.pdf", categoria: "documento", tipoDeMidia: "application/pdf", rotulo: "PDF", tamanhoEmBytes: 9, caminhoDoTexto: null, legado: false },
        ],
        pastaDosAnexos: pastaDoTeste,
      }),
      () => undefined,
      new AbortController().signal,
    );

    const entrada = JSON.parse(fachada.execucao?.entrada ?? "{}") as { message: { content: unknown[] } };
    expect(entrada.message.content).toEqual([{ type: "text", text: "Qual a versão do Node?" }]);
    expect(fachada.execucao?.argumentos).toContain(pastaDoTeste);
  });

  it("comando personalizado sem as alterações autorizadas vai como texto, com um espaço na frente", async () => {
    const textoEnviado = async (alteracoesAutorizadas: boolean): Promise<unknown[]> => {
      const fachada = new FachadaFalsa(async (_execucao, aoReceber) => {
        aoReceber(RESULTADO);
        return { codigoDeSaida: 0, erroPadrao: "" };
      });
      await new MotorDeChatClaudeCodeCli(fachada, { PATH: "x" }).responder(
        pergunta({ mensagem: "/deploy homolog", alteracoesAutorizadas }),
        () => undefined,
        new AbortController().signal,
      );
      return (JSON.parse(fachada.execucao?.entrada ?? "{}") as { message: { content: unknown[] } }).message.content;
    };

    expect(await textoEnviado(false)).toEqual([{ type: "text", text: " /deploy homolog" }]);
    expect(await textoEnviado(true)).toEqual([{ type: "text", text: "/deploy homolog" }]);
  });

  it("com artefatos online ligados, leva as ferramentas e as variáveis que os habilitam; desligado, não", async () => {
    const fachada = new FachadaFalsa(async (_execucao, aoReceber) => {
      aoReceber(RESULTADO);
      return { codigoDeSaida: 0, erroPadrao: "" };
    });
    const eventos: EventoDoMotorDeChat[] = [];
    const sinal = new AbortController().signal;

    await new MotorDeChatClaudeCodeCli(fachada, { PATH: "x" }).responder(
      pergunta({ permitirArtefatosOnline: true }),
      (evento) => eventos.push(evento),
      sinal,
    );
    expect(fachada.execucao?.argumentos).toContain("Artifact");
    expect(fachada.execucao?.ambiente.CLAUDE_CODE_ARTIFACT).toBe("1");

    await new MotorDeChatClaudeCodeCli(fachada, { PATH: "x" }).responder(pergunta(), (evento) => eventos.push(evento), sinal);
    expect(fachada.execucao?.argumentos).not.toContain("Artifact");
    expect(fachada.execucao?.ambiente.CLAUDE_CODE_ARTIFACT).toBeUndefined();
  });

  it("grava o --settings sem a atribuição Co-authored-by e apaga os temporários ao final", async () => {
    const fachada = new FachadaFalsa(async (_execucao, aoReceber) => {
      aoReceber(RESULTADO);
      return { codigoDeSaida: 0, erroPadrao: "" };
    });

    await new MotorDeChatClaudeCodeCli(fachada).responder(pergunta(), () => undefined, new AbortController().signal);

    expect(JSON.parse(fachada.configuracoesGravadas)).toEqual({ attribution: { commit: "", pr: "" } });
    expect(path.basename(argumentoDe(fachada.execucao, "--settings"))).toBe("configuracoes.json");
    expect(existsSync(argumentoDe(fachada.execucao, "--append-system-prompt-file"))).toBe(false);
    expect(existsSync(argumentoDe(fachada.execucao, "--settings"))).toBe(false);
  });

  it("sem autorização, a edição negada volta como autorização pendente", async () => {
    const fachada = new FachadaFalsa(async (_execucao, aoReceber) => {
      NEGACAO_DO_WRITE.forEach(aoReceber);
      return { codigoDeSaida: 0, erroPadrao: "" };
    });

    const resultado = await new MotorDeChatClaudeCodeCli(fachada).responder(pergunta(), () => undefined, new AbortController().signal);

    expect(resultado).toMatchObject({ sucesso: true, autorizacaoPendente: { acao: "editar", detalhe: "C:\\p\\a.ts" }, avisos: [] });
    expect(fachada.execucao?.argumentos).toContain("--allowedTools");
    expect(fachada.execucao?.argumentos).not.toContain("--dangerously-skip-permissions");
  });

  it("cria a pasta de artefatos antes de iniciar e a passa em --add-dir", async () => {
    const pastaDeArtefatos = path.join(pastaDoTeste, "artefatos-novos", "entrada", "chat");
    let existiaAoIniciar = false;
    const fachada = new FachadaFalsa(async (_execucao, aoReceber) => {
      existiaAoIniciar = existsSync(pastaDeArtefatos);
      aoReceber(RESULTADO);
      return { codigoDeSaida: 0, erroPadrao: "" };
    });

    await new MotorDeChatClaudeCodeCli(fachada).responder(pergunta({ pastaDeArtefatos }), () => undefined, new AbortController().signal);

    expect(existiaAoIniciar).toBe(true);
    const argumentos = fachada.execucao?.argumentos ?? [];
    // Pelo caminho real: a regra de gravação precisa casar com o que o Claude Code compara.
    expect(argumentos.flatMap((argumento, indice) => (argumento === "--add-dir" ? [argumentos[indice + 1]] : []))).toContain(
      realpathSync.native(pastaDeArtefatos),
    );
    expect(argumentos.find((argumento) => argumento.startsWith("Write("))).not.toContain("~");
  });

  it("sem autorização, gravar um artefato não vira pedido de autorização", async () => {
    const artefato = path.join(pergunta().pastaDeArtefatos, "relatorio.html");
    const fachada = new FachadaFalsa(async (_execucao, aoReceber) => {
      aoReceber({
        type: "assistant",
        parent_tool_use_id: null,
        message: { content: [{ type: "tool_use", id: "toolu_2", name: "Write", input: { file_path: artefato, content: "<p>oi</p>" } }] },
      });
      aoReceber({ ...RESULTADO, result: "Criei o artefato relatorio.html.", permission_denials: [] });
      return { codigoDeSaida: 0, erroPadrao: "" };
    });
    const eventos: EventoDoMotorDeChat[] = [];

    const resultado = await new MotorDeChatClaudeCodeCli(fachada).responder(
      pergunta({ alteracoesAutorizadas: false }),
      (evento) => eventos.push(evento),
      new AbortController().signal,
    );

    expect(resultado).toMatchObject({ sucesso: true, autorizacaoPendente: null, avisos: [] });
    expect(eventos).toContainEqual({ tipo: "ferramenta_do_chat", ferramenta: "Write", detalhe: artefato });
  });

  it("com autorização, libera as alterações e nenhuma negação vira pendência", async () => {
    const fachada = new FachadaFalsa(async (_execucao, aoReceber) => {
      NEGACAO_DO_WRITE.forEach(aoReceber);
      return { codigoDeSaida: 0, erroPadrao: "" };
    });

    const resultado = await new MotorDeChatClaudeCodeCli(fachada).responder(
      pergunta({ alteracoesAutorizadas: true }),
      () => undefined,
      new AbortController().signal,
    );

    expect(resultado).toMatchObject({ sucesso: true, autorizacaoPendente: null, avisos: [expect.stringContaining("Write")] });
    const argumentos = fachada.execucao?.argumentos ?? [];
    const liberadas = argumentos.slice(argumentos.indexOf("--allowedTools") + 1, argumentos.indexOf("--disallowedTools"));
    expect(liberadas).toContain("Edit");
    expect(liberadas).toContain("PowerShell");
  });

  it("resolve como cancelada quando o sinal é abortado", async () => {
    const controle = new AbortController();
    const fachada = new FachadaFalsa(async () => {
      controle.abort();
      return { codigoDeSaida: null, erroPadrao: "" };
    });

    const resultado = await new MotorDeChatClaudeCodeCli(fachada).responder(pergunta(), () => undefined, controle.signal);

    expect(resultado).toEqual({ sucesso: false, motivo: "Cancelada.", uso: null });
  });

  it("explica quando o processo encerra sem resposta", async () => {
    const fachada = new FachadaFalsa(async () => ({ codigoDeSaida: 1, erroPadrao: "Erro de login" }));

    const resultado = await new MotorDeChatClaudeCodeCli(fachada).responder(pergunta(), () => undefined, new AbortController().signal);

    expect(resultado).toMatchObject({ sucesso: false, motivo: expect.stringContaining("Erro de login"), uso: null });
  });

  it("devolve falha legível quando o Claude Code nem inicia", async () => {
    const fachada = new FachadaFalsa(async () => {
      throw new Error("Não foi possível iniciar o Claude Code.");
    });

    const resultado = await new MotorDeChatClaudeCodeCli(fachada).responder(pergunta(), () => undefined, new AbortController().signal);

    expect(resultado).toMatchObject({ sucesso: false, motivo: expect.stringContaining("Não foi possível iniciar") });
  });

  describe("sessão já gravada na pasta da conta", () => {
    async function argumentosDoTurno(sessaoId: string, gravar: boolean): Promise<readonly string[]> {
      const configuracao = mkdtempSync(path.join(pastaDoTeste, "conta-"));
      const alvo = pergunta({ sessaoId });
      if (gravar) {
        const projeto = path.join(configuracao, "projects", alvo.pastaDaSessao.replace(/[^a-zA-Z0-9]/g, "-"));
        mkdirSync(projeto, { recursive: true });
        writeFileSync(path.join(projeto, `${sessaoId}.jsonl`), "{}\n");
      }
      const fachada = new FachadaFalsa(async (_execucao, aoReceber) => {
        aoReceber(RESULTADO);
        return { codigoDeSaida: 0, erroPadrao: "" };
      });
      await new MotorDeChatClaudeCodeCli(fachada, { CLAUDE_CONFIG_DIR: configuracao }).responder(
        alvo,
        () => undefined,
        new AbortController().signal,
      );
      return fachada.execucao?.argumentos ?? [];
    }

    it("retoma com --resume quando o arquivo da sessão já existe", async () => {
      const argumentos = await argumentosDoTurno("sessao-gravada", true);

      expect(argumentos).toContain("--resume");
      expect(argumentos).not.toContain("--session-id");
    });

    it("cria com --session-id quando o arquivo não existe", async () => {
      const argumentos = await argumentosDoTurno("sessao-nova", false);

      expect(argumentos).toContain("--session-id");
      expect(argumentos).not.toContain("--resume");
    });

    it("cria com --session-id quando o id da sessão é vazio", async () => {
      const argumentos = await argumentosDoTurno("", true);

      expect(argumentos).not.toContain("--resume");
    });
  });
});
