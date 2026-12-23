import path from "node:path";

import { Response, Router } from "express";
import { z } from "zod";

import { ArmazemDeAnexosEmArquivo, ehNomeDeAnexoValido } from "../infraestrutura/arquivos/ArmazemDeAnexosEmArquivo";
import { ErroDeCaminho, ExploradorDePastas } from "../infraestrutura/arquivos/ExploradorDePastas";
import { CanalDeEventos } from "../infraestrutura/sse/CanalDeEventos";
import { ConfiguracaoDoOrquestrador } from "../orquestracao/ConfiguracaoDoOrquestrador";
import { ErroDeOrquestracao } from "../orquestracao/ErroDeOrquestracao";
import { modoInicialDoAmbiente } from "../orquestracao/ModoDoApp";
import { PreferenciasGlobais } from "../orquestracao/PreferenciasGlobais";
import {
  ESFORCOS_DE_RACIOCINIO,
  serveParaSubagentes,
  ULTRACODE_NOS_SUBAGENTES,
} from "../orquestracao/EsforcoDeRaciocinio";
import { EventoRegistrado } from "../orquestracao/EventoDeOrquestracao";
import {
  instrucoesDoOrquestrador,
  MAXIMO_DE_ITENS_LIGADOS,
  mensagemParaOOrquestrador,
  Plataforma,
  precisaDeDelegacaoPeloApp,
  TAMANHO_MAXIMO_DO_CONTEUDO_LIGADO,
  TAMANHO_MAXIMO_DO_ENDERECO_LIGADO,
  TAMANHO_MAXIMO_DO_TITULO_LIGADO,
  TIPOS_DE_ITEM_LIGADO,
} from "../orquestracao/InstrucoesDoOrquestrador";
import {
  aplicarVariaveis,
  InstrucoesAplicadas,
  TAMANHO_MAXIMO_DAS_INSTRUCOES,
} from "../orquestracao/InstrucoesPersonalizadas";
import { ehModeloDoMotor } from "../orquestracao/ModeloDoMotor";
import { MODOS_DO_TURNO } from "../orquestracao/ModoDoTurno";
import { ehMotorEmbutido, FORMATO_DO_ID_DO_MOTOR, Motor, MOTOR_PADRAO } from "../orquestracao/Motor";
import { NIVEIS_DE_PERMISSAO } from "../orquestracao/NivelDePermissao";
import {
  ErroDeFilaCheia,
  Orquestrador,
  TAMANHO_MAXIMO_DA_MENSAGEM,
  TAMANHO_MAXIMO_DO_NOME,
} from "../orquestracao/Orquestrador";
import { PastaDeTrabalho } from "../orquestracao/PastaDeTrabalho";
import { PREDEFINICOES } from "../orquestracao/PredefinicaoDeConfiguracao";
import { LIMITE_DE_SUBAGENTES } from "../orquestracao/QuantidadeDeSubagentes";
import { RepositorioDeOrquestradores } from "../orquestracao/RepositorioDeOrquestradores";
import { RepositorioDePreferencias } from "../orquestracao/RepositorioDePreferencias";
import { ServicoDeComandos } from "../orquestracao/ServicoDeComandos";
import { EsforcoHerdadoDosPapeis, ServicoDeOrquestracao } from "../orquestracao/ServicoDeOrquestracao";
import { comMotorPadrao, ComMotores, motorInicialDoAmbiente } from "../orquestracao/ServicoDoMotorPadrao";
import { subagentesProntosRecemDesligados } from "../orquestracao/SubagentesProntos";
import { UsoDeTokens } from "../orquestracao/UsoDeTokens";
import { esquemaDasPreviasAbertas } from "../previas/PreviaDoApp";
import { enviarAnexo, esquemaDosAnexosDaMensagem } from "./anexosHttp";
import { criarRota, responderErroGenerico, STATUS_DA_ORQUESTRACAO } from "./respostasHttp";

interface Dependencias {
  servico: ServicoDeOrquestracao;
  repositorio: RepositorioDeOrquestradores;
  canal: CanalDeEventos;
  explorador: ExploradorDePastas;
  anexos: ArmazemDeAnexosEmArquivo;
  preferencias: RepositorioDePreferencias;
  pastaRaiz: string;
  /** Plataforma do computador, para a prévia do prompt mostrar a regra dos servidores que vale nele. */
  plataforma?: Plataforma;
  /**
   * Se o motor existe: um embutido ou um agente ACP cadastrado (`ServicoDeAgentes.existe`).
   * Padrão: só os embutidos.
   */
  motorExiste?: (motor: Motor) => boolean;
  /**
   * O motor de um papel sem motor num Orquestrador que está nascendo
   * (`ServicoDoMotorPadrao.efetivo`, ver ADR-55). Padrão: o Claude Code.
   */
  motorPadrao?: () => Promise<Motor>;
  /**
   * Chamado depois de salvar preferências que desligam subagentes prontos, com
   * os nomes recém-desligados: cancela na hora o que estiver rodando deles.
   */
  aoDesligarSubagentesProntos?: (nomes: readonly string[]) => void;
  /**
   * O Modo do app inicial, que vale enquanto a pessoa não escolhe um (definido
   * pelo Electron na primeira abertura). Padrão: `ORQUESTRADOR_MODO_INICIAL`.
   */
  modoInicial?: () => string | undefined;
  /**
   * O motor inicial, que vale enquanto a pessoa não fixa um `motorPadrao` (escolhido
   * na primeira abertura do app desktop). Padrão: `ORQUESTRADOR_MOTOR_PADRAO_INICIAL`.
   */
  motorInicial?: () => Motor | null;
  /** Os comandos de barra do prompt (`GET /orquestradores/:id/comandos`). Sem ele, a lista vem vazia. */
  comandos?: Pick<ServicoDeComandos, "listar"> | undefined;

}

/**
 * Texto livre do usuário: aqui só se confere que é texto e o tamanho bruto
 * (folgado, para o espaço sobrando que a normalização tira). O limite de fato,
 * já normalizado, é conferido pelo domínio (`instrucoesValidas`).
 */
function esquemaDeInstrucoes(rotulo: string) {
  return z
    .string({ error: `${rotulo} devem ser um texto.` })
    .max(TAMANHO_MAXIMO_DAS_INSTRUCOES * 2, {
      error: `${rotulo} devem ter até ${TAMANHO_MAXIMO_DAS_INSTRUCOES} caracteres.`,
    });
}

/**
 * O modelo de cada papel: só a forma aqui (um texto de id de modelo). Se serve
 * ao motor do papel (`conferirModelosDosMotores`) e o que cada motor aceita
 * além disso é conferido depois, junto com o motor.
 */
function esquemaDoModelo(papel: string) {
  return z
    .string({ error: `Modelo ${papel} inválido.` })
    .regex(/^[A-Za-z0-9._:-]{1,64}$/, { error: `Modelo ${papel} inválido.` });
}

/**
 * O motor de um papel: só a forma de um id aqui (um embutido ou um agente
 * cadastrado). Se ele existe é conferido depois (`conferirMotoresExistentes`).
 */
function esquemaDoMotor(papel: string) {
  return z
    .string({ error: `Motor ${papel} inválido.` })
    .regex(FORMATO_DO_ID_DO_MOTOR, { error: `Motor ${papel} inválido.` });
}

/** Quantos motores a ordem de reserva aceita, no máximo (os embutidos e os agentes cadastrados). */
export const MAXIMO_DA_ORDEM_DE_RESERVA = 20;

/** `dados_invalidos` ("Motor desconhecido: X.") se algum motor informado não é embutido nem agente cadastrado. */
function conferirMotoresExistentes(
  dados: { motorDoOrquestrador?: Motor | undefined; motorDosSubagentes?: Motor | undefined; ordemDeReserva?: readonly Motor[] | undefined },
  motorExiste: (motor: Motor) => boolean,
): void {
  const motores = [dados.motorDoOrquestrador, dados.motorDosSubagentes, ...(dados.ordemDeReserva ?? [])];
  const desconhecido = motores.find((motor) => motor !== undefined && !motorExiste(motor));
  if (desconhecido !== undefined) {
    throw new ErroDeOrquestracao("dados_invalidos", `Motor desconhecido: ${desconhecido}.`);
  }
}

interface DadosDeMotorEModelo {
  motorDoOrquestrador?: Motor | undefined;
  motorDosSubagentes?: Motor | undefined;
  modeloDoOrquestrador?: string | undefined;
  modeloDosSubagentes?: string | undefined;
}

/** Os papéis cujo modelo não serve ao motor (o informado ou, na ausência, `motorPadrao`). */
function papeisComModeloInvalido(
  dados: DadosDeMotorEModelo,
  motorPadrao: Motor | undefined,
): { campo: string; mensagem: string }[] {
  const papeis = [
    { motor: dados.motorDoOrquestrador, modelo: dados.modeloDoOrquestrador, campo: "modeloDoOrquestrador", nome: "do orquestrador" },
    { motor: dados.motorDosSubagentes, modelo: dados.modeloDosSubagentes, campo: "modeloDosSubagentes", nome: "dos subagentes" },
  ];
  return papeis
    .filter(({ motor, modelo }) => {
      const motorDoPapel = motor ?? motorPadrao;
      return motorDoPapel !== undefined && modelo !== undefined && !ehModeloDoMotor(motorDoPapel, modelo);
    })
    .map(({ campo, nome }) => ({ campo, mensagem: `Modelo ${nome} inválido.` }));
}

/**
 * Cada modelo tem de servir ao motor do papel dele: um apelido do Claude no
 * Claude Code; `padrao` ou um id nos outros. Aqui só os papéis com motor
 * informado: os sem motor são conferidos com o motor padrão efetivo
 * (`comMotoresPreenchidos`), ao criar; ao alterar, quem decide é o domínio, com
 * o motor que o Orquestrador já tem. As mensagens são as de sempre ("Modelo do
 * orquestrador inválido.").
 */
function conferirModelosDosMotoresInformados(
  dados: DadosDeMotorEModelo,
  contexto: { addIssue(problema: { code: "custom"; message: string; path: string[] }): void },
): void {
  for (const { campo, mensagem } of papeisComModeloInvalido(dados, undefined)) {
    contexto.addIssue({ code: "custom", message: mensagem, path: [campo] });
  }
}

/**
 * Os papéis sem motor de um Orquestrador que está nascendo (criação, prévia e
 * esforço herdado do formulário) ficam no motor padrão efetivo (ver ADR-55),
 * consultado só quando falta algum. O modelo é conferido com ele, com a
 * mensagem de sempre; um modelo do Claude num motor que não é o Claude Code vira
 * o padrão do CLI (`comMotorPadrao`).
 */
async function comMotoresPreenchidos<Dados extends DadosDeMotorEModelo>(
  dados: Dados,
  motorPadrao: () => Promise<Motor>,
): Promise<ComMotores<Dados>> {
  const { motorDoOrquestrador, motorDosSubagentes } = dados;
  if (motorDoOrquestrador !== undefined && motorDosSubagentes !== undefined) {
    return { ...dados, motorDoOrquestrador, motorDosSubagentes };
  }
  const motor = await motorPadrao();
  const invalido = papeisComModeloInvalido(dados, motor)[0];
  if (invalido !== undefined) {
    throw new ErroDeOrquestracao("dados_invalidos", invalido.mensagem);
  }
  return comMotorPadrao(dados, motor);
}

const objetoDaConfiguracao = z.object({
  // Opcionais também na criação: ausentes valem o motor padrão efetivo (ver ADR-55).
  motorDoOrquestrador: esquemaDoMotor("do orquestrador").optional(),
  motorDosSubagentes: esquemaDoMotor("dos subagentes").optional(),
  modeloDoOrquestrador: esquemaDoModelo("do orquestrador"),
  modeloDosSubagentes: esquemaDoModelo("dos subagentes"),
  // Opcional também na criação: ausente vale [] (sem reserva). Repetidos e o motor do
  // orquestrador são recusados pelo domínio, com a mensagem para o usuário.
  ordemDeReserva: z
    .array(esquemaDoMotor("de reserva"), { error: "A ordem de reserva deve ser uma lista de motores." })
    .max(MAXIMO_DA_ORDEM_DE_RESERVA, { error: "A ordem de reserva tem motores demais." })
    .optional(),
  quantidadeDeSubagentes: z.object({
    modo: z.enum(["fixa", "automatica"], { error: "Modo da quantidade inválido." }),
    limite: z
      .number({ error: "Informe a quantidade de subagentes." })
      .int({ error: "A quantidade de subagentes deve ser um número inteiro." })
      .min(1, { error: "Use pelo menos 1 subagente." })
      .max(LIMITE_DE_SUBAGENTES, { error: `Use no máximo ${LIMITE_DE_SUBAGENTES} subagentes.` }),
  }),
  nivelDePermissao: z.enum(NIVEIS_DE_PERMISSAO, { error: "Nível de permissão inválido." }),
  // Opcional também na criação: ausente vale `false` (desligada).
  permitirCommitEPush: z
    .boolean({ error: 'A opção "Permitir commit e push" deve ser verdadeira ou falsa.' })
    .optional(),
  // Opcional também na criação: ausente vale `false` (desligada).
  permitirArtefatosOnline: z
    .boolean({ error: 'A opção "Publicar artefatos no claude.ai" deve ser verdadeira ou falsa.' })
    .optional(),
  // Opcional também na criação: ausente vale `false` (desligado). Só liga as ferramentas no
  // nível "Editar e rodar comandos" e fora do planejamento (`permiteNavegador`).
  navegadorDoAgente: z
    .boolean({ error: 'A opção "Navegador do agente" deve ser verdadeira ou falsa.' })
    .optional(),
  // Opcional também na criação: ausente vale `false` (sem controle do computador).
  controleDoComputador: z
    .boolean({ error: 'A opção "Controle do computador" deve ser verdadeira ou falsa.' })
    .optional(),
  // Opcional também na criação: ausente vale `false` (janela de 1 milhão, sem compactar antes).
  compactarConversasLongas: z
    .boolean({ error: 'A opção "Compactar conversas longas" deve ser verdadeira ou falsa.' })
    .optional(),
  // Opcional também na criação: ausente vale `false` (modelo e esforço fixos, como antes).
  modelosAutomaticos: z
    .boolean({ error: 'A opção "Modelos automáticos" deve ser verdadeira ou falsa.' })
    .optional(),
  // Opcionais também na criação: ausentes valem "padrao".
  esforcoDoOrquestrador: z
    .enum(ESFORCOS_DE_RACIOCINIO, { error: "Esforço do orquestrador inválido." })
    .optional(),
  // O `ultracode` vale só para o orquestrador (e o chat).
  esforcoDosSubagentes: z
    .enum(ESFORCOS_DE_RACIOCINIO, { error: "Esforço dos subagentes inválido." })
    .refine(serveParaSubagentes, { error: ULTRACODE_NOS_SUBAGENTES })
    .optional(),
  // Chaves desconhecidas são descartadas pelo `z.object`: clientes antigos que
  // ainda mandam as opções de trivial e de plano (fixas desde o ADR-28) não
  // recebem erro, e os campos são ignorados.
  // Opcional também na criação: ausente vale "" (sem instruções próprias).
  instrucoesPersonalizadas: esquemaDeInstrucoes("As instruções personalizadas").optional(),
  // Opcional também na criação: ausente vale "todos". Os nomes da lista são
  // conferidos pelo domínio (`selecaoDeSubagentesProntosValida`); os que não
  // existem mais nas preferências são ignorados no pedido.
  subagentesProntos: z
    .union([z.enum(["todos", "nenhum"]), z.array(z.string())], {
      error: 'Os subagentes prontos do orquestrador devem ser "todos", "nenhum" ou uma lista de nomes.',
    })
    .optional(),
});

/** A configuração inteira, como na criação: sem motor, vale o motor padrão efetivo (`comMotoresPreenchidos`). */
const esquemaDaConfiguracao = objetoDaConfiguracao.superRefine(conferirModelosDosMotoresInformados);

/** Só os campos que mudam: sem motor, o domínio confere o modelo com o motor atual do Orquestrador. */
const esquemaDaAlteracaoDaConfiguracao = objetoDaConfiguracao.partial().superRefine(conferirModelosDosMotoresInformados);

const esquemaDoNome = z
  .string({ error: "Dê um nome ao orquestrador." })
  .trim()
  .min(1, { error: "Dê um nome ao orquestrador." })
  .max(TAMANHO_MAXIMO_DO_NOME, { error: `O nome deve ter até ${TAMANHO_MAXIMO_DO_NOME} caracteres.` });

const esquemaDeCriacao = objetoDaConfiguracao
  .extend({
    nome: esquemaDoNome,
    pastaDeTrabalho: z.string({ error: "Escolha a pasta de trabalho." }).min(1, {
      error: "Escolha a pasta de trabalho.",
    }),
  })
  .superRefine(conferirModelosDosMotoresInformados);

/**
 * Forma de cada subagente pronto. Nome, tamanhos, nomes repetidos e modelo
 * são conferidos pelo domínio (`subagentesProntosValidos`), com as mensagens
 * para o usuário.
 */
const esquemaDoSubagentePronto = z.object({
  nome: z.string({ error: "O nome do subagente pronto deve ser um texto." }),
  descricao: z.string({ error: "A descrição do subagente pronto deve ser um texto." }),
  prompt: z.string({ error: "O prompt do subagente pronto deve ser um texto." }),
  modelo: z.string({ error: "Modelo do subagente pronto inválido." }).optional(),
  // Ausente herda o motor dos subagentes do Orquestrador. Se o motor existe é conferido depois (`motorExiste`).
  motor: esquemaDoMotor("do subagente pronto").optional(),
  // Ausente vale ligado (`subagentesProntosValidos`).
  ativo: z.boolean({ error: 'O campo "ativo" do subagente pronto deve ser verdadeiro ou falso.' }).optional(),
});

/**
 * Forma de cada perfil de instruções. Nome vazio ou repetido e tamanhos são
 * conferidos pelo domínio (`perfisDeInstrucoesValidos`).
 */
const esquemaDoPerfilDeInstrucoes = z.object({
  nome: z.string({ error: "O nome do perfil de instruções deve ser um texto." }),
  // Bruto folgado, como em `esquemaDeInstrucoes`: o limite de fato vem depois de normalizar.
  texto: z
    .string({ error: "O texto do perfil de instruções deve ser um texto." })
    .max(TAMANHO_MAXIMO_DAS_INSTRUCOES * 2, {
      error: `O texto do perfil de instruções deve ter até ${TAMANHO_MAXIMO_DAS_INSTRUCOES} caracteres.`,
    }),
});

const esquemaDasPreferencias = z.object({
  instrucoesPadrao: esquemaDeInstrucoes("As instruções gerais").optional(),
  subagentesProntos: z
    .array(esquemaDoSubagentePronto, { error: "Os subagentes prontos devem ser uma lista." })
    .optional(),
  perfisDeInstrucoes: z
    .array(esquemaDoPerfilDeInstrucoes, { error: "Os perfis de instruções devem ser uma lista." })
    .optional(),
  autorrecuperacao: z
    .boolean({ error: 'A opção "Autorrecuperação" deve ser verdadeira ou falsa.' })
    .optional(),
  // `null` volta ao Automático. Se o motor existe é conferido depois (`motorExiste`), como na configuração.
  motorPadrao: esquemaDoMotor("padrão").nullable().optional(),
  // `null` desfaz a escolha: volta a valer o modo inicial (ou o Avançado).
  modoDoApp: z
    .enum(["simples", "avancado"], { error: 'O modo do app deve ser "simples" ou "avancado".' })
    .nullable()
    .optional(),
});

/**
 * Pré-visualização do que o Orquestrador recebe num pedido com esta
 * configuração (ainda não salva). Sem pasta ou sem nome, o texto mostra um
 * marcador no lugar de cada um (também em `{{pasta}}` e `{{nome}}`).
 */
const esquemaDaPrevia = z.object({
  configuracao: esquemaDaConfiguracao,
  pastaDeTrabalho: z.string().optional(),
  nome: z.string({ error: "O nome deve ser um texto." }).optional(),
  modo: z.enum(MODOS_DO_TURNO, { error: "Modo do pedido inválido." }).default("execucao"),
});

/** O que a pré-visualização põe no lugar do pedido do usuário. */
export const PEDIDO_DE_EXEMPLO = "(aqui entra a sua mensagem)";

/**
 * Um item que o usuário ligou ao Orquestrador no canvas: a nota com o texto
 * (a tela o corta antes do limite), a prévia e o navegador do agente com o
 * endereço, o artefato com o caminho do arquivo, relativo à pasta de entrada
 * dos artefatos, e o shell com a pasta em `caminho` e as últimas linhas da
 * saída em `conteudo` (a tela as corta antes do limite).
 */
const esquemaDoItemLigado = z.object({
  tipo: z.enum(TIPOS_DE_ITEM_LIGADO, { error: "Tipo de item ligado inválido." }),
  titulo: z
    .string({ error: "O título do item ligado deve ser um texto." })
    .max(TAMANHO_MAXIMO_DO_TITULO_LIGADO, {
      error: `O título de cada item ligado deve ter até ${TAMANHO_MAXIMO_DO_TITULO_LIGADO} caracteres.`,
    }),
  conteudo: z
    .string({ error: "O texto do item ligado deve ser um texto." })
    .max(TAMANHO_MAXIMO_DO_CONTEUDO_LIGADO, {
      error: `O texto de cada item ligado deve ter até ${TAMANHO_MAXIMO_DO_CONTEUDO_LIGADO} caracteres.`,
    })
    .optional(),
  url: z
    .string({ error: "O endereço do item ligado deve ser um texto." })
    .max(TAMANHO_MAXIMO_DO_ENDERECO_LIGADO, { error: "O endereço do item ligado é longo demais." })
    .regex(/^https?:\/\//i, { error: "O endereço do item ligado deve começar com http:// ou https://." })
    .optional(),
  caminho: z
    .string({ error: "O caminho do item ligado deve ser um texto." })
    .max(TAMANHO_MAXIMO_DO_ENDERECO_LIGADO, { error: "O caminho do item ligado é longo demais." })
    .optional(),
});

/** Opcional: ausente (clientes antigos) vale nenhum item ligado. */
const esquemaDosItensLigados = z
  .array(esquemaDoItemLigado, { error: "Os itens ligados devem ser uma lista." })
  .max(MAXIMO_DE_ITENS_LIGADOS, { error: `Ligue até ${MAXIMO_DE_ITENS_LIGADOS} itens por pedido.` })
  .default([]);

const esquemaDeMensagem = z.object({
  texto: z
    .string({ error: "Escreva uma mensagem." })
    .trim()
    .min(1, { error: "Escreva uma mensagem." })
    .max(TAMANHO_MAXIMO_DA_MENSAGEM, {
      error: `A mensagem deve ter até ${TAMANHO_MAXIMO_DA_MENSAGEM} caracteres.`,
    }),
  anexos: esquemaDosAnexosDaMensagem,
  modo: z.enum(MODOS_DO_TURNO, { error: "Modo do pedido inválido." }).default("execucao"),
  itensLigados: esquemaDosItensLigados,
  previasAbertas: esquemaDasPreviasAbertas,
});

const MENSAGEM_DA_FILA_SEM_IMAGENS =
  "O campo `imagens` não é mais aceito: envie as imagens e os arquivos em `anexos`.";

/** Pedido para a fila: texto, modo, anexos (mesmos limites de uma mensagem) e os itens ligados. */
const esquemaDoPedidoNaFila = z.object({
  texto: z
    .string({ error: "Escreva o pedido." })
    .trim()
    .min(1, { error: "Escreva o pedido." })
    .max(TAMANHO_MAXIMO_DA_MENSAGEM, {
      error: `O pedido deve ter até ${TAMANHO_MAXIMO_DA_MENSAGEM} caracteres.`,
    }),
  modo: z.enum(MODOS_DO_TURNO, { error: "Modo do pedido inválido." }).default("execucao"),
  anexos: esquemaDosAnexosDaMensagem,
  // Recusado em vez de descartado em silêncio (`imagens` é o nome que clientes antigos usavam).
  imagens: z.array(z.unknown()).max(0, { error: MENSAGEM_DA_FILA_SEM_IMAGENS }).optional(),
  // Congelados no pedido: ele sai mais tarde com o contexto ligado na hora de enfileirar.
  itensLigados: esquemaDosItensLigados,
  previasAbertas: esquemaDasPreviasAbertas,
});

const esquemaDaResolucaoDePermissao = z.object({
  resolucao: z.enum(["permitida", "recusada"]),
});

const esquemaDeAprovacaoDoPlano = z.object({
  observacoes: z
    .string({ error: "As observações devem ser um texto." })
    .trim()
    .max(TAMANHO_MAXIMO_DA_MENSAGEM, {
      error: `As observações devem ter até ${TAMANHO_MAXIMO_DA_MENSAGEM} caracteres.`,
    })
    .default(""),
  // Opcional: ausente vale `false`. O serviço o ignora se a configuração não libera commit.
  commitarAoFinal: z
    .boolean({ error: 'A opção "Commitar ao final" deve ser verdadeira ou falsa.' })
    .default(false),
});

/** Renomear: só o nome, com a regra da criação. */
const esquemaDeRenomeacao = z.object({ nome: esquemaDoNome });

const esquemaDaPredefinicao = z.object({
  predefinicao: z.string({ error: "Predefinição desconhecida." }),
});

const esquemaDaConsultaDeEsforco = z
  .object({
    motorDoOrquestrador: esquemaDoMotor("do orquestrador").optional(),
    motorDosSubagentes: esquemaDoMotor("dos subagentes").optional(),
    modeloDoOrquestrador: esquemaDoModelo("do orquestrador"),
    modeloDosSubagentes: esquemaDoModelo("dos subagentes"),
    pasta: z.string({ error: "Escolha a pasta de trabalho." }).min(1, { error: "Escolha a pasta de trabalho." }),
  })
  .superRefine(conferirModelosDosMotoresInformados);

function responderErro(resposta: Response, erro: unknown): void {
  if (erro instanceof ErroDeOrquestracao) {
    resposta.status(STATUS_DA_ORQUESTRACAO[erro.motivo]).json({ erro: erro.message });
    return;
  }
  if (erro instanceof ErroDeFilaCheia) {
    resposta.status(409).json({ erro: erro.message });
    return;
  }
  if (erro instanceof ErroDeCaminho) {
    resposta.status(400).json({ erro: erro.message });
    return;
  }
  responderErroGenerico(resposta, erro, "[http] Erro inesperado:");
}

const rota = criarRota(responderErro);

/** Quantos Orquestradores uma conexão de eventos acompanha, no máximo. */
export const MAXIMO_DE_ORQUESTRADORES_POR_CONEXAO = 200;

/**
 * `id:desde,id:desde` → id e a última sequência que a tela já tem (0 quando
 * falta ou não é um inteiro positivo). Um id repetido vale a última vez.
 */
function lerAssinaturasDeEventos(valor: unknown): Map<string, number> {
  if (typeof valor !== "string" || valor.trim() === "") {
    throw new ErroDeOrquestracao("dados_invalidos", "Informe de quais orquestradores quer os eventos.");
  }
  const itens = valor.split(",");
  if (itens.length > MAXIMO_DE_ORQUESTRADORES_POR_CONEXAO) {
    throw new ErroDeOrquestracao(
      "dados_invalidos",
      `Acompanhe no máximo ${MAXIMO_DE_ORQUESTRADORES_POR_CONEXAO} orquestradores por conexão.`,
    );
  }
  const assinaturas = new Map<string, number>();
  for (const item of itens) {
    const separador = item.lastIndexOf(":");
    const id = (separador < 0 ? item : item.slice(0, separador)).trim();
    const desde = separador < 0 ? 0 : Number(item.slice(separador + 1));
    if (id !== "") {
      assinaturas.set(id, Number.isInteger(desde) && desde > 0 ? desde : 0);
    }
  }
  return assinaturas;
}

/**
 * Traduz o domínio para o JSON da tela. A sessão do Claude Code (`sessaoId`)
 * não sai daqui: é detalhe do motor, não interessa a quem usa a tela.
 *
 * `instrucoesAtivas` diz de onde viriam as instruções personalizadas no
 * próximo pedido (próprias, padrão global ou nenhuma), sem repetir o texto.
 * `planoPendente` diz se o último pedido terminou com um Plano à espera da
 * decisão do usuário (o cartão do chat conta isso como ocupado).
 */
function apresentarResumo(orquestrador: Orquestrador, instrucoes: InstrucoesAplicadas | null) {
  const ultimo = orquestrador.ultimoTurno;
  return {
    id: orquestrador.id,
    nome: orquestrador.nome,
    pastaDeTrabalho: orquestrador.pastaDeTrabalho.caminho,
    nomeDaPasta: orquestrador.pastaDeTrabalho.nome,
    situacao: orquestrador.situacao,
    pausa: orquestrador.pausa,
    configuracao: orquestrador.configuracao.paraDados(),
    predefinicaoCorrespondente: orquestrador.predefinicaoCorrespondente,
    instrucoesAtivas: instrucoes?.origem ?? null,
    worktree: orquestrador.worktree,
    fila: orquestrador.fila.map((pedido) => pedido.paraDados()),
    planoPendente: orquestrador.turnoComPlanoPendente !== null,
    criadoEm: orquestrador.criadoEm.toISOString(),
    totalDeTurnos: orquestrador.totalDeTurnos,
    ultimoTurno:
      ultimo === null
        ? null
        : {
            texto: ultimo.texto.slice(0, 140),
            situacao: ultimo.situacao,
            iniciadoEm: ultimo.iniciadoEm.toISOString(),
          },
  };
}

function apresentarDetalhe(orquestrador: Orquestrador, instrucoes: InstrucoesAplicadas | null) {
  return { ...apresentarResumo(orquestrador, instrucoes), turnos: orquestrador.paraDados().turnos };
}

/**
 * Quanto o Orquestrador gastou na conversa atual: a soma dos consumos medidos
 * (`consumo_do_turno_medido`) do histórico em memória. Conversas limpas ficam
 * de fora (o histórico delas está arquivado no disco). `parcial`: algum dos
 * turnos somados foi cancelado ou falhou.
 */
function apresentarConsumo(orquestrador: Orquestrador, eventos: readonly EventoRegistrado[]) {
  let uso = UsoDeTokens.vazio;
  let turnosMedidos = 0;
  let parcial = false;
  for (const evento of eventos) {
    if (evento.tipo !== "consumo_do_turno_medido") {
      continue;
    }
    uso = uso.somar(UsoDeTokens.criar(evento.consumo.principal)).somar(UsoDeTokens.criar(evento.consumo.subagentes));
    turnosMedidos += 1;
    parcial ||= evento.consumo.parcial;
  }
  return {
    id: orquestrador.id,
    nome: orquestrador.nome,
    turnosMedidos,
    parcial,
    uso: uso.paraDados(),
    indiceDeCusto: uso.indiceDeCusto(),
  };
}

function apresentarEsforcoHerdado({ orquestrador, subagentes }: EsforcoHerdadoDosPapeis) {
  return {
    orquestrador: orquestrador === null ? null : orquestrador.paraDados(),
    subagentes: subagentes === null ? null : subagentes.paraDados(),
  };
}

export function criarOrquestradoresRoutes({
  servico,
  repositorio,
  canal,
  explorador,
  anexos,
  preferencias,
  pastaRaiz,
  plataforma = "unix",
  motorExiste = ehMotorEmbutido,
  motorPadrao = async () => MOTOR_PADRAO,
  aoDesligarSubagentesProntos = () => undefined,
  modoInicial = modoInicialDoAmbiente,
  motorInicial = () => motorInicialDoAmbiente(),
  comandos,

}: Dependencias): Router {
  const rotas = Router();
  /**
   * As preferências como a tela as vê: o `modoDoApp` é sempre o efetivo; o `motorPadrao` segue sendo a escolha
   * gravada (null = Automático) e o `motorInicial` diz o motor que vale enquanto ela não existe.
   */
  const preferenciasParaATela = (atuais: PreferenciasGlobais) => ({
    ...atuais.paraDados(),
    modoDoApp: atuais.modoDoAppEfetivo(modoInicial()),
    motorInicial: motorInicial(),
  });
  const resumo = (orquestrador: Orquestrador) =>
    apresentarResumo(orquestrador, servico.instrucoesPara(orquestrador.configuracao));
  const detalhe = (orquestrador: Orquestrador) =>
    apresentarDetalhe(orquestrador, servico.instrucoesPara(orquestrador.configuracao));

  rotas.get(
    "/pastas",
    rota(async (_requisicao, resposta) => {
      resposta.json({ raiz: pastaRaiz, pastas: await explorador.listarProjetos() });
    }),
  );

  // Navega pelo computador para escolher uma pasta fora da raiz dos projetos.
  rotas.get(
    "/pastas/navegar",
    rota(async (requisicao, resposta) => {
      const caminho = typeof requisicao.query.caminho === "string" ? requisicao.query.caminho : undefined;
      // `estrito=1`: caminho digitado à mão; se não servir, responde 400 em vez de voltar à raiz.
      const estrito = requisicao.query.estrito === "1";
      resposta.json(await explorador.navegar(caminho, { estrito }));
    }),
  );

  rotas.get(
    "/orquestradores",
    rota((_requisicao, resposta) => {
      resposta.json(repositorio.listar().map(resumo));
    }),
  );

  /**
   * O consumo medido de cada Orquestrador na conversa atual, do maior índice
   * de custo para o menor. Só entra quem tem algum turno medido.
   */
  rotas.get(
    "/consumo-dos-orquestradores",
    rota((_requisicao, resposta) => {
      const consumos = repositorio
        .listar()
        .map((orquestrador) => apresentarConsumo(orquestrador, repositorio.lerEventos(orquestrador.id, 0)))
        .filter((consumo) => consumo.turnosMedidos > 0)
        .sort((a, b) => b.indiceDeCusto - a.indiceDeCusto);
      resposta.json(consumos);
    }),
  );

  rotas.post(
    "/orquestradores",
    rota(async (requisicao, resposta) => {
      const { nome, pastaDeTrabalho, ...informada } = esquemaDeCriacao.parse(requisicao.body);
      conferirMotoresExistentes(informada, motorExiste);
      // Sem motor, o Orquestrador nasce no motor padrão efetivo, não mais sempre no Claude Code (ADR-55).
      const configuracao = await comMotoresPreenchidos(informada, motorPadrao);

      // Caminho absoluto = pasta escolhida à mão pelo navegador de pastas, que
      // pode ficar fora da raiz. Relativo = veio do seletor de projetos, preso
      // à raiz por segurança.
      const pasta = path.isAbsolute(pastaDeTrabalho.trim())
        ? PastaDeTrabalho.qualquer(pastaDeTrabalho)
        : PastaDeTrabalho.dentroDe(pastaRaiz, pastaDeTrabalho);
      if (!(await explorador.existe(pasta.caminho))) {
        throw new ErroDeOrquestracao("dados_invalidos", `A pasta "${pasta.caminho}" não existe.`);
      }

      const orquestrador = await servico.criarOrquestrador({ nome, pastaDeTrabalho: pasta, configuracao });
      resposta.status(201).json(detalhe(orquestrador));
    }),
  );

  rotas.get(
    "/orquestradores/:id",
    rota((requisicao, resposta) => {
      const orquestrador = repositorio.buscarPorId(requisicao.params.id);
      if (orquestrador === null) {
        throw new ErroDeOrquestracao("nao_encontrado", "Orquestrador não encontrado.");
      }
      resposta.json(detalhe(orquestrador));
    }),
  );

  /** Troca o nome; vale também durante um pedido. Responde o detalhe, como o GET. */
  rotas.patch(
    "/orquestradores/:id",
    rota(async (requisicao, resposta) => {
      const { nome } = esquemaDeRenomeacao.parse(requisicao.body ?? {});
      const orquestrador = await servico.renomear(requisicao.params.id, nome);
      resposta.json(detalhe(orquestrador));
    }),
  );

  rotas.patch(
    "/orquestradores/:id/configuracao",
    rota(async (requisicao, resposta) => {
      const alteracoes = esquemaDaAlteracaoDaConfiguracao.parse(requisicao.body);
      conferirMotoresExistentes(alteracoes, motorExiste);
      const orquestrador = await servico.alterarConfiguracao(requisicao.params.id, alteracoes);
      resposta.json(resumo(orquestrador));
    }),
  );

  /**
   * Preferências que valem para todos os Orquestradores (instruções gerais,
   * subagentes prontos, perfis de instruções, autorrecuperação dos turnos e o
   * motor padrão dos novos) e o Modo do app (sempre o efetivo).
   */
  rotas.get(
    "/preferencias",
    rota((_requisicao, resposta) => {
      resposta.json(preferenciasParaATela(preferencias.atuais()));
    }),
  );

  /**
   * Só os campos enviados mudam. Vale a partir do próximo pedido de cada
   * Orquestrador; o `motorPadrao`, a partir do próximo Orquestrador criado.
   * Desligar um subagente pronto vale na hora: o que estiver rodando dele é
   * cancelado (`aoDesligarSubagentesProntos`).
   */
  rotas.patch(
    "/preferencias",
    rota(async (requisicao, resposta) => {
      const alteracoes = esquemaDasPreferencias.parse(requisicao.body ?? {});
      if (typeof alteracoes.motorPadrao === "string" && !motorExiste(alteracoes.motorPadrao)) {
        throw new ErroDeOrquestracao("dados_invalidos", `Motor desconhecido: ${alteracoes.motorPadrao}.`);
      }
      const semMotor = alteracoes.subagentesProntos?.find(
        (subagente) => subagente.motor !== undefined && !motorExiste(subagente.motor),
      );
      if (semMotor !== undefined) {
        throw new ErroDeOrquestracao(
          "dados_invalidos",
          `Motor desconhecido no subagente pronto "${semMotor.nome}": ${semMotor.motor}.`,
        );
      }
      const antes = preferencias.atuais();
      const novas = antes.com(alteracoes);
      await preferencias.salvar(novas);
      const desligados = subagentesProntosRecemDesligados(antes.subagentesProntos, novas.subagentesProntos);
      if (desligados.length > 0) {
        aoDesligarSubagentesProntos(desligados);
      }
      resposta.json(preferenciasParaATela(novas));
    }),
  );

  /**
   * O texto que o Orquestrador receberia: as instruções iniciais (system
   * prompt da conversa) e a mensagem de um pedido, com o bloco da
   * configuração e as instruções personalizadas que valeriam. Não salva nada.
   * A pasta segue a regra da criação: absoluta vale qualquer uma; relativa
   * fica presa à raiz dos projetos.
   */
  rotas.post(
    "/previa-do-prompt",
    rota(async (requisicao, resposta) => {
      const { configuracao: dados, pastaDeTrabalho, nome, modo } = esquemaDaPrevia.parse(requisicao.body ?? {});
      conferirMotoresExistentes(dados, motorExiste);
      const configuracao = ConfiguracaoDoOrquestrador.de(await comMotoresPreenchidos(dados, motorPadrao));
      const informada = pastaDeTrabalho?.trim() ?? "";
      const pasta =
        informada === ""
          ? PastaDeTrabalho.reconstituir("<pasta de trabalho>")
          : path.isAbsolute(informada)
            ? PastaDeTrabalho.qualquer(informada)
            : PastaDeTrabalho.dentroDe(pastaRaiz, informada);
      const nomeInformado = nome?.trim() ?? "";
      // No turno, `{{pasta}}` vira o worktree, se houver; a prévia mostra a pasta de trabalho.
      const instrucoes = aplicarVariaveis(servico.instrucoesPara(configuracao), {
        pasta: pasta.caminho,
        nome: nomeInformado === "" ? "<nome do orquestrador>" : nomeInformado,
      });
      // Com subagentes no Codex ou no Copilot (ou o Orquestrador num deles), o Orquestrador delega pela
      // ferramenta do app: a prévia mostra o texto que ele receberia.
      const subagentesProntos = servico.subagentesProntosPara(configuracao);
      const delegacaoPeloApp = precisaDeDelegacaoPeloApp(configuracao, subagentesProntos);
      resposta.json({
        instrucoesIniciais: instrucoesDoOrquestrador(pasta, delegacaoPeloApp),
        mensagem: mensagemParaOOrquestrador(
          PEDIDO_DE_EXEMPLO,
          configuracao,
          [],
          modo,
          // Cada Orquestrador tem a sua pasta de artefatos: a prévia mostra um marcador.
          "<pasta de artefatos>",
          instrucoes,
          false,
          subagentesProntos,
          plataforma,
          [],
          [],
          null,
          delegacaoPeloApp,
        ),
        origemDasInstrucoes: instrucoes?.origem ?? null,
      });
    }),
  );

  /** As predefinições de configuração disponíveis (ex.: "Modo econômico"). */
  rotas.get(
    "/predefinicoes",
    rota((_requisicao, resposta) => {
      resposta.json(PREDEFINICOES.map((predefinicao) => predefinicao.paraDados()));
    }),
  );

  /** Aplica uma predefinição; responde como o PATCH da configuração. */
  rotas.post(
    "/orquestradores/:id/configuracao/predefinicao",
    rota(async (requisicao, resposta) => {
      const { predefinicao } = esquemaDaPredefinicao.parse(requisicao.body ?? {});
      const orquestrador = await servico.aplicarPredefinicao(requisicao.params.id, predefinicao);
      resposta.json(resumo(orquestrador));
    }),
  );

  /** O esforço que cada papel herda do Claude Code da máquina quando está em "Padrão". */
  rotas.get(
    "/orquestradores/:id/esforco-herdado",
    rota(async (requisicao, resposta) => {
      resposta.json(apresentarEsforcoHerdado(await servico.esforcoHerdadoDe(requisicao.params.id)));
    }),
  );

  /** O mesmo, para o formulário de criação: modelos e pasta ainda não salvos. */
  rotas.get(
    "/esforco-herdado",
    rota(async (requisicao, resposta) => {
      const informada = esquemaDaConsultaDeEsforco.parse(requisicao.query);
      conferirMotoresExistentes(informada, motorExiste);
      const consulta = await comMotoresPreenchidos(informada, motorPadrao);
      const pasta = PastaDeTrabalho.dentroDe(pastaRaiz, consulta.pasta);
      if (!(await explorador.existe(pasta.caminho))) {
        throw new ErroDeOrquestracao("dados_invalidos", `A pasta "${pasta.caminho}" não existe.`);
      }
      const herdado = await servico.esforcoHerdadoPara({
        motorDoOrquestrador: consulta.motorDoOrquestrador,
        motorDosSubagentes: consulta.motorDosSubagentes,
        modeloDoOrquestrador: consulta.modeloDoOrquestrador,
        modeloDosSubagentes: consulta.modeloDosSubagentes,
        pastaDoProjeto: pasta.caminho,
      });
      resposta.json(apresentarEsforcoHerdado(herdado));
    }),
  );

  rotas.post(
    "/orquestradores/:id/mensagens",
    rota(async (requisicao, resposta) => {
      const { texto, anexos: anexosRecebidos, modo, itensLigados, previasAbertas } = esquemaDeMensagem.parse(
        requisicao.body,
      );
      const { turnoId, pedidoId } = await servico.enviarMensagem(
        requisicao.params.id,
        texto,
        anexosRecebidos.map((anexo) => ({
          nome: anexo.nome,
          tipoDeMidia: anexo.tipoDeMidia,
          conteudo: Buffer.from(anexo.base64, "base64"),
        })),
        modo,
        itensLigados,
        previasAbertas,
      );
      // Com o Orquestrador congelado (ADR-51), a mensagem entra na frente da fila: vem o `pedidoId` dela.
      resposta.status(202).json({ turnoId, ...(pedidoId === undefined ? {} : { pedidoId }) });
    }),
  );

  /**
   * Guarda um pedido na fila: ele sai sozinho quando o turno atual terminar
   * bem, ou com "enviar agora". Aceito com ou sem turno em andamento.
   */
  rotas.post(
    "/orquestradores/:id/fila",
    rota(async (requisicao, resposta) => {
      const { texto, modo, anexos: anexosRecebidos, itensLigados, previasAbertas } = esquemaDoPedidoNaFila.parse(
        requisicao.body ?? {},
      );
      const { pedidoId } = await servico.enfileirarPedido(
        requisicao.params.id,
        texto,
        modo,
        itensLigados,
        previasAbertas,
        null,
        anexosRecebidos.map((anexo) => ({
          nome: anexo.nome,
          tipoDeMidia: anexo.tipoDeMidia,
          conteudo: Buffer.from(anexo.base64, "base64"),
        })),
      );
      resposta.status(201).json({ pedidoId });
    }),
  );

  rotas.delete(
    "/orquestradores/:id/fila/:pedidoId",
    rota<{ id: string; pedidoId: string }>(async (requisicao, resposta) => {
      await servico.removerDaFila(requisicao.params.id, requisicao.params.pedidoId);
      resposta.status(204).end();
    }),
  );

  /** "Enviar agora": o pedido sai da fila e vira um turno, como uma mensagem. */
  rotas.post(
    "/orquestradores/:id/fila/:pedidoId/enviar",
    rota<{ id: string; pedidoId: string }>(async (requisicao, resposta) => {
      const { turnoId, pedidoId } = await servico.enviarDaFila(requisicao.params.id, requisicao.params.pedidoId);
      resposta.status(202).json({ turnoId, ...(pedidoId === undefined ? {} : { pedidoId }) });
    }),
  );

  /** Aprova o Plano pendente e já inicia o turno que o executa. */
  rotas.post(
    "/orquestradores/:id/plano/aprovar",
    rota(async (requisicao, resposta) => {
      const { observacoes, commitarAoFinal } = esquemaDeAprovacaoDoPlano.parse(requisicao.body ?? {});
      const { turnoId } = await servico.aprovarPlano(requisicao.params.id, observacoes, commitarAoFinal);
      resposta.status(202).json({ turnoId });
    }),
  );

  /** O usuário permite ou recusa o pedido de acesso a uma integração feito pelo Orquestrador. */
  rotas.post(
    "/orquestradores/:id/permissoes/:pedidoId",
    rota<{ id: string; pedidoId: string }>(async (requisicao, resposta) => {
      const lido = esquemaDaResolucaoDePermissao.safeParse(requisicao.body ?? {});
      if (!lido.success) {
        throw new ErroDeOrquestracao("dados_invalidos", 'Informe a resolução: "permitida" ou "recusada".');
      }
      const pedido = await servico.resolverPermissao(requisicao.params.id, requisicao.params.pedidoId, lido.data.resolucao);
      resposta.status(200).json({ pedido });
    }),
  );

  rotas.post(
    "/orquestradores/:id/plano/descartar",
    rota(async (requisicao, resposta) => {
      await servico.descartarPlano(requisicao.params.id);
      resposta.status(204).end();
    }),
  );

  /**
   * Conversa nova no mesmo orquestrador ("/clear"): arquiva o histórico e o
   * próximo pedido abre outra sessão do Claude Code. Sem corpo.
   */
  /**
   * Os comandos de barra do motor principal do Orquestrador: `{ motor,
   * comandos, motivo? }`. `?modo=planejamento` marca as skills como
   * indisponíveis (elas não rodam no planejamento). Motor sem comandos: lista
   * vazia com o motivo.
   */
  rotas.get(
    "/orquestradores/:id/comandos",
    rota(async (requisicao, resposta) => {
      const modo = requisicao.query.modo === "planejamento" ? "planejamento" : "execucao";
      if (comandos === undefined) {
        const orquestrador = repositorio.buscarPorId(requisicao.params.id);
        if (orquestrador === null) {
          throw new ErroDeOrquestracao("nao_encontrado", "Orquestrador não encontrado.");
        }
        resposta.json({ motor: orquestrador.configuracao.motorDoOrquestrador, comandos: [] });
        return;
      }
      resposta.json(await comandos.listar(requisicao.params.id, modo));
    }),
  );

  rotas.post(
    "/orquestradores/:id/conversa/limpar",
    rota(async (requisicao, resposta) => {
      const orquestrador = await servico.limparConversa(requisicao.params.id);
      resposta.json(resumo(orquestrador));
    }),
  );

  rotas.post(
    "/orquestradores/:id/cancelar",
    rota(async (requisicao, resposta) => {
      await servico.cancelar(requisicao.params.id);
      resposta.status(202).json({ cancelando: true });
    }),
  );

  /**
   * Pausa o pedido em andamento (ADR-51): congela os processos no Mac e no
   * Linux; no Windows, encerra e continua depois numa retomada. 409 sem pedido
   * em andamento ou já pausado.
   */
  rotas.post(
    "/orquestradores/:id/pausar",
    rota(async (requisicao, resposta) => {
      const pausa = await servico.pausar(requisicao.params.id);
      resposta.status(202).json({ pausa });
    }),
  );

  /** Tira da pausa: segue o mesmo processo (congelado) ou abre o turno de continuação (retomada). 409 se não está pausado. */
  rotas.post(
    "/orquestradores/:id/continuar",
    rota(async (requisicao, resposta) => {
      const { modo } = await servico.continuar(requisicao.params.id);
      resposta.status(202).json({ modo });
    }),
  );

  rotas.delete(
    "/orquestradores/:id",
    rota(async (requisicao, resposta) => {
      await servico.remover(requisicao.params.id);
      resposta.status(204).end();
    }),
  );

  /**
   * O arquivo anexado a uma mensagem: a imagem inline, para as miniaturas do
   * terminal; o documento sempre como download (`enviarAnexo`).
   */
  rotas.get(
    "/orquestradores/:id/anexos/:arquivo",
    rota<{ id: string; arquivo: string }>((requisicao, resposta) => {
      const { id, arquivo } = requisicao.params;
      // Só nomes gerados por nós: nada de "..\" escapando da pasta de anexos.
      if (repositorio.buscarPorId(id) === null || !ehNomeDeAnexoValido(arquivo)) {
        throw new ErroDeOrquestracao("nao_encontrado", "Anexo não encontrado.");
      }
      enviarAnexo(resposta, arquivo, anexos.caminhoDe(id, arquivo));
    }),
  );

  /**
   * Eventos ao vivo (Server-Sent Events) de vários Orquestradores numa conexão
   * só: `?orquestradores=<id>:<desde>,<id>:<desde>`. Para cada um, reenvia o
   * histórico depois de `desde` (0 ou ausente: tudo, que é como a tela
   * reconstrói uma conversa antiga) e segue com os eventos novos. Cada
   * mensagem leva o id do seu Orquestrador.
   *
   * Uma conexão para todos os terminais, e não uma por terminal: o navegador
   * abre no máximo 6 conexões HTTP/1.1 com o mesmo servidor, e cada SSE ocupa
   * uma para sempre. Com uma por terminal, 4 terminais mais o chat e os
   * artefatos esgotavam o limite e todo pedido da tela ficava parado na fila.
   *
   * Sem `id:` nas mensagens (um único Last-Event-ID não serve para vários
   * históricos): quando a conexão cai, a tela a recria com as sequências que
   * já tem. Ids que não existem são ignorados.
   */
  rotas.get(
    "/eventos-dos-orquestradores",
    rota((requisicao, resposta) => {
      const assinaturas = lerAssinaturasDeEventos(requisicao.query.orquestradores);

      resposta.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      resposta.write("retry: 3000\n\n");

      const cancelamentos: (() => void)[] = [];
      for (const [orquestradorId, desde] of assinaturas) {
        if (repositorio.buscarPorId(orquestradorId) === null) {
          continue;
        }
        let ultimaSequencia = desde;
        const enviar = (evento: EventoRegistrado): void => {
          if (evento.sequencia <= ultimaSequencia) {
            return;
          }
          ultimaSequencia = evento.sequencia;
          resposta.write(`data: ${JSON.stringify({ orquestradorId, evento })}\n\n`);
        };

        // Leitura do histórico e assinatura acontecem no mesmo tick: nenhum
        // evento novo consegue cair entre as duas.
        for (const evento of repositorio.lerEventos(orquestradorId, ultimaSequencia)) {
          enviar(evento);
        }
        // Sinais de vida vão como outro tipo de evento SSE: não entram na
        // sequência do histórico.
        cancelamentos.push(
          canal.assinar(orquestradorId, {
            aoEvento: enviar,
            aoSinal: (sinal) => resposta.write(`event: sinal\ndata: ${JSON.stringify({ orquestradorId, sinal })}\n\n`),
            // Avisos passageiros (confirmação de escrita das integrações): `data` = { orquestradorId, ...dados }.
            aoAviso: (nome, dados) =>
              resposta.write(`event: ${nome}\ndata: ${JSON.stringify({ orquestradorId, ...(dados as object) })}\n\n`),
          }),
        );
      }

      // Comentário periódico: mantém a conexão viva através de proxies e antivírus.
      const batimento = setInterval(() => resposta.write(": ping\n\n"), 25_000);
      requisicao.on("close", () => {
        clearInterval(batimento);
        for (const cancelar of cancelamentos) {
          cancelar();
        }
      });
    }),
  );

  return rotas;
}
