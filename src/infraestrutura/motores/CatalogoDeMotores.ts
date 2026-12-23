import { ehMotorEmbutido, Motor, MOTORES_EMBUTIDOS, MotorEmbutido, nomeCurtoDoMotor, rotuloDoMotor } from "../../orquestracao/Motor";
import { AgenteParaOPerfil } from "../acp/PerfilAcpGenerico";
import { VerificadorDeAgenteAcp } from "../acp/VerificadorDeAgenteAcp";
import { ExecutorDeComandoCurto, executarComandoCurto } from "./ExecucaoCurtaDeCli";
import { procurarExecutavel } from "./ExecutavelDoCli";

/** O estado de um motor nesta máquina, como a tela o mostra (`GET /motores`). */
export interface SituacaoDoMotor {
  /** O id: um embutido ou o de um agente ACP cadastrado. */
  motor: Motor;
  /** "Antigravity CLI"; num agente cadastrado, o nome dele. */
  rotulo: string;
  /** "Antigravity"; num agente cadastrado, o nome dele. */
  nomeCurto: string;
  tipo: "embutido" | "acp";
  instalado: boolean;
  versao: string | null;
  caminho: string | null;
  /** Nulo quando não deu para saber sem gastar cota (ou o CLI nem está instalado). */
  logado: boolean | null;
  /** O que o usuário precisa fazer ou o que deu errado, em português; nulo quando está tudo certo. */
  mensagem: string | null;
  /** O que rodar num terminal para entrar ("codex login"); num agente cadastrado, o "como entrar" dele. */
  comandoDeLogin: string | null;
  /** Se o motor usa os modelos do Claude (fable, opus, sonnet, haiku): só o Claude Code. */
  aceitaModelosClaude: boolean;
}

/** Se o usuário está logado no Copilot: o CLI não tem comando de status, então o app abre uma sessão ACP sem enviar prompt. */
export type VerificadorDeLogin = (executavel: string) => Promise<boolean | null>;

/** Um agente cadastrado como o catálogo o vê (o `AgenteAcp` serve). */
export type AgenteNoCatalogo = AgenteParaOPerfil;

export interface DependenciasDoCatalogo {
  /** O nome (procurado no `PATH`) ou o caminho de cada CLI embutido. */
  caminhos: Readonly<Record<MotorEmbutido, string>>;
  /** Os agentes ACP cadastrados, lidos a cada consulta, já na ordem da tela (por nome). */
  agentesCadastrados?: () => readonly AgenteNoCatalogo[];
  ambiente?: NodeJS.ProcessEnv;
  executar?: ExecutorDeComandoCurto;
  procurar?: (nomeOuCaminho: string) => string | null;
  /** Só o do Copilot e o do Antigravity: o Claude Code e o Codex têm comando de status. */
  verificarLoginDoCopilot?: VerificadorDeLogin;
  verificarLoginDoAntigravity?: VerificadorDeLogin;
  /** Conversa curta com um agente cadastrado (versão e login pelo ACP); sem ela, só se o comando existe. */
  verificarAgenteAcp?: VerificadorDeAgenteAcp;
  /** Por quanto tempo uma consulta vale; as seguintes devolvem a mesma resposta. */
  validadeMs?: number;
  agora?: () => number;
}

const LIMITE_DO_COMANDO_MS = 15_000;
export const VALIDADE_DO_CATALOGO_MS = 60_000;

const COMO_INSTALAR: Readonly<Record<MotorEmbutido, string>> = {
  "claude-code": "Instale o Claude Code (npm install -g @anthropic-ai/claude-code) e rode `claude` uma vez para entrar.",
  // Instalador oficial (https://developers.openai.com/codex/cli): sem administrador, na pasta do usuário.
  codex:
    "Instale o Codex pelo instalador oficial (Windows, no PowerShell: `irm https://chatgpt.com/codex/install.ps1 | iex`; " +
    "Mac e Linux: `curl -fsSL https://chatgpt.com/codex/install.sh | sh`) e rode `codex login` para entrar.",
  copilot: "Instale o GitHub Copilot CLI (npm install -g @github/copilot) e rode `copilot login` para entrar.",
  antigravity: "Instale o Antigravity CLI (no PowerShell: irm https://antigravity.google/cli/install.ps1 | iex) e rode `agy` uma vez para entrar (login com o Google) ou defina GEMINI_API_KEY.",
};

const COMO_ENTRAR: Readonly<Record<MotorEmbutido, string>> = {
  "claude-code": "Entre no Claude Code: rode `claude` no terminal e use /login.",
  codex: "Entre no Codex: rode `codex login` no terminal.",
  copilot: "Entre no GitHub Copilot CLI: rode `copilot login` no terminal.",
  antigravity: "Entre no Antigravity CLI: rode `agy` no terminal e escolha o login com o Google, ou defina GEMINI_API_KEY.",
};

/** O que rodar num terminal para entrar em cada embutido (o botão "Entrar" da tela). */
const COMANDO_DE_LOGIN: Readonly<Record<MotorEmbutido, string>> = {
  "claude-code": "claude",
  codex: "codex login",
  copilot: "copilot login",
  antigravity: "agy",
};

/** O número de versão no que o `--version` escreve ("codex-cli 0.169.0", "GitHub Copilot CLI 1.0.83."). */
export function versaoNaSaida(saida: string): string | null {
  return /\d+\.\d+\.\d+(?:-[\w.]+)?/.exec(saida)?.[0] ?? null;
}

/** O que identifica a consulta de um agente: mudou o comando ou os argumentos, a resposta guardada não vale. */
function impressaoDoAgente(agente: AgenteNoCatalogo): string {
  return JSON.stringify([agente.comando, agente.argumentos]);
}

type ConsultaDoAgente = Pick<SituacaoDoMotor, "instalado" | "versao" | "caminho" | "logado" | "mensagem">;

/**
 * Quais CLIs dos motores estão instalados (caminho e versão) e se estão logados:
 * os quatro embutidos, na ordem, e depois os agentes ACP cadastrados, por nome.
 *
 * Só consulta, sem gastar cota: `--version` em todos os embutidos; para o login,
 * `claude auth status`, `codex login status` e, no Copilot e no Antigravity (que não
 * têm comando de status), uma sessão ACP aberta e fechada sem prompt. Num
 * agente cadastrado, o comando procurado no `PATH` e uma conversa ACP curta
 * (`initialize` e `session/new` sem prompt), que dá a versão e o login. O app
 * nunca lê nem guarda o login: quem o guarda é cada CLI. A resposta vale
 * `validadeMs` (a de um agente, enquanto o comando dele não mudar); chamadas
 * simultâneas dividem a mesma consulta. `testar` refaz a de um motor só.
 */
export class CatalogoDeMotores {
  private readonly executar: ExecutorDeComandoCurto;
  private readonly procurar: (nomeOuCaminho: string) => string | null;
  private readonly validadeMs: number;
  private readonly agora: () => number;
  private emCache: { em: number; situacoes: SituacaoDoMotor[] } | null = null;
  private consultando: Promise<SituacaoDoMotor[]> | null = null;
  private readonly agentesEmCache = new Map<string, { em: number; impressao: string; consulta: ConsultaDoAgente }>();
  private readonly agentesConsultando = new Map<string, { impressao: string; consulta: Promise<ConsultaDoAgente> }>();

  constructor(private readonly dependencias: DependenciasDoCatalogo) {
    this.executar = dependencias.executar ?? executarComandoCurto;
    this.procurar = dependencias.procurar ?? ((nome) => procurarExecutavel(nome, { ambiente: dependencias.ambiente ?? process.env }));
    this.validadeMs = dependencias.validadeMs ?? VALIDADE_DO_CATALOGO_MS;
    this.agora = dependencias.agora ?? Date.now;
  }

  /** A situação dos motores: os embutidos na ordem de `MOTORES_EMBUTIDOS`, depois os cadastrados. `renovar` ignora a resposta guardada. */
  async listar(renovar = false): Promise<SituacaoDoMotor[]> {
    const agentes = this.agentesCadastrados();
    const [embutidos, cadastrados] = await Promise.all([
      this.listarEmbutidos(renovar),
      Promise.all(agentes.map((agente) => this.situacaoDoAgente(agente, renovar))),
    ]);
    return [...embutidos, ...cadastrados];
  }

  async situacaoDe(motor: Motor): Promise<SituacaoDoMotor | null> {
    const situacoes = await this.listar();
    return situacoes.find((situacao) => situacao.motor === motor) ?? null;
  }

  /**
   * A situação de um motor só, consultada agora (sem a resposta guardada, que
   * passa a ser esta) e sem gastar cota; nulo se o motor não existe.
   */
  async testar(motor: Motor): Promise<SituacaoDoMotor | null> {
    if (ehMotorEmbutido(motor)) {
      const situacao = await this.consultarEmbutido(motor);
      if (this.emCache !== null) {
        this.emCache = {
          ...this.emCache,
          situacoes: this.emCache.situacoes.map((guardada) => (guardada.motor === motor ? situacao : guardada)),
        };
      }
      return situacao;
    }
    const agente = this.agentesCadastrados().find((cadastrado) => cadastrado.id === motor);
    return agente === undefined ? null : this.situacaoDoAgente(agente, true);
  }

  /** Descarta a resposta guardada (depois de o usuário instalar ou entrar). */
  invalidar(): void {
    this.emCache = null;
    this.agentesEmCache.clear();
  }

  private agentesCadastrados(): readonly AgenteNoCatalogo[] {
    return this.dependencias.agentesCadastrados?.() ?? [];
  }

  private listarEmbutidos(renovar: boolean): Promise<SituacaoDoMotor[]> {
    if (!renovar && this.emCache !== null && this.agora() - this.emCache.em < this.validadeMs) {
      return Promise.resolve(this.emCache.situacoes);
    }
    this.consultando ??= Promise.all(MOTORES_EMBUTIDOS.map((motor) => this.consultarEmbutido(motor)))
      .then((situacoes) => {
        this.emCache = { em: this.agora(), situacoes };
        return situacoes;
      })
      .finally(() => {
        this.consultando = null;
      });
    return this.consultando;
  }

  private comoEmbutido(motor: MotorEmbutido, consulta: ConsultaDoAgente): SituacaoDoMotor {
    return {
      motor,
      rotulo: rotuloDoMotor(motor),
      nomeCurto: nomeCurtoDoMotor(motor),
      tipo: "embutido",
      ...consulta,
      comandoDeLogin: COMANDO_DE_LOGIN[motor],
      aceitaModelosClaude: motor === "claude-code",
    };
  }

  private async consultarEmbutido(motor: MotorEmbutido): Promise<SituacaoDoMotor> {
    const rotulo = rotuloDoMotor(motor);
    const caminho = this.procurar(this.dependencias.caminhos[motor]);
    if (caminho === null) {
      return this.comoEmbutido(motor, { instalado: false, versao: null, caminho: null, logado: null, mensagem: COMO_INSTALAR[motor] });
    }
    const ambiente = this.dependencias.ambiente ?? process.env;
    const opcoes = { ambiente, limiteMs: LIMITE_DO_COMANDO_MS };
    try {
      const versao = await this.executar(caminho, ["--version"], opcoes);
      if (versao.falhaAoIniciar !== null || (versao.codigoDeSaida !== 0 && versao.saida === "")) {
        return this.comoEmbutido(motor, {
          instalado: false,
          versao: null,
          caminho,
          logado: null,
          mensagem: `Não foi possível executar o ${rotulo} em "${caminho}"${versao.falhaAoIniciar === null ? "" : ` (${versao.falhaAoIniciar})`}. Reinstale-o ou confira o caminho.`,
        });
      }
      const logado = await this.consultarLogin(motor, caminho, opcoes);
      return this.comoEmbutido(motor, {
        instalado: true,
        versao: versaoNaSaida(versao.saida),
        caminho,
        logado,
        mensagem: logado === false ? COMO_ENTRAR[motor] : null,
      });
    } catch (erro) {
      return this.comoEmbutido(motor, {
        instalado: true,
        versao: null,
        caminho,
        logado: null,
        mensagem: `Não foi possível consultar o ${rotulo}: ${erro instanceof Error ? erro.message : String(erro)}`,
      });
    }
  }

  /** Verdadeiro/falso quando o CLI diz; nulo quando não dá para saber. */
  private async consultarLogin(
    motor: MotorEmbutido,
    caminho: string,
    opcoes: { ambiente: NodeJS.ProcessEnv; limiteMs: number },
  ): Promise<boolean | null> {
    switch (motor) {
      case "claude-code": {
        const saida = await this.executar(caminho, ["auth", "status"], opcoes);
        if (saida.falhaAoIniciar !== null || saida.tempoEsgotado) {
          return null;
        }
        try {
          const lido: unknown = JSON.parse(saida.saida);
          if (typeof lido === "object" && lido !== null && typeof (lido as { loggedIn?: unknown }).loggedIn === "boolean") {
            return (lido as { loggedIn: boolean }).loggedIn;
          }
        } catch {
          // Versão sem JSON: vale o código de saída.
        }
        return saida.codigoDeSaida === 0 ? true : null;
      }
      case "codex": {
        const saida = await this.executar(caminho, ["login", "status"], opcoes);
        if (saida.falhaAoIniciar !== null || saida.tempoEsgotado) {
          return null;
        }
        if (saida.codigoDeSaida === 0) {
          return true;
        }
        return /not logged in/i.test(`${saida.saida}\n${saida.erro}`) ? false : null;
      }
      case "copilot":
        return this.dependencias.verificarLoginDoCopilot === undefined ? null : this.dependencias.verificarLoginDoCopilot(caminho);
      case "antigravity":
        return this.dependencias.verificarLoginDoAntigravity === undefined ? null : this.dependencias.verificarLoginDoAntigravity(caminho);
    }
  }

  // ── Agentes cadastrados ─────────────────────────────────────────────────

  /** Nome, login e instruções vêm sempre do cadastro atual; só a consulta ao processo é guardada. */
  private async situacaoDoAgente(agente: AgenteNoCatalogo, renovar: boolean): Promise<SituacaoDoMotor> {
    const consulta = await this.consultaDoAgente(agente, renovar);
    return {
      motor: agente.id,
      rotulo: agente.nome,
      nomeCurto: agente.nome,
      tipo: "acp",
      ...consulta,
      comandoDeLogin: agente.comoEntrar,
      aceitaModelosClaude: false,
    };
  }

  private consultaDoAgente(agente: AgenteNoCatalogo, renovar: boolean): Promise<ConsultaDoAgente> {
    const impressao = impressaoDoAgente(agente);
    const guardada = this.agentesEmCache.get(agente.id);
    if (!renovar && guardada !== undefined && guardada.impressao === impressao && this.agora() - guardada.em < this.validadeMs) {
      return Promise.resolve(guardada.consulta);
    }
    const andamento = this.agentesConsultando.get(agente.id);
    if (andamento !== undefined && andamento.impressao === impressao) {
      return andamento.consulta;
    }
    const consulta = this.consultarAgente(agente)
      .then((resultado) => {
        this.agentesEmCache.set(agente.id, { em: this.agora(), impressao, consulta: resultado });
        return resultado;
      })
      .finally(() => {
        if (this.agentesConsultando.get(agente.id)?.consulta === consulta) {
          this.agentesConsultando.delete(agente.id);
        }
      });
    this.agentesConsultando.set(agente.id, { impressao, consulta });
    return consulta;
  }

  private async consultarAgente(agente: AgenteNoCatalogo): Promise<ConsultaDoAgente> {
    const caminho = this.procurar(agente.comando);
    if (caminho === null) {
      return {
        instalado: false,
        versao: null,
        caminho: null,
        logado: null,
        mensagem:
          agente.comoInstalar === null
            ? `O comando "${agente.comando}" não foi encontrado nesta máquina. Instale o ${agente.nome} ou confira o comando no cadastro.`
            : `Instale o ${agente.nome} (${agente.comoInstalar}) e teste de novo.`,
      };
    }
    const verificar = this.dependencias.verificarAgenteAcp;
    if (verificar === undefined) {
      return { instalado: true, versao: null, caminho, logado: null, mensagem: null };
    }
    try {
      const { versao, logado, erro } = await verificar(caminho, agente);
      const mensagem =
        logado === false
          ? agente.comoEntrar === null
            ? `Entre no ${agente.nome} (veja a documentação dele) e teste de novo.`
            : `Entre no ${agente.nome}: rode \`${agente.comoEntrar}\` no terminal.`
          : erro === null
            ? null
            : `Não foi possível conversar com o ${agente.nome} pelo ACP: ${erro}. Confira o comando e os argumentos no cadastro.`;
      return { instalado: true, versao, caminho, logado, mensagem };
    } catch (erro) {
      return {
        instalado: true,
        versao: null,
        caminho,
        logado: null,
        mensagem: `Não foi possível consultar o ${agente.nome}: ${erro instanceof Error ? erro.message : String(erro)}`,
      };
    }
  }
}
