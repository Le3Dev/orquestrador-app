import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { ErroDoTelegram } from "./ErroDoTelegram";
import { ErroDaBotApi } from "./FachadaDaBotApiDoTelegram";
import {
  ArquivosFalsos,
  AssistenteFalso,
  BOT,
  BotFalso,
  mensagem,
  RepositorioEmMemoria,
  TOKEN,
  toque,
  voz,
} from "./falsosDoTelegram.test-utils";
import { FilaDeTranscricoes } from "./FilaDeTranscricoes";
import { TEXTOS } from "./MensagensDoTelegram";
import { ServicoDoTelegram } from "./ServicoDoTelegram";
import { VALIDADE_DO_CODIGO_EM_MS } from "./VinculoDoTelegram";

const PESSOA = 555;
const OUTRA = 777;

describe("ServicoDoTelegram", () => {
  let bot: BotFalso;
  let repositorio: RepositorioEmMemoria;
  let assistente: AssistenteFalso;
  let arquivos: ArquivosFalsos;
  let transcricoes: FilaDeTranscricoes;
  let agora: Date;
  let codigos: number;
  let lidos: string[];

  function criar(): ServicoDoTelegram {
    return new ServicoDoTelegram({
      repositorio,
      bot,
      assistente,
      arquivos,
      transcricoes,
      gerarCodigo: () => `codigo-${++codigos}`,
      agora: () => agora,
      lerArquivo: async (caminho) => {
        lidos.push(caminho);
        return new Uint8Array(10);
      },
      intervaloDoDigitandoEmMs: 0,
    });
  }

  async function conectado(): Promise<ServicoDoTelegram> {
    const servico = criar();
    await servico.salvarToken(TOKEN);
    await servico.receber([mensagem(PESSOA, "/start codigo-1")]);
    bot.chamadas = [];
    return servico;
  }

  beforeEach(() => {
    bot = new BotFalso();
    repositorio = new RepositorioEmMemoria();
    assistente = new AssistenteFalso();
    arquivos = new ArquivosFalsos();
    transcricoes = new FilaDeTranscricoes(() => "audio-1", 5_000);
    agora = new Date("2026-12-23T10:00:00Z");
    codigos = 0;
    lidos = [];
  });

  describe("conexão e pareamento", () => {
    it("valida o token, guarda e mostra o link de pareamento com o código", async () => {
      const servico = criar();
      const estado = await servico.salvarToken(`  ${TOKEN}  `);
      expect(estado).toEqual({
        situacao: "aguardando-pareamento",
        nomeDoBot: `@${BOT.usuario}`,
        codigo: "codigo-1",
        linkDePareamento: `https://t.me/${BOT.usuario}?start=codigo-1`,
      });
      expect(repositorio.token).toBe(TOKEN);
      expect(bot.token).toBe(TOKEN);
      expect(JSON.stringify(estado)).not.toContain(TOKEN);
    });

    it("recusa token fora do formato sem chamar o Telegram, e token recusado pelo Telegram", async () => {
      const servico = criar();
      await expect(servico.salvarToken("abc")).rejects.toMatchObject({ motivo: "dados_invalidos" });
      bot.falhaDoGetMe = new ErroDaBotApi("token_recusado", "x", 401);
      await expect(servico.salvarToken(TOKEN)).rejects.toMatchObject({ motivo: "token_recusado" });
      bot.falhaDoGetMe = new ErroDaBotApi("rede", "x");
      await expect(servico.salvarToken(TOKEN)).rejects.toMatchObject({ motivo: "sem_conexao" });
      expect(servico.estado().situacao).toBe("desconectado");
    });

    it("código certo vincula a conversa", async () => {
      const servico = criar();
      await servico.salvarToken(TOKEN);
      await servico.receber([mensagem(PESSOA, "/start codigo-1", { nome: "Ana" })]);
      expect(bot.textos(PESSOA)).toEqual([TEXTOS.conectado]);
      expect(servico.estado()).toEqual({ situacao: "conectado", nomeDoBot: `@${BOT.usuario}`, contaVinculada: "Ana" });
      expect(servico.estaConectado()).toBe(true);
    });

    it("código errado não vincula", async () => {
      const servico = criar();
      await servico.salvarToken(TOKEN);
      await servico.receber([mensagem(PESSOA, "/start chute")]);
      expect(bot.textos(PESSOA)).toEqual([TEXTOS.codigoInvalido]);
      expect(servico.estado().situacao).toBe("aguardando-pareamento");
    });

    it("código expirado não vincula e some do estado", async () => {
      const servico = criar();
      await servico.salvarToken(TOKEN);
      agora = new Date(agora.getTime() + VALIDADE_DO_CODIGO_EM_MS + 1);
      expect(servico.estado().linkDePareamento).toBeUndefined();
      await servico.receber([mensagem(PESSOA, "/start codigo-1")]);
      expect(bot.textos(PESSOA)).toEqual([TEXTOS.codigoExpirado]);
      expect(servico.estado().situacao).toBe("aguardando-pareamento");
      const novo = await servico.gerarNovoCodigo();
      expect(novo.codigo).toBe("codigo-2");
    });

    it("código reutilizado por outra conversa é recusado; a primeira continua vinculada", async () => {
      const servico = await conectado();
      await servico.receber([mensagem(OUTRA, "/start codigo-1")]);
      await servico.receber([mensagem(PESSOA, "/start codigo-1")]);
      expect(bot.textos(OUTRA)).toEqual([TEXTOS.naoAutorizado]);
      expect(bot.textos(PESSOA)).toEqual([TEXTOS.jaConectado]);
      expect(servico.estado().contaVinculada).toBe("Ana");
    });

    it("conversa não autorizada recebe recusa e não chega ao Assistente", async () => {
      const servico = await conectado();
      await servico.receber([mensagem(OUTRA, "apaga tudo"), toque(OUTRA, "plano:aprovar:1")]);
      await servico.aguardarPedidos();
      expect(bot.textos(OUTRA)).toEqual([TEXTOS.naoAutorizado]);
      expect(bot.chamadas).toContainEqual({ metodo: "responderToque", toqueId: expect.any(String), texto: TEXTOS.naoAutorizado });
      expect(assistente.pedidos).toEqual([]);
    });

    it("grupos são recusados mesmo com o código certo", async () => {
      const servico = criar();
      await servico.salvarToken(TOKEN);
      await servico.receber([mensagem(-100, "/start codigo-1", { tipo: "group" })]);
      expect(bot.textos(-100)).toEqual([TEXTOS.naoAutorizado]);
      expect(servico.estado().situacao).toBe("aguardando-pareamento");
    });

    it("antes do pareamento, mensagens comuns recebem as instruções", async () => {
      const servico = criar();
      await servico.salvarToken(TOKEN);
      await servico.receber([mensagem(PESSOA, "oi")]);
      expect(bot.textos(PESSOA)).toEqual([TEXTOS.semPareamento]);
    });

    it("desconectar apaga o token e o vínculo", async () => {
      const servico = await conectado();
      const ouvinte = vi.fn();
      servico.aoMudarConexao(ouvinte);
      await servico.desconectar();
      expect(servico.estado()).toEqual({ situacao: "desconectado" });
      expect(repositorio.token).toBeNull();
      expect(bot.token).toBeNull();
      expect(ouvinte).toHaveBeenCalledOnce();
    });

    it("token recusado na busca vira erro e para a vigia", async () => {
      const servico = await conectado();
      servico.registrarFalhaDaBusca(new ErroDaBotApi("token_recusado", "x", 401));
      expect(servico.estado().situacao).toBe("erro");
      expect(servico.temBot()).toBe(false);
      servico.registrarFalhaDaBusca(null);
      expect(servico.estado().situacao).toBe("erro");
    });
  });

  describe("idempotência", () => {
    it("o mesmo update_id não é processado duas vezes e o deslocamento avança", async () => {
      const servico = await conectado();
      const pedido = mensagem(PESSOA, "faz a planilha");
      await servico.receber([pedido]);
      await servico.receber([pedido]);
      await servico.aguardarPedidos();
      expect(assistente.pedidos).toEqual(["faz a planilha"]);
      expect(servico.deslocamento()).toBe(pedido.update_id + 1);
      expect(repositorio.dados?.ultimaAtualizacao).toBe(pedido.update_id);
    });

    it("o deslocamento sobrevive a um novo serviço (reinício do app)", async () => {
      const servico = await conectado();
      const pedido = mensagem(PESSOA, "faz a planilha");
      await servico.receber([pedido]);
      await servico.aguardarPedidos();
      const depois = criar();
      await depois.receber([pedido]);
      await depois.aguardarPedidos();
      expect(assistente.pedidos).toEqual(["faz a planilha"]);
      expect(depois.estado().situacao).toBe("conectado");
    });
  });

  describe("interceptadores (automações pela palavra-chave)", () => {
    it("a mensagem consumida recebe a resposta do interceptador e não vira pedido", async () => {
      const servico = await conectado();
      const vistas: string[] = [];
      servico.aoReceberMensagem(async ({ texto }) => {
        vistas.push(texto);
        return texto.includes("boletos") ? "Começando a automação 'Boletos'…" : null;
      });

      await servico.receber([mensagem(PESSOA, "organiza os boletos")]);
      await servico.aguardarPedidos();

      expect(vistas).toEqual(["organiza os boletos"]);
      expect(assistente.pedidos).toEqual([]);
      expect(bot.textos(PESSOA)).toEqual(["Começando a automação 'Boletos'…"]);
    });

    it("mensagem que não casa (ou interceptador que falha) segue como pedido ao Assistente", async () => {
      const servico = await conectado();
      servico.aoReceberMensagem(async () => {
        throw new Error("quebrou");
      });
      const tirar = servico.aoReceberMensagem(async () => null);

      await servico.receber([mensagem(PESSOA, "faz a planilha")]);
      await servico.aguardarPedidos();
      tirar();

      expect(assistente.pedidos).toEqual(["faz a planilha"]);
    });
  });

  describe("pedidos", () => {
    it("pedido de texto vai ao Assistente e a resposta volta com os arquivos novos", async () => {
      const servico = await conectado();
      arquivos.novos = [path.resolve("Documents", "comprovantes.xlsx")];
      await servico.receber([mensagem(PESSOA, "organiza meus comprovantes de dezembro")]);
      await servico.aguardarPedidos();
      expect(assistente.criados).toBe(1);
      expect(repositorio.dados?.assistenteId).toBe("assistente-1");
      expect(assistente.pedidos).toEqual(["organiza meus comprovantes de dezembro"]);
      expect(bot.textos(PESSOA)).toEqual([TEXTOS.trabalhando, "Feito: organiza meus comprovantes de dezembro"]);
      expect(bot.chamadas).toContainEqual({ metodo: "enviarDocumento", chatId: PESSOA, nome: "comprovantes.xlsx", tamanho: 10 });
      expect(bot.digitando).toBeGreaterThan(0);
    });

    it("os pedidos são atendidos um de cada vez, na ordem", async () => {
      const servico = await conectado();
      let liberar: () => void = () => undefined;
      assistente.roteiro = (texto) =>
        texto === "primeiro"
          ? new Promise((resolver) => {
              liberar = () => resolver({ situacao: "concluido", resposta: "um" });
            })
          : Promise.resolve({ situacao: "concluido", resposta: "dois" });
      await servico.receber([mensagem(PESSOA, "primeiro"), mensagem(PESSOA, "segundo")]);
      await vi.waitFor(() => expect(assistente.pedidos).toEqual(["primeiro"]));
      liberar();
      await servico.aguardarPedidos();
      expect(assistente.pedidos).toEqual(["primeiro", "segundo"]);
    });

    it("resposta longa é dividida em mensagens de até 4096 caracteres", async () => {
      const servico = await conectado();
      const longa = Array.from({ length: 900 }, (_, i) => `linha ${i} do relatório`).join("\n");
      assistente.roteiro = async () => ({ situacao: "concluido", resposta: longa });
      await servico.receber([mensagem(PESSOA, "relatório")]);
      await servico.aguardarPedidos();
      const partes = bot.textos(PESSOA).slice(1);
      expect(partes.length).toBeGreaterThan(1);
      expect(partes.every((parte) => parte.length <= 4096)).toBe(true);
    });

    it("falha do Assistente vira mensagem clara", async () => {
      const servico = await conectado();
      assistente.roteiro = async () => ({ situacao: "falhou", motivo: "o limite de uso acabou." });
      await servico.receber([mensagem(PESSOA, "faz")]);
      await servico.aguardarPedidos();
      expect(bot.textos(PESSOA).at(-1)).toBe(TEXTOS.naoTerminou("o limite de uso acabou."));
    });

    it("erro inesperado não derruba a fila", async () => {
      const servico = await conectado();
      assistente.roteiro = async (texto) => {
        if (texto === "quebra") throw new Error("boom");
        return { situacao: "concluido", resposta: "ok" };
      };
      await servico.receber([mensagem(PESSOA, "quebra"), mensagem(PESSOA, "segue")]);
      await servico.aguardarPedidos();
      expect(bot.textos(PESSOA)).toContain(TEXTOS.falhaGeral);
      expect(bot.textos(PESSOA).at(-1)).toBe("ok");
    });
  });

  describe("plano com botões", () => {
    async function comPlano(): Promise<ServicoDoTelegram> {
      const servico = await conectado();
      assistente.roteiro = async () => ({ situacao: "plano_para_aprovacao", plano: "1. Ler os PDFs\n2. Montar a planilha" });
      await servico.receber([mensagem(PESSOA, "organiza")]);
      await servico.aguardarPedidos();
      return servico;
    }

    it("plano chega com os botões [Pode fazer] [Cancelar]", async () => {
      await comPlano();
      const comBotoes = bot.ultimaComBotoes();
      expect(comBotoes?.texto).toContain("2. Montar a planilha");
      expect(comBotoes?.botoes).toEqual([
        { texto: "Pode fazer", acao: "plano:aprovar:1" },
        { texto: "Cancelar", acao: "plano:cancelar:1" },
      ]);
    });

    it("Pode fazer aprova o plano, tira os botões e devolve o resultado", async () => {
      const servico = await comPlano();
      arquivos.novos = [path.resolve("Documents", "planilha.xlsx")];
      await servico.receber([toque(PESSOA, "plano:aprovar:1")]);
      await servico.aguardarPedidos();
      expect(assistente.aprovados).toBe(1);
      expect(bot.chamadas).toContainEqual({ metodo: "removerBotoes", chatId: PESSOA, mensagemId: expect.any(Number) });
      expect(bot.textos(PESSOA).slice(-2)).toEqual([TEXTOS.comecando, "Plano feito."]);
      expect(bot.chamadas).toContainEqual({ metodo: "enviarDocumento", chatId: PESSOA, nome: "planilha.xlsx", tamanho: 10 });
    });

    it("Cancelar descarta o plano; tocar de novo diz que já foi decidido", async () => {
      const servico = await comPlano();
      await servico.receber([toque(PESSOA, "plano:cancelar:1")]);
      await servico.receber([toque(PESSOA, "plano:aprovar:1")]);
      await servico.aguardarPedidos();
      expect(assistente.descartados).toBe(1);
      expect(assistente.aprovados).toBe(0);
      expect(bot.textos(PESSOA).at(-1)).toBe(TEXTOS.cancelado);
      expect(bot.chamadas).toContainEqual({ metodo: "responderToque", toqueId: expect.any(String), texto: TEXTOS.planoJaDecidido });
    });

    it("uma mensagem nova com o plano pendente descarta o plano e vira pedido", async () => {
      const servico = await comPlano();
      assistente.roteiro = async () => ({ situacao: "concluido", resposta: "feito do outro jeito" });
      await servico.receber([mensagem(PESSOA, "na verdade faz só a planilha")]);
      await servico.aguardarPedidos();
      expect(assistente.descartados).toBe(1);
      expect(bot.textos(PESSOA).at(-1)).toBe("feito do outro jeito");
    });
  });

  describe("voz", () => {
    it("baixa o áudio, espera a tela transcrever e manda o texto ao Assistente", async () => {
      const servico = await conectado();
      await servico.receber([voz(PESSOA)]);
      await vi.waitFor(() => expect(transcricoes.pendentes()).toEqual([{ id: "audio-1", tipoDeMidia: "audio/ogg" }]));
      expect(transcricoes.audio("audio-1")?.conteudo).toEqual(bot.audio);
      transcricoes.concluir("audio-1", " me manda a planilha ");
      await servico.aguardarPedidos();
      expect(assistente.pedidos).toEqual(["me manda a planilha"]);
      expect(bot.textos(PESSOA)[0]).toBe(TEXTOS.entendi("me manda a planilha"));
    });

    it("sem transcrição, pede o texto", async () => {
      const servico = await conectado();
      await servico.receber([voz(PESSOA)]);
      await vi.waitFor(() => expect(transcricoes.pendentes()).toHaveLength(1));
      transcricoes.falhar("audio-1");
      await servico.aguardarPedidos();
      expect(bot.textos(PESSOA)).toEqual([TEXTOS.audioIncompreensivel]);
      expect(assistente.pedidos).toEqual([]);
    });

    it("áudio longo demais pede algo mais curto sem baixar", async () => {
      const servico = await conectado();
      await servico.receber([voz(PESSOA, 3_600)]);
      await servico.aguardarPedidos();
      expect(bot.textos(PESSOA)).toEqual([TEXTOS.audioLongo]);
      expect(bot.chamadas.some((chamada) => chamada.metodo === "baixarArquivo")).toBe(false);
    });
  });

  describe("enviarAoTelegram", () => {
    it("manda texto e documento à conversa vinculada", async () => {
      const servico = await conectado();
      await servico.enviarAoCelular("Resumo da reunião", path.resolve("atas", "reuniao.md"));
      expect(bot.textos(PESSOA)).toEqual(["Resumo da reunião"]);
      expect(bot.chamadas).toContainEqual({ metodo: "enviarDocumento", chatId: PESSOA, nome: "reuniao.md", tamanho: 10 });
    });

    it("sem conversa vinculada, explica o que fazer", async () => {
      const servico = criar();
      await expect(servico.enviarAoTelegram("oi")).rejects.toBeInstanceOf(ErroDoTelegram);
      await expect(servico.enviarAoTelegram("oi")).rejects.toMatchObject({ motivo: "nao_conectado" });
    });

    it("recusa caminho relativo e mensagem vazia", async () => {
      const servico = await conectado();
      await expect(servico.enviarAoTelegram("oi", "relativo.txt")).rejects.toMatchObject({ motivo: "dados_invalidos" });
      await expect(servico.enviarAoTelegram("  ")).rejects.toMatchObject({ motivo: "dados_invalidos" });
      expect(lidos).toEqual([]);
    });
  });
});
