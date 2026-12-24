import { t } from "../i18n";
import type { AgenteAcp, DadosDoAgenteAcp, ModeloProntoDeAgente, SituacaoDoMotor } from "./api/tipos";
import { type DescricaoDoMotor, MOTORES_EMBUTIDOS } from "./catalogoDosMotores";

/*
 * Os agentes de IA na tela: o cadastro de um agente ACP (qualquer CLI que fale o Agent Client Protocol vira um
 * motor) e a leitura da situação de cada motor para os cartões da aba Agentes de IA. Só funções puras.
 */

/** O aviso que acompanha todo cadastro: o app só barra o que o agente pede antes de fazer. */
export const AVISO_DE_SEGURANCA_DO_AGENTE =
  t("chatETelas.agentesAcp.thisAgentMustRequestPermission");

/** Os limites do servidor (`src/agentes/AgenteAcp.ts`): a tela avisa antes, o servidor confere de novo. */
export const LIMITE_DO_NOME_DO_AGENTE = 40;
export const LIMITE_DE_ARGUMENTOS_DO_AGENTE = 30;

/** De onde o cadastro parte: um modelo pronto (preenche tudo) ou um comando livre. */
export type OrigemDoAgente = "modelo" | "livre";

/** O formulário de um agente como o usuário o preenche: tudo texto, os argumentos numa linha só. */
export interface RascunhoDoAgente {
  origem: OrigemDoAgente;
  /** A chave do modelo pronto escolhido; nulo num comando livre ou antes de escolher. */
  modeloPronto: string | null;
  nome: string;
  comando: string;
  argumentos: string;
  comoInstalar: string;
  comoEntrar: string;
}

export type CampoDoAgente = "nome" | "comando" | "argumentos" | "comoEntrar";
export type ErrosDoAgente = Partial<Record<CampoDoAgente, string>>;

/** A ordem dos campos na tela: o primeiro com erro recebe o foco. */
export const CAMPOS_DO_AGENTE: readonly CampoDoAgente[] = ["nome", "comando", "argumentos", "comoEntrar"];

export function rascunhoVazio(origem: OrigemDoAgente = "livre"): RascunhoDoAgente {
  return { origem, modeloPronto: null, nome: "", comando: "", argumentos: "", comoInstalar: "", comoEntrar: "" };
}

/** Um modelo pronto preenche o nome, o comando, os argumentos e como instalar e entrar. */
export function rascunhoDoModeloPronto(modelo: ModeloProntoDeAgente): RascunhoDoAgente {
  return {
    origem: "modelo",
    modeloPronto: modelo.chave,
    nome: modelo.nome,
    comando: modelo.comando,
    argumentos: juntarArgumentos(modelo.argumentos),
    comoInstalar: modelo.comoInstalar,
    comoEntrar: modelo.comoEntrar ?? "",
  };
}

/** Um agente cadastrado, para editar. */
export function rascunhoDoAgente(agente: AgenteAcp): RascunhoDoAgente {
  return {
    origem: agente.modeloPronto === null ? "livre" : "modelo",
    modeloPronto: agente.modeloPronto,
    nome: agente.nome,
    comando: agente.comando,
    argumentos: juntarArgumentos(agente.argumentos),
    comoInstalar: agente.comoInstalar ?? "",
    comoEntrar: agente.comoEntrar ?? "",
  };
}

/**
 * Os argumentos digitados numa linha, separados por espaço; aspas (duplas ou simples) juntam um argumento com
 * espaços. A barra invertida não escapa nada (caminhos do Windows). Nulo quando uma aspa ficou aberta.
 */
export function separarArgumentos(texto: string): string[] | null {
  const argumentos: string[] = [];
  let atual = "";
  let temArgumento = false;
  let aspa: string | null = null;
  for (const letra of texto) {
    if (aspa !== null) {
      if (letra === aspa) {
        aspa = null;
      } else {
        atual += letra;
      }
    } else if (letra === '"' || letra === "'") {
      aspa = letra;
      temArgumento = true;
    } else if (/\s/.test(letra)) {
      if (temArgumento) {
        argumentos.push(atual);
      }
      atual = "";
      temArgumento = false;
    } else {
      atual += letra;
      temArgumento = true;
    }
  }
  if (aspa !== null) {
    return null;
  }
  if (temArgumento) {
    argumentos.push(atual);
  }
  return argumentos;
}

/** O contrário de `separarArgumentos`: um argumento com espaço (ou vazio) vai entre aspas. */
export function juntarArgumentos(argumentos: readonly string[]): string {
  return argumentos
    .map((argumento) => {
      if (argumento !== "" && !/[\s"']/.test(argumento)) {
        return argumento;
      }
      return argumento.includes('"') ? `'${argumento}'` : `"${argumento}"`;
    })
    .join(" ");
}

/** Um nome como o usu\u00e1rio o compara: sem diferen\u00e7a de caixa, de acento nem de espa\u00e7os repetidos. */
function nomeNormalizado(texto: string): string {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** O embutido cujo r\u00f3tulo ("GitHub Copilot CLI") ou nome curto ("Copilot") \u00e9 este nome; a mesma regra do servidor. */
function embutidoDeMesmoNome(nome: string): DescricaoDoMotor | null {
  const normalizado = nomeNormalizado(nome);
  return (
    MOTORES_EMBUTIDOS.find((motor) => [motor.rotulo, motor.nomeCurto].some((outro) => nomeNormalizado(outro) === normalizado)) ??
    null
  );
}

/**
 * O que impede de salvar, por campo; vazio quando está tudo certo. `nomesEmUso`: os nomes dos outros motores (os
 * embutidos e os agentes cadastrados, menos o que está sendo editado).
 */
export function validarAgente(rascunho: RascunhoDoAgente, nomesEmUso: readonly string[]): ErrosDoAgente {
  const erros: ErrosDoAgente = {};
  const nome = rascunho.nome.trim();
  const comando = rascunho.comando.trim();
  const embutido = embutidoDeMesmoNome(nome);
  if (nome === "") {
    erros.nome = t("chatETelas.agentesAcp.nameTheAgentExampleQwen");
  } else if (nome.length > LIMITE_DO_NOME_DO_AGENTE) {
    erros.nome = t("chatETelas.agentesAcp.useUpToCharactersFor", { 0: LIMITE_DO_NOME_DO_AGENTE });
  } else if (embutido !== null) {
    erros.nome = t("chatETelas.agentesAcp.isTheNameOfA", { 0: nome, 1: embutido.rotulo });
  } else if (nomesEmUso.some((emUso) => nomeNormalizado(emUso) === nomeNormalizado(nome))) {
    erros.nome = t("chatETelas.agentesAcp.anEngineNamedAlreadyExists", { 0: nome });
  }
  if (comando === "") {
    erros.comando = t("chatETelas.agentesAcp.enterTheProgramThatStarts");
  } else if (/[\r\n]/.test(comando)) {
    erros.comando = t("chatETelas.agentesAcp.keepTheCommandOnOne");
  } else if (/\s/.test(comando) && !/[\\/]/.test(comando)) {
    // Um espaço só faz sentido num caminho ("C:\Program Files\..."); "qwen --acp" é programa e argumento.
    erros.comando = t("chatETelas.agentesAcp.enterOnlyTheProgramHere");
  }
  if (/[\r\n]/.test(rascunho.argumentos)) {
    erros.argumentos = t("chatETelas.agentesAcp.keepTheArgumentsOnOne");
  } else {
    const argumentos = separarArgumentos(rascunho.argumentos);
    if (argumentos === null) {
      erros.argumentos = t("chatETelas.agentesAcp.closeTheQuotesInThe");
    } else if (argumentos.length > LIMITE_DE_ARGUMENTOS_DO_AGENTE) {
      erros.argumentos = t("chatETelas.agentesAcp.useUpToArguments", { 0: LIMITE_DE_ARGUMENTOS_DO_AGENTE });
    }
  }
  if (/[\r\n]/.test(rascunho.comoEntrar)) {
    erros.comoEntrar = t("chatETelas.agentesAcp.keepTheSigninCommandOn");
  }
  return erros;
}

export function temErros(erros: ErrosDoAgente): boolean {
  return CAMPOS_DO_AGENTE.some((campo) => erros[campo] !== undefined);
}

/** O corpo do cadastro: aparado, com os argumentos em lista; o que ficou vazio não vai. */
export function dadosDoRascunho(rascunho: RascunhoDoAgente): DadosDoAgenteAcp {
  const comoInstalar = rascunho.comoInstalar.trim();
  const comoEntrar = rascunho.comoEntrar.trim();
  return {
    nome: rascunho.nome.trim(),
    comando: rascunho.comando.trim(),
    argumentos: separarArgumentos(rascunho.argumentos) ?? [],
    ...(comoInstalar === "" ? {} : { comoInstalar }),
    ...(comoEntrar === "" ? {} : { comoEntrar }),
    ...(rascunho.origem === "modelo" && rascunho.modeloPronto !== null ? { modeloPronto: rascunho.modeloPronto } : {}),
  };
}

/**
 * Um agente cadastrado como corpo de cadastro: o Desfazer da remoção o cadastra de novo, com o `id` que ele tinha
 * (os Orquestradores e o motor padrão apontam para ele, e o nome atual pode dar outro).
 */
export function dadosDoAgente(agente: AgenteAcp): DadosDoAgenteAcp {
  return { ...dadosDoRascunho(rascunhoDoAgente(agente)), id: agente.id };
}

/** O comando inteiro, como roda no terminal: "qwen --experimental-acp". */
export function linhaDeComando(agente: Pick<AgenteAcp, "comando" | "argumentos">): string {
  return [agente.comando, juntarArgumentos(agente.argumentos)].filter((parte) => parte !== "").join(" ");
}

/* ---------------- A situação de um motor, para o cartão ---------------- */

export type NivelDoMotor = "pronto" | "sem-login" | "instalado" | "nao-instalado" | "desconhecido";

export interface LeituraDoMotor {
  nivel: NivelDoMotor;
  /** O estado numa palavra ou duas, no selo do cartão. */
  selo: string;
  /** O que fazer agora, numa frase. */
  orientacao: string;
}

/**
 * Como o cartão mostra um motor: o selo e o que fazer. A `mensagem` do servidor vale sobre a frase padrão. Sem a
 * situação (não verificado), pede o teste; um agente cadastrado sem instalar mostra `comoInstalar`.
 */
export function lerSituacaoDoMotor(
  situacao: SituacaoDoMotor | null,
  rotulo: string,
  comoInstalar: string | null = null,
): LeituraDoMotor {
  if (situacao === null) {
    return {
      nivel: "desconhecido",
      selo: t("chatETelas.agentesAcp.unchecked"),
      orientacao: t("chatETelas.agentesAcp.thisEngineHasNotBeen"),
    };
  }
  const mensagem = situacao.mensagem?.trim() || null;
  if (!situacao.instalado) {
    const padrao =
      comoInstalar !== null && comoInstalar.trim() !== ""
        ? `Instale com ${comoInstalar.trim()} e teste de novo.`
        : `Instale o ${rotulo} neste computador e teste de novo.`;
    return { nivel: "nao-instalado", selo: t("chatETelas.agentesAcp.notInstalled"), orientacao: mensagem ?? padrao };
  }
  if (situacao.logado === false) {
    const padrao =
      situacao.comandoDeLogin !== null && situacao.comandoDeLogin.trim() !== ""
        ? `Clique em Entrar para rodar ${situacao.comandoDeLogin.trim()} num terminal.`
        : t("chatETelas.agentesAcp.signInToBeforeUsing", { 0: rotulo });
    return { nivel: "sem-login", selo: t("chatETelas.agentesAcp.signinRequired"), orientacao: mensagem ?? padrao };
  }
  if (situacao.logado === null) {
    return {
      nivel: "instalado",
      selo: "Instalado",
      orientacao: mensagem ?? t("chatETelas.agentesAcp.installedCouldNotConfirmSignin"),
    };
  }
  return { nivel: "pronto", selo: t("chatETelas.agentesAcp.pronto"), orientacao: mensagem ?? t("chatETelas.agentesAcp.installedAndSignedInReady") };
}

/** A versão como o cartão mostra: "v2.1.0"; um texto que não começa com número fica como veio. */
export function textoDaVersao(versao: string | null): string | null {
  const limpa = versao?.trim() ?? "";
  if (limpa === "") {
    return null;
  }
  return /^\d/.test(limpa) ? `v${limpa}` : limpa;
}

/** O que o teste de conexão anuncia (na região viva do cartão). */
export function textoDoTeste(situacao: SituacaoDoMotor): string {
  const rotulo = situacao.rotulo.trim() || situacao.motor;
  const versao = textoDaVersao(situacao.versao);
  const comVersao = versao === null ? rotulo : `${rotulo} ${versao}`;
  const { nivel, orientacao } = lerSituacaoDoMotor(situacao, rotulo);
  switch (nivel) {
    case "pronto":
      return t("chatETelas.agentesAcp.connectedRespondedAndIsSigned", { 0: comVersao });
    case "sem-login":
      return t("chatETelas.agentesAcp.login", { comVersao, orientacao });
    case "instalado":
      return t("chatETelas.agentesAcp.respondedCouldNotConfirmSignin", { 0: comVersao });
    case "nao-instalado":
      // Sem caminho, o CLI não foi achado: não é que não respondeu. Com caminho, ele existe mas não rodou.
      return situacao.caminho === null
        ? t("chatETelas.agentesAcp.isNotInstalledOnThis", { 0: rotulo, 1: orientacao })
        : t("chatETelas.agentesAcp.didNotRespond", { 0: rotulo, 1: orientacao });
    default:
      return t("chatETelas.agentesAcp.didNotRespond", { 0: rotulo, 1: orientacao });
  }
}

/** As letras do cartão no lugar de um logo: "Claude Code" → "CC"; "Codex" → "Co"; o "CLI" do nome não conta. */
export function siglaDoMotor(rotulo: string): string {
  const palavras = rotulo
    .split(/[\s_-]+/)
    .filter((palavra) => palavra !== "" && palavra.toUpperCase() !== "CLI");
  const [primeira, segunda] = palavras;
  if (primeira === undefined) {
    return "?";
  }
  if (segunda !== undefined) {
    return `${primeira.charAt(0)}${segunda.charAt(0)}`.toUpperCase();
  }
  return `${primeira.charAt(0).toUpperCase()}${primeira.charAt(1).toLowerCase()}`;
}
