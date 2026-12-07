const { randomInt } = require('node:crypto');
const supabase = require('../supabase');
const { falha, ehDemo, buscarVinculo } = require('./parte5');
const { situacaoSenhaTemporaria } = require('./senha-temporaria');
const { bloquearSenha, liberarSenha } = require('./seguranca-sessao');

// Redefinir senha pelo dono.
//
// O dono gera uma senha temporária para alguém da equipe (parceiro ou recepção) e
// passa essa senha pessoalmente. A pessoa entra com ela e é obrigada a criar uma
// senha nova na tela "Criar nova senha" (PATCH /me/senha), antes de usar o resto do app.
//
// Banco (migration Fase 2 / 22112026_fase2.sql):
//   usuario.trocar_senha                -> true enquanto a senha temporária não for trocada
//   usuario.senha_temporaria_expira_em  -> depois disso o login com a temporária é recusado
//   historico_senha                     -> quem redefiniu a senha de quem, e quando
//
// Contrato completo: api/docs/redefinir-senha.md

const VALIDADE_HORAS = 24;
const TAMANHO_SENHA = 10;

// Sem caracteres que se confundem ao ditar ou ler (0/O, 1/l/I).
const LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz';
const NUMEROS = '23456789';
const TODOS = LETRAS + NUMEROS;

const sortear = (alfabeto) => alfabeto[randomInt(alfabeto.length)];

// Atende à regra de senha do cadastro: 8 a 72 caracteres, ao menos uma letra e um número.
function gerarSenhaTemporaria(tamanho = TAMANHO_SENHA) {
  const caracteres = [sortear(LETRAS), sortear(NUMEROS)];
  while (caracteres.length < tamanho) caracteres.push(sortear(TODOS));
  for (let i = caracteres.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [caracteres[i], caracteres[j]] = [caracteres[j], caracteres[i]];
  }
  return caracteres.join('');
}

async function redefinirSenhaMembro(dono, vinculoId, { agora = new Date() } = {}) {
  const membro = await buscarVinculo(dono, vinculoId, 'ativo');
  if (membro.perfil === 'dono' || membro.usuario.id === dono.id) {
    throw falha(400, 'redefinicao_nao_permitida', 'A senha do dono não pode ser redefinida por aqui.');
  }

  const senhaTemporaria = gerarSenhaTemporaria();
  const expiraEm = new Date(agora.getTime() + VALIDADE_HORAS * 60 * 60 * 1000).toISOString();
  const resposta = {
    ok: true,
    usuario: { id: membro.usuario.id, nome_completo: membro.usuario.nome_completo },
    senha_temporaria: senhaTemporaria,
    expira_em: expiraEm,
  };

  if (ehDemo(dono)) return { ...resposta, demonstracao: true };

  let operacao;
  try { operacao = await bloquearSenha(supabase, membro.usuario.id); }
  catch (erro) { throw falha(erro.status || 503, erro.codigo || 'seguranca_indisponivel', erro.message); }
  try {
  // 1) Troca a senha no Supabase Auth. Se falhar, nada mudou e o dono pode tentar de novo.
  const auth = await supabase.auth.admin.updateUserById(membro.usuario.id, { password: senhaTemporaria });
  if (auth.error) {
    console.error('Redefinir senha / Auth:', { status: auth.error.status, code: auth.error.code });
    throw falha(502, 'falha_redefinir_senha', 'Não foi possível redefinir a senha agora. Tente novamente.');
  }

  // 2) Marca a troca obrigatória. Se falhar, a senha já mudou: o dono deve redefinir de novo.
  const marcacao = await supabase.from('usuario')
    .update({ trocar_senha: true, senha_temporaria_expira_em: expiraEm })
    .eq('id', membro.usuario.id)
    .select('id')
    .maybeSingle();
  if (marcacao.error || !marcacao.data) {
    console.error('Redefinir senha / usuario:', marcacao.error?.code);
    throw falha(500, 'falha_redefinir_senha',
      'A senha foi alterada, mas não consegui exigir a troca no próximo acesso. Redefina a senha de novo.');
  }

  // 3) Auditoria. Não desfaz a redefinição se falhar, mas fica no log do servidor.
  const historico = await supabase.from('historico_senha').insert({
    usuario_id: membro.usuario.id,
    redefinido_por: dono.id,
  });
  if (historico.error) console.error('Redefinir senha / historico_senha:', historico.error.code);

  return resposta;
  } finally {
    try { await liberarSenha(supabase, membro.usuario.id, operacao); }
    catch { throw falha(503, 'seguranca_indisponivel', 'A redefinição requer recuperação administrativa. Não entregue a senha antes de concluir a operação.'); }
  }
}

// Para a rota PATCH /me/senha (tela "Criar nova senha"): depois de trocar a senha no Auth,
// chame esta função para liberar o acesso ao resto do app.
async function limparSenhaTemporaria(usuarioId) {
  const { error } = await supabase.from('usuario')
    .update({ trocar_senha: false, senha_temporaria_expira_em: null })
    .eq('id', usuarioId);
  if (error) throw error;
}

module.exports = {
  VALIDADE_HORAS,
  gerarSenhaTemporaria,
  situacaoSenhaTemporaria,
  redefinirSenhaMembro,
  limparSenhaTemporaria,
};
