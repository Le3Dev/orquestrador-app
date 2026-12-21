import { createHash, randomBytes } from "node:crypto";
import { createServer, Server } from "node:http";
import { AddressInfo } from "node:net";

import { CATALOGO, definicaoDe, DefinicaoDeIntegracao, TokenLido } from "./catalogo";
import { CofreDeTokens } from "./cofre";
import { RepositorioDeIntegracoes } from "./repositorio";
import { ClienteDoServidorDeLicencas, PedidoDeToken } from "./servidorDeLicencas";
import { Credencial, ErroDeIntegracao, EstadoDaIntegracao, IdDaIntegracao, ModoDeLogin } from "./tipos";

type Ambiente = Readonly<Record<string, string | undefined>>;
type Busca = typeof fetch;

/** Renova com este tempo de folga antes da expiração. */
const FOLGA_DA_EXPIRACAO_MS = 60_000;
/** Quanto o login pode demorar antes de ser abandonado. */
const TEMPO_DO_LOGIN_MS = 5 * 60_000;

export interface PKCE {
  verifier: string;
  challenge: string;
}

export function gerarPKCE(): PKCE {
  const verifier = randomBytes(48).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

interface LoginPendente {
  id: IdDaIntegracao;
  verifier: string;
  redirectUri: string;
  modo: ModoDeLogin;
  encerrar: () => void;
}

export interface ResultadoDoInicio {
  modo: ModoDeLogin;
  /** Para "popup": a URL que a janela do app deve abrir. Para "navegador": o app do sistema já foi aberto. */
  url: string;
  /** Para "popup": o início da URL de retorno, que a janela deve interceptar. */
  redirectUri: string;
}

export interface DependenciasDoServico {
  repositorio: RepositorioDeIntegracoes;
  cofre: CofreDeTokens;
  ambiente: Ambiente;
  /** Abre a URL no navegador do sistema (login do Google). */
  abrirNavegador: (url: string) => void | Promise<void>;
  /** Endereço de retorno do login em popup (porta do backend). */
  redirectDoPopup: string;
  busca?: Busca;
  /** Servidor de licenças (client IDs e troca de tokens em produção). Ausente = só .env. */
  servidor?: ClienteDoServidorDeLicencas;
  agora?: () => number;
  /** Chamado a cada mudança de estado (conectar, desconectar, ligar...). */
  aoMudar?: (id: IdDaIntegracao) => void;
  /** Pausa antes de consultar a conta de novo no login (padrão 1 s; curta nos testes). */
  pausaDaNovaTentativaMs?: number;
}

/** Pausa antes da segunda consulta da conta no login. */
const PAUSA_DA_NOVA_TENTATIVA_MS = 1000;

/** Resposta HTTP de erro do provedor (guarda o status para mensagens específicas). */
class FalhaHttp extends Error {
  constructor(readonly status: number, detalhe?: string) {
    super(detalhe ?? `HTTP ${status}`);
  }
}

function codigoDaCausa(causa: unknown): string | null {
  if (causa === null || typeof causa !== "object") return null;
  const { code, errors } = causa as { code?: unknown; errors?: unknown };
  if (typeof code === "string" && code !== "") return code;
  if (Array.isArray(errors)) {
    for (const interno of errors) {
      const codigo = codigoDaCausa(interno);
      if (codigo !== null) return codigo;
    }
  }
  return null;
}

/**
 * Traduz a falha de rede do `fetch` do Node ("fetch failed", com o motivo em `cause`)
 * num texto em português com o host e a causa.
 */
export function descreverFalhaDeRede(erro: unknown, host: string): string {
  const causa = erro instanceof Error ? erro.cause : undefined;
  const codigo = codigoDaCausa(causa) ?? codigoDaCausa(erro);
  if (codigo === null) {
    const texto = causa instanceof Error ? causa.message : erro instanceof Error ? erro.message : String(erro);
    return `falha de rede ao acessar ${host} (${texto})`;
  }
  if (codigo === "ENOTFOUND" || codigo === "EAI_AGAIN") {
    return `não foi possível encontrar ${host} (DNS) — verifique a internet ou o proxy`;
  }
  if (codigo === "ECONNREFUSED") return `a conexão com ${host} foi recusada`;
  if (codigo === "ECONNRESET" || codigo === "EPIPE" || codigo === "UND_ERR_SOCKET") {
    return `a conexão com ${host} foi interrompida`;
  }
  if (codigo === "ETIMEDOUT" || codigo === "UND_ERR_CONNECT_TIMEOUT" || codigo === "UND_ERR_HEADERS_TIMEOUT") {
    return `tempo esgotado ao conectar em ${host}`;
  }
  if (codigo === "ENETUNREACH" || codigo === "EHOSTUNREACH") return `${host} está inacessível a partir desta rede`;
  if (
    codigo.startsWith("CERT_") ||
    codigo.startsWith("ERR_TLS_") ||
    codigo === "UNABLE_TO_VERIFY_LEAF_SIGNATURE" ||
    codigo === "UNABLE_TO_GET_ISSUER_CERT_LOCALLY" ||
    codigo === "SELF_SIGNED_CERT_IN_CHAIN" ||
    codigo === "DEPTH_ZERO_SELF_SIGNED_CERT"
  ) {
    return `certificado não confiável em ${host} (proxy ou inspeção de TLS da rede?) [${codigo}]`;
  }
  return `falha de rede ao acessar ${host} (${codigo})`;
}

function hostDe(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

const PAGINA_PRONTO = (titulo: string, mensagem: string): string =>
  `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${titulo}</title><body style="font-family:system-ui;text-align:center;margin-top:20vh"><h2>${titulo}</h2><p>${mensagem}</p></body></html>`;

export class ServicoDeIntegracoes {
  private readonly busca: Busca;
  private readonly agora: () => number;
  private readonly pendentes = new Map<string, LoginPendente>();
  private readonly erros = new Map<IdDaIntegracao, string>();
  private readonly renovacoes = new Map<IdDaIntegracao, Promise<string>>();

  constructor(private readonly dep: DependenciasDoServico) {
    this.busca = dep.busca ?? fetch;
    this.agora = dep.agora ?? Date.now;
  }

  // ---- Leitura -----------------------------------------------------------

  listar(): EstadoDaIntegracao[] {
    this.dep.servidor?.aquecer(() => CATALOGO.forEach((d) => this.dep.aoMudar?.(d.id)));
    return CATALOGO.map((definicao) => this.estadoDe(definicao));
  }

  /** Como `listar()`, mas antes aguarda a configuração do servidor (cache vazio/velho); falha = responde com o que há. */
  async listarAtualizado(): Promise<EstadoDaIntegracao[]> {
    try {
      await this.prepararServidor();
    } catch {
      // segue com a última configuração conhecida
    }
    return this.listar();
  }

  buscar(id: IdDaIntegracao): EstadoDaIntegracao {
    return this.estadoDe(definicaoDe(id));
  }

  /** Integrações conectadas E ligadas a este Orquestrador. */
  integracoesLigadas(orquestradorId: string): IdDaIntegracao[] {
    return this.dep.repositorio
      .todos()
      .filter((r) => r.orquestradores.includes(orquestradorId))
      .map((r) => r.id);
  }

  /** Integrações conectadas que ainda NÃO estão liberadas a este Orquestrador: o que ele pode pedir. */
  integracoesParaPedir(orquestradorId: string): { id: IdDaIntegracao; nome: string }[] {
    return this.dep.repositorio
      .todos()
      .filter((r) => !r.orquestradores.includes(orquestradorId))
      .map((r) => ({ id: r.id, nome: definicaoDe(r.id).nome }));
  }

  private estadoDe(definicao: DefinicaoDeIntegracao): EstadoDaIntegracao {
    const registro = this.dep.repositorio.buscar(definicao.id);
    return {
      id: definicao.id,
      nome: definicao.nome,
      descricao: definicao.descricao,
      provedor: definicao.provedor,
      modoDeLogin: definicao.modoDeLogin,
      escopos: definicao.escopos,
      configurada: this.clienteDe(definicao) !== null,
      conectada: registro !== null,
      conectando: [...this.pendentes.values()].some((p) => p.id === definicao.id),
      conta: registro?.conta ?? null,
      conectadaEm: registro?.conectadaEm ?? null,
      erro: this.erros.get(definicao.id) ?? null,
      orquestradoresLigados: registro?.orquestradores ?? [],
    };
  }

  private segredoLocal(definicao: DefinicaoDeIntegracao): string | null {
    const segredo = this.dep.ambiente[`INTEGRACAO_${definicao.prefixoDoAmbiente}_CLIENT_SECRET`]?.trim();
    return segredo === undefined || segredo === "" ? null : segredo;
  }

  /** Produção: há servidor + licença e o provedor não tem secret no .env (o secret fica no servidor). */
  private usaServidor(definicao: DefinicaoDeIntegracao): boolean {
    return this.dep.servidor !== undefined && this.dep.servidor.disponivel() && this.segredoLocal(definicao) === null;
  }

  private clienteDe(definicao: DefinicaoDeIntegracao): { id: string; segredo: string | null } | null {
    const idLocal = this.dep.ambiente[`INTEGRACAO_${definicao.prefixoDoAmbiente}_CLIENT_ID`]?.trim();
    const segredo = this.segredoLocal(definicao);
    if (segredo !== null && idLocal !== undefined && idLocal !== "") {
      return { id: idLocal, segredo };
    }
    const idDoServidor = this.dep.servidor?.emCache()?.provedores[definicao.provedor]?.clientId;
    const id = this.usaServidor(definicao) && idDoServidor !== undefined ? idDoServidor : idLocal;
    if (id === undefined || id === "") {
      return null;
    }
    return { id, segredo };
  }

  /** Garante a configuração do servidor lida (ou a última conhecida) antes de usar os client IDs. */
  private async prepararServidor(): Promise<void> {
    if (this.dep.servidor?.disponivel()) {
      await this.dep.servidor.configuracao();
    }
  }

  private exigirCliente(definicao: DefinicaoDeIntegracao): { id: string; segredo: string | null } {
    const cliente = this.clienteDe(definicao);
    if (cliente === null) {
      throw new ErroDeIntegracao(
        "nao_configurada",
        `Integração não configurada: defina INTEGRACAO_${definicao.prefixoDoAmbiente}_CLIENT_ID no .env (${definicao.nome}).`,
      );
    }
    return cliente;
  }

  // ---- Conexão -----------------------------------------------------------

  /** Começa o login OAuth (PKCE). Popup: devolve a URL para a janela do app; navegador: abre o do sistema. */
  async iniciarConexao(id: IdDaIntegracao): Promise<ResultadoDoInicio> {
    const definicao = definicaoDe(id);
    await this.prepararServidor();
    const cliente = this.exigirCliente(definicao);
    // Um login novo substitui o anterior da mesma integração.
    for (const [estado, pendente] of this.pendentes) {
      if (pendente.id === id) {
        pendente.encerrar();
        this.pendentes.delete(estado);
      }
    }
    this.erros.delete(id);

    const estado = randomBytes(24).toString("base64url");
    const { verifier, challenge } = gerarPKCE();
    let redirectUri = this.dep.redirectDoPopup;
    // O redirect do servidor só vale quando o .env não define INTEGRACAO_REDIRECT_POPUP.
    const redirectDoServidor = this.dep.servidor?.emCache()?.redirectPopup;
    if (redirectDoServidor && !this.dep.ambiente.INTEGRACAO_REDIRECT_POPUP?.trim()) {
      redirectUri = redirectDoServidor;
    }
    let servidor: Server | null = null;

    if (definicao.modoDeLogin === "navegador") {
      servidor = createServer((requisicao, resposta) => {
        const url = new URL(requisicao.url ?? "/", "http://127.0.0.1");
        if (url.pathname !== "/retorno") {
          resposta.writeHead(404).end();
          return;
        }
        void this.concluir(url.toString(), estado)
          .then(() => resposta.writeHead(200, { "Content-Type": "text/html; charset=utf-8", Connection: "close" }).end(PAGINA_PRONTO("Pronto, pode voltar ao app", "A integração foi conectada.")))
          .catch((erro: unknown) => {
            const mensagem = erro instanceof Error ? erro.message : "Falha no login.";
            resposta.writeHead(400, { "Content-Type": "text/html; charset=utf-8", Connection: "close" }).end(PAGINA_PRONTO("Não foi possível conectar", mensagem.replace(/[<>&]/g, "")));
          });
      });
      await new Promise<void>((resolver, rejeitar) => {
        servidor?.once("error", rejeitar);
        servidor?.listen(0, "127.0.0.1", () => resolver());
      });
      redirectUri = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/retorno`;
    }

    const temporizador = setTimeout(() => {
      if (this.pendentes.delete(estado)) {
        this.erros.set(id, "O login demorou demais e foi cancelado.");
        servidor?.close();
        this.dep.aoMudar?.(id);
      }
    }, TEMPO_DO_LOGIN_MS);
    temporizador.unref();
    this.pendentes.set(estado, {
      id,
      verifier,
      redirectUri,
      modo: definicao.modoDeLogin,
      encerrar: () => {
        clearTimeout(temporizador);
        servidor?.close();
      },
    });

    const url = new URL(definicao.endpoints.autorizar);
    const parametros = url.searchParams;
    parametros.set("client_id", cliente.id);
    parametros.set("redirect_uri", redirectUri);
    parametros.set("response_type", "code");
    parametros.set("state", estado);
    if (definicao.escopos.length > 0) {
      const escopos = [...definicao.escopos];
      if (definicao.provedor === "google") {
        escopos.push("openid", "email");
      }
      parametros.set(definicao.endpoints.parametroDeEscopo, escopos.join(definicao.endpoints.separadorDeEscopos));
    }
    if (definicao.endpoints.pkce) {
      parametros.set("code_challenge", challenge);
      parametros.set("code_challenge_method", "S256");
    }
    for (const [chave, valor] of Object.entries(definicao.endpoints.extrasDaAutorizacao)) {
      parametros.set(chave, valor);
    }

    this.dep.aoMudar?.(id);
    if (definicao.modoDeLogin === "navegador") {
      await this.dep.abrirNavegador(url.toString());
    }
    return { modo: definicao.modoDeLogin, url: url.toString(), redirectUri };
  }

  /**
   * Termina o login com a URL de retorno completa (`?code=...&state=...`).
   * `estadoEsperado` só é passado pelo servidor de loopback; no popup o estado
   * da própria URL localiza o login pendente.
   */
  async concluir(urlDeRetorno: string, estadoEsperado?: string): Promise<EstadoDaIntegracao> {
    let url: URL;
    try {
      url = new URL(urlDeRetorno);
    } catch {
      throw new ErroDeIntegracao("dados_invalidos", "A URL de retorno é inválida.");
    }
    const estado = url.searchParams.get("state") ?? "";
    const pendente = this.pendentes.get(estado);
    if (pendente === undefined || (estadoEsperado !== undefined && estado !== estadoEsperado)) {
      throw new ErroDeIntegracao("dados_invalidos", "Login desconhecido ou expirado. Tente conectar de novo.");
    }
    this.pendentes.delete(estado);
    pendente.encerrar();
    const definicao = definicaoDe(pendente.id);
    try {
      const recusa = url.searchParams.get("error");
      if (recusa !== null) {
        throw new ErroDeIntegracao("falha_oauth", `O login foi recusado (${recusa}).`);
      }
      const codigo = url.searchParams.get("code");
      if (codigo === null) {
        throw new ErroDeIntegracao("falha_oauth", "O provedor não devolveu o código de autorização.");
      }
      await this.prepararServidor();
      const cliente = this.exigirCliente(definicao);
      const corpo: Record<string, string> = {
        grant_type: "authorization_code",
        code: codigo,
        redirect_uri: pendente.redirectUri,
      };
      // Vai sempre: o servidor de licenças exige o code_verifier no tipo "codigo" (e o ignora nos provedores
      // sem PKCE). No modo direto, ele só é enviado ao provedor quando há PKCE (ver pedirToken).
      corpo.code_verifier = pendente.verifier;
      const lido = await this.pedirToken(definicao, cliente, corpo);
      const credencial = this.paraCredencial(lido, null);
      let conta = lido.conta;
      // A conta é só informativa: o token já vale. Uma falha momentânea ganha uma nova tentativa.
      for (let tentativa = 1; tentativa <= 2; tentativa++) {
        try {
          conta = (await this.consultarConta(definicao, credencial.accessToken)) ?? conta;
          break;
        } catch {
          if (tentativa === 1) {
            await new Promise((resolver) => setTimeout(resolver, this.dep.pausaDaNovaTentativaMs ?? PAUSA_DA_NOVA_TENTATIVA_MS));
          }
        }
      }
      const anterior = this.dep.repositorio.buscar(definicao.id);
      await this.dep.repositorio.salvar({
        id: definicao.id,
        conta,
        conectadaEm: new Date(this.agora()).toISOString(),
        credencialCifrada: this.dep.cofre.cifrar(credencial),
        orquestradores: anterior?.orquestradores ?? [],
      });
      this.erros.delete(definicao.id);
    } catch (erro) {
      const mensagem = erro instanceof Error ? erro.message : "Falha no login.";
      this.erros.set(definicao.id, mensagem);
      this.dep.aoMudar?.(definicao.id);
      throw erro instanceof ErroDeIntegracao ? erro : new ErroDeIntegracao("falha_oauth", mensagem);
    }
    this.dep.aoMudar?.(definicao.id);
    return this.buscar(definicao.id);
  }

  /** Abandona o login pendente (fecha o loopback, limpa "conectando" e o erro). */
  cancelarConexao(id: IdDaIntegracao): EstadoDaIntegracao {
    definicaoDe(id);
    for (const [estado, pendente] of this.pendentes) {
      if (pendente.id === id) {
        pendente.encerrar();
        this.pendentes.delete(estado);
      }
    }
    this.erros.delete(id);
    this.dep.aoMudar?.(id);
    return this.buscar(id);
  }

  async desconectar(id: IdDaIntegracao): Promise<EstadoDaIntegracao> {
    definicaoDe(id);
    await this.dep.repositorio.remover(id);
    this.erros.delete(id);
    this.dep.aoMudar?.(id);
    return this.buscar(id);
  }

  /** Confere a conexão pedindo a conta ao provedor (renova o token se preciso). */
  async testar(id: IdDaIntegracao): Promise<{ conta: string | null }> {
    const definicao = definicaoDe(id);
    const token = await this.tokenValido(id);
    let conta: string | null;
    try {
      conta = await this.consultarConta(definicao, token);
    } catch (erro) {
      if (erro instanceof FalhaHttp && (erro.status === 401 || erro.status === 403)) {
        throw new ErroDeIntegracao(
          "falha_oauth",
          `${definicao.nome} recusou o token (HTTP ${erro.status}). Desconecte e conecte de novo para renovar o acesso.`,
        );
      }
      const mensagem = erro instanceof Error ? erro.message : "Falha ao testar.";
      throw new ErroDeIntegracao("falha_oauth", `A conexão com ${definicao.nome} não respondeu: ${mensagem}`);
    }
    const registro = this.dep.repositorio.buscar(id);
    if (conta !== null && registro !== null && registro.conta !== conta) {
      await this.dep.repositorio.salvar({ ...registro, conta });
      this.dep.aoMudar?.(id);
    }
    return { conta };
  }

  async ligar(id: IdDaIntegracao, orquestradorId: string, ligada: boolean): Promise<EstadoDaIntegracao> {
    definicaoDe(id);
    if (orquestradorId.trim() === "") {
      throw new ErroDeIntegracao("dados_invalidos", "Informe o orquestrador.");
    }
    const registro = this.dep.repositorio.buscar(id);
    if (registro === null) {
      throw new ErroDeIntegracao("nao_conectada", "Conecte a integração antes de ligá-la a um orquestrador.");
    }
    const outros = registro.orquestradores.filter((o) => o !== orquestradorId);
    registro.orquestradores = ligada ? [...outros, orquestradorId] : outros;
    await this.dep.repositorio.salvar(registro);
    this.dep.aoMudar?.(id);
    return this.buscar(id);
  }

  /** O orquestrador foi apagado: tira-o de todas as integrações. */
  async esquecerOrquestrador(orquestradorId: string): Promise<void> {
    for (const registro of this.dep.repositorio.todos()) {
      if (registro.orquestradores.includes(orquestradorId)) {
        registro.orquestradores = registro.orquestradores.filter((o) => o !== orquestradorId);
        await this.dep.repositorio.salvar(registro);
        this.dep.aoMudar?.(registro.id);
      }
    }
  }

  // ---- Token -------------------------------------------------------------

  /** O access token vigente (renova sozinho, se perto de expirar). Só para uso no backend. */
  async tokenValido(id: IdDaIntegracao): Promise<string> {
    const definicao = definicaoDe(id);
    const registro = this.dep.repositorio.buscar(id);
    if (registro === null) {
      throw new ErroDeIntegracao("nao_conectada", `${definicao.nome} não está conectado.`);
    }
    const credencial = this.dep.cofre.decifrar(registro.credencialCifrada);
    if (credencial === null) {
      throw new ErroDeIntegracao("nao_conectada", `Não foi possível ler a conexão com ${definicao.nome}. Conecte de novo.`);
    }
    if (credencial.expiraEm === null || credencial.expiraEm - FOLGA_DA_EXPIRACAO_MS > this.agora()) {
      return credencial.accessToken;
    }
    const emCurso = this.renovacoes.get(id);
    if (emCurso !== undefined) {
      return emCurso;
    }
    const renovacao = this.renovar(definicao, registro.conta, credencial).finally(() => this.renovacoes.delete(id));
    this.renovacoes.set(id, renovacao);
    return renovacao;
  }

  private async renovar(definicao: DefinicaoDeIntegracao, conta: string | null, atual: Credencial): Promise<string> {
    if (atual.refreshToken === null) {
      throw new ErroDeIntegracao("nao_conectada", `A conexão com ${definicao.nome} expirou. Conecte de novo.`);
    }
    let lido: TokenLido;
    try {
      await this.prepararServidor();
      const cliente = this.exigirCliente(definicao);
      lido = await this.pedirToken(definicao, cliente, { grant_type: "refresh_token", refresh_token: atual.refreshToken });
    } catch (erro) {
      if (erro instanceof ErroDeIntegracao && erro.motivo === "licenca_invalida") {
        this.erros.set(definicao.id, erro.message);
        this.dep.aoMudar?.(definicao.id);
        throw erro;
      }
      const mensagem = erro instanceof Error ? erro.message : "falha";
      this.erros.set(definicao.id, `Não foi possível renovar o acesso: ${mensagem}`);
      this.dep.aoMudar?.(definicao.id);
      throw new ErroDeIntegracao("nao_conectada", `A renovação do acesso a ${definicao.nome} falhou (${mensagem}). Conecte de novo.`);
    }
    const nova = this.paraCredencial(lido, atual.refreshToken);
    const registro = this.dep.repositorio.buscar(definicao.id);
    if (registro !== null) {
      await this.dep.repositorio.salvar({ ...registro, conta: registro.conta ?? conta, credencialCifrada: this.dep.cofre.cifrar(nova) });
    }
    this.erros.delete(definicao.id);
    return nova.accessToken;
  }

  private paraCredencial(lido: TokenLido, refreshAnterior: string | null): Credencial {
    return {
      accessToken: lido.accessToken,
      refreshToken: lido.refreshToken ?? refreshAnterior,
      expiraEm: lido.expiraEmSegundos === null ? null : this.agora() + lido.expiraEmSegundos * 1000,
    };
  }

  // ---- HTTP com os provedores -------------------------------------------

  private async pedirToken(
    definicao: DefinicaoDeIntegracao,
    cliente: { id: string; segredo: string | null },
    corpo: Record<string, string>,
  ): Promise<TokenLido> {
    const { endpoints } = definicao;
    if (this.usaServidor(definicao) && this.dep.servidor !== undefined) {
      const pedido: PedidoDeToken = { provedor: definicao.provedor, tipo: corpo.grant_type === "refresh_token" ? "renovacao" : "codigo" };
      for (const [de, para] of [["refresh_token", "refresh_token"], ["code", "code"], ["redirect_uri", "redirect_uri"], ["code_verifier", "code_verifier"]] as const) {
        const valor = corpo[de];
        if (valor !== undefined && valor !== "") pedido[para] = valor;
      }
      return this.dep.servidor.pedirToken(pedido);
    }
    const cabecalhos: Record<string, string> = { Accept: "application/json" };
    const campos = { ...corpo };
    if (!endpoints.pkce) delete campos.code_verifier;
    if (endpoints.autenticacaoDoCliente === "basic") {
      cabecalhos.Authorization = `Basic ${Buffer.from(`${cliente.id}:${cliente.segredo ?? ""}`).toString("base64")}`;
    } else {
      campos.client_id = cliente.id;
      if (cliente.segredo !== null) {
        campos.client_secret = cliente.segredo;
      }
    }
    let corpoDaRequisicao: string;
    if (endpoints.formatoDoCorpo === "json") {
      cabecalhos["Content-Type"] = "application/json";
      corpoDaRequisicao = JSON.stringify(campos);
    } else {
      cabecalhos["Content-Type"] = "application/x-www-form-urlencoded";
      corpoDaRequisicao = new URLSearchParams(campos).toString();
    }
    const resposta = await this.buscarNaRede(endpoints.token, { method: "POST", headers: cabecalhos, body: corpoDaRequisicao });
    let json: Record<string, unknown> = {};
    try {
      json = (await resposta.json()) as Record<string, unknown>;
    } catch {
      // Corpo não JSON: tratado abaixo.
    }
    if (!resposta.ok) {
      const detalhe = typeof json.error_description === "string" ? json.error_description : typeof json.error === "string" ? json.error : `HTTP ${resposta.status}`;
      throw new Error(detalhe);
    }
    return endpoints.lerToken(json);
  }

  private async consultarConta(definicao: DefinicaoDeIntegracao, token: string): Promise<string | null> {
    const { conta } = definicao.endpoints;
    const resposta = await this.buscarNaRede(conta.url, {
      method: definicao.provedor === "slack" ? "POST" : "GET",
      headers: { ...(conta.cabecalhos ?? {}), Authorization: `Bearer ${token}` },
    });
    if (!resposta.ok) {
      throw new FalhaHttp(resposta.status);
    }
    return conta.extrair((await resposta.json()) as Record<string, unknown>);
  }

  /** `fetch` com a falha de rede traduzida (host e causa real, em vez de "fetch failed"). */
  private async buscarNaRede(url: string, init: RequestInit): Promise<Response> {
    try {
      return await this.busca(url, init);
    } catch (erro) {
      throw new Error(descreverFalhaDeRede(erro, hostDe(url)), { cause: erro });
    }
  }
}
