import { useEffect, useRef } from "react";

import type { ComandoDoPrompt } from "../../shared/api/tipos";
import { formatarDicaDeArgumento, GRUPOS_DO_MENU, idDoItemDeComando } from "../../shared/comandosDoPrompt";

interface Props {
  id: string;
  /** Já filtrados e na ordem dos grupos (`filtrarComandos`). */
  comandos: readonly ComandoDoPrompt[];
  /** O índice em `comandos` do item em destaque (setas). */
  ativo: number;
  carregando: boolean;
  aoEscolher: (comando: ComandoDoPrompt) => void;
  aoApontar: (indice: number) => void;
}

/**
 * O menu de "/" acima do prompt: os comandos em grupos (Do app, Do motor, Skills e personalizados, Plugins), o
 * indisponível apagado com o motivo. O foco fica no campo (setas, Enter, Tab e Esc são do prompt); o mouse
 * também escolhe. Mesma pele do menu de modelo.
 */
export function MenuDeComandos({ id, comandos, ativo, carregando, aoEscolher, aoApontar }: Props) {
  const lista = useRef<HTMLDivElement>(null);

  // O item em destaque sempre à vista, mesmo com a lista rolando.
  useEffect(() => {
    lista.current?.ownerDocument.getElementById(idDoItemDeComando(id, ativo))?.scrollIntoView?.({ block: "nearest" });
  }, [id, ativo]);

  const grupos = GRUPOS_DO_MENU.map((grupo) => ({
    rotulo: grupo.rotulo,
    itens: comandos.flatMap((comando, indice) => (grupo.grupos.includes(comando.grupo) ? [{ comando, indice }] : [])),
  })).filter((grupo) => grupo.itens.length > 0);

  return (
    <div ref={lista} id={id} role="listbox" aria-label="Comandos" className="menu-de-comandos custom-scrollbar nodrag nowheel">
      {grupos.map((grupo) => (
        <div key={grupo.rotulo} role="group" aria-label={grupo.rotulo} className="menu-de-comandos-grupo">
          <span aria-hidden="true" className="menu-de-comandos-rotulo">
            {grupo.rotulo}
          </span>
          {grupo.itens.map(({ comando, indice }) => (
            <div
              key={comando.nome}
              id={idDoItemDeComando(id, indice)}
              role="option"
              aria-selected={indice === ativo}
              aria-disabled={!comando.disponivel || undefined}
              title={comando.disponivel ? undefined : comando.motivo}
              className="menu-de-comandos-item"
              // O foco não sai do campo: o clique só escolhe.
              onMouseDown={(evento) => evento.preventDefault()}
              onMouseEnter={() => aoApontar(indice)}
              onClick={() => aoEscolher(comando)}
            >
              <span className="menu-de-comandos-nome mono">
                /{comando.nome}
                {comando.dicaDeArgumento !== undefined && (
                  <span className="menu-de-comandos-argumento"> {formatarDicaDeArgumento(comando)}</span>
                )}
              </span>
              <span className="menu-de-comandos-descricao">
                {comando.disponivel ? comando.descricao : (comando.motivo ?? "indisponível agora")}
              </span>
            </div>
          ))}
        </div>
      ))}
      {carregando && (
        <p className="menu-de-comandos-rodape mono">
          carregando os comandos do motor…
        </p>
      )}
    </div>
  );
}
