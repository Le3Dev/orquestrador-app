/**
 * Ponte com a instalação e a entrada das IAs do app desktop (`window.electron.motoresDoComputador`,
 * electron/preload.js e electron/instalacaoDosMotores.js): instala o Claude (Claude Code) ou o ChatGPT
 * (Codex) pelo instalador oficial e abre a entrada na conta no navegador, sem terminal. Fora do app
 * desktop a ponte não existe e as operações lançam `ErroDosMotoresDoComputador` com o código "indisponivel".
 */

/** As duas IAs que o app instala e conecta sozinho: "claude" (Claude Code) e "codex" (ChatGPT). */
export type MotorDoComputador = "claude" | "codex";

export interface SituacaoDoMotorNoComputador {
  instalado: boolean;
  /** null quando não deu para saber (o status não respondeu) ou quando não está instalado. */
  logado: boolean | null;
  versao?: string;
}

export interface ProgressoDaInstalacao {
  etapa: string;
  porcentagem?: number;
}

/** O código vem do app (electron/instalacaoDosMotores.js) ou é "indisponivel" fora dele. */
export type CodigoDoErroDosMotores =
  | "indisponivel"
  | "motor-desconhecido"
  | "nao-instalado"
  | "falha-ao-instalar"
  | "falha-no-login"
  | "sem-assinatura"
  | "cancelado"
  | "tempo-esgotado"
  | "ocupado"
  | "erro";

export class ErroDosMotoresDoComputador extends Error {
  constructor(
    readonly codigo: CodigoDoErroDosMotores,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = "ErroDosMotoresDoComputador";
  }
}

type RespostaDaPonte<T> = ({ ok: true } & T) | { ok: false; codigo: string; mensagem: string };

interface ProgressoDaPonte {
  motor: string;
  etapa: string;
  porcentagem?: number;
  endereco?: string;
}

interface PonteDosMotores {
  situacao: (motor: MotorDoComputador) => Promise<RespostaDaPonte<SituacaoDoMotorNoComputador & { caminho?: string }>>;
  instalar: (motor: MotorDoComputador) => Promise<RespostaDaPonte<{ caminho: string }>>;
  entrar: (motor: MotorDoComputador) => Promise<RespostaDaPonte<object>>;
  cancelarEntrada: (motor: MotorDoComputador) => Promise<boolean>;
  aoProgredir: (callback: (progresso: ProgressoDaPonte) => void) => () => void;
}

const CODIGOS: readonly CodigoDoErroDosMotores[] = [
  "motor-desconhecido",
  "nao-instalado",
  "falha-ao-instalar",
  "falha-no-login",
  "sem-assinatura",
  "cancelado",
  "tempo-esgotado",
  "ocupado",
];

/** A ponte, ou nulo fora do app desktop (e no app antigo, que não a expõe). */
function ponte(): PonteDosMotores | null {
  if (typeof window === "undefined") {
    return null;
  }
  const electron = (window as unknown as { electron?: { desktop?: boolean; motoresDoComputador?: PonteDosMotores } })
    .electron;
  return electron?.desktop === true && electron.motoresDoComputador !== undefined ? electron.motoresDoComputador : null;
}

/** Se o app desktop sabe instalar e conectar as IAs (no navegador comum, não). */
export function motoresDoComputadorDisponiveis(): boolean {
  return ponte() !== null;
}

function exigirPonte(): PonteDosMotores {
  const atual = ponte();
  if (atual === null) {
    throw new ErroDosMotoresDoComputador("indisponivel", "Isso só funciona no app instalado no computador.");
  }
  return atual;
}

async function chamar<T>(acao: () => Promise<RespostaDaPonte<T>>, contexto: string): Promise<{ ok: true } & T> {
  let resposta: RespostaDaPonte<T>;
  try {
    resposta = await acao();
  } catch (falha) {
    throw new ErroDosMotoresDoComputador("erro", `${contexto}: ${falha instanceof Error ? falha.message : String(falha)}`);
  }
  if (!resposta.ok) {
    const codigo = CODIGOS.find((conhecido) => conhecido === resposta.codigo) ?? "erro";
    throw new ErroDosMotoresDoComputador(codigo, resposta.mensagem);
  }
  return resposta;
}

/** Se a IA está instalada neste computador, se a conta está conectada e a versão. */
export async function situacaoDoMotor(motor: MotorDoComputador): Promise<SituacaoDoMotorNoComputador> {
  const ligada = exigirPonte();
  const resposta = await chamar(() => ligada.situacao(motor), "Não deu para verificar a IA");
  return {
    instalado: resposta.instalado,
    logado: resposta.logado,
    ...(resposta.versao !== undefined ? { versao: resposta.versao } : {}),
  };
}

/** Instala a IA pelo instalador oficial (sem administrador). O progresso chega por `aoProgredirInstalacao`. */
export async function instalarMotor(motor: MotorDoComputador): Promise<void> {
  const ligada = exigirPonte();
  await chamar(() => ligada.instalar(motor), "Não deu para instalar");
}

/** Abre a entrada na conta no navegador e espera concluir. Lança "cancelado", "sem-assinatura" etc. */
export async function entrarNoMotor(motor: MotorDoComputador): Promise<void> {
  const ligada = exigirPonte();
  await chamar(() => ligada.entrar(motor), "Não deu para entrar");
}

/** Interrompe a entrada em andamento (devolve false se não havia nenhuma). */
export async function cancelarEntradaNoMotor(motor: MotorDoComputador): Promise<boolean> {
  const ligada = ponte();
  return ligada === null ? false : ligada.cancelarEntrada(motor);
}

/** Cada etapa da instalação (sem os avisos de endereço da entrada). Devolve o cancelamento da escuta. */
export function aoProgredirInstalacao(callback: (progresso: ProgressoDaInstalacao) => void): () => void {
  const ligada = ponte();
  if (ligada === null) {
    return () => undefined;
  }
  return ligada.aoProgredir((progresso) => {
    if (progresso.endereco !== undefined) {
      return;
    }
    callback(progresso.porcentagem === undefined ? { etapa: progresso.etapa } : { etapa: progresso.etapa, porcentagem: progresso.porcentagem });
  });
}
