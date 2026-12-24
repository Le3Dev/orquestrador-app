import { describe, expect, it } from "vitest";

import { PedidoDoAgenteAcp } from "./AgenteAcp";
import { RepositorioDeAgentesEmMemoria } from "./duplasDeTeste";
import { ErroDeAgente } from "./ErroDeAgente";
import { MODELOS_PRONTOS_DE_AGENTES } from "./ModelosProntosDeAgentes";
import { ServicoDeAgentes } from "./ServicoDeAgentes";

const QWEN: PedidoDoAgenteAcp = { nome: "Qwen Code", comando: "qwen", argumentos: ["--acp"] };

function montar(usos: Record<string, string[]> = {}): { servico: ServicoDeAgentes; repositorio: RepositorioDeAgentesEmMemoria } {
  const repositorio = new RepositorioDeAgentesEmMemoria();
  return { repositorio, servico: new ServicoDeAgentes({ repositorio, uso: { orquestradoresQueUsam: (motor) => usos[motor] ?? [] } }) };
}

async function erroDe(promessa: Promise<unknown>): Promise<ErroDeAgente> {
  try {
    await promessa;
  } catch (erro) {
    if (erro instanceof ErroDeAgente) return erro;
    throw erro;
  }
  throw new Error("Era esperado um ErroDeAgente.");
}

describe("ServicoDeAgentes", () => {
  it("cadastra, guarda no repositório e lista por nome", async () => {
    const { servico, repositorio } = montar();

    await servico.cadastrar({ nome: "OpenCode", comando: "opencode", argumentos: ["acp"] });
    await servico.cadastrar(QWEN);
    await servico.cadastrar({ nome: "goose", comando: "goose", argumentos: ["acp"] });

    expect(servico.listar().map((agente) => agente.id)).toEqual(["goose", "opencode", "qwen-code"]);
    expect(repositorio.dados.get("qwen-code")).toMatchObject({ nome: "Qwen Code", comando: "qwen" });
  });

  it("recusa um nome que já é de outro agente (o mesmo id), com 'nome_repetido'", async () => {
    const { servico } = montar();
    await servico.cadastrar(QWEN);

    const erro = await erroDe(servico.cadastrar({ ...QWEN, nome: "qwen code!" }));

    expect(erro.motivo).toBe("nome_repetido");
    expect(erro.message).toBe("Já existe um agente com esse nome (Qwen Code).");
  });

  it("edita mantendo o id; o nome novo não pode ser o de outro agente", async () => {
    const { servico } = montar();
    await servico.cadastrar(QWEN);
    await servico.cadastrar({ nome: "OpenCode", comando: "opencode" });

    const editado = await servico.editar("qwen-code", { ...QWEN, nome: "Qwen", comando: "/opt/qwen" });

    expect(editado).toMatchObject({ id: "qwen-code", nome: "Qwen", comando: "/opt/qwen" });
    expect(servico.buscar("qwen-code").nome).toBe("Qwen");
    // O próprio nome pode continuar.
    await expect(servico.editar("qwen-code", { ...QWEN, nome: "Qwen" })).resolves.toMatchObject({ nome: "Qwen" });
    expect((await erroDe(servico.editar("qwen-code", { ...QWEN, nome: "OpenCode" }))).motivo).toBe("nome_repetido");
    // Um cadastro novo não pode tomar o id de um agente renomeado.
    expect((await erroDe(servico.cadastrar({ ...QWEN, nome: "Qwen Code" }))).motivo).toBe("nome_repetido");
  });

  it("um nome que gera o id de um agente renomeado: a mensagem fala do id", async () => {
    const { servico } = montar();
    await servico.cadastrar(QWEN);
    await servico.editar("qwen-code", { ...QWEN, nome: "Qwen Renomeado" });

    const erro = await erroDe(servico.cadastrar(QWEN));

    expect(erro.motivo).toBe("nome_repetido");
    expect(erro.message).toBe("Esse nome gera o id qwen-code, que já é do agente Qwen Renomeado. Escolha outro nome.");
  });

  it("o Desfazer da remoção traz o agente de volta com o mesmo id, mesmo renomeado", async () => {
    const { servico } = montar();
    await servico.cadastrar(QWEN);
    const renomeado = await servico.editar("qwen-code", { ...QWEN, nome: "Qwen Renomeado" });
    await servico.remover("qwen-code");

    const devolvido = await servico.cadastrar({ ...QWEN, nome: renomeado.nome }, renomeado.id);

    expect(devolvido).toMatchObject({ id: "qwen-code", nome: "Qwen Renomeado" });
    expect(servico.buscar("qwen-code").nome).toBe("Qwen Renomeado");
    // O id já é de outro agente: recusado.
    const erro = await erroDe(servico.cadastrar({ ...QWEN, nome: "Outro Qwen" }, "qwen-code"));
    expect(erro.motivo).toBe("nome_repetido");
    expect(erro.message).toBe("O id qwen-code já é do agente Qwen Renomeado.");
  });

  it("editar ou remover quem não existe dá 'nao_encontrado'", async () => {
    const { servico } = montar();

    expect((await erroDe(servico.editar("nada", QWEN))).motivo).toBe("nao_encontrado");
    expect((await erroDe(servico.remover("nada"))).motivo).toBe("nao_encontrado");
  });

  it("remove; recusa com 'em_uso' e a lista quando algum Orquestrador usa o agente", async () => {
    const { servico } = montar({ "qwen-code": ["Painel", "Backlog"] });
    await servico.cadastrar(QWEN);
    await servico.cadastrar({ nome: "OpenCode", comando: "opencode" });

    const erro = await erroDe(servico.remover("qwen-code"));
    await servico.remover("opencode");

    expect(erro.motivo).toBe("em_uso");
    expect(erro.message).toBe(
      'O agente Qwen Code está em uso pelos orquestradores "Painel", "Backlog". Troque o motor deles (Orquestrador, Subagentes ou reserva) antes de remover.',
    );
    expect(servico.listar().map((agente) => agente.id)).toEqual(["qwen-code"]);
  });

  it("diz se um motor existe e o nome dele: embutidos, cadastrados e desconhecidos", async () => {
    const { servico } = montar();
    await servico.cadastrar(QWEN);

    expect(servico.existe("claude-code")).toBe(true);
    expect(servico.existe("qwen-code")).toBe(true);
    expect(servico.existe("grok")).toBe(false);
    expect(servico.rotuloDe("antigravity")).toBe("Antigravity CLI");
    expect(servico.rotuloDe("qwen-code")).toBe("Qwen Code");
    expect(servico.rotuloDe("grok")).toBe("grok");
    expect(servico.agenteDoMotor("codex")).toBeNull();
  });

  it("oferece os modelos prontos", () => {
    expect(montar().servico.modelosProntos()).toBe(MODELOS_PRONTOS_DE_AGENTES);
  });
});
