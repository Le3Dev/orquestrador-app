import { type FormEvent, useCallback, useEffect, useId, useState } from "react";

import type { ResumoDoOrquestrador } from "../../shared/api/tipos";
import { BotaoDeDitado } from "../BotaoDeDitado";
import { comecarTarefa, type PedidoDeTarefa, pastaDeTrabalhoPadrao } from "./assistentes";
import { NovaTarefa } from "./NovaTarefa";
import { IconeDaTarefa } from "./IconeDaTarefa";
import { type TarefaPronta, tarefaLivre, tarefasProntas } from "./tarefas";
import { ts } from "./textos";

interface Props {
  /** Depois de criar o Assistente e enviar o pedido: abre a conversa no canvas. */
  aoComecar: (assistente: ResumoDoOrquestrador) => void | Promise<void>;
  /** Se cabe mais uma conversa no canvas; sem vaga, nada é criado. */
  temVaga?: () => boolean;
  /** Troca a criação (testes). */
  comecar?: (dados: PedidoDeTarefa) => Promise<ResumoDoOrquestrador>;
  /** A pasta de trabalho padrão; sem ela, é lida do servidor. */
  pastaPadrao?: string;
  /** Mostra o botão de ditado (fora dos testes). */
  comDitado?: boolean;
}

/**
 * Início do Modo Simples: "O que você quer fazer?", as tarefas prontas e o campo
 * livre (com ditado). Escolher abre a Nova tarefa no mesmo lugar.
 */
export function InicioDoModoSimples({ aoComecar, temVaga, comecar = comecarTarefa, pastaPadrao, comDitado = true }: Props) {
  const id = useId();
  const [tarefas] = useState(tarefasProntas);
  const [texto, setTexto] = useState("");
  const [escolhida, setEscolhida] = useState<{ tarefa: TarefaPronta; livre: boolean } | null>(null);
  const [pasta, setPasta] = useState(pastaPadrao ?? "");
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    if (pastaPadrao !== undefined) {
      return;
    }
    let ativo = true;
    void pastaDeTrabalhoPadrao().then((lida) => {
      if (ativo) {
        setPasta((atual) => (atual === "" ? lida : atual));
      }
    });
    return () => {
      ativo = false;
    };
  }, [pastaPadrao]);

  const juntarDitado = useCallback((falado: string) => {
    setTexto((atual) => (atual.trim() === "" ? falado : `${atual.trimEnd()} ${falado}`));
  }, []);

  function comecarLivre(evento: Pick<FormEvent, "preventDefault">) {
    evento.preventDefault();
    if (texto.trim() === "") {
      setAviso(ts("inicio.escrevaAlgo"));
      return;
    }
    setAviso(null);
    setEscolhida({ tarefa: tarefaLivre(texto), livre: true });
  }

  async function criar(dados: PedidoDeTarefa) {
    if (temVaga !== undefined && !temVaga()) {
      throw new Error(ts("inicio.semVaga"));
    }
    const assistente = await comecar(dados);
    setEscolhida(null);
    setTexto("");
    await aoComecar(assistente);
  }

  if (escolhida !== null) {
    return (
      <div className="ms-inicio">
        <NovaTarefa
          tarefa={escolhida.tarefa}
          livre={escolhida.livre}
          pastaInicial={pasta}
          aoVoltar={() => setEscolhida(null)}
          aoComecar={criar}
        />
      </div>
    );
  }

  return (
    <div className="ms-inicio">
      <div className="ms-inicio-cabeca">
        <h1 id={`${id}-titulo`} className="ms-titulo-grande">
          {ts("inicio.titulo")}
        </h1>
        <p className="ms-subtitulo">{ts("inicio.subtitulo")}</p>
      </div>
      <ul className="ms-grade-tarefas" aria-labelledby={`${id}-titulo`}>
        {tarefas.map((tarefa, indice) => (
          <li key={tarefa.id} style={{ ["--ms-ordem" as string]: indice }}>
            <button type="button" className="ms-tarefa" onClick={() => setEscolhida({ tarefa, livre: false })}>
              <span className="ms-icone-redondo">
                <IconeDaTarefa id={tarefa.id} />
              </span>
              <span className="ms-forte">{tarefa.titulo}</span>
              <span className="ms-descricao">{tarefa.descricao}</span>
            </button>
          </li>
        ))}
      </ul>
      <form className="ms-cartao ms-campo-livre field" onSubmit={comecarLivre}>
        <label htmlFor={`${id}-livre`} className="sr-only">
          {ts("inicio.descrevaRotulo")}
        </label>
        <textarea
          id={`${id}-livre`}
          rows={1}
          className="ms-entrada-livre"
          placeholder={ts("inicio.descreva")}
          value={texto}
          onChange={(evento) => setTexto(evento.target.value)}
          onKeyDown={(evento) => {
            if (evento.key === "Enter" && !evento.shiftKey && !evento.nativeEvent.isComposing) {
              comecarLivre(evento);
            }
          }}
        />
        {comDitado && (
          <BotaoDeDitado aoTranscrever={juntarDitado} destino={ts("inicio.destinoDoDitado")} chave="modo-simples:inicio" className="ms-microfone" />
        )}
        <button type="submit" className="btn btn-cta">
          {ts("tarefa.comecar")}
        </button>
      </form>
      {aviso !== null && (
        <p role="alert" className="ms-erro">
          {aviso}
        </p>
      )}
    </div>
  );
}
