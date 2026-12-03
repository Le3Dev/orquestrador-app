import { describe, expect, it } from "vitest";

import { ErroDoComputador } from "../../computador/ErroDoComputador";
import { ControleDoComputadorPeloElectron } from "./ControleDoComputadorPeloElectron";

function criar(tempoLimiteEmMs?: number) {
  const enviadas: Array<Record<string, unknown>> = [];
  let ouvinte: ((mensagem: { data: unknown }) => void) | null = null;
  const porta = {
    on: (_evento: "message", o: (mensagem: { data: unknown }) => void) => {
      ouvinte = o;
    },
    postMessage: (mensagem: unknown) => {
      enviadas.push(mensagem as Record<string, unknown>);
    },
  };
  const controle = new ControleDoComputadorPeloElectron({
    porta,
    gerarId: () => "id-1",
    ...(tempoLimiteEmMs === undefined ? {} : { tempoLimiteEmMs }),
  });
  return { controle, enviadas, responder: (dados: unknown) => ouvinte?.({ data: dados }) };
}

describe("ControleDoComputadorPeloElectron", () => {
  it("envia o comando e resolve com a resposta de mesmo id", async () => {
    const { controle, enviadas, responder } = criar();
    const espera = controle.executar("orq-1", { acao: "capturar_tela" }, new AbortController().signal);
    expect(enviadas[0]).toEqual({ tipo: "computador:comando", id: "id-1", orquestradorId: "orq-1", comando: { acao: "capturar_tela" } });
    responder({ tipo: "computador:resposta", id: "outro", ok: true, resultado: { descricao: "x" } });
    responder({
      tipo: "computador:resposta",
      id: "id-1",
      ok: true,
      resultado: { imagemBase64: "AAA", mimeType: "image/jpeg", largura: 10, altura: 5, escala: 1.5 },
    });
    expect((await espera).captura).toMatchObject({ largura: 10, altura: 5, escala: 1.5 });
  });

  it("converte o erro do app em ErroDoComputador com o código", async () => {
    const { controle, responder } = criar();
    const espera = controle.executar("orq-1", { acao: "digitar", texto: "a" }, new AbortController().signal);
    responder({ tipo: "computador:resposta", id: "id-1", ok: false, erro: { codigo: "negado_pelo_usuario", mensagem: "Negado." } });
    await expect(espera).rejects.toMatchObject({ motivo: "negado_pelo_usuario", message: "Negado." });
  });

  it("usa a mensagem padrão quando o app não manda, e 'falha' para código desconhecido", async () => {
    const { controle, responder } = criar();
    const espera = controle.executar("orq-1", { acao: "capturar_tela" }, new AbortController().signal);
    responder({ tipo: "computador:resposta", id: "id-1", ok: false, erro: { codigo: "desligado" } });
    await expect(espera).rejects.toMatchObject({ motivo: "desligado", message: expect.stringContaining("não está ativado") as string });

    const segundo = criar();
    const outra = segundo.controle.executar("orq-1", { acao: "capturar_tela" }, new AbortController().signal);
    segundo.responder({ tipo: "computador:resposta", id: "id-1", ok: false, erro: { codigo: "xyz", mensagem: "Ops" } });
    await expect(outra).rejects.toMatchObject({ motivo: "falha", message: "Ops" });
  });

  it("sem porta, responde indisponível", async () => {
    const controle = new ControleDoComputadorPeloElectron({ porta: null });
    await expect(controle.executar("orq-1", { acao: "capturar_tela" }, new AbortController().signal)).rejects.toMatchObject({
      motivo: "indisponivel",
    });
  });

  it("aborta pelo sinal, avisa o app e responde interrompido", async () => {
    const { controle, enviadas } = criar();
    const abortador = new AbortController();
    const espera = controle.executar("orq-1", { acao: "capturar_tela" }, abortador.signal);
    abortador.abort();
    await expect(espera).rejects.toMatchObject({ motivo: "interrompido" });
    expect(enviadas[1]).toEqual({ tipo: "computador:cancelar", id: "id-1" });
  });

  it("falha ao estourar o tempo limite", async () => {
    const { controle, enviadas } = criar(10);
    await expect(controle.executar("orq-1", { acao: "capturar_tela" }, new AbortController().signal)).rejects.toBeInstanceOf(ErroDoComputador);
    expect(enviadas[1]).toMatchObject({ tipo: "computador:cancelar" });
  });

  it("encerrar cancela as ações em espera", async () => {
    const { controle } = criar();
    const espera = controle.executar("orq-1", { acao: "capturar_tela" }, new AbortController().signal);
    controle.encerrar();
    await expect(espera).rejects.toMatchObject({ motivo: "interrompido" });
  });
});
