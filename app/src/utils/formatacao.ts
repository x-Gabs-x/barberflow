export function digitos(texto: string) {
  return texto.replace(/\D/g, '');
}

export function formatarCpf(texto: string | null | undefined) {
  return digitos(texto ?? '').slice(0, 11)
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
}

export function formatarTelefone(texto: string | null | undefined) {
  const numero = digitos(texto ?? '').slice(0, 11);
  if (numero.length <= 2) return numero ? `(${numero}` : '';
  if (numero.length <= 10) {
    return numero.replace(/^(\d{2})(\d{0,4})(\d{0,4})$/, (_, ddd, inicio, fim) => `(${ddd}) ${inicio}${fim ? `-${fim}` : ''}`);
  }
  return numero.replace(/^(\d{2})(\d{0,5})(\d{0,4})$/, (_, ddd, inicio, fim) => `(${ddd}) ${inicio}${fim ? `-${fim}` : ''}`);
}

export function mascararCodigoEquipe(codigo: string) {
  return codigo.replace(/[A-Z0-9]/g, '•');
}
