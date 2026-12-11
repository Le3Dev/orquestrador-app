import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface OrquestradorEscolhivel {
  id: string;
  nome: string;
  pastaDeTrabalho?: string;
}

interface Props {
  /** Nome da integração, para rotular o diálogo. */
  integracao: string;
  orquestradores: readonly OrquestradorEscolhivel[];
  ligados: readonly string[];
  ocupado: boolean;
  erro: string | null;
  aoAlternar: (orquestradorId: string, ligada: boolean) => void;
  aoAplicarEmLote: (ligada: boolean) => void;
  aoFechar: () => void;
}

const SELETOR_FOCAVEL = "button:not(:disabled), input:not(:disabled)";

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Diálogo para escolher quais orquestradores usam uma integração: busca, Todos/Nenhum e caixas de seleção. */
export function SeletorDeOrquestradores({ integracao, orquestradores, ligados, ocupado, erro, aoAlternar, aoAplicarEmLote, aoFechar }: Props) {
  const [busca, setBusca] = useState("");
  const idDoTitulo = useId();
  const caixa = useRef<HTMLDivElement>(null);
  const campoDeBusca = useRef<HTMLInputElement>(null);
  const aoFecharRef = useRef(aoFechar);
  aoFecharRef.current = aoFechar;

  useEffect(() => {
    campoDeBusca.current?.focus();
    // Captura na window: roda antes do listener do painel de Configurações, que só fecha se !defaultPrevented.
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") {
        evento.preventDefault();
        aoFecharRef.current();
        return;
      }
      if (evento.key !== "Tab" || caixa.current === null) return;
      const focaveis = Array.from(caixa.current.querySelectorAll<HTMLElement>(SELETOR_FOCAVEL));
      const primeiro = focaveis[0];
      const ultimo = focaveis[focaveis.length - 1];
      if (primeiro === undefined || ultimo === undefined) return;
      if (!caixa.current.contains(document.activeElement)) {
        evento.preventDefault();
        primeiro.focus();
      } else if (evento.shiftKey && document.activeElement === primeiro) {
        evento.preventDefault();
        ultimo.focus();
      } else if (!evento.shiftKey && document.activeElement === ultimo) {
        evento.preventDefault();
        primeiro.focus();
      }
    };
    window.addEventListener("keydown", aoTeclar, true);
    return () => window.removeEventListener("keydown", aoTeclar, true);
  }, []);

  const repetidos = useMemo(() => {
    const contagem = new Map<string, number>();
    for (const orq of orquestradores) contagem.set(orq.nome, (contagem.get(orq.nome) ?? 0) + 1);
    return new Set([...contagem].filter(([, total]) => total > 1).map(([nome]) => nome));
  }, [orquestradores]);

  const termo = normalizar(busca.trim());
  const visiveis = termo === "" ? orquestradores : orquestradores.filter((orq) => normalizar(orq.nome).includes(termo));
  const selecionados = orquestradores.filter((orq) => ligados.includes(orq.id)).length;

  return createPortal(
    <div
      className="seletor-fundo"
      onMouseDown={(evento) => {
        if (evento.target === evento.currentTarget) aoFechar();
      }}
    >
      <div ref={caixa} className="seletor" role="dialog" aria-modal="true" aria-labelledby={idDoTitulo}>
        <header className="seletor-topo">
          <div>
            <h3 id={idDoTitulo}>Quem pode usar {integracao}</h3>
            <p className="mono" aria-live="polite">
              {selecionados} de {orquestradores.length} selecionados
            </p>
          </div>
        </header>
        <div className="seletor-ferr">
          <input
            ref={campoDeBusca}
            type="search"
            className="input seletor-busca"
            placeholder="Filtrar orquestradores…"
            aria-label="Filtrar orquestradores"
            autoComplete="off"
            value={busca}
            onChange={(evento) => setBusca(evento.target.value)}
          />
          <button type="button" className="btn btn-outline btn-sm" disabled={ocupado} onClick={() => aoAplicarEmLote(true)}>
            Todos
          </button>
          <button type="button" className="btn btn-outline btn-sm" disabled={ocupado} onClick={() => aoAplicarEmLote(false)}>
            Nenhum
          </button>
        </div>
        {erro !== null && (
          <p className="integ-aviso integ-aviso-erro seletor-erro" role="alert">
            {erro}
          </p>
        )}
        <ul className="seletor-lista" aria-label="Orquestradores">
          {visiveis.length === 0 ? (
            <li className="integ-vazio seletor-vazio">Nenhum orquestrador com esse nome.</li>
          ) : (
            visiveis.map((orq) => (
              <li key={orq.id}>
                <label className="seletor-item">
                  <input
                    type="checkbox"
                    checked={ligados.includes(orq.id)}
                    disabled={ocupado}
                    onChange={(evento) => aoAlternar(orq.id, evento.target.checked)}
                  />
                  <span className="seletor-nome">
                    <span className="seletor-linha">
                      <b>{orq.nome}</b>
                      {repetidos.has(orq.nome) && <span className="seletor-etiqueta">mesmo nome</span>}
                    </span>
                    {orq.pastaDeTrabalho !== undefined && orq.pastaDeTrabalho !== "" && (
                      <span className="seletor-pasta mono" title={orq.pastaDeTrabalho}>
                        {orq.pastaDeTrabalho}
                      </span>
                    )}
                  </span>
                </label>
              </li>
            ))
          )}
        </ul>
        <footer className="seletor-rodape">
          <button type="button" className="btn btn-cta" onClick={aoFechar}>
            Pronto
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
