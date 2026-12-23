import { type FormEvent, type KeyboardEvent, useId, useState } from "react";

import { mensagemDeErro } from "../../shared/api/cliente";
import { NavegadorDePastas } from "../canvas/NavegadorDePastas";
import { type PedidoDeTarefa, PERMISSAO_PADRAO, type PermissaoSimples, nomeDaPasta } from "./assistentes";
import { IconeDaTarefa } from "./IconeDaTarefa";
import type { TarefaPronta } from "./tarefas";
import { ts } from "./textos";

interface Props {
  tarefa: TarefaPronta;
  /** Se a tarefa veio do campo livre (o ícone e o título mudam). */
  livre: boolean;
  pastaInicial: string;
  aoVoltar: () => void;
  /** Cria o Assistente e envia o pedido; se lançar, a mensagem aparece no formulário. */
  aoComecar: (dados: PedidoDeTarefa) => Promise<void>;
}

const PERMISSOES: readonly PermissaoSimples[] = ["olhar", "arquivos", "computador"];

const ICONES_DA_PERMISSAO: Readonly<Record<PermissaoSimples, string>> = {
  olhar: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  arquivos: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
  computador: "M5 3l12 7-5 1.5L9.5 17z",
};

/**
 * Nova tarefa: o pedido-modelo editável, a pasta, o que o Assistente pode fazer
 * e o "pedir minha aprovação" (pedido em planejamento). "Começar" cria e envia.
 */
export function NovaTarefa({ tarefa, livre, pastaInicial, aoVoltar, aoComecar }: Props) {
  const id = useId();
  const [pedido, setPedido] = useState(tarefa.pedido);
  const [pasta, setPasta] = useState(pastaInicial);
  const [permissao, setPermissao] = useState<PermissaoSimples>(PERMISSAO_PADRAO);
  const [pedirAprovacao, setPedirAprovacao] = useState(true);
  const [trocandoPasta, setTrocandoPasta] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function comecar(evento: FormEvent) {
    evento.preventDefault();
    if (enviando) {
      return;
    }
    if (pedido.trim() === "") {
      setErro(ts("tarefa.erro.semPedido"));
      return;
    }
    if (pasta.trim() === "") {
      setErro(ts("tarefa.erro.semPasta"));
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      await aoComecar({ nome: tarefa.conversa, pedido, pasta, permissao, pedirAprovacao });
    } catch (falha) {
      setErro(ts("tarefa.erro.naoComecou", { motivo: mensagemDeErro(falha) }));
      setEnviando(false);
    }
  }

  const aoTeclarNasPermissoes = (evento: KeyboardEvent<HTMLButtonElement>, indice: number) => {
    const total = PERMISSOES.length;
    const destino =
      evento.key === "ArrowRight" || evento.key === "ArrowDown"
        ? (indice + 1) % total
        : evento.key === "ArrowLeft" || evento.key === "ArrowUp"
          ? (indice - 1 + total) % total
          : null;
    if (destino === null) {
      return;
    }
    evento.preventDefault();
    const proxima = PERMISSOES[destino];
    if (proxima !== undefined) {
      setPermissao(proxima);
      evento.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("[role=radio]")[destino]?.focus();
    }
  };

  return (
    <form className="ms-cartao ms-nova-tarefa" onSubmit={(evento) => void comecar(evento)} aria-labelledby={`${id}-titulo`}>
      <header className="ms-nova-tarefa-cabecalho">
        <span className="ms-icone-redondo">
          <IconeDaTarefa id={livre ? "contrato" : tarefa.id} />
        </span>
        <div>
          <h2 id={`${id}-titulo`} className="ms-titulo-2">
            {livre ? ts("tarefa.livre.titulo") : tarefa.titulo}
          </h2>
          <p className="ms-subtitulo">{ts("tarefa.confira")}</p>
        </div>
      </header>

      <div className="ms-campo">
        <label className="ms-rotulo" htmlFor={`${id}-pedido`}>
          {ts("tarefa.oQueVoceQuer")} {!livre && <small>{ts("tarefa.jaTemExemplo")}</small>}
        </label>
        <textarea id={`${id}-pedido`} className="ms-entrada ms-pedido" value={pedido} onChange={(evento) => setPedido(evento.target.value)} />
      </div>

      <div className="ms-campo">
        <span className="ms-rotulo">{ts("tarefa.emQualPasta")}</span>
        <div className="ms-campo-pasta">
          <svg width={24} height={24} viewBox="0 0 24 24" aria-hidden="true" className="ms-icone-pasta">
            <path d="M3 6h6l2 2h10v11H3z" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" />
          </svg>
          <div className="min-w-0 flex-1">
            <div className="ms-forte">{pasta === "" ? ts("tarefa.semPasta") : nomeDaPasta(pasta)}</div>
            <div className="ms-caminho" title={pasta}>
              {pasta}
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => setTrocandoPasta(true)}>
            {ts("comum.trocar")}
          </button>
        </div>
      </div>

      <div className="ms-campo">
        <span className="ms-rotulo" id={`${id}-permissao`}>
          {ts("tarefa.oQuePodeFazer")}
        </span>
        <div className="ms-opcoes ms-opcoes-3" role="radiogroup" aria-labelledby={`${id}-permissao`}>
          {PERMISSOES.map((item, indice) => (
            <button
              key={item}
              type="button"
              role="radio"
              className={`ms-opcao ${item === "computador" ? "ms-opcao-cuidado" : ""}`}
              aria-checked={permissao === item}
              tabIndex={permissao === item ? 0 : -1}
              onClick={() => setPermissao(item)}
              onKeyDown={(evento) => aoTeclarNasPermissoes(evento, indice)}
            >
              <span className="ms-opcao-topo">
                <svg width={22} height={22} viewBox="0 0 24 24" aria-hidden="true">
                  <path d={ICONES_DA_PERMISSAO[item]} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" />
                </svg>
                <span className="ms-bolinha" aria-hidden="true" />
              </span>
              <span className="ms-forte">{ts(`tarefa.permissao.${item}`)}</span>
              <span className="ms-descricao">{ts(`tarefa.permissao.${item}Desc`)}</span>
            </button>
          ))}
        </div>
      </div>

      <button type="button" role="switch" className="ms-interruptor" aria-checked={pedirAprovacao} onClick={() => setPedirAprovacao((atual) => !atual)}>
        <span className="ms-trilho" aria-hidden="true" />
        <span>
          <strong>{ts("tarefa.aprovacao")}</strong>
          <br />
          <span className="ms-descricao">{ts("tarefa.aprovacaoDesc")}</span>
        </span>
      </button>

      {erro !== null && (
        <p role="alert" className="ms-erro">
          {erro}
        </p>
      )}

      <div className="ms-acoes">
        <button type="button" className="btn btn-ghost" onClick={aoVoltar} disabled={enviando}>
          {ts("comum.voltar")}
        </button>
        <button type="submit" className="btn btn-cta" disabled={enviando} aria-busy={enviando}>
          {enviando ? ts("tarefa.comecando") : ts("tarefa.comecar")}
        </button>
      </div>

      {trocandoPasta && (
        <NavegadorDePastas
          caminhoInicial={pasta === "" ? undefined : pasta}
          aoEscolher={(caminho) => {
            setPasta(caminho);
            setTrocandoPasta(false);
          }}
          aoFechar={() => setTrocandoPasta(false)}
        />
      )}
    </form>
  );
}
