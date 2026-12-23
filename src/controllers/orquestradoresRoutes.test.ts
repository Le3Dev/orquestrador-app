import { once } from "node:events";
import { Server } from "node:http";
import { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import express from "express";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { registrarServicoDeIntegracoes, ServicoDeIntegracoes } from "../integracoes";
import { ArmazemDeAnexosEmArquivo } from "../infraestrutura/arquivos/ArmazemDeAnexosEmArquivo";
import { ExploradorDePastas } from "../infraestrutura/arquivos/ExploradorDePastas";
import { ControleDeExecucoesEmMemoria } from "../infraestrutura/execucoes/ControleDeExecucoesEmMemoria";
import { CanalDeEventos } from "../infraestrutura/sse/CanalDeEventos";
import { ConsumoDoTurno } from "../orquestracao/ConsumoDoTurno";
import { ConsultaDeEsforcoHerdado } from "../orquestracao/EsforcoDaMaquina";
import { EsforcoHerdado } from "../orquestracao/EsforcoHerdado";
import { EventoDeOrquestracao, EventoDoMotor, EventoRegistrado } from "../orquestracao/EventoDeOrquestracao";
import {
  PEDIDO_DE_COMMIT_AO_FINAL,
  REGRA_DOS_SERVIDORES_UNIX,
  REGRA_DOS_SERVIDORES_WINDOWS,
} from "../orquestracao/InstrucoesDoOrquestrador";
import { UsoDeTokens } from "../orquestracao/UsoDeTokens";
import { ehMotorEmbutido } from "../orquestracao/Motor";
import { MotorDeAgentes, PedidoDeTurno, ResultadoDoTurno } from "../orquestracao/MotorDeAgentes";
import { Orquestrador } from "../orquestracao/Orquestrador";
import { PastaDeTrabalho } from "../orquestracao/PastaDeTrabalho";
import { PreferenciasGlobais } from "../orquestracao/PreferenciasGlobais";
import { ConversaArquivada, RepositorioDeOrquestradores } from "../orquestracao/RepositorioDeOrquestradores";
import { RepositorioDePreferencias } from "../orquestracao/RepositorioDePreferencias";
import { ServicoDeOrquestracao } from "../orquestracao/ServicoDeOrquestracao";
import { ProntidaoDoMotor, ServicoDoMotorPadrao } from "../orquestracao/ServicoDoMotorPadrao";
import { criarOrquestradoresRoutes, MAXIMO_DE_ORQUESTRADORES_POR_CONEXAO } from "./orquestradoresRoutes";

/** Preferências globais em memória: `atuais` devolve o que o teste definiu. */
class PreferenciasEmMemoria implements RepositorioDePreferencias {
  preferencias = PreferenciasGlobais.vazias();
  atuais(): PreferenciasGlobais {
    return this.preferencias;
  }
  async salvar(preferencias: PreferenciasGlobais): Promise<void> {
    this.preferencias = preferencias;
  }
}

class RepositorioEmMemoria implements RepositorioDeOrquestradores {
  readonly orquestradores = new Map<string, Orquestrador>();
  readonly eventos: EventoRegistrado[] = [];

  listar(): readonly Orquestrador[] {
    return [...this.orquestradores.values()];
  }
  buscarPorId(id: string): Orquestrador | null {
    return this.orquestradores.get(id) ?? null;
  }
  async salvar(orquestrador: Orquestrador): Promise<void> {
    this.orquestradores.set(orquestrador.id, orquestrador);
  }
  async remover(id: string): Promise<void> {
    this.orquestradores.delete(id);
  }
  anexarEvento(_orquestradorId: string, evento: EventoDeOrquestracao): EventoRegistrado {
    const registrado = { ...evento, sequencia: this.eventos.length + 1, em: "agora" };
    this.eventos.push(registrado);
    return registrado;
  }
  arquivarConversa(orquestrador: Orquestrador, evento: EventoDeOrquestracao): ConversaArquivada {
    this.orquestradores.set(orquestrador.id, orquestrador);
    return { registrado: this.anexarEvento(orquestrador.id, evento), gravacao: Promise.resolve() };
  }
  lerEventos(): readonly EventoRegistrado[] {
    return this.eventos;
  }
}

/** Motor que conclui cada turno na hora, já com a sessão iniciada. */
class MotorImediato implements MotorDeAgentes {
  readonly pedidos: PedidoDeTurno[] = [];

  async executarTurno(pedido: PedidoDeTurno, aoObservar: (evento: EventoDoMotor) => void): Promise<ResultadoDoTurno> {
    this.pedidos.push(pedido);
    aoObservar({ tipo: "sessao_iniciada" });
    return {
      sucesso: true,
      resposta: pedido.modo === "planejamento" ? "o plano" : "feito",
      uso: { duracaoMs: 1, tokensDeEntrada: 1, tokensDeSaida: 1, subagentesLancados: 0 },
    };
  }
}

describe("rotas de orquestradores — modo de planejamento", () => {
  const raiz = path.resolve("/projetos");
  let servidor: Server;
  let base: string;
  let repositorio: RepositorioEmMemoria;
  let motor: MotorImediato;
  let servico: ServicoDeOrquestracao;
  let preferencias: PreferenciasEmMemoria;
  let explorador: ExploradorDePastas;
  let ids = 0;
  /** Os nomes recebidos por `aoDesligarSubagentesProntos`, a cada PATCH que desliga algum. */
  const desligamentos: Array<readonly string[]> = [];

  beforeAll(async () => {
    repositorio = new RepositorioEmMemoria();
    motor = new MotorImediato();
    explorador = new ExploradorDePastas(raiz);
    const anexos = new ArmazemDeAnexosEmArquivo(path.join(tmpdir(), "orquestrador-rotas-teste"));
    preferencias = new PreferenciasEmMemoria();
    servico = new ServicoDeOrquestracao({
      repositorio,
      motor,
      execucoes: new ControleDeExecucoesEmMemoria(),
      publicador: { publicar: () => undefined, sinalizar: () => undefined },
      anexos,
      worktrees: {
        preparar: async (_id, pastaDeTrabalho) => ({ cwd: pastaDeTrabalho, worktree: null }),
        concluir: async () => false,
      },
      pastaDeArtefatos: (orquestradorId) => path.join(tmpdir(), "orquestrador-rotas-teste-artefatos", orquestradorId),
      preferencias,
      gerarId: () => `id${++ids}`,
      agora: () => new Date("2026-10-28T12:00:00Z"),
    });

    const aplicacao = express();
    aplicacao.use(express.json());
    aplicacao.use(
      "/api",
      criarOrquestradoresRoutes({
        servico,
        repositorio,
        canal: new CanalDeEventos(),
        explorador,
        anexos,
        preferencias,
        pastaRaiz: raiz,
        aoDesligarSubagentesProntos: (nomes) => desligamentos.push(nomes),
      }),
    );
    servidor = aplicacao.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api`;
  });

  afterAll(async () => {
    servidor.close();
    await once(servidor, "close");
  });

  let orquestrador: Orquestrador;

  beforeEach(async () => {
    // O repositório vale para o describe todo, e o nome é único por pasta.
    repositorio.orquestradores.clear();
    orquestrador = await servico.criarOrquestrador({
      nome: "Painel",
      pastaDeTrabalho: PastaDeTrabalho.dentroDe(raiz, "painel"),
      configuracao: {
        modeloDoOrquestrador: "opus",
        modeloDosSubagentes: "sonnet",
        quantidadeDeSubagentes: { modo: "automatica", limite: 2 },
        nivelDePermissao: "edicao_e_comandos",
      },
    });
  });

  async function postar(caminho: string, corpo?: unknown): Promise<Response> {
    return fetch(`${base}${caminho}`, {
      method: "POST",
      headers: corpo === undefined ? {} : { "Content-Type": "application/json" },
      ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
    });
  }

  async function aguardarOcioso(): Promise<void> {
    await vi.waitFor(() => expect(orquestrador.situacao).toBe("ocioso"));
  }

  async function planejar(): Promise<void> {
    const resposta = await postar(`/orquestradores/${orquestrador.id}/mensagens`, {
      texto: "planeje",
      modo: "planejamento",
    });
    expect(resposta.status).toBe(202);
    await aguardarOcioso();
  }

  it("recusa um modo de pedido inválido com 400", async () => {
    const resposta = await postar(`/orquestradores/${orquestrador.id}/mensagens`, { texto: "oi", modo: "turbo" });

    expect(resposta.status).toBe(400);
    expect(await resposta.json()).toEqual({ erro: "Modo do pedido inválido." });
    expect(orquestrador.totalDeTurnos).toBe(0);
  });

  it("sem modo, a mensagem vira um pedido de execução", async () => {
    const resposta = await postar(`/orquestradores/${orquestrador.id}/mensagens`, { texto: "analise" });

    expect(resposta.status).toBe(202);
    await aguardarOcioso();
    expect(orquestrador.ultimoTurno?.modo).toBe("execucao");
  });

  it("GET /orquestradores/:id/comandos sem o serviço de comandos: lista vazia com o motor; id desconhecido dá 404", async () => {
    const resposta = await fetch(`${base}/orquestradores/${orquestrador.id}/comandos?modo=planejamento`);
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({ motor: "claude-code", comandos: [] });

    expect((await fetch(`${base}/orquestradores/nao-existe/comandos`)).status).toBe(404);
  });

  describe("anexos", () => {
    const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64");
    const HTML = "<script>alert(1)</script>";
    const mensagens = () => `/orquestradores/${orquestrador.id}/mensagens`;

    it("POST /mensagens aceita imagem e documentos (tipo vazio) e os entrega ao motor com a categoria", async () => {
      const resposta = await postar(mensagens(), {
        texto: "analise",
        anexos: [
          { nome: "tela.png", tipoDeMidia: "image/png", base64: PNG },
          { nome: "pagina.html", tipoDeMidia: "text/html", base64: Buffer.from(HTML).toString("base64") },
          { nome: "notas.md", base64: Buffer.from("# oi").toString("base64") },
        ],
      });

      expect(resposta.status).toBe(202);
      await aguardarOcioso();
      const pedido = motor.pedidos.at(-1);
      expect(pedido?.anexos.map((anexo) => [anexo.nome, anexo.categoria, anexo.tipoDeMidia])).toEqual([
        ["tela.png", "imagem", "image/png"],
        ["pagina.html", "documento", "text/html"],
        ["notas.md", "documento", "text/markdown"],
      ]);
      expect(pedido?.pastaDosAnexos).not.toBeNull();
      expect(orquestrador.ultimoTurno?.anexos.map((anexo) => anexo.categoria)).toEqual(["imagem", "documento", "documento"]);
      expect(repositorio.eventos.filter((evento) => evento.tipo === "turno_iniciado").at(-1)).toMatchObject({
        anexos: [
          { nome: "tela.png", categoria: "imagem", tipoDeMidia: "image/png", tamanhoEmBytes: 4 },
          { nome: "pagina.html", categoria: "documento", tipoDeMidia: "text/html", tamanhoEmBytes: HTML.length },
          { nome: "notas.md", categoria: "documento", tipoDeMidia: "text/markdown", tamanhoEmBytes: 4 },
        ],
      });
    });

    it("GET /anexos/:arquivo serve a imagem inline e o documento sempre como download isolado", async () => {
      await postar(mensagens(), {
        texto: "analise",
        anexos: [
          { nome: "tela.png", tipoDeMidia: "image/png", base64: PNG },
          { nome: "pagina.html", tipoDeMidia: "text/html", base64: Buffer.from(HTML).toString("base64") },
        ],
      });
      await aguardarOcioso();
      const [imagem, pagina] = orquestrador.ultimoTurno?.anexos ?? [];

      const inline = await fetch(`${base}/orquestradores/${orquestrador.id}/anexos/${imagem?.arquivo}`);
      expect(inline.status).toBe(200);
      expect(inline.headers.get("content-type")).toBe("image/png");
      expect(inline.headers.get("content-disposition")).toBeNull();
      expect(inline.headers.get("cache-control")).toContain("max-age=86400");
      expect(Buffer.from(await inline.arrayBuffer()).toString("base64")).toBe(PNG);

      const baixado = await fetch(`${base}/orquestradores/${orquestrador.id}/anexos/${pagina?.arquivo}`);
      expect(baixado.status).toBe(200);
      expect(baixado.headers.get("content-disposition")).toBe("attachment");
      expect(baixado.headers.get("content-type")).toBe("application/octet-stream");
      expect(baixado.headers.get("x-content-type-options")).toBe("nosniff");
      expect(baixado.headers.get("content-security-policy")).toBe("sandbox");
      expect(await baixado.text()).toBe(HTML);
    });

    it("GET /anexos/:arquivo responde 404 para nome inválido ou arquivo que não existe", async () => {
      const raizDosAnexos = `${base}/orquestradores/${orquestrador.id}/anexos`;

      expect((await fetch(`${raizDosAnexos}/..%5C..%5Corquestrador.json`)).status).toBe(404);
      expect((await fetch(`${raizDosAnexos}/id999.exe`)).status).toBe(404);
      const inexistente = await fetch(`${raizDosAnexos}/nao-existe.pdf`);
      expect(inexistente.status).toBe(404);
      expect(await inexistente.json()).toEqual({ erro: "Anexo não encontrado." });
    });

    it("POST /mensagens recusa formato fora da lista, a 6ª imagem e mais de 10 anexos com 400", async () => {
      const formato = await postar(mensagens(), {
        texto: "oi",
        anexos: [{ nome: "programa.exe", tipoDeMidia: "", base64: PNG }],
      });
      expect(formato.status).toBe(400);
      expect(((await formato.json()) as { erro: string }).erro).toContain("não dá para anexar");

      const imagem = { nome: "a.png", tipoDeMidia: "image/png", base64: PNG };
      const seis = await postar(mensagens(), { texto: "oi", anexos: Array.from({ length: 6 }, () => imagem) });
      expect(seis.status).toBe(400);
      expect(await seis.json()).toEqual({ erro: "Anexe até 5 imagens por mensagem." });

      const documento = { nome: "a.pdf", tipoDeMidia: "application/pdf", base64: PNG };
      const onze = await postar(mensagens(), { texto: "oi", anexos: Array.from({ length: 11 }, () => documento) });
      expect(onze.status).toBe(400);
      expect(await onze.json()).toEqual({ erro: "Anexe até 10 arquivos por mensagem." });
      expect(orquestrador.totalDeTurnos).toBe(0);
    });

    it("POST /mensagens recusa anexo com nome comprido demais ou sem base64 com 400", async () => {
      const comprido = await postar(mensagens(), {
        texto: "oi",
        anexos: [{ nome: `${"a".repeat(201)}.pdf`, tipoDeMidia: "", base64: PNG }],
      });
      expect(comprido.status).toBe(400);
      expect(await comprido.json()).toEqual({ erro: "O nome de um arquivo deve ter até 200 caracteres." });

      const semConteudo = await postar(mensagens(), { texto: "oi", anexos: [{ nome: "a.pdf", tipoDeMidia: "" }] });
      expect(semConteudo.status).toBe(400);
      expect(orquestrador.totalDeTurnos).toBe(0);
    });

    it("POST /mensagens ignora o campo antigo `imagens`: o pedido segue só com o texto", async () => {
      const resposta = await postar(mensagens(), { texto: "oi", imagens: [{ nome: "a.png", tipoDeMidia: "image/png", base64: PNG }] });

      expect(resposta.status).toBe(202);
      await aguardarOcioso();
      expect(motor.pedidos.at(-1)?.anexos).toEqual([]);
    });
  });

  it("aprovar ou descartar sem plano pendente responde 409", async () => {
    const aprovar = await postar(`/orquestradores/${orquestrador.id}/plano/aprovar`);
    const descartar = await postar(`/orquestradores/${orquestrador.id}/plano/descartar`);

    expect(aprovar.status).toBe(409);
    expect(await aprovar.json()).toEqual({ erro: '"Painel" não tem plano aguardando aprovação.' });
    expect(descartar.status).toBe(409);
  });

  describe("POST /orquestradores/:id/permissoes/:pedidoId", () => {
    const ligadas: string[] = [];
    const pedido = { id: "p1", integracao: "gmail", nomeDaIntegracao: "Gmail", motivo: "ler e-mails", estado: "pendente" as const };

    beforeEach(() => {
      ligadas.length = 0;
      registrarServicoDeIntegracoes({
        ligar: async (id: string, orquestradorId: string) => void ligadas.push(`${id}:${orquestradorId}`),
        integracoesParaPedir: () => [],
        integracoesLigadas: () => [],
      } as unknown as ServicoDeIntegracoes);
      orquestrador.iniciarTurno("tp", "leia meus e-mails", new Date());
      orquestrador.concluirTurno("tp", "preciso de acesso", { duracaoMs: 1, tokensDeEntrada: 1, tokensDeSaida: 1, subagentesLancados: 0 }, new Date(), false, [], [], [pedido]);
    });

    afterEach(() => registrarServicoDeIntegracoes(null));

    const url = (pedidoId: string): string => `/orquestradores/${orquestrador.id}/permissoes/${pedidoId}`;

    it("recusar responde 200 e não liga nada; repetir é idempotente", async () => {
      const primeira = await postar(url("p1"), { resolucao: "recusada" });
      expect(primeira.status).toBe(200);
      expect(await primeira.json()).toEqual({ pedido: { ...pedido, estado: "recusada" } });
      expect((await postar(url("p1"), { resolucao: "recusada" })).status).toBe(200);
      expect(ligadas).toEqual([]);
      await aguardarOcioso();
      // Integração recusada não retoma: segue só o turno do pedido.
      expect(orquestrador.ultimoTurno?.id).toBe("tp");
      expect((await postar(url("p1"), { resolucao: "permitida" })).status).toBe(400);
    });

    it("permitir liga a integração ao orquestrador e o retoma com a mensagem curta", async () => {
      const resposta = await postar(url("p1"), { resolucao: "permitida" });

      expect(resposta.status).toBe(200);
      expect(await resposta.json()).toEqual({ pedido: { ...pedido, estado: "permitida" } });
      expect(ligadas).toEqual([`gmail:${orquestrador.id}`]);
      await aguardarOcioso();
      expect(orquestrador.ultimoTurno?.texto).toMatch(/^Permissão para Gmail concedida\. Retome agora o pedido do usuário: ".*"\.$/);
      expect(orquestrador.ultimoTurno?.origem).toBe("continuacao");
    });

    it("corpo inválido responde 400 e pedido desconhecido responde 404", async () => {
      expect((await postar(url("p1"), { resolucao: "talvez" })).status).toBe(400);
      const desconhecido = await postar(url("nada"), { resolucao: "permitida" });
      expect(desconhecido.status).toBe(404);
      expect(await desconhecido.json()).toEqual({ erro: "Pedido de permissão não encontrado." });
    });
  });

  it("aprovar um plano pendente responde 202 com o turno de execução", async () => {
    await planejar();

    const resposta = await postar(`/orquestradores/${orquestrador.id}/plano/aprovar`, { observacoes: "  com calma  " });

    expect(resposta.status).toBe(202);
    const { turnoId } = (await resposta.json()) as { turnoId: string };
    await aguardarOcioso();
    expect(orquestrador.ultimoTurno?.id).toBe(turnoId);
    expect(motor.pedidos.at(-1)).toMatchObject({ modo: "execucao", sessaoIniciada: true });
    expect(motor.pedidos.at(-1)?.texto).toMatch(/Observações do usuário: com calma$/);
  });

  it("recusa observações que não são texto com 400", async () => {
    await planejar();

    const resposta = await postar(`/orquestradores/${orquestrador.id}/plano/aprovar`, { observacoes: 42 });

    expect(resposta.status).toBe(400);
    expect(orquestrador.turnoComPlanoPendente).not.toBeNull();
  });

  it("commitarAoFinal com o commit liberado põe o pedido de commit na aprovação", async () => {
    await servico.alterarConfiguracao(orquestrador.id, { permitirCommitEPush: true });
    await planejar();

    const resposta = await postar(`/orquestradores/${orquestrador.id}/plano/aprovar`, { commitarAoFinal: true });

    expect(resposta.status).toBe(202);
    await aguardarOcioso();
    expect(motor.pedidos.at(-1)?.texto).toContain(PEDIDO_DE_COMMIT_AO_FINAL);
  });

  it("commitarAoFinal é ignorado quando a configuração não libera commit", async () => {
    await planejar();

    const resposta = await postar(`/orquestradores/${orquestrador.id}/plano/aprovar`, { commitarAoFinal: true });

    expect(resposta.status).toBe(202);
    await aguardarOcioso();
    expect(motor.pedidos.at(-1)?.texto).not.toContain(PEDIDO_DE_COMMIT_AO_FINAL);
  });

  it("recusa commitarAoFinal que não é verdadeiro ou falso com 400", async () => {
    await planejar();

    const resposta = await postar(`/orquestradores/${orquestrador.id}/plano/aprovar`, { commitarAoFinal: "sim" });

    expect(resposta.status).toBe(400);
    expect(await resposta.json()).toEqual({ erro: 'A opção "Commitar ao final" deve ser verdadeira ou falsa.' });
    expect(orquestrador.turnoComPlanoPendente).not.toBeNull();
  });

  it("o resumo diz se há plano pendente", async () => {
    const resumo = async () =>
      ((await (await fetch(`${base}/orquestradores/${orquestrador.id}`)).json()) as { planoPendente: boolean }).planoPendente;
    expect(await resumo()).toBe(false);

    await planejar();

    expect(await resumo()).toBe(true);
  });

  it("descartar um plano pendente responde 204", async () => {
    await planejar();

    const resposta = await postar(`/orquestradores/${orquestrador.id}/plano/descartar`);

    expect(resposta.status).toBe(204);
    expect(orquestrador.paraDados().turnos.at(-1)?.decisaoDoPlano).toBe("descartado");
  });

  it("responde 404 para orquestrador inexistente", async () => {
    expect((await postar("/orquestradores/nao-existe/plano/aprovar")).status).toBe(404);
  });

  describe("renomear (PATCH /orquestradores/:id)", () => {
    async function renomear(id: string, corpo: unknown): Promise<Response> {
      return fetch(`${base}/orquestradores/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
      });
    }

    it("troca o nome aparado, responde o detalhe e registra orquestrador_renomeado", async () => {
      const resposta = await renomear(orquestrador.id, { nome: "  Backlog do app  " });

      expect(resposta.status).toBe(200);
      const corpo = (await resposta.json()) as { id: string; nome: string; turnos: unknown[] };
      expect(corpo).toMatchObject({ id: orquestrador.id, nome: "Backlog do app", turnos: [] });
      expect(orquestrador.nome).toBe("Backlog do app");
      expect(repositorio.eventos.at(-1)).toMatchObject({ tipo: "orquestrador_renomeado", nome: "Backlog do app" });
      const lista = (await (await fetch(`${base}/orquestradores`)).json()) as Array<{ id: string; nome: string }>;
      expect(lista.find((item) => item.id === orquestrador.id)?.nome).toBe("Backlog do app");
    });

    it.each([
      [{ nome: "   " }, "Dê um nome ao orquestrador."],
      [{}, "Dê um nome ao orquestrador."],
      [{ nome: 42 }, "Dê um nome ao orquestrador."],
      [{ nome: "x".repeat(61) }, "O nome deve ter até 60 caracteres."],
    ])("recusa %j com 400 e mantém o nome", async (corpo, mensagem) => {
      const resposta = await renomear(orquestrador.id, corpo);

      expect(resposta.status).toBe(400);
      expect(await resposta.json()).toEqual({ erro: mensagem });
      expect(orquestrador.nome).toBe("Painel");
    });

    it("responde 404 para orquestrador inexistente", async () => {
      const resposta = await renomear("nao-existe", { nome: "Outro" });

      expect(resposta.status).toBe(404);
      expect(await resposta.json()).toEqual({ erro: "Orquestrador não encontrado." });
    });

    it("responde 409 com o nome de outro da mesma pasta e mantém o nome", async () => {
      const outro = await servico.criarOrquestrador({
        nome: "Backlog",
        pastaDeTrabalho: orquestrador.pastaDeTrabalho,
        configuracao: orquestrador.configuracao,
      });

      const resposta = await renomear(outro.id, { nome: " painel " });

      expect(resposta.status).toBe(409);
      expect(await resposta.json()).toEqual({ erro: 'Já existe um orquestrador chamado "painel" nesta pasta.' });
      expect(outro.nome).toBe("Backlog");
    });
  });

  it("POST /orquestradores responde 409 com o nome de outro da mesma pasta, sem diferenciar maiúsculas", async () => {
    // A pasta de trabalho do POST não existe no disco de quem roda os testes.
    const existe = vi.spyOn(explorador, "existe").mockResolvedValue(true);
    const resposta = await postar("/orquestradores", {
      nome: "  PAINEL ",
      pastaDeTrabalho: "painel",
      modeloDoOrquestrador: "opus",
      modeloDosSubagentes: "sonnet",
      quantidadeDeSubagentes: { modo: "automatica", limite: 2 },
      nivelDePermissao: "leitura",
    });

    expect(resposta.status).toBe(409);
    expect(await resposta.json()).toEqual({ erro: 'Já existe um orquestrador chamado "PAINEL" nesta pasta.' });
    expect(repositorio.listar()).toHaveLength(1);
    existe.mockRestore();
  });

  describe("opção \"Permitir commit e push\"", () => {
    async function alterarConfiguracao(corpo: unknown): Promise<Response> {
      return fetch(`${base}/orquestradores/${orquestrador.id}/configuracao`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
      });
    }

    it("nasce desligada e aparece nos dados do orquestrador", async () => {
      const resposta = await fetch(`${base}/orquestradores/${orquestrador.id}`);

      expect(((await resposta.json()) as { configuracao: unknown }).configuracao).toMatchObject({
        permitirCommitEPush: false,
      });
    });

    it("o PATCH liga a opção e um PATCH sem ela a mantém", async () => {
      const ligar = await alterarConfiguracao({ permitirCommitEPush: true });
      const outroCampo = await alterarConfiguracao({ nivelDePermissao: "edicao" });

      expect(ligar.status).toBe(200);
      expect(((await ligar.json()) as { configuracao: unknown }).configuracao).toMatchObject({
        permitirCommitEPush: true,
      });
      expect(((await outroCampo.json()) as { configuracao: unknown }).configuracao).toMatchObject({
        nivelDePermissao: "edicao",
        permitirCommitEPush: true,
      });
    });

    it.each([["sim"], [1], [null]])("recusa %j com 400 e mensagem clara", async (valor) => {
      const resposta = await alterarConfiguracao({ permitirCommitEPush: valor });

      expect(resposta.status).toBe(400);
      expect(await resposta.json()).toEqual({
        erro: 'A opção "Permitir commit e push" deve ser verdadeira ou falsa.',
      });
      expect(orquestrador.configuracao.permitirCommitEPush).toBe(false);
    });
  });

  describe('opção "Publicar artefatos no claude.ai"', () => {
    async function alterarConfiguracao(corpo: unknown): Promise<Response> {
      return fetch(`${base}/orquestradores/${orquestrador.id}/configuracao`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
      });
    }

    it("nasce desligada e aparece nos dados do orquestrador", async () => {
      const resposta = await fetch(`${base}/orquestradores/${orquestrador.id}`);

      expect(((await resposta.json()) as { configuracao: unknown }).configuracao).toMatchObject({
        permitirArtefatosOnline: false,
      });
    });

    it("o PATCH liga a opção e um PATCH sem ela a mantém", async () => {
      const ligar = await alterarConfiguracao({ permitirArtefatosOnline: true });
      const outroCampo = await alterarConfiguracao({ nivelDePermissao: "edicao" });

      expect(ligar.status).toBe(200);
      expect(((await ligar.json()) as { configuracao: unknown }).configuracao).toMatchObject({
        permitirArtefatosOnline: true,
      });
      expect(((await outroCampo.json()) as { configuracao: unknown }).configuracao).toMatchObject({
        nivelDePermissao: "edicao",
        permitirArtefatosOnline: true,
      });
    });

    it.each([["sim"], [1], [null]])("recusa %j com 400 e mensagem clara", async (valor) => {
      const resposta = await alterarConfiguracao({ permitirArtefatosOnline: valor });

      expect(resposta.status).toBe(400);
      expect(await resposta.json()).toEqual({
        erro: 'A opção "Publicar artefatos no claude.ai" deve ser verdadeira ou falsa.',
      });
      expect(orquestrador.configuracao.permitirArtefatosOnline).toBe(false);
    });
  });

  describe("esforço de raciocínio", () => {
    async function alterarConfiguracao(corpo: unknown): Promise<Response> {
      return fetch(`${base}/orquestradores/${orquestrador.id}/configuracao`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
      });
    }

    // A pasta de trabalho do POST não existe no disco de quem roda os testes.
    beforeEach(() => {
      vi.spyOn(explorador, "existe").mockResolvedValue(true);
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    const criacao = {
      nome: "Novo",
      pastaDeTrabalho: raiz,
      modeloDoOrquestrador: "opus",
      modeloDosSubagentes: "haiku",
      quantidadeDeSubagentes: { modo: "fixa", limite: 1 },
      nivelDePermissao: "leitura",
    };

    it("o POST sem os campos cria com o esforço padrão nos dois papéis", async () => {
      const resposta = await postar("/orquestradores", criacao);

      expect(resposta.status).toBe(201);
      expect(((await resposta.json()) as { configuracao: unknown }).configuracao).toMatchObject({
        esforcoDoOrquestrador: "padrao",
        esforcoDosSubagentes: "padrao",
      });
    });

    it("o POST aceita os esforços escolhidos", async () => {
      const resposta = await postar("/orquestradores", {
        ...criacao,
        esforcoDoOrquestrador: "maximo",
        esforcoDosSubagentes: "baixo",
      });

      expect(resposta.status).toBe(201);
      expect(((await resposta.json()) as { configuracao: unknown }).configuracao).toMatchObject({
        esforcoDoOrquestrador: "maximo",
        esforcoDosSubagentes: "baixo",
      });
    });

    it("o POST recusa esforço inválido com 400", async () => {
      const resposta = await postar("/orquestradores", { ...criacao, esforcoDosSubagentes: "max" });

      expect(resposta.status).toBe(400);
      expect(await resposta.json()).toEqual({ erro: "Esforço dos subagentes inválido." });
    });

    it("aparece no GET e o PATCH altera só o esforço informado", async () => {
      const detalhe = await fetch(`${base}/orquestradores/${orquestrador.id}`);
      const alterar = await alterarConfiguracao({ esforcoDosSubagentes: "medio" });
      const outroCampo = await alterarConfiguracao({ nivelDePermissao: "edicao" });

      expect(((await detalhe.json()) as { configuracao: unknown }).configuracao).toMatchObject({
        esforcoDoOrquestrador: "padrao",
        esforcoDosSubagentes: "padrao",
      });
      expect(alterar.status).toBe(200);
      expect(((await alterar.json()) as { configuracao: unknown }).configuracao).toMatchObject({
        esforcoDoOrquestrador: "padrao",
        esforcoDosSubagentes: "medio",
      });
      expect(((await outroCampo.json()) as { configuracao: unknown }).configuracao).toMatchObject({
        nivelDePermissao: "edicao",
        esforcoDosSubagentes: "medio",
      });
    });

    it("o POST aceita ultracode no orquestrador e recusa nos subagentes", async () => {
      const aceito = await postar("/orquestradores", { ...criacao, esforcoDoOrquestrador: "ultracode" });
      const recusado = await postar("/orquestradores", { ...criacao, esforcoDosSubagentes: "ultracode" });

      expect(aceito.status).toBe(201);
      expect(((await aceito.json()) as { configuracao: unknown }).configuracao).toMatchObject({
        esforcoDoOrquestrador: "ultracode",
        esforcoDosSubagentes: "padrao",
      });
      expect(recusado.status).toBe(400);
      expect(await recusado.json()).toEqual({
        erro: 'O esforço "ultracode" vale só para o orquestrador e o chat. Escolha outro esforço para os subagentes.',
      });
    });

    it.each<[string, unknown, string]>([
      [
        "esforcoDosSubagentes",
        "ultracode",
        'O esforço "ultracode" vale só para o orquestrador e o chat. Escolha outro esforço para os subagentes.',
      ],
      ["esforcoDoOrquestrador", "turbo", "Esforço do orquestrador inválido."],
      ["esforcoDoOrquestrador", null, "Esforço do orquestrador inválido."],
      ["esforcoDosSubagentes", "xhigh", "Esforço dos subagentes inválido."],
      ["esforcoDosSubagentes", 5, "Esforço dos subagentes inválido."],
    ])("o PATCH recusa %s = %j com 400 e mensagem clara", async (campo, valor, mensagem) => {
      const resposta = await alterarConfiguracao({ [campo]: valor });

      expect(resposta.status).toBe(400);
      expect(await resposta.json()).toEqual({ erro: mensagem });
      expect(orquestrador.configuracao.esforcoDoOrquestrador).toBe("padrao");
      expect(orquestrador.configuracao.esforcoDosSubagentes).toBe("padrao");
    });
  });

  describe("limpar a conversa", () => {
    it("responde 200 com o resumo da conversa nova, sem turnos", async () => {
      const mensagem = await postar(`/orquestradores/${orquestrador.id}/mensagens`, { texto: "analise" });
      expect(mensagem.status).toBe(202);
      await aguardarOcioso();
      const sessaoAnterior = orquestrador.sessaoId;

      const resposta = await postar(`/orquestradores/${orquestrador.id}/conversa/limpar`);

      expect(resposta.status).toBe(200);
      const corpo = (await resposta.json()) as Record<string, unknown>;
      expect(corpo).toMatchObject({ id: orquestrador.id, situacao: "ocioso", totalDeTurnos: 0, ultimoTurno: null });
      expect(corpo).not.toHaveProperty("sessaoId");
      expect(orquestrador.sessaoId).not.toBe(sessaoAnterior);
      expect(orquestrador.sessaoIniciada).toBe(false);
      expect(repositorio.eventos.at(-1)).toMatchObject({ tipo: "conversa_limpa", turnosAnteriores: 1 });
    });

    it("responde 409 com um pedido em andamento", async () => {
      orquestrador.iniciarTurno("em-andamento", "analise", new Date("2026-10-28T12:00:00Z"));

      const resposta = await postar(`/orquestradores/${orquestrador.id}/conversa/limpar`);

      expect(resposta.status).toBe(409);
      expect(await resposta.json()).toEqual({
        erro: 'Cancele o pedido em andamento de "Painel" antes de limpar a conversa.',
      });
      expect(orquestrador.totalDeTurnos).toBe(1);
      orquestrador.cancelarTurno("em-andamento", new Date("2026-10-28T12:00:00Z"));
    });

    it("responde 404 para orquestrador inexistente", async () => {
      const resposta = await postar("/orquestradores/nao-existe/conversa/limpar");

      expect(resposta.status).toBe(404);
      expect(await resposta.json()).toEqual({ erro: "Orquestrador não encontrado." });
    });
  });

  describe("fila de pedidos", () => {
    const agora = new Date("2026-10-28T12:00:00Z");

    async function enfileirar(corpo: unknown, id = orquestrador.id): Promise<Response> {
      return postar(`/orquestradores/${id}/fila`, corpo);
    }

    async function excluir(caminho: string): Promise<Response> {
      return fetch(`${base}${caminho}`, { method: "DELETE" });
    }

    it("POST /fila responde 201 com o pedidoId e o pedido fica parado, sem turno", async () => {
      const pedidosAntes = motor.pedidos.length;

      const resposta = await enfileirar({ texto: "  rode os testes  ", modo: "planejamento" });

      expect(resposta.status).toBe(201);
      const { pedidoId } = (await resposta.json()) as { pedidoId: string };
      expect(orquestrador.fila.map((pedido) => pedido.paraDados())).toEqual([
        { id: pedidoId, texto: "rode os testes", modo: "planejamento", enfileiradoEm: agora.toISOString() },
      ]);
      expect(repositorio.eventos.at(-1)).toMatchObject({ tipo: "pedido_enfileirado", pedido: { id: pedidoId } });
      expect(orquestrador.totalDeTurnos).toBe(0);
      expect(motor.pedidos).toHaveLength(pedidosAntes);
    });

    it("POST /fila sem modo enfileira um pedido de execução", async () => {
      const resposta = await enfileirar({ texto: "analise" });

      expect(resposta.status).toBe(201);
      expect(orquestrador.fila[0]?.modo).toBe("execucao");
    });

    it.each<[string, unknown, string]>([
      ["sem texto", {}, "Escreva o pedido."],
      ["com texto em branco", { texto: "   " }, "Escreva o pedido."],
      ["com texto que não é texto", { texto: 42 }, "Escreva o pedido."],
      ["com modo inválido", { texto: "oi", modo: "turbo" }, "Modo do pedido inválido."],
      ["com texto longo demais", { texto: "a".repeat(50_001) }, "O pedido deve ter até 50000 caracteres."],
      [
        "com o campo antigo imagens",
        { texto: "oi", imagens: [{ nome: "a.png" }] },
        "O campo `imagens` não é mais aceito: envie as imagens e os arquivos em `anexos`.",
      ],
      [
        "com a 6ª imagem",
        { texto: "oi", anexos: Array.from({ length: 6 }, () => ({ nome: "a.png", tipoDeMidia: "image/png", base64: "AAAA" })) },
        "Anexe até 5 imagens por mensagem.",
      ],
      [
        "com mais de 10 anexos",
        { texto: "oi", anexos: Array.from({ length: 11 }, () => ({ nome: "a.pdf", tipoDeMidia: "application/pdf", base64: "AAAA" })) },
        "Anexe até 10 arquivos por mensagem.",
      ],
    ])("POST /fila %s responde 400", async (_caso, corpo, mensagem) => {
      const resposta = await enfileirar(corpo);

      expect(resposta.status).toBe(400);
      expect(await resposta.json()).toEqual({ erro: mensagem });
      expect(orquestrador.fila).toHaveLength(0);
    });

    it("POST /fila com anexo de formato fora da lista responde 400", async () => {
      const resposta = await enfileirar({
        texto: "oi",
        anexos: [{ nome: "programa.exe", tipoDeMidia: "", base64: "AAAA" }],
      });

      expect(resposta.status).toBe(400);
      expect(((await resposta.json()) as { erro: string }).erro).toContain("não dá para anexar");
      expect(orquestrador.fila).toHaveLength(0);
    });

    it("POST /fila aceita anexos: grava os arquivos, guarda os dados no pedido e os leva ao turno ao enviar", async () => {
      const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64");
      const resposta = await enfileirar({
        texto: "veja o print",
        anexos: [{ nome: "tela.png", tipoDeMidia: "image/png", base64: PNG }],
      });

      expect(resposta.status).toBe(201);
      const { pedidoId } = (await resposta.json()) as { pedidoId: string };
      const dados = orquestrador.fila[0]?.paraDados();
      expect(dados?.anexos).toMatchObject([{ nome: "tela.png", tipoDeMidia: "image/png", tamanhoEmBytes: 4 }]);
      expect(repositorio.eventos.at(-1)).toMatchObject({
        tipo: "pedido_enfileirado",
        pedido: { id: pedidoId, anexos: [{ nome: "tela.png" }] },
      });
      const arquivo = dados?.anexos?.[0]?.arquivo ?? "";
      const baixado = await fetch(`${base}/orquestradores/${orquestrador.id}/anexos/${arquivo}`);
      expect(baixado.status).toBe(200);
      expect(Buffer.from(await baixado.arrayBuffer()).toString("base64")).toBe(PNG);

      const envio = await postar(`/orquestradores/${orquestrador.id}/fila/${pedidoId}/enviar`);
      expect(envio.status).toBe(202);
      await aguardarOcioso();
      expect(orquestrador.ultimoTurno?.anexos.map((anexo) => anexo.arquivo)).toEqual([arquivo]);
      expect(motor.pedidos.at(-1)?.anexos.map((anexo) => anexo.nome)).toEqual(["tela.png"]);
    });

    it("POST /fila com a fila cheia responde 409", async () => {
      for (let numero = 1; numero <= 10; numero += 1) {
        await servico.enfileirarPedido(orquestrador.id, `pedido ${numero}`);
      }

      const resposta = await enfileirar({ texto: "o décimo primeiro" });

      expect(resposta.status).toBe(409);
      expect(await resposta.json()).toEqual({ erro: 'A fila de "Painel" está cheia (máximo 10 pedidos).' });
      expect(orquestrador.fila).toHaveLength(10);
    });

    it("POST /fila em orquestrador inexistente responde 404", async () => {
      const resposta = await enfileirar({ texto: "oi" }, "nao-existe");

      expect(resposta.status).toBe(404);
      expect(await resposta.json()).toEqual({ erro: "Orquestrador não encontrado." });
    });

    it("DELETE /fila/:pedidoId responde 204 e tira o pedido da fila", async () => {
      const { pedidoId } = await servico.enfileirarPedido(orquestrador.id, "um");
      const outro = await servico.enfileirarPedido(orquestrador.id, "dois");

      const resposta = await excluir(`/orquestradores/${orquestrador.id}/fila/${pedidoId}`);

      expect(resposta.status).toBe(204);
      expect(orquestrador.fila.map((pedido) => pedido.id)).toEqual([outro.pedidoId]);
      expect(repositorio.eventos.at(-1)).toMatchObject({ tipo: "pedido_retirado_da_fila", pedidoId, motivo: "removido" });
    });

    it("DELETE /fila/:pedidoId responde 404 para pedido ou orquestrador inexistente", async () => {
      const semPedido = await excluir(`/orquestradores/${orquestrador.id}/fila/nao-existe`);
      const semOrquestrador = await excluir("/orquestradores/nao-existe/fila/p1");

      expect(semPedido.status).toBe(404);
      expect(await semPedido.json()).toEqual({ erro: "Pedido não encontrado na fila." });
      expect(semOrquestrador.status).toBe(404);
      expect(await semOrquestrador.json()).toEqual({ erro: "Orquestrador não encontrado." });
    });

    it("POST /fila/:pedidoId/enviar responde 202 com o turno, que usa o texto e o modo do pedido", async () => {
      const { pedidoId } = await servico.enfileirarPedido(orquestrador.id, "planeje a migração", "planejamento");
      const inicio = repositorio.eventos.length;

      const resposta = await postar(`/orquestradores/${orquestrador.id}/fila/${pedidoId}/enviar`);

      expect(resposta.status).toBe(202);
      const { turnoId } = (await resposta.json()) as { turnoId: string };
      await aguardarOcioso();
      expect(orquestrador.ultimoTurno?.id).toBe(turnoId);
      expect(orquestrador.ultimoTurno?.texto).toBe("planeje a migração");
      expect(orquestrador.ultimoTurno?.modo).toBe("planejamento");
      expect(orquestrador.fila).toEqual([]);
      expect(repositorio.eventos.slice(inicio, inicio + 2)).toMatchObject([
        { tipo: "pedido_retirado_da_fila", pedidoId, motivo: "enviado" },
        { tipo: "turno_iniciado", turnoId },
      ]);
    });

    it("POST /fila/:pedidoId/enviar com turno em andamento responde 409 e o pedido continua na fila", async () => {
      const { pedidoId } = await servico.enfileirarPedido(orquestrador.id, "depois");
      orquestrador.iniciarTurno("em-andamento", "analise", agora);

      const resposta = await postar(`/orquestradores/${orquestrador.id}/fila/${pedidoId}/enviar`);

      expect(resposta.status).toBe(409);
      expect(await resposta.json()).toEqual({
        erro: '"Painel" ainda está trabalhando no pedido anterior. Aguarde terminar ou cancele.',
      });
      expect(orquestrador.fila.map((pedido) => pedido.id)).toEqual([pedidoId]);
      orquestrador.cancelarTurno("em-andamento", agora);
    });

    it("POST /fila/:pedidoId/enviar responde 404 para pedido ou orquestrador inexistente", async () => {
      const semPedido = await postar(`/orquestradores/${orquestrador.id}/fila/nao-existe/enviar`);
      const semOrquestrador = await postar("/orquestradores/nao-existe/fila/p1/enviar");

      expect(semPedido.status).toBe(404);
      expect(await semPedido.json()).toEqual({ erro: "Pedido não encontrado na fila." });
      expect(semOrquestrador.status).toBe(404);
      expect(await semOrquestrador.json()).toEqual({ erro: "Orquestrador não encontrado." });
    });

    it("o resumo da lista e o detalhe trazem a fila", async () => {
      const { pedidoId } = await servico.enfileirarPedido(orquestrador.id, "rode os testes");
      const esperada = [{ id: pedidoId, texto: "rode os testes", modo: "execucao", enfileiradoEm: agora.toISOString() }];

      const detalhe = (await (await fetch(`${base}/orquestradores/${orquestrador.id}`)).json()) as Record<string, unknown>;
      const lista = (await (await fetch(`${base}/orquestradores`)).json()) as Array<Record<string, unknown>>;

      expect(detalhe.fila).toEqual(esperada);
      expect(lista.find((item) => item.id === orquestrador.id)?.fila).toEqual(esperada);
    });

    it("um orquestrador sem pedidos traz a fila vazia no resumo", async () => {
      const detalhe = (await (await fetch(`${base}/orquestradores/${orquestrador.id}`)).json()) as Record<string, unknown>;

      expect(detalhe.fila).toEqual([]);
    });
  });

  describe("itens ligados no canvas", () => {
    const nota = { tipo: "nota", titulo: "Ideias", conteudo: "usar cache\nmedir antes" };
    const previa = { tipo: "previa", titulo: "localhost:5173", url: "http://localhost:5173/" };

    it("POST /mensagens leva os itens ao motor, com o arquivo do artefato em caminho absoluto", async () => {
      const artefato = { tipo: "artefato", titulo: "Relatório", caminho: "orquestradores/o9/relatorio.html" };
      const resposta = await postar(`/orquestradores/${orquestrador.id}/mensagens`, {
        texto: "analise",
        itensLigados: [nota, previa, artefato, { tipo: "artefato", titulo: "Fora", caminho: "../../etc/passwd" }],
      });

      expect(resposta.status).toBe(202);
      await aguardarOcioso();
      expect(motor.pedidos.at(-1)?.itensLigados).toEqual([
        nota,
        previa,
        { ...artefato, caminho: path.join(tmpdir(), "orquestradores", "o9", "relatorio.html") },
        { tipo: "artefato", titulo: "Fora" },
      ]);
      expect(orquestrador.ultimoTurno?.texto).toBe("analise");
    });

    it("aceita shell e navegador do agente, até 30 itens, e os leva ao motor como vieram", async () => {
      const shell = { tipo: "shell", titulo: "zsh", caminho: "/projeto", conteudo: "$ npm test\n3 passed" };
      const navegador = { tipo: "navegador", titulo: "Exemplo", url: "https://exemplo.com/" };
      const itens = [shell, navegador, ...Array.from({ length: 28 }, () => nota)];

      const resposta = await postar(`/orquestradores/${orquestrador.id}/mensagens`, { texto: "analise", itensLigados: itens });

      expect(resposta.status).toBe(202);
      await aguardarOcioso();
      expect(motor.pedidos.at(-1)?.itensLigados).toEqual(itens);
    });

    it("sem o campo, o pedido vai sem itens ligados", async () => {
      expect((await postar(`/orquestradores/${orquestrador.id}/mensagens`, { texto: "oi" })).status).toBe(202);
      await aguardarOcioso();

      expect(motor.pedidos.at(-1)?.itensLigados).toEqual([]);
    });

    it.each<[string, unknown, string]>([
      ["mais de 30 itens", Array.from({ length: 31 }, () => nota), "Ligue até 30 itens por pedido."],
      [
        "texto de nota grande demais",
        [{ ...nota, conteudo: "a".repeat(4_001) }],
        "O texto de cada item ligado deve ter até 4000 caracteres.",
      ],
      [
        "saída de shell grande demais",
        [{ tipo: "shell", titulo: "zsh", caminho: "/projeto", conteudo: "a".repeat(4_001) }],
        "O texto de cada item ligado deve ter até 4000 caracteres.",
      ],
      ["tipo desconhecido", [{ tipo: "pasta", titulo: "x" }], "Tipo de item ligado inválido."],
      [
        "endereço que não é http",
        [{ ...previa, url: "file:///etc/passwd" }],
        "O endereço do item ligado deve começar com http:// ou https://.",
      ],
      [
        "navegador com endereço que não é http",
        [{ tipo: "navegador", titulo: "x", url: "javascript:alert(1)" }],
        "O endereço do item ligado deve começar com http:// ou https://.",
      ],
    ])("recusa %s com 400, na mensagem e na fila", async (_caso, itensLigados, mensagem) => {
      const enviada = await postar(`/orquestradores/${orquestrador.id}/mensagens`, { texto: "oi", itensLigados });
      const enfileirada = await postar(`/orquestradores/${orquestrador.id}/fila`, { texto: "oi", itensLigados });

      expect(enviada.status).toBe(400);
      expect(await enviada.json()).toEqual({ erro: mensagem });
      expect(enfileirada.status).toBe(400);
      expect(await enfileirada.json()).toEqual({ erro: mensagem });
      expect(orquestrador.totalDeTurnos).toBe(0);
      expect(orquestrador.fila).toHaveLength(0);
    });

    it("POST /fila congela os itens no pedido, que os leva ao motor quando sai da fila", async () => {
      const resposta = await postar(`/orquestradores/${orquestrador.id}/fila`, { texto: "depois", itensLigados: [nota] });
      const { pedidoId } = (await resposta.json()) as { pedidoId: string };

      expect(resposta.status).toBe(201);
      expect(orquestrador.fila[0]?.paraDados()).toMatchObject({ id: pedidoId, itensLigados: [nota] });

      expect((await postar(`/orquestradores/${orquestrador.id}/fila/${pedidoId}/enviar`)).status).toBe(202);
      await aguardarOcioso();
      expect(motor.pedidos.at(-1)).toMatchObject({ itensLigados: [nota] });
    });
  });

  describe("prévias abertas no canvas", () => {
    const abertas = ["http://localhost:5173", "https://exemplo.com/app"];

    it("POST /mensagens leva as prévias abertas ao motor", async () => {
      const resposta = await postar(`/orquestradores/${orquestrador.id}/mensagens`, { texto: "analise", previasAbertas: abertas });

      expect(resposta.status).toBe(202);
      await aguardarOcioso();
      expect(motor.pedidos.at(-1)?.previasAbertas).toEqual(abertas);
    });

    it("sem o campo, o pedido vai sem prévias abertas", async () => {
      expect((await postar(`/orquestradores/${orquestrador.id}/mensagens`, { texto: "oi" })).status).toBe(202);
      await aguardarOcioso();

      expect(motor.pedidos.at(-1)?.previasAbertas).toEqual([]);
    });

    it.each<[string, unknown, string]>([
      ["mais de 10", Array.from({ length: 11 }, () => "http://localhost:5173"), "Informe até 10 prévias abertas por pedido."],
      ["endereço que não é http", ["file:///etc/passwd"], "O endereço da prévia aberta deve começar com http:// ou https://."],
      ["endereço longo demais", [`http://localhost:5173/${"a".repeat(2_000)}`], "O endereço da prévia aberta é longo demais."],
      ["item que não é texto", [5173], "O endereço da prévia aberta deve ser um texto."],
      ["valor que não é lista", "http://localhost:5173", "As prévias abertas devem ser uma lista."],
    ])("recusa %s com 400, na mensagem e na fila", async (_caso, previasAbertas, mensagem) => {
      const enviada = await postar(`/orquestradores/${orquestrador.id}/mensagens`, { texto: "oi", previasAbertas });
      const enfileirada = await postar(`/orquestradores/${orquestrador.id}/fila`, { texto: "oi", previasAbertas });

      expect(enviada.status).toBe(400);
      expect(await enviada.json()).toEqual({ erro: mensagem });
      expect(enfileirada.status).toBe(400);
      expect(await enfileirada.json()).toEqual({ erro: mensagem });
      expect(orquestrador.totalDeTurnos).toBe(0);
      expect(orquestrador.fila).toHaveLength(0);
    });

    it("POST /fila congela as prévias no pedido, que as leva ao motor quando sai da fila", async () => {
      const resposta = await postar(`/orquestradores/${orquestrador.id}/fila`, { texto: "depois", previasAbertas: abertas });
      const { pedidoId } = (await resposta.json()) as { pedidoId: string };

      expect(resposta.status).toBe(201);
      expect(orquestrador.fila[0]?.paraDados()).toMatchObject({ id: pedidoId, previasAbertas: abertas });

      expect((await postar(`/orquestradores/${orquestrador.id}/fila/${pedidoId}/enviar`)).status).toBe(202);
      await aguardarOcioso();
      expect(motor.pedidos.at(-1)).toMatchObject({ previasAbertas: abertas });
    });
  });

  describe("trivial e plano sempre ligados: as opções antigas são ignoradas (ADR-28)", () => {
    async function alterarConfiguracao(corpo: unknown): Promise<Response> {
      return fetch(`${base}/orquestradores/${orquestrador.id}/configuracao`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
      });
    }

    beforeEach(() => {
      vi.spyOn(explorador, "existe").mockResolvedValue(true);
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    const CAMPOS_ANTIGOS = ["permitirTrabalhoDireto", "proporPlanoEmPedidosGrandes"];

    function semCamposAntigos(configuracao: unknown): void {
      for (const campo of CAMPOS_ANTIGOS) {
        expect(configuracao).not.toHaveProperty(campo);
      }
    }

    it("o GET não traz mais as opções", async () => {
      const detalhe = (await (await fetch(`${base}/orquestradores/${orquestrador.id}`)).json()) as {
        configuracao: unknown;
      };
      const lista = (await (await fetch(`${base}/orquestradores`)).json()) as Array<{ id: string; configuracao: unknown }>;

      semCamposAntigos(detalhe.configuracao);
      semCamposAntigos(lista.find((item) => item.id === orquestrador.id)?.configuracao);
    });

    it.each<[unknown, unknown]>([
      [false, false],
      [true, true],
      ["sim", null],
    ])("o PATCH com trivial=%j e plano=%j responde 200 e ignora os dois", async (trivial, plano) => {
      const resposta = await alterarConfiguracao({
        permitirTrabalhoDireto: trivial,
        proporPlanoEmPedidosGrandes: plano,
      });

      expect(resposta.status).toBe(200);
      semCamposAntigos(((await resposta.json()) as { configuracao: unknown }).configuracao);
      semCamposAntigos(orquestrador.configuracao.paraDados());
      expect(orquestrador.configuracao.propoePlanoEmPedidosGrandes("execucao")).toBe(true);
    });

    it("o PATCH que manda as opções junto de outro campo aplica só o outro campo", async () => {
      const resposta = await alterarConfiguracao({ nivelDePermissao: "edicao", permitirTrabalhoDireto: false });

      expect(resposta.status).toBe(200);
      const configuracao = ((await resposta.json()) as { configuracao: unknown }).configuracao;
      expect(configuracao).toMatchObject({ nivelDePermissao: "edicao" });
      semCamposAntigos(configuracao);
    });

    it("o POST com as opções (mesmo com valores inválidos) cria o orquestrador e as ignora", async () => {
      const resposta = await postar("/orquestradores", {
        nome: "Novo",
        pastaDeTrabalho: raiz,
        modeloDoOrquestrador: "opus",
        modeloDosSubagentes: "haiku",
        quantidadeDeSubagentes: { modo: "fixa", limite: 1 },
        nivelDePermissao: "leitura",
        permitirTrabalhoDireto: false,
        proporPlanoEmPedidosGrandes: "sim",
      });

      expect(resposta.status).toBe(201);
      const criado = (await resposta.json()) as { id: string; configuracao: unknown };
      semCamposAntigos(criado.configuracao);
      semCamposAntigos(repositorio.buscarPorId(criado.id)?.configuracao.paraDados());
    });
  });

  describe("instruções personalizadas e preferências globais", () => {
    async function requisitar(metodo: string, caminho: string, corpo?: unknown): Promise<Response> {
      return fetch(`${base}${caminho}`, {
        method: metodo,
        headers: { "Content-Type": "application/json" },
        ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
      });
    }
    const configuracaoBasica = {
      modeloDoOrquestrador: "opus",
      modeloDosSubagentes: "haiku",
      quantidadeDeSubagentes: { modo: "fixa", limite: 1 },
      nivelDePermissao: "leitura",
    } as const;

    beforeEach(() => {
      vi.spyOn(explorador, "existe").mockResolvedValue(true);
      preferencias.preferencias = PreferenciasGlobais.vazias();
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("o POST aceita as instruções como campo opcional e o resumo indica que estão ativas", async () => {
      const resposta = await postar("/orquestradores", {
        nome: "Novo",
        pastaDeTrabalho: raiz,
        ...configuracaoBasica,
        instrucoesPersonalizadas: "  Comece com PIRULITO.  \n",
      });

      expect(resposta.status).toBe(201);
      const corpo = (await resposta.json()) as { configuracao: { instrucoesPersonalizadas: string }; instrucoesAtivas: string };
      expect(corpo.configuracao.instrucoesPersonalizadas).toBe("Comece com PIRULITO.");
      expect(corpo.instrucoesAtivas).toBe("orquestrador");
    });

    it("sem o campo, cria sem instruções e o resumo diz que não há nenhuma ativa", async () => {
      const resposta = await postar("/orquestradores", { nome: "Novo", pastaDeTrabalho: raiz, ...configuracaoBasica });

      const corpo = (await resposta.json()) as { configuracao: { instrucoesPersonalizadas: string }; instrucoesAtivas: unknown };
      expect(corpo.configuracao.instrucoesPersonalizadas).toBe("");
      expect(corpo.instrucoesAtivas).toBeNull();
    });

    it("o PATCH edita e limpa as instruções; o pedido seguinte já as recebe", async () => {
      const editada = await requisitar("PATCH", `/orquestradores/${orquestrador.id}/configuracao`, {
        instrucoesPersonalizadas: "Use tabelas.",
      });
      expect(editada.status).toBe(200);
      expect(await postar(`/orquestradores/${orquestrador.id}/mensagens`, { texto: "oi" })).toHaveProperty("status", 202);
      await aguardarOcioso();
      expect(motor.pedidos.at(-1)?.instrucoes).toEqual({ texto: "Use tabelas.", origem: "orquestrador" });

      const limpa = await requisitar("PATCH", `/orquestradores/${orquestrador.id}/configuracao`, {
        instrucoesPersonalizadas: "",
      });
      expect(((await limpa.json()) as { instrucoesAtivas: unknown }).instrucoesAtivas).toBeNull();
    });

    it.each<[unknown, string]>([
      [42, "As instruções personalizadas devem ser um texto."],
      ["x".repeat(8_001), "As instruções personalizadas devem ter até 4000 caracteres."],
      ["x".repeat(4_001), "As instruções personalizadas devem ter até 4000 caracteres (hoje têm 4001)."],
    ])("o PATCH recusa instruções inválidas com 400 (%#)", async (valor, mensagem) => {
      const resposta = await requisitar("PATCH", `/orquestradores/${orquestrador.id}/configuracao`, {
        instrucoesPersonalizadas: valor,
      });

      expect(resposta.status).toBe(400);
      expect(await resposta.json()).toEqual({ erro: mensagem });
    });

    it("GET e PATCH /preferencias leem e gravam as instruções padrão", async () => {
      expect(await (await requisitar("GET", "/preferencias")).json()).toEqual({
        instrucoesPadrao: "",
        subagentesProntos: [],
        perfisDeInstrucoes: [],
        autorrecuperacao: true,
        motorPadrao: null,
        modoDoApp: "avancado",
        motorInicial: null,
      });

      const resposta = await requisitar("PATCH", "/preferencias", { instrucoesPadrao: " Responda curto. " });
      expect(resposta.status).toBe(200);
      expect(await resposta.json()).toEqual({
        instrucoesPadrao: "Responda curto.",
        subagentesProntos: [],
        perfisDeInstrucoes: [],
        autorrecuperacao: true,
        motorPadrao: null,
        modoDoApp: "avancado",
        motorInicial: null,
      });
      expect(preferencias.atuais().instrucoesPadrao).toBe("Responda curto.");

      const resumo = (await (await requisitar("GET", `/orquestradores/${orquestrador.id}`)).json()) as {
        instrucoesAtivas: string;
      };
      expect(resumo.instrucoesAtivas).toBe("padrao");
    });

    it("PATCH /preferencias grava subagentes prontos, que aparecem na prévia", async () => {
      const revisor = { nome: "revisor", descricao: "Revisa código.", prompt: "Aponte bugs." };
      const resposta = await requisitar("PATCH", "/preferencias", { subagentesProntos: [revisor] });
      expect(resposta.status).toBe(200);
      expect(await resposta.json()).toEqual({
        instrucoesPadrao: "",
        subagentesProntos: [{ ...revisor, modelo: "herdar", ativo: true }],
        perfisDeInstrucoes: [],
        autorrecuperacao: true,
        motorPadrao: null,
        modoDoApp: "avancado",
        motorInicial: null,
      });

      const previa = (await (
        await requisitar("POST", "/previa-do-prompt", { configuracao: orquestrador.configuracao.paraDados() })
      ).json()) as { mensagem: string };
      expect(previa.mensagem).toMatch(/  - "revisor" · .+: Revisa código\./);
    });

    it("PATCH /preferencias desliga um subagente pronto: some da prévia e o desligamento é avisado uma vez", async () => {
      desligamentos.length = 0;
      const pronto = (nome: string, ativo?: boolean) => ({ nome, descricao: `Faz ${nome}.`, prompt: "x", ...(ativo === undefined ? {} : { ativo }) });
      await requisitar("PATCH", "/preferencias", { subagentesProntos: [pronto("revisor"), pronto("testador")] });
      expect(desligamentos).toEqual([]);

      const resposta = await requisitar("PATCH", "/preferencias", { subagentesProntos: [pronto("revisor", false), pronto("testador")] });
      expect(resposta.status).toBe(200);
      expect(((await resposta.json()) as { subagentesProntos: Array<{ ativo: boolean }> }).subagentesProntos.map((s) => s.ativo)).toEqual([
        false,
        true,
      ]);
      expect(desligamentos).toEqual([["revisor"]]);
      const previa = (await (
        await requisitar("POST", "/previa-do-prompt", { configuracao: { ...configuracaoBasica, subagentesProntos: ["revisor", "testador"] } })
      ).json()) as { mensagem: string };
      expect(previa.mensagem).toMatch(/  - "testador" · .+: Faz testador\./);
      expect(previa.mensagem).not.toContain('"revisor"');

      // Continuar desligado ou mudar outro campo não avisa de novo.
      await requisitar("PATCH", "/preferencias", { instrucoesPadrao: "Curto." });
      expect(desligamentos).toEqual([["revisor"]]);
      expect(preferencias.atuais().subagentesProntos[0]?.ativo).toBe(false);
      expect((await requisitar("PATCH", "/preferencias", { subagentesProntos: [{ ...pronto("revisor"), ativo: "sim" }] })).status).toBe(400);
    });

    it("o POST e o PATCH aceitam a escolha dos subagentes prontos, e a prévia segue a escolha", async () => {
      const pronto = (nome: string) => ({ nome, descricao: `Faz ${nome}.`, prompt: "x" });
      await requisitar("PATCH", "/preferencias", { subagentesProntos: [pronto("revisor"), pronto("testador")] });

      const criado = await postar("/orquestradores", {
        nome: "Novo",
        pastaDeTrabalho: raiz,
        ...configuracaoBasica,
        subagentesProntos: ["testador"],
      });
      expect(criado.status).toBe(201);
      const corpo = (await criado.json()) as { id: string; configuracao: { subagentesProntos: unknown } };
      expect(corpo.configuracao.subagentesProntos).toEqual(["testador"]);

      const semCampo = (await (
        await postar("/orquestradores", { nome: "Antigo", pastaDeTrabalho: raiz, ...configuracaoBasica })
      ).json()) as { configuracao: { subagentesProntos: unknown } };
      expect(semCampo.configuracao.subagentesProntos).toBe("todos");

      const editado = await requisitar("PATCH", `/orquestradores/${corpo.id}/configuracao`, { subagentesProntos: "nenhum" });
      expect(editado.status).toBe(200);
      expect(((await editado.json()) as { configuracao: { subagentesProntos: unknown } }).configuracao.subagentesProntos).toBe(
        "nenhum",
      );

      const previa = async (subagentesProntos: unknown) =>
        ((await (await postar("/previa-do-prompt", { configuracao: { ...configuracaoBasica, subagentesProntos } })).json()) as {
          mensagem: string;
        }).mensagem;
      expect(await previa("nenhum")).not.toContain("Subagentes prontos");
      expect(await previa(["testador"])).toMatch(/  - "testador" · .+: Faz testador\./);
      expect(await previa(["testador"])).not.toContain('"revisor"');
      expect(await previa(undefined)).toMatch(/  - "revisor" · .+: Faz revisor\./);
    });

    it.each<[unknown]>([["alguns"], [42], [[1]], [Array.from({ length: 31 }, (_, i) => `s${i}`)]])(
      "o PATCH recusa uma escolha de subagentes prontos inválida (%j) com 400",
      async (subagentesProntos) => {
        const resposta = await requisitar("PATCH", `/orquestradores/${orquestrador.id}/configuracao`, { subagentesProntos });

        expect(resposta.status).toBe(400);
        expect(orquestrador.configuracao.subagentesProntos).toBe("todos");
      },
    );

    it.each([
      [[{ nome: "executor", descricao: "a", prompt: "b" }], 'O nome "executor" é reservado; escolha outro.'],
      [[{ nome: "a-b", descricao: "a" }], "O prompt do subagente pronto deve ser um texto."],
      ["revisor", "Os subagentes prontos devem ser uma lista."],
    ])("PATCH /preferencias recusa subagentes prontos inválidos (%j) com 400", async (subagentesProntos, mensagem) => {
      const resposta = await requisitar("PATCH", "/preferencias", { subagentesProntos });

      expect(resposta.status).toBe(400);
      expect(await resposta.json()).toEqual({ erro: mensagem });
      expect(preferencias.atuais().subagentesProntos).toEqual([]);
    });

    it("PATCH /preferencias grava os perfis de instruções sem mexer no resto", async () => {
      await requisitar("PATCH", "/preferencias", { instrucoesPadrao: "Curto." });
      const resposta = await requisitar("PATCH", "/preferencias", {
        perfisDeInstrucoes: [{ nome: " Backend ", texto: "Use Jest.  \n\n\n\nRode o lint." }],
      });

      expect(resposta.status).toBe(200);
      expect(await resposta.json()).toEqual({
        instrucoesPadrao: "Curto.",
        subagentesProntos: [],
        perfisDeInstrucoes: [{ nome: "Backend", texto: "Use Jest.\n\nRode o lint." }],
        autorrecuperacao: true,
        motorPadrao: null,
        modoDoApp: "avancado",
        motorInicial: null,
      });
      expect(await (await requisitar("GET", "/preferencias")).json()).toMatchObject({
        perfisDeInstrucoes: [{ nome: "Backend", texto: "Use Jest.\n\nRode o lint." }],
      });
    });

    it.each([
      [[{ nome: "A", texto: "x" }, { nome: "a", texto: "y" }], 'Já existe um perfil de instruções chamado "a".'],
      [[{ nome: "", texto: "x" }], "Dê um nome ao perfil de instruções 1."],
      [[{ nome: "A", texto: "" }], 'Preencha o texto do perfil "A".'],
      [[{ nome: "A" }], "O texto do perfil de instruções deve ser um texto."],
      ["A", "Os perfis de instruções devem ser uma lista."],
    ])("PATCH /preferencias recusa perfis de instruções inválidos (%j) com 400", async (perfisDeInstrucoes, mensagem) => {
      const resposta = await requisitar("PATCH", "/preferencias", { perfisDeInstrucoes });

      expect(resposta.status).toBe(400);
      expect(await resposta.json()).toEqual({ erro: mensagem });
      expect(preferencias.atuais().perfisDeInstrucoes).toEqual([]);
    });

    it("GET e PATCH /preferencias leem e gravam a autorrecuperação, ligada por padrão", async () => {
      expect(await (await requisitar("GET", "/preferencias")).json()).toMatchObject({ autorrecuperacao: true });

      const desligada = await requisitar("PATCH", "/preferencias", { autorrecuperacao: false });
      expect(desligada.status).toBe(200);
      expect(await desligada.json()).toMatchObject({ autorrecuperacao: false });
      expect(preferencias.atuais().autorrecuperacao).toBe(false);

      // Mudar outro campo não religa.
      await requisitar("PATCH", "/preferencias", { instrucoesPadrao: "Curto." });
      expect(await (await requisitar("GET", "/preferencias")).json()).toMatchObject({
        instrucoesPadrao: "Curto.",
        autorrecuperacao: false,
      });

      const invalida = await requisitar("PATCH", "/preferencias", { autorrecuperacao: "sim" });
      expect(invalida.status).toBe(400);
      expect(await invalida.json()).toEqual({ erro: 'A opção "Autorrecuperação" deve ser verdadeira ou falsa.' });
      expect(preferencias.atuais().autorrecuperacao).toBe(false);
    });

    it("POST /cancelar sem pedido em andamento nem retomada agendada continua 409", async () => {
      const resposta = await postar(`/orquestradores/${orquestrador.id}/cancelar`, {});
      expect(resposta.status).toBe(409);
    });

    it("PATCH /preferencias recusa valor inválido com 400", async () => {
      const resposta = await requisitar("PATCH", "/preferencias", { instrucoesPadrao: ["a"] });

      expect(resposta.status).toBe(400);
      expect(await resposta.json()).toEqual({ erro: "As instruções gerais devem ser um texto." });
    });

    it("a prévia mostra o system prompt e a mensagem com as instruções que valeriam, sem salvar nada", async () => {
      preferencias.preferencias = PreferenciasGlobais.de({ instrucoesPadrao: "Global." });
      const resposta = await postar("/previa-do-prompt", {
        configuracao: { ...configuracaoBasica, instrucoesPersonalizadas: "Comece com PIRULITO." },
        pastaDeTrabalho: "painel",
      });

      expect(resposta.status).toBe(200);
      const previa = (await resposta.json()) as { instrucoesIniciais: string; mensagem: string; origemDasInstrucoes: string };
      expect(previa.origemDasInstrucoes).toBe("orquestrador");
      expect(previa.instrucoesIniciais).toContain(`Pasta de trabalho: ${path.join(raiz, "painel")}`);
      expect(previa.instrucoesIniciais).not.toContain("PIRULITO");
      expect(previa.mensagem).toContain("<instrucoes-do-usuario>\nComece com PIRULITO.\n</instrucoes-do-usuario>\n</configuracao-do-pedido>");
      expect(previa.mensagem).not.toContain("Global.");
      expect(previa.mensagem.endsWith("(aqui entra a sua mensagem)")).toBe(true);
      expect(orquestrador.configuracao.instrucoesPersonalizadas).toBe("");
    });

    it("a prévia sem instruções nem padrão não tem o bloco, e sem pasta usa um marcador", async () => {
      const resposta = await postar("/previa-do-prompt", { configuracao: configuracaoBasica });

      const previa = (await resposta.json()) as { instrucoesIniciais: string; mensagem: string; origemDasInstrucoes: unknown };
      expect(previa.origemDasInstrucoes).toBeNull();
      expect(previa.mensagem).not.toContain("instrucoes-do-usuario");
      expect(previa.instrucoesIniciais).toContain("Pasta de trabalho: <pasta de trabalho>");
    });

    it("a prévia ensina a delegar pela ferramenta do app com subagentes no Codex, e o navegador quando liberado", async () => {
      const comCodex = {
        ...configuracaoBasica,
        motorDosSubagentes: "codex",
        modeloDosSubagentes: "padrao",
        nivelDePermissao: "edicao_e_comandos",
        navegadorDoAgente: true,
      };

      const resposta = await postar("/previa-do-prompt", { configuracao: comCodex });
      const previa = (await resposta.json()) as { instrucoesIniciais: string; mensagem: string };
      const semDelegacao = (await (await postar("/previa-do-prompt", { configuracao: configuracaoBasica })).json()) as {
        instrucoesIniciais: string;
        mensagem: string;
      };

      expect(resposta.status).toBe(200);
      expect(previa.instrucoesIniciais).toContain("chame a ferramenta delegar_subtarefas");
      expect(previa.mensagem).toContain("- Como delegar: chame a ferramenta delegar_subtarefas");
      expect(previa.mensagem).toContain("- Navegador do agente: você tem um navegador próprio");
      expect(previa.mensagem).toContain("Os subagentes não têm o navegador");
      expect(semDelegacao.instrucoesIniciais).not.toContain("delegar_subtarefas");
      expect(semDelegacao.mensagem).not.toContain("delegar_subtarefas");
      expect(semDelegacao.mensagem).not.toContain("Navegador do agente");
    });

    it("a prévia mostra {{pasta}} e {{nome}} com os valores informados", async () => {
      const resposta = await postar("/previa-do-prompt", {
        configuracao: { ...configuracaoBasica, instrucoesPersonalizadas: "Em {{pasta}}, como {{ nome }}. {{outra}}" },
        pastaDeTrabalho: "painel",
        nome: "  Painel  ",
      });

      expect(resposta.status).toBe(200);
      const previa = (await resposta.json()) as { mensagem: string };
      expect(previa.mensagem).toContain(`Em ${path.join(raiz, "painel")}, como Painel. {{outra}}`);
    });

    it("a prévia sem pasta nem nome mostra os marcadores no lugar das variáveis, também nas gerais", async () => {
      preferencias.preferencias = PreferenciasGlobais.de({ instrucoesPadrao: "Em {{pasta}}, como {{nome}}." });
      const resposta = await postar("/previa-do-prompt", { configuracao: configuracaoBasica });

      const previa = (await resposta.json()) as { mensagem: string; origemDasInstrucoes: string };
      expect(previa.origemDasInstrucoes).toBe("padrao");
      expect(previa.mensagem).toContain("Em <pasta de trabalho>, como <nome do orquestrador>.");
    });

    it("a prévia recusa nome que não é texto com 400", async () => {
      const resposta = await postar("/previa-do-prompt", { configuracao: configuracaoBasica, nome: 42 });

      expect(resposta.status).toBe(400);
      expect(await resposta.json()).toEqual({ erro: "O nome deve ser um texto." });
    });

    it("a prévia aceita pasta fora da pasta dos projetos", async () => {
      const fora = path.resolve("/outro/lugar");
      const resposta = await postar("/previa-do-prompt", { configuracao: configuracaoBasica, pastaDeTrabalho: fora });

      expect(resposta.status).toBe(200);
      const previa = (await resposta.json()) as { instrucoesIniciais: string };
      expect(previa.instrucoesIniciais).toContain(`Pasta de trabalho: ${fora}`);
    });

    it("a prévia mostra a regra dos servidores da plataforma do computador", async () => {
      const comComandos = { ...configuracaoBasica, nivelDePermissao: "edicao_e_comandos" };
      const aplicacao = express();
      aplicacao.use(express.json());
      aplicacao.use(
        "/api",
        criarOrquestradoresRoutes({
          servico,
          repositorio,
          canal: new CanalDeEventos(),
          explorador,
          anexos: new ArmazemDeAnexosEmArquivo(path.join(tmpdir(), "orquestrador-rotas-teste")),
          preferencias,
          pastaRaiz: raiz,
          plataforma: "windows",
        }),
      );
      const noWindows = aplicacao.listen(0, "127.0.0.1");
      await once(noWindows, "listening");
      try {
        const resposta = await fetch(`http://127.0.0.1:${(noWindows.address() as AddressInfo).port}/api/previa-do-prompt`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ configuracao: comComandos }),
        });
        const previa = (await resposta.json()) as { mensagem: string };
        expect(previa.mensagem).toContain(`- ${REGRA_DOS_SERVIDORES_WINDOWS}`);
        expect(previa.mensagem).not.toContain(REGRA_DOS_SERVIDORES_UNIX);
      } finally {
        noWindows.close();
        await once(noWindows, "close");
      }

      // Sem a plataforma nas dependências, vale a do unix.
      const padrao = (await (await postar("/previa-do-prompt", { configuracao: comComandos })).json()) as {
        mensagem: string;
      };
      expect(padrao.mensagem).toContain(`- ${REGRA_DOS_SERVIDORES_UNIX}`);
    });
  });
});

describe("rotas de orquestradores — economia de tokens", () => {
  const raiz = path.resolve("/projetos");
  let servidor: Server;
  let base: string;
  let repositorio: RepositorioEmMemoria;
  let servico: ServicoDeOrquestracao;
  let explorador: ExploradorDePastas;
  const consultas: ConsultaDeEsforcoHerdado[] = [];
  let ids = 0;

  const consumo = ConsumoDoTurno.criar({
    principal: UsoDeTokens.criar({ entrada: 6, criacaoDeCache: 33062, leituraDeCache: 62885, saida: 383 }),
    subagentes: UsoDeTokens.vazio,
    subagentesMedidos: 0,
    parcial: false,
    modeloDoPrincipal: "claude-opus-5-5",
  });

  beforeAll(async () => {
    repositorio = new RepositorioEmMemoria();
    explorador = new ExploradorDePastas(raiz);
    const anexos = new ArmazemDeAnexosEmArquivo(path.join(tmpdir(), "orquestrador-rotas-economia-teste"));
    servico = new ServicoDeOrquestracao({
      repositorio,
      motor: new MotorImediato(),
      execucoes: new ControleDeExecucoesEmMemoria(),
      publicador: { publicar: () => undefined, sinalizar: () => undefined },
      anexos,
      worktrees: {
        preparar: async (_id, pastaDeTrabalho) => ({ cwd: pastaDeTrabalho, worktree: null }),
        concluir: async () => false,
      },
      pastaDeArtefatos: (orquestradorId) => path.join(tmpdir(), "orquestrador-rotas-economia-teste-artefatos", orquestradorId),
      preferencias: new PreferenciasEmMemoria(),
      gerarId: () => `e${++ids}`,
      agora: () => new Date("2026-10-28T12:00:00Z"),
      medidor: { medirTurno: async () => consumo },
      esforcoDaMaquina: {
        herdadoPara: async (consulta) => {
          consultas.push(consulta);
          return consulta.modelo === "opus"
            ? EsforcoHerdado.criar({ nivel: "maximo", origem: "CLAUDE_CODE_EFFORT_LEVEL", modelo: consulta.modeloReal })
            : null;
        },
      },
    });

    const aplicacao = express();
    aplicacao.use(express.json());
    aplicacao.use(
      "/api",
      criarOrquestradoresRoutes({
        servico,
        repositorio,
        canal: new CanalDeEventos(),
        explorador,
        anexos,
        preferencias: new PreferenciasEmMemoria(),
        pastaRaiz: raiz,
      }),
    );
    servidor = aplicacao.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api`;
  });

  afterAll(async () => {
    servidor.close();
    await once(servidor, "close");
  });

  let orquestrador: Orquestrador;

  beforeEach(async () => {
    consultas.length = 0;
    // O repositório vale para o describe todo, e o nome é único por pasta.
    repositorio.orquestradores.clear();
    orquestrador = await servico.criarOrquestrador({
      nome: "Painel",
      pastaDeTrabalho: PastaDeTrabalho.dentroDe(raiz, "painel"),
      configuracao: {
        modeloDoOrquestrador: "opus",
        modeloDosSubagentes: "haiku",
        quantidadeDeSubagentes: { modo: "fixa", limite: 3 },
        nivelDePermissao: "edicao_e_comandos",
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function aplicar(id: string, corpo: unknown): Promise<Response> {
    return fetch(`${base}/orquestradores/${id}/configuracao/predefinicao`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    });
  }

  it("GET /predefinicoes lista o modo econômico", async () => {
    const resposta = await fetch(`${base}/predefinicoes`);

    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual([
      {
        nome: "automatico",
        rotulo: "Automático",
        descricao: expect.any(String),
        configuracao: {
          modelosAutomaticos: true,
          modeloDoOrquestrador: "sonnet",
          esforcoDoOrquestrador: "medio",
          modeloDosSubagentes: "sonnet",
          esforcoDosSubagentes: "medio",
        },
      },
      {
        nome: "economico",
        rotulo: "Modo econômico",
        descricao: expect.any(String),
        configuracao: {
          modeloDoOrquestrador: "opus",
          esforcoDoOrquestrador: "medio",
          modeloDosSubagentes: "sonnet",
          esforcoDosSubagentes: "medio",
          quantidadeDeSubagentes: { modo: "automatica", limite: 1 },
          modelosAutomaticos: false,
        },
      },
    ]);
  });

  it("o resumo traz predefinicaoCorrespondente null antes de aplicar", async () => {
    const detalhe = (await (await fetch(`${base}/orquestradores/${orquestrador.id}`)).json()) as Record<string, unknown>;
    const lista = (await (await fetch(`${base}/orquestradores`)).json()) as Array<Record<string, unknown>>;

    expect(detalhe.predefinicaoCorrespondente).toBeNull();
    expect(lista.find((item) => item.id === orquestrador.id)?.predefinicaoCorrespondente).toBeNull();
  });

  it("aplicar responde 200 com o mesmo corpo do PATCH da configuração", async () => {
    const resposta = await aplicar(orquestrador.id, { predefinicao: "economico" });

    expect(resposta.status).toBe(200);
    const corpo = (await resposta.json()) as Record<string, unknown>;
    expect(corpo).toMatchObject({
      id: orquestrador.id,
      predefinicaoCorrespondente: "economico",
      configuracao: { modeloDosSubagentes: "sonnet", nivelDePermissao: "edicao_e_comandos", permitirCommitEPush: false },
    });
    expect(repositorio.eventos.at(-1)).toMatchObject({ tipo: "configuracao_alterada", predefinicao: "economico" });

    const patch = await fetch(`${base}/orquestradores/${orquestrador.id}/configuracao`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(Object.keys((await patch.json()) as object).sort()).toEqual(Object.keys(corpo).sort());

    const editado = await fetch(`${base}/orquestradores/${orquestrador.id}/configuracao`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ esforcoDoOrquestrador: "alto" }),
    });
    expect(((await editado.json()) as Record<string, unknown>).predefinicaoCorrespondente).toBeNull();
  });

  it.each([[{ predefinicao: "turbo" }], [{ predefinicao: 1 }], [{}]])(
    "aplicar recusa %j com 400",
    async (corpo) => {
      const resposta = await aplicar(orquestrador.id, corpo);

      expect(resposta.status).toBe(400);
      expect(await resposta.json()).toEqual({ erro: "Predefinição desconhecida." });
    },
  );

  it("aplicar em orquestrador inexistente responde 404", async () => {
    const resposta = await aplicar("nao-existe", { predefinicao: "economico" });

    expect(resposta.status).toBe(404);
    expect(await resposta.json()).toEqual({ erro: "Orquestrador não encontrado." });
  });

  it("GET /orquestradores/:id/esforco-herdado usa os modelos da configuração e o modelo medido", async () => {
    const mensagem = await fetch(`${base}/orquestradores/${orquestrador.id}/mensagens`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texto: "analise" }),
    });
    expect(mensagem.status).toBe(202);
    await vi.waitFor(() =>
      expect(repositorio.eventos.at(-1)).toMatchObject({ tipo: "consumo_do_turno_medido" }),
    );

    const resposta = await fetch(`${base}/orquestradores/${orquestrador.id}/esforco-herdado`);

    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({
      orquestrador: { nivel: "maximo", origem: "CLAUDE_CODE_EFFORT_LEVEL", modelo: "claude-opus-5-5", deveAvisar: true },
      subagentes: null,
    });
    expect(consultas).toEqual([
      { modelo: "opus", pastaDoProjeto: orquestrador.pastaDeTrabalho.caminho, modeloReal: "claude-opus-5-5" },
      { modelo: "haiku", pastaDoProjeto: orquestrador.pastaDeTrabalho.caminho, modeloReal: null },
    ]);
  });

  it("GET /orquestradores/:id/esforco-herdado responde 404 para inexistente", async () => {
    const resposta = await fetch(`${base}/orquestradores/nao-existe/esforco-herdado`);

    expect(resposta.status).toBe(404);
    expect(await resposta.json()).toEqual({ erro: "Orquestrador não encontrado." });
  });

  it("GET /esforco-herdado consulta os modelos e a pasta do formulário", async () => {
    vi.spyOn(explorador, "existe").mockResolvedValue(true);

    const resposta = await fetch(
      `${base}/esforco-herdado?modeloDoOrquestrador=sonnet&modeloDosSubagentes=opus&pasta=painel`,
    );

    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({
      orquestrador: null,
      subagentes: { nivel: "maximo", origem: "CLAUDE_CODE_EFFORT_LEVEL", modelo: null, deveAvisar: true },
    });
    expect(consultas).toEqual([
      { modelo: "sonnet", pastaDoProjeto: path.join(raiz, "painel"), modeloReal: null },
      { modelo: "opus", pastaDoProjeto: path.join(raiz, "painel"), modeloReal: null },
    ]);
  });

  it.each<[string, string]>([
    ["modeloDoOrquestrador=turbo&modeloDosSubagentes=opus&pasta=painel", "Modelo do orquestrador inválido."],
    ["modeloDoOrquestrador=opus&modeloDosSubagentes=opus", "Escolha a pasta de trabalho."],
  ])("GET /esforco-herdado recusa %s com 400", async (query, mensagem) => {
    const resposta = await fetch(`${base}/esforco-herdado?${query}`);

    expect(resposta.status).toBe(400);
    expect(await resposta.json()).toEqual({ erro: mensagem });
  });

  it("GET /esforco-herdado recusa pasta fora da raiz e pasta inexistente", async () => {
    const fora = await fetch(`${base}/esforco-herdado?modeloDoOrquestrador=opus&modeloDosSubagentes=opus&pasta=..%2F..`);
    vi.spyOn(explorador, "existe").mockResolvedValue(false);
    const inexistente = await fetch(
      `${base}/esforco-herdado?modeloDoOrquestrador=opus&modeloDosSubagentes=opus&pasta=sumiu`,
    );

    expect(fora.status).toBe(400);
    expect(inexistente.status).toBe(400);
    expect(await inexistente.json()).toEqual({ erro: `A pasta "${path.join(raiz, "sumiu")}" não existe.` });
  });

  it("GET /pastas/navegar com estrito=1 recusa caminho inexistente com 400", async () => {
    const alvo = path.join(raiz, "sumiu");
    const resposta = await fetch(`${base}/pastas/navegar?caminho=${encodeURIComponent(alvo)}&estrito=1`);

    expect(resposta.status).toBe(400);
    expect(await resposta.json()).toEqual({ erro: `A pasta "${alvo}" não existe.` });
  });
});

/** Os históricos de cada Orquestrador, para a rota de eventos ao vivo. */
class RepositorioDeHistoricos implements RepositorioDeOrquestradores {
  readonly historicos = new Map<string, EventoRegistrado[]>();
  /** O que a lista devolve (só a rota do consumo usa). */
  orquestradores: Orquestrador[] = [];

  listar(): readonly Orquestrador[] {
    return this.orquestradores;
  }
  buscarPorId(id: string): Orquestrador | null {
    return this.historicos.has(id) ? ({ id } as unknown as Orquestrador) : null;
  }
  async salvar(): Promise<void> {}
  async remover(): Promise<void> {}
  anexarEvento(): EventoRegistrado {
    throw new Error("não usado nestes testes");
  }
  arquivarConversa(): ConversaArquivada {
    throw new Error("não usado nestes testes");
  }
  lerEventos(orquestradorId: string, depoisDaSequencia: number): readonly EventoRegistrado[] {
    return (this.historicos.get(orquestradorId) ?? []).filter((evento) => evento.sequencia > depoisDaSequencia);
  }
}

describe("rotas de orquestradores — eventos de vários orquestradores numa conexão só", () => {
  let servidor: Server;
  let base: string;
  let repositorio: RepositorioDeHistoricos;
  let canal: CanalDeEventos;

  const evento = (sequencia: number): EventoRegistrado => ({
    tipo: "turno_cancelado",
    turnoId: "t1",
    sequencia,
    em: "agora",
  });

  beforeAll(async () => {
    repositorio = new RepositorioDeHistoricos();
    canal = new CanalDeEventos();
    const aplicacao = express();
    aplicacao.use(
      "/api",
      criarOrquestradoresRoutes({
        // A rota de eventos não usa o serviço.
        servico: {} as unknown as ServicoDeOrquestracao,
        repositorio,
        canal,
        explorador: new ExploradorDePastas(path.resolve("/projetos")),
        anexos: new ArmazemDeAnexosEmArquivo(path.join(tmpdir(), "orquestrador-rotas-teste")),
        preferencias: new PreferenciasEmMemoria(),
        pastaRaiz: path.resolve("/projetos"),
      }),
    );
    servidor = aplicacao.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api`;
  });

  afterAll(async () => {
    servidor.closeAllConnections();
    servidor.close();
    await once(servidor, "close");
  });

  /** Lê o stream até ter `quantas` mensagens com dados; devolve cada uma como [tipo, dados]. */
  async function lerMensagens(
    leitor: ReadableStreamDefaultReader<Uint8Array>,
    quantas: number,
    acumulado: { texto: string },
  ): Promise<[string, unknown][]> {
    const decodificador = new TextDecoder();
    const mensagens = (): [string, unknown][] =>
      acumulado.texto
        .split("\n\n")
        .filter((bloco) => bloco.includes("data: "))
        .map((bloco) => {
          const tipo = /^event: (.+)$/m.exec(bloco)?.[1] ?? "message";
          const dados = /^data: (.+)$/m.exec(bloco)?.[1] ?? "null";
          return [tipo, JSON.parse(dados) as unknown];
        });
    while (mensagens().length < quantas) {
      const { value, done } = await leitor.read();
      if (done) {
        break;
      }
      acumulado.texto += decodificador.decode(value, { stream: true });
    }
    return mensagens();
  }

  it("manda o histórico e os eventos novos de cada orquestrador, marcados com o id, e ignora ids desconhecidos", async () => {
    repositorio.historicos.set("o1", [evento(1), evento(2), evento(3)]);
    repositorio.historicos.set("o2", [evento(1), evento(2)]);

    const resposta = await fetch(`${base}/eventos-dos-orquestradores?orquestradores=o1:1,o2:0,sumiu:0`);
    expect(resposta.status).toBe(200);
    expect(resposta.headers.get("content-type")).toContain("text/event-stream");
    const leitor = resposta.body!.getReader();
    const acumulado = { texto: "" };

    try {
      expect(await lerMensagens(leitor, 4, acumulado)).toEqual([
        ["message", { orquestradorId: "o1", evento: evento(2) }],
        ["message", { orquestradorId: "o1", evento: evento(3) }],
        ["message", { orquestradorId: "o2", evento: evento(1) }],
        ["message", { orquestradorId: "o2", evento: evento(2) }],
      ]);

      canal.publicar("o2", evento(3));
      canal.publicar("o2", evento(3)); // repetido: não sai de novo
      canal.sinalizar("o1", { turnoId: "t9", em: "agora", tokensPensando: 50 });

      expect((await lerMensagens(leitor, 6, acumulado)).slice(4)).toEqual([
        ["message", { orquestradorId: "o2", evento: evento(3) }],
        ["sinal", { orquestradorId: "o1", sinal: { turnoId: "t9", em: "agora", tokensPensando: 50 } }],
      ]);
      expect(acumulado.texto).not.toContain("sumiu");
    } finally {
      await leitor.cancel();
    }
  });

  it.each<[string, string]>([
    ["", "Informe de quais orquestradores quer os eventos."],
    [
      `?orquestradores=${Array.from({ length: MAXIMO_DE_ORQUESTRADORES_POR_CONEXAO + 1 }, (_, i) => `o${i}:0`).join(",")}`,
      `Acompanhe no máximo ${MAXIMO_DE_ORQUESTRADORES_POR_CONEXAO} orquestradores por conexão.`,
    ],
  ])("recusa a consulta %# com 400", async (consulta, mensagem) => {
    const resposta = await fetch(`${base}/eventos-dos-orquestradores${consulta}`);

    expect(resposta.status).toBe(400);
    expect(await resposta.json()).toEqual({ erro: mensagem });
  });

  describe("GET /consumo-dos-orquestradores", () => {
    const uso = (entrada: number, saida: number) => ({ entrada, criacaoDeCache: 0, leituraDeCache: 0, saida });
    const medido = (sequencia: number, entrada: number, parcial = false): EventoRegistrado => ({
      tipo: "consumo_do_turno_medido",
      turnoId: `t${sequencia}`,
      consumo: {
        principal: uso(entrada, 10),
        subagentes: uso(entrada, 0),
        subagentesMedidos: 1,
        parcial,
        indiceDeCusto: 0,
        modeloDoPrincipal: null,
      },
      sequencia,
      em: "agora",
    });

    afterEach(() => {
      repositorio.orquestradores = [];
      repositorio.historicos.clear();
    });

    it("soma os turnos medidos da conversa atual de cada um, do maior índice para o menor, sem quem não tem medição", async () => {
      repositorio.orquestradores = [
        { id: "o1", nome: "Painel" },
        { id: "o2", nome: "Sem pedidos" },
        { id: "o3", nome: "Backend" },
      ] as unknown as Orquestrador[];
      repositorio.historicos.set("o1", [evento(1), medido(2, 100), medido(3, 50, true)]);
      repositorio.historicos.set("o2", [evento(1)]);
      repositorio.historicos.set("o3", [medido(1, 1000)]);

      const resposta = await fetch(`${base}/consumo-dos-orquestradores`);

      expect(resposta.status).toBe(200);
      expect(await resposta.json()).toEqual([
        {
          id: "o3",
          nome: "Backend",
          turnosMedidos: 1,
          parcial: false,
          uso: uso(2000, 10),
          indiceDeCusto: 2050,
        },
        {
          id: "o1",
          nome: "Painel",
          turnosMedidos: 2,
          parcial: true,
          uso: uso(300, 20),
          indiceDeCusto: 400,
        },
      ]);
    });

    it("sem orquestradores ou sem medição, responde a lista vazia", async () => {
      repositorio.orquestradores = [{ id: "o1", nome: "Painel" }] as unknown as Orquestrador[];
      repositorio.historicos.set("o1", [evento(1)]);

      const resposta = await fetch(`${base}/consumo-dos-orquestradores`);

      expect(resposta.status).toBe(200);
      expect(await resposta.json()).toEqual([]);
    });
  });
});

describe("rotas de orquestradores — vários motores", () => {
  const raiz = path.resolve("/projetos");
  let servidor: Server;
  let base: string;
  let repositorio: RepositorioEmMemoria;
  let motor: MotorImediato;
  let servico: ServicoDeOrquestracao;
  const consultas: ConsultaDeEsforcoHerdado[] = [];
  let ids = 0;

  beforeAll(async () => {
    repositorio = new RepositorioEmMemoria();
    motor = new MotorImediato();
    const explorador = new ExploradorDePastas(raiz);
    vi.spyOn(explorador, "existe").mockResolvedValue(true);
    const anexos = new ArmazemDeAnexosEmArquivo(path.join(tmpdir(), "orquestrador-rotas-motores-teste"));
    const preferencias = new PreferenciasEmMemoria();
    servico = new ServicoDeOrquestracao({
      repositorio,
      motor,
      execucoes: new ControleDeExecucoesEmMemoria(),
      publicador: { publicar: () => undefined, sinalizar: () => undefined },
      anexos,
      worktrees: {
        preparar: async (_id, pastaDeTrabalho) => ({ cwd: pastaDeTrabalho, worktree: null }),
        concluir: async () => false,
      },
      pastaDeArtefatos: (orquestradorId) => path.join(tmpdir(), "orquestrador-rotas-motores-artefatos", orquestradorId),
      preferencias,
      gerarId: () => `m${++ids}`,
      agora: () => new Date("2026-10-28T12:00:00Z"),
      esforcoDaMaquina: {
        herdadoPara: async (consulta: ConsultaDeEsforcoHerdado) => {
          consultas.push(consulta);
          return EsforcoHerdado.criar({ nivel: "maximo", origem: "CLAUDE_CODE_EFFORT_LEVEL", modelo: null });
        },
      },
    });

    const aplicacao = express();
    aplicacao.use(express.json());
    aplicacao.use(
      "/api",
      criarOrquestradoresRoutes({
        servico,
        repositorio,
        canal: new CanalDeEventos(),
        explorador,
        anexos,
        preferencias,
        pastaRaiz: raiz,
        // Um agente ACP cadastrado (Qwen Code) existe ao lado dos embutidos.
        motorExiste: (motor) => ehMotorEmbutido(motor) || motor === "qwen-code",
      }),
    );
    servidor = aplicacao.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api`;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    servidor.close();
    await once(servidor, "close");
  });

  beforeEach(() => {
    consultas.length = 0;
    // O repositório vale para o describe todo, e o nome é único por pasta.
    repositorio.orquestradores.clear();
  });

  const criacao = {
    nome: "Novo",
    pastaDeTrabalho: raiz,
    modeloDoOrquestrador: "opus",
    modeloDosSubagentes: "haiku",
    quantidadeDeSubagentes: { modo: "fixa", limite: 1 },
    nivelDePermissao: "leitura",
  };

  async function requisitar(metodo: string, caminho: string, corpo?: unknown): Promise<Response> {
    return fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { "Content-Type": "application/json" },
      ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
    });
  }

  async function criar(extra: Record<string, unknown> = {}): Promise<{ id: string; configuracao: Record<string, unknown> }> {
    const resposta = await requisitar("POST", "/orquestradores", { ...criacao, ...extra });
    expect(resposta.status).toBe(201);
    return (await resposta.json()) as { id: string; configuracao: Record<string, unknown> };
  }

  const alterar = (id: string, corpo: unknown) => requisitar("PATCH", `/orquestradores/${id}/configuracao`, corpo);

  const padroes = { motorDoOrquestrador: "claude-code", motorDosSubagentes: "claude-code", ordemDeReserva: [] };

  it("o POST sem os campos novos cria como sempre: Claude Code nos dois papéis, os mesmos modelos e sem reserva", async () => {
    const criado = await criar();

    expect(criado.configuracao).toMatchObject({ ...padroes, modeloDoOrquestrador: "opus", modeloDosSubagentes: "haiku" });
    const detalhe = (await (await fetch(`${base}/orquestradores/${criado.id}`)).json()) as { configuracao: unknown };
    expect(detalhe.configuracao).toMatchObject(padroes);
    const lista = (await (await fetch(`${base}/orquestradores`)).json()) as Array<{ id: string; configuracao: unknown }>;
    expect(lista.find((item) => item.id === criado.id)?.configuracao).toMatchObject(padroes);
  });

  it("o POST aceita o motor de cada papel, modelos do motor e a ordem de reserva, e os devolve", async () => {
    const criado = await criar({
      motorDoOrquestrador: "codex",
      modeloDoOrquestrador: "gpt-5.1-codex",
      motorDosSubagentes: "copilot",
      modeloDosSubagentes: "padrao",
      ordemDeReserva: ["claude-code", "copilot"],
    });

    expect(criado.configuracao).toMatchObject({
      motorDoOrquestrador: "codex",
      modeloDoOrquestrador: "gpt-5.1-codex",
      motorDosSubagentes: "copilot",
      modeloDosSubagentes: "padrao",
      ordemDeReserva: ["claude-code", "copilot"],
    });
    expect(repositorio.buscarPorId(criado.id)?.configuracao.motoresEmOrdem).toEqual(["codex", "claude-code", "copilot"]);
  });

  it.each<[string, Record<string, unknown>, string]>([
    ["motor do orquestrador desconhecido", { motorDoOrquestrador: "grok" }, "Motor desconhecido: grok."],
    ["motor do orquestrador sem a forma de um id", { motorDoOrquestrador: "Grok CLI!" }, "Motor do orquestrador inválido."],
    ["motor dos subagentes que não é texto", { motorDosSubagentes: 3 }, "Motor dos subagentes inválido."],
    ["motor dos subagentes desconhecido", { motorDosSubagentes: "opencode", modeloDosSubagentes: "padrao" }, "Motor desconhecido: opencode."],
    ["reserva com motor desconhecido", { ordemDeReserva: ["grok"] }, "Motor desconhecido: grok."],
    ["reserva que não é uma lista", { ordemDeReserva: "codex" }, "A ordem de reserva deve ser uma lista de motores."],
    ["reserva com motor repetido", { ordemDeReserva: ["codex", "codex"] }, "A ordem de reserva não pode repetir motores."],
    ["reserva com o motor do orquestrador", { ordemDeReserva: ["claude-code"] }, "O motor do orquestrador não pode estar na ordem de reserva."],
    ["modelo que não serve ao Claude Code", { modeloDoOrquestrador: "gpt-5" }, "Modelo do orquestrador inválido."],
    ["modelo com caracteres proibidos", { motorDoOrquestrador: "codex", modeloDoOrquestrador: "gpt 5; rm" }, "Modelo do orquestrador inválido."],
    ["'padrao' no Claude Code", { modeloDosSubagentes: "padrao" }, "Modelo dos subagentes inválido."],
  ])("o POST recusa %s com 400", async (_nome, extra, mensagem) => {
    const total = repositorio.listar().length;

    const resposta = await requisitar("POST", "/orquestradores", { ...criacao, ...extra });

    expect(resposta.status).toBe(400);
    expect(await resposta.json()).toEqual({ erro: mensagem });
    expect(repositorio.listar()).toHaveLength(total);
  });

  it("aceita um agente ACP cadastrado em qualquer papel e na reserva, e o turno vai a ele pelo id", async () => {
    const criado = await criar({
      motorDoOrquestrador: "qwen-code",
      modeloDoOrquestrador: "padrao",
      ordemDeReserva: ["claude-code"],
    });
    expect(criado.configuracao).toMatchObject({ motorDoOrquestrador: "qwen-code", modeloDoOrquestrador: "padrao" });

    const nosSubagentes = await alterar(criado.id, { motorDosSubagentes: "qwen-code", ordemDeReserva: ["codex"] });
    expect(nosSubagentes.status).toBe(200);
    const previa = await requisitar("POST", "/previa-do-prompt", {
      configuracao: { ...criacao, motorDoOrquestrador: "qwen-code", modeloDoOrquestrador: "padrao" },
    });
    expect(previa.status).toBe(200);

    await requisitar("POST", `/orquestradores/${criado.id}/mensagens`, { texto: "oi" });
    await vi.waitFor(() => expect(repositorio.buscarPorId(criado.id)?.situacao).toBe("ocioso"));
    expect(motor.pedidos.at(-1)).toMatchObject({ motor: "qwen-code" });
    expect(repositorio.eventos.find((evento) => evento.tipo === "turno_iniciado")).toMatchObject({ motor: "qwen-code" });
  });

  it("o PATCH troca o motor e a reserva; trocar o motor sem escolher o modelo volta ao modelo padrão dele", async () => {
    const criado = await criar();

    const resposta = await alterar(criado.id, { motorDoOrquestrador: "codex", ordemDeReserva: ["claude-code"] });

    expect(resposta.status).toBe(200);
    expect(((await resposta.json()) as { configuracao: unknown }).configuracao).toMatchObject({
      motorDoOrquestrador: "codex",
      modeloDoOrquestrador: "padrao",
      // O outro papel não muda.
      motorDosSubagentes: "claude-code",
      modeloDosSubagentes: "haiku",
      ordemDeReserva: ["claude-code"],
    });
    expect(repositorio.eventos.at(-1)).toMatchObject({
      tipo: "configuracao_alterada",
      configuracao: { motorDoOrquestrador: "codex", ordemDeReserva: ["claude-code"] },
    });
  });

  it("o PATCH aceita o motor junto com o modelo, e só o modelo vale para o motor que o Orquestrador já tem", async () => {
    const criado = await criar();

    const noCodex = await alterar(criado.id, { motorDoOrquestrador: "codex", modeloDoOrquestrador: "gpt-5" });
    const soOModelo = await alterar(criado.id, { modeloDoOrquestrador: "o3-mini" });
    const invalido = await alterar(criado.id, { modeloDoOrquestrador: "modelo/com/barra" });

    expect(((await noCodex.json()) as { configuracao: unknown }).configuracao).toMatchObject({
      motorDoOrquestrador: "codex",
      modeloDoOrquestrador: "gpt-5",
    });
    expect(((await soOModelo.json()) as { configuracao: unknown }).configuracao).toMatchObject({ modeloDoOrquestrador: "o3-mini" });
    expect(invalido.status).toBe(400);
    expect(await invalido.json()).toEqual({ erro: "Modelo do orquestrador inválido." });
  });

  it("o PATCH sem os campos novos mantém o motor e a reserva, e outro campo não os desfaz", async () => {
    const criado = await criar({ ordemDeReserva: ["codex"] });

    const resposta = await alterar(criado.id, { nivelDePermissao: "edicao" });

    expect(((await resposta.json()) as { configuracao: unknown }).configuracao).toMatchObject({
      ...padroes,
      ordemDeReserva: ["codex"],
      nivelDePermissao: "edicao",
    });
  });

  it("o PATCH recusa, com mensagem clara, reserva e modelo que não servem ao motor atual", async () => {
    const criado = await criar();
    const recusas: Array<[Record<string, unknown>, string]> = [
      [{ modeloDoOrquestrador: "gpt-5" }, "Modelo inválido. Use opus, sonnet ou haiku."],
      [{ ordemDeReserva: ["claude-code"] }, "O motor do orquestrador não pode estar na ordem de reserva."],
      [{ ordemDeReserva: ["codex", "codex"] }, "A ordem de reserva não pode repetir motores."],
      [{ motorDoOrquestrador: "grok" }, "Motor desconhecido: grok."],
      [{ ordemDeReserva: [1] }, "Motor de reserva inválido."],
    ];

    for (const [corpo, mensagem] of recusas) {
      const resposta = await alterar(criado.id, corpo);
      expect(resposta.status).toBe(400);
      expect(await resposta.json()).toEqual({ erro: mensagem });
    }
    expect(repositorio.buscarPorId(criado.id)?.configuracao.paraDados()).toMatchObject({
      ...padroes,
      modeloDoOrquestrador: "opus",
    });
  });

  it("a prévia do prompt aceita a configuração com os campos novos (e sem eles)", async () => {
    const sem = await requisitar("POST", "/previa-do-prompt", { configuracao: criacao });
    const com = await requisitar("POST", "/previa-do-prompt", {
      configuracao: { ...criacao, motorDoOrquestrador: "codex", modeloDoOrquestrador: "padrao", ordemDeReserva: ["claude-code"] },
    });
    const invalida = await requisitar("POST", "/previa-do-prompt", { configuracao: { ...criacao, modeloDoOrquestrador: "turbo" } });

    expect(sem.status).toBe(200);
    expect(com.status).toBe(200);
    expect(invalida.status).toBe(400);
    expect(await invalida.json()).toEqual({ erro: "Modelo do orquestrador inválido." });
  });

  it("compactar conversas longas nasce desligada, é criada e alterada pela API e recusa valor inválido", async () => {
    const criado = await criar();
    expect(criado.configuracao).toMatchObject({ compactarConversasLongas: false });

    const ligada = await alterar(criado.id, { compactarConversasLongas: true });
    expect(ligada.status).toBe(200);
    expect(((await ligada.json()) as { configuracao: unknown }).configuracao).toMatchObject({
      compactarConversasLongas: true,
    });
    const comOpcao = await criar({ nome: "Compacta", compactarConversasLongas: true });
    expect(comOpcao.configuracao).toMatchObject({ compactarConversasLongas: true });

    const invalida = await alterar(criado.id, { compactarConversasLongas: "sim" });
    expect(invalida.status).toBe(400);
    expect(await invalida.json()).toEqual({ erro: 'A opção "Compactar conversas longas" deve ser verdadeira ou falsa.' });
  });

  it("o navegador do agente nasce desligado, é criado e alterado pela API e vai ao pedido de turno", async () => {
    const criado = await criar();
    expect(criado.configuracao).toMatchObject({ navegadorDoAgente: false });

    const ligado = await alterar(criado.id, { navegadorDoAgente: true });
    expect(ligado.status).toBe(200);
    expect(((await ligado.json()) as { configuracao: unknown }).configuracao).toMatchObject({ navegadorDoAgente: true });
    // Outro campo não o desliga.
    const outro = await alterar(criado.id, { nivelDePermissao: "edicao_e_comandos" });
    expect(((await outro.json()) as { configuracao: unknown }).configuracao).toMatchObject({
      navegadorDoAgente: true,
      nivelDePermissao: "edicao_e_comandos",
    });

    const comNavegador = await criar({ nome: "Com navegador", navegadorDoAgente: true });
    expect(comNavegador.configuracao).toMatchObject({ navegadorDoAgente: true });
    await requisitar("POST", `/orquestradores/${comNavegador.id}/mensagens`, { texto: "oi" });
    await vi.waitFor(() => expect(repositorio.buscarPorId(comNavegador.id)?.situacao).toBe("ocioso"));
    expect(motor.pedidos.at(-1)?.configuracao.navegadorDoAgente).toBe(true);
  });

  it("recusa, com mensagem clara, o navegador do agente que não é verdadeiro ou falso", async () => {
    const criado = await criar();

    const naCriacao = await requisitar("POST", "/orquestradores", { ...criacao, navegadorDoAgente: "sim" });
    const naAlteracao = await alterar(criado.id, { navegadorDoAgente: 1 });

    for (const resposta of [naCriacao, naAlteracao]) {
      expect(resposta.status).toBe(400);
      expect(await resposta.json()).toEqual({ erro: 'A opção "Navegador do agente" deve ser verdadeira ou falsa.' });
    }
  });

  it("o motor que o Orquestrador usa vai ao motor de agentes no pedido de turno", async () => {
    const criado = await criar({ motorDoOrquestrador: "codex", modeloDoOrquestrador: "padrao" });

    const resposta = await requisitar("POST", `/orquestradores/${criado.id}/mensagens`, { texto: "oi" });

    expect(resposta.status).toBe(202);
    await vi.waitFor(() => expect(repositorio.buscarPorId(criado.id)?.situacao).toBe("ocioso"));
    expect(motor.pedidos.at(-1)).toMatchObject({ motor: "codex", contextoDaTroca: null, sessaoId: "", sessaoIniciada: false });
  });

  it("GET /esforco-herdado: só o Claude Code herda esforço; com motor novo no papel, ele vem nulo", async () => {
    const resposta = await fetch(
      `${base}/esforco-herdado?motorDoOrquestrador=codex&modeloDoOrquestrador=padrao&modeloDosSubagentes=opus&pasta=painel`,
    );

    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({
      orquestrador: null,
      subagentes: { nivel: "maximo", origem: "CLAUDE_CODE_EFFORT_LEVEL", modelo: null, deveAvisar: true },
    });
    expect(consultas.map((consulta) => consulta.modelo)).toEqual(["opus"]);
  });

  it.each<[string, string]>([
    ["motorDoOrquestrador=grok&modeloDoOrquestrador=opus&modeloDosSubagentes=opus&pasta=painel", "Motor desconhecido: grok."],
    ["modeloDoOrquestrador=gpt-5&modeloDosSubagentes=opus&pasta=painel", "Modelo do orquestrador inválido."],
  ])("GET /esforco-herdado recusa %s com 400", async (query, mensagem) => {
    const resposta = await fetch(`${base}/esforco-herdado?${query}`);

    expect(resposta.status).toBe(400);
    expect(await resposta.json()).toEqual({ erro: mensagem });
  });
});
/** Motor que fica trabalhando até ser abortado. */
class MotorQueNaoTermina implements MotorDeAgentes {
  async executarTurno(_pedido: PedidoDeTurno, aoObservar: (evento: EventoDoMotor) => void, sinal: AbortSignal): Promise<ResultadoDoTurno> {
    aoObservar({ tipo: "sessao_iniciada" });
    return new Promise((resolver) => {
      sinal.addEventListener("abort", () => resolver({ sucesso: false, motivo: "parado", uso: null }));
    });
  }
}

describe("rotas de orquestradores — pausar e continuar (ADR-51)", () => {
  const raiz = path.resolve("/projetos");
  let servidor: Server;
  let base: string;
  let servico: ServicoDeOrquestracao;
  let execucoes: ControleDeExecucoesEmMemoria;
  let ids = 0;

  beforeAll(async () => {
    const repositorio = new RepositorioEmMemoria();
    const anexos = new ArmazemDeAnexosEmArquivo(path.join(tmpdir(), "orquestrador-rotas-teste"));
    const preferencias = new PreferenciasEmMemoria();
    const congelados = new Set<string>();
    execucoes = new ControleDeExecucoesEmMemoria({
      congelar: (id) => congelados.add(id) !== undefined,
      descongelar: (id) => congelados.delete(id),
    });
    servico = new ServicoDeOrquestracao({
      repositorio,
      motor: new MotorQueNaoTermina(),
      execucoes,
      publicador: { publicar: () => undefined, sinalizar: () => undefined },
      anexos,
      worktrees: {
        preparar: async (_id, pastaDeTrabalho) => ({ cwd: pastaDeTrabalho, worktree: null }),
        concluir: async () => false,
      },
      pastaDeArtefatos: (orquestradorId) => path.join(tmpdir(), "orquestrador-rotas-teste-artefatos", orquestradorId),
      preferencias,
      gerarId: () => `p${++ids}`,
      agora: () => new Date("2026-11-18T12:00:00Z"),
    });
    const aplicacao = express();
    aplicacao.use(express.json());
    aplicacao.use(
      "/api",
      criarOrquestradoresRoutes({
        servico,
        repositorio,
        canal: new CanalDeEventos(),
        explorador: new ExploradorDePastas(raiz),
        anexos,
        preferencias,
        pastaRaiz: raiz,
      }),
    );
    servidor = aplicacao.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api`;
  });

  afterAll(async () => {
    execucoes.cancelarTodas();
    servidor.close();
    await once(servidor, "close");
  });

  async function postar(caminho: string, corpo?: unknown): Promise<Response> {
    return fetch(`${base}${caminho}`, {
      method: "POST",
      headers: corpo === undefined ? {} : { "Content-Type": "application/json" },
      ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
    });
  }

  it("pausar e continuar respondem 202 com a pausa e o modo; fora de hora, 409", async () => {
    const orquestrador = await servico.criarOrquestrador({
      nome: "Painel",
      pastaDeTrabalho: PastaDeTrabalho.dentroDe(raiz, "painel"),
      configuracao: {
        modeloDoOrquestrador: "opus",
        modeloDosSubagentes: "sonnet",
        quantidadeDeSubagentes: { modo: "automatica", limite: 2 },
        nivelDePermissao: "edicao",
      },
    });
    const id = orquestrador.id;
    expect((await postar(`/orquestradores/${id}/pausar`)).status).toBe(409);
    expect((await postar(`/orquestradores/${id}/continuar`)).status).toBe(409);

    const mensagem = await postar(`/orquestradores/${id}/mensagens`, { texto: "faça" });
    const { turnoId } = (await mensagem.json()) as { turnoId: string };

    const pausar = await postar(`/orquestradores/${id}/pausar`);
    expect(pausar.status).toBe(202);
    expect(await pausar.json()).toEqual({ pausa: { desde: "2026-11-18T12:00:00.000Z", modo: "congelado" } });
    expect((await postar(`/orquestradores/${id}/pausar`)).status).toBe(409);

    const detalhe = (await (await fetch(`${base}/orquestradores/${id}`)).json()) as { situacao: string; pausa: unknown };
    expect(detalhe).toMatchObject({ situacao: "pausado", pausa: { modo: "congelado" } });

    const continuar = await postar(`/orquestradores/${id}/continuar`);
    expect(continuar.status).toBe(202);
    expect(await continuar.json()).toEqual({ modo: "congelado" });
    expect((await postar(`/orquestradores/${id}/continuar`)).status).toBe(409);

    // Mensagem com o orquestrador congelado: tira da pausa, entra na frente da fila e vem o pedidoId.
    await postar(`/orquestradores/${id}/pausar`);
    const durante = await postar(`/orquestradores/${id}/mensagens`, { texto: "e mais isto" });
    expect(durante.status).toBe(202);
    const corpo = (await durante.json()) as { turnoId: string; pedidoId: string };
    expect(corpo.turnoId).toBe(turnoId);
    expect(orquestrador.fila[0]?.id).toBe(corpo.pedidoId);
    expect(orquestrador.situacao).toBe("trabalhando");
  });
});

describe("rotas de orquestradores — motor padrão dos novos (ADR-55)", () => {
  const raiz = path.resolve("/projetos");
  let servidor: Server;
  let base: string;
  let repositorio: RepositorioEmMemoria;
  let preferencias: PreferenciasEmMemoria;
  let situacao: ProntidaoDoMotor[] = [];
  const listar = vi.fn(async (): Promise<readonly ProntidaoDoMotor[]> => situacao);
  const consultas: ConsultaDeEsforcoHerdado[] = [];
  let ids = 0;

  const pronto = (motor: string): ProntidaoDoMotor => ({ motor, instalado: true, logado: true });
  const ausente = (motor: string): ProntidaoDoMotor => ({ motor, instalado: false, logado: null });

  beforeAll(async () => {
    repositorio = new RepositorioEmMemoria();
    preferencias = new PreferenciasEmMemoria();
    const explorador = new ExploradorDePastas(raiz);
    vi.spyOn(explorador, "existe").mockResolvedValue(true);
    const anexos = new ArmazemDeAnexosEmArquivo(path.join(tmpdir(), "orquestrador-rotas-motor-padrao-teste"));
    const motorPadrao = new ServicoDoMotorPadrao({ preferencias, situacao: { listar } });
    const servico = new ServicoDeOrquestracao({
      repositorio,
      motor: new MotorImediato(),
      execucoes: new ControleDeExecucoesEmMemoria(),
      publicador: { publicar: () => undefined, sinalizar: () => undefined },
      anexos,
      worktrees: {
        preparar: async (_id, pastaDeTrabalho) => ({ cwd: pastaDeTrabalho, worktree: null }),
        concluir: async () => false,
      },
      pastaDeArtefatos: (orquestradorId) => path.join(tmpdir(), "orquestrador-rotas-motor-padrao-artefatos", orquestradorId),
      preferencias,
      motorPadrao,
      gerarId: () => `mp${++ids}`,
      agora: () => new Date("2026-11-30T12:00:00Z"),
      esforcoDaMaquina: {
        herdadoPara: async (consulta: ConsultaDeEsforcoHerdado) => {
          consultas.push(consulta);
          return EsforcoHerdado.criar({ nivel: "maximo", origem: "CLAUDE_CODE_EFFORT_LEVEL", modelo: null });
        },
      },
    });

    const aplicacao = express();
    aplicacao.use(express.json());
    aplicacao.use(
      "/api",
      criarOrquestradoresRoutes({
        servico,
        repositorio,
        canal: new CanalDeEventos(),
        explorador,
        anexos,
        preferencias,
        pastaRaiz: raiz,
        motorExiste: (motor) => ehMotorEmbutido(motor) || motor === "qwen-code",
        motorPadrao: () => motorPadrao.efetivo(),
      }),
    );
    servidor = aplicacao.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api`;
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    servidor.close();
    await once(servidor, "close");
  });

  beforeEach(() => {
    repositorio.orquestradores.clear();
    preferencias.preferencias = PreferenciasGlobais.vazias();
    situacao = [pronto("claude-code"), pronto("codex"), pronto("copilot"), pronto("antigravity")];
    listar.mockClear();
    consultas.length = 0;
  });

  const criacao = {
    nome: "Novo",
    pastaDeTrabalho: raiz,
    modeloDoOrquestrador: "opus",
    modeloDosSubagentes: "haiku",
    quantidadeDeSubagentes: { modo: "fixa", limite: 1 },
    nivelDePermissao: "leitura",
  };

  async function requisitar(metodo: string, caminho: string, corpo?: unknown): Promise<Response> {
    return fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { "Content-Type": "application/json" },
      ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
    });
  }

  async function criar(extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const resposta = await requisitar("POST", "/orquestradores", { ...criacao, ...extra });
    expect(resposta.status).toBe(201);
    return ((await resposta.json()) as { configuracao: Record<string, unknown> }).configuracao;
  }

  it("PATCH /preferencias grava o motor padrão, volta ao Automático com null e recusa motor desconhecido ou mal formado", async () => {
    expect(await (await requisitar("GET", "/preferencias")).json()).toMatchObject({ motorPadrao: null });

    const codex = await requisitar("PATCH", "/preferencias", { motorPadrao: "codex" });
    expect(codex.status).toBe(200);
    expect(await codex.json()).toMatchObject({ motorPadrao: "codex" });
    // Um agente ACP cadastrado também serve; mudar outro campo não mexe no motor padrão.
    expect((await requisitar("PATCH", "/preferencias", { motorPadrao: "qwen-code" })).status).toBe(200);
    await requisitar("PATCH", "/preferencias", { instrucoesPadrao: "Curto." });
    expect(preferencias.atuais().motorPadrao).toBe("qwen-code");

    for (const [motorPadrao, erro] of [
      ["nao-existe", "Motor desconhecido: nao-existe."],
      ["Não É Id", "Motor padrão inválido."],
      [3, "Motor padrão inválido."],
    ] as const) {
      const recusada = await requisitar("PATCH", "/preferencias", { motorPadrao });
      expect(recusada.status).toBe(400);
      expect(await recusada.json()).toEqual({ erro });
    }
    expect(preferencias.atuais().motorPadrao).toBe("qwen-code");

    const automatico = await requisitar("PATCH", "/preferencias", { motorPadrao: null });
    expect(await automatico.json()).toMatchObject({ motorPadrao: null, instrucoesPadrao: "Curto." });
  });

  describe("Motor inicial", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("GET /preferencias devolve o motor inicial do ambiente sem mudar o motorPadrao; sem ele, null", async () => {
      vi.stubEnv("ORQUESTRADOR_MOTOR_PADRAO_INICIAL", "");
      expect(await (await requisitar("GET", "/preferencias")).json()).toMatchObject({ motorPadrao: null, motorInicial: null });

      vi.stubEnv("ORQUESTRADOR_MOTOR_PADRAO_INICIAL", "codex");
      expect(await (await requisitar("GET", "/preferencias")).json()).toMatchObject({ motorPadrao: null, motorInicial: "codex" });

      // A escolha gravada fica em `motorPadrao`; o inicial continua informado à parte.
      const fixado = await requisitar("PATCH", "/preferencias", { motorPadrao: "claude-code" });
      expect(await fixado.json()).toMatchObject({ motorPadrao: "claude-code", motorInicial: "codex" });

      vi.stubEnv("ORQUESTRADOR_MOTOR_PADRAO_INICIAL", "Não É Id");
      expect(await (await requisitar("GET", "/preferencias")).json()).toMatchObject({ motorInicial: null });
    });
  });


  describe("Modo do app", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("GET /preferencias devolve o modo efetivo: sem escolha e sem modo inicial, o Avançado", async () => {
      vi.stubEnv("ORQUESTRADOR_MODO_INICIAL", "");
      expect(await (await requisitar("GET", "/preferencias")).json()).toMatchObject({ modoDoApp: "avancado" });
    });

    it("sem escolha, vale o modo inicial do ambiente; a escolha gravada vence o ambiente", async () => {
      vi.stubEnv("ORQUESTRADOR_MODO_INICIAL", "simples");
      expect(await (await requisitar("GET", "/preferencias")).json()).toMatchObject({ modoDoApp: "simples" });

      const avancado = await requisitar("PATCH", "/preferencias", { modoDoApp: "avancado" });
      expect(avancado.status).toBe(200);
      expect(await avancado.json()).toMatchObject({ modoDoApp: "avancado" });
      expect(preferencias.atuais().modoDoApp).toBe("avancado");
      expect(await (await requisitar("GET", "/preferencias")).json()).toMatchObject({ modoDoApp: "avancado" });

      // `null` desfaz a escolha: volta o modo inicial.
      const desfeito = await requisitar("PATCH", "/preferencias", { modoDoApp: null });
      expect(await desfeito.json()).toMatchObject({ modoDoApp: "simples" });
      expect(preferencias.atuais().modoDoApp).toBeNull();
    });

    it("PATCH /preferencias recusa modo desconhecido e não mexe no modo ao mudar outro campo", async () => {
      await requisitar("PATCH", "/preferencias", { modoDoApp: "simples" });
      const recusada = await requisitar("PATCH", "/preferencias", { modoDoApp: "expert" });
      expect(recusada.status).toBe(400);
      expect(await recusada.json()).toEqual({ erro: 'O modo do app deve ser "simples" ou "avancado".' });

      await requisitar("PATCH", "/preferencias", { instrucoesPadrao: "Curto." });
      expect(preferencias.atuais().modoDoApp).toBe("simples");
    });
  });

  it("PATCH /preferencias aceita subagente pronto com motor próprio e recusa motor desconhecido ou mal formado", async () => {
    const campos = { descricao: "Valida o cliente.", prompt: "Valide." };
    const aceita = await requisitar("PATCH", "/preferencias", {
      subagentesProntos: [
        { ...campos, nome: "cliente-validador", motor: "codex", modelo: "gpt-6.2-sol" },
        { ...campos, nome: "no-agente", motor: "qwen-code", modelo: "herdar" },
        { ...campos, nome: "antigo", modelo: "haiku" },
      ],
    });
    expect(aceita.status).toBe(200);
    const prontos = ((await aceita.json()) as { subagentesProntos: Record<string, unknown>[] }).subagentesProntos;
    expect(prontos.map(({ nome, motor, modelo }) => [nome, motor, modelo])).toEqual([
      ["cliente-validador", "codex", "gpt-6.2-sol"],
      ["no-agente", "qwen-code", "herdar"],
      ["antigo", undefined, "haiku"],
    ]);

    for (const [subagente, erro] of [
      [{ ...campos, nome: "x", motor: "grok" }, 'Motor desconhecido no subagente pronto "x": grok.'],
      [{ ...campos, nome: "x", motor: "Não É Id" }, "Motor do subagente pronto inválido."],
      [{ ...campos, nome: "x", motor: "qwen-code", modelo: "padrao" }, 'O subagente "x" roda no agente qwen-code, que usa o modelo configurado nele: o modelo deve ser "herdar".'],
    ] as const) {
      const recusada = await requisitar("PATCH", "/preferencias", { subagentesProntos: [subagente] });
      expect(recusada.status).toBe(400);
      expect(await recusada.json()).toEqual({ erro });
    }
    expect(preferencias.atuais().subagentesProntos.map((subagente) => subagente.nome)).toEqual([
      "cliente-validador",
      "no-agente",
      "antigo",
    ]);

  });

  it("o POST sem motor cria na preferência instalada, com os modelos do Claude trocados pelo padrão do CLI", async () => {
    preferencias.preferencias = PreferenciasGlobais.de({ motorPadrao: "codex" });

    expect(await criar()).toMatchObject({
      motorDoOrquestrador: "codex",
      modeloDoOrquestrador: "padrao",
      motorDosSubagentes: "codex",
      modeloDosSubagentes: "padrao",
      ordemDeReserva: [],
    });
  });

  it("sem preferência, ou com ela não instalada, o POST usa o primeiro motor pronto; sem nenhum, o Claude Code", async () => {
    situacao = [ausente("claude-code"), { motor: "codex", instalado: true, logado: false }, pronto("copilot"), ausente("antigravity")];
    expect(await criar()).toMatchObject({ motorDoOrquestrador: "copilot", motorDosSubagentes: "copilot" });

    repositorio.orquestradores.clear();
    preferencias.preferencias = PreferenciasGlobais.de({ motorPadrao: "antigravity" });
    expect(await criar()).toMatchObject({ motorDoOrquestrador: "copilot", modeloDoOrquestrador: "padrao" });

    repositorio.orquestradores.clear();
    situacao = [ausente("claude-code"), ausente("codex"), ausente("copilot"), ausente("antigravity")];
    expect(await criar()).toMatchObject({
      motorDoOrquestrador: "claude-code",
      modeloDoOrquestrador: "opus",
      motorDosSubagentes: "claude-code",
      modeloDosSubagentes: "haiku",
    });
  });

  it("os motores informados valem sem consultar o padrão; só o papel sem motor o recebe", async () => {
    preferencias.preferencias = PreferenciasGlobais.de({ motorPadrao: "codex" });

    expect(await criar({ motorDoOrquestrador: "claude-code", motorDosSubagentes: "claude-code" })).toMatchObject({
      motorDoOrquestrador: "claude-code",
      motorDosSubagentes: "claude-code",
    });
    expect(listar).not.toHaveBeenCalled();

    repositorio.orquestradores.clear();
    expect(await criar({ motorDoOrquestrador: "claude-code" })).toMatchObject({
      motorDoOrquestrador: "claude-code",
      modeloDoOrquestrador: "opus",
      motorDosSubagentes: "codex",
      modeloDosSubagentes: "padrao",
    });
  });

  it("o modelo de um papel sem motor é conferido com o motor padrão efetivo, com a mensagem de sempre", async () => {
    const resposta = await requisitar("POST", "/orquestradores", { ...criacao, modeloDoOrquestrador: "gpt-5" });

    expect(resposta.status).toBe(400);
    expect(await resposta.json()).toEqual({ erro: "Modelo do orquestrador inválido." });
    expect(repositorio.orquestradores.size).toBe(0);
  });

  it("a consulta de esforço do formulário sem motor usa o motor padrão efetivo", async () => {
    preferencias.preferencias = PreferenciasGlobais.de({ motorPadrao: "codex" });
    const consulta = "modeloDoOrquestrador=opus&modeloDosSubagentes=sonnet&pasta=painel";

    // No Codex nada é herdado do Claude Code da máquina.
    expect(await (await requisitar("GET", `/esforco-herdado?${consulta}`)).json()).toEqual({ orquestrador: null, subagentes: null });
    expect(consultas).toHaveLength(0);

    // Com os motores informados (o que a tela manda), vale o Claude Code.
    const noClaude = await requisitar("GET", `/esforco-herdado?${consulta}&motorDoOrquestrador=claude-code&motorDosSubagentes=claude-code`);
    expect(((await noClaude.json()) as { orquestrador: { nivel: string } }).orquestrador.nivel).toBe("maximo");
    expect(consultas.map((item) => item.modelo)).toEqual(["opus", "sonnet"]);
  });
});
