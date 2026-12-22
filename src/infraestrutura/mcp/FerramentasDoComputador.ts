import { z } from "zod";

import {
  BOTOES_DO_MOUSE,
  ComandoDoComputador,
  ControleDoComputador,
  DIRECOES_DA_ROLAGEM,
  ErroDoComputador,
  MAXIMO_DE_PASSOS_DA_SEQUENCIA,
  OPERACOES_NO_ELEMENTO,
  OperacaoNoElemento,
  PassoDaSequencia,
  ResultadoDoComputador,
} from "../../computador/ComandoDoComputador";
import {
  ConteudoDaFerramenta,
  ContextoDaFerramenta,
  FerramentaMcp,
  GrupoDeFerramentasMcp,
  ResultadoDaFerramenta,
} from "./GrupoDeFerramentasMcp";

/** O nome do grupo em `registrarGrupoDeFerramentas` e em `registrarTurno({ ferramentas: { computador } })`. */
export const NOME_DO_GRUPO_DO_COMPUTADOR = "computador";

type Entrada = Readonly<Record<string, unknown>>;

/**
 * De onde vem o aplicativo que precisa estar liberado antes da ação.
 * `leitura`: o app pedido (se houver) e, depois, o da janela lida; `janelaLida`: o app da última
 * leitura deste Orquestrador; `passos`: cada passo da sequência, conferido antes de começar.
 */
type Alvo = "nenhum" | "ponto" | "primeiroPlano" | "app" | "leitura" | "janelaLida" | "passos";

interface DefinicaoDaFerramentaDoComputador {
  nome: string;
  descricao: string;
  entrada: FerramentaMcp["entrada"];
  alvo: Alvo;
  comando: (argumentos: Entrada) => ComandoDoComputador;
  formatar: (resultado: ResultadoDoComputador, argumentos: Entrada) => ResultadoDaFerramenta;
}

const LEMBRETE = "As coordenadas são da última captura de tela (ou o @x,y de computador_ler_janela); confira o resultado lendo a janela ou capturando a tela.";

const DICA_DE_NOMES =
  'O nome do app para liberação é o do campo app (ex.: "notepad"), não o título da janela. Apps como o Bloco de Notas do Windows 11 usam uma janela com abas.';

const x = z.number().describe("Posição horizontal (px) na última captura");
const y = z.number().describe("Posição vertical (px) na última captura");

export function mensagemDeAppNaoLiberado(app: string): string {
  return `O aplicativo "${app}" não está liberado. Peça ao usuário com o bloco permissao-do-app {"aplicativo":"${app}","motivo":"..."} e encerre a resposta.`;
}

function texto(valor: string): ResultadoDaFerramenta {
  return { conteudo: [{ tipo: "texto", texto: valor }] };
}

function cadaTexto(resultado: ResultadoDoComputador, campo: string): string {
  const valor = resultado[campo];
  return typeof valor === "string" ? valor : "";
}

function emFoco(resultado: ResultadoDoComputador): string {
  const app = cadaTexto(resultado, "app");
  const titulo = cadaTexto(resultado, "titulo");
  return app === "" ? "" : `Em primeiro plano: ${app}${titulo === "" ? "" : ` - ${JSON.stringify(titulo)}`}.`;
}

function acaoFeita(mensagem: string): DefinicaoDaFerramentaDoComputador["formatar"] {
  return () => texto(`${mensagem} Para ver o resultado, leia a janela (computador_ler_janela) ou capture a tela.`);
}

const CONFERIR = "Para conferir, leia a janela de novo (computador_ler_janela) ou capture a tela.";

function registro(valor: unknown): Record<string, unknown> {
  return typeof valor === "object" && valor !== null ? (valor as Record<string, unknown>) : {};
}

/** Uma linha por elemento: `[ref] papel «nome» = valor @x,y` (compacto, para gastar poucos tokens). */
export function formatarLeituraDaJanela(r: ResultadoDoComputador): ResultadoDaFerramenta {
  const janela = registro(r["janela"]);
  const app = typeof janela["app"] === "string" ? janela["app"] : "";
  const titulo = typeof janela["titulo"] === "string" ? janela["titulo"] : "";
  const elementos = Array.isArray(r["elementos"]) ? (r["elementos"] as unknown[]).map(registro) : [];
  const cabecalho = `Janela: ${app}${titulo === "" ? "" : ` - ${JSON.stringify(titulo)}`}.`;
  if (elementos.length === 0) {
    return texto(`${cabecalho} Nenhum elemento acessível nesta janela: use computador_capturar_tela e as ferramentas por coordenada.`);
  }
  const linhas = elementos.map((e) => {
    const centro = registro(e["centro"]);
    const valor = typeof e["valor"] === "string" ? ` = ${e["valor"]}` : "";
    const desabilitado = e["habilitado"] === false ? " (desabilitado)" : "";
    const ponto = typeof centro["x"] === "number" && typeof centro["y"] === "number" ? ` @${centro["x"]},${centro["y"]}` : "";
    return `[${String(e["ref"])}] ${String(e["papel"] ?? "")} «${String(e["nome"] ?? "")}»${valor}${desabilitado}${ponto}`;
  });
  return texto(
    `${cabecalho} ${elementos.length} elementos; os números valem até a próxima leitura. Use computador_acionar ou computador_sequencia; @x,y é o centro, nas coordenadas da captura.\n${linhas.join("\n")}`,
  );
}

function formatarSequencia(r: ResultadoDoComputador): ResultadoDaFerramenta {
  const executados = typeof r["executados"] === "number" ? r["executados"] : 0;
  const total = typeof r["total"] === "number" ? r["total"] : executados;
  const erro = registro(r["erro"]);
  if (r["erro"] === undefined) return texto(`Sequência feita: ${executados} de ${total} passos. ${CONFERIR}`);
  const mensagem = typeof erro["mensagem"] === "string" ? erro["mensagem"] : "falhou";
  return {
    erro: true,
    conteudo: [{ tipo: "texto", texto: `A sequência parou no passo ${String(erro["passo"] ?? executados + 1)} de ${total} (${executados} feitos): ${mensagem} ${CONFERIR}` }],
  };
}

const DEFINICOES_BASICAS: readonly DefinicaoDaFerramentaDoComputador[] = [
  {
    nome: "computador_capturar_tela",
    descricao:
      "Captura a tela inteira do PC (até 1280 px de largura) e diz qual aplicativo está em primeiro plano. As coordenadas das outras ferramentas são desta imagem.",
    entrada: {},
    alvo: "nenhum",
    comando: () => ({ acao: "capturar" }),
    formatar: (r) => {
      const base64 = cadaTexto(r, "imagemPngBase64");
      if (base64 === "") return { erro: true, conteudo: [{ tipo: "texto", texto: "A captura da tela veio vazia." }] };
      const conteudo: ConteudoDaFerramenta[] = [
        { tipo: "texto", texto: `${emFoco(r)} Imagem de ${String(r["largura"])}x${String(r["altura"])} px. ${LEMBRETE} ${DICA_DE_NOMES}`.trim() },
        { tipo: "imagem", base64, tipoDeMidia: "image/png" },
      ];
      return { conteudo };
    },
  },
  {
    nome: "computador_clicar",
    descricao: `Clica num ponto da tela. ${LEMBRETE}`,
    entrada: {
      x,
      y,
      botao: z.enum(BOTOES_DO_MOUSE).optional().describe("Botão do mouse (padrão: esquerdo)"),
      cliques: z.union([z.literal(1), z.literal(2)]).optional().describe("1 clique ou 2 (duplo clique)"),
    },
    alvo: "ponto",
    comando: (a) => ({
      acao: "clicar",
      x: a["x"] as number,
      y: a["y"] as number,
      ...(a["botao"] === undefined ? {} : { botao: a["botao"] as (typeof BOTOES_DO_MOUSE)[number] }),
      ...(a["cliques"] === undefined ? {} : { cliques: a["cliques"] as 1 | 2 }),
    }),
    formatar: acaoFeita("Clique feito."),
  },
  {
    nome: "computador_mover",
    descricao: `Move o mouse até um ponto da tela. ${LEMBRETE}`,
    entrada: { x, y },
    alvo: "ponto",
    comando: (a) => ({ acao: "mover", x: a["x"] as number, y: a["y"] as number }),
    formatar: acaoFeita("Mouse movido."),
  },
  {
    nome: "computador_arrastar",
    descricao: `Arrasta com o mouse de um ponto a outro da tela. ${LEMBRETE}`,
    entrada: {
      de_x: z.number().describe("Horizontal (px) do ponto de partida"),
      de_y: z.number().describe("Vertical (px) do ponto de partida"),
      para_x: z.number().describe("Horizontal (px) do ponto de chegada"),
      para_y: z.number().describe("Vertical (px) do ponto de chegada"),
    },
    alvo: "ponto",
    comando: (a) => ({
      acao: "arrastar",
      de: { x: a["de_x"] as number, y: a["de_y"] as number },
      para: { x: a["para_x"] as number, y: a["para_y"] as number },
    }),
    formatar: acaoFeita("Arrasto feito."),
  },
  {
    nome: "computador_rolar",
    descricao: `Rola a roda do mouse sobre um ponto da tela. ${LEMBRETE}`,
    entrada: {
      x,
      y,
      direcao: z.enum(DIRECOES_DA_ROLAGEM).describe("Para onde rolar"),
      quantidade: z.number().int().min(1).max(50).describe("Quantos passos da roda (1 a 50)"),
    },
    alvo: "ponto",
    comando: (a) => ({
      acao: "rolar",
      x: a["x"] as number,
      y: a["y"] as number,
      direcao: a["direcao"] as (typeof DIRECOES_DA_ROLAGEM)[number],
      quantidade: a["quantidade"] as number,
    }),
    formatar: acaoFeita("Rolagem feita."),
  },
  {
    nome: "computador_digitar",
    descricao: `Digita texto no aplicativo em primeiro plano (onde estiver o foco). ${LEMBRETE}`,
    entrada: { texto: z.string().min(1).describe("O texto a digitar") },
    alvo: "primeiroPlano",
    comando: (a) => ({ acao: "digitar", texto: a["texto"] as string }),
    formatar: acaoFeita("Texto digitado."),
  },
  {
    nome: "computador_tecla",
    descricao: `Aperta uma tecla ou atalho no aplicativo em primeiro plano, ex.: Enter, Ctrl+C, Alt+Tab. ${LEMBRETE}`,
    entrada: { combinacao: z.string().min(1).describe("Tecla ou atalho, ex.: Enter, Ctrl+A") },
    alvo: "primeiroPlano",
    comando: (a) => ({ acao: "tecla", combinacao: a["combinacao"] as string }),
    formatar: acaoFeita("Tecla apertada."),
  },
  {
    nome: "computador_listar_janelas",
    descricao: `Lista as janelas abertas (app e título) e diz qual está em primeiro plano. ${DICA_DE_NOMES}`,
    entrada: {},
    alvo: "nenhum",
    comando: () => ({ acao: "listarJanelas" }),
    formatar: (r) => {
      const janelas = Array.isArray(r["janelas"]) ? (r["janelas"] as Array<Record<string, unknown>>) : [];
      if (janelas.length === 0) return texto("Nenhuma janela aberta.");
      const primeiro = emFoco(r);
      const linhas = janelas.map((j) => `- app ${String(j["app"])}: ${JSON.stringify(j["titulo"] ?? "")}`).join("\n");
      return texto(`${primeiro === "" ? "" : `${primeiro}\n`}${linhas}\n${DICA_DE_NOMES}`);
    },
  },
  {
    nome: "computador_focar_app",
    descricao: `Traz um aplicativo para o primeiro plano, pelo nome do processo em minúsculas e sem ".exe" (ex.: chrome). ${LEMBRETE}`,
    entrada: { app: z.string().min(1).describe('Nome do processo, ex.: "chrome"') },
    alvo: "app",
    comando: (a) => ({ acao: "focarApp", app: normalizarApp(a["app"] as string) }),
    formatar: acaoFeita("Aplicativo trazido para o primeiro plano."),
  },
  {
    nome: "computador_abrir_app",
    descricao: `Abre um aplicativo do Windows pelo nome do processo (ex.: notepad, chrome, mspaint) e o traz para frente. Prefira-o a clicar no menu Iniciar. O aplicativo precisa estar liberado. ${LEMBRETE}`,
    entrada: { app: z.string().min(1).describe('Nome do processo, ex.: "notepad"') },
    alvo: "app",
    comando: (a) => ({ acao: "abrirApp", app: normalizarApp(a["app"] as string) }),
    formatar: (r, a) => {
      const app = cadaTexto(r, "app") || normalizarApp(a["app"] as string);
      const titulo = cadaTexto(r, "titulo");
      return texto(`Aplicativo aberto e em primeiro plano: ${app}${titulo === "" ? "" : ` - ${JSON.stringify(titulo)}`}. Para ver o resultado, leia a janela (computador_ler_janela) ou capture a tela.`);
    },
  },
  {
    nome: "computador_ler_janela",
    descricao:
      "Lê a janela em primeiro plano (ou a do app pedido) pela acessibilidade do sistema e devolve, em texto, os elementos numerados: botões, campos, menus, abas, textos. Use ANTES de capturar a tela: é bem mais rápida e gasta poucos tokens. Depois aja com computador_acionar ou computador_sequencia. Se vier vazia ou faltar o que precisa, capture a tela.",
    entrada: { app: z.string().min(1).optional().describe('Nome do processo, ex.: "notepad" (padrão: a janela em primeiro plano)') },
    alvo: "leitura",
    comando: (a) => (a["app"] === undefined ? { acao: "lerJanela" } : { acao: "lerJanela", app: normalizarApp(a["app"] as string) }),
    formatar: (r) => formatarLeituraDaJanela(r),
  },
  {
    nome: "computador_acionar",
    descricao:
      "Age num elemento da última computador_ler_janela, pelo número: clicar, preencher (troca o texto do campo; exige texto), alternar (caixa de seleção), expandir (abre/fecha lista, menu ou árvore) ou focar. Sem precisar de coordenadas nem de nova captura entre passos.",
    entrada: {
      ref: z.number().int().min(0).describe("Número do elemento, dado por computador_ler_janela"),
      operacao: z.enum(OPERACOES_NO_ELEMENTO).describe("clicar, preencher, alternar, focar ou expandir"),
      texto: z.string().max(10_000).optional().describe("O texto, só em preencher"),
    },
    alvo: "janelaLida",
    comando: (a) => ({
      acao: "acionar",
      ref: a["ref"] as number,
      operacao: a["operacao"] as OperacaoNoElemento,
      ...(a["texto"] === undefined ? {} : { texto: a["texto"] as string }),
    }),
    formatar: (r) => {
      const descricao = cadaTexto(r, "descricao");
      return texto(`${descricao === "" ? "Feito." : descricao} ${CONFERIR}`);
    },
  },
  {
    nome: "computador_gravar_tela",
    descricao: "Inicia ou para a gravação da tela em vídeo. Ao parar, devolve o caminho do arquivo gravado.",
    entrada: { operacao: z.enum(["iniciar", "parar"]).describe("iniciar ou parar a gravação") },
    alvo: "nenhum",
    comando: (a) => ({ acao: "gravar", operacao: a["operacao"] as "iniciar" | "parar" }),
    formatar: (r, a) => {
      if (a["operacao"] === "parar") {
        const caminho = cadaTexto(r, "caminho");
        return texto(caminho === "" ? "Gravação encerrada." : `Gravação salva em: ${caminho}`);
      }
      return texto("Gravação iniciada. Use computador_gravar_tela com operacao \"parar\" para encerrar.");
    },
  },
];

/** Cada `acao` de um passo da sequência e a ferramenta individual de mesmo formato. */
const FERRAMENTA_DO_PASSO = {
  clicar: "computador_clicar",
  mover: "computador_mover",
  arrastar: "computador_arrastar",
  rolar: "computador_rolar",
  digitar: "computador_digitar",
  tecla: "computador_tecla",
  focar_app: "computador_focar_app",
  abrir_app: "computador_abrir_app",
  acionar: "computador_acionar",
} as const;

function definicaoPorNome(nome: string): DefinicaoDaFerramentaDoComputador {
  const achada = DEFINICOES_BASICAS.find((d) => d.nome === nome);
  if (achada === undefined) throw new Error(`Ferramenta do computador desconhecida: ${nome}`);
  return achada;
}

const ESQUEMA_DO_PASSO = z.discriminatedUnion(
  "acao",
  Object.entries(FERRAMENTA_DO_PASSO).map(([acao, nome]) => z.object({ acao: z.literal(acao), ...definicaoPorNome(nome).entrada })) as unknown as [
    z.ZodObject<{ acao: z.ZodLiteral<string> }>,
    ...z.ZodObject<{ acao: z.ZodLiteral<string> }>[],
  ],
);

const DEFINICAO_DA_SEQUENCIA: DefinicaoDaFerramentaDoComputador = {
  nome: "computador_sequencia",
  descricao: `Executa vários passos seguidos numa chamada só (1 a ${MAXIMO_DE_PASSOS_DA_SEQUENCIA}), sem captura entre eles. Cada passo tem "acao" (${Object.keys(FERRAMENTA_DO_PASSO).join(", ")}) e os mesmos campos da ferramenta individual (ex.: {"acao":"acionar","ref":3,"operacao":"preencher","texto":"oi"}, {"acao":"tecla","combinacao":"Enter"}). Para no primeiro erro. Os apps de todos os passos são conferidos antes de começar; separe em chamadas se um passo depender de uma janela que ainda vai abrir.`,
  entrada: { passos: z.array(ESQUEMA_DO_PASSO).min(1).max(MAXIMO_DE_PASSOS_DA_SEQUENCIA).describe("Os passos, em ordem") },
  alvo: "passos",
  comando: (a) => ({
    acao: "sequencia",
    passos: (a["passos"] as Array<Record<string, unknown>>).map((passo) => {
      const nome = FERRAMENTA_DO_PASSO[passo["acao"] as keyof typeof FERRAMENTA_DO_PASSO];
      return definicaoPorNome(nome).comando(passo) as PassoDaSequencia;
    }),
  }),
  formatar: (r) => formatarSequencia(r),
};

const DEFINICOES: readonly DefinicaoDaFerramentaDoComputador[] = [...DEFINICOES_BASICAS, DEFINICAO_DA_SEQUENCIA];

const APPS_DO_PROPRIO_APP: readonly string[] = ["go subagents", "go-subagents", "gosubagents", "electron", "orquestrador-agentes-app"];

export const MENSAGEM_DO_PROPRIO_APP =
  "A janela do Go subagents está na frente. Traga o aplicativo alvo com computador_focar_app ou abra-o com computador_abrir_app e tente de novo.";

function normalizarApp(app: string): string {
  return app.trim().toLowerCase().replace(/\.exe$/, "");
}

export const NOMES_DAS_FERRAMENTAS_DO_COMPUTADOR: readonly string[] = DEFINICOES.map((definicao) => definicao.nome);

export interface DependenciasDasFerramentasDoComputador {
  controle: ControleDoComputador;
  /** `ServicoDeOrquestracao.aplicativoPermitido`: o aplicativo está liberado para este Orquestrador? */
  aplicativoPermitido: (orquestradorId: string, aplicativo: string) => boolean;
}

function formatarFalha(erro: unknown): ResultadoDaFerramenta {
  if (erro instanceof ErroDoComputador) return { erro: true, conteudo: [{ tipo: "texto", texto: erro.message }] };
  console.error("[mcp] Falha inesperada no controle do computador:", erro);
  return { erro: true, conteudo: [{ tipo: "texto", texto: "Falha inesperada no controle do computador." }] };
}

/** Um app a conferir antes da ação; `proprioProibido`: recusar se for a janela do próprio Go subagents. */
interface AppAConferir {
  app: string;
  proprioProibido: boolean;
}

export const MENSAGEM_SEM_LEITURA = "Leia a janela com computador_ler_janela antes de acionar um elemento.";

class SemLeitura extends Error {}

/** Os apps que a ação vai tocar, perguntados ao Electron quando preciso; vazio quando não depende de app. */
async function appsDoAlvo(
  alvo: Alvo,
  comando: ComandoDoComputador,
  orquestradorId: string,
  controle: ControleDoComputador,
  sinal: AbortSignal,
  appDaUltimaLeitura: string | undefined,
): Promise<AppAConferir[]> {
  const perguntar = async (pergunta: ComandoDoComputador): Promise<string> =>
    normalizarApp(cadaTexto(await controle.executar(orquestradorId, pergunta, sinal), "app"));
  const daLeitura = (): AppAConferir => {
    if (appDaUltimaLeitura === undefined) throw new SemLeitura(MENSAGEM_SEM_LEITURA);
    return { app: appDaUltimaLeitura, proprioProibido: true };
  };
  switch (alvo) {
    case "nenhum":
      return [];
    case "app":
      return comando.acao === "focarApp" || comando.acao === "abrirApp" ? [{ app: comando.app, proprioProibido: false }] : [];
    case "leitura":
      return comando.acao === "lerJanela" && comando.app !== undefined ? [{ app: comando.app, proprioProibido: false }] : [];
    case "janelaLida":
      return [daLeitura()];
    case "primeiroPlano":
      return [{ app: await perguntar({ acao: "appEmPrimeiroPlano" }), proprioProibido: true }];
    case "ponto": {
      const ponto = comando.acao === "arrastar" ? comando.de : (comando as { x: number; y: number });
      return [{ app: await perguntar({ acao: "appNoPonto", x: ponto.x, y: ponto.y }), proprioProibido: true }];
    }
    case "passos": {
      if (comando.acao !== "sequencia") return [];
      const apps: AppAConferir[] = [];
      let emFoco: string | null = null; // o app focado/aberto por um passo anterior
      for (const passo of comando.passos) {
        if (passo.acao === "focarApp" || passo.acao === "abrirApp") {
          apps.push({ app: passo.app, proprioProibido: false });
          emFoco = passo.app;
        } else if (passo.acao === "digitar" || passo.acao === "tecla") {
          emFoco ??= await perguntar({ acao: "appEmPrimeiroPlano" });
          apps.push({ app: emFoco, proprioProibido: true });
        } else if (passo.acao === "acionar") {
          apps.push(daLeitura());
        } else {
          const ponto = passo.acao === "arrastar" ? passo.de : passo;
          apps.push({ app: await perguntar({ acao: "appNoPonto", x: ponto.x, y: ponto.y }), proprioProibido: true });
        }
      }
      return apps;
    }
  }
}

/** A recusa (próprio app ou app não liberado) do primeiro app que não pode, ou nulo. */
function recusa(apps: readonly AppAConferir[], permitido: (app: string) => boolean): ResultadoDaFerramenta | null {
  for (const { app, proprioProibido } of apps) {
    if (proprioProibido && APPS_DO_PROPRIO_APP.includes(app)) return { erro: true, conteudo: [{ tipo: "texto", texto: MENSAGEM_DO_PROPRIO_APP }] };
    if (app === "" || !permitido(app)) {
      return { erro: true, conteudo: [{ tipo: "texto", texto: mensagemDeAppNaoLiberado(app === "" ? "desconhecido" : app) }] };
    }
  }
  return null;
}

/** As ferramentas `computador_*`, só para o Orquestrador; cada ação confere antes se o aplicativo está liberado. */
export function criarGrupoDeFerramentasDoComputador(dependencias: DependenciasDasFerramentasDoComputador): GrupoDeFerramentasMcp {
  const { controle, aplicativoPermitido } = dependencias;
  /** O app da última leitura da janela de cada Orquestrador (os números de computador_acionar são dela). */
  const appDaUltimaLeitura = new Map<string, string>();
  return {
    ferramentas: DEFINICOES.map(
      (definicao): FerramentaMcp => ({
        nome: definicao.nome,
        descricao: definicao.descricao,
        entrada: definicao.entrada,
        executar: async (argumentos: Entrada, contexto: ContextoDaFerramenta): Promise<ResultadoDaFerramenta> => {
          const { orquestradorId, sinal } = contexto;
          const permitido = (app: string): boolean => aplicativoPermitido(orquestradorId, app);
          try {
            const comando = definicao.comando(argumentos);
            const apps = await appsDoAlvo(definicao.alvo, comando, orquestradorId, controle, sinal, appDaUltimaLeitura.get(orquestradorId));
            const recusada = recusa(apps, permitido);
            if (recusada !== null) return recusada;
            const resultado = await controle.executar(orquestradorId, comando, sinal);
            if (comando.acao === "lerJanela") {
              // A janela lida também precisa estar liberada (sem app pedido, ela só é conhecida agora).
              appDaUltimaLeitura.delete(orquestradorId);
              const lida = normalizarApp(cadaTexto(registro(resultado["janela"]), "app"));
              const recusaDaLida = recusa([{ app: lida, proprioProibido: true }], permitido);
              if (recusaDaLida !== null) return recusaDaLida;
              appDaUltimaLeitura.set(orquestradorId, lida);
            }
            return definicao.formatar(resultado, argumentos);
          } catch (erro) {
            if (erro instanceof SemLeitura) return { erro: true, conteudo: [{ tipo: "texto", texto: erro.message }] };
            return formatarFalha(erro);
          }
        },
      }),
    ),
  };
}
