/**
 * Contrato da API (`/api`), espelhando o que o servidor devolve. Mantenha em
 * sincronia com `src/orquestracao/EventoDeOrquestracao.ts` e com os
 * apresentadores de `src/controllers/orquestradoresRoutes.ts`.
 */
import type { AcaoDePausaDoOrquestrador } from "./acaoDePausa";

export type ModeloClaude = "fable" | "opus" | "sonnet" | "haiku";

/**
 * Quem executa um papel da orquestração: cada motor é um CLI com o próprio login e a própria sessão. Os embutidos
 * são "claude-code", "codex", "copilot" e "antigravity"; um agente ACP cadastrado pelo usuário vira um motor com o id dele.
 */
export type Motor = string;

/** Um motor que vem com o app ou um agente que o usuário cadastrou (qualquer CLI que fale ACP). */
export type TipoDeMotor = "embutido" | "acp";

/**
 * O modelo de um papel, válido para o motor dele: no `claude-code`, um `ModeloClaude`; nos outros motores,
 * "padrao" (o modelo que o próprio CLI já usa) ou o id de um modelo (`/^[A-Za-z0-9._:-]{1,64}$/`).
 */
export type ModeloDoMotor = string;

/** Por que o app passou o pedido para outro motor: só o que a reserva resolve, sem esperar. */
export type CausaDaTrocaDeMotor = "limite_de_uso" | "sobrecarga";

/** As duas contas do Claude Code (assinaturas): a principal e a secundária. */
export type ContaDoClaude = "principal" | "secundaria";

/** As causas de falha que mudam a tela: "login_expirado" (a sessão da conta expirou ou foi revogada). */
export type CausaDaFalhaNaTela = "login_expirado";

/** Por que o pedido passou de uma conta do Claude para a outra. */
export type CausaDaTrocaDeConta = "limite_de_uso" | "principal_liberada";

/** Uma conta como `GET /api/contas-do-claude` a descreve. */
export interface SituacaoDaContaDoClaude {
  id: ContaDoClaude;
  /** "Principal" ou "Secundária". */
  rotulo: string;
  /** Há um login de assinatura (claude.ai) nesta conta. */
  conectada: boolean;
  email: string | null;
  /** O plano da assinatura ("max", "pro", "team"...). */
  plano: string | null;
  /** ISO: até quando o limite de uso a deixa esgotada; nulo se está livre (ou o horário é desconhecido). */
  esgotadaAte: string | null;
}

/** `GET /api/contas-do-claude`: sempre as duas contas, a principal primeiro. */
export interface ListagemDeContasDoClaude {
  contas: SituacaoDaContaDoClaude[];
}

/**
 * Um motor como `GET /api/motores` (e `POST /api/motores/:motor/testar`) o descreve: quem é, se o CLI está
 * instalado, a versão, se há login e o que fazer quando não está pronto.
 */
export interface SituacaoDoMotor {
  motor: Motor;
  /** Ex.: "Antigravity CLI"; num agente cadastrado, o nome dele. */
  rotulo: string;
  /** Ex.: "Antigravity", para as frases curtas ("limite do Antigravity atingido"); num agente cadastrado, o nome dele. */
  nomeCurto: string;
  tipo: TipoDeMotor;
  instalado: boolean;
  versao: string | null;
  caminho: string | null;
  /** Nulo quando não deu para saber. */
  logado: boolean | null;
  /** O motivo, quando não está pronto (ex.: "Codex não encontrado no PATH."). */
  mensagem: string | null;
  /** O que rodar num terminal para entrar ("codex login"); nulo quando o motor não tem login pelo terminal. */
  comandoDeLogin: string | null;
  /** Só o Claude Code fala os modelos do Claude (fable, opus, sonnet, haiku); os outros, "padrao" ou um id. */
  aceitaModelosClaude: boolean;
}

/** Um agente ACP cadastrado pelo usuário (`GET /api/agentes`): vira um motor como os outros. */
export interface AgenteAcp {
  id: string;
  nome: string;
  comando: string;
  argumentos: string[];
  comoInstalar: string | null;
  comoEntrar: string | null;
  /** A chave do modelo pronto de que ele saiu; nulo num comando livre. */
  modeloPronto: string | null;
}

/** Um agente conhecido, pronto para cadastrar com um clique (Qwen Code, OpenCode, Goose…). */
export interface ModeloProntoDeAgente {
  chave: string;
  nome: string;
  comando: string;
  argumentos: string[];
  comoInstalar: string;
  comoEntrar: string | null;
  /** A página do agente, para saber mais e instalar. */
  site: string;
}

/** O que `GET /api/agentes` devolve: os cadastrados e os modelos prontos para cadastrar. */
export interface ListagemDeAgentes {
  agentes: AgenteAcp[];
  modelosProntos: ModeloProntoDeAgente[];
}

/** O corpo de `POST /api/agentes` e de `PUT /api/agentes/:id`: o que fica de fora não vale. */
export interface DadosDoAgenteAcp {
  nome: string;
  comando: string;
  argumentos?: string[];
  comoInstalar?: string;
  comoEntrar?: string;
  modeloPronto?: string;
  /** Só no `POST` do Desfazer de uma remoção: o id que o agente tinha, para ele voltar igual. */
  id?: string;
}

export type NivelDePermissao = "leitura" | "edicao" | "edicao_e_comandos";

/**
 * Esforço de raciocínio do modelo. "padrao" não força nada: vale o padrão do modelo no Claude Code.
 * "ultracode" (xhigh com workflows de vários agentes em paralelo) só vale para o orquestrador e o
 * chat: o servidor recusa no esforço dos subagentes.
 */
export type EsforcoDeRaciocinio = "padrao" | "baixo" | "medio" | "alto" | "extra_alto" | "maximo" | "ultracode";

export interface DadosDaQuantidade {
  modo: "fixa" | "automatica";
  limite: number;
}


export interface DadosDaConfiguracao {
  /** O motor de cada papel. Ausentes (servidores e eventos anteriores aos outros motores): valem "claude-code". */
  motorDoOrquestrador?: Motor;
  motorDosSubagentes?: Motor;
  modeloDoOrquestrador: ModeloDoMotor;
  /** "padrao" por padrão. Só o Claude Code o aplica: nos outros motores o valor fica guardado e o CLI usa o dele. */
  esforcoDoOrquestrador: EsforcoDeRaciocinio;
  modeloDosSubagentes: ModeloDoMotor;
  /** "padrao" por padrão. Só o Claude Code o aplica. */
  esforcoDosSubagentes: EsforcoDeRaciocinio;
  /**
   * Os motores a que o app recorre, na ordem, quando o motor do Orquestrador bate no limite de uso ou fica
   * sobrecarregado: sem repetidos e sem o motor do Orquestrador. Ausente: nenhuma reserva.
   */
  ordemDeReserva?: Motor[];
  /**
   * O agente pode usar um navegador próprio (um Chromium por Orquestrador, que aparece como um bloco no
   * canvas), sem pedir aprovação a cada ação. Desligado por padrão; ausente: desligado.
   */
  navegadorDoAgente?: boolean;
  /** O orquestrador vê a tela e usa mouse e teclado (só Windows). Desligado por padrão; ausente: desligado. */
  controleDoComputador?: boolean;
  /**
   * O Claude Code resume o histórico do Orquestrador ao chegar a ~400 mil tokens. Desligado por padrão;
   * ausente: desligado.
   */
  compactarConversasLongas?: boolean;
  /** Predefinição Automático: modelo/esforço por tipo de tarefa e agente explorador (só Claude Code). */
  modelosAutomaticos?: boolean;
  quantidadeDeSubagentes: DadosDaQuantidade;
  nivelDePermissao: NivelDePermissao;
  /** Libera `git commit`/`git push` só quando o usuário pede na mensagem. Desligado por padrão. */
  permitirCommitEPush: boolean;
  /** O orquestrador e os subagentes podem publicar artefatos online no claude.ai. Desligado por padrão. */
  permitirArtefatosOnline: boolean;
  /**
   * Instruções do usuário acrescentadas ao fim do bloco de cada pedido. Vazias
   * por padrão: aí vale o padrão global (`DadosDasPreferencias.instrucoesPadrao`), se houver.
   */
  instrucoesPersonalizadas: string;
  /**
   * Quais subagentes prontos (das preferências) o orquestrador recebe. Ausente
   * (servidores e eventos anteriores à opção) vale "todos".
   */
  subagentesProntos?: SelecaoDeSubagentesProntos;
}

/**
 * Os subagentes prontos que um orquestrador recebe: todos, nenhum ou só os da
 * lista (por nome). Nomes que não existem mais nas preferências são ignorados.
 */
export type SelecaoDeSubagentesProntos = "todos" | "nenhum" | string[];

/** Limite das instruções personalizadas e das padrão, como o servidor confere (já sem espaço sobrando). */
export const TAMANHO_MAXIMO_DAS_INSTRUCOES = 4_000;

/** De onde vêm as instruções personalizadas de um pedido: as do orquestrador ou o padrão global. */
export type OrigemDasInstrucoes = "orquestrador" | "padrao";

/**
 * `herdar` usa o modelo dos subagentes do orquestrador que o lançar (sempre vale). Sem motor próprio ou no Claude
 * Code: herdar/opus/sonnet/haiku; no Codex, Copilot e Antigravity: herdar, "padrao" ou um id bem formado; num agente
 * ACP: só herdar.
 */
export type ModeloDoSubagentePronto = string;

/** Subagente com prompt pronto, que qualquer orquestrador pode decidir usar. */
export interface DadosDoSubagentePronto {
  /** Como o orquestrador o chama: letras minúsculas, números e hífen. */
  nome: string;
  /** Quando usar (uma linha): o orquestrador decide por ela. */
  descricao: string;
  /** A especialidade, somada às regras de todo subagente. */
  prompt: string;
  /** O motor em que ele roda; ausente herda o motor dos subagentes do orquestrador. */
  motor?: Motor;
  modelo: ModeloDoSubagentePronto;
  /**
   * Desligado na biblioteca: some dos orquestradores e do chat rápido, e o
   * servidor cancela o que estiver rodando dele. Ausente vale ligado.
   */
  ativo?: boolean;
}

/** Limites dos subagentes prontos, como o servidor confere. */
export const MAXIMO_DE_SUBAGENTES_PRONTOS = 30;
export const TAMANHO_MAXIMO_DA_DESCRICAO_DO_SUBAGENTE = 300;
export const TAMANHO_MAXIMO_DO_PROMPT_DO_SUBAGENTE = 4_000;

/**
 * Texto de instruções com nome. Aplicar num orquestrador copia o texto para as
 * instruções personalizadas dele: sem vínculo, editar o perfil depois não muda
 * quem já o usou.
 */
export interface PerfilDeInstrucoes {
  nome: string;
  /** Mesmo limite das instruções personalizadas (`TAMANHO_MAXIMO_DAS_INSTRUCOES`). */
  texto: string;
}

/** Limites dos perfis de instruções, como o servidor confere. */
export const MAXIMO_DE_PERFIS_DE_INSTRUCOES = 20;
export const TAMANHO_MAXIMO_DO_NOME_DO_PERFIL = 40;

/** Preferências que valem para todos os orquestradores. */
export interface DadosDasPreferencias {
  /** Instruções para os orquestradores sem instruções próprias. */
  instrucoesPadrao: string;
  subagentesProntos: DadosDoSubagentePronto[];
  /** Falta em servidores anteriores a eles (vale lista vazia). */
  perfisDeInstrucoes?: PerfilDeInstrucoes[];
  /**
   * Retoma o turno sozinho quando o Claude fica em silêncio (travado) ou a API
   * falha (limite de uso, sobrecarga, rede). Ligada por padrão; falta em
   * servidores anteriores a ela (vale `true`).
   */
  autorrecuperacao?: boolean;
  /**
   * O motor dos novos orquestradores; `null` é o Automático (o primeiro motor pronto, na ordem do catálogo). Falta
   * em servidores anteriores a ele (vale `null`). Ver `motorPadrao.ts`.
   */
  motorPadrao?: Motor | null;
  /**
   * Só leitura: o motor inicial do ambiente (escolhido na primeira abertura do app desktop), que vale enquanto
   * `motorPadrao` é `null`. Falta em servidores anteriores a ele (vale `null`).
   */
  motorInicial?: Motor | null;
  /** O Modo do app efetivo ("simples" ou "avancado"); no PATCH, `null` desfaz a escolha. Falta em servidores antigos. */
  modoDoApp?: "simples" | "avancado";
}

/** O que o orquestrador receberia num pedido com uma configuração (`POST /previa-do-prompt`). */
export interface PreviaDoPrompt {
  /** System prompt da conversa (fixo desde o primeiro pedido). */
  instrucoesIniciais: string;
  /** A mensagem de um pedido: bloco da configuração, instruções personalizadas e o pedido. */
  mensagem: string;
  origemDasInstrucoes: OrigemDasInstrucoes | null;
}

/** Campos que faltam nos eventos gravados antes de existirem. */
type CamposPosterioresDaConfiguracao =
  | "permitirCommitEPush"
  | "permitirArtefatosOnline"
  | "esforcoDoOrquestrador"
  | "esforcoDosSubagentes"
  | "instrucoesPersonalizadas";

/**
 * A configuração como os eventos a gravaram: os anteriores à opção de commit e
 * push, à escolha do esforço e às instruções personalizadas não têm esses campos.
 */
export type DadosDaConfiguracaoGravada = Omit<DadosDaConfiguracao, CamposPosterioresDaConfiguracao> &
  Partial<Pick<DadosDaConfiguracao, CamposPosterioresDaConfiguracao>>;

export type TipoDeImagem = "image/png" | "image/jpeg" | "image/gif" | "image/webp";

/** Imagem (vai ao Claude como imagem) ou documento (o servidor extrai o texto ou o cita pelo caminho). */
export type CategoriaDoAnexo = "imagem" | "documento";

export interface DadosDoAnexo {
  id: string;
  nome: string;
  /** O `File.type` do envio: pode ser vazio nos documentos (o servidor decide pela extensão do nome). */
  tipoDeMidia: string;
  tamanhoEmBytes: number;
  arquivo: string;
  /** Falta nos turnos gravados antes dos documentos: vale imagem quando `tipoDeMidia` começa com "image/". */
  categoria?: CategoriaDoAnexo;
}

/** Sinal passageiro de que o Claude segue trabalhando (evento SSE "sinal", fora do histórico). */
export interface SinalDeVida {
  turnoId: string;
  em: string;
  tokensPensando: number;
  /**
   * O que o servidor apurou de um turno calado há 90 s ou mais (chega a cada
   * ~30 s enquanto o silêncio dura). Não é atividade nova: só explica o silêncio.
   * Falta nos sinais comuns e em servidores anteriores ao diagnóstico.
   */
  diagnostico?: DiagnosticoDoSilencio;
}

/**
 * "trabalhando": há trabalho de verdade (ex.: "rodando `npm test` há 6 min");
 * "suspeito": nada indica trabalho (ex.: "sem saída há 3 min, sem CPU").
 */
export interface DiagnosticoDoSilencio {
  situacao: "trabalhando" | "suspeito";
  resumo: string;
  /** O servidor não vê os processos neste sistema (Windows): só avisa, não encerra nem retoma o turno sozinho. */
  semRetomadaAutomatica?: true;
}

/** Por que o turno precisou de recuperação. */
export type CausaDaRecuperacao = "silencio" | "limite_de_uso" | "sobrecarga" | "rede";

/**
 * Etapas da autorrecuperação: "encerrado" (o turno travado foi encerrado),
 * "aguardando" (espera até `retomaEm`), "retomando" (um turno novo vai
 * começar), "cancelada" (o usuário cancelou ou mandou outra mensagem) e
 * "desistiu" (esgotou as tentativas).
 */
export type EtapaDaRecuperacao = "encerrado" | "aguardando" | "retomando" | "cancelada" | "desistiu";

/** O turno novo que retoma sozinho um turno que travou ou falhou. */
/** Quem originou o turno: o usuário (padrão, se ausente) ou a continuação automática após uma decisão dele. */
export type OrigemDoTurno = "usuario" | "continuacao";

export interface DadosDaRetomada {
  deTurnoId: string;
  tentativa: number;
}

export interface LeituraDeMemoria {
  totalBytes: number;
  livreBytes: number;
  servidorBytes: number;
  agentesBytes: number;
  porOrquestrador: Record<string, number>;
  lidaEm: string;
}

export interface SaudeDoServidor {
  ok: boolean;
  iniciadoEm: string;
  memoria: LeituraDeMemoria | null;
}

/** Se um servidor de desenvolvimento local responde agora (`GET /servidores-locais/situacao`). */
export interface SituacaoDoServidorLocal {
  url: string;
  noAr: boolean;
}

/** De onde vem uma skill do Claude Code: a pasta do usuário, a do projeto ou um plugin instalado. */
export type OrigemDaSkill = "usuario" | "projeto" | "plugin";

/** Uma skill cadastrada no Claude Code (`GET /skills`). Só leitura. */
export interface DadosDaSkill {
  nome: string;
  descricao: string;
  origem: OrigemDaSkill;
  /** O nome do plugin dono da skill; nulo fora da origem "plugin". */
  plugin: string | null;
}

export interface ListagemDeSkills {
  skills: DadosDaSkill[];
  /**
   * Com orquestrador: se o nível de permissão dele deixa os agentes usarem skills (só com edição, fora do
   * planejamento). Nulo quando a consulta não foi feita para um orquestrador.
   */
  liberadasNoNivel: boolean | null;
}

/** Onde procurar no catálogo de plugins: o marketplace oficial, o diretório aberto ou os dois. */
export type OrigemDoCatalogo = "oficial" | "aberto" | "todos";

/** Um plugin do catálogo (`GET /plugins/catalogo`), instalado ou não. */
export interface PluginDoCatalogo {
  /** "nome@marketplace": vai codificado na URL das ações. */
  id: string;
  nome: string;
  descricao: string;
  marketplace: string;
  /** Do marketplace oficial da Anthropic. */
  oficial: boolean;
  instalacoes: number | null;
  versao: string | null;
  /** De onde o plugin vem (repositório); nulo quando o catálogo não informa. */
  fonte: string | null;
  instalado: boolean;
  /**
   * Skills avulsas e servidores MCP da conta do usuário com nome parecido com o do plugin (instalar pode
   * duplicar o serviço). Vazio quando não há nada parecido; ausente em resposta de servidor antigo.
   */
  jaTem?: { skills: string[]; servidoresMcp: string[] };
}

/** Uma página do catálogo, com o total da busca e os totais de cada origem. */
export interface ListagemDoCatalogo {
  plugins: PluginDoCatalogo[];
  total: number;
  totais: { oficial: number; aberto: number };
}

/** O que há dentro de um plugin instalado. */
export interface InventarioDoPlugin {
  skills: { nome: string; descricao: string }[];
  subagentes: number;
  servidoresMcp: number;
  hooks: number;
  /** `false` quando alguma leitura falhou ou foi truncada: o resultado não prova a ausência de hooks. */
  verificado: boolean;
  /** O plugin traz uma pasta `bin/`, que entra no PATH do terminal dos agentes. */
  temBin: boolean;
}

/** Um plugin instalado no Claude Code (`GET /plugins/instalados`). */
export interface PluginInstalado {
  id: string;
  nome: string;
  marketplace: string;
  oficial: boolean;
  versao: string | null;
  ligado: boolean;
  instaladoEm: string | null;
  inventario: InventarioDoPlugin;
}

/** O resultado de instalar: com hook, pasta bin ou inventário não verificado, o plugin chega desligado e `precisaConfirmar` pede o ok do usuário. */
export interface ResultadoDaInstalacao {
  plugin: PluginInstalado;
  precisaConfirmar: boolean;
}

/** "pausado" sempre que o Orquestrador tem uma `pausa`. */
export type SituacaoDoOrquestrador = "ocioso" | "trabalhando" | "pausado";
/** "pausado": o turno foi encerrado pela pausa no modo "retomada" (no modo "congelado" ele segue "em_andamento"). */
export type SituacaoDoTurno = "em_andamento" | "concluido" | "cancelado" | "falhou" | "interrompido" | "pausado";

/**
 * Como o Orquestrador volta da pausa. "congelado": o processo ficou parado e
 * continua exatamente de onde estava (Mac). "retomada": não deu para congelar
 * (Windows, app fechado, processo caiu); o Continuar abre um turno novo na
 * mesma conversa pedindo para seguir de onde parou.
 */
export type ModoDaPausa = "congelado" | "retomada";

export interface DadosDaPausa {
  /** ISO 8601. */
  desde: string;
  modo: ModoDaPausa;
}

/**
 * "planejamento" é o Plan Mode: o pedido só investiga e a resposta é um plano,
 * que espera a aprovação do usuário antes de qualquer alteração.
 */
export type ModoDoTurno = "execucao" | "planejamento";

/** De onde veio um endereço local detectado: da resposta final do agente ou da saída de uma ferramenta. */
export type OrigemDoEndereco = "resposta" | "ferramenta";
export type DecisaoDoPlano = "pendente" | "aprovado" | "descartado";
export type SituacaoDoSubagente = "executando" | "concluido" | "falhou" | "cancelado";

export type SituacaoDaTarefa = "pendente" | "em_andamento" | "concluida";

/** Um item da lista de tarefas que o Orquestrador mantém (`TodoWrite` do Claude Code). */
export interface TarefaDoOrquestrador {
  texto: string;
  situacao: SituacaoDaTarefa;
}

/**
 * Git worktree em que o Orquestrador opera. `null` quando a pasta não é um
 * repositório git (o Orquestrador não usa worktree).
 */
export interface DadosDoWorktree {
  branch: string;
  caminho: string;
  ativo: boolean;
}

/** Predefinições de configuração que o servidor oferece; hoje só o modo econômico. */
export type NomeDaPredefinicao = "automatico" | "economico";

export interface DadosDaPredefinicao {
  nome: NomeDaPredefinicao;
  rotulo: string;
  descricao: string;
  /** Os campos que a predefinição muda; os demais ficam como estão. */
  configuracao: Partial<DadosDaConfiguracao>;
}

/** Tokens de um trecho do turno, como o Claude Code os conta. */
export interface DadosDoUso {
  entrada: number;
  criacaoDeCache: number;
  leituraDeCache: number;
  saida: number;
}

/**
 * Consumo medido de um turno, separado entre o Orquestrador (principal) e os
 * Subagentes. `indiceDeCusto` = entrada + 1,25 × criação de cache + 0,1 ×
 * leitura de cache + 5 × saída, em tokens de entrada equivalentes: serve para
 * comparar turnos, não é preço. `parcial`: o turno foi cancelado ou falhou.
 */
export interface DadosDoConsumoDoTurno {
  principal: DadosDoUso;
  subagentes: DadosDoUso;
  subagentesMedidos: number;
  parcial: boolean;
  indiceDeCusto: number;
  modeloDoPrincipal: string | null;
}

/**
 * O consumo medido de um Orquestrador na conversa atual (`GET
 * /consumo-dos-orquestradores`): a soma dos turnos medidos, com o principal e
 * os Subagentes juntos em `uso`. `parcial`: algum desses turnos foi cancelado
 * ou falhou.
 */
export interface ConsumoDoOrquestrador {
  id: string;
  nome: string;
  turnosMedidos: number;
  parcial: boolean;
  uso: DadosDoUso;
  indiceDeCusto: number;
}

/** Onde o pedido está sendo escrito: uma pergunta ao chat rápido ou um pedido de trabalho ao orquestrador. */
export type OndeDoPrompt = "chat" | "orquestrador";

/** O "melhorar o pedido" (✨): o texto do campo, onde ele está e, no orquestrador, o nome da pasta do projeto. */
export interface PedidoDeMelhoria {
  texto: string;
  onde: OndeDoPrompt;
  pasta?: string;
}

/** O pedido reescrito e quanto custou reescrever (`indiceDeCusto` como o dos turnos). */
export interface PromptMelhorado {
  texto: string;
  uso: DadosDoUso;
  indiceDeCusto: number;
  duracaoMs: number;
}

/** O esforço que o Claude Code usa quando o app deixa em "padrao", e de onde ele vem. */
export interface DadosDoEsforcoHerdado {
  nivel: EsforcoDeRaciocinio;
  origem: string;
  modelo: string | null;
  /** O nível herdado gasta mais tokens que o razoável: vale avisar o usuário. */
  deveAvisar: boolean;
}

export interface EsforcosHerdados {
  orquestrador: DadosDoEsforcoHerdado | null;
  subagentes: DadosDoEsforcoHerdado | null;
}

/**
 * Quantos pedidos cabem na fila de um Orquestrador; o servidor recusa o
 * seguinte com 409. Só para mostrar: quem decide é o servidor
 * (`LIMITE_DA_FILA` em `src/orquestracao/Orquestrador.ts`).
 */
export const LIMITE_DA_FILA = 10;

/**
 * Um pedido guardado na fila do Orquestrador, à espera da vez: sai sozinho
 * quando o turno atual termina concluído (sem plano pendente) ou quando o
 * usuário manda "enviar agora". Texto, modo e, se houver, os anexos.
 */
export interface DadosDoPedidoNaFila {
  id: string;
  texto: string;
  modo: ModoDoTurno;
  /** Ausente = nenhum anexo. */
  anexos?: Pick<DadosDoAnexo, "id" | "nome" | "tipoDeMidia" | "tamanhoEmBytes">[];
  /** ISO 8601. */
  enfileiradoEm: string;
}

/** Por que um pedido saiu da fila: o usuário o tirou, ou ele virou um turno. */
export type MotivoDaRetiradaDaFila = "removido" | "enviado";

export interface ResumoDoOrquestrador {
  id: string;
  nome: string;
  pastaDeTrabalho: string;
  nomeDaPasta: string;
  situacao: SituacaoDoOrquestrador;
  configuracao: DadosDaConfiguracao;
  /** De onde viriam as instruções personalizadas no próximo pedido; nulo sem nenhuma. */
  instrucoesAtivas: OrigemDasInstrucoes | null;
  criadoEm: string;
  totalDeTurnos: number;
  ultimoTurno: { texto: string; situacao: SituacaoDoTurno; iniciadoEm: string } | null;
  worktree: DadosDoWorktree | null;
  /** A predefinição que a configuração atual reproduz por inteiro, se houver. Falta em servidores anteriores. */
  predefinicaoCorrespondente?: NomeDaPredefinicao | null;
  /**
   * Os pedidos à espera, na ordem em que vão sair. É a fila no instante da
   * consulta: a tela junta com os eventos da fila (ver `filaDePedidos`).
   * Falta em servidores anteriores à fila (vale vazia).
   */
  fila?: DadosDoPedidoNaFila[];
  /** O último pedido terminou com um Plano à espera da decisão. Falta em servidores anteriores (vale false). */
  planoPendente?: boolean;
  /** A pausa em curso (ver `ModoDaPausa`); nula sem pausa. Falta em servidores anteriores (vale nula). */
  pausa?: DadosDaPausa | null;
}

/** Um vínculo entre dois orquestradores: notas compartilhadas e troca manual de mensagens. */
export interface VinculoDto {
  id: string;
  orquestradorAId: string;
  orquestradorBId: string;
  notas: string;
  criadoEm: string;
  atualizadoEm: string;
}

/** O limite do servidor para as notas compartilhadas de um vínculo. */
export const TAMANHO_MAXIMO_DAS_NOTAS_DO_VINCULO = 8_000;

export interface PastaDeProjeto {
  nome: string;
  caminho: string;
}

/** Resultado de navegar pelo computador para escolher uma pasta qualquer. */
export interface NavegacaoDePastas {
  /** A pasta que está sendo listada. */
  caminho: string;
  /** A pasta acima; `null` quando já se chegou à raiz do disco. */
  pai: string | null;
  /** As subpastas visíveis, em ordem alfabética. */
  pastas: PastaDeProjeto[];
}

/**
 * Nota livre do canvas (bloco de notas). O conteúdo fica no servidor; a
 * posição, o tamanho e se está minimizada ficam no layout do navegador.
 */
export interface DadosDaNota {
  id: string;
  /** De 1 a 120 caracteres. */
  titulo: string;
  /** Texto puro, até 100.000 caracteres. */
  texto: string;
  criadaEm: string;
  atualizadaEm: string;
}

/** Uma opção de uma pergunta do Claude; `descricao` aparece em letra menor embaixo do rótulo. */
export interface OpcaoDaPergunta {
  rotulo: string;
  descricao: string | null;
}

/**
 * Pergunta que o Claude faz com opções clicáveis (bloco ```pergunta-do-app).
 * Vêm de 1 a 4 por resposta, cada uma com 2 a 6 opções; `multipla` deixa
 * escolher mais de uma.
 */
export interface PerguntaDoApp {
  pergunta: string;
  opcoes: OpcaoDaPergunta[];
  multipla: boolean;
}

/** Pedido do Orquestrador para usar uma integração (bloco ```permissao-do-app); o usuário permite ou recusa. */
export type PedidoDePermissao = PedidoDePermissaoDeIntegracao | PedidoDePermissaoDeOpcao | PedidoDePermissaoDeAplicativo;

/** Pedido para controlar um aplicativo aberto (vale até o fim do pedido). `aplicativo` é o nome do processo. */
export interface PedidoDePermissaoDeAplicativo {
  id: string;
  tipo: "aplicativo";
  aplicativo: string;
  motivo: string;
  estado: EstadoDoPedidoDePermissao;
}

export type EstadoDoPedidoDePermissao = "pendente" | "permitida" | "recusada";

/** Sem `tipo` (dados gravados antes das opções existirem) é pedido de integração. */
export interface PedidoDePermissaoDeIntegracao {
  id: string;
  tipo?: "integracao";
  integracao: string;
  nomeDaIntegracao: string;
  motivo: string;
  estado: EstadoDoPedidoDePermissao;
}

/** Pedido para ativar uma opção da configuração do Orquestrador (muda de vez, até o usuário desmarcar). */
export interface PedidoDePermissaoDeOpcao {
  id: string;
  tipo: "opcao";
  opcao: "edicao" | "edicao_e_comandos" | "commit_e_push" | "navegador" | "artefatos_online" | "computador";
  nomeDaOpcao: string;
  motivo: string;
  estado: EstadoDoPedidoDePermissao;
}

export interface UsoDoTurno {
  duracaoMs: number;
  tokensDeEntrada: number;
  tokensDeSaida: number;
  subagentesLancados: number;
}

export interface JanelaDaCota {
  /** Leituras antigas sem motor são do Claude. */
  motor?: Motor;
  lidaEm?: string;
  nome: string;
  utilizacao: number;
  renovaEm: string | null;
  situacao: string;
  /** A renovação já passou: o uso atual é desconhecido até o próximo `rate_limit_event`. Só a web preenche. */
  vencida?: boolean;
}

type EventoDeTurno =
  | { tipo: "sessao_iniciada" }
  | { tipo: "texto_do_orquestrador"; texto: string }
  | { tipo: "ferramenta_do_orquestrador"; ferramenta: string; detalhe: string }
  | {
      tipo: "subagente_iniciado";
      subagenteId: string;
      descricao: string;
      tarefa: string;
      /** "executor" ou o nome de um subagente pronto; ausente nos eventos antigos. */
      papel?: string;
    }
  | {
      tipo: "progresso_do_subagente";
      subagenteId: string;
      atividade: string;
      ultimaFerramenta: string | null;
      tokens: number;
      ferramentasUsadas: number;
      duracaoMs: number;
    }
  | { tipo: "texto_do_subagente"; subagenteId: string; texto: string }
  | {
      tipo: "subagente_concluido";
      subagenteId: string;
      situacao: Exclude<SituacaoDoSubagente, "executando">;
      resumo: string;
      tokens: number;
      duracaoMs: number;
    }
  | { tipo: "resultado_do_subagente"; subagenteId: string; resultado: string }
  | { tipo: "permissao_negada"; ferramenta: string; detalhe: string }
  // Um servidor de desenvolvimento subiu (ex.: "npm run dev"). Uma vez por endereço por turno; `url` já
  // normalizada: "http(s)://localhost:PORTA" e o caminho, sem a barra final solitária.
  // `origem`: "resposta" é o endereço citado na resposta final do agente (a única que abre a prévia sozinha);
  // "ferramenta" (e a falta do campo, nos eventos antigos) é o que apareceu na saída de uma ferramenta:
  // só entra na faixa de servidores, para abrir com um clique.
  | { tipo: "endereco_local_detectado"; url: string; origem?: OrigemDoEndereco }
  | { tipo: "uso_da_cota"; janelas: JanelaDaCota[] }
  // A lista de tarefas do Orquestrador (`TodoWrite`), inteira: substitui a anterior. Nunca vem vazia.
  | { tipo: "tarefas_atualizadas"; tarefas: TarefaDoOrquestrador[] }
  // `anexos` e `modo` faltam nos eventos gravados antes de existirem anexos e o Plan Mode.
  | {
      tipo: "turno_iniciado";
      texto: string;
      configuracao: DadosDaConfiguracaoGravada;
      anexos?: DadosDoAnexo[];
      modo?: ModoDoTurno;
      // Só nos turnos que o app abriu sozinho para retomar um que travou ou falhou; `texto` é a mensagem de retomada.
      retomada?: DadosDaRetomada;
      // "continuacao": o app retomou o pedido depois de uma decisão do usuário (permissão); `texto` é automático.
      origem?: OrigemDoTurno;
      // O motor que executa o turno; ausente nos eventos gravados antes dos outros motores (vale "claude-code").
      motor?: Motor;
      // A conta do Claude (principal ou secundária) que atende o turno; ausente: o login padrão da máquina.
      contaDoClaude?: ContaDoClaude;
      // O turno nasceu de um comando de barra (`POST /comando`): o nome dele, sem a barra. `texto` é o comando inteiro.
      comando?: string;
    }
  // O pedido passou de uma conta do Claude para a outra (o motor é o mesmo). O turno `turnoId` falhou por limite de
  // uso em `de` e o app reenvia o mesmo pedido por `para` (um turno novo vem logo depois); ou um pedido novo já começa
  // em outra conta (`limite_de_uso`: a anterior ainda está esgotada; `principal_liberada`: a principal voltou).
  // `esgotadaAte` (ISO): até quando `de` está esgotada, só quando o limite informou.
  | { tipo: "conta_do_claude_trocada"; de: ContaDoClaude; para: ContaDoClaude; causa: CausaDaTrocaDeConta; esgotadaAte?: string }
  // O pedido passou para outro motor, em vez de esperar o limite liberar: o turno `turnoId` falhou por
  // `limite_de_uso` ou `sobrecarga` e o app reenvia o mesmo pedido ao próximo da reserva (um turno novo vem logo
  // depois), ou o pedido novo já começa no motor de reserva. `liberaEm` (ISO) só quando o motor informou.
  | { tipo: "motor_trocado"; de: Motor; para: Motor; causa: CausaDaTrocaDeMotor; liberaEm?: string }
  // Autorrecuperação do turno travado ou que falhou por limite de uso, sobrecarga ou rede.
  // `tentativa` começa em 1 e `de` é o máximo para a causa; `resumo` vem pronto em pt-BR (em "desistiu",
  // o diagnóstico completo); `retomaEm` (ISO) só em "aguardando".
  | {
      tipo: "recuperacao_do_turno";
      etapa: EtapaDaRecuperacao;
      causa: CausaDaRecuperacao;
      tentativa: number;
      de: number;
      resumo: string;
      retomaEm: string | null;
    }
  // `planoPendente`: o turno terminou com um plano à espera de decisão — no Plan Mode ou num pedido
  // de execução em que o Orquestrador propôs um plano antes de alterar. Falta nos eventos gravados antes.
  // `perguntas`: o Orquestrador terminou perguntando, com opções para o usuário escolher. Falta nos eventos antigos.
  // `previasParaFechar`: endereços (normalizados) das prévias que o Orquestrador pediu para fechar, no bloco
  // ```previa-do-app que o servidor já tirou da resposta. Falta, ou vem vazio, quando não pediu nenhuma.
  | {
      tipo: "turno_concluido";
      resposta: string;
      uso: UsoDoTurno;
      planoPendente?: boolean;
      perguntas?: PerguntaDoApp[];
      // Pedidos de permissão para usar integrações (bloco ```permissao-do-app). Falta nos eventos antigos.
      permissoes?: PedidoDePermissao[];
      previasParaFechar?: string[];
    }
  | { tipo: "turno_cancelado" }
  /** `causa` "login_expirado": a sessão da conta expirou; a tela oferece entrar de novo e repetir. Ausente nas demais. */
  | { tipo: "turno_falhou"; motivo: string; causa?: CausaDaFalhaNaTela }
  | { tipo: "turno_interrompido" }
  // Decisão sobre o plano pendente; ao aprovar, segue o `turno_iniciado` da execução.
  | { tipo: "plano_aprovado" }
  | { tipo: "plano_descartado" }
  // Medido depois do fim do turno, a partir dos registros do Claude Code.
  | { tipo: "consumo_do_turno_medido"; consumo: DadosDoConsumoDoTurno };

export type EventoDeOrquestracao =
  | (EventoDeTurno & { turnoId: string })
  | { tipo: "configuracao_alterada"; configuracao: DadosDaConfiguracaoGravada }
  // O usuário trocou o nome do Orquestrador (já aparado; sem `turnoId`: vale também durante um pedido).
  | { tipo: "orquestrador_renomeado"; nome: string }
  // O pedido de permissão foi permitido ou recusado (sem `turnoId`): atualiza o estado do cartão.
  | { tipo: "permissao_resolvida"; orquestradorId: string; pedido: PedidoDePermissao }
  // O usuário começou uma conversa nova (/clear): os pedidos anteriores ficam arquivados no servidor.
  // A fila de pedidos não muda: ela é do Orquestrador, não da conversa.
  | {
      tipo: "conversa_limpa";
      turnosAnteriores: number;
      planoDescartado: boolean;
      worktreeComAlteracoes: boolean;
    }
  // Um pedido entrou no fim da fila (sem `turnoId`: espera a vez, com ou sem turno em andamento).
  | { tipo: "pedido_enfileirado"; pedido: DadosDoPedidoNaFila }
  // Um pedido saiu da fila: `removido` pelo usuário, ou `enviado` — então vem logo antes do
  // `turno_iniciado` do turno que o atende.
  | { tipo: "pedido_retirado_da_fila"; pedidoId: string; motivo: MotivoDaRetiradaDaFila }
  // O usuário pausou o Orquestrador (`turnoId`: o turno pausado). No modo "retomada", ele termina como
  // "pausado"; no "congelado", continua em andamento, parado. Pode vir de novo com outro modo (o processo caiu).
  | { tipo: "orquestrador_pausado"; orquestradorId: string; turnoId?: string; pausa: DadosDaPausa }
  // Saiu da pausa (Continuar, ou uma mensagem enviada durante ela); no modo "retomada" vem um `turno_iniciado`
  // em seguida. `cancelado`: saiu porque o usuário cancelou.
  | { tipo: "orquestrador_continuado"; orquestradorId: string; modo: ModoDaPausa; cancelado?: true }
  // Dois Orquestradores vinculados se comunicaram (vem no histórico dos dois lados, sem `turnoId`): a tela só
  // acende a linha do vínculo; a conversa não muda.
  | ({ tipo: "comunicacao_do_vinculo" } & ComunicacaoDoVinculo);

/**
 * Uma entrega entre dois Orquestradores vinculados: `deId` mandou uma mensagem a `paraId` ou regravou as notas
 * do vínculo. `quando` em ISO 8601.
 */
export interface ComunicacaoDoVinculo {
  vinculoId: string;
  deId: string;
  paraId: string;
  natureza: "mensagem" | "notas";
  quando: string;
}

export type EventoRegistrado = EventoDeOrquestracao & { sequencia: number; em: string };

/* --------------------------------------------------------------------------
   Comandos de barra do prompt do Orquestrador (`GET /orquestradores/:id/comandos`).
   -------------------------------------------------------------------------- */

/** De onde o comando vem: o menu os mostra nesta ordem, em grupos. */
export type GrupoDoComando = "app" | "motor" | "skill" | "personalizado" | "plugin";

/**
 * O que o comando faz: `app` a tela resolve sozinha (limpar, modelo, esforço, plan mode); `turno` e `protocolo`
 * vão ao servidor (`POST /comando`); `btw` é a pergunta de lado (`POST /btw`).
 */
export type AcaoDoComando = "app" | "turno" | "protocolo" | "btw";

export interface ComandoDoPrompt {
  /** Sem a barra. Ex.: "clear", "review". */
  nome: string;
  descricao: string;
  grupo: GrupoDoComando;
  acao: AcaoDoComando;
  disponivel: boolean;
  /** Por que está indisponível (só com `disponivel: false`). */
  motivo?: string;
  /** O código estável do `motivo` (ex.: "skill-sem-edicao"): a tela traduz por ele e cai no `motivo` sem a chave. */
  codigoDoMotivo?: string;
  /**
   * A chave estável da `descricao` dos comandos do app, embutidos e do Codex (ex.: "claude.compact"): a tela traduz
   * por ela e cai na `descricao` sem a chave. Ausente nas skills, personalizados e plugins (texto do autor).
   */
  chaveDaDescricao?: string;
  /** O que vai depois do nome, em texto puro (sem colchetes nem sinais de menor e maior). Ex.: "pergunta". */
  dicaDeArgumento?: string;
  /** Sem o argumento o comando não roda (a pergunta do /btw). Ausente: o argumento é opcional. */
  argumentoObrigatorio?: boolean;
}

export interface ListaDeComandos {
  motor: Motor;
  comandos: ComandoDoPrompt[];
}

/**
 * A pergunta de lado (/btw): eventos passageiros do SSE, fora do histórico e da transcrição. `texto` vem acumulado.
 */
export type EventoDoBtw =
  | { tipo: "btw_parcial"; btwId: string; texto: string }
  | { tipo: "btw_concluido"; btwId: string; texto: string }
  | { tipo: "btw_falhou"; btwId: string; motivo: string };

/* --------------------------------------------------------------------------
   Chat rápido (`/api/chat`): perguntas avulsas a um motor (o Claude Code, o Codex, o
   Copilot, o Antigravity ou um agente cadastrado), fora dos Orquestradores.
   Mantenha em sincronia com as rotas e os eventos do chat no servidor.
   -------------------------------------------------------------------------- */

/** Motor, modelo e esforço do chat; a última escolha vira o padrão (Automático, sonnet e médio no começo). */
export interface PreferenciasDoChat {
  /**
   * O motor que responde; `null` é o Automático (o motor padrão efetivo, ver ADR-55 e ADR-56). Ausente num
   * servidor anterior aos motores no chat: vale o Automático.
   */
  motor?: Motor | null;
  /**
   * No Claude Code e no Automático, um apelido do Claude (no Automático, ele vale quando o motor é o Claude Code;
   * os outros usam o modelo do próprio CLI). Nos outros motores, "padrao" ou o id de um modelo.
   */
  modelo: ModeloDoMotor;
  /** Só vale no Claude Code. */
  esforco: EsforcoDeRaciocinio;
  /** O chat pode publicar artefatos online no claude.ai (só no Claude Code). Desligado por padrão. */
  permitirArtefatosOnline: boolean;
}

/** `GET /api/chat/motores`: quem responde agora. */
export interface MotoresDoChat {
  /** O motor padrão efetivo, que o Automático usa. */
  automatico: Motor;
  /** Quem responde a próxima pergunta: o escolhido ou o do Automático. */
  chat: Motor;
  /** Quem faz a melhoria do pedido e a escuta: o do chat, se instalado; senão o padrão efetivo. */
  chamadasCurtas: Motor;
}

/**
 * Ação que o Claude sugere no app; só é executada quando o usuário clica.
 * As mensagens gravadas antes das ações de subagente só têm `abrir_orquestrador`.
 */
export type AcaoDoApp =
  | AcaoDeAbrirOrquestrador
  | AcaoDeCriarRotina
  | AcaoDeCriarSubagente
  | AcaoDeEditarSubagente
  | AcaoDePausaDoOrquestrador;

/** A rotina sugerida: o corpo de `POST /api/rotinas`; o servidor valida tudo no clique. */
export interface RotinaSugeridaNoChat {
  nome: string;
  gatilho: { tipo: string; [campo: string]: unknown };
  etapas: Array<{ tipo: string; [campo: string]: unknown }>;
  aoPerder?: "executar_ao_abrir" | "pular";
  planoNaPrimeiraEtapa?: boolean;
}

/** Criar uma rotina nova, só quando o usuário clica no cartão. */
export interface AcaoDeCriarRotina {
  tipo: "criar_rotina";
  rotina: RotinaSugeridaNoChat;
}

/** Os modelos que o chat sugere para um subagente pronto: os mesmos do painel Subagentes (de qualquer motor). */
export type ModeloDoSubagenteNoChat = ModeloDoSubagentePronto;

/** Acrescentar um subagente pronto à biblioteca (o servidor valida ao gravar). */
export interface AcaoDeCriarSubagente {
  tipo: "criar_subagente";
  nome: string;
  descricao: string;
  prompt: string;
  /** O motor em que roda; nulo (ou ausente, nas mensagens antigas) herda o dos subagentes do orquestrador. */
  motor?: Motor | null;
  modelo: ModeloDoSubagenteNoChat;
}

/** Trocar campos de um subagente pronto existente, pelo nome; nulo fica como está. */
export interface AcaoDeEditarSubagente {
  tipo: "editar_subagente";
  nome: string;
  descricao: string | null;
  prompt: string | null;
  /** O motor novo; com ele, o modelo nulo vira `herdar`. Nulo (ou ausente) mantém o motor atual. */
  motor?: Motor | null;
  modelo: ModeloDoSubagenteNoChat | null;
}

export interface AcaoDeAbrirOrquestrador {
  tipo: "abrir_orquestrador";
  projeto: string;
  pasta: string;
  pedido: string | null;
  /** Cria um Orquestrador novo na pasta em vez de reaproveitar um. Falta nas mensagens antigas (vale false). */
  novo?: boolean;
  /**
   * Nome de um orquestrador da pasta que o Claude escolheu para o pedido, já
   * conferido pelo servidor; nulo deixa a tela escolher. Falta nas mensagens antigas.
   */
  orquestrador?: string | null;
  /** Nome sugerido (a função) para o orquestrador que a ação criar; nulo usa o do projeto. Falta nas mensagens antigas. */
  nome?: string | null;
}

export interface UsoDaResposta {
  duracaoMs: number;
  tokensDeEntrada: number;
  tokensDeSaida: number;
  /** Ex.: "claude-opus-5-5"; nulo quando o servidor não soube. */
  modeloUsado: string | null;
}

/** Imagem ou documento anexado a uma mensagem do chat. */
export interface AnexoDaMensagemDoChat {
  arquivo: string;
  nome: string;
  tipoDeMidia: string;
  categoria: CategoriaDoAnexo;
  tamanhoEmBytes?: number;
}

export type PapelNoChat = "usuario" | "claude";
export type SituacaoDaMensagemDoChat = "respondendo" | "concluida" | "falhou" | "cancelada";

/** O que o chat quis fazer e não pôde, por falta de autorização. */
export type AcaoQuePedeAutorizacao = "editar" | "rodar_comando";

/**
 * A resposta parou porque o chat precisava editar um arquivo ou rodar um
 * comando sem estar autorizado. `detalhe` é o arquivo ou o comando.
 */
export interface AutorizacaoPendente {
  acao: AcaoQuePedeAutorizacao;
  detalhe: string;
}

/**
 * De onde veio uma pergunta que não foi digitada: `escuta` é a detectada na
 * transcrição do áudio do computador, com o modo invisível ligado.
 */
export type OrigemDaPergunta = "escuta";

export interface MensagemDoChat {
  id: string;
  papel: PapelNoChat;
  texto: string;
  anexos: AnexoDaMensagemDoChat[];
  criadaEm: string;
  situacao: SituacaoDaMensagemDoChat;
  acoes: AcaoDoApp[];
  /** Perguntas com opções da resposta. Falta nas mensagens gravadas antes delas (vale vazio). */
  perguntas?: PerguntaDoApp[];
  avisos: string[];
  uso: UsoDaResposta | null;
  /** Falta nas mensagens gravadas antes da autorização (vale `null`). */
  autorizacaoPendente?: AutorizacaoPendente | null;
  /** Só nas perguntas enviadas sozinhas (ex.: pela escuta); falta nas digitadas e nas antigas. */
  origem?: OrigemDaPergunta;
  /**
   * Desde quando (ISO) a resposta em andamento está pausada, com o processo
   * congelado. Só existe durante a pausa; a situação continua "respondendo".
   */
  pausadaDesde?: string | null;
  /** Como o usuário resolveu cada cartão de ação, pela posição em `acoes`. Falta nas mensagens antigas. */
  acoesResolvidas?: Record<string, ResolucaoDaAcao>;
  /** Só numa resposta que falhou por uma causa que muda a tela; falta nas demais. */
  causaDaFalha?: CausaDaFalhaNaTela;
}

/** `feita`: o cartão foi executado; `descartada`: o usuário o dispensou. */
export type ResolucaoDaAcao = "feita" | "descartada";

/** O trecho transcrito pela escuta e, opcionalmente, o que veio logo antes, para dar sentido a ele. */
export interface PedidoDeClassificacaoDaEscuta {
  trecho: string;
  contexto?: string;
}

/** Se o trecho é uma pergunta e, sendo, a pergunta já pronta para enviar ao chat (nula quando não é). */
export interface ClassificacaoDaEscuta {
  ehPergunta: boolean;
  pergunta: string | null;
}

export type SituacaoDoChat = "ocioso" | "respondendo";

export interface EstadoDoChat {
  sessaoId: string;
  situacao: SituacaoDoChat;
  preferencias: PreferenciasDoChat;
  /** A mensagem "respondendo" já traz o texto parcial acumulado. */
  mensagens: MensagemDoChat[];
  ultimaSequencia: number;
  cota: JanelaDaCota[] | null;
  /**
   * O usuário autorizou o chat a editar arquivos e rodar comandos, até o
   * próximo `/clear`. Falta em servidores anteriores à autorização (vale `false`).
   */
  alteracoesAutorizadas?: boolean;
  /**
   * Se dá para pausar a resposta (congelar o processo): falso no Windows.
   * Falta em servidores anteriores à pausa (vale `false`).
   */
  podePausar?: boolean;
}

export type EventoDoChat =
  | { tipo: "pergunta_enviada"; mensagemDoUsuario: MensagemDoChat; mensagemDoClaude: MensagemDoChat }
  // O `texto` final substitui o que veio nos trechos. `autorizacaoPendente` falta nos eventos
  // gravados antes da autorização (vale `null`); `perguntas`, nos anteriores a elas (vale vazio).
  | {
      tipo: "resposta_concluida";
      mensagemId: string;
      texto: string;
      acoes: AcaoDoApp[];
      perguntas?: PerguntaDoApp[];
      avisos: string[];
      uso: UsoDaResposta | null;
      autorizacaoPendente?: AutorizacaoPendente | null;
    }
  | { tipo: "resposta_falhou"; mensagemId: string; motivo: string; uso: UsoDaResposta | null; causa?: CausaDaFalhaNaTela }
  | { tipo: "resposta_cancelada"; mensagemId: string }
  // A resposta em andamento foi pausada (processo congelado) e depois continuou de onde parou.
  | { tipo: "resposta_pausada"; mensagemId: string; desde: string }
  | { tipo: "resposta_continuada"; mensagemId: string }
  // O `/clear` também desfaz a autorização de alterações.
  | { tipo: "conversa_limpa" }
  | { tipo: "preferencias_alteradas"; preferencias: PreferenciasDoChat }
  | { tipo: "uso_da_cota"; janelas: JanelaDaCota[] }
  // O usuário autorizou o chat a editar arquivos e rodar comandos, até o próximo `/clear`.
  | { tipo: "alteracoes_autorizadas" }
  // O usuário revogou a autorização (o ✕ do selo).
  | { tipo: "autorizacao_revogada" }
  // O usuário executou ou descartou o cartão de ação `indice` da resposta.
  | { tipo: "acao_resolvida"; mensagemId: string; indice: number; resolucao: ResolucaoDaAcao };

export type EventoDoChatRegistrado = EventoDoChat & { sequencia: number; em: string };

/** Evento SSE passageiro "trecho" (sem id): pedaço novo do texto da resposta, para concatenar. */
export interface TrechoDaResposta {
  mensagemId: string;
  texto: string;
}

/** Evento SSE passageiro "atividade" (sem id): a ferramenta que o Claude está usando agora. */
export interface AtividadeDaResposta {
  mensagemId: string;
  ferramenta: string;
  detalhe: string;
}

// ---------------- Terminais (shell interativo no canvas) ----------------

/**
 * Um terminal de verdade (o shell do computador) aberto pela tela e vivo no
 * servidor. No código da tela ele se chama "shell", para não confundir com o
 * terminal de um Orquestrador; na tela, "Terminal".
 */
export interface DadosDoShell {
  id: string;
  /** A pasta em que o shell começou. */
  pasta: string;
  /** O Orquestrador de cuja pasta (ou worktree) o shell saiu; nulo quando aberto pela barra do canvas. */
  orquestradorId: string | null;
  criadoEm: string;
}

/** O que `POST /api/terminais` recebe: a pasta ou o Orquestrador, e o tamanho inicial em caracteres. */
export interface NovoShell {
  pasta?: string;
  orquestradorId?: string;
  colunas: number;
  linhas: number;
}

/** Do servidor para a tela, pelo WebSocket do terminal (JSON em texto). */
export type MensagemDoShell = { tipo: "saida"; dados: string } | { tipo: "fim"; codigo: number | null };

/** Da tela para o servidor, pelo WebSocket do terminal (JSON em texto). */
export type MensagemParaOShell =
  | { tipo: "entrada"; dados: string }
  | { tipo: "tamanho"; colunas: number; linhas: number };

// ---------------- Visualizador de código ----------------

/** Um item de uma pasta do Orquestrador, num nível só (as subpastas são lidas quando abertas). */
export interface EntradaDaPasta {
  nome: string;
  tipo: "pasta" | "arquivo";
  /** Bytes; só nos arquivos. */
  tamanho?: number;
}

/** O que `GET /api/orquestradores/:id/arquivos` devolve. */
export interface ListagemDaPasta {
  /** Relativo à pasta (ou worktree) do Orquestrador, com `/`; vazio na raiz. */
  caminho: string;
  entradas: EntradaDaPasta[];
  /** A pasta tinha itens demais e a lista veio cortada. */
  truncada: boolean;
}

/** O que `GET /api/orquestradores/:id/arquivos/conteudo` devolve. Só texto até 500 KB. */
export interface ConteudoDoArquivo {
  caminho: string;
  conteudo: string;
  /** Bytes. */
  tamanho: number;
  linhas: number;
}
