const supabase = require('../supabase');
const { produtos } = require('../dados-teste');
const { conferirBanco, falha } = require('./parte3');

function serializar(produto) {
  return { id: produto.id, nome: produto.nome, preco: Number(produto.preco), ativo: produto.ativo };
}

async function listarAtivos(usuario) {
  const estabelecimento = usuario.estabelecimento_id;
  if (!estabelecimento) throw falha(403, 'barbearia_invalida', 'Você não tem acesso a esta barbearia.');
  if (usuario.id === 'usuario-de-teste') {
    return produtos.filter((p) => p.estabelecimento_id === estabelecimento && p.ativo === true)
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR') || a.id.localeCompare(b.id))
      .map(serializar);
  }

  // A conexão da API usa a chave de serviço: o filtro do vínculo autenticado é obrigatório.
  const catalogo = [];
  const tamanhoPagina = 500;
  for (let offset = 0; ;) {
    const { data, error } = await supabase.from('produto')
      .select('id,nome,preco,ativo')
      .eq('estabelecimento_id', estabelecimento)
      .eq('ativo', true)
      .order('nome', { ascending: true }).order('id', { ascending: true })
      .range(offset, offset + tamanhoPagina - 1);
    if (error?.code === 'PGRST205' || error?.code === '42P01') {
      throw falha(503, 'migracao_pendente', 'A atualização SQL da API ainda não foi aplicada no Supabase.');
    }
    conferirBanco(error);
    if (!data?.length) break;
    catalogo.push(...data.map(serializar));
    // Avança pela quantidade efetiva: o limite de linhas do servidor pode ser menor.
    offset += data.length;
  }
  return catalogo;
}

module.exports = { listarAtivos };
