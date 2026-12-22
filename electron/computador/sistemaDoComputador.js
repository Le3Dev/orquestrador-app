"use strict";

const { ErroDoComputador, MENSAGEM_FORA_DO_WINDOWS } = require("./erroDoComputador");
const { criarSistemaWindows } = require("./sistemaWindows");
const { criarSistemaMac } = require("./sistemaMac");

// O que o controle do computador (../controleDoComputador.js) precisa do
// sistema operacional. Mouse e teclado ficam no nut-js (multiplataforma); aqui
// fica o resto: janelas, apps, acessibilidade e permissões. Coordenadas sempre
// em pixels FÍSICOS da tela; quem chama converte para o espaço da imagem.
// Erros: lançar ErroDoComputador(motivo, mensagem) — motivos usados:
// indisponivel, nao_suportado, nao_encontrado, falhou, comando_invalido.

/**
 * @typedef {{ pid?: number, app: string, titulo: string, hwnd?: number }} JanelaDoSistema
 *   `app`: nome do processo em minúsculas, sem extensão (ex. "notepad").
 * @typedef {{ x: number, y: number, largura: number, altura: number }} Retangulo
 * @typedef {{ ref: number, papel: string, nome: string, valor?: string, habilitado: boolean, retangulo: Retangulo }} ElementoDaJanela
 *   `ref`: inteiro >= 0, válido até a próxima lerJanela; `retangulo` em pixels físicos.
 * @typedef {"clicar" | "preencher" | "alternar" | "focar" | "expandir"} AcaoNoElemento
 *
 * @typedef {object} SistemaDoComputador
 * @property {boolean} disponivel  false: todo comando responde `indisponivel`.
 * @property {"windows" | "mac" | "outro"} nome
 * @property {string} atalhoDeParada  acelerador do Electron (ex. "Control+Alt+Escape").
 * @property {string} textoDoAtalho   como mostrar ao usuário (ex. "Ctrl+Alt+Esc").
 * @property {() => Promise<JanelaDoSistema | {}>} appEmPrimeiroPlano  `{}` se não houver janela em foco.
 * @property {() => Promise<JanelaDoSistema[]>} listarJanelas  janelas com título, inclusive minimizadas.
 * @property {(fx: number, fy: number) => Promise<JanelaDoSistema | {}>} appNoPonto  janela mais à frente no ponto físico.
 * @property {(app: string) => Promise<{ pid: number, ok: boolean }>} focarApp
 *   `app` já normalizado; lança `nao_encontrado` se não houver janela; `ok` = conseguiu trazer para a frente.
 * @property {(app: string) => Promise<JanelaDoSistema>} abrirApp
 *   abre e espera a janela nova (sem focar; o controle foca depois); lança `nao_encontrado`.
 * @property {(p: { app?: string }) => Promise<{ janela: JanelaDoSistema, elementos: ElementoDaJanela[] }>} lerJanela
 *   árvore de acessibilidade da janela em primeiro plano (ou do `app`).
 * @property {(p: { ref: number, acao: AcaoNoElemento, texto?: string }) => Promise<{ ok: true, descricao: string }>} acionar
 *   age no elemento `ref` da última lerJanela; `texto` só em "preencher". Motivos próprios:
 *   `ref_obsoleta` (leia de novo) e `sem_padrao` (sem ação por acessibilidade: o controle
 *   cai no clique pelo centro, ou foca e digita no "preencher").
 * @property {() => void} [encerrar]  libera processos auxiliares (ex. o PowerShell persistente).
 * @property {() => Promise<{ ok: boolean, faltando: string[] }>} verificarPermissoes
 *   permissões do sistema (no Mac: Acessibilidade, Gravação da Tela); Windows: sempre ok.
 */

/** Sistema sem controle do computador (Linux etc.). */
function criarSistemaIndisponivel() {
  const indisponivel = async () => {
    throw new ErroDoComputador("indisponivel", MENSAGEM_FORA_DO_WINDOWS);
  };
  return {
    disponivel: false,
    nome: "outro",
    atalhoDeParada: "Control+Alt+Escape",
    textoDoAtalho: "Ctrl+Alt+Esc",
    appEmPrimeiroPlano: indisponivel,
    listarJanelas: indisponivel,
    appNoPonto: indisponivel,
    focarApp: indisponivel,
    abrirApp: indisponivel,
    lerJanela: indisponivel,
    acionar: indisponivel,
    verificarPermissoes: indisponivel,
  };
}

/**
 * Escolhe a implementação pela plataforma (process.platform).
 * @param {{ plataforma?: NodeJS.Platform, executarPowerShell?: Function, registrar?: Function, esperar?: Function, nomesDoApp?: string[] }} d
 * @returns {SistemaDoComputador}
 */
function criarSistemaDoComputador({ plataforma = process.platform, ...deps } = {}) {
  if (plataforma === "win32") return criarSistemaWindows(deps);
  if (plataforma === "darwin") return criarSistemaMac(deps);
  return criarSistemaIndisponivel();
}

module.exports = { criarSistemaDoComputador };
