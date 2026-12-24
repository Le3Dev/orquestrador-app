/**
 * Um agente ACP conhecido, pronto para cadastrar: o comando que o põe a falar
 * ACP por stdio, como instalá-lo e como entrar nele. Objeto de valor, imutável.
 * Serve só de ponto de partida: o cadastro copia os campos, e o usuário pode
 * ajustá-los.
 */
export interface ModeloProntoDeAgente {
  readonly chave: string;
  readonly nome: string;
  readonly comando: string;
  readonly argumentos: readonly string[];
  readonly comoInstalar: string;
  /** O que rodar num terminal para entrar no agente; nulo quando a doc não diz. */
  readonly comoEntrar: string | null;
  /** A página da documentação oficial de onde vieram o comando e as instruções. */
  readonly site: string;
}

/**
 * Como instalar o Goose: o script da documentação oficial de cada sistema. O
 * `curl … | bash` não roda no PowerShell; no Windows vale o `download_cli.ps1`.
 */
export function comoInstalarOGoose(plataforma: NodeJS.Platform = process.platform): string {
  return plataforma === "win32"
    ? 'Invoke-WebRequest -Uri "https://raw.githubusercontent.com/aaif-goose/goose/main/download_cli.ps1" -OutFile "download_cli.ps1"; .\\download_cli.ps1'
    : "curl -fsSL https://github.com/aaif-goose/goose/releases/download/stable/download_cli.sh | bash";
}

function congelar(modelo: ModeloProntoDeAgente): ModeloProntoDeAgente {
  return Object.freeze({ ...modelo, argumentos: Object.freeze([...modelo.argumentos]) });
}

/**
 * Os agentes ACP conhecidos, só com o que a documentação oficial de cada um
 * confirma (consultada em novembro de 2026):
 *
 * - Qwen Code: `qwen --acp` e `npm install -g @qwen-code/qwen-code`; para entrar,
 *   `qwen` e o comando `/auth` (qwenlm.github.io/qwen-code-docs, integração com o Zed e autenticação).
 * - OpenCode: `opencode acp`, `npm install -g @opencode/cli` e `opencode auth login`
 *   (opencode.ai/docs/acp e opencode.ai/docs).
 * - Goose: `goose acp`, o script de instalação do CLI (no Windows, o
 *   `download_cli.ps1` pelo PowerShell; nos outros, o `download_cli.sh`) e
 *   `goose configure` (goose-docs.ai, guia dos clientes ACP e instalação).
 * - Kimi Code CLI: `kimi acp`, `npm install -g @moonshot-ai/kimi-code`; para entrar,
 *   `kimi` e o comando `/login` (kimi.com/code/docs, referência do `kimi acp` e início rápido).
 * - Augment Auggie: `auggie --acp`, `npm install -g @augmentcode/auggie` e
 *   `auggie auth login` (docs.augmentcode.com, clientes ACP, instalação e referência do CLI).
 */
export const MODELOS_PRONTOS_DE_AGENTES: readonly ModeloProntoDeAgente[] = Object.freeze(
  [
    {
      chave: "qwen-code",
      nome: "Qwen Code",
      comando: "qwen",
      argumentos: ["--acp"],
      comoInstalar: "npm install -g @qwen-code/qwen-code",
      comoEntrar: "qwen",
      site: "https://qwenlm.github.io/qwen-code-docs/en/users/integration-zed",
    },
    {
      chave: "opencode",
      nome: "OpenCode",
      comando: "opencode",
      argumentos: ["acp"],
      comoInstalar: "npm install -g @opencode/cli",
      comoEntrar: "opencode auth login",
      site: "https://opencode.ai/docs/acp",
    },
    {
      chave: "goose",
      nome: "Goose",
      comando: "goose",
      argumentos: ["acp"],
      comoInstalar: comoInstalarOGoose(),
      comoEntrar: "goose configure",
      site: "https://goose-docs.ai/docs/guides/acp-clients",
    },
    {
      chave: "kimi-code",
      nome: "Kimi Code CLI",
      comando: "kimi",
      argumentos: ["acp"],
      comoInstalar: "npm install -g @moonshot-ai/kimi-code",
      comoEntrar: "kimi",
      site: "https://www.kimi.com/code/docs/en/kimi-code-cli/reference/kimi-acp.html",
    },
    {
      chave: "auggie",
      nome: "Augment Auggie",
      comando: "auggie",
      argumentos: ["--acp"],
      comoInstalar: "npm install -g @augmentcode/auggie",
      comoEntrar: "auggie auth login",
      site: "https://docs.augmentcode.com/cli/acp/clients",
    },
  ].map(congelar),
);

export function modeloProntoPelaChave(chave: string): ModeloProntoDeAgente | null {
  return MODELOS_PRONTOS_DE_AGENTES.find((modelo) => modelo.chave === chave) ?? null;
}
