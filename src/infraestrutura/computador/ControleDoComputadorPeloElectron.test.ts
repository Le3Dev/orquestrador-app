import { describe, expect, it, vi } from "vitest";

import { PortaParaOProcessoPai } from "../navegador/ControleDoNavegadorPeloElectron";
import { ControleDoComputadorPeloElectron } from "./ControleDoComputadorPeloElectron";

function criarPorta(): { porta: PortaParaOProcessoPai; enviadas: Array<Record<string, unknown>>; receber: (d: unknown) => void } {
  const enviadas: Array<Record<string, unknown>> = [];
  let ouvinte: (mensagem: { data: unknown }) => void = () => undefined;
  return {
    enviadas,
    receber: (data) => ouvinte({ data }),
    porta: {
      on: (_evento, o) => {
        ouvinte = o;
      },
      postMessage: (m) => {
        enviadas.push(m as Record<string, unknown>);
      },
    },
  };
}

describe("ControleDoComputadorPeloElectron", () => {
  it("envia computador:comando com o orquestradorId e resolve pela resposta", async () => {
    const { porta, enviadas, receber } = criarPorta();
    const controle = new ControleDoComputadorPeloElectron({ porta, gerarId: () => "id-1" });
    const promessa = controle.executar("orq-1", { acao: "capturar" }, new AbortController().signal);
    expect(enviadas[0]).toEqual({ tipo: "computador:comando", id: "id-1", orquestradorId: "orq-1", comando: { acao: "capturar" } });
    receber({ tipo: "computador:resposta", id: "id-1", ok: true, resultado: { app: "chrome", titulo: "x" } });
    await expect(promessa).resolves.toEqual({ app: "chrome", titulo: "x" });
  });

  it("rejeita com a mensagem do erro do app", async () => {
    const { porta, receber } = criarPorta();
    const controle = new ControleDoComputadorPeloElectron({ porta, gerarId: () => "id-1" });
    const promessa = controle.executar("orq-1", { acao: "capturar" }, new AbortController().signal);
    receber({ tipo: "computador:resposta", id: "id-1", ok: false, erro: { mensagem: "sem tela" } });
    await expect(promessa).rejects.toThrow("sem tela");
  });

  it("repassa o motivo sem_permissao do app (permissão do macOS); outro motivo vira falhou", async () => {
    const { porta, receber } = criarPorta();
    let proximo = 0;
    const controle = new ControleDoComputadorPeloElectron({ porta, gerarId: () => `id-${++proximo}` });
    const semPermissao = controle.executar("orq-1", { acao: "capturar" }, new AbortController().signal);
    const outro = controle.executar("orq-1", { acao: "capturar" }, new AbortController().signal);
    receber({ tipo: "computador:resposta", id: "id-1", ok: false, erro: { motivo: "sem_permissao", mensagem: "Ligue a Gravação de Tela.", permissao: "gravacaoDeTela" } });
    receber({ tipo: "computador:resposta", id: "id-2", ok: false, erro: { motivo: "cancelado", mensagem: "x", permissao: "acessibilidade" } });
    await expect(semPermissao).rejects.toMatchObject({ motivo: "sem_permissao", message: "Ligue a Gravação de Tela.", permissao: "gravacaoDeTela" });
    await expect(outro).rejects.toMatchObject({ motivo: "falhou", message: "x", permissao: undefined });
  });

  it("sem porta, responde que só funciona no desktop; abortar avisa o app", async () => {
    const semPorta = new ControleDoComputadorPeloElectron({ porta: null });
    await expect(semPorta.executar("o", { acao: "capturar" }, new AbortController().signal)).rejects.toThrow("só funciona");

    const { porta, enviadas } = criarPorta();
    const controle = new ControleDoComputadorPeloElectron({ porta, gerarId: () => "id-2" });
    const abortador = new AbortController();
    const promessa = controle.executar("o", { acao: "capturar" }, abortador.signal);
    abortador.abort();
    await expect(promessa).rejects.toThrow("cancelado");
    expect(enviadas.at(-1)).toEqual({ tipo: "computador:cancelar", id: "id-2" });
  });

  it("computador:parar chama aoParar com o orquestrador", () => {
    const { porta, receber } = criarPorta();
    const aoParar = vi.fn();
    new ControleDoComputadorPeloElectron({ porta, aoParar });
    receber({ tipo: "computador:parar", orquestradorId: "orq-9" });
    receber({ tipo: "computador:parar" });
    expect(aoParar).toHaveBeenCalledTimes(1);
    expect(aoParar).toHaveBeenCalledWith("orq-9");
  });
});
