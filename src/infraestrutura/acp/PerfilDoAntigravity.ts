import { EsforcoDeRaciocinio } from "../../orquestracao/EsforcoDeRaciocinio";
import { FERRAMENTA_DE_DELEGACAO } from "../../orquestracao/InstrucoesDoOrquestrador";
import { ehFerramentaComONome, tituloTrazAFerramenta } from "./AdaptadorDeEventosAcp";
import { CODIGO_DE_AUTENTICACAO_ACP } from "./FachadaAcp";
import { PerfilAcp } from "./PerfilAcp";

/** Os níveis de esforço (`--effort`, opção de sessão `thought_level`) do Antigravity CLI. */
export type NivelDeEsforcoDoAntigravity = "low" | "medium" | "high" | "xhigh" | "max";

/**
 * Adaptador do Esforço de Raciocínio para o nível do `agy`
 * (https://antigravity.google/docs/cli/reference/). `padrao` não define nada.
 * Hoje o nível NÃO é entregue ao `agy acp`: a doc do ACP
 * (https://antigravity.google/docs/cli/acp/) não confirma que o subcomando aceite
 * `--effort`; a tabela fica pronta para quando for confirmado.
 */
const NIVEL_DE_ESFORCO_DO_ANTIGRAVITY: Readonly<Record<EsforcoDeRaciocinio, NivelDeEsforcoDoAntigravity | null>> = {
  padrao: null,
  baixo: "low",
  medio: "medium",
  alto: "high",
  extra_alto: "xhigh",
  maximo: "max",
  ultracode: "max",
};

export function nivelDeEsforcoDoAntigravity(esforco: EsforcoDeRaciocinio): NivelDeEsforcoDoAntigravity | null {
  return NIVEL_DE_ESFORCO_DO_ANTIGRAVITY[esforco];
}

export interface OpcoesDoPerfilDoAntigravity {
  /** Os nomes das ferramentas do servidor MCP do app, para reconhecer as chamadas dele. Padrão: a delegação. */
  ferramentasDoApp?: readonly string[];
}

/**
 * O Antigravity CLI (Google) como agente ACP: `agy acp`
 * (https://antigravity.google/docs/cli/acp/).
 *
 * - Sem flags: a doc do `agy acp` só mostra `agy acp [flags]`, sem listar `--model`,
 *   `--effort`, `--settings` nem `--add-dir` para o subcomando. O que não está confirmado
 *   fica de fora (pendência): o modelo e o esforço do papel seguem os do próprio CLI,
 *   e a pasta de artefatos/anexos depende das permissões do CLI.
 * - Nunca `--dangerously-skip-permissions`: o CLI pergunta ao app
 *   (`session/request_permission`) e a política do app decide.
 * - O servidor MCP do app vai só pelo `session/new`, quando o agente anuncia HTTP
 *   (`mcpSoComHttpAnunciado`). RISCO: o `agy` limita cada chamada de ferramenta MCP a
 *   180 s por padrão (`timeoutSeconds`, `-1` desliga, em `~/.gemini/config/mcp_config.json`),
 *   e `delegar_subtarefas` espera subagentes por minutos; sem confirmação de um
 *   arquivo/flag de MCP para o `acp`, o limite do usuário vale. Com a confirmação, trocar
 *   por `mcpPorArquivo` com `timeoutSeconds: -1`.
 * - Segunda barreira (`permissions.deny` do CLI): sem forma confirmada de passá-la por sessão
 *   (não há variável de ambiente para as configurações do sistema); a política do app é a barreira.
 */
export function criarPerfilDoAntigravity(executavel: string | (() => string), opcoes: OpcoesDoPerfilDoAntigravity = {}): PerfilAcp {
  const ferramentasDoApp = opcoes.ferramentasDoApp ?? [FERRAMENTA_DE_DELEGACAO];
  return {
    motor: "antigravity",
    nomeDoCli: "Antigravity CLI",
    comoEntrar: "agy (login com o Google) ou defina GEMINI_API_KEY",
    comoInstalar: "irm https://antigravity.google/cli/install.ps1 | iex (instalador oficial do Antigravity CLI)",
    comando: () => ({
      // Resolvido a cada turno: quem instala o CLI com o app aberto não precisa reiniciá-lo.
      executavel: typeof executavel === "function" ? executavel() : executavel,
      argumentosIniciais: ["acp"],
    }),
    argumentosDoTurno: () => [],
    ambiente: (base) => ({ ...base, NO_COLOR: "1" }),
    ehFerramentaDoApp: (chamada) =>
      chamada.tipo === "other" && (ehFerramentaComONome(chamada, ferramentasDoApp) || tituloTrazAFerramenta(chamada.titulo, ferramentasDoApp)),
    mcpSoComHttpAnunciado: true,
    ehFaltaDeLogin: (mensagem, codigo) =>
      codigo === CODIGO_DE_AUTENTICACAO_ACP && /authentication required|api key is missing|not (?:logged|signed)|log ?in|sign ?in/i.test(mensagem),
  };
}
