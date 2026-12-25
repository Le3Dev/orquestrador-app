import { z } from "zod";

import {
  BOTOES_DO_MOUSE,
  ComandoDoComputador,
  ControleDoComputador,
  DIRECOES_DA_ROLAGEM,
  ErroDoComputador,
  PermissaoDoComputador,
  ResultadoDoComputador,
} from "../../computador/ComandoDoComputador";
import { ehOProprioApp, normalizarAplicativo } from "../../integracoes/PermissaoDoApp";
import { Plataforma } from "../../orquestracao/InstrucoesDoOrquestrador";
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

/** De onde vem o aplicativo que precisa estar liberado antes da ação. */
type Alvo = "nenhum" | "ponto" | "primeiroPlano" | "app";

interface DefinicaoDaFerramentaDoComputador {
  nome: string;
  descricao: string;
  entrada: FerramentaMcp["entrada"];
  alvo: Alvo;
  comando: (argumentos: Entrada) => ComandoDoComputador;
  formatar: (resultado: ResultadoDoComputador, argumentos: Entrada) => ResultadoDaFerramenta;
}

const LEMBRETE = "As coordenadas são da última captura de tela; capture a tela de novo depois de cada ação.";

/** Os exemplos de apps e atalhos de cada sistema: no Mac, apps do Mac e Cmd; no resto, os do Windows. */
interface TextosDoSistema {
  sistema: string;
  dicaDeNomes: string;
  exemplosDeTecla: string;
  exemploDeTecla: string;
  focarApp: string;
  exemploDeFocar: string;
  abrirApp: string;
  exemploDeAbrir: string;
}

const TEXTOS_DO_WINDOWS: TextosDoSistema = {
  sistema: "PC",
  dicaDeNomes:
    'O nome do app para liberação é o do campo app (ex.: "notepad"), não o título da janela. Apps como o Bloco de Notas do Windows 11 usam uma janela com abas.',
  exemplosDeTecla: "Enter, Ctrl+C, Alt+Tab",
  exemploDeTecla: "Enter, Ctrl+A",
  focarApp: 'pelo nome do processo em minúsculas e sem ".exe" (ex.: chrome)',
  exemploDeFocar: 'Nome do processo, ex.: "chrome"',
  abrirApp:
    "Abre um aplicativo do Windows pelo nome do processo (ex.: notepad, chrome, mspaint) e o traz para frente. Prefira-o a clicar no menu Iniciar.",
  exemploDeAbrir: 'Nome do processo, ex.: "notepad"',
};

const TEXTOS_DO_MAC: TextosDoSistema = {
  sistema: "Mac",
  dicaDeNomes:
    'O nome do app para liberação é o do campo app (ex.: "textedit", "google chrome"), não o título da janela.',
  exemplosDeTecla: "Enter, Cmd+C, Cmd+Tab (no Mac, Cmd no lugar do Ctrl)",
  exemploDeTecla: "Enter, Cmd+A",
  focarApp: 'pelo nome do app em minúsculas, como aparece no campo app (ex.: safari, "google chrome")',
  exemploDeFocar: 'Nome do app, ex.: "safari"',
  abrirApp:
    'Abre um aplicativo do Mac pelo nome em minúsculas (ex.: textedit, safari, "google chrome") e o traz para frente. Prefira-o a procurar no Dock, no Launchpad ou no Spotlight.',
  exemploDeAbrir: 'Nome do app, ex.: "textedit"',
};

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
  return () => texto(`${mensagem} Capture a tela de novo para ver o resultado.`);
}

function definicoes(textos: TextosDoSistema): readonly DefinicaoDaFerramentaDoComputador[] {
  const DICA_DE_NOMES = textos.dicaDeNomes;
  return [
    {
      nome: "computador_capturar_tela",
      descricao:
        `Captura a tela inteira do ${textos.sistema} (até 1280 px de largura) e diz qual aplicativo está em primeiro plano. As coordenadas das outras ferramentas são desta imagem.`,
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
      descricao: `Aperta uma tecla ou atalho no aplicativo em primeiro plano, ex.: ${textos.exemplosDeTecla}. ${LEMBRETE}`,
      entrada: { combinacao: z.string().min(1).describe(`Tecla ou atalho, ex.: ${textos.exemploDeTecla}`) },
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
      descricao: `Traz um aplicativo para o primeiro plano, ${textos.focarApp}. ${LEMBRETE}`,
      entrada: { app: z.string().min(1).describe(textos.exemploDeFocar) },
      alvo: "app",
      comando: (a) => ({ acao: "focarApp", app: normalizarAplicativo(a["app"] as string) }),
      formatar: acaoFeita("Aplicativo trazido para o primeiro plano."),
    },
    {
      nome: "computador_abrir_app",
      descricao: `${textos.abrirApp} O aplicativo precisa estar liberado. ${LEMBRETE}`,
      entrada: { app: z.string().min(1).describe(textos.exemploDeAbrir) },
      alvo: "app",
      comando: (a) => ({ acao: "abrirApp", app: normalizarAplicativo(a["app"] as string) }),
      formatar: (r, a) => {
        const app = cadaTexto(r, "app") || normalizarAplicativo(a["app"] as string);
        const titulo = cadaTexto(r, "titulo");
        return texto(`Aplicativo aberto e em primeiro plano: ${app}${titulo === "" ? "" : ` - ${JSON.stringify(titulo)}`}. Capture a tela de novo para ver o resultado.`);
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
}

export const MENSAGEM_DO_PROPRIO_APP =
  "A janela do Go subagents está na frente. Traga o aplicativo alvo com computador_focar_app ou abra-o com computador_abrir_app e tente de novo.";

export const NOMES_DAS_FERRAMENTAS_DO_COMPUTADOR: readonly string[] = definicoes(TEXTOS_DO_WINDOWS).map((definicao) => definicao.nome);

/**
 * O que a ferramenta devolve quando falta uma permissão do macOS: o modelo não
 * deve insistir (a ação falharia de novo), e sim pedir ao usuário para liberar.
 */
export function mensagemDeSemPermissao(mensagem: string): string {
  return `${mensagem} Não tente de novo: a conversa já mostra ao usuário um cartão com o botão "Abrir Ajustes", que leva direto a essa permissão em Ajustes do Sistema > Privacidade e Segurança. Diga em uma frase que é preciso ligá-la por esse cartão e encerre a resposta.`;
}

export interface DependenciasDasFerramentasDoComputador {
  controle: ControleDoComputador;
  /** `ServicoDeOrquestracao.aplicativoPermitido`: o aplicativo está liberado para este Orquestrador? */
  aplicativoPermitido: (orquestradorId: string, aplicativo: string) => boolean;
  /** Escolhe os exemplos de apps e atalhos das descrições; padrão "windows". */
  plataforma?: Plataforma;
  /** Falta uma permissão do macOS: a conversa do Orquestrador mostra o cartão que leva aos Ajustes. */
  aoFaltarPermissao?: (orquestradorId: string, permissao: PermissaoDoComputador) => void;
}

function formatarFalha(erro: unknown): ResultadoDaFerramenta {
  if (erro instanceof ErroDoComputador) {
    const texto = erro.motivo === "sem_permissao" ? mensagemDeSemPermissao(erro.message) : erro.message;
    return { erro: true, conteudo: [{ tipo: "texto", texto }] };
  }
  console.error("[mcp] Falha inesperada no controle do computador:", erro);
  return { erro: true, conteudo: [{ tipo: "texto", texto: "Falha inesperada no controle do computador." }] };
}

/** O aplicativo-alvo da ação, perguntado ao Electron; nulo quando a ação não depende de um app. */
async function aplicativoDoAlvo(
  definicao: DefinicaoDaFerramentaDoComputador,
  comando: ComandoDoComputador,
  orquestradorId: string,
  controle: ControleDoComputador,
  sinal: AbortSignal,
): Promise<string | null> {
  if (definicao.alvo === "nenhum") return null;
  if (definicao.alvo === "app") return comando.acao === "focarApp" || comando.acao === "abrirApp" ? comando.app : null;
  const pergunta: ComandoDoComputador =
    definicao.alvo === "primeiroPlano"
      ? { acao: "appEmPrimeiroPlano" }
      : comando.acao === "arrastar"
        ? { acao: "appNoPonto", x: comando.de.x, y: comando.de.y }
        : { acao: "appNoPonto", x: (comando as { x: number }).x, y: (comando as { y: number }).y };
  const resposta = await controle.executar(orquestradorId, pergunta, sinal);
  return normalizarAplicativo(cadaTexto(resposta, "app"));
}

/** As ferramentas `computador_*`, só para o Orquestrador; cada ação confere antes se o aplicativo está liberado. */
export function criarGrupoDeFerramentasDoComputador(dependencias: DependenciasDasFerramentasDoComputador): GrupoDeFerramentasMcp {
  const { controle, aplicativoPermitido } = dependencias;
  return {
    ferramentas: definicoes(dependencias.plataforma === "mac" ? TEXTOS_DO_MAC : TEXTOS_DO_WINDOWS).map(
      (definicao): FerramentaMcp => ({
        nome: definicao.nome,
        descricao: definicao.descricao,
        entrada: definicao.entrada,
        executar: async (argumentos: Entrada, contexto: ContextoDaFerramenta): Promise<ResultadoDaFerramenta> => {
          try {
            const comando = definicao.comando(argumentos);
            const app = await aplicativoDoAlvo(definicao, comando, contexto.orquestradorId, controle, contexto.sinal);
            const proprio = app !== null && ehOProprioApp(app);
            // Clicar ou digitar no Go subagents: recusado. Focar ou abrir o Go subagents: sem liberação, só o traz para a frente.
            if (proprio && definicao.alvo !== "app") {
              return { erro: true, conteudo: [{ tipo: "texto", texto: MENSAGEM_DO_PROPRIO_APP }] };
            }
            if (app !== null && !proprio && (app === "" || !aplicativoPermitido(contexto.orquestradorId, app))) {
              return { erro: true, conteudo: [{ tipo: "texto", texto: mensagemDeAppNaoLiberado(app === "" ? "desconhecido" : app) }] };
            }
            const resultado = await controle.executar(contexto.orquestradorId, comando, contexto.sinal);
            return definicao.formatar(resultado, argumentos);
          } catch (erro) {
            if (erro instanceof ErroDoComputador && erro.motivo === "sem_permissao" && erro.permissao !== undefined) {
              dependencias.aoFaltarPermissao?.(contexto.orquestradorId, erro.permissao);
            }
            return formatarFalha(erro);
          }
        },
      }),
    ),
  };
}
