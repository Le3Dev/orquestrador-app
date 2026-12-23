import { type KeyboardEvent, type RefObject, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";

/** Um envio feito nesta tela que a conversa ainda não trouxe; `baseEm` é quantos enviados ela tinha então. */
interface EnvioLocal {
  texto: string;
  baseEm: number;
}

/**
 * O histórico, do envio mais recente para o mais antigo: os enviados da
 * conversa (do mais antigo para o mais recente) e, depois deles, os envios
 * desta tela que ela ainda não mostra. Sem vazios e sem repetir envios
 * iguais em seguida.
 */
export function montarHistorico(enviados: readonly string[], locais: readonly EnvioLocal[] = []): string[] {
  const pendentes = locais
    .filter((local) => !enviados.slice(local.baseEm).includes(local.texto))
    .map((local) => local.texto);
  const historico: string[] = [];
  for (const texto of [...enviados, ...pendentes]) {
    if (texto.trim() !== "" && historico.at(-1) !== texto) {
      historico.push(texto);
    }
  }
  return historico.reverse();
}

/** O cursor (ou a seleção) começa na primeira linha do texto. */
export function cursorNaPrimeiraLinha(valor: string, inicio: number): boolean {
  return !valor.slice(0, inicio).includes("\n");
}

/** O cursor (ou a seleção) termina na última linha do texto. */
export function cursorNaUltimaLinha(valor: string, fim: number): boolean {
  return !valor.slice(fim).includes("\n");
}

interface Opcoes {
  /** O que o usuário já enviou nesta conversa, do mais antigo para o mais recente (vale depois de recarregar). */
  enviados: readonly string[];
  texto: string;
  aoTrocarTexto: (novo: string) => void;
  campo: RefObject<HTMLTextAreaElement | null>;
}

/**
 * Histórico de envios do prompt, como no terminal: ↑ na primeira linha traz
 * o último envio e, de novo, os anteriores; ↓ na última linha volta aos mais
 * recentes e, passando do último, devolve o rascunho. Só o texto volta (os
 * anexos não), com o cursor no fim. Editar um item trazido não muda o
 * histórico; `registrar` (no envio) acrescenta e zera a navegação.
 *
 * Quem usa chama `aoTeclar` depois do menu de "/" (menu aberto fica com as setas).
 */
export function useHistoricoDoPrompt({ enviados, texto, aoTrocarTexto, campo }: Opcoes) {
  const [locais, setLocais] = useState<EnvioLocal[]>([]);
  const historico = useMemo(() => montarHistorico(enviados, locais), [enviados, locais]);
  // -1: no rascunho; 0 é o envio mais recente.
  const posicao = useRef(-1);
  const rascunho = useRef("");
  // O texto trazido pelas setas: quando ele chegar ao campo, o cursor vai para o fim.
  const cursorNoFimDe = useRef<string | null>(null);

  useLayoutEffect(() => {
    const elemento = campo.current;
    if (cursorNoFimDe.current === null || elemento === null || elemento.value !== cursorNoFimDe.current) {
      return;
    }
    cursorNoFimDe.current = null;
    elemento.setSelectionRange(elemento.value.length, elemento.value.length);
  }, [texto, campo]);

  const registrar = useCallback(
    (enviado: string): void => {
      posicao.current = -1;
      rascunho.current = "";
      if (enviado.trim() !== "") {
        setLocais((atuais) => [...atuais, { texto: enviado, baseEm: enviados.length }]);
      }
    },
    [enviados.length],
  );

  function trazer(evento: KeyboardEvent<HTMLTextAreaElement>, novo: string): true {
    evento.preventDefault();
    cursorNoFimDe.current = novo;
    aoTrocarTexto(novo);
    return true;
  }

  /** Trata ↑ e ↓ quando cabem ao histórico; devolve se tratou (aí o evento não segue). */
  function aoTeclar(evento: KeyboardEvent<HTMLTextAreaElement>): boolean {
    if (evento.key !== "ArrowUp" && evento.key !== "ArrowDown") {
      return false;
    }
    if (evento.shiftKey || evento.altKey || evento.ctrlKey || evento.metaKey || evento.nativeEvent.isComposing) {
      return false;
    }
    const { value, selectionStart, selectionEnd } = evento.currentTarget;
    if (evento.key === "ArrowUp") {
      const proxima = posicao.current + 1;
      if (proxima >= historico.length || !cursorNaPrimeiraLinha(value, selectionStart)) {
        return false;
      }
      if (posicao.current === -1) {
        rascunho.current = texto;
      }
      posicao.current = proxima;
      return trazer(evento, historico[proxima] ?? "");
    }
    if (posicao.current === -1 || !cursorNaUltimaLinha(value, selectionEnd)) {
      return false;
    }
    const proxima = Math.min(posicao.current, historico.length) - 1;
    posicao.current = proxima;
    return trazer(evento, proxima === -1 ? rascunho.current : (historico[proxima] ?? ""));
  }

  return { aoTeclar, registrar };
}
