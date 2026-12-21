import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { mensagemDeErro } from "../../shared/api/cliente";
import { apiDaEquipe, type Assento, type DadosDaEquipe, type Equipe } from "../../shared/api/equipe";
import "../../theme/equipe.css";
import { IconeFechar } from "../Icones";
import { ConsumoDaEquipe } from "./ConsumoDaEquipe";
import { FaturasDaEquipe } from "./FaturasDaEquipe";
import { descreverUltimoUso, EMAIL_VALIDO, formatarCnpj, formatarConsumoDoMes, MINIMO_DE_ASSENTOS } from "./formatacaoDaEquipe";

type AbaDaEquipe = "assentos" | "consumo" | "faturas";

const ABAS: { id: AbaDaEquipe; nome: string }[] = [
  { id: "assentos", nome: "Assentos" },
  { id: "consumo", nome: "Consumo" },
  { id: "faturas", nome: "Faturas" },
];

const data = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

function textoDaSituacao(situacao: string): string {
  return situacao === "" ? "—" : situacao.charAt(0).toUpperCase() + situacao.slice(1);
}

interface Props {
  aoFechar: () => void;
}

/**
 * "Minha equipe": a tela do gestor, por cima do canvas. Lê a equipe ao abrir; mostra os assentos (vincular,
 * desvincular com confirmação, copiar o código de ativação) e muda a quantidade contratada. Esc fecha.
 */
export function PainelDaEquipe({ aoFechar }: Props) {
  const [dados, setDados] = useState<DadosDaEquipe | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erroDaCarga, setErroDaCarga] = useState<string | null>(null);
  const [aba, setAba] = useState<AbaDaEquipe>("assentos");
  const painel = useRef<HTMLElement>(null);

  const carregar = useCallback(() => {
    setCarregando(true);
    setErroDaCarga(null);
    apiDaEquipe
      .ler()
      .then(setDados)
      .catch((falha: unknown) => setErroDaCarga(mensagemDeErro(falha)))
      .finally(() => setCarregando(false));
  }, []);

  useEffect(carregar, [carregar]);

  useEffect(() => {
    const quemAbriu = document.activeElement;
    painel.current?.focus({ preventScroll: true });
    function aoTeclar(evento: KeyboardEvent) {
      if (evento.key === "Escape" && !evento.defaultPrevented) aoFechar();
    }
    document.addEventListener("keydown", aoTeclar);
    return () => {
      document.removeEventListener("keydown", aoTeclar);
      if (quemAbriu instanceof HTMLElement && quemAbriu.isConnected) quemAbriu.focus({ preventScroll: true });
    };
  }, [aoFechar]);

  const trocarAssento = (assento: Assento) =>
    setDados((atual) => {
      if (atual === null) return atual;
      const assentos = atual.assentos.map((item) => (item.id === assento.id ? assento : item));
      const assentosOcupados = assentos.filter((item) => item.email !== null).length;
      return { equipe: { ...atual.equipe, assentosOcupados }, assentos };
    });

  const trocarEquipe = (equipe: Equipe) => setDados((atual) => (atual === null ? atual : { ...atual, equipe }));

  return (
    <div className="fundo-da-equipe no-drag" onMouseDown={(evento) => evento.target === evento.currentTarget && aoFechar()}>
      <section
        ref={painel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Minha equipe"
        className="painel-da-equipe painel-flutuante surgir"
      >
        <header className="painel-da-equipe-cabecalho">
          <div className="min-w-0">
            <span className="text-support">Assentos da empresa</span>
            <h2 className="text-[16px]">Minha equipe</h2>
          </div>
          <button type="button" className="botao-icone shrink-0" aria-label="Fechar Minha equipe" title="Fechar (Esc)" onClick={aoFechar}>
            <IconeFechar tamanho={16} />
          </button>
        </header>
        <div className="painel-da-equipe-corpo custom-scrollbar">
          {carregando && dados === null && (
            <p className="hint" role="status">
              Carregando a equipe…
            </p>
          )}
          {erroDaCarga !== null && (
            <div className="alert alert-error flex items-start gap-2" role="alert">
              <span className="flex-1">{erroDaCarga}</span>
              <button type="button" className="btn btn-sm btn-outline" onClick={carregar}>
                Tentar de novo
              </button>
            </div>
          )}
          {dados !== null && (
            <>
              <CabecalhoDaEquipe equipe={dados.equipe} />
              <div className="abas-da-equipe" role="tablist" aria-label="Seções da equipe">
                {ABAS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    id={`aba-da-equipe-${item.id}`}
                    aria-controls={`corpo-da-equipe-${item.id}`}
                    aria-selected={aba === item.id}
                    className="aba-da-equipe-botao"
                    onClick={() => setAba(item.id)}
                  >
                    {item.nome}
                  </button>
                ))}
              </div>
            </>
          )}
          {dados !== null && aba === "consumo" && (
            <div role="tabpanel" id="corpo-da-equipe-consumo" aria-labelledby="aba-da-equipe-consumo">
              <ConsumoDaEquipe />
            </div>
          )}
          {dados !== null && aba === "faturas" && (
            <div role="tabpanel" id="corpo-da-equipe-faturas" aria-labelledby="aba-da-equipe-faturas">
              <FaturasDaEquipe />
            </div>
          )}
          {dados !== null && aba === "assentos" && (
            <div role="tabpanel" id="corpo-da-equipe-assentos" aria-labelledby="aba-da-equipe-assentos" className="aba-da-equipe">
              {dados.equipe.assentosExcedentes > 0 && (
                <div className="alert alert-warning" role="alert">
                  Há {dados.equipe.assentosExcedentes}{" "}
                  {dados.equipe.assentosExcedentes === 1 ? "pessoa" : "pessoas"} além do contratado. Desvincule alguém antes de vincular novas pessoas.
                </div>
              )}
              <p className="hint">
                Para dar acesso, copie o código de ativação do assento e mande à pessoa: ela entra no app com o próprio
                e-mail e esse código.
              </p>
              {dados.assentos.length === 0 ? (
                <p className="hint">Nenhum assento nesta equipe.</p>
              ) : (
                <ListaDeAssentos
                  assentos={dados.assentos}
                  bloquearVinculo={dados.equipe.assentosExcedentes > 0}
                  aoTrocarAssento={trocarAssento}
                />
              )}
              <QuantidadeDeAssentos equipe={dados.equipe} aoTrocarEquipe={trocarEquipe} />
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function CabecalhoDaEquipe({ equipe }: { equipe: Equipe }) {
  return (
    <div className="card cabecalho-da-equipe" data-testid="cabecalho-da-equipe">
      <div className="min-w-0">
        <b className="text-primary">{equipe.razaoSocial}</b>
        <span className="hint">CNPJ {formatarCnpj(equipe.cnpj)}</span>
      </div>
      <dl className="resumo-da-equipe">
        <div>
          <dt>Plano</dt>
          <dd>{equipe.plano === "anual" ? "Anual" : "Mensal"}</dd>
        </div>
        <div>
          <dt>Situação</dt>
          <dd>{textoDaSituacao(equipe.situacao)}</dd>
        </div>
        <div>
          <dt>Pago até</dt>
          <dd>{data.format(new Date(equipe.pagaAte))}</dd>
        </div>
        <div>
          <dt>Assentos</dt>
          <dd>
            {equipe.assentosOcupados} de {equipe.assentosContratados} assentos ocupados
          </dd>
        </div>
      </dl>
    </div>
  );
}

interface PropsDaLista {
  assentos: Assento[];
  bloquearVinculo: boolean;
  aoTrocarAssento: (assento: Assento) => void;
}

function ListaDeAssentos({ assentos, bloquearVinculo, aoTrocarAssento }: PropsDaLista) {
  return (
    <table className="table tabela-da-equipe">
      <thead>
        <tr>
          <th scope="col">Pessoa</th>
          <th scope="col">Código de ativação</th>
          <th scope="col">Último uso</th>
          <th scope="col">Consumo do mês</th>
          <th scope="col">
            <span className="sr-only">Ações</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {assentos.map((assento) => (
          <LinhaDoAssento key={assento.id} assento={assento} bloquearVinculo={bloquearVinculo} aoTrocarAssento={aoTrocarAssento} />
        ))}
      </tbody>
    </table>
  );
}

interface PropsDaLinha {
  assento: Assento;
  bloquearVinculo: boolean;
  aoTrocarAssento: (assento: Assento) => void;
}

function LinhaDoAssento({ assento, bloquearVinculo, aoTrocarAssento }: PropsDaLinha) {
  const [email, setEmail] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    if (!copiado) return;
    const tempo = window.setTimeout(() => setCopiado(false), 2000);
    return () => window.clearTimeout(tempo);
  }, [copiado]);

  const vincular = (evento: FormEvent) => {
    evento.preventDefault();
    const limpo = email.trim();
    if (!EMAIL_VALIDO.test(limpo)) {
      setErro("Digite um e-mail válido, como nome@empresa.com.br.");
      return;
    }
    setErro(null);
    setEnviando(true);
    apiDaEquipe
      .vincular(assento.id, limpo)
      .then((novo) => {
        setEmail("");
        aoTrocarAssento(novo);
      })
      .catch((falha: unknown) => setErro(mensagemDeErro(falha)))
      .finally(() => setEnviando(false));
  };

  const desvincular = () => {
    setErro(null);
    setEnviando(true);
    apiDaEquipe
      .desvincular(assento.id)
      .then((novo) => {
        setConfirmando(false);
        aoTrocarAssento(novo);
      })
      .catch((falha: unknown) => setErro(mensagemDeErro(falha)))
      .finally(() => setEnviando(false));
  };

  const copiar = async (codigo: string) => {
    try {
      await navigator.clipboard.writeText(codigo);
      setCopiado(true);
    } catch {
      setErro("Não foi possível copiar. Selecione o código e copie à mão.");
    }
  };

  const vago = assento.email === null;
  const consumo = assento.consumoDoMes;

  return (
    <tr data-testid={`assento-${assento.id}`}>
      <td className="celula-da-pessoa">
        {vago ? (
          <form className="vincular-assento" onSubmit={vincular} noValidate>
            <span className="text-muted">Vago</span>
            <label className="sr-only" htmlFor={`email-${assento.id}`}>
              E-mail da pessoa
            </label>
            <input
              id={`email-${assento.id}`}
              className="input"
              type="email"
              placeholder="e-mail da pessoa"
              value={email}
              disabled={enviando || bloquearVinculo}
              onChange={(evento) => setEmail(evento.target.value)}
            />
            <button type="submit" className="btn btn-sm btn-cta" disabled={enviando || bloquearVinculo}>
              Vincular
            </button>
          </form>
        ) : (
          <span className="flex items-center gap-2">
            <span className="truncate">{assento.email}</span>
            {assento.gestor && <span className="etiqueta selo-do-gestor">Gestor</span>}
          </span>
        )}
        {erro !== null && (
          <p className="text-error erro-do-assento" role="alert">
            {erro}
          </p>
        )}
        {confirmando && (
          <div className="alert alert-warning confirmacao-do-assento" role="alertdialog" aria-label="Confirmar desvínculo">
            <p>
              {assento.email} perde o acesso em até 1 dia e o assento fica livre para outra pessoa.
            </p>
            <div className="flex gap-2">
              <button type="button" className="btn btn-sm btn-outline" onClick={() => setConfirmando(false)} disabled={enviando}>
                Cancelar
              </button>
              <button type="button" className="btn btn-sm btn-danger" onClick={desvincular} disabled={enviando}>
                Confirmar desvínculo
              </button>
            </div>
          </div>
        )}
      </td>
      <td data-rotulo="Código de ativação">
        {assento.codigoDeAtivacao === null ? (
          <span className="text-muted">—</span>
        ) : (
          <span className="codigo-do-assento">
            <code className="mono codigo-de-ativacao">{assento.codigoDeAtivacao}</code>
            <button
              type="button"
              className="btn btn-sm btn-outline"
              title="Mande este código à pessoa; ela entra no app com o próprio e-mail + o código"
              onClick={() => void copiar(assento.codigoDeAtivacao ?? "")}
            >
              {copiado ? "Copiado" : "Copiar"}
            </button>
          </span>
        )}
      </td>
      <td data-rotulo="Último uso">{vago ? <span className="text-muted">—</span> : descreverUltimoUso(assento.ultimoUsoEm)}</td>
      <td data-rotulo="Consumo do mês">
        {consumo === null ? (
          <span className="text-muted">—</span>
        ) : (
          <span>{formatarConsumoDoMes(consumo)}</span>
        )}
      </td>
      <td className="celula-das-acoes">
        {!vago && !assento.gestor && !confirmando && (
          <button type="button" className="btn btn-sm btn-outline" onClick={() => setConfirmando(true)}>
            Desvincular
          </button>
        )}
      </td>
    </tr>
  );
}

interface PropsDaQuantidade {
  equipe: Equipe;
  aoTrocarEquipe: (equipe: Equipe) => void;
}

function QuantidadeDeAssentos({ equipe, aoTrocarEquipe }: PropsDaQuantidade) {
  const [texto, setTexto] = useState(String(equipe.assentosContratados));
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [salvo, setSalvo] = useState(false);

  const quantidade = Number(texto);
  const inteira = texto.trim() !== "" && Number.isInteger(quantidade);
  const aviso = !inteira
    ? "Digite um número inteiro."
    : quantidade < MINIMO_DE_ASSENTOS
      ? `O mínimo é de ${MINIMO_DE_ASSENTOS} assentos.`
      : quantidade < equipe.assentosOcupados
        ? `Há ${equipe.assentosOcupados} assentos ocupados: desvincule alguém antes de reduzir.`
        : null;
  const podeSalvar = aviso === null && quantidade !== equipe.assentosContratados && !salvando;

  const salvar = (evento: FormEvent) => {
    evento.preventDefault();
    if (!podeSalvar) return;
    setErro(null);
    setSalvo(false);
    setSalvando(true);
    apiDaEquipe
      .alterarAssentosContratados(quantidade)
      .then((nova) => {
        aoTrocarEquipe(nova);
        setTexto(String(nova.assentosContratados));
        setSalvo(true);
      })
      .catch((falha: unknown) => setErro(mensagemDeErro(falha)))
      .finally(() => setSalvando(false));
  };

  return (
    <form className="card quantidade-de-assentos" onSubmit={salvar} noValidate>
      <div className="field">
        <label className="label" htmlFor="quantidade-de-assentos">
          Assentos contratados
        </label>
        <div className="flex items-center gap-2">
          <input
            id="quantidade-de-assentos"
            className="input campo-da-quantidade"
            type="number"
            min={Math.max(MINIMO_DE_ASSENTOS, equipe.assentosOcupados)}
            step={1}
            value={texto}
            onChange={(evento) => {
              setTexto(evento.target.value);
              setSalvo(false);
            }}
          />
          <button type="submit" className="btn btn-sm btn-cta" disabled={!podeSalvar}>
            {salvando ? "Salvando…" : "Alterar assentos"}
          </button>
        </div>
        <span className="hint">
          O Stripe cobra ou credita a diferença de forma proporcional aos dias que faltam no período. Não dá para ficar
          abaixo dos assentos ocupados.
        </span>
        {aviso !== null && (
          <span className="text-warning" role="status">
            {aviso}
          </span>
        )}
        {erro !== null && (
          <span className="text-error" role="alert">
            {erro}
          </span>
        )}
        {salvo && (
          <span className="text-success" role="status">
            Quantidade de assentos alterada.
          </span>
        )}
      </div>
    </form>
  );
}
