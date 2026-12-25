import { useEffect, useState } from "react";

import { mensagemDeErro } from "../../shared/api/cliente";
import {
  apiDasPermissoesDoComputador,
  type PermissaoDoComputador,
  type PermissoesDoComputador,
} from "../../shared/ponteDoDesktop";
import { t, type ChaveDeTexto } from "../../i18n";

interface Props {
  /** As permissões que faltaram a um comando do computador neste pedido; vazio no aviso proativo. */
  faltando: readonly PermissaoDoComputador[];
  /** Aviso ao ligar o controle do computador, antes de algum comando falhar: sem "Continuar". */
  proativo?: boolean;
  /** Reenvia um pedido curto para o Orquestrador retomar; ausente, o cartão não oferece continuar. */
  aoContinuar?: () => Promise<void>;
  /** Sem servidor ou com um pedido rodando: não dá para continuar agora. */
  desabilitado?: boolean;
}

const ORDEM: readonly PermissaoDoComputador[] = ["acessibilidade", "gravacaoDeTela"];

const TEXTOS: Record<PermissaoDoComputador, { nome: ChaveDeTexto; porque: ChaveDeTexto }> = {
  acessibilidade: { nome: "canvasNos.permissoesDoMac.acessibilidade", porque: "canvasNos.permissoesDoMac.porqueAcessibilidade" },
  gravacaoDeTela: { nome: "canvasNos.permissoesDoMac.gravacaoDeTela", porque: "canvasNos.permissoesDoMac.porqueGravacaoDeTela" },
};

/** Cadeado: falta uma permissão do sistema. */
function IconeDeCadeado() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4.5" y="10.5" width="15" height="10" rx="2" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
      <circle cx="12" cy="15.5" r="1.3" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * No app do Mac, o cartão que leva direto ao painel dos Ajustes do Sistema da permissão que falta ao controle
 * do computador (Acessibilidade ou Gravação de Tela). Consulta a ponte ao montar e de novo quando a janela
 * volta ao foco (o usuário voltou dos Ajustes): a linha liberada mostra "Liberada" e, com tudo liberado, o
 * botão "Continuar" retoma o pedido. Uma linha mostrada continua no cartão depois de liberada.
 * Fora do Mac (ou com uma ponte antiga), não mostra nada.
 */
export function CartaoDasPermissoesDoMac({ faltando, proativo = false, aoContinuar, desabilitado = false }: Props) {
  const [api] = useState(apiDasPermissoesDoComputador);
  const [permissoes, setPermissoes] = useState<PermissoesDoComputador | null>(null);
  // As que já faltaram em alguma consulta: continuam no cartão, agora como "Liberada".
  const [jaFaltaram, setJaFaltaram] = useState<readonly PermissaoDoComputador[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [continuou, setContinuou] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (api === null) return;
    let ativo = true;
    const consultar = () => {
      api
        .consultar()
        .then((estado) => {
          if (!ativo) return;
          setPermissoes(estado);
          setJaFaltaram((antes) => {
            const novas = ORDEM.filter((tipo) => !estado[tipo] && !antes.includes(tipo));
            return novas.length === 0 ? antes : [...antes, ...novas];
          });
        })
        .catch(() => undefined);
    };
    consultar();
    window.addEventListener("focus", consultar);
    return () => {
      ativo = false;
      window.removeEventListener("focus", consultar);
    };
  }, [api]);

  if (api === null || permissoes === null || permissoes.plataforma !== "mac") return null;
  const linhas = ORDEM.filter((tipo) => faltando.includes(tipo) || jaFaltaram.includes(tipo));
  if (linhas.length === 0) return null;
  const tudoLiberado = linhas.every((tipo) => permissoes[tipo]);

  const continuar = async () => {
    if (aoContinuar === undefined || enviando) return;
    setErro(null);
    setEnviando(true);
    try {
      await aoContinuar();
      setContinuou(true);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div
      className={`cartao-de-pergunta ${tudoLiberado ? "cartao-de-pergunta-respondida" : "cartao-de-pergunta-pendente"}`}
      role="group"
      aria-label={t("canvasNos.permissoesDoMac.aria")}
    >
      <div className="cabecalho-do-cartao">
        <span className="icone-do-cartao" aria-hidden="true">
          <IconeDeCadeado />
        </span>
        <span className="rotulo-tecnico">
          {t(
            tudoLiberado
              ? "canvasNos.permissoesDoMac.tituloLiberado"
              : linhas.length > 1
                ? "canvasNos.permissoesDoMac.tituloDuas"
                : "canvasNos.permissoesDoMac.tituloUma",
          )}
        </span>
      </div>
      {!tudoLiberado && (
        <p className="texto-longo">
          {t(proativo ? "canvasNos.permissoesDoMac.introProativa" : "canvasNos.permissoesDoMac.intro")}
        </p>
      )}
      <ul className="flex flex-col gap-2" aria-label={t("canvasNos.permissoesDoMac.listaAria")}>
        {linhas.map((tipo) => {
          const liberada = permissoes[tipo];
          const nome = t(TEXTOS[tipo].nome);
          return (
            <li key={tipo} className="flex flex-col gap-1">
              <p className="texto-longo">{t(TEXTOS[tipo].porque)}</p>
              {liberada ? (
                <p className="hint" role="status">
                  {t("canvasNos.permissoesDoMac.liberada", { permissao: nome })}
                </p>
              ) : (
                <div className="flex">
                  <button
                    type="button"
                    className="btn btn-sm btn-cta"
                    aria-label={t("canvasNos.permissoesDoMac.abrirAjustesDe", { permissao: nome })}
                    onClick={() => {
                      api.abrirAjustes(tipo).catch(() => undefined);
                    }}
                  >
                    {t("canvasNos.permissoesDoMac.abrirAjustes")}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {linhas.includes("gravacaoDeTela") && <p className="hint">{t("canvasNos.permissoesDoMac.reabrir")}</p>}
      {tudoLiberado &&
        aoContinuar !== undefined &&
        (continuou ? (
          <p className="texto-longo" role="status">
            {t("canvasNos.permissoesDoMac.continuou")}
          </p>
        ) : (
          <div className="flex">
            <button
              type="button"
              className="btn btn-sm btn-cta"
              disabled={desabilitado || enviando}
              aria-busy={enviando}
              onClick={() => void continuar()}
            >
              {t("canvasNos.permissoesDoMac.continuar")}
            </button>
          </div>
        ))}
      {!tudoLiberado && !proativo && <p className="hint">{t("canvasNos.permissoesDoMac.dicaDeVolta")}</p>}
      {erro !== null && (
        <p className="texto-longo text-error" role="alert">
          {erro}
        </p>
      )}
    </div>
  );
}
