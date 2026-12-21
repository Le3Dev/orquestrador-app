import "@testing-library/jest-dom/vitest";

import { fixarIdiomaParaTestes } from "../i18n";

// Os testes rodam em pt-BR (os textos procurados são em português).
fixarIdiomaParaTestes("pt-BR");

// O jsdom não implementa URLs `blob:`; as miniaturas das imagens anexadas usam.
if (typeof URL.createObjectURL !== "function") {
  let proxima = 0;
  URL.createObjectURL = () => {
    proxima += 1;
    return `blob:teste/${proxima}`;
  };
}
// O jsdom não tem DOMMatrixReadOnly; o React Flow o usa para medir o zoom ao medir os nós.
if (typeof window.DOMMatrixReadOnly !== "function") {
  class MatrizDeTeste {
    m22 = 1;
  }
  Object.defineProperty(window, "DOMMatrixReadOnly", { value: MatrizDeTeste, configurable: true });
}
if (typeof URL.revokeObjectURL !== "function") {
  URL.revokeObjectURL = () => undefined;
}
