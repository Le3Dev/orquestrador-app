import {
  CotaNoCelular,
  PLATAFORMAS_DO_CELULAR,
  PlataformaDoCelular,
  ResumoDoOrquestrador,
  TurnoNoCelular,
  cotaNoCelularValida,
  resumoDoOrquestradorValido,
  turnoNoCelularValido,
} from "./TiposDeApoio";
import {
  Registro,
  ehBooleano,
  ehId,
  ehInteiroPositivo,
  ehListaDe,
  ehRegistro,
  ehTexto,
  ehUmDe,
  lerJson,
  opcional,
  semLancar,
} from "./validacao";

/*
 * Mensagens que viajam cifradas dentro do envelope, em JSON (`escreverMensagem`).
 * Toda mensagem do celular leva `pedidoId`; o computador responde com o mesmo `pedidoId`
 * (em `resultado` ou na resposta própria do pedido, como `conversa`).
 */

// ---------- Do celular para o computador ----------

/** Primeira mensagem do celular depois de conectar. */
export interface OlaDoCelular {
  tipo: "ola";
  pedidoId: string;
  versaoDoApp: string;
  plataforma: PlataformaDoCelular;
}

/** Pede a lista de Orquestradores; a resposta é `orquestradores`. */
export interface ListarOrquestradores {
  tipo: "listar-orquestradores";
  pedidoId: string;
}

/** Pede os últimos turnos de um Orquestrador; a resposta é `conversa`. */
export interface AbrirConversa {
  tipo: "abrir-conversa";
  pedidoId: string;
  orquestradorId: string;
  /** Quantos turnos, dos mais recentes (o computador escolhe se ausente). */
  limite?: number;
}

/** Pede a síntese inteira de um turno; a resposta é `sintese-completa`. */
export interface VerSinteseCompleta {
  tipo: "ver-sintese-completa";
  pedidoId: string;
  orquestradorId: string;
  turnoId: string;
}

/** Pede o plano inteiro de um turno; a resposta é `plano-completo`. */
export interface VerPlanoCompleto {
  tipo: "ver-plano-completo";
  pedidoId: string;
  orquestradorId: string;
  turnoId: string;
}

/** Envia um pedido novo ao Orquestrador. Também serve para "Ajustar" um plano pendente. */
export interface EnviarPedido {
  tipo: "enviar-pedido";
  pedidoId: string;
  orquestradorId: string;
  texto: string;
}

/**
 * Aprova o plano pendente. `turnoId` é o do turno que propôs o plano: se o plano pendente
 * já for outro (aviso atrasado), o computador recusa em vez de aprovar o plano errado.
 */
export interface AprovarPlano {
  tipo: "aprovar-plano";
  pedidoId: string;
  orquestradorId: string;
  turnoId: string;
  observacoes?: string;
}

/** Descarta o plano pendente do turno. */
export interface DescartarPlano {
  tipo: "descartar-plano";
  pedidoId: string;
  orquestradorId: string;
  turnoId: string;
}

/** Responde a pergunta pendente do turno. */
export interface ResponderPergunta {
  tipo: "responder-pergunta";
  pedidoId: string;
  orquestradorId: string;
  turnoId: string;
  resposta: string;
}

/** Cancela o que o Orquestrador está fazendo. */
export interface Cancelar {
  tipo: "cancelar";
  pedidoId: string;
  orquestradorId: string;
}

export type MensagemDoCelular =
  | OlaDoCelular
  | ListarOrquestradores
  | AbrirConversa
  | VerSinteseCompleta
  | VerPlanoCompleto
  | EnviarPedido
  | AprovarPlano
  | DescartarPlano
  | ResponderPergunta
  | Cancelar;

export type TipoDaMensagemDoCelular = MensagemDoCelular["tipo"];

// ---------- Do computador para o celular ----------

/** Resposta do computador ao `ola` do celular. */
export interface OlaDoComputador {
  tipo: "ola";
  nomeDoComputador: string;
  versaoDoApp: string;
}

/** Erro devolvido num `resultado`. `codigo` é curto e estável; `mensagem` pode ser mostrada ao usuário. */
export interface ErroDoPedido {
  codigo: string;
  mensagem: string;
}

/** Resultado de um pedido que não tem resposta própria (enviar, aprovar, descartar, responder, cancelar). */
export interface Resultado {
  tipo: "resultado";
  pedidoId: string;
  ok: boolean;
  erro?: ErroDoPedido;
}

/** Lista de Orquestradores e cotas. Sem `pedidoId` quando é o computador que manda por conta própria. */
export interface ListaDeOrquestradores {
  tipo: "orquestradores";
  pedidoId?: string;
  lista: ResumoDoOrquestrador[];
  cotas: CotaNoCelular[];
  atualizadoEm: string;
}

/** Últimos turnos de um Orquestrador, do mais antigo para o mais recente. */
export interface Conversa {
  tipo: "conversa";
  pedidoId: string;
  orquestradorId: string;
  turnos: TurnoNoCelular[];
}

/** Síntese inteira de um turno, em markdown. */
export interface SinteseCompleta {
  tipo: "sintese-completa";
  pedidoId: string;
  orquestradorId: string;
  turnoId: string;
  markdown: string;
}

/** Plano inteiro de um turno, em markdown. */
export interface PlanoCompleto {
  tipo: "plano-completo";
  pedidoId: string;
  orquestradorId: string;
  turnoId: string;
  markdown: string;
}

/** Um Orquestrador mudou (situação, pendência, atividade): o celular troca o item na lista. */
export interface OrquestradorMudou {
  tipo: "orquestrador-mudou";
  resumo: ResumoDoOrquestrador;
}

/** Um turno mudou (novo, concluído, plano ou pergunta): o celular troca o turno na conversa aberta. */
export interface TurnoAtualizado {
  tipo: "turno-atualizado";
  orquestradorId: string;
  turno: TurnoNoCelular;
}

export type MensagemDoComputador =
  | OlaDoComputador
  | Resultado
  | ListaDeOrquestradores
  | Conversa
  | SinteseCompleta
  | PlanoCompleto
  | OrquestradorMudou
  | TurnoAtualizado;

export type TipoDaMensagemDoComputador = MensagemDoComputador["tipo"];

// ---------- Codificação e decodificação ----------

/** Serializa a mensagem para `cifrar`. */
export function escreverMensagem(mensagem: MensagemDoCelular | MensagemDoComputador): string {
  return JSON.stringify(mensagem);
}

type Validadores<T extends string> = { readonly [K in T]: (m: Registro) => boolean };

const comTurno = (m: Registro): boolean => ehId(m.orquestradorId) && ehId(m.turnoId);

const VALIDADORES_DO_CELULAR: Validadores<TipoDaMensagemDoCelular> = {
  ola: (m) => ehTexto(m.versaoDoApp) && ehUmDe(m.plataforma, PLATAFORMAS_DO_CELULAR),
  "listar-orquestradores": () => true,
  "abrir-conversa": (m) => ehId(m.orquestradorId) && opcional(m.limite, ehInteiroPositivo),
  "ver-sintese-completa": comTurno,
  "ver-plano-completo": comTurno,
  "enviar-pedido": (m) => ehId(m.orquestradorId) && ehTexto(m.texto) && m.texto.trim() !== "",
  "aprovar-plano": (m) => comTurno(m) && opcional(m.observacoes, ehTexto),
  "descartar-plano": comTurno,
  "responder-pergunta": (m) => comTurno(m) && ehTexto(m.resposta),
  cancelar: (m) => ehId(m.orquestradorId),
};

const comMarkdown = (m: Registro): boolean => ehId(m.pedidoId) && comTurno(m) && ehTexto(m.markdown);

const VALIDADORES_DO_COMPUTADOR: Validadores<TipoDaMensagemDoComputador> = {
  ola: (m) => ehTexto(m.nomeDoComputador) && ehTexto(m.versaoDoApp),
  resultado: (m) =>
    ehId(m.pedidoId) &&
    ehBooleano(m.ok) &&
    opcional(m.erro, (e): e is ErroDoPedido => ehRegistro(e) && ehTexto(e.codigo) && ehTexto(e.mensagem)),
  orquestradores: (m) =>
    opcional(m.pedidoId, ehId) &&
    ehListaDe(m.lista, resumoDoOrquestradorValido) &&
    ehListaDe(m.cotas, cotaNoCelularValida) &&
    ehTexto(m.atualizadoEm),
  conversa: (m) => ehId(m.pedidoId) && ehId(m.orquestradorId) && ehListaDe(m.turnos, turnoNoCelularValido),
  "sintese-completa": comMarkdown,
  "plano-completo": comMarkdown,
  "orquestrador-mudou": (m) => resumoDoOrquestradorValido(m.resumo),
  "turno-atualizado": (m) => ehId(m.orquestradorId) && turnoNoCelularValido(m.turno),
};

function validar<T extends string>(x: unknown, validadores: Validadores<T>, exigePedidoId: boolean): boolean {
  return semLancar(() => {
    if (!ehRegistro(x) || typeof x.tipo !== "string") return false;
    if (exigePedidoId && !ehId(x.pedidoId)) return false;
    if (!Object.prototype.hasOwnProperty.call(validadores, x.tipo)) return false;
    return validadores[x.tipo as T](x);
  });
}

/**
 * Lê o texto decifrado de uma mensagem do celular. `null` se o JSON for inválido,
 * o `tipo` desconhecido ou faltar campo obrigatório. Campos extras são tolerados. Nunca lança.
 */
export function lerMensagemDoCelular(texto: string): MensagemDoCelular | null {
  const valor = lerJson(texto);
  return validar(valor, VALIDADORES_DO_CELULAR, true) ? (valor as MensagemDoCelular) : null;
}

/** Lê o texto decifrado de uma mensagem do computador. Mesmas regras de {@link lerMensagemDoCelular}. */
export function lerMensagemDoComputador(texto: string): MensagemDoComputador | null {
  const valor = lerJson(texto);
  return validar(valor, VALIDADORES_DO_COMPUTADOR, false) ? (valor as MensagemDoComputador) : null;
}
