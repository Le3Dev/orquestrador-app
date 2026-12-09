import { beforeEach, describe, expect, it, vi } from "vitest";

import { ContaDoClaude } from "./ContaDoClaude";
import { ErroDeContaDoClaude } from "./ErroDeContaDoClaude";
import {
  AutenticacaoDoClaude,
  RepositorioDeContasDoClaude,
  ServicoDeContasDoClaude,
  StatusDeAutenticacao,
} from "./ServicoDeContasDoClaude";

const AGORA = new Date("2026-12-04T12:00:00Z");
const MINUTO = 60_000;

class RepositorioEmMemoria implements RepositorioDeContasDoClaude {
  readonly esgotadas = new Map<ContaDoClaude, string>();
  pastaDeConfiguracao = (conta: ContaDoClaude): string => `/dados/contas-do-claude/${conta}`;
  esgotadaAte = (conta: ContaDoClaude): string | null => this.esgotadas.get(conta) ?? null;
  async registrarEsgotada(conta: ContaDoClaude, ate: string): Promise<void> {
    this.esgotadas.set(conta, ate);
  }
  async limparEsgotada(conta: ContaDoClaude): Promise<void> {
    this.esgotadas.delete(conta);
  }
}

const logada = (email: string): StatusDeAutenticacao => ({ conectada: true, email, plano: "max" });
const deslogada: StatusDeAutenticacao = { conectada: false, email: null, plano: null };

describe("ServicoDeContasDoClaude", () => {
  let repositorio: RepositorioEmMemoria;
  let status: Record<ContaDoClaude, StatusDeAutenticacao>;
  let autenticacao: AutenticacaoDoClaude & { statusLidos: string[]; logins: string[]; saidas: string[] };
  let agoraMs: number;
  let servico: ServicoDeContasDoClaude;

  const em = (minutos: number): string => new Date(AGORA.getTime() + minutos * MINUTO).toISOString();

  beforeEach(() => {
    repositorio = new RepositorioEmMemoria();
    status = { principal: logada("p@x.com"), secundaria: logada("s@x.com") };
    agoraMs = AGORA.getTime();
    const doTeste = {
      statusLidos: [] as string[],
      logins: [] as string[],
      saidas: [] as string[],
      status: async (pasta: string): Promise<StatusDeAutenticacao> => {
        doTeste.statusLidos.push(pasta);
        return status[pasta.endsWith("/principal") ? "principal" : "secundaria"];
      },
      iniciarLogin: async (pasta: string): Promise<void> => {
        doTeste.logins.push(pasta);
      },
      sair: async (pasta: string): Promise<void> => {
        doTeste.saidas.push(pasta);
      },
    };
    autenticacao = doTeste;
    servico = new ServicoDeContasDoClaude(autenticacao, repositorio, () => new Date(agoraMs));
  });

  it("lista as duas contas com e-mail, plano e até quando estão esgotadas", async () => {
    repositorio.esgotadas.set("principal", em(30));
    status.secundaria = deslogada;

    expect(await servico.listar()).toEqual([
      { id: "principal", rotulo: "Principal", conectada: true, email: "p@x.com", plano: "max", esgotadaAte: em(30) },
      { id: "secundaria", rotulo: "Secundária", conectada: false, email: null, plano: null, esgotadaAte: null },
    ]);
  });

  it("um horário de esgotada que já passou vale como conta livre", async () => {
    repositorio.esgotadas.set("principal", em(30));
    expect(servico.esgotadaAte("principal")).toBe(em(30));
    agoraMs += 31 * MINUTO;
    expect(servico.esgotadaAte("principal")).toBeNull();
  });

  describe("escolherParaPedidoNovo", () => {
    it("a principal, quando conectada e livre", async () => {
      expect(await servico.escolherParaPedidoNovo(AGORA)).toEqual({
        id: "principal",
        pastaDeConfiguracao: "/dados/contas-do-claude/principal",
      });
    });

    it("a secundária enquanto a principal está esgotada, e a principal volta quando a renovação passa", async () => {
      repositorio.esgotadas.set("principal", em(30));
      expect((await servico.escolherParaPedidoNovo(AGORA))?.id).toBe("secundaria");
      expect((await servico.escolherParaPedidoNovo(new Date(AGORA.getTime() + 31 * MINUTO)))?.id).toBe("principal");
    });

    it("só a conectada atende; sem nenhuma conectada, devolve nulo (login padrão da máquina)", async () => {
      status.principal = deslogada;
      expect((await servico.escolherParaPedidoNovo(AGORA))?.id).toBe("secundaria");
      status.secundaria = deslogada;
      servico = new ServicoDeContasDoClaude(autenticacao, repositorio, () => AGORA);
      expect(await servico.escolherParaPedidoNovo(AGORA)).toBeNull();
    });

    it("com as duas esgotadas, tenta a principal (o pedido espera como sempre)", async () => {
      repositorio.esgotadas.set("principal", em(30));
      repositorio.esgotadas.set("secundaria", em(90));
      expect((await servico.escolherParaPedidoNovo(AGORA))?.id).toBe("principal");
    });
  });

  describe("troca por limite", () => {
    it("alternativaA: a outra conta conectada, livre e ainda não tentada", async () => {
      expect((await servico.alternativaA("principal", ["principal"], AGORA))?.id).toBe("secundaria");
      expect(await servico.alternativaA("principal", ["principal", "secundaria"], AGORA)).toBeNull();
      repositorio.esgotadas.set("secundaria", em(10));
      expect(await servico.alternativaA("principal", ["principal"], AGORA)).toBeNull();
      repositorio.esgotadas.clear();
      status.secundaria = deslogada;
      servico = new ServicoDeContasDoClaude(autenticacao, repositorio, () => AGORA);
      expect(await servico.alternativaA("principal", ["principal"], AGORA)).toBeNull();
    });

    it("registrarEsgotada guarda o horário; sem horário (ou ilegível), não guarda nada", async () => {
      await servico.registrarEsgotada("principal", null);
      await servico.registrarEsgotada("principal", "ontem");
      expect(repositorio.esgotadas.size).toBe(0);
      await servico.registrarEsgotada("principal", em(45));
      expect(repositorio.esgotadas.get("principal")).toBe(em(45));
    });

    it("registrarRespostaBoa limpa o limite guardado", async () => {
      repositorio.esgotadas.set("principal", em(45));
      await servico.registrarRespostaBoa("principal");
      expect(repositorio.esgotadas.has("principal")).toBe(false);
    });

    it("primeiraLiberacao: só há horário quando TODAS as contas conectadas estão esgotadas com horário", async () => {
      expect(await servico.primeiraLiberacao(AGORA)).toBeNull();
      repositorio.esgotadas.set("principal", em(60));
      expect(await servico.primeiraLiberacao(AGORA)).toBeNull();
      repositorio.esgotadas.set("secundaria", em(20));
      expect(await servico.primeiraLiberacao(AGORA)).toBe(em(20));
    });
  });

  describe("entrar e sair", () => {
    it("entrar dispara o login da conta; sair faz logout, esquece o limite e devolve a situação nova", async () => {
      await servico.entrar("secundaria");
      expect(autenticacao.logins).toEqual(["/dados/contas-do-claude/secundaria"]);

      repositorio.esgotadas.set("principal", em(30));
      status.principal = deslogada;
      const situacao = await servico.sair("principal");
      expect(autenticacao.saidas).toEqual(["/dados/contas-do-claude/principal"]);
      expect(situacao).toMatchObject({ id: "principal", conectada: false, esgotadaAte: null });
    });

    it("falha do CLI vira erro claro para o usuário", async () => {
      autenticacao.iniciarLogin = vi.fn().mockRejectedValue(new Error("ENOENT"));
      await expect(servico.entrar("principal")).rejects.toThrow(/Não foi possível abrir o login da conta principal: ENOENT/);
      autenticacao.sair = vi.fn().mockRejectedValue(new Error("travou"));
      await expect(servico.sair("principal")).rejects.toBeInstanceOf(ErroDeContaDoClaude);
    });

    it("contaDe recusa um id que não é principal nem secundaria", () => {
      expect(servico.contaDe("principal")).toBe("principal");
      expect(() => servico.contaDe("terciaria")).toThrow(ErroDeContaDoClaude);
    });
  });

  describe("status guardado", () => {
    /** Leituras que o teste termina quando quiser, na ordem em que foram pedidas. */
    const leiturasPendentes = (): Array<{ pasta: string; concluir: (s: StatusDeAutenticacao) => void; falhar: (e: Error) => void }> => {
      const pendentes: Array<{ pasta: string; concluir: (s: StatusDeAutenticacao) => void; falhar: (e: Error) => void }> = [];
      autenticacao.status = (pasta) =>
        new Promise<StatusDeAutenticacao>((concluir, falhar) => {
          pendentes.push({ pasta, concluir, falhar });
        });
      return pendentes;
    };
    const assentar = (): Promise<void> => new Promise((resolver) => setTimeout(resolver, 0));

    it("com status guardado, o pedido usa o guardado e não relê", async () => {
      await servico.escolherParaPedidoNovo(AGORA);
      await servico.escolherParaPedidoNovo(AGORA);
      await assentar();
      expect(autenticacao.statusLidos).toHaveLength(2);
    });

    it("por mais antigo que seja o guardado, o pedido não dispara releitura; só a listagem relê", async () => {
      await servico.escolherParaPedidoNovo(AGORA);
      agoraMs += 24 * 60 * MINUTO;
      status.principal = deslogada;
      const pendentes = leiturasPendentes();

      // A conta saiu por fora do app, mas o pedido segue com o guardado e nenhum processo é lançado.
      expect((await servico.escolherParaPedidoNovo(AGORA))?.id).toBe("principal");
      expect(await servico.alternativaA("principal", [], AGORA)).toMatchObject({ id: "secundaria" });
      expect(await servico.primeiraLiberacao(AGORA)).toBeNull();
      await assentar();
      expect(pendentes).toHaveLength(0);

      // A tela de contas relê, e o pedido seguinte já vê o novo status.
      const lista = servico.listar();
      await assentar();
      expect(pendentes).toHaveLength(2);
      pendentes.find((leitura) => leitura.pasta.endsWith("/principal"))?.concluir(deslogada);
      pendentes.find((leitura) => leitura.pasta.endsWith("/secundaria"))?.concluir(logada("s@x.com"));
      expect((await lista)[0]).toMatchObject({ id: "principal", conectada: false });
      expect((await servico.escolherParaPedidoNovo(AGORA))?.id).toBe("secundaria");
      await assentar();
      expect(pendentes).toHaveLength(2);
    });

    it("o pedido que chega durante o aquecimento espera a mesma leitura, sem outro processo", async () => {
      const pendentes = leiturasPendentes();
      servico.aquecerStatus();
      const pedido = servico.escolherParaPedidoNovo(AGORA);
      await assentar();
      expect(pendentes).toHaveLength(2);

      pendentes.forEach((leitura) => leitura.concluir(logada("x@x.com")));
      expect((await pedido)?.id).toBe("principal");
      expect(pendentes).toHaveLength(2);
    });

    it("leituras simultâneas da mesma conta compartilham um processo só", async () => {
      const pendentes = leiturasPendentes();
      const pedidos = Promise.all([
        servico.escolherParaPedidoNovo(AGORA),
        servico.escolherParaPedidoNovo(AGORA),
        servico.listar(),
      ]);
      await assentar();
      expect(pendentes).toHaveLength(2);

      pendentes.forEach((leitura) => leitura.concluir(logada("x@x.com")));
      const [primeiro, segundo, lista] = await pedidos;
      expect(primeiro?.id).toBe("principal");
      expect(segundo?.id).toBe("principal");
      expect(lista).toHaveLength(2);
      expect(pendentes).toHaveLength(2);
    });

    it("a releitura da listagem que falha mantém o guardado para o pedido", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      await servico.escolherParaPedidoNovo(AGORA);
      autenticacao.status = async () => {
        throw new Error("sem claude");
      };

      const lista = await servico.listar();
      expect(lista[0]).toMatchObject({ id: "principal", conectada: false });
      expect((await servico.escolherParaPedidoNovo(AGORA))?.id).toBe("principal");
    });

    it("listar sempre relê de verdade, mesmo com status guardado", async () => {
      await servico.listar();
      status.principal = deslogada;
      const lista = await servico.listar();
      expect(autenticacao.statusLidos).toHaveLength(4);
      expect(lista[0]).toMatchObject({ id: "principal", conectada: false });
    });

    it("aquecerStatus lê as contas em segundo plano, e o primeiro pedido não dispara outro processo", async () => {
      servico.aquecerStatus();
      await assentar();
      expect(autenticacao.statusLidos).toHaveLength(2);
      expect((await servico.escolherParaPedidoNovo(AGORA))?.id).toBe("principal");
      expect(autenticacao.statusLidos).toHaveLength(2);
    });

    it("aquecerStatus não lança quando a leitura falha", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      autenticacao.status = async () => {
        throw new Error("sem claude");
      };
      expect(() => servico.aquecerStatus()).not.toThrow();
      await assentar();
      expect(await servico.escolherParaPedidoNovo(AGORA)).toBeNull();
    });

    it("uma leitura em andamento não regrava o status por cima de um entrar feito no meio", async () => {
      const pendentes = leiturasPendentes();
      const antiga = servico.escolherParaPedidoNovo(AGORA);
      await assentar();
      await servico.entrar("principal");

      // A leitura de antes do login termina (deslogada), mas não é guardada: o pedido seguinte lê de novo.
      pendentes.forEach((leitura) => leitura.concluir(deslogada));
      await antiga;
      const seguinte = servico.escolherParaPedidoNovo(AGORA);
      await assentar();
      expect(pendentes).toHaveLength(3);
      pendentes[2]?.concluir(logada("p@x.com"));
      expect((await seguinte)?.id).toBe("principal");
    });
  });

  it("não conseguir ler o status vale como conta desconectada (e o pedido segue)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    autenticacao.status = async () => {
      throw new Error("sem claude");
    };
    expect(await servico.escolherParaPedidoNovo(AGORA)).toBeNull();
  });
});
