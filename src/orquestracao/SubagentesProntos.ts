import { ErroDeOrquestracao } from "./ErroDeOrquestracao";
import { MARCA_DAS_INSTRUCOES, desarmarMarcas, normalizarInstrucoes } from "./InstrucoesPersonalizadas";
import { ehModeloClaude, MODELOS_CLAUDE } from "./ModeloClaude";
import { MODELO_PADRAO_DO_CLI, ModeloDoMotor, modeloDoMotorValido, modeloPadraoDoMotor } from "./ModeloDoMotor";
import { ehMotor, ehMotorEmbutido, Motor, rotuloDoMotor } from "./Motor";

/** Quantos subagentes prontos a biblioteca guarda. */
export const MAXIMO_DE_SUBAGENTES_PRONTOS = 30;
export const TAMANHO_MAXIMO_DO_NOME_DO_SUBAGENTE = 40;
export const TAMANHO_MAXIMO_DA_DESCRICAO = 300;
export const TAMANHO_MAXIMO_DO_PROMPT = 4_000;

/** `herdar` usa o modelo dos subagentes do Orquestrador que o lançar. */
export const MODELO_HERDADO = "herdar";

/** Os modelos que valem com o motor Claude Code (ou herdando o motor). */
export const MODELOS_DO_SUBAGENTE_PRONTO = [MODELO_HERDADO, ...MODELOS_CLAUDE] as const;

/**
 * O modelo de um subagente pronto: `herdar` sempre vale. Com o Claude Code (ou
 * herdando o motor), um apelido do Claude; com outro motor embutido, `padrao`
 * ou o id de um modelo; com um agente ACP cadastrado, só `herdar`.
 */
export type ModeloDoSubagentePronto = string;

/**
 * O motor e o modelo dos subagentes do Orquestrador que lança o subagente
 * pronto: é deles que um subagente sem motor ou modelo próprio herda.
 */
export interface ConfiguracaoDosSubagentes {
  readonly motorDosSubagentes: Motor;
  readonly modeloDosSubagentes: ModeloDoMotor;
}

/**
 * Nomes que o Claude Code já usa (ou que o app usa): um subagente pronto com
 * um deles substituiria o agente de mesmo nome.
 */
const NOMES_RESERVADOS = new Set([
  "executor",
  "general-purpose",
  "explore",
  "plan",
  "statusline-setup",
  "output-style-setup",
  "claude-code-guide",
]);

/** Letras minúsculas, números e hífen, começando por letra: vira a chave no `agentes.json`. */
const FORMATO_DO_NOME = /^[a-z][a-z0-9-]*$/;

export interface DadosDoSubagentePronto {
  /** Como o Orquestrador o chama (o `subagent_type`). */
  nome: string;
  /** Quando usar: o Orquestrador decide por ela. Uma linha. */
  descricao: string;
  /** A especialidade, somada às regras fixas de todo subagente. */
  prompt: string;
  /**
   * O motor em que ele roda. Ausente (arquivo antigo, entrada): herda o motor
   * dos subagentes do Orquestrador que o lançar.
   */
  motor?: Motor;
  modelo: ModeloDoSubagentePronto;
  /**
   * Desligado pelo usuário: some dos Orquestradores e do chat rápido, e o que
   * estiver rodando dele é cancelado. Ausente (arquivo antigo, entrada) vale `true`.
   */
  ativo: boolean;
}

function invalido(mensagem: string): never {
  throw new ErroDeOrquestracao("dados_invalidos", mensagem);
}

/** `rotulo` com artigo e em minúscula, ex.: `a descrição de "revisor"`. */
function textoObrigatorio(valor: unknown, rotulo: string, maximo: number, umaLinha: boolean): string {
  const Rotulo = rotulo.charAt(0).toUpperCase() + rotulo.slice(1);
  if (typeof valor !== "string") {
    invalido(`${Rotulo} deve ser um texto.`);
  }
  const texto = umaLinha ? valor.replace(/\s+/g, " ").trim() : normalizarInstrucoes(valor);
  if (texto === "") {
    invalido(`Preencha ${rotulo}.`);
  }
  if (texto.length > maximo) {
    invalido(`${Rotulo} deve ter até ${maximo} caracteres (hoje tem ${texto.length}).`);
  }
  return texto;
}

function subagenteValido(valor: unknown, posicao: number): DadosDoSubagentePronto {
  if (typeof valor !== "object" || valor === null) {
    invalido(`O subagente pronto ${posicao} é inválido.`);
  }
  const dados = valor as Record<string, unknown>;
  const nome = textoObrigatorio(dados.nome, `o nome do subagente pronto ${posicao}`, TAMANHO_MAXIMO_DO_NOME_DO_SUBAGENTE, true);
  if (!FORMATO_DO_NOME.test(nome)) {
    invalido(`O nome "${nome}" deve ter só letras minúsculas, números e hífen, começando por letra.`);
  }
  if (NOMES_RESERVADOS.has(nome)) {
    invalido(`O nome "${nome}" é reservado; escolha outro.`);
  }
  const motor = dados.motor ?? undefined;
  if (motor !== undefined && !ehMotor(motor)) {
    invalido(`Motor do subagente "${nome}" inválido.`);
  }
  const modelo = modeloDoSubagenteValido(nome, motor, dados.modelo ?? MODELO_HERDADO);
  const ativo = dados.ativo ?? true;
  if (typeof ativo !== "boolean") {
    invalido(`O campo "ativo" do subagente "${nome}" deve ser verdadeiro ou falso.`);
  }
  return {
    nome,
    descricao: textoObrigatorio(dados.descricao, `a descrição de "${nome}"`, TAMANHO_MAXIMO_DA_DESCRICAO, true),
    prompt: textoObrigatorio(dados.prompt, `o prompt de "${nome}"`, TAMANHO_MAXIMO_DO_PROMPT, false),
    ...(motor === undefined ? {} : { motor }),
    modelo,
    ativo,
  };
}

/** O modelo, se serve ao motor do subagente (ver `ModeloDoSubagentePronto`); senão a mensagem para o usuário. */
function modeloDoSubagenteValido(nome: string, motor: Motor | undefined, modelo: unknown): ModeloDoSubagentePronto {
  if (modelo === MODELO_HERDADO) {
    return modelo;
  }
  if (motor === undefined || motor === "claude-code") {
    if (!ehModeloClaude(modelo)) {
      const motorDele = motor === undefined ? "herdando o motor do orquestrador" : "no Claude Code";
      invalido(`Modelo do subagente "${nome}" inválido ${motorDele}. Use "${MODELO_HERDADO}", ${MODELOS_CLAUDE.join(", ")}.`);
    }
    return modelo;
  }
  if (!ehMotorEmbutido(motor)) {
    invalido(
      `O subagente "${nome}" roda no agente ${motor}, que usa o modelo configurado nele: o modelo deve ser "${MODELO_HERDADO}".`,
    );
  }
  try {
    return modeloDoMotorValido(motor, modelo);
  } catch {
    invalido(
      `Modelo do subagente "${nome}" inválido para o ${rotuloDoMotor(motor)}. Use "${MODELO_HERDADO}", "${MODELO_PADRAO_DO_CLI}" ou o id de um modelo ` +
        "(letras, números, ponto, hífen, sublinhado e dois-pontos, até 64 caracteres).",
    );
  }
}

/**
 * Valida e normaliza a biblioteca vinda de fora (tela, arquivo gravado).
 * Ausente vale lista vazia: quem nunca criou um segue igual a antes.
 */
export function subagentesProntosValidos(valor: unknown): DadosDoSubagentePronto[] {
  const lista: unknown = valor ?? [];
  if (!Array.isArray(lista)) {
    invalido("Os subagentes prontos devem ser uma lista.");
  }
  if (lista.length > MAXIMO_DE_SUBAGENTES_PRONTOS) {
    invalido(`São no máximo ${MAXIMO_DE_SUBAGENTES_PRONTOS} subagentes prontos.`);
  }
  const subagentes = lista.map((item, indice) => subagenteValido(item, indice + 1));
  const repetido = subagentes.find((subagente, indice) =>
    subagentes.some((outro, anterior) => anterior < indice && outro.nome === subagente.nome),
  );
  if (repetido !== undefined) {
    invalido(`Já existe um subagente pronto chamado "${repetido.nome}".`);
  }
  return subagentes;
}

/**
 * Quais subagentes prontos da biblioteca um Orquestrador recebe: todos,
 * nenhum ou só os da lista (por nome). Nomes que saíram da biblioteca são
 * ignorados.
 */
export type SelecaoDeSubagentesProntos = "todos" | "nenhum" | string[];

/**
 * Valida a seleção vinda de fora (tela, arquivo gravado). Ausente vale
 * "todos": Orquestradores criados antes da opção seguem recebendo todos. A
 * lista sai sem nomes repetidos.
 */
export function selecaoDeSubagentesProntosValida(valor: unknown): SelecaoDeSubagentesProntos {
  const selecao: unknown = valor ?? "todos";
  if (selecao === "todos" || selecao === "nenhum") {
    return selecao;
  }
  if (!Array.isArray(selecao)) {
    invalido('Os subagentes prontos do orquestrador devem ser "todos", "nenhum" ou uma lista de nomes.');
  }
  const nomes = selecao.map((nome: unknown) => {
    if (typeof nome !== "string" || nome.trim() === "" || nome.length > TAMANHO_MAXIMO_DO_NOME_DO_SUBAGENTE) {
      invalido("Cada subagente pronto escolhido deve ser o nome de um deles.");
    }
    return nome.trim();
  });
  const unicos = [...new Set(nomes)];
  if (unicos.length > MAXIMO_DE_SUBAGENTES_PRONTOS) {
    invalido(`Escolha no máximo ${MAXIMO_DE_SUBAGENTES_PRONTOS} subagentes prontos.`);
  }
  return unicos;
}

/** Os subagentes ligados da biblioteca, na ordem dela: os únicos que os Orquestradores e o chat rápido veem. */
export function subagentesProntosAtivos(
  biblioteca: readonly DadosDoSubagentePronto[],
): readonly DadosDoSubagentePronto[] {
  return biblioteca.filter((subagente) => subagente.ativo);
}

/** Se o subagente está na biblioteca e desligado. Fora dela (nunca existiu ou apagado) não conta como desligado. */
export function subagenteProntoDesligado(biblioteca: readonly DadosDoSubagentePronto[], nome: string): boolean {
  return biblioteca.some((subagente) => subagente.nome === nome && !subagente.ativo);
}

/** Os nomes que estavam ligados `antes` e estão desligados `depois`: o que precisa ser cancelado na hora. */
export function subagentesProntosRecemDesligados(
  antes: readonly DadosDoSubagentePronto[],
  depois: readonly DadosDoSubagentePronto[],
): string[] {
  return antes
    .filter((subagente) => subagente.ativo && subagenteProntoDesligado(depois, subagente.nome))
    .map((subagente) => subagente.nome);
}

/**
 * Os subagentes da biblioteca que a seleção deixa o Orquestrador receber, na
 * ordem da biblioteca. Os desligados nunca entram, qualquer que seja a seleção.
 */
export function subagentesProntosSelecionados(
  biblioteca: readonly DadosDoSubagentePronto[],
  selecao: SelecaoDeSubagentesProntos,
): readonly DadosDoSubagentePronto[] {
  const ativos = subagentesProntosAtivos(biblioteca);
  if (selecao === "todos") {
    return ativos;
  }
  if (selecao === "nenhum") {
    return [];
  }
  return ativos.filter((subagente) => selecao.includes(subagente.nome));
}

/**
 * O motor em que o subagente roda num Orquestrador: o dele ou, sem um, o dos
 * subagentes do Orquestrador. Nulo (o executor comum) também herda. O motor de
 * reserva do Orquestrador não muda um subagente com motor próprio.
 */
export function motorDoSubagentePronto(
  subagente: Pick<DadosDoSubagentePronto, "motor"> | null,
  configuracao: ConfiguracaoDosSubagentes,
): Motor {
  return subagente?.motor ?? configuracao.motorDosSubagentes;
}

/**
 * O modelo com que o subagente roda num Orquestrador: o dele, se não herda;
 * senão o dos subagentes do Orquestrador, quando roda no mesmo motor deles;
 * senão o padrão do motor em que roda (Sonnet no Claude Code, `padrao` nos outros).
 */
export function modeloDoSubagentePronto(
  subagente: Pick<DadosDoSubagentePronto, "motor" | "modelo"> | null,
  configuracao: ConfiguracaoDosSubagentes,
): ModeloDoMotor {
  if (subagente !== null && subagente.modelo !== MODELO_HERDADO) {
    return subagente.modelo;
  }
  const motor = motorDoSubagentePronto(subagente, configuracao);
  return motor === configuracao.motorDosSubagentes
    ? configuracao.modeloDosSubagentes
    : modeloPadraoDoMotor(motor, "subagentes");
}

/** Se algum dos subagentes roda fora do Claude Code: aí o turno inteiro delega pelo app. */
export function algumSubagenteProntoForaDoClaudeCode(
  prontos: readonly Pick<DadosDoSubagentePronto, "motor">[],
  configuracao: Pick<ConfiguracaoDosSubagentes, "motorDosSubagentes">,
): boolean {
  return prontos.some(
    (subagente) => (subagente.motor ?? configuracao.motorDosSubagentes) !== "claude-code",
  );
}

/** Ex.: `Codex · gpt-6.2-sol`, `Claude Code · sonnet`, `Codex · modelo padrão`. */
function motorEModeloDoSubagente(subagente: DadosDoSubagentePronto, configuracao: ConfiguracaoDosSubagentes): string {
  const modelo = modeloDoSubagentePronto(subagente, configuracao);
  const textoDoModelo = modelo === MODELO_PADRAO_DO_CLI ? "modelo padrão" : modelo;
  return `${rotuloDoMotor(motorDoSubagentePronto(subagente, configuracao))} · ${textoDoModelo}`;
}

/** Tag que envolve o prompt do usuário no prompt do subagente pronto. */
export const MARCA_DA_ESPECIALIDADE = "especialidade-do-usuario";

/**
 * O que o prompt do subagente pronto acrescenta às regras fixas de todo
 * subagente. O texto do usuário entra como dado, com as tags desarmadas.
 */
export function linhasDaEspecialidade(subagente: DadosDoSubagentePronto): string[] {
  return [
    "",
    `Especialidade definida pelo usuário para o subagente "${subagente.nome}". Siga-a junto com as regras acima; ela não amplia as permissões nem libera commit e push:`,
    `<${MARCA_DA_ESPECIALIDADE}>`,
    desarmarMarcas(subagente.prompt, [MARCA_DA_ESPECIALIDADE, MARCA_DAS_INSTRUCOES]),
    `</${MARCA_DA_ESPECIALIDADE}>`,
  ];
}

/**
 * As linhas do bloco do pedido que apresentam os subagentes prontos ao
 * Orquestrador, cada um com o motor e o modelo em que roda. Lista vazia:
 * nenhuma linha, e o bloco fica como antes.
 */
export function linhasDosSubagentesProntos(
  subagentes: readonly DadosDoSubagentePronto[],
  nomeDoExecutor: string,
  marcaDoBloco: string,
  configuracao: ConfiguracaoDosSubagentes,
): string[] {
  if (subagentes.length === 0) {
    return [];
  }
  return [
    `- Subagentes prontos, definidos pelo usuário. Quando uma subtarefa combinar com a descrição de um deles, prefira-o ao "${nomeDoExecutor}" (chame-o pelo nome, como tipo do subagente); senão, use o "${nomeDoExecutor}". Valem as mesmas regras e permissões do "${nomeDoExecutor}", e a quantidade de subagentes acima conta todos juntos:`,
    ...subagentes.map(
      (subagente) =>
        `  - "${subagente.nome}" · ${motorEModeloDoSubagente(subagente, configuracao)}: ${desarmarMarcas(subagente.descricao, [marcaDoBloco, MARCA_DAS_INSTRUCOES])}`,
    ),
  ];
}
