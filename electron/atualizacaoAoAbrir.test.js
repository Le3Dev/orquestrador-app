"use strict";

const { EventEmitter } = require("node:events");
// O vitest não pode ser carregado por require(); o resto do arquivo segue em CommonJS.
import { describe, expect, it } from "vitest";

const { criarServicoDeAtualizacao } = require("./atualizacao");
const {
  LIMITE_DE_FALHAS_AO_ABRIR,
  TEMPO_LIMITE_DA_INSTALACAO_AO_ABRIR_MS,
  TOKENS_DO_AVISO,
  criarRegistroDaVersaoBaixada,
  decidirInstalacaoAoAbrir,
  esperarEInstalar,
  paginaDoAvisoDeAtualizacao,
  tentarInstalarAoAbrir,
  urlDoAvisoDeAtualizacao,
} = require("./atualizacaoAoAbrir");

// Arquivo em memória no lugar do registro em disco.
function criarArquivoFalso(inicial = null) {
  const arquivo = { texto: inicial, gravacoes: 0, falharAoGravar: false };
  const registro = criarRegistroDaVersaoBaixada({
    lerArquivo: () => {
      if (arquivo.texto === null) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
      return arquivo.texto;
    },
    gravarArquivo: (texto) => {
      if (arquivo.falharAoGravar) throw new Error("EPERM: disco protegido");
      arquivo.texto = texto;
      arquivo.gravacoes += 1;
    },
    apagarArquivo: () => {
      arquivo.texto = null;
    },
  });
  return { arquivo, registro };
}

// Atualizador falso no formato do autoUpdater do electron-updater.
function criarAtualizadorFalso({ aoVerificar, aoInstalar } = {}) {
  const atualizador = new EventEmitter();
  // O autoUpdater real assina o próprio "error"; sem ouvinte, o EventEmitter lançaria.
  atualizador.on("error", () => {});
  atualizador.verificacoes = 0;
  atualizador.instalacoes = [];
  atualizador.checkForUpdates = () => {
    atualizador.verificacoes += 1;
    atualizador.emit("checking-for-update");
    return aoVerificar ? aoVerificar(atualizador) : new Promise(() => {});
  };
  atualizador.quitAndInstall = (...argumentos) => {
    atualizador.instalacoes.push(argumentos);
    if (aoInstalar) aoInstalar(atualizador);
  };
  return atualizador;
}

// O instalador em cache é reaproveitado: a verificação já emite "update-downloaded".
const comInstaladorEmCache = (versao) => (a) => {
  a.emit("update-available", { version: versao });
  a.emit("update-downloaded", { version: versao });
  return Promise.resolve({ downloadPromise: Promise.resolve([]) });
};

// Monta o fluxo como o main.js: serviço de atualização de verdade sobre o
// atualizador falso, registro em memória e relógio manual.
function montar({ versaoAtual = "1.3.0", registroInicial = null, atualizador = criarAtualizadorFalso(), trabalhando = 0, mostrarAviso } = {}) {
  const { arquivo, registro } = criarArquivoFalso(registroInicial === null ? null : JSON.stringify(registroInicial));
  const logs = [];
  const agendados = [];
  const avisos = [];
  const servico = criarServicoDeAtualizacao({
    atualizador,
    versaoAtual,
    ativo: true,
    aoBaixar: (versao) => registro.registrarDownload(versao),
    agendar: () => () => {},
  });
  const tentar = () =>
    tentarInstalarAoAbrir({
      registro,
      versaoAtual,
      contarTrabalhando: typeof trabalhando === "function" ? trabalhando : () => trabalhando,
      atualizador,
      verificar: () => servico.verificar({ manual: false }),
      instalar: () => servico.instalarAgora(),
      mostrarAviso:
        mostrarAviso ||
        ((versao) => {
          const aviso = { versao, fechado: false };
          avisos.push(aviso);
          return () => {
            aviso.fechado = true;
          };
        }),
      registrar: (texto) => logs.push(texto),
      agendar: (funcao, atrasoMs) => {
        const agendado = { funcao, atrasoMs, cancelado: false };
        agendados.push(agendado);
        return () => {
          agendado.cancelado = true;
        };
      },
    });
  return { arquivo, registro, logs, agendados, avisos, servico, atualizador, tentar };
}

describe("criarRegistroDaVersaoBaixada", () => {
  it("sem arquivo, com JSON inválido ou sem versão, não há versão pendente", () => {
    expect(criarArquivoFalso().registro.ler()).toBeNull();
    expect(criarArquivoFalso("{ isto não é json").registro.ler()).toBeNull();
    expect(criarArquivoFalso("[]").registro.ler()).toBeNull();
    expect(criarArquivoFalso('{"versao": "  "}').registro.ler()).toBeNull();
    expect(criarArquivoFalso('{"versao": 13}').registro.ler()).toBeNull();
  });

  it("grava a versão baixada e a lê de volta, sem marca de tentativa e sem falhas", () => {
    const { arquivo, registro } = criarArquivoFalso();
    registro.registrarDownload(" 1.4.0 ");
    expect(JSON.parse(arquivo.texto)).toEqual({ versao: "1.4.0", tentouInstalarAoAbrir: false, falhasAoAbrir: 0 });
    expect(registro.ler()).toEqual({ versao: "1.4.0", tentouInstalarAoAbrir: false, falhasAoAbrir: 0 });
  });

  it("registro antigo, sem o campo de falhas (ou com valor inválido), vale como 0 falhas", () => {
    expect(criarArquivoFalso('{"versao": "1.4.0", "tentouInstalarAoAbrir": true}').registro.ler()).toEqual({
      versao: "1.4.0",
      tentouInstalarAoAbrir: true,
      falhasAoAbrir: 0,
    });
    for (const falhas of ['"2"', "-1", "1.5", "null"]) {
      expect(criarArquivoFalso(`{"versao": "1.4.0", "falhasAoAbrir": ${falhas}}`).registro.ler().falhasAoAbrir).toBe(0);
    }
  });

  it("versão vazia ou que não é texto não grava nada", () => {
    const { arquivo, registro } = criarArquivoFalso();
    registro.registrarDownload("");
    registro.registrarDownload(null);
    registro.registrarDownload(undefined);
    expect(arquivo.texto).toBeNull();
  });

  it("marca a tentativa de instalar ao abrir", () => {
    const { registro } = criarArquivoFalso();
    registro.registrarDownload("1.4.0");
    registro.marcarTentativa();
    expect(registro.ler()).toEqual({ versao: "1.4.0", tentouInstalarAoAbrir: true, falhasAoAbrir: 0 });
  });

  it("conta as falhas ao abrir sem mexer na marca de tentativa, e a marca não apaga as falhas", () => {
    const { registro } = criarArquivoFalso();
    registro.registrarDownload("1.4.0");
    registro.contarFalha();
    registro.contarFalha();
    expect(registro.ler()).toEqual({ versao: "1.4.0", tentouInstalarAoAbrir: false, falhasAoAbrir: 2 });
    registro.marcarTentativa();
    expect(registro.ler()).toEqual({ versao: "1.4.0", tentouInstalarAoAbrir: true, falhasAoAbrir: 2 });
  });

  it("marcar a tentativa, contar a falha ou conferir a gravação sem registro não cria um", () => {
    const { arquivo, registro } = criarArquivoFalso();
    registro.marcarTentativa();
    registro.contarFalha();
    registro.conferirGravacao();
    expect(arquivo.texto).toBeNull();
  });

  it("conferir a gravação mantém o conteúdo e lança se o arquivo não grava", () => {
    const { arquivo, registro } = criarArquivoFalso();
    registro.registrarDownload("1.4.0");
    registro.contarFalha();
    registro.conferirGravacao();
    expect(registro.ler()).toEqual({ versao: "1.4.0", tentouInstalarAoAbrir: false, falhasAoAbrir: 1 });
    arquivo.falharAoGravar = true;
    expect(() => registro.conferirGravacao()).toThrow(/EPERM/);
  });

  it("a mesma versão baixada de novo (cache reaproveitado) mantém a marca e as falhas; outra versão zera os dois", () => {
    const { arquivo, registro } = criarArquivoFalso();
    registro.registrarDownload("1.4.0");
    registro.contarFalha();
    registro.marcarTentativa();
    const gravacoes = arquivo.gravacoes;

    registro.registrarDownload("1.4.0");
    expect(arquivo.gravacoes).toBe(gravacoes);
    expect(registro.ler()).toEqual({ versao: "1.4.0", tentouInstalarAoAbrir: true, falhasAoAbrir: 1 });

    registro.registrarDownload("1.5.0");
    expect(registro.ler()).toEqual({ versao: "1.5.0", tentouInstalarAoAbrir: false, falhasAoAbrir: 0 });
  });

  it("apagar remove o registro", () => {
    const { registro } = criarArquivoFalso();
    registro.registrarDownload("1.4.0");
    registro.apagar();
    expect(registro.ler()).toBeNull();
  });
});

describe("decidirInstalacaoAoAbrir", () => {
  const pendente = (versao, tentouInstalarAoAbrir = false, falhasAoAbrir = 0) => ({ versao, tentouInstalarAoAbrir, falhasAoAbrir });

  it("sem registro, abre normal e não apaga nada", () => {
    expect(decidirInstalacaoAoAbrir({ registro: null, versaoAtual: "1.3.0" })).toMatchObject({ instalar: false, apagarRegistro: false });
  });

  it("versão maior que a do app, ainda não tentada: instala", () => {
    expect(decidirInstalacaoAoAbrir({ registro: pendente("1.3.1"), versaoAtual: "1.3.0" })).toMatchObject({
      instalar: true,
      versao: "1.3.1",
      apagarRegistro: false,
    });
    expect(decidirInstalacaoAoAbrir({ registro: pendente("1.10.0"), versaoAtual: "1.9.9" }).instalar).toBe(true);
    expect(decidirInstalacaoAoAbrir({ registro: pendente("2.0.0"), versaoAtual: "2.0.0-beta.1" }).instalar).toBe(true);
  });

  it("versão igual à do app: a atualização entrou, apaga o registro", () => {
    expect(decidirInstalacaoAoAbrir({ registro: pendente("1.3.1", true), versaoAtual: "1.3.1" })).toMatchObject({
      instalar: false,
      apagarRegistro: true,
    });
  });

  it("versão menor que a do app: apaga o registro", () => {
    expect(decidirInstalacaoAoAbrir({ registro: pendente("1.2.9"), versaoAtual: "1.3.0" })).toMatchObject({
      instalar: false,
      apagarRegistro: true,
    });
  });

  it("versão que não é semver: não instala e apaga o registro", () => {
    expect(decidirInstalacaoAoAbrir({ registro: pendente("nova"), versaoAtual: "1.3.0" })).toMatchObject({
      instalar: false,
      apagarRegistro: true,
    });
  });

  it("tentativa já feita e o app ainda na versão antiga: não repete e mantém o registro", () => {
    const decisao = decidirInstalacaoAoAbrir({ registro: pendente("1.3.1", true), versaoAtual: "1.3.0" });
    expect(decisao).toMatchObject({ instalar: false, apagarRegistro: false });
    expect(decisao.motivo).toMatch(/já foi tentada/);
  });

  it("falhas ao abrir abaixo do limite: ainda instala; no limite: não tenta mais e mantém o registro", () => {
    expect(LIMITE_DE_FALHAS_AO_ABRIR).toBe(3);
    expect(
      decidirInstalacaoAoAbrir({ registro: pendente("1.3.1", false, LIMITE_DE_FALHAS_AO_ABRIR - 1), versaoAtual: "1.3.0" }).instalar,
    ).toBe(true);
    const decisao = decidirInstalacaoAoAbrir({ registro: pendente("1.3.1", false, LIMITE_DE_FALHAS_AO_ABRIR), versaoAtual: "1.3.0" });
    expect(decisao).toMatchObject({ instalar: false, apagarRegistro: false });
    expect(decisao.motivo).toMatch(/falhou 3 vez/);
  });

  it("registro sem o campo de falhas (formato antigo): instala", () => {
    expect(decidirInstalacaoAoAbrir({ registro: { versao: "1.3.1", tentouInstalarAoAbrir: false }, versaoAtual: "1.3.0" }).instalar).toBe(true);
  });

  it("orquestradores trabalhando: não instala e mantém o registro", () => {
    const decisao = decidirInstalacaoAoAbrir({ registro: pendente("1.3.1"), versaoAtual: "1.3.0", orquestradoresTrabalhando: 2 });
    expect(decisao).toMatchObject({ instalar: false, apagarRegistro: false });
    expect(decisao.motivo).toMatch(/2 orquestrador/);
  });
});

describe("tentarInstalarAoAbrir", () => {
  it("versão pendente com o instalador em cache: mostra o aviso, instala em silêncio e reabre", async () => {
    const atualizador = criarAtualizadorFalso({ aoVerificar: comInstaladorEmCache("1.3.1") });
    const { tentar, registro, avisos, agendados, logs } = montar({
      atualizador,
      registroInicial: { versao: "1.3.1", tentouInstalarAoAbrir: false },
    });

    await expect(tentar()).resolves.toBe(true);

    expect(atualizador.verificacoes).toBe(1);
    expect(atualizador.instalacoes).toEqual([[true, true]]);
    // O aviso fica na tela até o app fechar.
    expect(avisos).toEqual([{ versao: "1.3.1", fechado: false }]);
    // A marca foi gravada ao disparar e o "update-downloaded" do cache não a apagou.
    expect(registro.ler()).toEqual({ versao: "1.3.1", tentouInstalarAoAbrir: true, falhasAoAbrir: 0 });
    expect(agendados).toHaveLength(1);
    expect(agendados[0].atrasoMs).toBe(TEMPO_LIMITE_DA_INSTALACAO_AO_ABRIR_MS);
    expect(agendados[0].cancelado).toBe(true);
    expect(logs.join("\n")).toMatch(/versão 1\.3\.1 sendo instalada/);
  });

  it("a marca de tentativa só é gravada ao disparar a instalação: sem ela na verificação, com ela no quitAndInstall", async () => {
    let naVerificacao = null;
    let naInstalacao = null;
    let lerRegistro = () => null;
    const atualizador = criarAtualizadorFalso({
      aoVerificar: (a) => {
        naVerificacao = lerRegistro();
        return comInstaladorEmCache("1.3.1")(a);
      },
      aoInstalar: () => {
        naInstalacao = lerRegistro();
      },
    });
    const { tentar, registro } = montar({ atualizador, registroInicial: { versao: "1.3.1" } });
    lerRegistro = registro.ler;

    await expect(tentar()).resolves.toBe(true);
    expect(naVerificacao).toEqual({ versao: "1.3.1", tentouInstalarAoAbrir: false, falhasAoAbrir: 0 });
    expect(naInstalacao).toEqual({ versao: "1.3.1", tentouInstalarAoAbrir: true, falhasAoAbrir: 0 });
  });

  it("sem rede: não gasta a tentativa de instalação, conta a falha e instala na abertura seguinte com rede", async () => {
    const falha = Object.assign(new Error("getaddrinfo ENOTFOUND github.com"), { code: "ENOTFOUND" });
    let comRede = false;
    const atualizador = criarAtualizadorFalso({
      aoVerificar: (a) => {
        if (comRede) return comInstaladorEmCache("1.3.1")(a);
        a.emit("error", falha);
        return Promise.reject(falha);
      },
    });
    const { tentar, registro, logs } = montar({ atualizador, registroInicial: { versao: "1.3.1" } });

    await expect(tentar()).resolves.toBe(false);
    expect(registro.ler()).toEqual({ versao: "1.3.1", tentouInstalarAoAbrir: false, falhasAoAbrir: 1 });
    expect(atualizador.instalacoes).toEqual([]);
    expect(logs.join("\n")).toMatch(/falha 1 de 3/);

    comRede = true;
    await expect(tentar()).resolves.toBe(true);
    expect(atualizador.verificacoes).toBe(2);
    expect(atualizador.instalacoes).toEqual([[true, true]]);
    expect(registro.ler()).toEqual({ versao: "1.3.1", tentouInstalarAoAbrir: true, falhasAoAbrir: 1 });
  });

  it("tempo limite e release que não é mais nova também contam a falha sem gastar a tentativa", async () => {
    const noTempo = montar({ registroInicial: { versao: "1.3.1" } });
    const promessa = noTempo.tentar();
    noTempo.agendados[0].funcao();
    await expect(promessa).resolves.toBe(false);
    expect(noTempo.registro.ler()).toEqual({ versao: "1.3.1", tentouInstalarAoAbrir: false, falhasAoAbrir: 1 });

    const semNova = montar({
      atualizador: criarAtualizadorFalso({
        aoVerificar: (a) => {
          a.emit("update-not-available", { version: "1.3.0" });
          return Promise.resolve({});
        },
      }),
      registroInicial: { versao: "1.3.1", falhasAoAbrir: 1 },
    });
    await expect(semNova.tentar()).resolves.toBe(false);
    expect(semNova.registro.ler()).toEqual({ versao: "1.3.1", tentouInstalarAoAbrir: false, falhasAoAbrir: 2 });
  });

  it("a terceira falha para de tentar ao abrir: a abertura seguinte não verifica nem mostra o aviso", async () => {
    const falha = new Error("net::ERR_INTERNET_DISCONNECTED");
    const atualizador = criarAtualizadorFalso({
      aoVerificar: (a) => {
        a.emit("error", falha);
        return Promise.reject(falha);
      },
    });
    const { tentar, registro, avisos, logs } = montar({ atualizador, registroInicial: { versao: "1.3.1" } });

    for (let abertura = 1; abertura <= LIMITE_DE_FALHAS_AO_ABRIR; abertura += 1) {
      await expect(tentar()).resolves.toBe(false);
      expect(registro.ler().falhasAoAbrir).toBe(abertura);
    }
    expect(atualizador.verificacoes).toBe(3);
    expect(logs.join("\n")).toMatch(/não tenta mais ao abrir esta versão/);

    await expect(tentar()).resolves.toBe(false);
    await expect(tentar()).resolves.toBe(false);
    expect(atualizador.verificacoes).toBe(3);
    expect(avisos).toHaveLength(3);
    expect(atualizador.instalacoes).toEqual([]);
    // A tentativa de instalação não foi gasta e a contagem não passa do limite.
    expect(registro.ler()).toEqual({ versao: "1.3.1", tentouInstalarAoAbrir: false, falhasAoAbrir: 3 });
    expect(logs.join("\n")).toMatch(/falhou 3 vez/);
  });

  it("um novo download zera as falhas e a marca; a mesma versão vinda do cache mantém os dois", async () => {
    const atualizador = criarAtualizadorFalso({ aoVerificar: comInstaladorEmCache("1.3.2") });
    const { tentar, registro } = montar({ atualizador, registroInicial: { versao: "1.3.1", falhasAoAbrir: 3 } });
    await expect(tentar()).resolves.toBe(false);
    expect(atualizador.verificacoes).toBe(0);

    // A mesma versão de novo (cache) não libera outra rodada de tentativas.
    registro.registrarDownload("1.3.1");
    expect(registro.ler()).toEqual({ versao: "1.3.1", tentouInstalarAoAbrir: false, falhasAoAbrir: 3 });

    // Download de outra versão numa sessão anterior (o aoBaixar do serviço): o
    // registro recomeça do zero e a abertura seguinte instala.
    registro.registrarDownload("1.3.2");
    expect(registro.ler()).toEqual({ versao: "1.3.2", tentouInstalarAoAbrir: false, falhasAoAbrir: 0 });
    await expect(tentar()).resolves.toBe(true);
    expect(registro.ler()).toEqual({ versao: "1.3.2", tentouInstalarAoAbrir: true, falhasAoAbrir: 0 });
  });

  it("sem laço: abrindo de novo na versão antiga, não tenta outra vez", async () => {
    const atualizador = criarAtualizadorFalso({ aoVerificar: comInstaladorEmCache("1.3.1") });
    const { tentar, avisos, logs } = montar({ atualizador, registroInicial: { versao: "1.3.1" } });

    await expect(tentar()).resolves.toBe(true);
    // O instalador não trocou o app: a abertura seguinte ainda é a 1.3.0.
    await expect(tentar()).resolves.toBe(false);

    expect(atualizador.verificacoes).toBe(1);
    expect(atualizador.instalacoes).toHaveLength(1);
    expect(avisos).toHaveLength(1);
    expect(logs.join("\n")).toMatch(/já foi tentada/);
  });

  it("um download de outra versão volta a permitir a instalação ao abrir", async () => {
    const { tentar, registro, atualizador } = montar({ registroInicial: { versao: "1.3.1", tentouInstalarAoAbrir: true } });
    await expect(tentar()).resolves.toBe(false);
    expect(atualizador.verificacoes).toBe(0);

    registro.registrarDownload("1.3.2");
    expect(decidirInstalacaoAoAbrir({ registro: registro.ler(), versaoAtual: "1.3.0" }).instalar).toBe(true);
  });

  it("sem registro: abre normal sem verificar, sem aviso e sem log", async () => {
    const { tentar, atualizador, avisos, logs } = montar();
    await expect(tentar()).resolves.toBe(false);
    expect(atualizador.verificacoes).toBe(0);
    expect(avisos).toEqual([]);
    expect(logs).toEqual([]);
  });

  it("a versão já entrou (igual ou menor que a do app): apaga o registro e abre normal", async () => {
    for (const versao of ["1.3.0", "1.2.0"]) {
      const { tentar, registro, atualizador, avisos } = montar({ registroInicial: { versao, tentouInstalarAoAbrir: true } });
      await expect(tentar()).resolves.toBe(false);
      expect(registro.ler()).toBeNull();
      expect(atualizador.verificacoes).toBe(0);
      expect(avisos).toEqual([]);
    }
  });

  it("orquestradores trabalhando: não instala nem marca a tentativa", async () => {
    const { tentar, registro, atualizador, avisos, logs } = montar({ registroInicial: { versao: "1.3.1" }, trabalhando: 1 });
    await expect(tentar()).resolves.toBe(false);
    expect(atualizador.verificacoes).toBe(0);
    expect(avisos).toEqual([]);
    // Nem a tentativa de instalação nem uma falha ao abrir.
    expect(registro.ler()).toEqual({ versao: "1.3.1", tentouInstalarAoAbrir: false, falhasAoAbrir: 0 });
    expect(logs.join("\n")).toMatch(/orquestrador\(es\) trabalhando/);
  });

  it("tempo limite: fecha o aviso, abre normal e ignora o download que chegar depois", async () => {
    const { tentar, atualizador, avisos, agendados, logs, servico } = montar({ registroInicial: { versao: "1.3.1" } });

    const promessa = tentar();
    expect(avisos).toEqual([{ versao: "1.3.1", fechado: false }]);
    agendados[0].funcao();
    await expect(promessa).resolves.toBe(false);

    expect(avisos[0].fechado).toBe(true);
    expect(logs.join("\n")).toMatch(/tempo limite de 45 s/);
    // O download termina com o app já aberto: fica "pronta" para a tela, sem instalar sozinho.
    atualizador.emit("update-downloaded", { version: "1.3.1" });
    expect(atualizador.instalacoes).toEqual([]);
    expect(servico.obter().situacao).toBe("pronta");
  });

  it("erro na verificação (sem rede): fecha o aviso, abre normal e registra no log", async () => {
    const falha = Object.assign(new Error("getaddrinfo ENOTFOUND github.com"), { code: "ENOTFOUND" });
    const atualizador = criarAtualizadorFalso({
      aoVerificar: (a) => {
        a.emit("error", falha);
        return Promise.reject(falha);
      },
    });
    const { tentar, avisos, agendados, logs, servico } = montar({ atualizador, registroInicial: { versao: "1.3.1" } });

    await expect(tentar()).resolves.toBe(false);

    expect(atualizador.instalacoes).toEqual([]);
    expect(avisos[0].fechado).toBe(true);
    expect(agendados[0].cancelado).toBe(true);
    expect(logs.join("\n")).toMatch(/não foi instalada \(erro do atualizador: .*ENOTFOUND/);
    // Erro silencioso para a tela, como numa verificação automática.
    expect(servico.obter().situacao).toBe("em-dia");
  });

  it("a release publicada não é mais nova: abre normal", async () => {
    const atualizador = criarAtualizadorFalso({
      aoVerificar: (a) => {
        a.emit("update-not-available", { version: "1.3.0" });
        return Promise.resolve({});
      },
    });
    const { tentar, avisos } = montar({ atualizador, registroInicial: { versao: "1.3.1" } });
    await expect(tentar()).resolves.toBe(false);
    expect(avisos[0].fechado).toBe(true);
  });

  it("a instalação falha ao disparar: fecha o aviso, abre normal e a tentativa fica gasta (sem laço)", async () => {
    const atualizador = criarAtualizadorFalso({
      aoVerificar: comInstaladorEmCache("1.3.1"),
      aoInstalar: (a) => a.emit("error", new Error("No valid update available, can't quit and install")),
    });
    const { tentar, registro, avisos, logs } = montar({ atualizador, registroInicial: { versao: "1.3.1" } });

    await expect(tentar()).resolves.toBe(false);
    expect(atualizador.instalacoes).toEqual([[true, true]]);
    expect(avisos[0].fechado).toBe(true);
    expect(logs.join("\n")).toMatch(/não foi instalada/);
    // O quitAndInstall foi chamado: vale a marca, não a contagem de falhas.
    expect(registro.ler()).toEqual({ versao: "1.3.1", tentouInstalarAoAbrir: true, falhasAoAbrir: 0 });

    await expect(tentar()).resolves.toBe(false);
    expect(atualizador.verificacoes).toBe(1);
    expect(atualizador.instalacoes).toHaveLength(1);
  });

  it("checkForUpdates lança na hora: abre normal", async () => {
    const atualizador = criarAtualizadorFalso({
      aoVerificar: () => {
        throw new Error("atualizador quebrado");
      },
    });
    const { tentar, agendados, avisos } = montar({ atualizador, registroInicial: { versao: "1.3.1" } });
    const promessa = tentar();
    // Sem evento do atualizador, o tempo limite garante a abertura.
    agendados[0].funcao();
    await expect(promessa).resolves.toBe(false);
    expect(avisos[0].fechado).toBe(true);
  });

  it("a gravação da marca falha na hora de disparar: não chama o quitAndInstall", async () => {
    let arquivoDoRegistro = null;
    const atualizador = criarAtualizadorFalso({
      aoVerificar: (a) => {
        // O arquivo deixou de gravar depois da conferência inicial.
        arquivoDoRegistro.falharAoGravar = true;
        return comInstaladorEmCache("1.3.1")(a);
      },
    });
    const { tentar, arquivo, registro, avisos, logs } = montar({ atualizador, registroInicial: { versao: "1.3.1" } });
    arquivoDoRegistro = arquivo;

    await expect(tentar()).resolves.toBe(false);
    expect(atualizador.instalacoes).toEqual([]);
    expect(avisos[0].fechado).toBe(true);
    expect(registro.ler().tentouInstalarAoAbrir).toBe(false);
    expect(logs.join("\n")).toMatch(/não foi possível marcar a tentativa/);
  });

  it("registro que não grava: não verifica nem instala (não arrisca um laço nem atrasa a abertura)", async () => {
    const atualizador = criarAtualizadorFalso({ aoVerificar: comInstaladorEmCache("1.3.1") });
    const { tentar, arquivo, avisos, logs } = montar({ atualizador, registroInicial: { versao: "1.3.1" } });
    arquivo.falharAoGravar = true;

    await expect(tentar()).resolves.toBe(false);
    expect(atualizador.verificacoes).toBe(0);
    expect(atualizador.instalacoes).toEqual([]);
    expect(avisos).toEqual([]);
    expect(logs.join("\n")).toMatch(/EPERM/);
  });

  it("falha ao mostrar o aviso não impede a instalação", async () => {
    const atualizador = criarAtualizadorFalso({ aoVerificar: comInstaladorEmCache("1.3.1") });
    const { tentar, logs } = montar({
      atualizador,
      registroInicial: { versao: "1.3.1" },
      mostrarAviso: () => {
        throw new Error("sem tela");
      },
    });
    await expect(tentar()).resolves.toBe(true);
    expect(atualizador.instalacoes).toEqual([[true, true]]);
    expect(logs.join("\n")).toMatch(/Falha ao mostrar o aviso.*sem tela/);
  });

  it("nunca rejeita: exceção ao contar orquestradores, ao fechar o aviso ou no log cai na abertura normal", async () => {
    const contando = montar({
      registroInicial: { versao: "1.3.1" },
      trabalhando: () => {
        throw new Error("arquivo travado");
      },
    });
    await expect(contando.tentar()).resolves.toBe(false);
    expect(contando.atualizador.verificacoes).toBe(0);

    const fechando = montar({
      registroInicial: { versao: "1.3.1" },
      mostrarAviso: () => () => {
        throw new Error("janela já destruída");
      },
    });
    const promessa = fechando.tentar();
    fechando.agendados[0].funcao();
    await expect(promessa).resolves.toBe(false);

    const { registro } = criarArquivoFalso(JSON.stringify({ versao: "1.3.1", tentouInstalarAoAbrir: true }));
    await expect(
      tentarInstalarAoAbrir({
        registro,
        versaoAtual: "1.3.0",
        atualizador: criarAtualizadorFalso(),
        verificar: () => {},
        instalar: () => false,
        registrar: () => {
          throw new Error("log fora do ar");
        },
      }),
    ).resolves.toBe(false);
  });
});

describe("esperarEInstalar", () => {
  it("tira os próprios ouvintes do atualizador ao terminar", async () => {
    const atualizador = criarAtualizadorFalso();
    const antes = ["update-downloaded", "update-not-available", "error"].map((evento) => atualizador.listenerCount(evento));
    const promessa = esperarEInstalar({
      atualizador,
      verificar: () => atualizador.emit("update-downloaded", { version: "1.3.1" }),
      instalar: () => true,
      agendar: () => () => {},
    });
    await expect(promessa).resolves.toEqual({ instalou: true, motivo: "instalação disparada" });
    expect(["update-downloaded", "update-not-available", "error"].map((evento) => atualizador.listenerCount(evento))).toEqual(antes);
  });

  it("instalar que lança vira abertura normal", async () => {
    const atualizador = criarAtualizadorFalso();
    const resultado = await esperarEInstalar({
      atualizador,
      verificar: () => atualizador.emit("update-downloaded", { version: "1.3.1" }),
      instalar: () => {
        throw new Error("instalador sumiu");
      },
      agendar: () => () => {},
    });
    expect(resultado.instalou).toBe(false);
    expect(resultado.motivo).toMatch(/instalador sumiu/);
  });
});

describe("aviso da instalação ao abrir", () => {
  it("mostra a versão e o nome do app, com os tokens de cor e sem hex fora deles", () => {
    const pagina = paginaDoAvisoDeAtualizacao({ versao: "1.3.1", nomeDoApp: "Go subagents" });
    expect(pagina).toContain("Atualizando para a versão 1.3.1…");
    expect(pagina).toContain("<h1>Go subagents</h1>");
    expect(pagina).toContain("font-family: -apple-system, system-ui");
    expect(pagina).not.toContain("Arial");
    // Tema escuro do app, com as cores de web/src/theme/index.css.
    expect(TOKENS_DO_AVISO).toEqual({
      surface: "#201c18",
      "surface-3": "#362f29",
      primary: "#faf9f5",
      caption: "#e8e6dc",
      brand: "#d97757",
      ambar: "#f3dfa0",
    });
    // Sem faixa colorida em uma borda só e sem emoji: o ícone é SVG em traço.
    expect(pagina).not.toMatch(/border-(top|left|right|bottom):/);
    expect(pagina).toContain('<svg viewBox="0 0 24 24"');
    expect(pagina).not.toMatch(/\p{Extended_Pictographic}/u);

    const [, definicaoDosTokens] = pagina.match(/:root \{([^}]*)\}/);
    expect(definicaoDosTokens.match(/#[0-9A-Fa-f]{6}/g)).toEqual(Object.values(TOKENS_DO_AVISO));
    expect(pagina.replace(/:root \{[^}]*\}/, "")).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
  });

  it("escapa a versão e o nome", () => {
    const pagina = paginaDoAvisoDeAtualizacao({ versao: '<script>alert("x")</script>', nomeDoApp: "A & B" });
    expect(pagina).not.toContain("<script>");
    expect(pagina).toContain("A &#38; B");
  });

  it("gera uma data URL com a página", () => {
    const url = urlDoAvisoDeAtualizacao({ versao: "1.3.1", nomeDoApp: "Go subagents" });
    expect(url.startsWith("data:text/html;charset=utf-8,")).toBe(true);
    expect(decodeURIComponent(url.slice("data:text/html;charset=utf-8,".length))).toContain("Atualizando para a versão 1.3.1…");
  });
});
