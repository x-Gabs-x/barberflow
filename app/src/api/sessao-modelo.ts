export type Perfil = 'dono' | 'parceiro' | 'recepcao';
export type SessaoPersistida = { token: string; refreshToken?: string; barbearia: string; perfil: Perfil; trocarSenha: boolean };
export type SessaoLida = Pick<SessaoPersistida, 'token' | 'barbearia'> & Partial<SessaoPersistida>;
export type EstadoSessao = { situacao: 'carregando' | 'autenticada' | 'desconectada' | 'erro';
  perfil: Perfil | null; barbearia: string | null; trocarSenha: boolean; mensagem?: string };
export const desconectada: EstadoSessao = { situacao: 'desconectada', perfil: null, barbearia: null, trocarSenha: false };
export function perfilValido(valor: unknown): valor is Perfil {
  return valor === 'dono' || valor === 'parceiro' || valor === 'recepcao';
}
export function rotaDoPerfil(perfil: Perfil) {
  if (perfil === 'dono') return '/dono/agenda';
  if (perfil === 'parceiro') return '/parceiro/agenda';
  return '/recepcao/atendimentos';
}
export function destinoSessao(estado: EstadoSessao) {
  if (estado.situacao !== 'autenticada' || !estado.perfil) return '/acesso/login';
  return estado.trocarSenha ? '/acesso/nova-senha' : rotaDoPerfil(estado.perfil);
}

type Dependencias = {
  armazenamento: { ler(): Promise<SessaoLida | null>; salvar(s: SessaoPersistida): Promise<void>; remover(): Promise<void> };
  definir: (sessao: SessaoPersistida | null) => void;
  verificar: () => Promise<{ perfil: unknown; trocar_senha: unknown; estabelecimento_id?: string }>;
  publicar: (estado: EstadoSessao) => void;
};

// Independente de React: uma geração cancela respostas antigas; uma fila ordena I/O local.
export function criarGerenciadorSessao(d: Dependencias) {
  let geracao = 0;
  let fila: Promise<unknown> = Promise.resolve();
  let atual: SessaoPersistida | null = null;
  let recuperacao: { versao: number; sessao: SessaoLida } | null = null;
  let limpezaPendente = false;
  function enfileirar<T>(acao: () => Promise<T>) {
    const resultado = fila.catch(() => undefined).then(acao);
    fila = resultado;
    return resultado;
  }
  function limparMemoria() { atual = null; d.definir(null); }

  async function sair() {
    const versao = ++geracao;
    limpezaPendente = true;
    limparMemoria(); d.publicar(desconectada);
    try {
      await enfileirar(() => d.armazenamento.remover());
      if (versao === geracao) limpezaPendente = false;
    } catch (e) {
      if (versao === geracao) d.publicar({ ...desconectada, situacao: 'erro', mensagem: 'Não foi possível apagar a sessão. Tente novamente para concluir a saída.' });
      throw e;
    }
  }
  async function instalar(sessao: SessaoPersistida, versao: number) {
    await enfileirar(async () => { if (versao === geracao) await d.armazenamento.salvar(sessao); });
    if (versao !== geracao) return;
    atual = sessao; d.definir(sessao);
    d.publicar({ situacao: 'autenticada', perfil: sessao.perfil, trocarSenha: sessao.trocarSenha, barbearia: sessao.barbearia });
  }
  async function entrar(token: string, barbearia: string, perfil: Perfil, trocarSenha = false, refreshToken?: string) {
    if (!token || !barbearia || !perfilValido(perfil)) throw new Error('Sessão inválida');
    const versao = ++geracao;
    limparMemoria();
    try {
      await instalar({ token, ...(refreshToken ? { refreshToken } : {}), barbearia, perfil, trocarSenha }, versao);
      if (versao === geracao) limpezaPendente = false;
    } catch (e) {
      if (versao === geracao) await sair().catch(() => undefined);
      throw e;
    }
  }
  async function recuperar() {
    if (limpezaPendente) { await sair().catch(() => undefined); return; }
    const versao = ++geracao;
    limparMemoria(); d.publicar({ ...desconectada, situacao: 'carregando' });
    try {
      const salva = await enfileirar(() => d.armazenamento.ler());
      if (versao !== geracao) return;
      if (!salva) { await sair(); return; }
      const pendente = { versao, sessao: salva };
      recuperacao = pendente;
      // Perfil/flag em disco não autorizam acesso: apenas /me pode validá-los.
      d.definir({ ...salva, perfil: salva.perfil ?? 'recepcao', trocarSenha: true });
      const usuario = await d.verificar();
      if (versao !== geracao) return;
      if (!perfilValido(usuario.perfil) || typeof usuario.trocar_senha !== 'boolean' ||
        (usuario.estabelecimento_id && usuario.estabelecimento_id !== salva.barbearia)) {
        await sair(); return;
      }
      const sessaoAtualizada = pendente.sessao;
      await instalar({ ...sessaoAtualizada, perfil: usuario.perfil, trocarSenha: usuario.trocar_senha }, versao);
    } catch (e) {
      if (versao !== geracao) return;
      const status = (e as { status?: number })?.status;
      if (status === 401 || status === 403) { await sair().catch(() => undefined); }
      else {
        limparMemoria();
        d.publicar({ ...desconectada, situacao: 'erro', mensagem: 'Não foi possível verificar a sessão. Confira a conexão e tente novamente.' });
      }
    } finally {
      if (recuperacao?.versao === versao) recuperacao = null;
    }
  }
  async function atualizarTokens(tokenAntigo: string, token: string, refreshToken: string) {
    const versao = geracao;
    const base = atual ?? (recuperacao?.versao === versao ? recuperacao.sessao : null);
    if (!base || base.token !== tokenAntigo || !token || !refreshToken) return false;
    const sessao: SessaoPersistida = { ...base, token, refreshToken,
      perfil: base.perfil ?? 'recepcao', trocarSenha: base.trocarSenha === true };
    if (atual === base) atual = sessao;
    if (recuperacao?.versao === versao && recuperacao.sessao === base) recuperacao.sessao = sessao;
    d.definir(sessao);
    await enfileirar(async () => { if (versao === geracao) await d.armazenamento.salvar(sessao); });
    return versao === geracao;
  }
  async function exigirTroca() {
    if (!atual) return;
    const versao = geracao;
    atual = { ...atual, trocarSenha: true };
    d.publicar({ situacao: 'autenticada', perfil: atual.perfil, barbearia: atual.barbearia, trocarSenha: true });
    const sessao = atual;
    try { await enfileirar(async () => { if (versao === geracao) await d.armazenamento.salvar(sessao); }); }
    catch { /* bloqueio em memória permanece; /me revalida ao reabrir */ }
  }
  return { entrar, sair, recuperar, atualizarTokens, exigirTroca, cancelar() { ++geracao; } };
}
