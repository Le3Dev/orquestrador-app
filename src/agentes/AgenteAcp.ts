import { ehMotor, ehMotorEmbutido, rotuloDoMotor } from "../orquestracao/Motor";
import { ErroDeAgente } from "./ErroDeAgente";
import { modeloProntoPelaChave } from "./ModelosProntosDeAgentes";

export const TAMANHO_MAXIMO_DO_NOME_DO_AGENTE = 40;
export const TAMANHO_MAXIMO_DO_COMANDO_DO_AGENTE = 500;
export const MAXIMO_DE_ARGUMENTOS_DO_AGENTE = 30;
export const TAMANHO_MAXIMO_DO_ARGUMENTO_DO_AGENTE = 500;
/** O tamanho máximo de "como instalar" e "como entrar". */
export const TAMANHO_MAXIMO_DA_INSTRUCAO_DO_AGENTE = 500;

/** O agente como é gravado e como a API o devolve. */
export interface DadosDoAgenteAcp {
  id: string;
  nome: string;
  comando: string;
  argumentos: string[];
  comoInstalar: string | null;
  comoEntrar: string | null;
  modeloPronto: string | null;
}

/** O que o usuário informa ao cadastrar ou editar um agente. */
export interface PedidoDoAgenteAcp {
  nome: string;
  comando: string;
  argumentos?: readonly string[] | undefined;
  comoInstalar?: string | null | undefined;
  comoEntrar?: string | null | undefined;
  modeloPronto?: string | null | undefined;
}

/** Caracteres de controle (quebra de linha, tabulação, NUL...): nunca num comando, argumento ou nome. */
const CARACTERE_DE_CONTROLE = /[\u0000-\u001f\u007f]/;

function invalido(mensagem: string): ErroDeAgente {
  return new ErroDeAgente("dados_invalidos", mensagem);
}

/**
 * O id de um agente a partir do nome: minúsculas sem acento, com hífen no
 * lugar do que não for letra ou número, até 32 caracteres ("Qwen Code" vira
 * `qwen-code`). Pode sair vazio ou curto demais: quem chama confere com `ehMotor`.
 */
export function idDoNome(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/, "");
}

function nomeValido(valor: unknown): string {
  if (typeof valor !== "string") {
    throw invalido("Dê um nome ao agente.");
  }
  const nome = valor.replace(/\s+/g, " ").trim();
  if (nome === "") {
    throw invalido("Dê um nome ao agente.");
  }
  if (nome.length > TAMANHO_MAXIMO_DO_NOME_DO_AGENTE) {
    throw invalido(`O nome do agente deve ter até ${TAMANHO_MAXIMO_DO_NOME_DO_AGENTE} caracteres.`);
  }
  return nome;
}

/** O id que o nome dá: com a forma de um id de motor e nunca o de um motor embutido. */
function idValido(nome: string): string {
  const id = idDoNome(nome);
  if (!ehMotor(id)) {
    throw invalido("O nome do agente precisa de pelo menos duas letras ou números.");
  }
  if (ehMotorEmbutido(id)) {
    throw invalido(`"${nome}" é o nome de um motor que já vem com o app (${rotuloDoMotor(id)}). Escolha outro nome.`);
  }
  return id;
}

function comandoValido(valor: unknown): string {
  if (typeof valor !== "string" || valor.trim() === "") {
    throw invalido("Informe o comando que inicia o agente.");
  }
  const comando = valor.trim();
  if (comando.length > TAMANHO_MAXIMO_DO_COMANDO_DO_AGENTE) {
    throw invalido(`O comando do agente deve ter até ${TAMANHO_MAXIMO_DO_COMANDO_DO_AGENTE} caracteres.`);
  }
  if (CARACTERE_DE_CONTROLE.test(comando)) {
    throw invalido("O comando do agente não pode ter quebras de linha nem caracteres de controle.");
  }
  return comando;
}

function argumentosValidos(valor: unknown): string[] {
  const lista: unknown = valor ?? [];
  if (!Array.isArray(lista)) {
    throw invalido("Os argumentos do agente devem ser uma lista de textos.");
  }
  if (lista.length > MAXIMO_DE_ARGUMENTOS_DO_AGENTE) {
    throw invalido(`Use no máximo ${MAXIMO_DE_ARGUMENTOS_DO_AGENTE} argumentos.`);
  }
  return (lista as readonly unknown[]).map((argumento) => {
    if (typeof argumento !== "string" || argumento === "") {
      throw invalido("Cada argumento do agente deve ser um texto não vazio.");
    }
    if (argumento.length > TAMANHO_MAXIMO_DO_ARGUMENTO_DO_AGENTE) {
      throw invalido(`Cada argumento do agente deve ter até ${TAMANHO_MAXIMO_DO_ARGUMENTO_DO_AGENTE} caracteres.`);
    }
    if (CARACTERE_DE_CONTROLE.test(argumento)) {
      throw invalido("Os argumentos do agente não podem ter quebras de linha nem caracteres de controle.");
    }
    return argumento;
  });
}

/** "Como instalar" e "como entrar": opcionais; vazios valem nulo. */
function instrucaoValida(valor: unknown, rotulo: string): string | null {
  if (valor === undefined || valor === null) {
    return null;
  }
  if (typeof valor !== "string") {
    throw invalido(`${rotulo} deve ser um texto.`);
  }
  const instrucao = valor.trim();
  if (instrucao === "") {
    return null;
  }
  if (instrucao.length > TAMANHO_MAXIMO_DA_INSTRUCAO_DO_AGENTE) {
    throw invalido(`${rotulo} deve ter até ${TAMANHO_MAXIMO_DA_INSTRUCAO_DO_AGENTE} caracteres.`);
  }
  if (CARACTERE_DE_CONTROLE.test(instrucao)) {
    throw invalido(`${rotulo} não pode ter quebras de linha nem caracteres de controle.`);
  }
  return instrucao;
}

function modeloProntoValido(valor: unknown): string | null {
  if (valor === undefined || valor === null || valor === "") {
    return null;
  }
  if (typeof valor !== "string" || modeloProntoPelaChave(valor) === null) {
    throw invalido(`Modelo pronto desconhecido: ${String(valor)}.`);
  }
  return valor;
}

/**
 * Um agente que fala o Agent Client Protocol (JSON-RPC por stdio), cadastrado
 * pelo usuário só com o comando que o inicia. Entidade: a identidade é o `id`,
 * o slug do nome no cadastro, que vira o id do motor na configuração dos
 * Orquestradores (por isso nunca muda, nem quando o nome muda, e nunca é o de
 * um motor embutido). Imutável: editar devolve outro objeto, com o mesmo id.
 *
 * A segurança de um agente cadastrado depende de ele pedir permissão pelo ACP
 * (`session/request_permission`): o app não passa a ele flags de política.
 */
export class AgenteAcp {
  private constructor(
    public readonly id: string,
    public readonly nome: string,
    public readonly comando: string,
    public readonly argumentos: readonly string[],
    public readonly comoInstalar: string | null,
    public readonly comoEntrar: string | null,
    /** A chave do modelo pronto de onde o cadastro partiu, se partiu de um. */
    public readonly modeloPronto: string | null,
  ) {}

  /** Um agente novo: o id sai do nome. Se o id já é de outro agente, quem confere é o serviço. */
  static cadastrar(pedido: PedidoDoAgenteAcp): AgenteAcp {
    const nome = nomeValido(pedido.nome);
    return new AgenteAcp(
      idValido(nome),
      nome,
      comandoValido(pedido.comando),
      Object.freeze(argumentosValidos(pedido.argumentos)),
      instrucaoValida(pedido.comoInstalar, "Como instalar"),
      instrucaoValida(pedido.comoEntrar, "Como entrar"),
      modeloProntoValido(pedido.modeloPronto),
    );
  }

  /** De volta do repositório, que já conferiu o formato. */
  static reconstituir(dados: DadosDoAgenteAcp): AgenteAcp {
    return new AgenteAcp(
      dados.id,
      dados.nome,
      dados.comando,
      Object.freeze([...dados.argumentos]),
      dados.comoInstalar,
      dados.comoEntrar,
      dados.modeloPronto,
    );
  }

  /**
   * O mesmo agente com os dados novos (o corpo inteiro, como no cadastro). O id
   * fica: os Orquestradores que usam o agente continuam apontando para ele. O
   * nome novo segue as regras do cadastro (inclusive não ser o de um embutido).
   */
  editar(pedido: PedidoDoAgenteAcp): AgenteAcp {
    const nome = nomeValido(pedido.nome);
    idValido(nome);
    return new AgenteAcp(
      this.id,
      nome,
      comandoValido(pedido.comando),
      Object.freeze(argumentosValidos(pedido.argumentos)),
      instrucaoValida(pedido.comoInstalar, "Como instalar"),
      instrucaoValida(pedido.comoEntrar, "Como entrar"),
      modeloProntoValido(pedido.modeloPronto),
    );
  }

  /** O id que o nome deste agente daria a um cadastro novo (para conferir nomes repetidos). */
  get idDoNome(): string {
    return idDoNome(this.nome);
  }

  paraDados(): DadosDoAgenteAcp {
    return {
      id: this.id,
      nome: this.nome,
      comando: this.comando,
      argumentos: [...this.argumentos],
      comoInstalar: this.comoInstalar,
      comoEntrar: this.comoEntrar,
      modeloPronto: this.modeloPronto,
    };
  }
}
