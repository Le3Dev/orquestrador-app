import { api, type NovoOrquestrador } from "../../shared/api/cliente";
import type { DadosDaConfiguracao, ModoDoTurno, ResumoDoOrquestrador } from "../../shared/api/tipos";
import { CONFIGURACAO_PADRAO_DO_ORQUESTRADOR, semMotores } from "../../shared/modelos";
import { ts } from "./textos";

/**
 * Modo Simples: cria os Assistentes (Orquestradores) sem mostrar motor, esforço nem
 * subagentes. O servidor escolhe o motor padrão (os campos do motor vão vazios), e a
 * pessoa só decide o que ele pode fazer.
 */

/** As 3 permissões da tela: só olhar, criar e alterar arquivos (padrão) ou usar o computador. */
export type PermissaoSimples = "olhar" | "arquivos" | "computador";

export const PERMISSAO_PADRAO: PermissaoSimples = "arquivos";

/** A configuração do Assistente para a permissão escolhida (o resto fica no padrão do app). */
export function configuracaoDaPermissao(permissao: PermissaoSimples): DadosDaConfiguracao {
  return {
    ...semMotores(CONFIGURACAO_PADRAO_DO_ORQUESTRADOR),
    nivelDePermissao: permissao === "olhar" ? "leitura" : "edicao",
    controleDoComputador: permissao === "computador",
  };
}

/** "Viagem", "Viagem (2)", "Viagem (3)"… o primeiro nome livre na pasta (até 60 caracteres). */
export function nomeLivre(base: string, existentes: readonly string[]): string {
  const limpo = base.trim().slice(0, 50) || ts("tarefa.nomePadrao");
  const usados = new Set(existentes.map((nome) => nome.toLocaleLowerCase()));
  if (!usados.has(limpo.toLocaleLowerCase())) {
    return limpo;
  }
  for (let numero = 2; ; numero += 1) {
    const candidato = `${limpo} (${numero})`;
    if (!usados.has(candidato.toLocaleLowerCase())) {
      return candidato;
    }
  }
}

export interface PedidoDeTarefa {
  /** O nome da conversa (o título da tarefa pronta ou o começo do pedido livre). */
  nome: string;
  pedido: string;
  pasta: string;
  permissao: PermissaoSimples;
  /** Ligado: o pedido vai em planejamento e o Assistente mostra o plano antes de mudar algo. */
  pedirAprovacao: boolean;
}

/** O que a criação usa da API (trocável nos testes). */
export interface ApiDosAssistentes {
  listarOrquestradores: () => Promise<ResumoDoOrquestrador[]>;
  criarOrquestrador: (dados: NovoOrquestrador) => Promise<ResumoDoOrquestrador>;
  enviarMensagem: (id: string, texto: string, anexos?: readonly never[], modo?: ModoDoTurno) => Promise<{ turnoId: string }>;
}

/** Cria o Assistente da tarefa e já envia o pedido; devolve o Assistente criado. */
export async function comecarTarefa(dados: PedidoDeTarefa, cliente: ApiDosAssistentes = api): Promise<ResumoDoOrquestrador> {
  const existentes = await cliente.listarOrquestradores();
  const assistente = await cliente.criarOrquestrador({
    nome: nomeLivre(dados.nome, existentes.map((item) => item.nome)),
    pastaDeTrabalho: dados.pasta,
    ...configuracaoDaPermissao(dados.permissao),
  });
  await cliente.enviarMensagem(assistente.id, dados.pedido.trim(), [], dados.pedirAprovacao ? "planejamento" : "execucao");
  return assistente;
}

/** O nome fixo do Assistente que roda as automações. */
export function nomeDoAssistenteDasAutomacoes(): string {
  return ts("automacoes.nomeDoAssistente");
}

/**
 * O Assistente das automações na pasta dada: reaproveita o que já existe (mesmo nome e
 * pasta) ou cria um que pode criar e alterar arquivos. Devolve o id.
 */
export async function assistenteDasAutomacoes(pasta: string, cliente: ApiDosAssistentes = api): Promise<string> {
  const nome = nomeDoAssistenteDasAutomacoes();
  const existentes = await cliente.listarOrquestradores();
  const achado = existentes.find((item) => item.nome === nome && item.pastaDeTrabalho === pasta);
  if (achado !== undefined) {
    return achado.id;
  }
  const criado = await cliente.criarOrquestrador({
    nome: nomeLivre(nome, existentes.map((item) => item.nome)),
    pastaDeTrabalho: pasta,
    ...configuracaoDaPermissao("arquivos"),
  });
  return criado.id;
}

/** A pasta de trabalho configurada no app (a raiz dos projetos), ou "" se o servidor não respondeu. */
export async function pastaDeTrabalhoPadrao(): Promise<string> {
  try {
    return (await api.listarPastas()).raiz;
  } catch {
    return "";
  }
}

/** O último pedaço de um caminho ("C:\Users\Ana\Documentos" → "Documentos"). */
export function nomeDaPasta(caminho: string): string {
  const partes = caminho.split(/[\\/]+/).filter((parte) => parte !== "");
  return partes[partes.length - 1] ?? caminho;
}
