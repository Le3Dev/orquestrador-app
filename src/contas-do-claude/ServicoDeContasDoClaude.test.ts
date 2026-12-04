import { beforeEach, describe, expect, it, vi } from "vitest";

import { ContaDoClaude } from "./ContaDoClaude";
import { ErroDeContaDoClaude } from "./ErroDeContaDoClaude";
import {
  AutenticacaoDoClaude,
  RepositorioDeContasDoClaude,
  ServicoDeContasDoClaude,
  StatusDeAutenticacao,
  VALIDADE_DO_STATUS_DA_CONTA_MS,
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

  it("guarda o status por um tempo (o pedido não espera um processo a cada mensagem) e o relê depois", async () => {
    await servico.escolherParaPedidoNovo(AGORA);
    await servico.escolherParaPedidoNovo(AGORA);
    expect(autenticacao.statusLidos).toHaveLength(2);

    agoraMs += VALIDADE_DO_STATUS_DA_CONTA_MS + 1;
    await servico.escolherParaPedidoNovo(AGORA);
    expect(autenticacao.statusLidos).toHaveLength(4);
  });

  it("não conseguir ler o status vale como conta desconectada (e o pedido segue)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    autenticacao.status = async () => {
      throw new Error("sem claude");
    };
    expect(await servico.escolherParaPedidoNovo(AGORA)).toBeNull();
  });
});
