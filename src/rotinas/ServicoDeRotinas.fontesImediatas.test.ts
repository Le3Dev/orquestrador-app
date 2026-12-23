import { afterEach, describe, expect, it } from "vitest";

import { AvisoNoCelularDasRotinas, textoDoAviso } from "./AvisoNoCelularDasRotinas";
import { ContextoDoServico, esvaziarFilas, eventoDeTeste, inicioDosTestes, montarContextoDoServico, PublicadorEmLista, rotinaDeTeste } from "./duplasDeTeste";
import { EventoExterno } from "./EventoExterno";
import { Gatilho, MENSAGEM_DE_PALAVRA_CHAVE_OBRIGATORIA, MENSAGEM_DE_PASTA_INVALIDA } from "./Gatilho";
import { ServicoDeRotinas } from "./ServicoDeRotinas";
import type { CanalDoCelular } from "../telegram/CanalDoCelular";

let contexto: ContextoDoServico;

afterEach(async () => {
  await contexto?.servico.interromperEmAndamento();
});

function mensagemDoTelegram(texto: string): EventoExterno {
  return eventoDeTeste(inicioDosTestes(), 0, { fonte: "telegram", tipo: "mensagem", id: "1/1", titulo: null, texto, repositorio: null, url: null });
}

function emailDoGmail(extras: { autor?: string; titulo?: string } = {}): EventoExterno {
  return eventoDeTeste(inicioDosTestes(), 0, {
    fonte: "gmail",
    tipo: "email-recebido",
    id: "abc",
    titulo: extras.titulo ?? "Seu boleto de dezembro",
    autor: extras.autor ?? "Banco <cobranca@banco.com.br>",
    texto: "Anexos: boleto.pdf",
    repositorio: null,
  });
}

describe("Gatilho: Gmail, pasta e Telegram", () => {
  it("Gmail: remetente e assunto valem como 'contém', sem diferenciar maiúsculas", () => {
    const gatilho = Gatilho.criar({
      tipo: "evento",
      fonte: "gmail",
      evento: "email-recebido",
      filtro: { remetente: "BANCO.com", assuntoContem: "boleto", comAnexoPdf: true },
    });

    expect(gatilho.dadosDoEvento()?.filtro).toEqual({ remetente: "BANCO.com", assuntoContem: "boleto", comAnexoPdf: true, ignorarMinhasMensagens: true });
    expect(gatilho.aceita(emailDoGmail())).toBe(true);
    expect(gatilho.aceita(emailDoGmail({ autor: "loja@outra.com" }))).toBe(false);
    expect(gatilho.aceita(emailDoGmail({ titulo: "Promoção" }))).toBe(false);
  });

  it("pasta: exige o caminho completo e normaliza as extensões; aceita só as extensões pedidas", () => {
    expect(() => Gatilho.criar({ tipo: "evento", fonte: "pasta", evento: "arquivo-novo", filtro: {} })).toThrow(MENSAGEM_DE_PASTA_INVALIDA);
    expect(() => Gatilho.criar({ tipo: "evento", fonte: "pasta", evento: "arquivo-novo", filtro: { pasta: "Downloads" } })).toThrow(MENSAGEM_DE_PASTA_INVALIDA);

    const gatilho = Gatilho.criar({ tipo: "evento", fonte: "pasta", evento: "arquivo-novo", filtro: { pasta: "C:\\Users\\eu\\Downloads", extensoes: [".PDF", "pdf"] } });
    expect(gatilho.dadosDoEvento()?.filtro.extensoes).toEqual(["pdf"]);
    const arquivo = (nome: string) => eventoDeTeste(inicioDosTestes(), 0, { fonte: "pasta", tipo: "arquivo-novo", titulo: nome, repositorio: null });
    expect(gatilho.aceita(arquivo("Boleto.PDF"))).toBe(true);
    expect(gatilho.aceita(arquivo("foto.jpg"))).toBe(false);
  });

  it("Telegram: a palavra-chave é obrigatória", () => {
    expect(() => Gatilho.criar({ tipo: "evento", fonte: "telegram", evento: "mensagem", filtro: {} })).toThrow(MENSAGEM_DE_PALAVRA_CHAVE_OBRIGATORIA);
  });
});

describe("ServicoDeRotinas.receberEvento", () => {
  it("dispara na hora as rotinas ativas que aceitam o evento e conta o que houve", async () => {
    contexto = montarContextoDoServico();
    const rotina = await contexto.servico.criar(
      rotinaDeTeste({ nome: "Boletos", gatilho: { tipo: "evento", fonte: "telegram", evento: "mensagem", filtro: { palavraChave: "boletos" } } }),
    );

    expect(await contexto.servico.receberEvento(mensagemDoTelegram("bom dia"))).toEqual([]);
    const disparos = await contexto.servico.receberEvento(mensagemDoTelegram("Organize os BOLETOS de hoje"));
    await esvaziarFilas();

    expect(disparos).toEqual([{ rotinaId: rotina.id, rotinaNome: "Boletos", comecou: true, motivo: null }]);
    expect(contexto.executor.pedidos[0]?.texto).toContain("Organize os BOLETOS de hoje");

    // A anterior ainda roda: a segunda mensagem é recebida, mas fica sem execução.
    const [segundo] = await contexto.servico.receberEvento(mensagemDoTelegram("boletos de novo"));
    expect(segundo?.comecou).toBe(false);
    expect(segundo?.motivo).toContain("em andamento");
  });

  it("recusa criar a rotina de pasta quando a pasta não existe", async () => {
    contexto = montarContextoDoServico();
    const servico = new ServicoDeRotinas({
      repositorioDeRotinas: contexto.repositorio,
      repositorioDeExecucoes: contexto.repositorio,
      executor: contexto.executor,
      publicador: contexto.publicador,
      controle: contexto.controle,
      temporizador: contexto.relogio,
      gerarId: () => "rot-pasta",
      agora: contexto.relogio.agora,
      pastaExiste: async (caminho) => caminho === "/existe",
    });
    const gatilho = (pasta: string) => ({ tipo: "evento" as const, fonte: "pasta" as const, evento: "arquivo-novo" as const, filtro: { pasta } });

    await expect(servico.criar(rotinaDeTeste({ gatilho: gatilho("/nao/existe") }))).rejects.toThrow("não existe");
    await expect(servico.criar(rotinaDeTeste({ gatilho: gatilho("/existe") }))).resolves.toBeDefined();
  });
});

class CelularFalso implements CanalDoCelular {
  readonly nome = "Telegram";
  conectado = true;
  readonly enviados: { texto: string; caminho?: string | undefined }[] = [];
  estaConectado(): boolean {
    return this.conectado;
  }
  async enviarAoCelular(texto: string, caminhoDoArquivo?: string): Promise<void> {
    this.enviados.push({ texto, caminho: caminhoDoArquivo });
  }
}

describe("AvisoNoCelularDasRotinas (avisarNoTelegram)", () => {
  function montar(celular: CelularFalso | null) {
    const telas = new PublicadorEmLista();
    const base = montarContextoDoServico();
    const aviso = new AvisoNoCelularDasRotinas({
      publicador: telas,
      repositorioDeRotinas: base.repositorio,
      arquivosNovos: async () => ["/saida/relatorio.pdf"],
    });
    aviso.definirCanal(celular);
    // O serviço publica pelo aviso, que repassa tudo às telas.
    const servico = new ServicoDeRotinas({
      repositorioDeRotinas: base.repositorio,
      repositorioDeExecucoes: base.repositorio,
      executor: base.executor,
      publicador: aviso,
      controle: base.controle,
      temporizador: base.relogio,
      gerarId: (() => {
        let numero = 0;
        return () => `av-${++numero}`;
      })(),
      agora: base.relogio.agora,
    });
    contexto = { ...base, servico, publicador: telas };
    return { aviso, servico, telas };
  }

  it("com Telegram: manda o resumo e os arquivos novos ao terminar", async () => {
    const celular = new CelularFalso();
    const { aviso, servico, telas } = montar(celular);
    contexto.executor.prepararRespostas({ situacao: "concluido", resposta: "Salvei o boleto em Contas/2026." });
    const rotina = await servico.criar(rotinaDeTeste({ nome: "Boletos", avisarNoTelegram: true }));

    await servico.executarAgora(rotina.id);
    await esvaziarFilas();
    await aviso.aguardarAvisos();

    expect(telas.tipos).toContain("execucao_encerrada");
    expect(celular.enviados).toEqual([
      { texto: "Automação 'Boletos' terminou: Salvei o boleto em Contas/2026.", caminho: undefined },
      { texto: "", caminho: "/saida/relatorio.pdf" },
    ]);
  });

  it("sem Telegram conectado: não falha a execução, só registra", async () => {
    const celular = new CelularFalso();
    celular.conectado = false;
    const { aviso, servico } = montar(celular);
    contexto.executor.prepararRespostas({ situacao: "falhou", motivo: "sem internet" });
    const rotina = await servico.criar(rotinaDeTeste({ nome: "Boletos", avisarNoTelegram: true }));

    await servico.executarAgora(rotina.id);
    await esvaziarFilas();
    await aviso.aguardarAvisos();

    expect(celular.enviados).toEqual([]);
    expect(servico.listarExecucoes(rotina.id)[0]?.situacao).toBe("falhou");
  });

  it("rotina sem avisarNoTelegram não manda nada", async () => {
    const celular = new CelularFalso();
    const { aviso, servico } = montar(celular);
    contexto.executor.prepararRespostas({ situacao: "concluido", resposta: "ok" });
    const rotina = await servico.criar(rotinaDeTeste());

    await servico.executarAgora(rotina.id);
    await esvaziarFilas();
    await aviso.aguardarAvisos();

    expect(celular.enviados).toEqual([]);
  });

  it("o texto do aviso fala da falha em linguagem simples", () => {
    const execucao = {
      id: "e",
      rotinaId: "r",
      rotinaNome: "Boletos",
      origem: "manual" as const,
      situacao: "falhou" as const,
      etapaAtual: null,
      etapas: [],
      resultados: [],
      iniciadaEm: inicioDosTestes().toISOString(),
      encerradaEm: null,
      motivo: "sem internet",
      pendencia: null,
      evento: null,
    };
    expect(textoDoAviso(execucao)).toBe("Automação 'Boletos' não deu certo: sem internet");
  });
});
