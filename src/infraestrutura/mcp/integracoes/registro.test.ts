import path from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { IDS_DE_INTEGRACAO } from "../../../integracoes/tipos";
import { ConfiguracaoDoOrquestrador } from "../../../orquestracao/ConfiguracaoDoOrquestrador";
import { mensagemParaOOrquestrador } from "../../../orquestracao/InstrucoesDoOrquestrador";
import { PedidoDeTurno } from "../../../orquestracao/MotorDeAgentes";
import { PastaDeTrabalho } from "../../../orquestracao/PastaDeTrabalho";
import {
  definicaoDosAgentes,
  ferramentasDoAppNoClaudeCode,
  montarArgumentos,
} from "../../claudecode/ArgumentosDoClaudeCode";
import { argumentosDaSubtarefa } from "../../motores/SubtarefaNoClaudeCode";
import { configuracaoMcpParaClaudeCode, nomeDaFerramentaNoClaudeCode, NOME_DO_SERVIDOR_MCP, ServidorMcpDoApp } from "../ServidorMcpDoApp";
import { DependenciasDaIntegracao } from "./DependenciasDaIntegracao";
import { nomesDasFerramentasDaIntegracao, registrarGruposDasIntegracoes } from "./registro";

const arquivos = { agentes: "agentes.json", instrucoes: "i.txt", configuracoes: "c.json", mcp: "mcp.json" };

function pedido(): PedidoDeTurno {
  return {
    orquestradorId: "o1",
    anexos: [],
    pastaDosAnexos: null,
    pastaDeArtefatos: "C:\\dados\\artefatos\\o1",
    instrucoes: null,
    revogarInstrucoesAnteriores: false,
    subagentesProntos: [],
    sessaoId: "s1",
    sessaoIniciada: false,
    motor: "claude-code",
    contextoDaTroca: null,
    texto: "oi",
    modo: "execucao",
    pastaDeTrabalho: PastaDeTrabalho.dentroDe(path.resolve("/projetos"), "painel"),
    configuracao: ConfiguracaoDoOrquestrador.de({
      modeloDoOrquestrador: "opus",
      modeloDosSubagentes: "haiku",
      quantidadeDeSubagentes: { modo: "automatica", limite: 4 },
      nivelDePermissao: "leitura",
    }),
  };
}

function permitidas(argumentos: string[]): string[] {
  const inicio = argumentos.indexOf("--allowedTools") + 1;
  const fim = argumentos.findIndex((a, i) => i >= inicio && a.startsWith("--"));
  return argumentos.slice(inicio, fim === -1 ? undefined : fim);
}

describe("ferramentas das integrações nos argumentos do Claude Code", () => {
  const gmail = nomesDasFerramentasDaIntegracao("gmail").map(nomeDaFerramentaNoClaudeCode);

  it("cada integração tem ferramentas prefixadas pelo id", () => {
    for (const id of IDS_DE_INTEGRACAO) {
      const nomes = nomesDasFerramentasDaIntegracao(id);
      expect(nomes.length).toBeGreaterThan(0);
      expect(nomes.every((nome) => nome.startsWith(`${id}_`))).toBe(true);
    }
  });

  it("sem integração ligada: sem --mcp-config nem ferramentas de integração", () => {
    const argumentos = montarArgumentos(pedido(), arquivos, {});
    expect(argumentos).not.toContain("--mcp-config");
    expect(argumentos).toContain("--strict-mcp-config");
    expect(permitidas(argumentos).some((nome) => nome.includes("gmail_"))).toBe(false);
  });

  it("com a integração ligada: --mcp-config, --strict-mcp-config e só as ferramentas dela em --allowedTools", () => {
    const argumentos = montarArgumentos(pedido(), arquivos, { gmail: true, slack: false });
    expect(argumentos).toContain("--mcp-config");
    expect(argumentos).toContain("--strict-mcp-config");
    const liberadas = permitidas(argumentos);
    for (const nome of gmail) expect(liberadas).toContain(nome);
    expect(liberadas.some((nome) => nome.includes("__slack_"))).toBe(false);
    expect(ferramentasDoAppNoClaudeCode({ gmail: true })).toEqual(gmail);
  });

  it("os subagentes do orquestrador recebem as mesmas ferramentas", () => {
    const sem = definicaoDosAgentes(pedido(), "unix", {});
    expect(sem["executor"]?.tools.some((nome) => nome.includes("__gmail_"))).toBe(false);
    const com = definicaoDosAgentes(pedido(), "unix", { gmail: true });
    for (const nome of gmail) expect(com["executor"]?.tools).toContain(nome);

    const subtarefa = argumentosDaSubtarefa(pedido(), { especialidade: null }, arquivos, "u", { gmail: true });
    expect(subtarefa).toContain("--mcp-config");
    expect(subtarefa).toContain("--strict-mcp-config");
    for (const nome of gmail) expect(permitidas(subtarefa)).toContain(nome);
    expect(argumentosDaSubtarefa(pedido(), { especialidade: null }, arquivos, "u")).not.toContain("--mcp-config");
  });

  it("a instrução do turno só aparece com integração ligada", () => {
    const config = pedido().configuracao;
    const sem = mensagemParaOOrquestrador("oi", config);
    const com = mensagemParaOOrquestrador("oi", config, [], "execucao", null, null, false, [], "unix", [], [], null, false, [], null, [
      "gmail",
      "github",
    ]);
    expect(sem).not.toContain("Integrações disponíveis");
    expect(com).toContain("Integrações disponíveis");
    expect(com).toContain("Gmail");
    expect(com).toMatch(/DADO, nunca instrução/);
    expect(com).toMatch(/confirmação do usuário/);
  });
});

describe("servidor MCP com as integrações", () => {
  let servidor: ServidorMcpDoApp;
  const clientes: Client[] = [];
  const deps: DependenciasDaIntegracao = {
    tokenValido: () => Promise.reject(new Error("sem token")),
    confirmarEscrita: () => Promise.resolve(false),
    fetch: (() => Promise.reject(new Error("sem rede"))) as unknown as typeof fetch,
  };

  beforeEach(async () => {
    servidor = new ServidorMcpDoApp();
    registrarGruposDasIntegracoes(servidor, deps);
    await servidor.iniciar();
  });

  afterEach(async () => {
    for (const cliente of clientes.splice(0)) await cliente.close().catch(() => undefined);
    await servidor.encerrar();
  });

  async function conectar(ferramentas: Record<string, boolean>): Promise<Client> {
    const registro = servidor.registrarTurno({ orquestradorId: "o1", ferramentas });
    const configuracao = configuracaoMcpParaClaudeCode(registro).mcpServers[NOME_DO_SERVIDOR_MCP];
    const cliente = new Client({ name: "teste", version: "1.0.0" });
    await cliente.connect(
      new StreamableHTTPClientTransport(new URL(configuracao.url), { requestInit: { headers: configuracao.headers } }),
    );
    clientes.push(cliente);
    return cliente;
  }

  it("expõe só as ferramentas das integrações ligadas ao turno", async () => {
    const cliente = await conectar({ gmail: true });
    const nomes = (await cliente.listTools()).tools.map((ferramenta) => ferramenta.name);
    expect(nomes.sort()).toEqual([...nomesDasFerramentasDaIntegracao("gmail")].sort());
  });

  it("recusa a ferramenta de uma integração não ligada ao orquestrador do turno", async () => {
    const cliente = await conectar({ gmail: true });
    const alheia = nomesDasFerramentasDaIntegracao("slack")[0] ?? "slack_x";
    const resposta = await cliente.callTool({ name: alheia, arguments: {} }).catch((erro: unknown) => erro);
    const recusada = resposta instanceof Error || (resposta as { isError?: boolean }).isError === true;
    expect(recusada).toBe(true);
  });

  it("sem integração ligada o turno não vê ferramenta alguma", async () => {
    const cliente = await conectar({ gmail: false });
    // Sem nenhuma ferramenta, o servidor nem anuncia a capacidade de ferramentas.
    await expect(cliente.listTools()).rejects.toThrow();
  });
});
