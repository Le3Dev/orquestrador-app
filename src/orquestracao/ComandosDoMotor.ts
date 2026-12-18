import { ModoDoTurno } from "./ModoDoTurno";
import { Motor } from "./Motor";
import { NivelDePermissao } from "./NivelDePermissao";

/**
 * Comandos de barra no prompt do Orquestrador ("/compact", "/btw", skills):
 * o catálogo de cada motor e a classificação do texto digitado. Lógica pura;
 * quem lê o disco, o `init` do Claude Code e o `skills/list` do Codex é a
 * infraestrutura (`CatalogoDeComandosDoMotor`).
 *
 * Só o Claude Code e o Codex têm comandos neste lote; nos outros motores a
 * lista volta vazia, com o motivo.
 */

/** De onde vem o comando, para a tela agrupar. */
export type GrupoDoComando = "app" | "motor" | "skill" | "personalizado" | "plugin";

/**
 * Como o comando roda: `app` é do próprio app (a tela trata, sem turno);
 * `turno` vai cru ao motor num turno; `protocolo` vira uma chamada do
 * protocolo do motor (Codex), também num turno; `btw` é a pergunta de lado.
 */
export type AcaoDoComando = "app" | "turno" | "protocolo" | "btw";

export interface ComandoDoPrompt {
  /** Sem a barra. */
  nome: string;
  descricao: string;
  grupo: GrupoDoComando;
  acao: AcaoDoComando;
  disponivel: boolean;
  /** Por que não está disponível, curto e em pt-BR. Só quando `disponivel` é falso. */
  motivo?: string;
  /** O nome do argumento, em texto puro (sem colchetes nem "<>"): a tela desenha `<x>` ou `[x]`. */
  dicaDeArgumento?: string;
  /** O comando não roda sem argumento; ausente, o argumento é opcional. */
  argumentoObrigatorio?: boolean;
}

export interface ListaDeComandos {
  motor: Motor;
  comandos: ComandoDoPrompt[];
  /** Por que a lista veio vazia (motor sem comandos de barra). */
  motivo?: string;
}

/** O comando que um turno executa, guardado no pedido ao motor. */
export interface ComandoDoTurno {
  nome: string;
  /** O que veio depois do nome, aparado; vazio sem argumento. */
  argumento: string;
  acao: Extract<AcaoDoComando, "turno" | "protocolo">;
  grupo: GrupoDoComando;
}

/** Os motores que têm comandos de barra neste lote. */
export const MOTORES_COM_COMANDOS: readonly Motor[] = ["claude-code", "codex"];

export const MOTIVO_SEM_COMANDOS = "Os comandos de barra ainda não chegam a este motor.";
export const MOTIVO_SKILL_NO_PLANEJAMENTO = "Skills não rodam no planejamento";
export const MOTIVO_SKILL_SEM_EDICAO = "Skills precisam do nível com edição";
export const MOTIVO_GRAVA_ARQUIVOS = "Grava arquivos: precisa de edição e fora do planejamento";
export const MOTIVO_SO_NO_TERMINAL = "Só no terminal do Claude Code";
export const MOTIVO_NAO_EXISTE_NO_CODEX = "Não existe no Codex";

/** Os comandos do app: a tela os trata (limpar a conversa, trocar modelo, esforço, planejar). */
export const COMANDOS_DO_APP: readonly ComandoDoPrompt[] = [
  { nome: "clear", descricao: "Começa uma conversa nova (arquiva a atual)", grupo: "app", acao: "app", disponivel: true },
  { nome: "model", descricao: "Troca o modelo do Orquestrador", grupo: "app", acao: "app", disponivel: true, dicaDeArgumento: "modelo" },
  { nome: "effort", descricao: "Troca o esforço de raciocínio", grupo: "app", acao: "app", disponivel: true, dicaDeArgumento: "esforço" },
  { nome: "plan", descricao: "Manda o próximo pedido em modo de planejamento", grupo: "app", acao: "app", disponivel: true, dicaDeArgumento: "pedido" },
];

export const COMANDO_BTW: ComandoDoPrompt = {
  nome: "btw",
  descricao: "Pergunta de lado, sem entrar na conversa (só leitura)",
  grupo: "app",
  acao: "btw",
  disponivel: true,
  dicaDeArgumento: "pergunta",
  argumentoObrigatorio: true,
};

interface ComandoEmbutido {
  descricao: string;
  dicaDeArgumento?: string;
  /** Grava arquivos: só com edição e fora do planejamento. */
  gravaArquivos?: true;
}

/**
 * Embutidos do Claude Code que funcionam no `claude -p` (testados no 2.1.322):
 * vão crus ao motor num turno. `cost` é o apelido antigo de `usage`.
 */
export const EMBUTIDOS_DO_CLAUDE: Readonly<Record<string, ComandoEmbutido>> = {
  compact: { descricao: "Resume o histórico da conversa para liberar contexto", dicaDeArgumento: "instruções de foco" },
  context: { descricao: "Mostra quanto do contexto a conversa está usando" },
  usage: { descricao: "Mostra o uso do plano e os limites" },
  cost: { descricao: "Mostra o custo e o uso da sessão" },
  init: { descricao: "Cria um CLAUDE.md com o resumo do projeto", gravaArquivos: true },
  "security-review": { descricao: "Revisa a segurança das alterações pendentes" },
};

/**
 * Embutidos do Claude Code que nunca rodam pelo app: alteram a configuração
 * global do usuário, mexem no login, só existem no terminal interativo ou
 * conflitam com o que o app já faz.
 */
export const BLOQUEADOS_DO_CLAUDE: Readonly<Record<string, { descricao: string; motivo: string }>> = {
  config: { descricao: "Configurações do Claude Code", motivo: "Altera a configuração global do Claude Code" },
  login: { descricao: "Entra numa conta", motivo: "O login é feito no terminal" },
  logout: { descricao: "Sai da conta", motivo: "O login é feito no terminal" },
  permissions: { descricao: "Regras de permissão", motivo: "As permissões são as do app" },
  theme: { descricao: "Tema do terminal", motivo: MOTIVO_SO_NO_TERMINAL },
  resume: { descricao: "Retoma outra conversa", motivo: "O app já retoma a conversa" },
  exit: { descricao: "Sai do Claude Code", motivo: MOTIVO_SO_NO_TERMINAL },
  quit: { descricao: "Sai do Claude Code", motivo: MOTIVO_SO_NO_TERMINAL },
};

/** Os comandos que o app monta para o Codex, traduzidos para o protocolo dele (`app-server`). */
export const COMANDOS_DO_CODEX: readonly ComandoDoPrompt[] = [
  { nome: "new", descricao: "Começa uma conversa nova (como /clear)", grupo: "app", acao: "app", disponivel: true },
  { nome: "compact", descricao: "Resume o histórico da conversa para liberar contexto", grupo: "motor", acao: "protocolo", disponivel: true },
  {
    nome: "review",
    descricao: "Revisa as alterações não commitadas (ou com as instruções dadas)",
    grupo: "motor",
    acao: "protocolo",
    disponivel: true,
    dicaDeArgumento: "instruções",
  },
  {
    nome: "goal",
    descricao: "Define o objetivo da conversa e trabalha nele (sem texto, mostra o atual)",
    grupo: "motor",
    acao: "protocolo",
    disponivel: true,
    dicaDeArgumento: "objetivo",
  },
];

/** Uma skill (ou comando personalizado) que o motor conhece, como a infraestrutura a leu. */
export interface ComandoDescoberto {
  nome: string;
  descricao: string;
  tipo: "skill" | "comando";
}

/** O que o `init` do Claude Code anunciou (`system/init`): os nomes, sem barra. */
export interface ComandosDoInit {
  slashCommands: readonly string[];
  skills: readonly string[];
  /** Os que só existem no terminal interativo (`terminal_slash_commands`). */
  terminal: readonly string[];
}

export interface EntradaDaListaDoClaude {
  /** Ausente antes do primeiro turno: a lista sai só dos embutidos e do disco. */
  init: ComandosDoInit | null;
  /** Skills e comandos personalizados lidos do disco (projeto, usuário e plugins), com descrição. */
  descobertos: readonly ComandoDescoberto[];
  modo: ModoDoTurno;
  nivelDePermissao: NivelDePermissao;
}

function grupoPeloNome(nome: string, tipo: "skill" | "comando"): GrupoDoComando {
  if (nome.includes(":")) {
    return "plugin";
  }
  return tipo === "skill" ? "skill" : "personalizado";
}

function comMotivo(comando: ComandoDoPrompt, motivo: string | null): ComandoDoPrompt {
  return motivo === null ? comando : { ...comando, disponivel: false, motivo };
}

/**
 * Skills, comandos personalizados (`.claude/commands`) e de plugin (`plugin:nome`): só nos níveis com edição e fora
 * do planejamento (como a ferramenta `Skill` nos turnos normais), porque o
 * `allowed-tools` do frontmatter libera ferramentas por conta própria.
 */
export function motivoDaSkillIndisponivel(modo: ModoDoTurno, nivel: NivelDePermissao): string | null {
  if (modo === "planejamento") {
    return MOTIVO_SKILL_NO_PLANEJAMENTO;
  }
  return nivel === "leitura" ? MOTIVO_SKILL_SEM_EDICAO : null;
}

/**
 * A lista do Claude Code: os do app, o `/btw`, os embutidos (liberados e
 * bloqueados) e o que o motor conhece (o `init` do último turno, ou o disco
 * antes dele). Embutidos do `init` que o app não conhece ficam de fora (não
 * se sabe se rodam no `-p`); os de terminal entram bloqueados.
 */
export function listaDoClaude(entrada: EntradaDaListaDoClaude): ComandoDoPrompt[] {
  const { init, descobertos, modo, nivelDePermissao } = entrada;
  const lista = new Map<string, ComandoDoPrompt>();
  const incluir = (comando: ComandoDoPrompt): void => {
    if (!lista.has(comando.nome)) {
      lista.set(comando.nome, comando);
    }
  };
  for (const comando of COMANDOS_DO_APP) {
    incluir(comando);
  }
  incluir(COMANDO_BTW);
  const gravacaoBloqueada = modo === "planejamento" || nivelDePermissao === "leitura";
  for (const [nome, embutido] of Object.entries(EMBUTIDOS_DO_CLAUDE)) {
    incluir(
      comMotivo(
        {
          nome,
          descricao: embutido.descricao,
          grupo: "motor",
          acao: "turno",
          disponivel: true,
          ...(embutido.dicaDeArgumento === undefined ? {} : { dicaDeArgumento: embutido.dicaDeArgumento }),
        },
        embutido.gravaArquivos === true && gravacaoBloqueada ? MOTIVO_GRAVA_ARQUIVOS : null,
      ),
    );
  }
  for (const [nome, bloqueado] of Object.entries(BLOQUEADOS_DO_CLAUDE)) {
    incluir({ nome, descricao: bloqueado.descricao, grupo: "motor", acao: "turno", disponivel: false, motivo: bloqueado.motivo });
  }
  for (const nome of init?.terminal ?? []) {
    incluir({ nome, descricao: "Comando do terminal do Claude Code", grupo: "motor", acao: "turno", disponivel: false, motivo: MOTIVO_SO_NO_TERMINAL });
  }

  const motivoDaSkill = motivoDaSkillIndisponivel(modo, nivelDePermissao);
  // O primeiro de cada nome vale (o do projeto vence o do usuário).
  const porNome = new Map<string, ComandoDescoberto>();
  for (const descoberto of descobertos) {
    if (!porNome.has(descoberto.nome)) {
      porNome.set(descoberto.nome, descoberto);
    }
  }
  const doMotor: ComandoDescoberto[] =
    init === null
      ? [...descobertos]
      : init.slashCommands.flatMap((nome): ComandoDescoberto[] => {
          const lido = porNome.get(nome);
          if (init.skills.includes(nome)) {
            return [{ nome, descricao: lido?.descricao ?? "", tipo: "skill" }];
          }
          // Comando personalizado (do disco) ou de plugin (`plugin:comando`); um embutido desconhecido fica de fora.
          if (lido !== undefined || nome.includes(":")) {
            return [{ nome, descricao: lido?.descricao ?? "", tipo: "comando" }];
          }
          return [];
        });
  for (const descoberto of doMotor) {
    if (descoberto.nome.startsWith("_")) {
      continue;
    }
    incluir(
      comMotivo(
        {
          nome: descoberto.nome,
          descricao: descoberto.descricao,
          grupo: grupoPeloNome(descoberto.nome, descoberto.tipo),
          acao: "turno",
          disponivel: true,
        },
        // Skills, personalizados e de plugin seguem a mesma regra: o `allowed-tools`
        // do frontmatter de um comando personalizado também grava fora da regra da pasta.
        motivoDaSkill,
      ),
    );
  }
  return [...lista.values()];
}

/**
 * Embutidos do Claude Code mais usados que o Codex não tem: aparecem na lista
 * do Codex indisponíveis, para a pessoa entender por que não rodam.
 */
export const EMBUTIDOS_DO_CLAUDE_AUSENTES_NO_CODEX: readonly string[] = ["context", "usage", "cost"];

/**
 * A lista do Codex: os do app, o `/btw`, os traduzidos para o protocolo, as
 * skills do `skills/list` e, por último, os embutidos do Claude que ele não tem.
 */
export function listaDoCodex(skills: readonly ComandoDescoberto[]): ComandoDoPrompt[] {
  const lista = new Map<string, ComandoDoPrompt>();
  for (const comando of [...COMANDOS_DO_APP, COMANDO_BTW, ...COMANDOS_DO_CODEX]) {
    lista.set(comando.nome, comando);
  }
  for (const skill of skills) {
    if (!lista.has(skill.nome)) {
      lista.set(skill.nome, {
        nome: skill.nome,
        descricao: skill.descricao,
        grupo: grupoPeloNome(skill.nome, "skill"),
        acao: "turno",
        disponivel: true,
      });
    }
  }
  // Uma skill do Codex com o mesmo nome vence: ela existe e roda.
  for (const nome of EMBUTIDOS_DO_CLAUDE_AUSENTES_NO_CODEX) {
    if (!lista.has(nome)) {
      lista.set(nome, {
        nome,
        descricao: EMBUTIDOS_DO_CLAUDE[nome]?.descricao ?? "",
        grupo: "motor",
        acao: "turno",
        disponivel: false,
        motivo: MOTIVO_NAO_EXISTE_NO_CODEX,
      });
    }
  }
  return [...lista.values()];
}

/** O texto digitado, depois de classificado contra a lista do motor. */
export type ClassificacaoDoTexto =
  /** Não é comando (não começa com "/" seguido de um nome): vai como mensagem normal. */
  | { tipo: "texto" }
  | { tipo: "app" | "btw"; nome: string; argumento: string }
  | { tipo: "turno" | "protocolo"; comando: ComandoDoTurno }
  | { tipo: "bloqueado"; nome: string; argumento: string; motivo: string }
  /** Comando com argumento obrigatório, digitado sem ele. */
  | { tipo: "sem_argumento"; nome: string; motivo: string }
  | { tipo: "desconhecido"; nome: string; motivo: string };

const FORMATO_DO_COMANDO = /^\/([A-Za-z0-9][\w.:-]*)(?:\s+([\s\S]*))?$/;

/** Separa "/nome argumento"; nulo quando o texto não é um comando. Espaço antes da barra: não é comando. */
export function lerComando(texto: string): { nome: string; argumento: string } | null {
  const casou = FORMATO_DO_COMANDO.exec(texto.trimEnd());
  if (casou === null) {
    return null;
  }
  return { nome: casou[1] ?? "", argumento: (casou[2] ?? "").trim() };
}

/**
 * Classifica o texto digitado no prompt contra a lista do motor (`comandos`,
 * já com a disponibilidade do modo e do nível). `motor` só serve para dizer
 * por que um comando do outro motor não existe neste.
 */
export function classificarTexto(texto: string, comandos: readonly ComandoDoPrompt[], motor: Motor): ClassificacaoDoTexto {
  const lido = lerComando(texto);
  if (lido === null) {
    return { tipo: "texto" };
  }
  const { nome, argumento } = lido;
  const comando = comandos.find((candidato) => candidato.nome === nome);
  if (comando === undefined) {
    if (motor === "codex" && (nome in EMBUTIDOS_DO_CLAUDE || nome in BLOQUEADOS_DO_CLAUDE)) {
      return { tipo: "bloqueado", nome, argumento, motivo: MOTIVO_NAO_EXISTE_NO_CODEX };
    }
    return {
      tipo: "desconhecido",
      nome,
      motivo: MOTORES_COM_COMANDOS.includes(motor) ? `O comando /${nome} não existe neste motor.` : MOTIVO_SEM_COMANDOS,
    };
  }
  if (!comando.disponivel) {
    return { tipo: "bloqueado", nome, argumento, motivo: comando.motivo ?? "Indisponível agora" };
  }
  if (comando.argumentoObrigatorio === true && argumento === "") {
    return { tipo: "sem_argumento", nome, motivo: `O /${nome} precisa de um argumento (${comando.dicaDeArgumento ?? "texto"}).` };
  }
  if (comando.acao === "app" || comando.acao === "btw") {
    return { tipo: comando.acao, nome, argumento };
  }
  return { tipo: comando.acao, comando: { nome, argumento, acao: comando.acao, grupo: comando.grupo } };
}

/**
 * Os comandos que nunca vão crus ao Claude Code no chat rápido: os
 * bloqueados, os que são do app no Orquestrador (`/clear` cru trocaria a
 * sessão por baixo do app; `/model X` e `/effort X` gravariam a configuração
 * do usuário) e o `/btw`, que o `-p` não tem. Sem as alterações autorizadas
 * (o equivalente ao nível de leitura), só os embutidos que não gravam
 * arquivos vão crus: skills, personalizados e de plugin liberam ferramentas
 * pelo `allowed-tools`, e o `/init` grava o CLAUDE.md.
 */
export function comandoBloqueadoNoChatDoClaude(texto: string, alteracoesAutorizadas: boolean): boolean {
  const lido = lerComando(texto);
  if (lido === null) {
    return false;
  }
  if (lido.nome in BLOQUEADOS_DO_CLAUDE || lido.nome === "clear" || lido.nome === "btw") {
    return true;
  }
  if (lido.nome === "model" || lido.nome === "effort") {
    // Sem argumento, só mostra o valor atual.
    return lido.argumento !== "";
  }
  if (alteracoesAutorizadas) {
    return false;
  }
  const embutido = Object.hasOwn(EMBUTIDOS_DO_CLAUDE, lido.nome) ? EMBUTIDOS_DO_CLAUDE[lido.nome] : undefined;
  return embutido === undefined || embutido.gravaArquivos === true;
}

/**
 * O texto do chat rápido como vai ao Claude Code: um comando bloqueado vira
 * texto comum com um espaço na frente (o Claude Code só trata como comando a
 * mensagem que começa com "/"; testado no 2.1.322). O resto, como veio.
 */
export function textoSeguroParaOChatDoClaude(texto: string, alteracoesAutorizadas: boolean): string {
  return comandoBloqueadoNoChatDoClaude(texto, alteracoesAutorizadas) ? ` ${texto}` : texto;
}
