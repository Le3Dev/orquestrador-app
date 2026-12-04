import { describe, expect, it } from "vitest";

import { ComandoDoComputador } from "../../computador/ComandoDoComputador";
import { ErroDoComputador } from "../../computador/ErroDoComputador";
import { ResultadoDoComputador } from "../../computador/ResultadoDoComputador";
import { ServicoDoComputador } from "../../computador/ServicoDoComputador";
import { NOMES_DAS_FERRAMENTAS_DO_COMPUTADOR, criarGrupoDeFerramentasDoComputador } from "./FerramentasDoComputador";

function montar(comportamento: (comando: ComandoDoComputador) => Promise<ResultadoDoComputador>) {
  const comandos: ComandoDoComputador[] = [];
  const servico = new ServicoDoComputador({
    executar: (_orq, comando) => {
      comandos.push(comando);
      return comportamento(comando);
    },
  });
  const grupo = criarGrupoDeFerramentasDoComputador(servico);
  const chamar = (nome: string, argumentos: Record<string, unknown>) => {
    const ferramenta = grupo.ferramentas.find((f) => f.nome === nome);
    if (ferramenta === undefined) throw new Error(`sem ferramenta ${nome}`);
    return ferramenta.executar(argumentos, { orquestradorId: "orq-1", sinal: new AbortController().signal });
  };
  return { comandos, chamar };
}

describe("FerramentasDoComputador", () => {
  it("expõe as oito ferramentas computador_*", () => {
    expect(NOMES_DAS_FERRAMENTAS_DO_COMPUTADOR).toEqual([
      "computador_capturar_tela",
      "computador_listar_janelas",
      "computador_focar_janela",
      "computador_mover_mouse",
      "computador_clicar",
      "computador_rolar",
      "computador_digitar",
      "computador_tecla",
    ]);
  });

  it("capturar_tela devolve texto com tamanho e escala, e a imagem", async () => {
    const { chamar } = montar(() =>
      Promise.resolve({ captura: { imagemBase64: "AAA", tipoDeMidia: "image/jpeg", largura: 1280, altura: 720, escala: 1.5 } }),
    );
    const resultado = await chamar("computador_capturar_tela", {});
    expect(resultado.erro).toBeUndefined();
    expect(resultado.conteudo[0]).toMatchObject({ tipo: "texto" });
    expect(JSON.stringify(resultado.conteudo[0])).toContain("1280x720");
    expect(JSON.stringify(resultado.conteudo[0])).toContain("escala 1.5");
    expect(resultado.conteudo[1]).toEqual({ tipo: "imagem", base64: "AAA", tipoDeMidia: "image/jpeg" });
  });

  it("listar_janelas formata as janelas", async () => {
    const { chamar } = montar(() => Promise.resolve({ janelas: [{ titulo: "Bloco de Notas", app: "notepad.exe" }] }));
    const resultado = await chamar("computador_listar_janelas", {});
    expect(JSON.stringify(resultado.conteudo)).toContain("Bloco de Notas");
    expect(JSON.stringify(resultado.conteudo)).toContain("notepad.exe");
  });

  it("monta o comando de clicar com os padrões do domínio", async () => {
    const { chamar, comandos } = montar(() => Promise.resolve({}));
    const resultado = await chamar("computador_clicar", { x: 10, y: 20 });
    expect(comandos[0]).toEqual({ acao: "clicar", x: 10, y: 20, botao: "esquerdo", duplo: false });
    expect(resultado.conteudo).toEqual([{ tipo: "texto", texto: "Feito." }]);
  });

  it("monta tecla, digitar, rolar e focar_janela", async () => {
    const { chamar, comandos } = montar(() => Promise.resolve({ descricao: "ok" }));
    await chamar("computador_tecla", { teclas: ["control", "c"] });
    await chamar("computador_digitar", { texto: "oi" });
    await chamar("computador_rolar", { direcao: "baixo", quantidade: 2 });
    await chamar("computador_focar_janela", { titulo: "Chrome" });
    expect(comandos.map((c) => c.acao)).toEqual(["tecla", "digitar", "rolar", "focar_janela"]);
  });

  it("devolve a mensagem do erro de domínio como erro da ferramenta", async () => {
    const { chamar } = montar(() => Promise.reject(new ErroDoComputador("negado_pelo_usuario", "O usuário negou esta ação.")));
    const resultado = await chamar("computador_digitar", { texto: "x" });
    expect(resultado).toEqual({ erro: true, conteudo: [{ tipo: "texto", texto: "O usuário negou esta ação." }] });
  });

  it("comando inválido vira erro sem chegar ao controle", async () => {
    const { chamar, comandos } = montar(() => Promise.resolve({}));
    const resultado = await chamar("computador_mover_mouse", { x: -5, y: 0 });
    expect(resultado.erro).toBe(true);
    expect(comandos).toHaveLength(0);
  });
});
