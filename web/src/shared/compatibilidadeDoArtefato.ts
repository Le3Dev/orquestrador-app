import { t } from "../i18n";
/*
 * O que a página de artefato espera de um navegador e o iframe isolado não dá.
 * A página roda num iframe com `sandbox` sem `allow-same-origin`, numa
 * origem opaca: ler `localStorage`, `sessionStorage` ou `document.cookie` lança
 * SecurityError. Uma página comum lê o tema salvo na primeira linha do script,
 * sem try; o erro mata o script inteiro e a página fica sem animação e sem
 * clique. Este script, injetado antes de tudo, troca o que lança por guardados
 * em memória: valem enquanto a página está aberta e somem ao recarregar. Nada
 * sai do quadro nem chega ao app.
 *
 * Formulários: sem `allow-forms` o navegador nem dispara o evento `submit`, e o
 * `onsubmit` da página não roda. O iframe ganha `allow-forms`, e o script cancela
 * o envio que a página não cancelou (menos o `method="dialog"`, que só fecha o
 * `<dialog>`): enviar de verdade recarregaria o `srcdoc` do zero, e a política
 * (`form-action 'none'`) já não deixa nada sair para a rede.
 *
 * Avisos: sem `allow-modals` o `alert()` não mostra nada. O script troca o
 * `window.alert` por um aviso desenhado na própria página, que não trava nada:
 * fica numa sombra (shadow DOM: o CSS da página não entra nem sai), a mensagem entra
 * como texto, fecha no OK ou no Esc, e avisos seguidos esperam numa fila. Se o
 * `<body>` ainda não existe, o aviso vai no `<html>`. `confirm` e `prompt` seguem
 * como o navegador os deixa (devolvem `false` e `null` na hora).
 *
 * `<base href="about:srcdoc">` (`BASE_DA_PAGINA`) acerta os endereços relativos:
 * sem ele, o documento `srcdoc` herda o endereço do app como base, e um link
 * `#secao` vira "endereço do app#secao" e tira o quadro da página.
 */

/** A base dos endereços da página: `#secao` fica na própria página (about:srcdoc#secao). */
export const BASE_DA_PAGINA = '<base href="about:srcdoc">';

/** O script injetado no HTML do artefato. Roda dentro do iframe, escrito sem dependência do app. */
export const SCRIPT_DE_COMPATIBILIDADE = `(function () {
  function guardado() {
    var dados = Object.create(null);
    var api = {
      getItem: function (chave) { chave = String(chave); return chave in dados ? dados[chave] : null; },
      setItem: function (chave, valor) { dados[String(chave)] = String(valor); },
      removeItem: function (chave) { delete dados[String(chave)]; },
      clear: function () { dados = Object.create(null); },
      key: function (indice) { var chaves = Object.keys(dados); return indice >= 0 && indice < chaves.length ? chaves[indice] : null; }
    };
    Object.defineProperty(api, "length", { configurable: true, get: function () { return Object.keys(dados).length; } });
    if (typeof Proxy !== "function") { return api; }
    return new Proxy(api, {
      get: function (alvo, nome) { return typeof nome === "symbol" || nome in alvo ? alvo[nome] : dados[nome]; },
      set: function (alvo, nome, valor) {
        if (typeof nome === "symbol" || nome in alvo) { return true; }
        dados[nome] = String(valor);
        return true;
      },
      has: function (alvo, nome) { return nome in alvo || nome in dados; },
      deleteProperty: function (alvo, nome) { delete dados[nome]; return true; },
      ownKeys: function () { return Object.keys(dados); },
      getOwnPropertyDescriptor: function (alvo, nome) {
        return nome in dados ? { value: dados[nome], writable: true, enumerable: true, configurable: true } : undefined;
      }
    });
  }
  ["localStorage", "sessionStorage"].forEach(function (nome) {
    try { window[nome]; return; } catch (erro) {}
    try { Object.defineProperty(window, nome, { value: guardado(), configurable: true, enumerable: true }); } catch (erro) {}
  });
  try { document.cookie; } catch (erro) {
    var biscoitos = Object.create(null);
    try {
      Object.defineProperty(document, "cookie", {
        configurable: true,
        get: function () { return Object.keys(biscoitos).map(function (nome) { return nome + "=" + biscoitos[nome]; }).join("; "); },
        set: function (texto) {
          var partes = String(texto).split(";");
          var igual = partes[0].indexOf("=");
          var nome = (igual < 0 ? "" : partes[0].slice(0, igual)).trim();
          var valor = (igual < 0 ? partes[0] : partes[0].slice(igual + 1)).trim();
          var vencido = partes.slice(1).some(function (atributo) {
            atributo = atributo.trim().toLowerCase();
            if (atributo.indexOf("max-age=") === 0) { return Number(atributo.slice(8)) <= 0; }
            return atributo.indexOf("expires=") === 0 && Date.parse(atributo.slice(8)) <= Date.now();
          });
          if (vencido) { delete biscoitos[nome]; } else { biscoitos[nome] = valor; }
        }
      });
    } catch (erro) {}
  }
  window.addEventListener("submit", function (evento) {
    var quem = evento.submitter;
    var metodo = (quem && quem.getAttribute("formmethod")) || (evento.target && evento.target.getAttribute && evento.target.getAttribute("method")) || "";
    if (!evento.defaultPrevented && String(metodo).toLowerCase() !== "dialog") { evento.preventDefault(); }
  });
  var fila = [];
  var hospedeiro = null;
  var partes = null;
  function montarAviso() {
    var pai = document.body || document.documentElement;
    if (!pai) { return false; }
    if (!hospedeiro) {
      hospedeiro = document.createElement("subagentes-aviso-da-pagina");
      var raiz = hospedeiro.attachShadow ? hospedeiro.attachShadow({ mode: "open" }) : hospedeiro;
      var estilo = document.createElement("style");
      estilo.textContent =
        ":host{all:initial!important;position:fixed!important;inset:16px 16px auto 16px!important;z-index:2147483647!important;display:flex!important;justify-content:center!important;pointer-events:none!important}" +
        ".caixa{pointer-events:auto;box-sizing:border-box;width:100%;max-width:420px;max-height:calc(100vh - 32px);display:flex;flex-direction:column;gap:12px;padding:16px;" +
        "background:#201c18;color:#faf9f5;border:1px solid rgba(250,249,245,.2);border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.45);" +
        "font:14px/1.45 -apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;text-align:left}" +
        ".titulo{margin:0;font-size:12px;font-weight:600;color:#b0aea5}" +
        ".mensagem{margin:0;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}" +
        ".rodape{display:flex;align-items:center;justify-content:flex-end;gap:12px}" +
        ".fila{margin-right:auto;font-size:12px;color:#9a988f}" +
        "button{font:inherit;font-weight:600;min-width:72px;padding:6px 16px;border-radius:8px;border:1px solid rgba(250,249,245,.2);background:#362f29;color:#faf9f5;cursor:pointer}" +
        "button:hover{background:#2a2520}button:focus-visible{outline:2px solid #d97757;outline-offset:2px}";
      var caixa = document.createElement("div");
      caixa.className = "caixa";
      caixa.setAttribute("role", "alertdialog");
      caixa.setAttribute("aria-modal", "false");
      var titulo = document.createElement("p");
      titulo.className = "titulo";
      titulo.id = "titulo";
      titulo.textContent = ${JSON.stringify(t("chatETelas.erro.avisoDaPagina"))};
      var mensagem = document.createElement("p");
      mensagem.className = "mensagem";
      mensagem.id = "mensagem";
      caixa.setAttribute("aria-labelledby", "titulo");
      caixa.setAttribute("aria-describedby", "mensagem");
      var rodape = document.createElement("div");
      rodape.className = "rodape";
      var contagem = document.createElement("span");
      contagem.className = "fila";
      var botao = document.createElement("button");
      botao.type = "button";
      botao.textContent = "OK";
      botao.addEventListener("click", fecharAviso);
      rodape.appendChild(contagem);
      rodape.appendChild(botao);
      caixa.appendChild(titulo);
      caixa.appendChild(mensagem);
      caixa.appendChild(rodape);
      raiz.appendChild(estilo);
      raiz.appendChild(caixa);
      partes = { mensagem: mensagem, contagem: contagem, botao: botao };
    }
    if (hospedeiro.parentNode !== pai) { pai.appendChild(hospedeiro); }
    return true;
  }
  function mostrarAviso() {
    if (!fila.length) {
      if (hospedeiro && hospedeiro.parentNode) { hospedeiro.parentNode.removeChild(hospedeiro); }
      return;
    }
    if (!montarAviso()) { return; }
    partes.mensagem.textContent = fila[0];
    var restantes = fila.length - 1;
    partes.contagem.textContent = restantes ? (restantes === 1 ? ${JSON.stringify(t("chatETelas.erro.maisUmAviso"))} : ${JSON.stringify(t("chatETelas.erro.maisAvisos"))}.replace("{n}", restantes)) : "";
    if (typeof document.hasFocus === "function" && document.hasFocus()) {
      try { partes.botao.focus({ preventScroll: true }); } catch (erro) {}
    }
  }
  function fecharAviso() {
    fila.shift();
    mostrarAviso();
  }
  document.addEventListener("keydown", function (evento) {
    if (!fila.length || evento.key !== "Escape") { return; }
    evento.preventDefault();
    evento.stopPropagation();
    fecharAviso();
  }, true);
  document.addEventListener("DOMContentLoaded", function () { if (fila.length) { mostrarAviso(); } });
  window.alert = function (mensagem) {
    fila.push(arguments.length ? String(mensagem) : "");
    mostrarAviso();
  };
})();`;

/** `<script>` de compatibilidade: vai antes dos outros scripts injetados, no começo do HTML. */
export const TAG_DO_SCRIPT_DE_COMPATIBILIDADE = `<script>${SCRIPT_DE_COMPATIBILIDADE}</script>`;
