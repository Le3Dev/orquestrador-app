import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";

import express, { Express } from "express";

import { MotorDeChat } from "./chat/MotorDeChat";
import { motorDasChamadasCurtas } from "./chat/MotorDoChat";
import { ProjetosDoChat } from "./chat/ProjetosDoChat";
import { ServicoDeChat } from "./chat/ServicoDeChat";
import { SubagentesDoChat } from "./chat/SubagentesDoChat";
import { acessoSoPeloApp } from "./controllers/acessoSoPeloApp";
import { ServicoDeAgentes } from "./agentes/ServicoDeAgentes";
import { criarAgentesRoutes } from "./controllers/agentesRoutes";
import { criarAlteracoesRoutes } from "./controllers/alteracoesRoutes";
import { criarArquivosRoutes } from "./controllers/arquivosRoutes";
import { temCorpoComLimiteProprio } from "./controllers/artefatosRoutes";
import { CanalDoChat, criarChatRoutes } from "./controllers/chatRoutes";
import { criarComandosRoutes } from "./controllers/comandosRoutes";
import { criarContasDoClaudeRoutes } from "./controllers/contasDoClaudeRoutes";
import { AcumuladorDeConsumoDoDia } from "./consumo-da-equipe/AcumuladorDeConsumoDoDia";
import { AgendadorDoEnvioDoConsumo } from "./consumo-da-equipe/AgendadorDoEnvioDoConsumo";
import { EnviadorDoConsumoDaEquipe } from "./consumo-da-equipe/EnviadorDoConsumoDaEquipe";
import { MedidorQueSomaOConsumoDoDia } from "./consumo-da-equipe/MedidorQueSomaOConsumoDoDia";
import { AgendadorDoUsoDaConta } from "./infraestrutura/claudecode/AgendadorDoUsoDaConta";
import { ConsultorDeUsoDaConta, leitorDoTokenDoClaudeCode } from "./infraestrutura/claudecode/ConsultorDeUsoDaConta";
import { criarEquipeRoutes } from "./controllers/equipeRoutes";
import { criarEscutaRoutes } from "./controllers/escutaRoutes";
import { ServicoDeContasDoClaude } from "./contas-do-claude/ServicoDeContasDoClaude";
import { AutenticacaoDoClaudeCli } from "./infraestrutura/claudecode/AutenticacaoDoClaudeCli";
import { RepositorioDeContasDoClaudeEmArquivo } from "./infraestrutura/arquivos/RepositorioDeContasDoClaudeEmArquivo";
import { criarNotasRoutes } from "./controllers/notasRoutes";
import { criarVinculosRoutes } from "./controllers/vinculosRoutes";
import { criarOrquestradoresRoutes } from "./controllers/orquestradoresRoutes";
import { criarPluginsRoutes } from "./controllers/pluginsRoutes";
import { criarPromptsRoutes } from "./controllers/promptsRoutes";
import { responderCorpoInvalido } from "./controllers/respostasHttp";
import { criarServidoresLocaisRoutes } from "./controllers/servidoresLocaisRoutes";
import { criarSkillsRoutes } from "./controllers/skillsRoutes";
import {
  acessoDoUpgrade,
  criarConexaoDosTerminais,
  criarTerminaisRoutes,
  origensPermitidas,
} from "./controllers/terminaisRoutes";
import { FachadaDoServidorDeEquipes } from "./equipes/FachadaDoServidorDeEquipes";
import { ServicoDaEquipe } from "./equipes/ServicoDaEquipe";
import { ClassificadorDePergunta } from "./escuta/ClassificadorDePergunta";
import { ServicoDeEscuta } from "./escuta/ServicoDeEscuta";
import { ChamadaCurtaAcp } from "./infraestrutura/acp/ChamadaCurtaAcp";
import { MotorDeChatAcp } from "./infraestrutura/acp/MotorDeChatAcp";
import { PerfilAcp } from "./infraestrutura/acp/PerfilAcp";
import { criarPerfilAcpGenerico } from "./infraestrutura/acp/PerfilAcpGenerico";
import { criarPerfilDoCopilot } from "./infraestrutura/acp/PerfilDoCopilot";
import { criarPerfilDoAntigravity } from "./infraestrutura/acp/PerfilDoAntigravity";
import { ArmazemDeAnexosEmArquivo } from "./infraestrutura/arquivos/ArmazemDeAnexosEmArquivo";
import {
  RoteadorDaMelhoriaDePrompt,
  RoteadorDoClassificadorDePergunta,
  RoteadorDoMotorDeChat,
} from "./infraestrutura/chatNosMotores/RoteadoresDoChat";
import { ChamadaCurtaDoCodex } from "./infraestrutura/codex/ChamadaCurtaDoCodex";
import { consultarUsoDoCodexInstalado } from "./infraestrutura/codex/ConsultorDeUsoDoCodex";
import { MotorDeChatCodex } from "./infraestrutura/codex/MotorDeChatCodex";
import { PastaDeEntradaDosArtefatos } from "./infraestrutura/arquivos/ColetorDeArtefatosEmPasta";
import { ExploradorDePastas } from "./infraestrutura/arquivos/ExploradorDePastas";
import { RepositorioDeAgentesEmArquivo } from "./infraestrutura/arquivos/RepositorioDeAgentesEmArquivo";
import { RepositorioDeNotasEmArquivo } from "./infraestrutura/arquivos/RepositorioDeNotasEmArquivo";
import { RepositorioDeVinculosEmArquivo } from "./infraestrutura/arquivos/RepositorioDeVinculosEmArquivo";
import { RepositorioDeOrquestradoresEmArquivo } from "./infraestrutura/arquivos/RepositorioDeOrquestradoresEmArquivo";
import { RepositorioDePreferenciasEmArquivo } from "./infraestrutura/arquivos/RepositorioDePreferenciasEmArquivo";
import { RepositorioDoChatEmArquivo } from "./infraestrutura/arquivos/RepositorioDoChatEmArquivo";
import { SistemaDeArquivosEmDisco } from "./infraestrutura/arquivos/SistemaDeArquivosEmDisco";
import { ClassificadorDePerguntaClaudeCodeCli } from "./infraestrutura/claudecode/ClassificadorDePerguntaClaudeCodeCli";
import { ConfiguracoesDeEsforcoDoClaudeCode } from "./infraestrutura/claudecode/ConfiguracoesDeEsforcoDoClaudeCode";
import { FachadaClaudeCodeCli } from "./infraestrutura/claudecode/FachadaClaudeCodeCli";
import { MedidorDeConsumoPorTranscricoes } from "./infraestrutura/claudecode/MedidorDeConsumoPorTranscricoes";
import { MotorClaudeCodeCli } from "./infraestrutura/claudecode/MotorClaudeCodeCli";
import { PerguntaDeLadoNoClaudeCode } from "./infraestrutura/claudecode/PerguntaDeLadoNoClaudeCode";
import { listarSkillsDoCodex, PerguntaDeLadoNoCodex } from "./infraestrutura/codex/PerguntaDeLadoNoCodex";
import { CatalogoDeComandosDoMotor } from "./infraestrutura/comandos/CatalogoDeComandosDoMotor";
import { MotorDeChatClaudeCodeCli } from "./infraestrutura/claudecode/MotorDeChatClaudeCodeCli";
import { MotorDeMelhoriaDePromptClaudeCodeCli } from "./infraestrutura/claudecode/MotorDeMelhoriaDePromptClaudeCodeCli";
import { sondarEnderecoLocal } from "./infraestrutura/claudecode/SondaDeEnderecoLocal";
import { pastaDoClaude } from "./infraestrutura/claudecode/TranscricoesDoClaudeCode";
import {
  Configuracao,
  lerConfiguracao,
  MENSAGEM_SO_NO_APLICATIVO,
  modoDeAcesso,
} from "./infraestrutura/Configuracao";
import { ControleDeExecucoesEmMemoria } from "./infraestrutura/execucoes/ControleDeExecucoesEmMemoria";
import { ExecutorDePedidosDaOrquestracao } from "./infraestrutura/ExecutorDePedidosDaOrquestracao";
import { montarArtefatos, pastaDeEntradaDosArtefatos } from "./infraestrutura/montarArtefatos";
import { NOMES_DAS_FERRAMENTAS_DO_NAVEGADOR } from "./infraestrutura/mcp/FerramentasDoNavegador";
import { montarIntegracoes } from "./infraestrutura/montarIntegracoes";
import { montarNavegador } from "./infraestrutura/montarNavegador";
import { FonteDeEventosDoGitHub } from "./infraestrutura/eventos/FonteDeEventosDoGitHub";
import { FonteDeEventosDoGmail } from "./infraestrutura/eventos/FonteDeEventosDoGmail";
import { FonteDeEventosDoSlack } from "./infraestrutura/eventos/FonteDeEventosDoSlack";
import { montarReunioes } from "./infraestrutura/montarReunioes";
import { montarRotinas } from "./infraestrutura/montarRotinas";
import { montarTelegram } from "./infraestrutura/montarTelegram";
import { ArquivosGeradosEmPastas } from "./telegram/ArquivosGerados";
import type { CanalDoCelular } from "./telegram/CanalDoCelular";
import { montarComputador } from "./infraestrutura/montarComputador";
import {
  FERRAMENTAS_DO_APP_NO_TURNO,
} from "./infraestrutura/motores/ApoioDosMotores";
import { procurarExecutavel } from "./infraestrutura/motores/ExecutavelDoCli";
import { caminhosDosMotoresDoAmbiente, montarMotores } from "./infraestrutura/motores/montarMotores";
import { DiagnosticadorDoClaudeNoSistema } from "./infraestrutura/sistema/DiagnosticadorDoClaudeNoSistema";
import { GerenciadorDeWorktreesGit } from "./infraestrutura/sistema/GerenciadorDeWorktreesGit";
import { LeitorDeAlteracoesGit } from "./infraestrutura/sistema/LeitorDeAlteracoesGit";
import { MonitorDeMemoria } from "./infraestrutura/sistema/MonitorDeMemoria";
import { PtyDoSistema } from "./infraestrutura/sistema/PtyDoSistema";
import { RastreadorDeProcessosDeixados } from "./infraestrutura/sistema/RastreadorDeProcessosDeixados";
import { encerrarAgentesOrfaos, RegistroDeProcessos } from "./infraestrutura/sistema/RegistroDeProcessos";
import { RegistroDeProcessosDeixados } from "./infraestrutura/sistema/RegistroDeProcessosDeixados";
import { CanalDeEventos } from "./infraestrutura/sse/CanalDeEventos";
import { ServicoDeNotas } from "./notas/ServicoDeNotas";
import { FERRAMENTA_DE_DELEGACAO, Plataforma } from "./orquestracao/InstrucoesDoOrquestrador";
import { Motor, MotorEmbutido } from "./orquestracao/Motor";
import { ServicoDeAlteracoes } from "./orquestracao/ServicoDeAlteracoes";
import { ServicoDeArquivos } from "./orquestracao/ServicoDeArquivos";
import { ServicoDeComandos } from "./orquestracao/ServicoDeComandos";
import { ServicoDeOrquestracao } from "./orquestracao/ServicoDeOrquestracao";
import { motorInicialDoAmbiente, ProntidaoDoMotor, ServicoDoMotorPadrao, SituacaoDosMotores } from "./orquestracao/ServicoDoMotorPadrao";
import { subagenteProntoDesligado, subagentesProntosAtivos } from "./orquestracao/SubagentesProntos";
import { agendadorDoRelogio } from "./orquestracao/VigiaDoTurno";
import { CatalogoDePlugins, criarExecutorDoClaude } from "./plugins/CatalogoDePlugins";
import { PendentesEmArquivo } from "./plugins/PendentesDePlugins";
import { arquivoDeConfiguracaoDoClaude, criarLeitorDeNomesDoUsuario } from "./plugins/SemelhantesDoUsuario";
import { MotorDeMelhoriaDePrompt } from "./prompts/MotorDeMelhoriaDePrompt";
import { ServicoDeMelhoriaDePrompt } from "./prompts/ServicoDeMelhoriaDePrompt";
import { LeitorDeSkills } from "./skills/LeitorDeSkills";
import { ServicoDeTerminais } from "./terminais/ServicoDeTerminais";
import { ServicoDeVinculos } from "./vinculos/ServicoDeVinculos";
import { criarIntegracoesRoutes } from "./controllers/integracoesRoutes";
import { criarIdiomaRoutes } from "./controllers/idiomaRoutes";
import {
  abrirNoNavegadorDoSistema,
  CofreDeTokens,
  esquecerOrquestrador as esquecerOrquestradorNasIntegracoes,
  registrarServicoDeIntegracoes,
  RepositorioDeIntegracoes,
  ServicoDeIntegracoes,
} from "./integracoes";
import { ClienteDoServidorDeLicencas, licencaDoArquivo } from "./integracoes/servidorDeLicencas";

type ConfiguracaoDaMontagem = Pick<
  Configuracao,
  "chaveDeAcesso" | "permitirNavegador" | "urlDeDownload" | "pastaDaTela"
>;

/**
 * Monta o Express na ordem que importa: a trava do aplicativo primeiro (antes
 * do corpo JSON, das rotas, do SSE e da tela), depois as rotas e, por último,
 * a tela estática.
 */
export function montarAplicacao(
  configuracao: ConfiguracaoDaMontagem,
  registrarRotas: (aplicacao: Express) => void,
): Express {
  const modo = modoDeAcesso(configuracao);
  if (modo === "recusado") {
    throw new Error(MENSAGEM_SO_NO_APLICATIVO);
  }

  const aplicacao = express();
  aplicacao.disable("x-powered-by");
  if (modo === "aplicativo" && configuracao.chaveDeAcesso !== null) {
    aplicacao.use(
      acessoSoPeloApp({ chave: configuracao.chaveDeAcesso, urlDeDownload: configuracao.urlDeDownload }),
    );
  }
  // Mensagens podem levar até 10 anexos e 100 MB no total, em base64 (4/3 do tamanho).
  // Rotas com limite próprio (o desenho de um artefato, 1 MB) leem o corpo elas mesmas.
  const lerCorpoJson = express.json({ limit: "150mb" });
  aplicacao.use((requisicao, resposta, proximo) => {
    if (temCorpoComLimiteProprio(requisicao.path)) {
      proximo();
      return;
    }
    lerCorpoJson(requisicao, resposta, (erro?: unknown) => {
      if (erro === undefined || erro === null) {
        proximo();
        return;
      }
      responderCorpoInvalido(resposta, erro);
    });
  });

  registrarRotas(aplicacao);

  // Depois do build, a própria API serve a tela. Em desenvolvimento quem
  // serve é o Vite, que repassa /api para cá.
  const pastaDaTela = configuracao.pastaDaTela;
  if (existsSync(pastaDaTela)) {
    aplicacao.use(isolarOrigem);
    aplicacao.use(express.static(pastaDaTela));
    aplicacao.use((requisicao, resposta, proximo) => {
      if (requisicao.method !== "GET" || requisicao.path.startsWith("/api")) {
        proximo();
        return;
      }
      resposta.sendFile(path.join(pastaDaTela, "index.html"));
    });
  }
  return aplicacao;
}

/**
 * Isolamento de origem (COOP + COEP): sem ele o navegador não libera threads
 * no WebAssembly, e o ditado por voz (Whisper, rodando na tela) usa um núcleo
 * só, umas 3 vezes mais lento. "credentialless" deixa a tela continuar
 * carregando recursos de fora (o modelo do Hugging Face, imagens de links).
 */
function isolarOrigem(_requisicao: express.Request, resposta: express.Response, proximo: express.NextFunction): void {
  resposta.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  resposta.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
  proximo();
}

/**
 * A porta de mensagens do Electron (`utilityProcess`); nula fora do app (`npm run dev`).
 * `postMessage` leva os comandos do navegador do agente ao Electron, que os executa.
 */
interface PortaDoProcessoPai {
  on(evento: "message", ouvinte: (mensagem: { data: unknown }) => void): void;
  postMessage(mensagem: unknown): void;
}

function portaDoProcessoPai(): PortaDoProcessoPai | null {
  return (process as NodeJS.Process & { parentPort?: PortaDoProcessoPai }).parentPort ?? null;
}

/** `{ tipo: "desligar" }`, mandado por `electron/main.js` ao fechar o app. */
export function ehPedidoDeDesligar(mensagem: unknown): boolean {
  return typeof mensagem === "object" && mensagem !== null && (mensagem as { tipo?: unknown }).tipo === "desligar";
}

/** Folga entre o `listen` e o aquecimento dos motores: a tela faz as primeiras requisições antes de o processo travar iniciando os CLIs. */
const ESPERA_ANTES_DE_AQUECER_OS_MOTORES_MS = 1_500;

async function iniciar(): Promise<void> {
  const configuracao = lerConfiguracao();

  // Antes de abrir porta ou mexer em dados e processos: fora do aplicativo
  // (e sem a liberação de desenvolvimento) o servidor nem sobe.
  const modo = modoDeAcesso(configuracao);
  if (modo === "recusado") {
    process.stderr.write(`${MENSAGEM_SO_NO_APLICATIVO}\n`);
    process.exitCode = 1;
    return;
  }
  if (modo === "navegador") {
    console.warn(
      "[acesso] ORQUESTRADOR_PERMITIR_NAVEGADOR=1: acesso pelo navegador liberado, sem a trava do aplicativo. Use só em desenvolvimento.",
    );
  }

  if (path.isAbsolute(configuracao.caminhoDoClaudeCode) && !existsSync(configuracao.caminhoDoClaudeCode)) {
    console.warn(
      `[configuracao] Claude Code não encontrado em "${configuracao.caminhoDoClaudeCode}". Ajuste CLAUDE_CODE_BIN no .env.`,
    );
  }

  const { pastaDeDados } = configuracao;
  // Pasta de entrada dos artefatos: os agentes gravam aqui (`chat/` e
  // `orquestradores/<id>/`), e o contexto de artefatos coleta. O mesmo objeto
  // do coletor, para o layout ter uma fonte só.
  const entradaDosArtefatos = new PastaDeEntradaDosArtefatos(pastaDeEntradaDosArtefatos(pastaDeDados));

  const repositorio = await RepositorioDeOrquestradoresEmArquivo.abrir(configuracao.pastaDeDados);
  const notas = await RepositorioDeNotasEmArquivo.abrir(configuracao.pastaDeDados);
  const repositorioDeVinculos = await RepositorioDeVinculosEmArquivo.abrir(configuracao.pastaDeDados);
  const preferencias = await RepositorioDePreferenciasEmArquivo.abrir(configuracao.pastaDeDados);
  const repositorioDoChat = await RepositorioDoChatEmArquivo.abrir(configuracao.pastaDeDados, randomUUID);
  // Agentes ACP cadastrados pelo usuário (dados/agentes.json): viram motores como os embutidos.
  const repositorioDeAgentes = await RepositorioDeAgentesEmArquivo.abrir(configuracao.pastaDeDados);
  // Consumo da equipe: resumo de uso por dia (pedidos, subagentes e tokens; nunca conteúdo), medido
  // sempre aqui e enviado ao serviço de licenças só por quem ocupa um assento de equipe.
  const consumoDoDia = await AcumuladorDeConsumoDoDia.abrir(configuracao.pastaDeDados);
  const enviadorDoConsumo = new EnviadorDoConsumoDaEquipe({
    base: process.env.ORQUESTRADOR_URL_DO_SERVICO_DE_LICENCAS,
    licenca: licencaDoArquivo(process.env.ORQUESTRADOR_ARQUIVO_DA_LICENCA),
    consumo: consumoDoDia,
  });
  const agendadorDoConsumo = new AgendadorDoEnvioDoConsumo({ enviar: () => enviadorDoConsumo.enviar() });
  agendadorDoConsumo.iniciar();
  const agentes = new ServicoDeAgentes({
    repositorio: repositorioDeAgentes,
    // Adaptador: quem usa um motor, pela configuração de cada Orquestrador (motor, subagentes e reserva).
    uso: {
      orquestradoresQueUsam: (motor) =>
        repositorio
          .listar()
          .filter((orquestrador) => {
            const { motorDoOrquestrador, motorDosSubagentes, ordemDeReserva } = orquestrador.configuracao;
            return motorDoOrquestrador === motor || motorDosSubagentes === motor || ordemDeReserva.includes(motor);
          })
          .map((orquestrador) => orquestrador.nome),
    },
  });

  // Antes de registrar processos novos: se o servidor anterior caiu, os
  // agentes dele podem ter ficado rodando sozinhos.
  const arquivoDeProcessos = path.join(configuracao.pastaDeDados, "processos-em-execucao.json");
  const orfaos = await encerrarAgentesOrfaos(arquivoDeProcessos);
  if (orfaos > 0) {
    console.warn(`[processos] ${orfaos} agente(s) deixado(s) rodando pelo servidor anterior foram encerrados.`);
  }
  const registro = new RegistroDeProcessos(arquivoDeProcessos);
  // Processos que os agentes deixam rodando depois do turno (ADR-38): o
  // registro carrega o que o servidor anterior deixou, e o que ainda for o
  // mesmo processo é encerrado agora (reserva para quando o servidor caiu).
  const rastreador = new RastreadorDeProcessosDeixados({
    deixados: new RegistroDeProcessosDeixados(path.join(configuracao.pastaDeDados, "processos-deixados-pelos-agentes.json")),
    agentes: registro,
    // Nunca: o próprio servidor e o Electron que o iniciou.
    protegidos: [process.pid, process.ppid],
    pidDoServidor: process.pid,
  });
  const deixadosAntes = await rastreador.encerrarTodos();
  if (deixadosAntes > 0) {
    console.warn(`[processos] ${deixadosAntes} processo(s) deixado(s) pelos agentes antes do reinício foram encerrados.`);
  }
  const monitor = new MonitorDeMemoria(registro, undefined, rastreador);
  monitor.iniciar();

  const canal = new CanalDeEventos();
  // O registro congela e descongela os processos de um Orquestrador pausado (ADR-51).
  // Cada turno que termina agenda a consulta do uso da assinatura (o agendador nasce depois do chat).
  let aoTerminarUmTurno: () => void = () => undefined;
  const execucoes = new ControleDeExecucoesEmMemoria(registro, () => aoTerminarUmTurno());
  const anexos = new ArmazemDeAnexosEmArquivo(path.join(configuracao.pastaDeDados, "anexos"));
  const worktrees = new GerenciadorDeWorktreesGit(configuracao.pastaDeDados);

  // Worktrees deixados para trás pela queda do servidor anterior: remove os
  // que estiverem sem alterações, análogo aos agentes órfãos acima.
  const worktreesOrfaos = await worktrees.limparOrfaos(
    repositorio.listar().map((orquestrador) => orquestrador.pastaDeTrabalho.caminho),
  );
  if (worktreesOrfaos > 0) {
    console.warn(`[worktrees] ${worktreesOrfaos} worktree(s) órfão(s) do servidor anterior foram removidos.`);
  }

  // Terminais interativos do canvas: shells do usuário num pseudoterminal.
  const terminais = new ServicoDeTerminais({ pty: new PtyDoSistema(), gerarId: randomUUID, agora: () => new Date() });

  // A plataforma decide a sintaxe dos comandos ensinados aos agentes (no
  // Windows, PowerShell): lida uma vez aqui, o domínio só a recebe.
  const plataforma: Plataforma = process.platform === "win32" ? "windows" : "unix";

  // Navegador do agente (ADR-46): o Chromium é do Electron; o servidor MCP do app (127.0.0.1) leva
  // as ferramentas `navegador_*` ao Claude Code. Fora do app (`npm run dev`), a porta é nula e as
  // ferramentas respondem que o navegador só existe no desktop.
  const navegador = montarNavegador({ portaDoProcessoPai: portaDoProcessoPai() });
  // Integrações: um grupo MCP por integração no mesmo servidor; cada turno liga só as do Orquestrador.
  const integracoes = montarIntegracoes({ servidorMcp: navegador.servidorMcp, avisador: canal });
  // Controle do computador: o Electron vê a tela e usa mouse/teclado; as ferramentas `computador_*` vão só ao
  // Orquestrador (Claude Code e Codex no Windows). `servico` é criado adiante; os callbacks só rodam depois.
  const computador = montarComputador({
    servidorMcp: navegador.servidorMcp,
    portaDoProcessoPai: portaDoProcessoPai(),
    aplicativoPermitido: (orquestradorId, aplicativo) => servico.aplicativoPermitido(orquestradorId, aplicativo),
    aoParar: (orquestradorId) => {
      servico.cancelar(orquestradorId).catch((erro: unknown) => {
        console.warn("[computador] Não foi possível cancelar o turno após o pedido de parar:", erro);
      });
    },
  });

  // Motores (ADR-48): o Claude Code, o Codex (`codex app-server`) e o GitHub Copilot CLI (ACP), e o
  // roteador que manda cada turno ao motor do papel (com a reserva). O roteador é o único ponto de entrada
  // do serviço. Os três compartilham o servidor MCP do app (o do navegador), onde o `montarMotores`
  // registra a delegação de subtarefas; o navegador entra pelo `ferramentasDoTurno`.
  const fachadaDoClaudeCode = new FachadaClaudeCodeCli(configuracao.caminhoDoClaudeCode, registro, undefined, rastreador);
  const caminhosDosMotores = caminhosDosMotoresDoAmbiente(process.env, configuracao.caminhoDoClaudeCode);
  const ferramentasDoApp = [FERRAMENTA_DE_DELEGACAO, ...NOMES_DAS_FERRAMENTAS_DO_NAVEGADOR];
  // Comandos de barra do prompt: o que o Claude Code anuncia no `init` de cada turno, o disco e as skills do Codex.
  const codexDosComandos = {
    executavel: () => procurarExecutavel(caminhosDosMotores.codex, { ambiente: process.env }) ?? caminhosDosMotores.codex,
    registro,
    plataforma,
  };
  const catalogoDeComandos = new CatalogoDeComandosDoMotor({
    pastaDoClaude: pastaDoClaude(),
    leitorDeSkills: new LeitorDeSkills({ pastaDoClaude: pastaDoClaude() }),
    listarSkillsDoCodex: (cwd) => listarSkillsDoCodex(codexDosComandos, cwd),
    pastaDoOrquestrador: (id) => repositorio.buscarPorId(id)?.pastaDeTrabalho.caminho ?? null,
  });
  const motores = montarMotores({
    motorClaudeCode: new MotorClaudeCodeCli(
      fachadaDoClaudeCode,
      sondarEnderecoLocal,
      plataforma,
      navegador.servidorMcp,
      FERRAMENTAS_DO_APP_NO_TURNO,
      (orquestradorId, comandos) => catalogoDeComandos.registrarInit(orquestradorId, comandos),
    ),
    servidorMcp: navegador.servidorMcp,
    fachadaClaudeCode: fachadaDoClaudeCode,
    caminhos: caminhosDosMotores,
    registro,
    acompanhamento: rastreador,
    sondar: sondarEnderecoLocal,
    plataforma,
    ferramentasDoApp,
    ferramentasDoTurno: FERRAMENTAS_DO_APP_NO_TURNO,
    // Lidos do repositório a cada turno: cadastrar ou editar um agente não exige reiniciar.
    agentes: repositorioDeAgentes,
    // A biblioteca atual, a cada chamada: desligar um subagente pronto vale no meio do turno.
    subagenteDesligado: (nome) => subagenteProntoDesligado(preferencias.atuais().subagentesProntos, nome),
  });

  // Motor padrão dos novos Orquestradores (ADR-55): a preferência global e, pela porta, o catálogo dos motores
  // (instalado e logado), na ordem dele. Adaptador: só o que o domínio precisa saber de cada motor.
  // Sem motor padrão gravado, vale o da primeira abertura (o Electron o passa em ORQUESTRADOR_MOTOR_PADRAO_INICIAL).
  const motorInicial = motorInicialDoAmbiente(process.env);
  const motorPadrao = new ServicoDoMotorPadrao({
    preferencias,
    motorInicial: () => motorInicial,
    situacao: {
      listar: async () =>
        (await motores.catalogo.listar()).map(({ motor, instalado, logado }) => ({ motor, instalado, logado })),
    },
  });

  // Contas do Claude (ADR-62): a principal e a secundária, cada uma com a pasta de configuração própria sob a pasta
  // de dados (`CLAUDE_CONFIG_DIR`). Só o `claude` guarda o login; o app lê apenas o status (`claude auth status`).
  const contasDoClaude = new ServicoDeContasDoClaude(
    new AutenticacaoDoClaudeCli(configuracao.caminhoDoClaudeCode),
    await RepositorioDeContasDoClaudeEmArquivo.abrir(configuracao.pastaDeDados),
  );
  // O status das contas é lido aqui, ao abrir o app: depois disso o envio de mensagem só usa o guardado, sem lançar o `claude auth status`.
  contasDoClaude.aquecerStatus();

  // Vínculos entre Orquestradores. A mensagem entra direto na fila do destino
  // pelo `servico` de orquestração, criado logo abaixo (que, por sua vez, usa
  // os vínculos): a referência só é usada depois da montagem.
  const vinculos = new ServicoDeVinculos({
    repositorio: repositorioDeVinculos,
    orquestradores: { nomeDe: (id) => repositorio.buscarPorId(id)?.nome ?? null },
    entregar: (destinoId, texto, origem) => servico.receberDeVinculado(destinoId, texto, origem),
    avisarComunicacao: (comunicacao) => servico.registrarComunicacaoDeVinculo(comunicacao),
    gerarId: randomUUID,
    agora: () => new Date(),
  });

  const servico: ServicoDeOrquestracao = new ServicoDeOrquestracao({
    vinculos,
    repositorio,
    motor: motores.motor,
    execucoes,
    publicador: canal,
    anexos,
    worktrees,
    pastaDeArtefatos: (orquestradorId) => entradaDosArtefatos.pastaDoOrquestrador(orquestradorId),
    preferencias,
    motorPadrao,
    contasDoClaude,
    gerarId: randomUUID,
    agora: () => new Date(),
    // Economia de tokens (ADR-21): custo de cada turno lido das transcrições e
    // esforço que o Claude Code da máquina usa quando o app deixa "Padrão".
    medidor: new MedidorQueSomaOConsumoDoDia(new MedidorDeConsumoPorTranscricoes(), consumoDoDia),
    esforcoDaMaquina: new ConfiguracoesDeEsforcoDoClaudeCode(),
    // Autorrecuperação (ADR-36): a vigia examina o Claude em silêncio pelo
    // mesmo registro de processos, e as esperas usam o relógio de verdade.
    diagnosticador: new DiagnosticadorDoClaudeNoSistema(registro),
    agendador: agendadorDoRelogio,
    // Removido o Orquestrador, vão junto os terminais do canvas ligados a ele
    // e os processos que os agentes dele deixaram rodando.
    aoRemover: async (orquestradorId) => {
      integracoes.confirmacoes.esquecerOrquestrador(orquestradorId);
      await esquecerOrquestradorNasIntegracoes(orquestradorId);
      const fechados = terminais.encerrarDoOrquestrador(orquestradorId);
      const encerrados = await rastreador.encerrarDoOrquestrador(orquestradorId);
      if (fechados + encerrados > 0) {
        console.log(`[orquestracao] Removido ${orquestradorId}: ${fechados} terminal(is) e ${encerrados} processo(s) encerrados.`);
      }
    },
  });

  // Comandos de barra e a pergunta de lado (`/btw`): os eventos dela vão como avisos passageiros do canal.
  const servicoDeComandos = new ServicoDeComandos({
    repositorio,
    orquestracao: servico,
    fonte: catalogoDeComandos,
    perguntaDeLado: {
      "claude-code": new PerguntaDeLadoNoClaudeCode(new FachadaClaudeCodeCli(configuracao.caminhoDoClaudeCode, registro)),
      codex: new PerguntaDeLadoNoCodex(codexDosComandos),
    },
    avisos: canal,
    contasDoClaude,
    gerarId: randomUUID,
  });

  const interrompidos = await servico.interromperTurnosPendentes();
  if (interrompidos > 0) {
    console.warn(`[orquestracao] ${interrompidos} turno(s) marcado(s) como interrompido(s) pelo reinício.`);
  }
  // Depois das interrupções: as retomadas gravadas antes do reinício voltam ao relógio (ADR-36).
  const reagendadas = await servico.reagendarRetomadasPendentes();
  if (reagendadas > 0) {
    console.warn(`[orquestracao] ${reagendadas} retomada(s) automática(s) reagendada(s) após o reinício.`);
  }

  // Adaptador: o chat enxerga projetos pelo nome e pasta, e Orquestradores
  // também pelo estado (ocupado ou não, fila, worktree), sem o agregado.
  const explorador = new ExploradorDePastas(configuracao.pastaRaizDosProjetos);
  const projetosDoChat: ProjetosDoChat = {
    listarProjetos: () => explorador.listarProjetos(),
    listarOrquestradores: async () =>
      repositorio.listar().map((orquestrador) => {
        const turno = orquestrador.turnoEmAndamento;
        const worktree = orquestrador.worktree;
        return {
          id: orquestrador.id,
          nome: orquestrador.nome,
          pasta: orquestrador.pastaDeTrabalho.caminho,
          situacao: orquestrador.situacao,
          modoDaPausa: orquestrador.pausa?.modo ?? null,
          pedidoAtual: turno?.texto ?? null,
          turnoIniciadoEm: turno?.iniciadoEm ?? null,
          tamanhoDaFila: orquestrador.fila.length,
          planoPendente: orquestrador.turnoComPlanoPendente !== null,
          branch: worktree?.branch ?? null,
          // Sem rodar git: o fim do turno remove o worktree limpo, então um
          // que ficou com o orquestrador parado tem alterações. No turno, desconhecido.
          alteracoesSemCommit: turno === null ? worktree !== null : null,
        };
      }),
  };
  // Adaptador: o chat vê os subagentes prontos ligados, sem o prompt, lidos a cada pergunta.
  const subagentesDoChat: SubagentesDoChat = {
    listarSubagentesProntos: async () =>
      subagentesProntosAtivos(preferencias.atuais().subagentesProntos).map(({ nome, descricao, motor, modelo }) => ({
        nome,
        descricao,
        motor: motor ?? null,
        modelo,
      })),
  };
  // Chat rápido, melhoria de prompt e escuta em qualquer motor (ADR-56): um roteador por porta escolhe a
  // implementação pelo motor a cada chamada. Os CLIs são procurados e os agentes cadastrados lidos a cada
  // chamada: instalar um CLI ou cadastrar um agente não exige reiniciar.
  const acharCli = (motor: MotorEmbutido) => () =>
    procurarExecutavel(caminhosDosMotores[motor], { ambiente: process.env }) ?? caminhosDosMotores[motor];
  const perfilAcpDo = (motor: Motor): PerfilAcp | null => {
    if (motor === "copilot") {
      return criarPerfilDoCopilot(acharCli("copilot"), { ferramentasDoApp });
    }
    if (motor === "antigravity") {
      return criarPerfilDoAntigravity(acharCli("antigravity"), { ferramentasDoApp });
    }
    const agente = repositorioDeAgentes.buscar(motor);
    return agente === null
      ? null
      : criarPerfilAcpGenerico(agente, {
          executavel: () => procurarExecutavel(agente.comando, { ambiente: process.env }) ?? agente.comando,
          ferramentasDoApp,
        });
  };
  // Os processos dos outros motores entram no mesmo registro e no mesmo acompanhamento dos turnos.
  const doCodex = { executavel: acharCli("codex"), registro, acompanhamento: rastreador, plataforma };
  const doAcp = (perfil: PerfilAcp) => ({ perfil, registro, acompanhamento: rastreador, plataforma });
  const motorDeChatClaude = new MotorDeChatClaudeCodeCli(
    new FachadaClaudeCodeCli(configuracao.caminhoDoClaudeCode, registro, undefined, rastreador),
  );
  const motorDeChatCodex = new MotorDeChatCodex(doCodex);
  // O chat, a melhoria e a escuta consultam a situação dos motores a cada chamada: vale a da última consulta do
  // catálogo, renovada em segundo plano, para uma pergunta não esperar os CLIs responderem (a primeira espera).
  let ultimaSituacaoDosMotores: ProntidaoDoMotor[] | null = null;
  const situacaoDosMotoresParaOChat: SituacaoDosMotores = {
    listar: async () => {
      const consulta = motores.catalogo.listar().then((lista) => {
        ultimaSituacaoDosMotores = lista.map(({ motor, instalado, logado }) => ({ motor, instalado, logado }));
        return ultimaSituacaoDosMotores;
      });
      if (ultimaSituacaoDosMotores === null) {
        return consulta;
      }
      consulta.catch(() => undefined);
      return ultimaSituacaoDosMotores;
    },
  };
  const motorPadraoDoChat = new ServicoDoMotorPadrao({ preferencias, motorInicial: () => motorInicial, situacao: situacaoDosMotoresParaOChat });
  // A melhoria e a escuta usam o motor do chat; com ele fora da máquina (ou no Automático), o motor padrão efetivo.
  const motorInstalado = async (motor: Motor): Promise<boolean | null> =>
    (await situacaoDosMotoresParaOChat.listar()).find((situacao) => situacao.motor === motor)?.instalado ?? null;
  const escolherMotorDasChamadasCurtas = () =>
    motorDasChamadasCurtas(repositorioDoChat.preferencias(), { instalado: motorInstalado, motorPadrao: () => motorPadraoDoChat.efetivo() });
  /** A chamada curta num motor que não é o Claude Code: a mesma classe atende a melhoria e a escuta. */
  const chamadaCurtaNo = (motor: Motor, modelo: string): (MotorDeMelhoriaDePrompt & ClassificadorDePergunta) | null => {
    if (motor === "codex") {
      return new ChamadaCurtaDoCodex({ ...doCodex, modelo });
    }
    const perfil = perfilAcpDo(motor);
    return perfil === null ? null : new ChamadaCurtaAcp({ ...doAcp(perfil), modelo });
  };

  const canalDoChat = new CanalDoChat();
  const servicoDeChat = new ServicoDeChat({
    repositorio: repositorioDoChat,
    // O chat roda comandos como os Orquestradores: o que ele deixar rodando também é acompanhado.
    motor: new RoteadorDoMotorDeChat({
      motorDe: (motor): MotorDeChat | null => {
        if (motor === "claude-code") {
          return motorDeChatClaude;
        }
        if (motor === "codex") {
          return motorDeChatCodex;
        }
        const perfil = perfilAcpDo(motor);
        return perfil === null ? null : new MotorDeChatAcp(doAcp(perfil));
      },
    }),
    // O Automático do chat: o motor padrão efetivo, lido a cada pergunta (ADR-55).
    motorPadrao: () => motorPadraoDoChat.efetivo(),
    motorInstalado,
    comandos: catalogoDeComandos,
    projetos: projetosDoChat,
    subagentes: subagentesDoChat,
    // dados/anexos/chat/: o mesmo armazém dos Orquestradores, com a chave "chat".
    anexos,
    publicador: canalDoChat,
    // O mesmo controle dos turnos: ao desligar, a resposta do chat também é cancelada.
    execucoes,
    pastaDaSessao: repositorioDoChat.pastaDaSessao,
    pastaDosProjetos: configuracao.pastaRaizDosProjetos,
    pastaDeArtefatos: entradaDosArtefatos.pastaDoChat,
    gerarId: randomUUID,
    agora: () => new Date(),
  });
  if (await servicoDeChat.interromperRespostaPendente()) {
    console.warn("[chat] A resposta em andamento foi marcada como interrompida pelo reinício.");
  }

  // Consultas independentes do motor escolhido no chat. O usage_update do ACP
  // (Copilot e Antigravity) mede contexto, não a cota da assinatura.
  const consultorDeUso = new ConsultorDeUsoDaConta({ lerToken: leitorDoTokenDoClaudeCode() });
  const agendadorDoUso = new AgendadorDoUsoDaConta({
    consultar: () => consultorDeUso.consultar(),
    publicar: (janelas) => servicoDeChat.registrarUsoDaCota(janelas),
  });
  const cancelamentoDaCota = new AbortController();
  const agendadorDoCodex = new AgendadorDoUsoDaConta({
    consultar: async () => {
      const codex = await motores.catalogo.testar("codex");
      return consultarUsoDoCodexInstalado(codex, doCodex, cancelamentoDaCota.signal);
    },
    publicar: (janelas) => servicoDeChat.registrarUsoDaCota(janelas),
  });
  aoTerminarUmTurno = () => {
    agendadorDoUso.aoTerminarTurno();
    agendadorDoCodex.aoTerminarTurno();
  };

  // Melhorar prompt: chamada curta, sem ferramentas, no motor do chat (no Claude Code, o Haiku). O
  // mesmo controle dos turnos: ao desligar, a melhoria em andamento é cancelada.
  const melhoriaNoClaude = new MotorDeMelhoriaDePromptClaudeCodeCli(new FachadaClaudeCodeCli(configuracao.caminhoDoClaudeCode, registro));
  const servicoDeMelhoria = new ServicoDeMelhoriaDePrompt({
    motor: new RoteadorDaMelhoriaDePrompt({
      escolher: escolherMotorDasChamadasCurtas,
      motorDe: (motor, modelo) => (motor === "claude-code" ? melhoriaNoClaude : chamadaCurtaNo(motor, modelo)),
    }),
    execucoes,
    gerarId: randomUUID,
    agora: () => new Date(),
  });

  // Reuniões: gravação com transcrição local e a ata por uma chamada curta no motor do chat. As atas vão para
  // a pasta Documentos informada pelo app desktop (ORQUESTRADOR_PASTA_DE_DOCUMENTOS).
  const reunioes = await montarReunioes({
    pastaDeDados,
    chamadaCurta: new RoteadorDaMelhoriaDePrompt({
      escolher: escolherMotorDasChamadasCurtas,
      motorDe: (motor, modelo) => (motor === "claude-code" ? melhoriaNoClaude : chamadaCurtaNo(motor, modelo)),
    }),
    execucoes,
    pastaDeDocumentos: process.env.ORQUESTRADOR_PASTA_DE_DOCUMENTOS || undefined,
  });
  await reunioes.iniciar();

  // Escuta no modo invisível: confirma com uma chamada curta, sem ferramentas, no motor do chat (no Claude
  // Code, o Haiku) se um trecho do áudio transcrito é uma pergunta.
  // O mesmo controle dos turnos: ao desligar, a classificação é cancelada.
  const escutaNoClaude = new ClassificadorDePerguntaClaudeCodeCli(new FachadaClaudeCodeCli(configuracao.caminhoDoClaudeCode, registro));
  const servicoDeEscuta = new ServicoDeEscuta({
    classificador: new RoteadorDoClassificadorDePergunta({
      escolher: escolherMotorDasChamadasCurtas,
      motorDe: (motor, modelo) => (motor === "claude-code" ? escutaNoClaude : chamadaCurtaNo(motor, modelo)),
    }),
    execucoes,
    gerarId: randomUUID,
  });

  // Integrações (GitHub, Gmail, Agenda, Slack, Notion): conexões OAuth e tokens cifrados, só no backend.
  const servicoDeIntegracoes = new ServicoDeIntegracoes({
    repositorio: await RepositorioDeIntegracoes.abrir(pastaDeDados),
    cofre: await CofreDeTokens.abrir(pastaDeDados, process.env),
    ambiente: process.env,
    // Produção: client IDs e troca de tokens pelo servidor de licenças (o Electron informa a URL e o arquivo da licença).
    servidor: new ClienteDoServidorDeLicencas({
      base: process.env.ORQUESTRADOR_URL_DO_SERVICO_DE_LICENCAS ?? null,
      licenca: licencaDoArquivo(process.env.ORQUESTRADOR_ARQUIVO_DA_LICENCA),
    }),
    abrirNavegador: abrirNoNavegadorDoSistema,
    redirectDoPopup:
      process.env.INTEGRACAO_REDIRECT_POPUP?.trim() || `http://127.0.0.1:${configuracao.porta}/api/integracoes/retorno`,
  });
  registrarServicoDeIntegracoes(servicoDeIntegracoes);

  // Minha equipe (venda por assentos): repassa ao serviço de licenças com o token da licença do app.
  const servicoDaEquipe = new ServicoDaEquipe(
    new FachadaDoServidorDeEquipes({
      base: process.env.ORQUESTRADOR_URL_DO_SERVICO_DE_LICENCAS ?? null,
      licenca: licencaDoArquivo(process.env.ORQUESTRADOR_ARQUIVO_DA_LICENCA),
    }),
  );

  // Artefatos: coleta o que os agentes gravam na pasta de entrada e serve na tela.
  const artefatos = await montarArtefatos({ pastaDeDados });

  // Rotinas (ADR-47): contexto próprio, ligado aos Orquestradores só pela porta `ExecutorDePedidos`, que
  // manda cada pedido pelo `ServicoDeOrquestracao` e lê o fim do turno nos eventos do canal.
  // O canal do celular (Telegram) é montado depois das Rotinas: as rotas e o aviso o leem quando precisam.
  let canalDoCelular: CanalDoCelular | null = null;
  // "Me avisar no Telegram": os arquivos que os orquestradores da execução gravaram (artefatos e pasta de trabalho).
  const pastaDeEntradaDasRotinas = pastaDeEntradaDosArtefatos(pastaDeDados);
  const arquivosDasRotinas = new ArquivosGeradosEmPastas(async (orquestradorId) => {
    const orquestrador = repositorio.buscarPorId(orquestradorId);
    return [
      { caminho: path.join(pastaDeEntradaDasRotinas, "orquestradores", orquestradorId), profundidade: 1 },
      ...(orquestrador === null ? [] : [{ caminho: orquestrador.pastaDeTrabalho.caminho, profundidade: 1 }]),
    ];
  });
  const rotinas = await montarRotinas({
    pastaDeDados,
    executorDePedidos: new ExecutorDePedidosDaOrquestracao({ servico, repositorio, canal }),
    // Rotinas por evento: consulta periódica ao GitHub, ao Slack e ao Gmail com o token das Integrações (ADR-48).
    // A pasta (vigia local) e o Telegram (mensagem com a palavra-chave) disparam na hora, sem consulta.
    fontesDeEventos: {
      github: new FonteDeEventosDoGitHub({ obterToken: () => servicoDeIntegracoes.tokenValido("github") }),
      slack: new FonteDeEventosDoSlack({ obterToken: () => servicoDeIntegracoes.tokenValido("slack") }),
      gmail: new FonteDeEventosDoGmail({ obterToken: () => servicoDeIntegracoes.tokenValido("gmail") }),
    },
    fonteConectada: (fonte) => {
      switch (fonte) {
        case "pasta":
          return true;
        case "telegram":
          return canalDoCelular?.estaConectado() ?? false;
        default:
          return servicoDeIntegracoes.buscar(fonte).conectada;
      }
    },
    arquivosNovos: async (orquestradorIds, desde) => {
      const achados: string[] = [];
      for (const orquestradorId of orquestradorIds) {
        achados.push(...(await arquivosDasRotinas.novosDesde({ orquestradorId, inicioEmMs: desde.getTime() })));
      }
      return [...new Set(achados)];
    },
  });

  // Telegram: pedidos do celular por um bot próprio (long polling), atendidos pelo "Assistente do Telegram".
  const telegram = await montarTelegram({
    pastaDeDados,
    cofre: await CofreDeTokens.abrir(pastaDeDados, process.env),
    servico,
    repositorio,
    executor: new ExecutorDePedidosDaOrquestracao({ servico, repositorio, canal }),
    pastaRaiz: configuracao.pastaRaizDosProjetos,
    pastaDeDocumentos: process.env.ORQUESTRADOR_PASTA_DE_DOCUMENTOS || undefined,
    motorPadrao: () => motorPadrao.efetivo(),
  });
  canalDoCelular = telegram.canal;
  rotinas.definirCanalDoCelular(telegram.canal);
  // Automações com gatilho "mensagem no Telegram": a palavra-chave dispara na hora, sem virar pedido ao Assistente.
  telegram.servico.aoReceberMensagem(rotinas.interceptadorDoTelegram);

  // A tela consulta /api/saude a cada poucos segundos para saber se o servidor
  // está no ar. O instante de início denuncia um reinício: os pedidos que
  // rodavam antes dele foram interrompidos.
  const iniciadoEm = new Date().toISOString();
  const aplicacao = montarAplicacao(configuracao, (rotas) => {
    rotas.get("/api/saude", (_requisicao, resposta) => {
      resposta.json({ ok: true, iniciadoEm, memoria: monitor.ultimaLeitura });
    });
    rotas.use(
      "/api",
      criarOrquestradoresRoutes({
        servico,
        repositorio,
        canal,
        explorador,
        anexos,
        preferencias,
        pastaRaiz: configuracao.pastaRaizDosProjetos,
        plataforma,
        motorExiste: (motor) => agentes.existe(motor),
        motorPadrao: () => motorPadrao.efetivo(),
        comandos: servicoDeComandos,
        aoDesligarSubagentesProntos: (nomes) => {
          const cancelados = motores.cancelarSubagentesProntos(nomes);
          if (cancelados > 0) {
            console.log(`[orquestracao] Desligado(s) ${nomes.join(", ")}: ${cancelados} subtarefa(s) cancelada(s).`);
          }
        },
      }),
    );
    rotas.use("/api", criarComandosRoutes({ comandos: servicoDeComandos }));
    // Painel de alterações do worktree: só leitura, sobre o mesmo repositório dos Orquestradores.
    rotas.use(
      "/api",
      criarAlteracoesRoutes({
        servico: new ServicoDeAlteracoes({ repositorio, leitor: new LeitorDeAlteracoesGit() }),
      }),
    );
    // Visualizador de código: lista e lê arquivos da pasta (ou worktree) de um Orquestrador. Só leitura.
    rotas.use(
      "/api",
      criarArquivosRoutes({
        servico: new ServicoDeArquivos({ repositorio, sistema: new SistemaDeArquivosEmDisco() }),
      }),
    );
    rotas.use(
      "/api",
      criarChatRoutes({ servico: servicoDeChat, canal: canalDoChat, anexos, motorExiste: (motor) => agentes.existe(motor) }),
    );
    rotas.use(
      "/api",
      criarNotasRoutes({
        servico: new ServicoDeNotas({ repositorio: notas, gerarId: randomUUID, agora: () => new Date() }),
      }),
    );
    rotas.use("/api", criarVinculosRoutes({ servico: vinculos }));
    rotas.use("/api", criarIntegracoesRoutes({ servico: servicoDeIntegracoes, confirmacoes: integracoes.confirmacoes }));
    rotas.use("/api", criarPromptsRoutes({ servico: servicoDeMelhoria }));
    rotas.use("/api", criarIdiomaRoutes());
    rotas.use("/api", criarContasDoClaudeRoutes({ servico: contasDoClaude }));
    rotas.use("/api", criarEquipeRoutes({ servico: servicoDaEquipe }));
    rotas.use("/api", criarEscutaRoutes({ servico: servicoDeEscuta }));
    // Faixa de servidores: confere se os endereços locais citados pelos agentes ainda respondem.
    rotas.use("/api", criarServidoresLocaisRoutes({ sondar: sondarEnderecoLocal }));
    // Skills do Claude Code (usuário, projeto e plugins): só leitura de nome e descrição.
    rotas.use(
      "/api",
      criarSkillsRoutes({ leitor: new LeitorDeSkills({ pastaDoClaude: pastaDoClaude() }), repositorio }),
    );
    // Plugins do marketplace do Claude Code: catálogo, instalar, ligar, desligar e remover (escopo do usuário).
    const catalogoDePlugins = new CatalogoDePlugins({
      executar: criarExecutorDoClaude(configuracao.caminhoDoClaudeCode),
      pastaDoClaude: pastaDoClaude(),
      lerNomesDoUsuario: criarLeitorDeNomesDoUsuario({
        pastaDoClaude: pastaDoClaude(),
        arquivoDeConfiguracao: arquivoDeConfiguracaoDoClaude(),
      }),
      pendentes: new PendentesEmArquivo(path.join(configuracao.pastaDeDados, "plugins-pendentes-de-confirmacao.json")),
    });
    // No início, desliga o que o app instalou e ficou ligado sem confirmação (o app pode ter fechado no meio).
    void catalogoDePlugins.reconciliar();
    rotas.use("/api", criarPluginsRoutes({ catalogo: catalogoDePlugins }));
    rotas.use("/api", artefatos.rotas);
    // Rotinas agendadas: CRUD, execuções, aprovação e o SSE `/rotinas/eventos`.
    rotas.use("/api", rotinas.rotas);
    // Reuniões (gravação, transcrição e ata) e Telegram (conectar o bot, situação).
    rotas.use("/api", reunioes.rotas);
    rotas.use("/api", telegram.rotas);
    // Motores instalados e logados (Claude Code, Codex, Copilot): `GET /api/motores`.
    rotas.use("/api", motores.rotas);
    // Agentes ACP cadastrados: `GET/POST /api/agentes`, `PUT/DELETE /api/agentes/:id`.
    rotas.use("/api", criarAgentesRoutes({ servico: agentes }));
    rotas.use(
      "/api",
      criarTerminaisRoutes({
        servico: terminais,
        repositorio,
        pastaExiste: (caminho) => explorador.existe(caminho),
        pastaRaiz: configuracao.pastaRaizDosProjetos,
      }),
    );
  });
  // Depois das rotas: inclui o que chegou na pasta de entrada com o servidor desligado.
  await artefatos.iniciar();

  // O servidor MCP do app sobe antes de aceitar pedidos: um turno com o navegador ou a delegação o registra.
  // Se não subir, o app segue sem as ferramentas do app (o turno que as pedir falha com a causa). A consulta
  // aos CLIs dos motores e o carregamento do SDK do MCP não são pré-requisito: ficam para depois do `listen`.
  try {
    await motores.iniciar();
  } catch (erro) {
    console.warn(
      "[mcp] Não foi possível iniciar o servidor MCP do app; os agentes ficam sem o navegador e sem a delegação:",
      erro,
    );
  }

  // Só em 127.0.0.1: os agentes editam arquivos e rodam comandos com o login
  // do usuário — ninguém mais na rede pode mandar mensagens para eles.
  const servidor = aplicacao.listen(configuracao.porta, "127.0.0.1", () => {
    console.log(`Orquestrador de agentes em http://localhost:${configuracao.porta}`);
    console.log(`Projetos em: ${configuracao.pastaRaizDosProjetos}`);
    // Depois do `listen`, e com uma folga para as primeiras requisições da tela serem atendidas: iniciar os
    // CLIs (`claude --version`...) trava o processo por segundos no Windows, e o SDK do MCP são centenas de arquivos.
    agendadorDoUso.iniciar();
    setTimeout(() => {
      motores.aquecer();
      agendadorDoCodex.iniciar();
    }, ESPERA_ANTES_DE_AQUECER_OS_MOTORES_MS).unref();
  });

  // WebSocket dos terminais: o upgrade não passa pelo Express, então a trava
  // do aplicativo e a origem são conferidas no próprio upgrade. A tela do Vite
  // no `desktop:dev` (ORQUESTRADOR_URL_DA_TELA) também é uma origem aceita.
  const urlDaTelaDeDesenvolvimento = process.env.ORQUESTRADOR_URL_DA_TELA;
  const conexaoDosTerminais = criarConexaoDosTerminais({
    servico: terminais,
    temAcesso: acessoDoUpgrade(modo === "aplicativo" ? configuracao.chaveDeAcesso : null),
    origemPermitida: origensPermitidas({
      porta: configuracao.porta,
      extras: urlDaTelaDeDesenvolvimento ? [urlDaTelaDeDesenvolvimento] : [],
      qualquerPortaLocal: modo === "navegador",
    }),
  });
  servidor.on("upgrade", conexaoDosTerminais.aoPedirUpgrade);

  let desligando = false;
  const desligar = (sinal: string): void => {
    if (desligando) {
      return;
    }
    desligando = true;
    // As Rotinas antes dos Orquestradores: marcam o que rodava como interrompido e abortam os pedidos
    // (que saem da fila ou cancelam o turno) antes de os turnos serem cancelados aqui; senão a execução
    // viraria "cancelada". Com um limite curto, para o app nunca ficar preso ao fechar.
    const limiteDasRotinas = new Promise<void>((resolver) => setTimeout(resolver, 4_000));
    void Promise.race([Promise.all([rotinas.encerrar(), telegram.encerrar()]), limiteDasRotinas])
      .catch((erro: unknown) => console.warn("[rotinas] Falha ao encerrar as rotinas e o Telegram:", erro))
      .then(() => encerrarOServidor(sinal));
  };
  const encerrarOServidor = (sinal: string): void => {
    const cancelados = execucoes.cancelarTodas();
    console.log(`[${sinal}] Encerrando${cancelados > 0 ? ` e cancelando ${cancelados} turno(s)` : ""}.`);
    terminais.encerrarTodos();
    conexaoDosTerminais.encerrar();
    servidor.close();
    // Cancela os comandos do navegador em andamento, revoga os tokens e para o servidor MCP do app.
    computador.encerrar();
    motores
      .encerrar()
      .then(() => navegador.encerrar())
      .catch((erro: unknown) => console.warn("[mcp] Falha ao encerrar o servidor MCP do app:", erro));
    monitor.parar();
    agendadorDoUso.parar();
    agendadorDoConsumo.parar();
    agendadorDoCodex.parar();
    cancelamentoDaCota.abort();
    rastreador.parar();
    artefatos
      .encerrar()
      .catch((erro: unknown) => console.warn("[artefatos] Falha ao encerrar a coleta:", erro));
    reunioes.encerrar().catch((erro: unknown) => console.warn("[reunioes] Falha ao encerrar as reuniões:", erro));
    // Fechar o app derruba o que os agentes deixaram rodando (ADR-38), com um
    // limite: a listagem no Windows leva 1–2 s.
    const limite = new Promise<number>((resolver) => setTimeout(() => resolver(0), 5_000));
    void Promise.race([rastreador.encerrarTodos(), limite])
      .then((encerrados) => {
        if (encerrados > 0) {
          console.log(`[processos] ${encerrados} processo(s) deixado(s) pelos agentes foram encerrados.`);
        }
      })
      .catch((erro: unknown) => console.warn("[processos] Falha ao encerrar os processos deixados:", erro))
      // Tempo para o taskkill derrubar os processos e o histórico ser gravado.
      .finally(() => setTimeout(() => process.exit(0), cancelados > 0 ? 2_000 : 200));
  };
  process.once("SIGINT", () => desligar("SIGINT"));
  process.once("SIGTERM", () => desligar("SIGTERM"));
  // No app, o Electron pede o desligamento por mensagem: no Windows ele não
  // tem como mandar SIGTERM, e o `taskkill /F` não daria tempo ao `desligar`.
  portaDoProcessoPai()?.on("message", (evento) => {
    if (ehPedidoDeDesligar(evento.data)) {
      desligar("app");
    }
  });

  // Um erro que escapou de todo tratamento: derruba os agentes (no Windows
  // eles sobreviveriam ao servidor) e sai com código de erro, para o app
  // desktop (electron/main.js) religar o servidor.
  const cair = (erro: unknown): void => {
    console.error("[servidor] Erro inesperado; encerrando para religar:", erro);
    execucoes.cancelarTodas();
    terminais.encerrarTodos();
    setTimeout(() => process.exit(1), 1_500);
  };
  process.once("uncaughtException", cair);
  process.once("unhandledRejection", cair);

  // Com o servidor no ar: o que rodava quando o app fechou vira "interrompida", as horas perdidas seguem a
  // regra de cada rotina e o agendador passa a olhar as rotinas a cada ~30 s (só com o app aberto).
  rotinas.iniciar().catch((erro: unknown) => console.warn("[rotinas] Falha ao iniciar o agendador:", erro));
  telegram.iniciar();
}

// Nos testes (vitest), só montarAplicacao é usada: importar não sobe o servidor.
if (process.env.VITEST === undefined) {
  iniciar().catch((erro: unknown) => {
    console.error("Falha ao iniciar o servidor:", erro);
    process.exit(1);
  });
}
