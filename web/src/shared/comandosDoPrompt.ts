import { t, type ChaveDeTexto } from "../i18n";
import { DICIONARIO_PT } from "../i18n/dicionarios";
import type { ComandoDoPrompt, GrupoDoComando, ModoDoTurno } from "./api/tipos";

/** O comando que o Chat rápido entende sozinho (o prompt do Orquestrador usa a lista do servidor). */
export type ComandoConhecido = "limpar";

/** Começa uma conversa nova; a atual fica arquivada no servidor. */
export const COMANDO_DE_LIMPAR = "/clear";

/** Acima disso (ou com uma lista de 3+ itens), o pedido provavelmente pede um plano antes. */
const TAMANHO_DE_PEDIDO_GRANDE = 400;
const ITENS_DE_LISTA_DE_PEDIDO_GRANDE = 3;
const ITEM_DE_LISTA = /^\s*(?:[-*•]|\d+[.)])\s+\S/;

function normalizar(texto: string): string {
  return texto.trim().toLowerCase();
}

/**
 * O comando que o texto representa, ou `null` se é um pedido comum. Só o
 * comando sozinho conta (com espaços e maiúsculas tolerados): "/clear algo" e
 * "texto /clear" seguem como pedidos.
 */
export function comandoDoPrompt(texto: string): ComandoConhecido | null {
  return normalizar(texto) === COMANDO_DE_LIMPAR ? "limpar" : null;
}

/** O texto começa a digitar um comando conhecido ("/", "/cl", "/clear"). */
function digitandoComando(texto: string): boolean {
  const digitado = normalizar(texto);
  return digitado.startsWith("/") && COMANDO_DE_LIMPAR.startsWith(digitado);
}

/**
 * O comando completo para o Tab, quando o texto é o começo de um comando
 * ainda incompleto; `null` quando não há o que completar.
 */
export function completarComando(texto: string): string | null {
  return digitandoComando(texto) && comandoDoPrompt(texto) === null ? COMANDO_DE_LIMPAR : null;
}

/**
 * A dica que aparece enquanto o texto é o começo de um comando; `null` quando
 * não é. Durante um pedido o servidor recusaria limpar a conversa, então a dica
 * avisa em vez de oferecer.
 */
export function dicaDeComando(texto: string, trabalhando: boolean): string | null {
  if (!digitandoComando(texto)) {
    return null;
  }
  if (trabalhando) {
    return t("chatETelas.comandosDoPrompt.unavailableDuringARequestEsc", { 0: COMANDO_DE_LIMPAR });
  }
  // Incompleto, o Enter enviaria o texto como pedido: a dica oferece o Tab.
  const atalho = comandoDoPrompt(texto) === null ? t("chatETelas.comandosDoPrompt.tabToComplete") : "enter";
  return t("chatETelas.comandosDoPrompt.startANewConversation", { 0: COMANDO_DE_LIMPAR, 1: atalho });
}

/** Pedido longo ou com uma lista de vários itens: provavelmente uma mudança grande. */
export function pedidoGrande(texto: string): boolean {
  if (texto.trim().length > TAMANHO_DE_PEDIDO_GRANDE) {
    return true;
  }
  return texto.split("\n").filter((linha) => ITEM_DE_LISTA.test(linha)).length >= ITENS_DE_LISTA_DE_PEDIDO_GRANDE;
}

/**
 * Sugestão discreta, em execução, de planejar antes um pedido grande. Não
 * bloqueia nada: só lembra do Shift+Tab.
 */
export function dicaDePedidoGrande(texto: string, modo: ModoDoTurno): string | null {
  return modo === "execucao" && comandoDoPrompt(texto) === null && pedidoGrande(texto)
    ? t("chatETelas.comandosDoPrompt.largeRequestShifttabToPlan")
    : null;
}

/* --------------------------------------------------------------------------
   Menu de comandos de barra do prompt do Orquestrador.
   -------------------------------------------------------------------------- */

/** Os grupos do menu, nesta ordem; skills e personalizados dividem o mesmo grupo. */
export const GRUPOS_DO_MENU: readonly { rotulo: string; grupos: readonly GrupoDoComando[] }[] = [
  { rotulo: t("chatETelas.comandosDeBarra.grupoApp"), grupos: ["app"] },
  { rotulo: t("chatETelas.comandosDeBarra.grupoMotor"), grupos: ["motor"] },
  { rotulo: t("chatETelas.comandosDeBarra.grupoSkills"), grupos: ["skill", "personalizado"] },
  { rotulo: t("chatETelas.comandosDeBarra.grupoPlugins"), grupos: ["plugin"] },
];

function ordemDoGrupo(grupo: GrupoDoComando): number {
  return GRUPOS_DO_MENU.findIndex((item) => item.grupos.includes(grupo));
}

/** O nome de um comando: começa com letra ou número e não tem barra (um caminho como "/Users/x" não é comando). */
const COMANDO_DIGITADO = /^\/([A-Za-z0-9][\w:.-]*)(?:\s+([\s\S]*))?$/;
const NOME_SENDO_DIGITADO = /^\/([\w:.-]*)$/;

export interface ComandoDigitado {
  nome: string;
  /** O que vem depois do nome, aparado; vazio sem argumento. */
  argumento: string;
}

/** O comando que o texto inteiro forma ("/nome argumento"); `null` quando não parece um comando. */
export function lerComandoDigitado(texto: string): ComandoDigitado | null {
  const encontrado = COMANDO_DIGITADO.exec(texto.trim());
  if (encontrado === null) {
    return null;
  }
  return { nome: encontrado[1] ?? "", argumento: (encontrado[2] ?? "").trim() };
}

/** O pedaço do nome enquanto só ele está no campo ("/", "/re"); `null` depois do espaço ou fora de um comando. */
export function nomeSendoDigitado(texto: string): string | null {
  const encontrado = NOME_SENDO_DIGITADO.exec(texto.trimStart());
  return encontrado === null ? null : (encontrado[1] ?? "");
}

export function acharComando(comandos: readonly ComandoDoPrompt[], nome: string): ComandoDoPrompt | undefined {
  const procurado = nome.toLowerCase();
  return comandos.find((comando) => comando.nome.toLowerCase() === procurado);
}

/**
 * Os comandos que combinam com o que foi digitado: primeiro os que começam com o texto (no nome inteiro ou no nome
 * sem o prefixo do plugin, "anthropic-skills:"), depois os que só o contêm; em cada faixa, na ordem dos grupos.
 */
export function filtrarComandos(comandos: readonly ComandoDoPrompt[], parcial: string): ComandoDoPrompt[] {
  const procurado = parcial.toLowerCase();
  const peso = (comando: ComandoDoPrompt): number => {
    const nome = comando.nome.toLowerCase();
    const semPrefixo = nome.slice(nome.lastIndexOf(":") + 1);
    if (nome.startsWith(procurado) || semPrefixo.startsWith(procurado)) return 0;
    return nome.includes(procurado) ? 1 : -1;
  };
  return comandos
    .map((comando, indice) => ({ comando, indice, peso: peso(comando) }))
    .filter((item) => item.peso >= 0)
    .sort(
      (a, b) =>
        a.peso - b.peso || ordemDoGrupo(a.comando.grupo) - ordemDoGrupo(b.comando.grupo) || a.indice - b.indice,
    )
    .map((item) => item.comando);
}

/** O rótulo do grupo do menu em que o comando aparece. */
export function rotuloDoGrupo(grupo: GrupoDoComando): string {
  return GRUPOS_DO_MENU[ordemDoGrupo(grupo)]?.rotulo ?? "";
}

/** O que a tela oferece por conta própria, mesmo antes (ou sem) a lista do servidor. */
export interface OpcoesDosComandosDoApp {
  /** Há um pedido rodando ou pela metade (pausado): o /clear fica indisponível. */
  comPedido: boolean;
  /** A janela sabe abrir o menu de modelo e esforço (/model e /effort). */
  comModelo: boolean;
  /** A janela sabe fazer a pergunta de lado (/btw). */
  comBtw: boolean;
}

export const MOTIVO_DO_CLEAR_DURANTE_PEDIDO = t("chatETelas.comandosDeBarra.clearDurantePedido");

export function comandosDoApp({ comPedido, comModelo, comBtw }: OpcoesDosComandosDoApp): ComandoDoPrompt[] {
  const comandos: ComandoDoPrompt[] = [
    {
      nome: "clear",
      descricao: t("chatETelas.comandosDeBarra.descClear"),
      grupo: "app",
      acao: "app",
      disponivel: !comPedido,
      ...(comPedido ? { motivo: MOTIVO_DO_CLEAR_DURANTE_PEDIDO } : {}),
    },
    { nome: "plan", descricao: t("chatETelas.comandosDeBarra.descPlan"), grupo: "app", acao: "app", disponivel: true },
  ];
  if (comModelo) {
    comandos.push(
      { nome: "model", descricao: t("chatETelas.comandosDeBarra.descModel"), grupo: "app", acao: "app", disponivel: true },
      { nome: "effort", descricao: t("chatETelas.comandosDeBarra.descEffort"), grupo: "app", acao: "app", disponivel: true },
    );
  }
  if (comBtw) {
    comandos.push({
      nome: "btw",
      descricao: t("chatETelas.comandosDeBarra.descBtw"),
      grupo: "app",
      acao: "btw",
      disponivel: true,
      dicaDeArgumento: t("chatETelas.comandosDeBarra.argBtw"),
      argumentoObrigatorio: true,
    });
  }
  return comandos;
}

/**
 * A lista do servidor com os comandos do app: o do servidor vale (texto e disponibilidade), mas o que a tela sabe
 * agora (ex.: o /clear durante um pedido) também conta. Sem a lista, só os do app.
 */
export function juntarComandos(
  doApp: readonly ComandoDoPrompt[],
  doServidor: readonly ComandoDoPrompt[] | null,
): ComandoDoPrompt[] {
  if (doServidor === null) {
    return [...doApp];
  }
  const juntos = doServidor.map((comando) => {
    const local = acharComando(doApp, comando.nome);
    if (local === undefined || local.disponivel) {
      return comando;
    }
    // O motivo é o da tela: o código do servidor não vale mais para ele.
    const semCodigo: ComandoDoPrompt = { ...comando, disponivel: false, motivo: local.motivo };
    delete semCodigo.codigoDoMotivo;
    return semCodigo;
  });
  for (const local of doApp) {
    if (acharComando(juntos, local.nome) === undefined) {
      juntos.push(local);
    }
  }
  return juntos;
}

/** Comandos que não rodam sem um texto depois do nome (a pergunta do /btw, por exemplo). */
export function pedeArgumento(comando: ComandoDoPrompt): boolean {
  return comando.acao === "btw" || comando.argumentoObrigatorio === true;
}

/** Comandos que recebem um texto depois do nome, obrigatório ou opcional (as instruções do /compact). */
export function aceitaArgumento(comando: ComandoDoPrompt): boolean {
  return pedeArgumento(comando) || comando.dicaDeArgumento !== undefined;
}

/** O campo depois do Tab (ou do Enter num comando que pede texto): o nome inteiro e, se recebe texto, um espaço. */
export function textoCompletado(comando: ComandoDoPrompt): string {
  return `/${comando.nome}${aceitaArgumento(comando) ? " " : ""}`;
}

/** A dica do argumento como se escreve: `<pergunta>` quando obrigatório, `[modelo]` quando opcional. */
export function formatarDicaDeArgumento(comando: ComandoDoPrompt): string | null {
  if (comando.dicaDeArgumento === undefined) {
    return null;
  }
  // O texto vem puro; se ainda vier com sinais, eles saem para não dobrar ("<[modelo]>").
  const dica = comando.dicaDeArgumento.trim().replace(/^[<[]+|[>\]]+$/g, "");
  return pedeArgumento(comando) ? `<${dica}>` : `[${dica}]`;
}

/** O texto do dicionário pela chave vinda do servidor; sem a chave no dicionário, o texto do servidor. */
function traduzirDoServidor(chave: string, textoDoServidor: string): string {
  return Object.hasOwn(DICIONARIO_PT, chave) ? t(chave as ChaveDeTexto) : textoDoServidor;
}

/** A descrição no idioma da tela: os do app, embutidos e do Codex pela chave; skills e afins como o autor escreveu. */
export function descricaoDoComando(comando: ComandoDoPrompt): string {
  return comando.chaveDaDescricao === undefined
    ? comando.descricao
    : traduzirDoServidor(`chatETelas.comandosDeBarra.descricao.${comando.chaveDaDescricao}`, comando.descricao);
}

/** Por que o comando está indisponível, no idioma da tela (pelo código do servidor, senão o texto dele). */
export function motivoDoComando(comando: ComandoDoPrompt): string {
  const motivo = comando.motivo ?? t("chatETelas.comandosDeBarra.indisponivelAgora");
  return comando.codigoDoMotivo === undefined
    ? motivo
    : traduzirDoServidor(`chatETelas.comandosDeBarra.motivo.${comando.codigoDoMotivo}`, motivo);
}

export const DICA_DO_BTW = t("chatETelas.comandosDeBarra.dicaDoBtw");
export const ATALHO_DE_TEXTO = t("chatETelas.comandosDeBarra.atalhoDeTexto");

/**
 * A linha de dica do comando escolhido no menu (ou já digitado com o argumento). `nomeExato` falso: o nome no campo
 * não é o do item em destaque, então o Enter só completa.
 */
export function dicaDoComando(comando: ComandoDoPrompt, comArgumento: boolean, nomeExato = true): string {
  if (!comando.disponivel) {
    return `/${comando.nome} · ${motivoDoComando(comando)}`;
  }
  if (comando.acao === "btw" && comArgumento) {
    return DICA_DO_BTW;
  }
  const dica = formatarDicaDeArgumento(comando);
  const argumento = dica === null ? "" : ` ${dica}`;
  const atalho = (pedeArgumento(comando) && !comArgumento) || !nomeExato ? t("chatETelas.comandosDoPrompt.tabToComplete") : "enter";
  return `/${comando.nome}${argumento} · ${descricaoDoComando(comando)} · ${atalho}`;
}

/** O aviso de um texto com cara de comando que não está na lista. */
export function avisoDeComandoDesconhecido(nome: string): string {
  return t("chatETelas.comandosDeBarra.naoEComandoDoMotor", { nome, atalho: ATALHO_DE_TEXTO });
}

/** O id do item no menu de comandos, para o `aria-activedescendant` do campo. */
export function idDoItemDeComando(idDoMenu: string, indice: number): string {
  return `${idDoMenu}-item-${indice}`;
}
