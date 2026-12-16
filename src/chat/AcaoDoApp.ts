import { ErroDeOrquestracao } from "../orquestracao/ErroDeOrquestracao";
import { Motor } from "../orquestracao/Motor";
import { MODELO_HERDADO, ModeloDoSubagentePronto, subagentesProntosValidos } from "../orquestracao/SubagentesProntos";

/**
 * Algo que o Claude propõe fazer no app a partir do chat. Objeto de valor.
 *
 * O chat nunca executa a ação sozinho: ela vira um cartão na tela e só roda
 * quando o usuário clica. As mensagens gravadas antes das ações de subagente
 * só têm `abrir_orquestrador` e continuam válidas.
 *
 * - `abrir_orquestrador`: abrir (ou criar) um Orquestrador na pasta do
 *   projeto, opcionalmente já com um pedido para ele. Sem `novo`, reaproveita
 *   um orquestrador que já existe na pasta (o indicado em `orquestrador`, ou
 *   um que esteja livre) e só cria se não houver nenhum; com `novo: true`,
 *   cria outro orquestrador no mesmo projeto. `nome` é a função sugerida
 *   para o orquestrador que for criado (ex.: "Correção da memória"); quem
 *   reaproveita um existente o ignora.
 * - `criar_subagente`: acrescentar um subagente pronto à biblioteca global.
 * - `criar_rotina`: uma rotina nova (corpo de `POST /api/rotinas`).
 * - `editar_subagente`: trocar campos de um subagente pronto existente, pelo
 *   nome; os campos nulos ficam como estão.
 *
 * - `pausar_orquestrador` e `continuar_orquestrador`: pausar o pedido em
 *   andamento de um Orquestrador existente, ou tirá-lo da pausa. Ele é
 *   identificado pelo `id`, já conferido pelo servidor (nome e pasta podem
 *   se repetir e vão para leitura); o estado (trabalhando, pausado) a tela
 *   confere de novo no clique. As gravadas antes do `id` não o têm: a tela
 *   resolve essas pelo nome exato e pela pasta, e recusa se houver mais de um.
 *
 * As duas de subagente não são conferidas aqui contra a biblioteca: a tela
 * relê a lista no clique e o servidor valida ao gravar. O motor e o modelo
 * sugeridos, porém, já são conferidos aqui (`criarSubagente`, `editarSubagente`).
 */

export type AcaoDoApp =
  | AcaoDeAbrirOrquestrador
  | AcaoDeCriarRotina
  | AcaoDeCriarSubagente
  | AcaoDeEditarSubagente
  | AcaoDePausaDoOrquestrador;

export interface AcaoDeAbrirOrquestrador {
  readonly tipo: "abrir_orquestrador";
  /** Nome da pasta do projeto, como aparece na pasta raiz. */
  readonly projeto: string;
  /** Caminho absoluto da pasta do projeto, resolvido pelo servidor. */
  readonly pasta: string;
  readonly pedido: string | null;
  /** Se cria outro orquestrador no projeto em vez de reaproveitar o existente. */
  readonly novo: boolean;
  /**
   * Nome de um orquestrador existente do projeto que o Claude escolheu para o
   * pedido, já conferido pelo servidor; nulo para a tela escolher.
   */
  readonly orquestrador: string | null;
  /** Nome sugerido (a função dele) para o orquestrador que a ação criar; nulo usa o nome do projeto. */
  readonly nome: string | null;
}

/**
 * Confere o motor e o modelo sugeridos com a mesma validação da biblioteca
 * (`subagentesProntosValidos`): o modelo tem de servir ao motor (ou, sem
 * motor, ser um apelido do Claude ou `herdar`). Inválidos lançam
 * `ErroDeOrquestracao` com a mensagem para o usuário. O nome e os textos
 * continuam com o servidor, que os confere ao gravar: aqui vale um nome
 * provisório, trocado pelo sugerido na mensagem.
 */
function conferirMotorEModelo(nome: string, motor: Motor | null, modelo: ModeloDoSubagentePronto): void {
  const provisorio = "subagente-sugerido";
  try {
    subagentesProntosValidos([
      { nome: provisorio, descricao: "-", prompt: "-", ...(motor === null ? {} : { motor }), modelo },
    ]);
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    throw new ErroDeOrquestracao("dados_invalidos", mensagem.replaceAll(`"${provisorio}"`, `"${nome}"`));
  }
}

export interface AcaoDeCriarSubagente {
  readonly tipo: "criar_subagente";
  /** Como o Orquestrador o chamará (minúsculas, números e hífen; o servidor confere). */
  readonly nome: string;
  /** Quando usar, uma linha. */
  readonly descricao: string;
  readonly prompt: string;
  /** O motor em que roda; nulo herda o dos subagentes do orquestrador. */
  readonly motor: Motor | null;
  /** `herdar` quando o Claude não indicou; senão um modelo válido para o motor. */
  readonly modelo: ModeloDoSubagentePronto;
}

/**
 * A rotina sugerida, no formato do corpo de `POST /api/rotinas` (gatilho e
 * etapas como a tela os envia). Só o formato básico é conferido ao interpretar
 * o bloco; o servidor de rotinas valida tudo de novo quando o usuário clica.
 */
export interface RotinaSugerida {
  readonly nome: string;
  readonly gatilho: Readonly<Record<string, unknown>> & { readonly tipo: string };
  readonly etapas: ReadonlyArray<Readonly<Record<string, unknown>> & { readonly tipo: string }>;
  readonly aoPerder?: "executar_ao_abrir" | "pular";
  readonly planoNaPrimeiraEtapa?: boolean;
}

/** `criar_rotina`: uma rotina nova, criada só quando o usuário clica no cartão. */
export interface AcaoDeCriarRotina {
  readonly tipo: "criar_rotina";
  readonly rotina: RotinaSugerida;
}

export function criarRotina(rotina: RotinaSugerida): AcaoDeCriarRotina {
  return Object.freeze({ tipo: "criar_rotina", rotina: Object.freeze(rotina) });
}

export interface AcaoDeEditarSubagente {
  readonly tipo: "editar_subagente";
  /** Nome de um subagente pronto existente. */
  readonly nome: string;
  /** Os campos a trocar; nulo fica como está. Pelo menos um vem preenchido. */
  readonly descricao: string | null;
  readonly prompt: string | null;
  /** O motor novo; com ele, o modelo (ou `herdar`, se nulo) é conferido para esse motor. */
  readonly motor: Motor | null;
  /** Sem motor, o servidor confere o modelo contra o motor atual ao gravar. */
  readonly modelo: ModeloDoSubagentePronto | null;
}

export interface AcaoDePausaDoOrquestrador {
  readonly tipo: "pausar_orquestrador" | "continuar_orquestrador";
  /** O id, o nome real e a pasta de trabalho de um Orquestrador existente. */
  readonly orquestrador: { readonly id: string; readonly nome: string; readonly pasta: string };
}

export function pausaDoOrquestrador(
  tipo: AcaoDePausaDoOrquestrador["tipo"],
  id: string,
  nome: string,
  pasta: string,
): AcaoDePausaDoOrquestrador {
  return Object.freeze({ tipo, orquestrador: Object.freeze({ id, nome, pasta }) });
}

export function abrirOrquestrador(
  projeto: string,
  pasta: string,
  pedido: string | null,
  novo = false,
  orquestrador: string | null = null,
  nome: string | null = null,
): AcaoDeAbrirOrquestrador {
  const pedidoLimpo = pedido === null ? null : pedido.trim();
  return Object.freeze({
    tipo: "abrir_orquestrador",
    projeto,
    pasta,
    pedido: pedidoLimpo === null || pedidoLimpo === "" ? null : pedidoLimpo,
    novo,
    orquestrador,
    nome,
  });
}

export function criarSubagente(
  nome: string,
  descricao: string,
  prompt: string,
  modelo: ModeloDoSubagentePronto = MODELO_HERDADO,
  motor: Motor | null = null,
): AcaoDeCriarSubagente {
  conferirMotorEModelo(nome, motor, modelo);
  return Object.freeze({ tipo: "criar_subagente", nome, descricao, prompt, motor, modelo });
}

export function editarSubagente(
  nome: string,
  campos: {
    descricao?: string | null;
    prompt?: string | null;
    motor?: Motor | null;
    modelo?: ModeloDoSubagentePronto | null;
  },
): AcaoDeEditarSubagente {
  const motor = campos.motor ?? null;
  const modelo = campos.modelo ?? null;
  if (motor !== null) {
    conferirMotorEModelo(nome, motor, modelo ?? MODELO_HERDADO);
  }
  return Object.freeze({
    tipo: "editar_subagente",
    nome,
    descricao: campos.descricao ?? null,
    prompt: campos.prompt ?? null,
    motor,
    modelo,
  });
}
