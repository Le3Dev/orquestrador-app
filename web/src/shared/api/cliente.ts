import { t } from "../../i18n";
import { lembrarMotorInicial } from "../motorInicial";
import type {
  ResolucaoDaAcao,
  AgenteAcp,
  ClassificacaoDaEscuta,
  ConsumoDoOrquestrador,
  ConteudoDoArquivo,
  DadosDaConfiguracao,
  DadosDaNota,
  DadosDaPausa,
  DadosDaPredefinicao,
  DadosDasPreferencias,
  DadosDoAgenteAcp,
  DadosDoShell,
  EsforcosHerdados,
  EstadoDoChat,
  ListagemDaPasta,
  ListaDeComandos,
  ContaDoClaude,
  ListagemDeAgentes,
  ListagemDeContasDoClaude,
  ListagemDeSkills,
  ListagemDoCatalogo,
  ModeloClaude,
  ModoDaPausa,
  ModoDoTurno,
  MotoresDoChat,
  NavegacaoDePastas,
  NomeDaPredefinicao,
  NovoShell,
  OrigemDaPergunta,
  OrigemDoCatalogo,
  PastaDeProjeto,
  PedidoDeClassificacaoDaEscuta,
  PedidoDeMelhoria,
  PedidoDePermissao,
  PluginInstalado,
  PreferenciasDoChat,
  PreviaDoPrompt,
  PromptMelhorado,
  ResultadoDaInstalacao,
  ResumoDoOrquestrador,
  SaudeDoServidor,
  SituacaoDaContaDoClaude,
  SituacaoDoMotor,
  SituacaoDoServidorLocal,
  VinculoDto,
} from "./tipos";

function extrairMensagem(corpo: unknown): string | null {
  if (typeof corpo === "object" && corpo !== null && "erro" in corpo && typeof corpo.erro === "string") {
    return corpo.erro;
  }
  return null;
}

/** O `motivo` que algumas rotas mandam junto do `erro` (ex.: um comando de barra recusado). */
function extrairMotivo(corpo: unknown): string | undefined {
  if (typeof corpo === "object" && corpo !== null && "motivo" in corpo && typeof corpo.motivo === "string") {
    return corpo.motivo;
  }
  return undefined;
}

/** O servidor respondeu com erro: a mensagem preparada para o usuário, o status HTTP e, se veio, o motivo. */
export class ErroDaApi extends Error {
  constructor(
    mensagem: string,
    readonly status: number,
    readonly motivo?: string,
  ) {
    super(mensagem);
    this.name = "ErroDaApi";
  }
}

/**
 * Chama a API e devolve o corpo já decodificado. Em caso de erro, lança um
 * `ErroDaApi` com a mensagem que o servidor preparou para o usuário.
 */
export async function requisitar<Resposta>(caminho: string, opcoes: RequestInit = {}): Promise<Resposta> {
  let resposta: Response;
  try {
    resposta = await fetch(`/api${caminho}`, {
      ...opcoes,
      headers: { "Content-Type": "application/json", ...opcoes.headers },
    });
  } catch {
    throw new Error(t("chatETelas.erro.semServidor"));
  }

  const corpo: unknown = resposta.status === 204 ? null : await resposta.json().catch(() => null);
  if (!resposta.ok) {
    throw new ErroDaApi(
      extrairMensagem(corpo) ?? `O servidor respondeu com erro ${resposta.status}.`,
      resposta.status,
      extrairMotivo(corpo),
    );
  }
  return corpo as Resposta;
}

/** Guarda o motor inicial que veio nas preferências (ver `motorInicial.ts`) e as devolve como vieram. */
function comMotorInicialLembrado(preferencias: DadosDasPreferencias): DadosDasPreferencias {
  if (typeof preferencias === "object" && preferencias !== null && "motorInicial" in preferencias) {
    lembrarMotorInicial(preferencias.motorInicial);
  }
  return preferencias;
}

export function mensagemDeErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : String(erro);
}

/**
 * Anexo (imagem ou documento) pronto para envio: o conteúdo vai em base64 dentro do JSON da mensagem.
 * `tipoDeMidia` é o `File.type` e pode ir vazio: o servidor decide pela extensão do nome.
 */
export interface AnexoParaEnvio {
  nome: string;
  tipoDeMidia: string;
  base64: string;
}

/**
 * Uma nota, prévia ou artefato que o usuário ligou ao terminal no canvas: vai
 * no próximo pedido como contexto. Nota leva o texto (cortado); prévia, o
 * endereço; artefato, o arquivo na pasta de entrada (`chat/<arquivo>` ou
 * `orquestradores/<id>/<arquivo>`), que o servidor troca pelo caminho no disco;
 * shell, a pasta (`caminho`) e as últimas linhas da saída (`conteudo`);
 * navegador do agente, o endereço atual.
 */
export interface ItemLigadoParaEnvio {
  tipo: "nota" | "previa" | "artefato" | "shell" | "navegador";
  titulo: string;
  conteudo?: string;
  url?: string;
  caminho?: string;
}

/** O corpo só leva `itensLigados` quando há algum: sem itens, o pedido é igual ao de antes. */
function comItensLigados(itensLigados: readonly ItemLigadoParaEnvio[] | undefined): { itensLigados?: readonly ItemLigadoParaEnvio[] } {
  return itensLigados !== undefined && itensLigados.length > 0 ? { itensLigados } : {};
}

/** O corpo só leva `previasAbertas` quando há alguma (até 10 endereços http/https das prévias abertas no canvas). */
function comPreviasAbertas(previasAbertas: readonly string[] | undefined): { previasAbertas?: readonly string[] } {
  return previasAbertas !== undefined && previasAbertas.length > 0 ? { previasAbertas } : {};
}

/**
 * Os argumentos de contexto do fim de `enviarMensagem` e `enfileirarPedido`
 * (itens ligados, prévias abertas), só os que têm conteúdo: sem nenhum, o
 * pedido é igual ao de antes.
 */
export function argumentosDoContexto(
  itensLigados: readonly ItemLigadoParaEnvio[],
  previasAbertas: readonly string[],
): [itensLigados?: readonly ItemLigadoParaEnvio[], previasAbertas?: readonly string[]] {
  if (previasAbertas.length > 0) {
    return [itensLigados, previasAbertas];
  }
  return itensLigados.length > 0 ? [itensLigados] : [];
}

export interface NovoOrquestrador extends DadosDaConfiguracao {
  nome: string;
  pastaDeTrabalho: string;
}

/** O que se cria ou altera numa nota; o que fica de fora não muda (na criação: "Nova nota" e ""). */
export interface AlteracaoDaNota {
  titulo?: string;
  texto?: string;
}

/** O que se pede ao catálogo de plugins; o que fica de fora usa o padrão do servidor (50 por página). */
export interface ConsultaDoCatalogo {
  busca?: string;
  origem?: OrigemDoCatalogo;
  limite?: number;
  /** Quantos plugins pular: "carregar mais" pede a partir de quantos já chegaram. */
  deslocamento?: number;
}

export const api = {
  listarPastas: () => requisitar<{ raiz: string; pastas: PastaDeProjeto[] }>("/pastas"),

  /**
   * Navega pelo computador para escolher uma pasta qualquer; sem `caminho`, parte da raiz dos projetos.
   * `estrito`: caminho digitado à mão; se não existir ou não for pasta, falha com a mensagem do servidor
   * (sem ele, o servidor volta em silêncio para a raiz).
   */
  navegarPastas: (caminho?: string, opcoes: { estrito?: boolean } = {}) => {
    const parametros = new URLSearchParams();
    if (caminho !== undefined) {
      parametros.set("caminho", caminho);
    }
    if (opcoes.estrito === true) {
      parametros.set("estrito", "1");
    }
    const busca = parametros.toString();
    return requisitar<NavegacaoDePastas>(`/pastas/navegar${busca !== "" ? `?${busca}` : ""}`);
  },

  listarOrquestradores: () => requisitar<ResumoDoOrquestrador[]>("/orquestradores"),

  /** O consumo medido de cada orquestrador na conversa atual, do maior índice de custo para o menor. */
  lerConsumoDosOrquestradores: () => requisitar<ConsumoDoOrquestrador[]>("/consumo-dos-orquestradores"),

  criarOrquestrador: (dados: NovoOrquestrador) =>
    requisitar<ResumoDoOrquestrador>("/orquestradores", { method: "POST", body: JSON.stringify(dados) }),

  /** Troca o nome (1 a 60 caracteres, aparado); devolve o orquestrador atualizado. */
  renomearOrquestrador: (id: string, nome: string) =>
    requisitar<ResumoDoOrquestrador>(`/orquestradores/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ nome }),
    }),

  alterarConfiguracao: (id: string, configuracao: Partial<DadosDaConfiguracao>) =>
    requisitar<ResumoDoOrquestrador>(`/orquestradores/${encodeURIComponent(id)}/configuracao`, {
      method: "PATCH",
      body: JSON.stringify(configuracao),
    }),

  listarPredefinicoes: () => requisitar<DadosDaPredefinicao[]>("/predefinicoes"),

  /**
   * Os motores que o app conhece (os embutidos, na ordem, e depois os agentes ACP cadastrados) e se cada CLI está
   * instalado, com a versão e o login. Servidor antigo (404) ou falha: quem chama trata como "não foi possível verificar".
   */
  listarMotores: () => requisitar<SituacaoDoMotor[]>("/motores"),

  /** Verifica de novo um motor só, sem cache e sem gastar cota. 404: o motor não existe (mais). */
  testarMotor: (motor: string) =>
    requisitar<SituacaoDoMotor>(`/motores/${encodeURIComponent(motor)}/testar`, { method: "POST" }),

  /** As duas contas do Claude Code (principal e secundária): login, plano e até quando o limite de uso as esgota. */
  listarContasDoClaude: () => requisitar<ListagemDeContasDoClaude>("/contas-do-claude"),

  /** Abre o login da conta no navegador (202); a conexão se confirma consultando `listarContasDoClaude`. */
  entrarNaContaDoClaude: (conta: ContaDoClaude) =>
    requisitar<{ conta: ContaDoClaude; iniciado: boolean }>(`/contas-do-claude/${conta}/entrar`, { method: "POST" }),

  /** Desconecta a conta (logout) e devolve a situação dela. */
  sairDaContaDoClaude: (conta: ContaDoClaude) =>
    requisitar<{ conta: SituacaoDaContaDoClaude }>(`/contas-do-claude/${conta}/sair`, { method: "POST" }),

  /** Os agentes ACP cadastrados e os modelos prontos para cadastrar. */
  listarAgentes: () => requisitar<ListagemDeAgentes>("/agentes"),

  /** Cadastra um agente ACP; 400 com a mensagem do servidor se algum campo não serve. */
  cadastrarAgente: (dados: DadosDoAgenteAcp) =>
    requisitar<AgenteAcp>("/agentes", { method: "POST", body: JSON.stringify(dados) }),

  /** Troca tudo de um agente cadastrado (o que fica de fora deixa de valer); 404 se ele não existe mais. */
  alterarAgente: (id: string, dados: DadosDoAgenteAcp) =>
    requisitar<AgenteAcp>(`/agentes/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(dados) }),

  /** Remove um agente cadastrado; 409 (com a mensagem de quais Orquestradores o usam) se algum ainda o usa. */
  removerAgente: (id: string) => requisitar<null>(`/agentes/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /** Aplica uma predefinição (ex.: modo econômico) à configuração; devolve o resumo atualizado. */
  aplicarPredefinicao: (id: string, predefinicao: NomeDaPredefinicao) =>
    requisitar<ResumoDoOrquestrador>(`/orquestradores/${encodeURIComponent(id)}/configuracao/predefinicao`, {
      method: "POST",
      body: JSON.stringify({ predefinicao }),
    }),

  /** O esforço que o Claude Code usaria em "padrao" para os modelos salvos deste Orquestrador. */
  lerEsforcoHerdadoDoOrquestrador: (id: string) =>
    requisitar<EsforcosHerdados>(`/orquestradores/${encodeURIComponent(id)}/esforco-herdado`),

  /** O esforço que o Claude Code usaria em "padrao" para estes modelos, nesta pasta (formulário de criação). */
  lerEsforcoHerdado: (modeloDoOrquestrador: ModeloClaude, modeloDosSubagentes: ModeloClaude, pasta: string) => {
    // Os motores vão explícitos: sem eles, o servidor usaria o motor padrão dos novos, que pode não ser o Claude Code.
    const parametros = new URLSearchParams({
      motorDoOrquestrador: "claude-code",
      motorDosSubagentes: "claude-code",
      modeloDoOrquestrador,
      modeloDosSubagentes,
    });
    if (pasta !== "") {
      parametros.set("pasta", pasta);
    }
    return requisitar<EsforcosHerdados>(`/esforco-herdado?${parametros.toString()}`);
  },

  enviarMensagem: (
    id: string,
    texto: string,
    anexos: readonly AnexoParaEnvio[] = [],
    modo: ModoDoTurno = "execucao",
    itensLigados?: readonly ItemLigadoParaEnvio[],
    previasAbertas?: readonly string[],
  ) =>
    requisitar<{ turnoId: string }>(`/orquestradores/${encodeURIComponent(id)}/mensagens`, {
      method: "POST",
      body: JSON.stringify({ texto, anexos, modo, ...comItensLigados(itensLigados), ...comPreviasAbertas(previasAbertas) }),
    }),

  /**
   * Guarda um pedido na fila do Orquestrador (texto, modo, anexos e os itens ligados
   * agora e as prévias abertas). Ele sai sozinho quando o turno atual terminar
   * concluído, ou com `enviarDaFila`. Recusado (409) com a fila cheia.
   */
  enfileirarPedido: (
    id: string,
    texto: string,
    modo: ModoDoTurno = "execucao",
    anexos: readonly AnexoParaEnvio[] = [],
    itensLigados?: readonly ItemLigadoParaEnvio[],
    previasAbertas?: readonly string[],
  ) =>
    requisitar<{ pedidoId: string }>(`/orquestradores/${encodeURIComponent(id)}/fila`, {
      method: "POST",
      body: JSON.stringify({
        texto,
        modo,
        ...(anexos.length > 0 ? { anexos } : {}),
        ...comItensLigados(itensLigados), ...comPreviasAbertas(previasAbertas) }),
    }),

  removerDaFila: (id: string, pedidoId: string) =>
    requisitar<null>(`/orquestradores/${encodeURIComponent(id)}/fila/${encodeURIComponent(pedidoId)}`, {
      method: "DELETE",
    }),

  /** "Enviar agora": o pedido sai da fila e vira um turno. Recusado (409) com um turno em andamento. */
  enviarDaFila: (id: string, pedidoId: string) =>
    requisitar<{ turnoId: string }>(
      `/orquestradores/${encodeURIComponent(id)}/fila/${encodeURIComponent(pedidoId)}/enviar`,
      { method: "POST" },
    ),

  /**
   * Aprova o plano pendente do último pedido; o servidor já inicia a execução na mesma sessão.
   * `commitarAoFinal` pede o commit ao fim, pela regra por feature (o servidor o ignora se a configuração não libera commit).
   */
  aprovarPlano: (id: string, observacoes = "", commitarAoFinal = false) =>
    requisitar<{ turnoId: string }>(`/orquestradores/${encodeURIComponent(id)}/plano/aprovar`, {
      method: "POST",
      body: JSON.stringify({
        ...(observacoes.trim() === "" ? {} : { observacoes }),
        ...(commitarAoFinal ? { commitarAoFinal: true } : {}),
      }),
    }),

  descartarPlano: (id: string) =>
    requisitar<null>(`/orquestradores/${encodeURIComponent(id)}/plano/descartar`, { method: "POST" }),

  /** Começa uma conversa nova (/clear): a atual fica arquivada. Recusado (409) durante um pedido. */
  limparConversa: (id: string) =>
    requisitar<ResumoDoOrquestrador>(`/orquestradores/${encodeURIComponent(id)}/conversa/limpar`, { method: "POST" }),

  /** Os comandos de barra do prompt deste Orquestrador, para o motor dele (o do app, o do motor, skills e plugins). */
  listarComandos: (id: string) => requisitar<ListaDeComandos>(`/orquestradores/${encodeURIComponent(id)}/comandos`),

  /** Roda um comando de barra do motor (`texto` inteiro, com a barra). 400 com o motivo; 409 com um pedido rodando. */
  enviarComando: (id: string, texto: string) =>
    requisitar<{ aceito: true }>(`/orquestradores/${encodeURIComponent(id)}/comando`, {
      method: "POST",
      body: JSON.stringify({ texto }),
    }),

  /** Pergunta de lado (/btw): a resposta chega pelos eventos `btw_*` e não entra na conversa. */
  perguntarDeLado: (id: string, pergunta: string) =>
    requisitar<{ btwId: string }>(`/orquestradores/${encodeURIComponent(id)}/btw`, {
      method: "POST",
      body: JSON.stringify({ pergunta }),
    }),

  cancelar: (id: string) =>
    requisitar<{ cancelando: boolean }>(`/orquestradores/${encodeURIComponent(id)}/cancelar`, { method: "POST" }),

  /** Permite ou recusa o pedido de permissão para usar uma integração; ao permitir, o servidor retoma o Orquestrador. */
  resolverPermissao: (orquestradorId: string, pedidoId: string, resolucao: "permitida" | "recusada") =>
    requisitar<{ pedido: PedidoDePermissao }>(
      `/orquestradores/${encodeURIComponent(orquestradorId)}/permissoes/${encodeURIComponent(pedidoId)}`,
      { method: "POST", body: JSON.stringify({ resolucao }) },
    ),

  /** Pausa o pedido em andamento sem perder onde estava. Recusado (409) sem pedido rodando ou já pausado. */
  pausar: (id: string) =>
    requisitar<{ pausa: DadosDaPausa }>(`/orquestradores/${encodeURIComponent(id)}/pausar`, { method: "POST" }),

  /** Tira da pausa: congelado, segue de onde parou; na retomada, abre um turno novo na mesma conversa. 409 sem pausa. */
  continuar: (id: string) =>
    requisitar<{ modo: ModoDaPausa }>(`/orquestradores/${encodeURIComponent(id)}/continuar`, { method: "POST" }),

  removerOrquestrador: (id: string) =>
    requisitar<null>(`/orquestradores/${encodeURIComponent(id)}`, { method: "DELETE" }),

  listarNotas: () => requisitar<DadosDaNota[]>("/notas"),

  criarNota: (dados: AlteracaoDaNota = {}) =>
    requisitar<DadosDaNota>("/notas", { method: "POST", body: JSON.stringify(dados) }),

  alterarNota: (id: string, alteracao: AlteracaoDaNota) =>
    requisitar<DadosDaNota>(`/notas/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(alteracao) }),

  removerNota: (id: string) => requisitar<null>(`/notas/${encodeURIComponent(id)}`, { method: "DELETE" }),

  saude: () => requisitar<SaudeDoServidor>("/saude"),

  /** Confere se cada servidor local (até 10 endereços) responde agora; o servidor recusa o que não for endereço local. */
  lerSituacaoDosServidores: (urls: readonly string[]) => {
    const parametros = new URLSearchParams();
    for (const url of urls) {
      parametros.append("url", url);
    }
    return requisitar<{ situacoes: SituacaoDoServidorLocal[] }>(`/servidores-locais/situacao?${parametros.toString()}`);
  },

  /** As skills do Claude Code (do usuário e de plugins); com `orquestradorId`, também as do projeto dele e se o nível as libera. */
  lerSkills: (orquestradorId?: string) =>
    requisitar<ListagemDeSkills>(
      orquestradorId === undefined ? "/skills" : `/skills?orquestrador=${encodeURIComponent(orquestradorId)}`,
    ),

  // ---------------- Marketplace de plugins do Claude Code ----------------

  /**
   * O catálogo de plugins (oficial e diretório aberto). Falha com 503 sem internet e 504 com o tempo esgotado.
   * Abortar o `sinal` cancela.
   */
  lerCatalogoDePlugins: (consulta: ConsultaDoCatalogo = {}, sinal?: AbortSignal) => {
    const parametros = new URLSearchParams();
    if (consulta.busca !== undefined && consulta.busca !== "") {
      parametros.set("busca", consulta.busca);
    }
    if (consulta.origem !== undefined) {
      parametros.set("origem", consulta.origem);
    }
    if (consulta.limite !== undefined) {
      parametros.set("limite", String(consulta.limite));
    }
    if (consulta.deslocamento !== undefined && consulta.deslocamento > 0) {
      parametros.set("deslocamento", String(consulta.deslocamento));
    }
    const texto = parametros.toString();
    return requisitar<ListagemDoCatalogo>(`/plugins/catalogo${texto !== "" ? `?${texto}` : ""}`, {
      ...(sinal ? { signal: sinal } : {}),
    });
  },

  /** Os plugins instalados, com o que há dentro de cada um. */
  lerPluginsInstalados: () => requisitar<{ plugins: PluginInstalado[] }>("/plugins/instalados"),

  /**
   * Instala um plugin do catálogo. Com hook, pasta bin ou inventário não verificado, ele chega desligado e `precisaConfirmar` é verdadeiro.
   * Recusado com 409 (outra instalação em andamento), 502 (falha do Claude Code), 503 (sem internet) ou 504.
   */
  instalarPlugin: (id: string) =>
    requisitar<ResultadoDaInstalacao>("/plugins/instalar", { method: "POST", body: JSON.stringify({ id }) }),

  ligarPlugin: (id: string) =>
    requisitar<{ plugin: PluginInstalado }>(`/plugins/${encodeURIComponent(id)}/ligar`, { method: "POST" }),

  desligarPlugin: (id: string) =>
    requisitar<{ plugin: PluginInstalado }>(`/plugins/${encodeURIComponent(id)}/desligar`, { method: "POST" }),

  removerPlugin: (id: string) => requisitar<null>(`/plugins/${encodeURIComponent(id)}`, { method: "DELETE" }),

  lerPreferencias: () => requisitar<DadosDasPreferencias>("/preferencias").then(comMotorInicialLembrado),

  /** Só os campos enviados mudam; vale a partir do próximo pedido de cada orquestrador. */
  alterarPreferencias: (alteracao: Partial<DadosDasPreferencias>) =>
    requisitar<DadosDasPreferencias>("/preferencias", { method: "PATCH", body: JSON.stringify(alteracao) }).then(
      comMotorInicialLembrado,
    ),

  /**
   * O que o orquestrador receberia com esta configuração (ainda não salva). Não grava nada.
   * A pasta e o nome também preenchem `{{pasta}}` e `{{nome}}` das instruções.
   */
  previaDoPrompt: (
    configuracao: DadosDaConfiguracao,
    pastaDeTrabalho?: string,
    modo: ModoDoTurno = "execucao",
    nome?: string,
  ) =>
    requisitar<PreviaDoPrompt>("/previa-do-prompt", {
      method: "POST",
      body: JSON.stringify({
        configuracao,
        modo,
        ...(pastaDeTrabalho ? { pastaDeTrabalho } : {}),
        ...(nome ? { nome } : {}),
      }),
    }),

  /**
   * Reescreve o pedido do campo para ficar mais claro (o ✨). Não envia nada:
   * só devolve o texto novo. Abortar o `sinal` cancela.
   */
  melhorarPrompt: (dados: PedidoDeMelhoria, sinal?: AbortSignal) =>
    requisitar<PromptMelhorado>("/prompts/melhorar", {
      method: "POST",
      body: JSON.stringify(dados),
      ...(sinal ? { signal: sinal } : {}),
    }),

  enderecoDoAnexo: (id: string, arquivo: string) =>
    `/api/orquestradores/${encodeURIComponent(id)}/anexos/${encodeURIComponent(arquivo)}`,

  /**
   * Uma conexão para os eventos de vários Orquestradores. Para cada id, a
   * última sequência já recebida, para o servidor reenviar só o que faltou.
   */
  enderecoDosEventos: (desdePorId: ReadonlyMap<string, number>) =>
    `/api/eventos-dos-orquestradores?orquestradores=${[...desdePorId]
      .map(([id, desde]) => `${encodeURIComponent(id)}:${desde > 0 ? desde : 0}`)
      .join(",")}`,

  // ---------------- Chat rápido ----------------

  /** O chat inteiro; a resposta em andamento já vem com o texto acumulado. */
  lerChat: () => requisitar<EstadoDoChat>("/chat"),

  /** Quem responde agora: o motor do Automático, o do chat e o da melhoria do pedido e da escuta. */
  lerMotoresDoChat: () => requisitar<MotoresDoChat>("/chat/motores"),

  /**
   * Pergunta nova; a resposta chega pelos eventos. Recusada (409) durante outra resposta.
   * `origem`: só nas perguntas que não foram digitadas (ex.: "escuta"); a mensagem a guarda.
   */
  perguntarNoChat: (
    texto: string,
    anexos: readonly AnexoParaEnvio[] = [],
    opcoes: { origem?: OrigemDaPergunta } = {},
  ) =>
    requisitar<{ mensagemId: string }>("/chat/mensagens", {
      method: "POST",
      body: JSON.stringify({
        texto,
        ...(anexos.length > 0 ? { anexos } : {}),
        ...(opcoes.origem !== undefined ? { origem: opcoes.origem } : {}),
      }),
    }),

  /**
   * Diz se o trecho transcrito pela escuta é uma pergunta e, sendo, devolve a
   * pergunta pronta para o chat. Não envia nada ao chat. Recusado com 400
   * (trecho inválido); 502 e 503 quando o motor (o do chat, ou o padrão) falha
   * ou não está disponível. Abortar o `sinal` cancela.
   */
  classificarNaEscuta: (pedido: PedidoDeClassificacaoDaEscuta, sinal?: AbortSignal) =>
    requisitar<ClassificacaoDaEscuta>("/escuta/classificar", {
      method: "POST",
      body: JSON.stringify({
        trecho: pedido.trecho,
        ...(pedido.contexto !== undefined ? { contexto: pedido.contexto } : {}),
      }),
      ...(sinal ? { signal: sinal } : {}),
    }),

  /**
   * Motor (`null` = Automático), modelo e/ou esforço do chat; a escolha vira o padrão das próximas perguntas.
   * Trocar o motor sem o modelo leva o modelo para o do motor novo. 400 para motor desconhecido ou modelo que não
   * serve ao motor.
   */
  alterarPreferenciasDoChat: (alteracao: Partial<PreferenciasDoChat>) =>
    requisitar<PreferenciasDoChat>("/chat/preferencias", { method: "PATCH", body: JSON.stringify(alteracao) }),

  /**
   * Autoriza (`true`) o chat a editar arquivos e rodar comandos até o próximo
   * `/clear`, ou revoga (`false`). O servidor confirma com o evento
   * `alteracoes_autorizadas` ou `autorizacao_revogada`.
   */
  autorizarAlteracoesDoChat: (autorizado: boolean) =>
    requisitar<{ autorizado: boolean }>("/chat/autorizacao", { method: "PATCH", body: JSON.stringify({ autorizado }) }),

  /** Grava no servidor como o usuário resolveu o cartão de ação `indice` da mensagem. */
  resolverAcaoDoChat: (mensagemId: string, indice: number, resolucao: ResolucaoDaAcao) =>
    requisitar<{ resolucao: ResolucaoDaAcao }>(`/chat/mensagens/${encodeURIComponent(mensagemId)}/acoes/${indice}`, {
      method: "PUT",
      body: JSON.stringify({ resolucao }),
    }),

  cancelarRespostaDoChat: () => requisitar<{ cancelando: boolean }>("/chat/cancelar", { method: "POST" }),

  /** Congela a resposta em andamento; o servidor confirma com `resposta_pausada`. 409 sem o que pausar (ou no Windows). */
  pausarRespostaDoChat: () => requisitar<{ pausada: boolean }>("/chat/pausar", { method: "POST" }),

  /** A resposta pausada segue de onde parou; o servidor confirma com `resposta_continuada`. */
  continuarRespostaDoChat: () => requisitar<{ continuada: boolean }>("/chat/continuar", { method: "POST" }),

  /** Conversa nova ("/clear"): o servidor confirma com o evento `conversa_limpa`. Recusado (409) durante a resposta. */
  limparChat: () => requisitar<unknown>("/chat/limpar", { method: "POST" }),

  /** Os comandos de barra que rodam no chat rápido agora (o /clear e os do motor que vão crus, pela autorização). */
  listarComandosDoChat: () => requisitar<ListaDeComandos>("/chat/comandos"),

  enderecoDoAnexoDoChat: (arquivo: string) => `/api/chat/anexos/${encodeURIComponent(arquivo)}`,

  enderecoDosEventosDoChat: (desde = 0) => `/api/chat/eventos${desde > 0 ? `?desde=${desde}` : ""}`,

  // ---------------- Terminais (shell interativo no canvas) ----------------

  /** Os terminais vivos no servidor. */
  listarShells: () => requisitar<DadosDoShell[]>("/terminais"),

  /**
   * Abre um shell na pasta (ou na pasta/worktree do Orquestrador). Recusado
   * com 400 (pasta inválida), 404 (Orquestrador ou pasta inexistente) ou 409
   * (limite de terminais abertos).
   */
  criarShell: (dados: NovoShell) =>
    requisitar<DadosDoShell>("/terminais", { method: "POST", body: JSON.stringify(dados) }),

  /** Encerra o shell no servidor. */
  encerrarShell: (id: string) => requisitar<null>(`/terminais/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /** O caminho do WebSocket do terminal (mesma origem): a saída chega e a entrada vai por ele. */
  enderecoDaConexaoDoShell: (id: string) => `/api/terminais/${encodeURIComponent(id)}/conexao`,

  // ---------------- Visualizador de código (só leitura) ----------------

  /**
   * Um nível de uma pasta do Orquestrador (o worktree, se houver); `caminho`
   * relativo a ela, vazio na raiz. Sem `.git`, `node_modules` e `.env*`.
   */
  listarArquivos: (id: string, caminho = "") =>
    requisitar<ListagemDaPasta>(
      `/orquestradores/${encodeURIComponent(id)}/arquivos${caminho !== "" ? `?caminho=${encodeURIComponent(caminho)}` : ""}`,
    ),

  /** Um arquivo de texto da pasta. Recusado com 403 (bloqueado), 413 (acima de 500 KB) ou 415 (binário). */
  lerArquivo: (id: string, caminho: string) =>
    requisitar<ConteudoDoArquivo>(
      `/orquestradores/${encodeURIComponent(id)}/arquivos/conteudo?caminho=${encodeURIComponent(caminho)}`,
    ),

  /** Os vínculos entre orquestradores (de quaisquer projetos). */
  listarVinculos: async () => (await requisitar<{ vinculos: VinculoDto[] }>("/vinculos")).vinculos,

  /** Liga dois orquestradores; recusado com 400, 404 ou 409 (já vinculados). */
  criarVinculo: async (orquestradorAId: string, orquestradorBId: string) =>
    (
      await requisitar<{ vinculo: VinculoDto }>("/vinculos", {
        method: "POST",
        body: JSON.stringify({ orquestradorAId, orquestradorBId }),
      })
    ).vinculo,

  desfazerVinculo: async (id: string): Promise<void> => {
    await requisitar<null>(`/vinculos/${encodeURIComponent(id)}`, { method: "DELETE" });
  },

  /** Troca as notas compartilhadas do vínculo (até `TAMANHO_MAXIMO_DAS_NOTAS_DO_VINCULO` caracteres). */
  salvarNotasDoVinculo: async (id: string, texto: string) =>
    (
      await requisitar<{ vinculo: VinculoDto }>(`/vinculos/${encodeURIComponent(id)}/notas`, {
        method: "PUT",
        body: JSON.stringify({ texto }),
      })
    ).vinculo,

  /** Põe na fila do orquestrador `de` (um dos dois lados) uma mensagem manual sobre o vínculo. */
  enviarMensagemDoVinculo: async (id: string, de: string, texto: string): Promise<void> => {
    await requisitar<{ enfileirada: boolean }>(`/vinculos/${encodeURIComponent(id)}/mensagens`, {
      method: "POST",
      body: JSON.stringify({ de, texto }),
    });
  },
};
