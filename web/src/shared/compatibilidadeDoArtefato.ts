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
})();`;

/** `<script>` de compatibilidade: vai antes dos outros scripts injetados, no começo do HTML. */
export const TAG_DO_SCRIPT_DE_COMPATIBILIDADE = `<script>${SCRIPT_DE_COMPATIBILIDADE}</script>`;
