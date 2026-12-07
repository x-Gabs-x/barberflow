// Compila módulos de lógica em memória; não cria build nem precisa de dependências de teste.
const { readFileSync, existsSync } = require('node:fs');
const { resolve, dirname } = require('node:path');
const ts = require('typescript');
module.exports = function carregar(arquivo, mocks = {}, cache = new Map()) {
  arquivo = resolve(__dirname, '..', arquivo);
  if (cache.has(arquivo)) return cache.get(arquivo).exports;
  const modulo = { exports: {} }; cache.set(arquivo, modulo);
  const codigo = ts.transpileModule(readFileSync(arquivo, 'utf8'), {
    fileName: arquivo,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const importar = nome => {
    if (Object.hasOwn(mocks, nome)) return mocks[nome];
    if (nome.startsWith('.')) {
      const destino = resolve(dirname(arquivo), nome);
      return module.exports(existsSync(destino + '.ts') ? destino + '.ts' : destino + '.tsx', mocks, cache);
    }
    return require(nome);
  };
  new Function('require', 'module', 'exports', codigo)(importar, modulo, modulo.exports);
  return modulo.exports;
};
