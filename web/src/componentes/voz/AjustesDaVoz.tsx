import { useEffect, useState, type KeyboardEvent as EventoDeTecladoReact } from "react";

import { mensagemDeErro } from "../../shared/api/cliente";
import { apiDaVoz, type AlteracaoDaVoz, type ConfiguracaoDaVoz } from "../../shared/api/voz";
import { MODELOS_DO_CHAT } from "../../shared/modelos";
import type { ApiDaVozNaPonte } from "../../shared/ponteDoDesktop";
import { t } from "../../i18n";
import { aceleradorDoEvento, atalhoLegivel } from "./atalho";

interface Props {
  ponte: ApiDaVozNaPonte;
  configuracao: ConfiguracaoDaVoz | null;
  aoMudarConfiguracao: (configuracao: ConfiguracaoDaVoz) => void;
  /** Avisa enquanto o campo do atalho captura teclas (o Esc do painel não deve fechar). */
  aoCapturar: (capturando: boolean) => void;
  noMac: boolean;
}

/** Os ajustes compactos do painel de voz: atalho global, resposta falada e modelo. */
export function AjustesDaVoz({ ponte, configuracao, aoMudarConfiguracao, aoCapturar, noMac }: Props) {
  const [atalho, setAtalho] = useState<string | null>(null);
  const [capturando, setCapturando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    ponte.lerAtalho().then(
      (atual) => {
        if (vivo) setAtalho(atual);
      },
      (motivo: unknown) => {
        if (vivo) setErro(mensagemDeErro(motivo));
      },
    );
    return () => {
      vivo = false;
    };
  }, [ponte]);

  useEffect(() => {
    aoCapturar(capturando);
  }, [capturando, aoCapturar]);

  const capturar = (evento: EventoDeTecladoReact<HTMLButtonElement>) => {
    if (!capturando) return;
    evento.preventDefault();
    evento.stopPropagation();
    if (evento.key === "Escape") {
      setCapturando(false);
      return;
    }
    const acelerador = aceleradorDoEvento(evento.nativeEvent, noMac);
    if (acelerador === null) return;
    setCapturando(false);
    void (async () => {
      try {
        const resultado = await ponte.definirAtalho(acelerador);
        if (resultado.ok) {
          setAtalho(acelerador);
          setErro(null);
        } else {
          setErro(resultado.erro ?? t("voz.ajustes.recusado"));
        }
      } catch (motivo) {
        setErro(mensagemDeErro(motivo));
      }
    })();
  };

  const salvar = async (alteracao: AlteracaoDaVoz) => {
    try {
      aoMudarConfiguracao(await apiDaVoz.salvarConfiguracao(alteracao));
      setErro(null);
    } catch (motivo) {
      setErro(mensagemDeErro(motivo));
    }
  };

  const atalhoVisivel = atalho === null ? null : atalhoLegivel(atalho, noMac);

  return (
    <section className="voz-ajustes" aria-label={t("voz.ajustes")}>
      <div className="voz-ajustes-linha">
        <span className="label">{t("voz.ajustes.atalho")}</span>
        <button
          type="button"
          className={`btn btn-outline btn-sm voz-atalho${capturando ? " voz-atalho-capturando" : ""}`}
          onClick={() => setCapturando(true)}
          onKeyDown={capturar}
          onBlur={() => setCapturando(false)}
          aria-label={
            capturando
              ? t("voz.ajustes.capturandoRotulo")
              : t("voz.ajustes.atalhoRotulo", { atalho: atalhoVisivel ?? t("voz.ajustes.carregando") })
          }
        >
          {capturando ? t("voz.ajustes.capturando") : (atalhoVisivel ?? "…")}
        </button>
      </div>
      <label className="voz-ajustes-linha">
        <span className="label">{t("voz.ajustes.respostaFalada")}</span>
        <input
          type="checkbox"
          checked={configuracao?.respostaFalada ?? false}
          disabled={configuracao === null}
          onChange={(evento) => void salvar({ respostaFalada: evento.target.checked })}
        />
      </label>
      <label className="voz-ajustes-linha">
        <span className="label">{t("voz.ajustes.modelo")}</span>
        <select
          className="input voz-ajustes-select"
          value={configuracao?.modelo ?? ""}
          disabled={configuracao === null}
          onChange={(evento) => void salvar({ modelo: evento.target.value })}
        >
          {MODELOS_DO_CHAT.map((item) => (
            <option key={item.modelo} value={item.modelo}>
              {item.nome} {item.versao}
            </option>
          ))}
        </select>
      </label>
      {erro !== null && (
        <p className="alert alert-error voz-ajustes-erro" role="alert">
          {erro}
        </p>
      )}
    </section>
  );
}
