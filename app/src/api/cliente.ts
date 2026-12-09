import Constants from 'expo-constants';

function enderecoDaApi(): string {
  if (process.env.EXPO_PUBLIC_API_URL) return process.env.EXPO_PUBLIC_API_URL;
  const host = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
  return `http://${host}:3000`;
}

export const URL_API = enderecoDaApi();

type Sessao = {
  token: string | null;
  perfilDeTeste: string | null;
  barbearia: string | null;
};

const sessao: Sessao = { token: null, perfilDeTeste: null, barbearia: null };
let aoInvalidarSessao: (() => void) | null = null;
let aoExigirTroca: (() => void) | null = null;
let versaoSessao = 0;

export function capturarSessaoAtual() {
  const versao = versaoSessao;
  return () => versao === versaoSessao;
}

export function registrarTrocaObrigatoria(acao: (() => void) | null) { aoExigirTroca = acao; }

export function definirSessao(novos: Partial<Sessao>) {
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

async function chamar<T>(metodo: string, caminho: string, corpo?: unknown): Promise<T> {
  const cabecalhos: Record<string, string> = { 'Content-Type': 'application/json' };
  const tokenEnviado = sessao.token;
  const vigente = capturarSessaoAtual();
  if (tokenEnviado) cabecalhos.Authorization = `Bearer ${tokenEnviado}`;
  if (sessao.perfilDeTeste) cabecalhos['x-dev-perfil'] = sessao.perfilDeTeste;
  if (sessao.barbearia) cabecalhos['x-barbearia'] = sessao.barbearia;

  const resposta = await fetch(`${URL_API}${caminho}`, {
    method: metodo,
    headers: cabecalhos,
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });

  const dados = await resposta.json().catch(() => null);
  if (tokenEnviado && vigente() && resposta.status === 403 && dados?.erro === 'trocar_senha_obrigatoria') aoExigirTroca?.();

  if (!resposta.ok) {
    if (tokenEnviado && vigente() &&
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
  const tokenEnviado = sessao.token;
  const vigente = capturarSessaoAtual();
  if (tokenEnviado) cabecalhos.Authorization = `Bearer ${tokenEnviado}`;
  if (sessao.perfilDeTeste) cabecalhos['x-dev-perfil'] = sessao.perfilDeTeste;
  if (sessao.barbearia) cabecalhos['x-barbearia'] = sessao.barbearia;
  const resposta = await fetch(`${URL_API}/atendimentos/${encodeURIComponent(id)}/comprovante`, {
    method: 'POST', headers: cabecalhos, body: conteudo,
  });
  const dados = await resposta.json().catch(() => null);
  if (tokenEnviado && vigente() && resposta.status === 403 && dados?.erro === 'trocar_senha_obrigatoria') aoExigirTroca?.();
  if (tokenEnviado && vigente() &&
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
