import { useEffect, useState } from "react";

import { t, type ChaveDeTexto } from "../../i18n";
import type { DadosDaConfiguracao, EsforcoDeRaciocinio, EsforcosHerdados, Motor } from "../../shared/api/tipos";
import { type DescricaoDoMotor, useMotoresDoCatalogo } from "../../shared/catalogoDosMotores";
import {
  aceitaEsforco,
  DICA_DO_ESFORCO_SEM_SUPORTE,
  esforcoQueValeNoMotor,
} from "../../shared/esforcoDosMotores";
import { AVISO_DO_ULTRACODE, ROTULOS_DOS_ESFORCOS } from "../../shared/formatacao";
import {
  avisoDoMotor,
  motivoDoMotorIndisponivel,
  type SituacaoDosMotores,
} from "../../shared/hooks/useDadosDaConfiguracao";
import {
  aceitaModelosClaude,
  comMotorDoPapel,
  motorDoOrquestradorDe,
  motorDosSubagentesDe,
  ordemDeReservaDe,
  rotuloDoMotor,
} from "../../shared/modelos";
import {
  apiDasPermissoesDoComputador,
  controleDoComputadorDisponivel,
  type PermissaoDoComputador,
  type PermissoesDoComputador,
} from "../../shared/ponteDoDesktop";
import "../../theme/motores.css";
import { AvisoDoEsforcoHerdado, Rotulo } from "./LinhasDaConfiguracao";
import { MenuDeModelo } from "./MenuDeModelo";

/*
 * As linhas da configuração que dependem do motor (o Claude Code, os outros CLIs embutidos e os agentes ACP
 * cadastrados): o motor e o modelo de cada papel, a ordem de reserva e o navegador do agente. Usadas pela criação
 * (NoRascunho) e pela ⚙ do terminal (CamposDaConfiguracao), que mostram exatamente as mesmas linhas. Os motores vêm
 * do catálogo da tela (`GET /api/motores`); antes dele, valem os embutidos.
 */

/** A frase de que a reserva assume o pedido (a explicação da ordem de reserva). */
export const EXPLICACAO_DA_RESERVA = t("canvasConfiguracoes.motores.explicacaoReserva");

/** O aviso do navegador do agente: o que ele pode fazer sem pedir aprovação. */
export const AVISO_DO_NAVEGADOR_DO_AGENTE = t("canvasConfiguracoes.motores.avisoNavegador");

/**
 * Os motores do catálogo e, no fim, os já escolhidos que ele não tem (um agente removido, ou o nome dele ainda
 * chegando): o que está salvo nunca some da tela.
 */
function comOsEscolhidos(catalogo: readonly DescricaoDoMotor[], escolhidos: readonly Motor[]): Motor[] {
  const motores = catalogo.map((item) => item.motor);
  for (const motor of escolhidos) {
    if (!motores.includes(motor)) {
      motores.push(motor);
    }
  }
  return motores;
}

interface PropsDoMotor {
  id: string;
  rotulo: string;
  motor: Motor;
  aoEscolher: (motor: Motor) => void;
  situacao: SituacaoDosMotores;
  catalogo: readonly DescricaoDoMotor[];
}

function OpcaoDoMotor({ candidato, escolhido, situacao }: { candidato: Motor; escolhido: Motor; situacao: SituacaoDosMotores }) {
  const motivo = motivoDoMotorIndisponivel(situacao, candidato);
  return (
    <option value={candidato} disabled={motivo !== null && candidato !== escolhido} title={motivo ?? undefined}>
      {rotuloDoMotor(candidato)}
      {motivo !== null ? t("canvasConfiguracoes.motores.naoInstaladoParen") : ""}
    </option>
  );
}

/**
 * O motor de um papel. Um motor que o servidor diz não estar instalado aparece desabilitado, com o motivo; o motor
 * já escolhido nunca é desabilitado (ele pode ter sido salvo quando o CLI estava lá). Com agentes ACP cadastrados,
 * a lista se divide em "Embutidos" e "Agentes ACP".
 */
function SeletorDoMotor({ id, rotulo, motor, aoEscolher, situacao, catalogo }: PropsDoMotor) {
  const motores = comOsEscolhidos(catalogo, [motor]);
  const ehAcp = (candidato: Motor) => catalogo.find((item) => item.motor === candidato)?.tipo === "acp";
  const embutidos = motores.filter((candidato) => !ehAcp(candidato));
  const agentes = motores.filter(ehAcp);
  return (
    <select
      id={id}
      className="select select-compacto select-do-motor"
      aria-label={rotulo}
      value={motor}
      onChange={(evento) => aoEscolher(evento.target.value)}
    >
      {agentes.length === 0 ? (
        embutidos.map((candidato) => <OpcaoDoMotor key={candidato} candidato={candidato} escolhido={motor} situacao={situacao} />)
      ) : (
        <>
          <optgroup label={t("canvasConfiguracoes.motores.embutidos")}>
            {embutidos.map((candidato) => (
              <OpcaoDoMotor key={candidato} candidato={candidato} escolhido={motor} situacao={situacao} />
            ))}
          </optgroup>
          <optgroup label={t("canvasConfiguracoes.motores.agentesAcp")}>
            {agentes.map((candidato) => (
              <OpcaoDoMotor key={candidato} candidato={candidato} escolhido={motor} situacao={situacao} />
            ))}
          </optgroup>
        </>
      )}
    </select>
  );
}

/** Por que o motor escolhido pode falhar (não instalado, sem login); nada quando está tudo certo. */
function AvisosDoMotorEscolhido({ motor, situacao }: { motor: Motor; situacao: SituacaoDosMotores }) {
  const indisponivel = motivoDoMotorIndisponivel(situacao, motor);
  const aviso = indisponivel ?? avisoDoMotor(situacao, motor);
  return aviso === null ? null : <span className="hint-warning">{aviso}</span>;
}

/**
 * Só quando não deu para verificar os motores. Os não instalados já aparecem como "(não instalado)" no seletor, com o
 * motivo no `title`, e o do motor escolhido no aviso dele: listar todos aqui repetia o escolhido e enchia a linha.
 */
function MotoresNaoVerificados({ situacao }: { situacao: SituacaoDosMotores }) {
  return situacao.naoVerificou ? <span className="hint">{t("canvasConfiguracoes.motores.naoVerificou")}</span> : null;
}

function AvisoDoEsforcoDoCli({ motor, escolhido }: { motor: Motor; escolhido: EsforcoDeRaciocinio }) {
  if (!aceitaEsforco(motor)) {
    return <span className="hint">{DICA_DO_ESFORCO_SEM_SUPORTE}</span>;
  }
  const vale = esforcoQueValeNoMotor(motor, escolhido);
  return vale === escolhido ? null : (
    <span className="hint">
      {t("canvasConfiguracoes.motores.esforcoNaoExiste", { escolhido: ROTULOS_DOS_ESFORCOS[escolhido], motor: rotuloDoMotor(motor), vale: ROTULOS_DOS_ESFORCOS[vale].toLowerCase() })}
    </span>
  );
}

interface PropsDosPapeis {
  /** Prefixo dos ids dos campos (um `useId` do formulário). */
  idDoCampo: string;
  valor: DadosDaConfiguracao;
  aoMudar: (configuracao: DadosDaConfiguracao) => void;
  motores: SituacaoDosMotores;
  /** O esforço que o Claude Code usaria em "padrao" (só vale com o motor Claude Code). */
  herdados: EsforcosHerdados | null;
}

/**
 * Uma linha de configuração com os dois papéis, cada um com o motor e o modelo: o Orquestrador (que conversa com o
 * usuário) e os Subagentes (que trabalham em paralelo). No motor que fala os modelos do Claude (o Claude Code), o
 * modelo vem com o menu de esforço; nos outros, "Padrão do CLI" ou um id e, nos CLIs que o aceitam (Codex, Copilot,
 * Antigravity), o seletor de esforço com os níveis deles; num agente cadastrado, uma dica no lugar do esforço.
 */
/** Escolher modelo ou esforço do orquestrador à mão desliga o Automático (e só então acrescenta o campo). */
function semAutomatico(valor: DadosDaConfiguracao): Partial<DadosDaConfiguracao> {
  return valor.modelosAutomaticos === true ? { modelosAutomaticos: false } : {};
}

export function LinhaDosPapeis({ idDoCampo, valor, aoMudar, motores, herdados }: PropsDosPapeis) {
  const catalogo = useMotoresDoCatalogo();
  const motorDoOrquestrador = motorDoOrquestradorDe(valor);
  const motorDosSubagentes = motorDosSubagentesDe(valor);
  const orquestradorNoClaude = aceitaModelosClaude(motorDoOrquestrador);
  const subagentesNoClaude = aceitaModelosClaude(motorDosSubagentes);

  return (
    <div className="linha-da-criacao">
      <Rotulo
        htmlFor={`${idDoCampo}-orquestrador`}
        titulo={t("canvasConfiguracoes.motores.orquestrador")}
        dica={t("canvasConfiguracoes.motores.orquestradorDica")}
        explicacao={t("canvasConfiguracoes.motores.orquestradorExplicacao")}
        alinharAoTopo
      />
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <SeletorDoMotor
            id={`${idDoCampo}-motor-do-orquestrador`}
            rotulo={t("canvasConfiguracoes.motores.motorDoOrquestrador")}
            motor={motorDoOrquestrador}
            aoEscolher={(motor) => aoMudar(comMotorDoPapel(valor, "orquestrador", motor))}
            situacao={motores}
            catalogo={catalogo}
          />
          <MenuDeModelo
            id={`${idDoCampo}-orquestrador`}
            rotulo={t("canvasConfiguracoes.motores.modeloDoOrquestrador")}
            motor={motorDoOrquestrador}
            modelo={valor.modeloDoOrquestrador}
            esforco={valor.esforcoDoOrquestrador}
            comUltracode
            aoEscolherModelo={(modelo) =>
              aoMudar({ ...valor, modeloDoOrquestrador: modelo, ...semAutomatico(valor) })
            }
            aoEscolherEsforco={(esforco) =>
              aoMudar({ ...valor, esforcoDoOrquestrador: esforco, ...semAutomatico(valor) })
            }
          />
        </div>
        {orquestradorNoClaude ? (
          <>
            <AvisoDoEsforcoHerdado esforco={valor.esforcoDoOrquestrador} herdado={herdados?.orquestrador ?? null} />
            {valor.esforcoDoOrquestrador === "ultracode" && <span className="hint-warning">{AVISO_DO_ULTRACODE}</span>}
          </>
        ) : (
          <AvisoDoEsforcoDoCli motor={motorDoOrquestrador} escolhido={valor.esforcoDoOrquestrador} />
        )}
        <AvisosDoMotorEscolhido motor={motorDoOrquestrador} situacao={motores} />
        <MotoresNaoVerificados situacao={motores} />
      </div>

      <Rotulo
        htmlFor={`${idDoCampo}-subagentes`}
        titulo={t("canvasConfiguracoes.motores.subagentes")}
        dica={t("canvasConfiguracoes.motores.subagentesDica")}
        explicacao={t("canvasConfiguracoes.motores.subagentesExplicacao")}
        alinharAoTopo
      />
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <SeletorDoMotor
            id={`${idDoCampo}-motor-dos-subagentes`}
            rotulo={t("canvasConfiguracoes.motores.motorDosSubagentes")}
            motor={motorDosSubagentes}
            aoEscolher={(motor) => aoMudar(comMotorDoPapel(valor, "subagentes", motor))}
            situacao={motores}
            catalogo={catalogo}
          />
          <MenuDeModelo
            id={`${idDoCampo}-subagentes`}
            rotulo={t("canvasConfiguracoes.motores.modeloDosSubagentes")}
            motor={motorDosSubagentes}
            modelo={valor.modeloDosSubagentes}
            esforco={valor.esforcoDosSubagentes}
            aoEscolherModelo={(modelo) => aoMudar({ ...valor, modeloDosSubagentes: modelo })}
            aoEscolherEsforco={(esforco) => aoMudar({ ...valor, esforcoDosSubagentes: esforco })}
          />
        </div>
        {subagentesNoClaude ? (
          <AvisoDoEsforcoHerdado esforco={valor.esforcoDosSubagentes} herdado={herdados?.subagentes ?? null} />
        ) : (
          <AvisoDoEsforcoDoCli motor={motorDosSubagentes} escolhido={valor.esforcoDosSubagentes} />
        )}
        {motorDosSubagentes !== motorDoOrquestrador && <AvisosDoMotorEscolhido motor={motorDosSubagentes} situacao={motores} />}
      </div>
    </div>
  );
}

/** Os outros motores, na ordem em que a tela mostra: os da reserva (na ordem dela) e depois os demais do catálogo. */
function motoresDaLista(
  catalogo: readonly DescricaoDoMotor[],
  motorDoOrquestrador: Motor,
  reserva: readonly Motor[],
): { motor: Motor; marcado: boolean }[] {
  const marcados = reserva.filter((motor) => motor !== motorDoOrquestrador);
  const demais = catalogo
    .map((item) => item.motor)
    .filter((motor) => motor !== motorDoOrquestrador && !marcados.includes(motor));
  return [
    ...marcados.map((motor) => ({ motor, marcado: true })),
    ...demais.map((motor) => ({ motor, marcado: false })),
  ];
}

/**
 * A ordem de reserva: os outros motores, com uma caixa para marcar quem pode assumir o pedido e setas para mudar a
 * ordem dos marcados. O primeiro marcado é o primeiro a assumir.
 */
export function LinhaDaReserva({
  valor,
  aoMudar,
  motores,
}: {
  valor: DadosDaConfiguracao;
  aoMudar: (configuracao: DadosDaConfiguracao) => void;
  motores: SituacaoDosMotores;
}) {
  const catalogo = useMotoresDoCatalogo();
  const motorDoOrquestrador = motorDoOrquestradorDe(valor);
  const reserva = ordemDeReservaDe(valor).filter((motor) => motor !== motorDoOrquestrador);
  const itens = motoresDaLista(catalogo, motorDoOrquestrador, reserva);

  function definir(nova: readonly Motor[]): void {
    aoMudar({ ...valor, ordemDeReserva: [...nova] });
  }

  function alternar(motor: Motor, marcado: boolean): void {
    definir(marcado ? [...reserva, motor] : reserva.filter((existente) => existente !== motor));
  }

  function mover(motor: Motor, passo: -1 | 1): void {
    const indice = reserva.indexOf(motor);
    const destino = indice + passo;
    if (indice < 0 || destino < 0 || destino >= reserva.length) {
      return;
    }
    const nova = [...reserva];
    nova.splice(indice, 1);
    nova.splice(destino, 0, motor);
    definir(nova);
  }

  return (
    <div className="linha-da-criacao">
      <Rotulo
        titulo={t("canvasConfiguracoes.motores.reserva")}
        dica={t("canvasConfiguracoes.motores.reservaDica")}
        explicacao={`${EXPLICACAO_DA_RESERVA} ${t("canvasConfiguracoes.motores.reservaExplicacao")}`}
        alinharAoTopo
      />
      <div className="flex min-w-0 flex-col gap-1.5">
        <div role="group" aria-label={t("canvasConfiguracoes.motores.ordemDeReserva")} className="lista-da-reserva">
          {itens.map(({ motor, marcado }) => {
            const posicao = reserva.indexOf(motor);
            const motivo = motivoDoMotorIndisponivel(motores, motor);
            return (
              <div key={motor} className="item-da-reserva">
                <label className="flex min-w-0 items-center gap-1.5 text-[12.5px]" title={motivo ?? undefined}>
                  <input
                    type="checkbox"
                    checked={marcado}
                    disabled={motivo !== null && !marcado}
                    onChange={(evento) => alternar(motor, evento.target.checked)}
                  />
                  <span className="truncate">{rotuloDoMotor(motor)}</span>
                  {motivo !== null && <span className="text-muted">{t("canvasConfiguracoes.motores.naoInstaladoParen2")}</span>}
                </label>
                {marcado && (
                  <>
                    <span className="mono ordem-da-reserva" aria-hidden="true">
                      {posicao + 1}º
                    </span>
                    <button
                      type="button"
                      className="botao-icone botao-da-reserva"
                      title={t("canvasConfiguracoes.motores.passarAntes", { motor: rotuloDoMotor(motor) })}
                      aria-label={t("canvasConfiguracoes.motores.subir", { motor: rotuloDoMotor(motor) })}
                      disabled={posicao === 0}
                      onClick={() => mover(motor, -1)}
                    >
                      <span aria-hidden="true">↑</span>
                    </button>
                    <button
                      type="button"
                      className="botao-icone botao-da-reserva"
                      title={t("canvasConfiguracoes.motores.passarDepois", { motor: rotuloDoMotor(motor) })}
                      aria-label={t("canvasConfiguracoes.motores.descer", { motor: rotuloDoMotor(motor) })}
                      disabled={posicao === reserva.length - 1}
                      onClick={() => mover(motor, 1)}
                    >
                      <span aria-hidden="true">↓</span>
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
        <span className="hint">{EXPLICACAO_DA_RESERVA}</span>
      </div>
    </div>
  );
}

/** O liga e desliga de "Compactar conversas longas" (ADR-47): só o turno do Orquestrador no Claude Code. */
export function LinhaDaCompactacao({
  valor,
  aoMudar,
}: {
  valor: DadosDaConfiguracao;
  aoMudar: (configuracao: DadosDaConfiguracao) => void;
}) {
  const ligado = valor.compactarConversasLongas === true;
  return (
    <div className="linha-da-criacao">
      <Rotulo
        titulo={t("canvasConfiguracoes.motores.contexto")}
        dica={t("canvasConfiguracoes.motores.contextoDica")}
        explicacao={t("canvasConfiguracoes.motores.contextoExplicacao")}
      />
      <div className="flex min-w-0 flex-col gap-1">
        <button
          type="button"
          role="switch"
          className="interruptor self-start"
          aria-checked={ligado}
          onClick={() => aoMudar({ ...valor, compactarConversasLongas: !ligado })}
        >
          <span className="interruptor-trilho" aria-hidden="true" />
          {t("canvasConfiguracoes.motores.compactar")}
        </button>
      </div>
    </div>
  );
}

const PERMISSOES_DO_COMPUTADOR: ReadonlyArray<{ tipo: PermissaoDoComputador; rotulo: ChaveDeTexto }> = [
  { tipo: "acessibilidade", rotulo: "canvasConfiguracoes.motores.permissaoAcessibilidade" },
  { tipo: "gravacaoDeTela", rotulo: "canvasConfiguracoes.motores.permissaoGravacaoDeTela" },
];

/**
 * No app do Mac, o estado das permissões do macOS que o controle do computador usa, com "Abrir Ajustes" em cada
 * uma que falta. Consulta ao montar e de novo quando a janela volta ao foco (o usuário voltou dos Ajustes).
 * Fora do Mac (ou com uma ponte antiga), não mostra nada.
 */
function PermissoesDoMac() {
  const [api] = useState(apiDasPermissoesDoComputador);
  const [permissoes, setPermissoes] = useState<PermissoesDoComputador | null>(null);

  useEffect(() => {
    if (api === null) return;
    let ativo = true;
    const consultar = () => {
      api
        .consultar()
        .then((estado) => {
          if (ativo) setPermissoes(estado);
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
  return (
    <ul className="flex min-w-0 flex-col gap-1" aria-label={t("canvasConfiguracoes.motores.permissoesDoMac")}>
      {PERMISSOES_DO_COMPUTADOR.map(({ tipo, rotulo }) => {
        const liberada = permissoes[tipo];
        const nome = t(rotulo);
        return (
          <li key={tipo} className="flex min-w-0 flex-wrap items-center gap-x-2">
            <span className={liberada ? "hint" : "hint-warning"}>
              {nome}:{" "}
              {liberada
                ? t("canvasConfiguracoes.motores.permissaoLiberada")
                : t("canvasConfiguracoes.motores.permissaoFaltando")}
            </span>
            {!liberada && (
              <button
                type="button"
                className="botao-de-texto"
                aria-label={t("canvasConfiguracoes.motores.abrirAjustesDe", { permissao: nome })}
                onClick={() => {
                  api.abrirAjustes(tipo).catch(() => undefined);
                }}
              >
                {t("canvasConfiguracoes.motores.abrirAjustes")}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** O liga e desliga do controle do computador (tela, mouse e teclado). No app do Windows e do Mac. */
export function LinhaDoComputador({
  valor,
  aoMudar,
}: {
  valor: DadosDaConfiguracao;
  aoMudar: (configuracao: DadosDaConfiguracao) => void;
}) {
  const ligado = valor.controleDoComputador === true;
  const disponivel = controleDoComputadorDisponivel();
  return (
    <div className="linha-da-criacao">
      <Rotulo
        titulo={t("canvasConfiguracoes.motores.computador")}
        dica={t("canvasConfiguracoes.motores.computadorDica")}
        explicacao={t("canvasConfiguracoes.motores.computadorExplicacao")}
        alinharAoTopo
      />
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            role="switch"
            className="interruptor"
            aria-checked={ligado && disponivel}
            disabled={!disponivel}
            aria-describedby={disponivel ? undefined : "computador-indisponivel"}
            onClick={() => aoMudar({ ...valor, controleDoComputador: !ligado })}
          >
            <span className="interruptor-trilho" aria-hidden="true" />
            {t("canvasConfiguracoes.motores.computador")}
          </button>
        </div>
        {!disponivel && (
          <span id="computador-indisponivel" className="hint-warning">
            {t("canvasConfiguracoes.motores.computadorIndisponivel")}
          </span>
        )}
        {disponivel && <PermissoesDoMac />}
      </div>
    </div>
  );
}

/**
 * O liga e desliga do navegador do agente: um navegador próprio do orquestrador, que o agente controla sem pedir
 * aprovação a cada ação e que guarda os logins feitos nele. O aviso fica sempre à vista.
 */
export function LinhaDoNavegador({
  valor,
  aoMudar,
}: {
  valor: DadosDaConfiguracao;
  aoMudar: (configuracao: DadosDaConfiguracao) => void;
}) {
  const ligado = valor.navegadorDoAgente === true;
  return (
    <div className="linha-da-criacao">
      <Rotulo
        titulo={t("canvasConfiguracoes.motores.navegador")}
        dica={t("canvasConfiguracoes.motores.navegadorDica")}
        explicacao={t("canvasConfiguracoes.motores.navegadorExplicacao", { aviso: AVISO_DO_NAVEGADOR_DO_AGENTE })}
        alinharAoTopo
      />
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            role="switch"
            className="interruptor"
            aria-checked={ligado}
            onClick={() => aoMudar({ ...valor, navegadorDoAgente: !ligado })}
          >
            <span className="interruptor-trilho" aria-hidden="true" />
            {t("canvasConfiguracoes.motores.navegadorDoAgente")}
          </button>
        </div>
        <span className="hint-warning">{AVISO_DO_NAVEGADOR_DO_AGENTE}</span>
      </div>
    </div>
  );
}
