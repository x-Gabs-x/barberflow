import Constants from 'expo-constants';

function enderecoDaApi(): string {
  if (process.env.EXPO_PUBLIC_API_URL) return process.env.EXPO_PUBLIC_API_URL;
  const host = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
  return `http://${host}:3000`;
}

export const URL_API = enderecoDaApi();

type Sessao = {
  token: string | null;
  refreshToken: string | null;
  perfilDeTeste: string | null;
  barbearia: string | null;
};

const sessao: Sessao = { token: null, refreshToken: null, perfilDeTeste: null, barbearia: null };
let aoInvalidarSessao: (() => void) | null = null;
let aoExigirTroca: (() => void) | null = null;
let aoAtualizarSessao: ((anterior: string, token: string, refreshToken: string) => Promise<boolean>) | null = null;
let versaoSessao = 0;
let renovacaoPendente: { token: string; refreshToken: string; promessa: Promise<number | null> } | null = null;

export function capturarSessaoAtual() {
  const versao = versaoSessao;
  return () => versao === versaoSessao;
}

export function registrarTrocaObrigatoria(acao: (() => void) | null) { aoExigirTroca = acao; }

export function registrarSessaoAtualizada(acao: typeof aoAtualizarSessao) { aoAtualizarSessao = acao; }

export function definirSessao(novos: Partial<Sessao>) {
  if (Object.prototype.hasOwnProperty.call(novos, 'token') && novos.token !== sessao.token &&
    !Object.prototype.hasOwnProperty.call(novos, 'refreshToken')) {
    sessao.refreshToken = null;
  }
  ++versaoSessao;
  Object.assign(sessao, novos);
}

export function registrarSessaoInvalida(acao: (() => void) | null) {
  aoInvalidarSessao = acao;
}

export type CampoComErro = { campo: string; mensagem: string };

export class ErroApi extends Error {
  status: number;
  codigo: string;
  campos: CampoComErro[];
  constructor(status: number, codigo: string, mensagem: string, campos: CampoComErro[] = []) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
    this.campos = campos;
  }
}

export function errosPorCampo(erro: unknown): Record<string, string> {
  const resultado: Record<string, string> = {};
  if (!(erro instanceof ErroApi)) return resultado;
  for (const { campo, mensagem } of erro.campos) {
    const chave = campo === '' ? 'geral' : campo;
    if (!resultado[chave]) resultado[chave] = mensagem;
  }
  return resultado;
}

function renovarSessao(tokenAnterior: string, refreshTokenAnterior: string, versaoAnterior: number): Promise<number | null> {
  if (renovacaoPendente?.token === tokenAnterior && renovacaoPendente.refreshToken === refreshTokenAnterior) {
    return renovacaoPendente.promessa;
  }
  if (versaoAnterior !== versaoSessao || sessao.token !== tokenAnterior || sessao.refreshToken !== refreshTokenAnterior) {
    return Promise.resolve(null);
  }
  const pendente = { token: tokenAnterior, refreshToken: refreshTokenAnterior, promessa: Promise.resolve(null) as Promise<number | null> };
  pendente.promessa = (async () => {
    const resposta = await fetch(`${URL_API}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshTokenAnterior }),
    });
    const dados = await resposta.json().catch(() => null);
    if (!resposta.ok) {
      if ([400, 401].includes(resposta.status)) return null;
      throw new ErroApi(resposta.status, dados?.erro ?? 'falha_renovacao',
        dados?.mensagem ?? 'Não foi possível renovar a sessão. Tente novamente.');
    }
    if (typeof dados?.token !== 'string' || !dados.token ||
      typeof dados?.refresh_token !== 'string' || !dados.refresh_token) {
      throw new ErroApi(502, 'resposta_renovacao_invalida', 'A API retornou uma renovação de sessão inválida.');
    }
    if (versaoAnterior !== versaoSessao || sessao.token !== tokenAnterior ||
      sessao.refreshToken !== refreshTokenAnterior) return null;
    const atualizada = aoAtualizarSessao
      ? await aoAtualizarSessao(tokenAnterior, dados.token, dados.refresh_token)
      : (definirSessao({ token: dados.token, refreshToken: dados.refresh_token }), true);
    return atualizada ? versaoSessao : null;
  })();
  renovacaoPendente = pendente;
  return pendente.promessa.finally(() => {
    if (renovacaoPendente === pendente) renovacaoPendente = null;
  });
}

async function requisitar(caminho: string, opcoes: { method: string; headers: Record<string, string>; body?: BodyInit }) {
  const tokenInicial = sessao.token;
  const refreshInicial = sessao.refreshToken;
  const versaoInicial = versaoSessao;
  let tokenEnviado = tokenInicial;
  let versaoResposta = versaoInicial;
  const cabecalhos = (token: string | null) => {
    const resultado = { ...opcoes.headers };
    if (token) resultado.Authorization = `Bearer ${token}`;
    if (sessao.perfilDeTeste) resultado['x-dev-perfil'] = sessao.perfilDeTeste;
    if (sessao.barbearia) resultado['x-barbearia'] = sessao.barbearia;
    return resultado;
  };
  const buscar = (token: string | null) => fetch(`${URL_API}${caminho}`, {
    ...opcoes, headers: cabecalhos(token),
  });
  let resposta = await buscar(tokenInicial);
  if (resposta.status === 401 && tokenInicial && refreshInicial && versaoInicial === versaoSessao) {
    const versaoRenovada = await renovarSessao(tokenInicial, refreshInicial, versaoInicial);
    if (versaoRenovada !== null && versaoRenovada === versaoSessao) {
      tokenEnviado = sessao.token;
      versaoResposta = versaoSessao;
      resposta = await buscar(tokenEnviado);
    }
  }
  return { resposta, tokenEnviado, vigente: () => versaoResposta === versaoSessao };
}

async function chamar<T>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
  const cabecalhos: Record<string, string> = { 'Content-Type': 'application/json' };
  const requisicao = await requisitar(caminho, {
    method: metodo,
    headers: cabecalhos,
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });

  const { resposta, tokenEnviado, vigente } = requisicao;
  const dados = await resposta.json().catch(() => null);
  if (tokenEnviado && vigente() && resposta.status === 403 && dados?.erro === 'trocar_senha_obrigatoria') aoExigirTroca?.();

  if (!resposta.ok) {
    if (!caminho.startsWith('/auth/') && vigente() &&
      (resposta.status === 401 || (resposta.status === 403 && ['sem_vinculo', 'barbearia_invalida'].includes(dados?.erro)))) {
      aoInvalidarSessao?.();
    }
    const campos: CampoComErro[] = Array.isArray(dados?.campos) ? dados.campos : [];
    throw new ErroApi(
      resposta.status,
      dados?.erro ?? 'desconhecido',
      dados?.mensagem ?? 'Algo deu errado.',
      campos
    );
  }
  return dados as T;
}

export const api = {
  get: <T>(caminho: string) => chamar<T>('GET', caminho),
  post: <T>(caminho: string, corpo?: unknown) => chamar<T>('POST', caminho, corpo),
  patch: <T>(caminho: string, corpo?: unknown) => chamar<T>('PATCH', caminho, corpo),
  delete: <T>(caminho: string) => chamar<T>('DELETE', caminho),
};
export async function enviarComprovante(id: string, arquivo: Blob, mime: string, revisao?: string) {
  const conteudo = new Uint8Array(await arquivo.arrayBuffer());
  const assinaturaValida = mime === 'image/jpeg'
    ? conteudo[0] === 0xff && conteudo[1] === 0xd8 && conteudo[2] === 0xff
    : mime === 'image/png'
      ? conteudo.length >= 8 && conteudo.subarray(0, 8).every((byte, indice) => byte === [137, 80, 78, 71, 13, 10, 26, 10][indice])
      : mime === 'application/pdf'
        ? conteudo[0] === 0x25 && conteudo[1] === 0x50 && conteudo[2] === 0x44 && conteudo[3] === 0x46 && conteudo[4] === 0x2d
        : false;
  if (!assinaturaValida) {
    throw new ErroApi(400, 'arquivo_invalido', 'O conteúdo do comprovante não corresponde ao formato selecionado.');
  }
  const cabecalhos: Record<string, string> = { 'Content-Type': mime };
  if (revisao) cabecalhos['x-atendimento-revisao'] = revisao;
  const requisicao = await requisitar(`/atendimentos/${encodeURIComponent(id)}/comprovante`, {
    method: 'POST', headers: cabecalhos, body: conteudo,
  });
  const { resposta, tokenEnviado, vigente } = requisicao;
  const dados = await resposta.json().catch(() => null);
  if (tokenEnviado && vigente() && resposta.status === 403 && dados?.erro === 'trocar_senha_obrigatoria') aoExigirTroca?.();
  if (vigente() &&
    (resposta.status === 401 || (resposta.status === 403 && ['sem_vinculo', 'barbearia_invalida'].includes(dados?.erro)))) {
    aoInvalidarSessao?.();
  }
  if (!resposta.ok) throw new ErroApi(resposta.status, dados?.erro ?? 'arquivo_invalido', dados?.mensagem ?? 'Não foi possível enviar o comprovante.');
  return dados as { comprovante_url: string | null; comprovante_anexado: boolean; revisao?: string };
}

// Identidade verificada pelo servidor, sem persistir ou expor o token do usuário.
export async function escopoRascunho() {
  const { token, barbearia, perfilDeTeste } = sessao;
  if ((!token || !barbearia) && !perfilDeTeste) return null;
  const me = await api.get<{ id: string; perfil: string }>('/me');
  if (token !== sessao.token || barbearia !== sessao.barbearia || perfilDeTeste !== sessao.perfilDeTeste) return null;
  if (!me.id || !['dono', 'parceiro'].includes(me.perfil)) return null;
  return { ambiente: URL_API, usuario: me.id, barbearia: barbearia || 'barbearia-de-teste', perfil: me.perfil,
    vigente: () => token === sessao.token && barbearia === sessao.barbearia && perfilDeTeste === sessao.perfilDeTeste };
}
