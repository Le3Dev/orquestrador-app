import {
  dadosDoAgente,
  dadosDoRascunho,
  juntarArgumentos,
  lerSituacaoDoMotor,
  linhaDeComando,
  rascunhoDoAgente,
  rascunhoDoModeloPronto,
  rascunhoVazio,
  separarArgumentos,
  siglaDoMotor,
  temErros,
  textoDaVersao,
  textoDoTeste,
  validarAgente,
} from "./agentesAcp";
import type { AgenteAcp, ModeloProntoDeAgente, SituacaoDoMotor } from "./api/tipos";

const MODELO_QWEN: ModeloProntoDeAgente = {
  chave: "qwen-code",
  nome: "Qwen Code",
  comando: "qwen",
  argumentos: ["--experimental-acp"],
  comoInstalar: "npm install -g @qwen-code/qwen-code",
  comoEntrar: "qwen",
  site: "https://example.com/qwen",
};

function situacao(extras: Partial<SituacaoDoMotor> = {}): SituacaoDoMotor {
  return {
    motor: "codex",
    rotulo: "Codex",
    nomeCurto: "Codex",
    tipo: "embutido",
    instalado: true,
    versao: "0.5.1",
    caminho: "C:\\codex.exe",
    logado: true,
    mensagem: null,
    comandoDeLogin: "codex login",
    aceitaModelosClaude: false,
    ...extras,
  };
}

describe("argumentos", () => {
  it("separa por espaço, junta o que está entre aspas e acusa aspa aberta", () => {
    expect(separarArgumentos("--acp  --modo rapido")).toEqual(["--acp", "--modo", "rapido"]);
    expect(separarArgumentos('--pasta "C:\\Meus Projetos" \'a b\'')).toEqual(["--pasta", "C:\\Meus Projetos", "a b"]);
    expect(separarArgumentos('""')).toEqual([""]);
    expect(separarArgumentos("   ")).toEqual([]);
    expect(separarArgumentos('--nome "sem fim')).toBeNull();
  });

  it("junta de volta com aspas só onde precisa, e a ida e volta não muda nada", () => {
    const argumentos = ["--acp", "C:\\Meus Projetos", 'diz "oi"', ""];
    expect(juntarArgumentos(argumentos)).toBe('--acp "C:\\Meus Projetos" \'diz "oi"\' ""');
    expect(separarArgumentos(juntarArgumentos(argumentos))).toEqual(argumentos);
    expect(linhaDeComando({ comando: "qwen", argumentos: ["--experimental-acp"] })).toBe("qwen --experimental-acp");
    expect(linhaDeComando({ comando: "goose", argumentos: [] })).toBe("goose");
  });
});

describe("cadastro do agente", () => {
  it("um modelo pronto preenche tudo; o corpo vai aparado, com a chave do modelo", () => {
    const rascunho = rascunhoDoModeloPronto(MODELO_QWEN);
    expect(rascunho).toMatchObject({ origem: "modelo", nome: "Qwen Code", argumentos: "--experimental-acp", comoEntrar: "qwen" });
    expect(dadosDoRascunho({ ...rascunho, nome: "  Qwen Code  " })).toEqual({
      nome: "Qwen Code",
      comando: "qwen",
      argumentos: ["--experimental-acp"],
      comoInstalar: "npm install -g @qwen-code/qwen-code",
      comoEntrar: "qwen",
      modeloPronto: "qwen-code",
    });
  });

  it("num comando livre, o que ficou vazio não vai e não há modelo", () => {
    expect(dadosDoRascunho({ ...rascunhoVazio(), nome: "Meu agente", comando: "C:\\Agentes\\meu agente.exe" })).toEqual({
      nome: "Meu agente",
      comando: "C:\\Agentes\\meu agente.exe",
      argumentos: [],
    });
  });

  it("editar e desfazer partem do cadastro como ele está", () => {
    const agente: AgenteAcp = {
      id: "a1",
      nome: "Goose",
      comando: "goose",
      argumentos: ["acp"],
      comoInstalar: null,
      comoEntrar: "goose configure",
      modeloPronto: null,
    };
    expect(rascunhoDoAgente(agente)).toMatchObject({ origem: "livre", argumentos: "acp", comoInstalar: "", comoEntrar: "goose configure" });
    // O Desfazer manda o id que o agente tinha, para ele voltar igual.
    expect(dadosDoAgente(agente)).toEqual({ nome: "Goose", comando: "goose", argumentos: ["acp"], comoEntrar: "goose configure", id: "a1" });
  });

  it("recusa o rótulo ou o nome curto de um embutido, sem olhar caixa, acento e espaços, como o servidor", () => {
    const base = { ...rascunhoVazio(), comando: "agente" };
    expect(validarAgente({ ...base, nome: "GitHub Copilot CLI" }, []).nome).toBe(
      '"GitHub Copilot CLI" é o nome de um motor que já vem com o app (GitHub Copilot CLI). Escolha outro nome.',
    );
    expect(validarAgente({ ...base, nome: "claude" }, []).nome).toBe(
      '"claude" é o nome de um motor que já vem com o app (Claude Code). Escolha outro nome.',
    );
    expect(validarAgente({ ...base, nome: "antigravity   cli" }, []).nome).toMatch(/já vem com o app \(Antigravity CLI\)/);
    expect(validarAgente({ ...base, nome: "Copilot Pessoal" }, []).nome).toBeUndefined();
    // Espaços repetidos não escapam da comparação com os nomes em uso.
    expect(validarAgente({ ...base, nome: "Qwen   Code" }, ["Qwen Code"]).nome).toBe('Já existe um motor chamado "Qwen   Code". Escolha outro nome.');
  });

  it("valida o nome (vazio, longo, repetido sem olhar acento e caixa), o comando e as aspas", () => {
    const vazio = validarAgente(rascunhoVazio(), []);
    expect(vazio.nome).toBe("Dê um nome ao agente (ex.: Qwen Code).");
    expect(vazio.comando).toBe("Informe o programa que abre o agente (ex.: qwen).");
    expect(temErros(vazio)).toBe(true);

    const base = { ...rascunhoVazio(), nome: "Qwen Code", comando: "qwen" };
    expect(temErros(validarAgente(base, ["Claude Code", "Codex"]))).toBe(false);
    expect(validarAgente({ ...base, nome: "x".repeat(41) }, []).nome).toBe("Use até 40 caracteres no nome.");
    expect(validarAgente({ ...base, argumentos: Array.from({ length: 31 }, () => "-v").join(" ") }, []).argumentos).toBe(
      "Use no máximo 30 argumentos.",
    );
    expect(validarAgente({ ...base, nome: "qwen códe" }, ["Qwen Code"]).nome).toBe('Já existe um motor chamado "qwen códe". Escolha outro nome.');
    expect(validarAgente({ ...base, comando: "qwen --acp" }, []).comando).toBe("Aqui vai só o programa; o resto vai em Argumentos.");
    // Um caminho com espaço é um programa só.
    expect(validarAgente({ ...base, comando: "C:\\Program Files\\Qwen\\qwen.exe" }, []).comando).toBeUndefined();
    expect(validarAgente({ ...base, argumentos: '--x "aberta' }, []).argumentos).toBe("Feche as aspas dos argumentos.");
    expect(validarAgente({ ...base, comoEntrar: "qwen\nlogin" }, []).comoEntrar).toBe("O comando de entrar fica numa linha só.");
  });
});

describe("situação do motor no cartão", () => {
  it("pronto, falta entrar, instalado sem saber do login, não instalado e sem verificação", () => {
    expect(lerSituacaoDoMotor(situacao(), "Codex")).toEqual({
      nivel: "pronto",
      selo: "Pronto",
      orientacao: "Instalado e com login: pronto para usar.",
    });
    expect(lerSituacaoDoMotor(situacao({ logado: false }), "Codex")).toMatchObject({
      nivel: "sem-login",
      selo: "Falta entrar",
      orientacao: "Clique em Entrar para rodar codex login num terminal.",
    });
    expect(lerSituacaoDoMotor(situacao({ logado: false, comandoDeLogin: null }), "Codex").orientacao).toBe(
      "Faça login no Codex antes de usar.",
    );
    expect(lerSituacaoDoMotor(situacao({ logado: null }), "Codex").nivel).toBe("instalado");
    expect(lerSituacaoDoMotor(situacao({ instalado: false }), "Qwen Code", "npm i -g qwen")).toMatchObject({
      nivel: "nao-instalado",
      selo: "Não instalado",
      orientacao: "Instale com npm i -g qwen e teste de novo.",
    });
    expect(lerSituacaoDoMotor(null, "Codex")).toMatchObject({ nivel: "desconhecido", selo: "Sem verificação" });
  });

  it("a mensagem do servidor vale sobre a frase padrão", () => {
    expect(lerSituacaoDoMotor(situacao({ instalado: false, mensagem: "Codex não encontrado no PATH." }), "Codex").orientacao).toBe(
      "Codex não encontrado no PATH.",
    );
  });

  it("o resultado do teste e a versão", () => {
    expect(textoDoTeste(situacao())).toBe("Conexão ok: Codex v0.5.1 respondeu e o login está feito.");
    expect(textoDoTeste(situacao({ logado: false, versao: null }))).toBe(
      "Codex respondeu, mas falta entrar. Clique em Entrar para rodar codex login num terminal.",
    );
    // Achado, mas não rodou: não respondeu.
    expect(textoDoTeste(situacao({ instalado: false, mensagem: "Não achei o codex." }))).toBe("Codex não respondeu. Não achei o codex.");
    // Não achado (sem caminho): não está instalado, e como instalar.
    expect(
      textoDoTeste(
        situacao({
          instalado: false,
          caminho: null,
          versao: null,
          logado: null,
          mensagem: "Instale o Codex (npm install -g @openai/codex) e rode `codex login` para entrar.",
        }),
      ),
    ).toBe("Codex não está instalado neste computador. Instale o Codex (npm install -g @openai/codex) e rode `codex login` para entrar.");
    expect(textoDaVersao("codex-cli 0.5")).toBe("codex-cli 0.5");
    expect(textoDaVersao("  ")).toBeNull();
  });

  it("a sigla no lugar do logo", () => {
    expect(siglaDoMotor("Claude Code")).toBe("CC");
    expect(siglaDoMotor("Codex")).toBe("Co");
    expect(siglaDoMotor("GitHub Copilot CLI")).toBe("GC");
    expect(siglaDoMotor("Antigravity CLI")).toBe("An");
    expect(siglaDoMotor("")).toBe("?");
  });
});
