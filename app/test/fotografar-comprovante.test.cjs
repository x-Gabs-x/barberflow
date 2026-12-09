const { test } = require('node:test');
const assert = require('node:assert/strict');
const carregar = require('./carregar-ts.cjs');

const JPEG_BASE64 = '/9j/2Q==';
function preparar(permissao = { granted: true, canAskAgain: true }, captura = { canceled: false, assets: [{ uri: 'camera://foto' }] }) {
  const chamadas = [];
  const modulo = carregar('src/utils/fotografarComprovante.ts', {
    'expo-image-picker': {
      requestCameraPermissionsAsync: async () => permissao,
      launchCameraAsync: async (opcoes) => { chamadas.push(opcoes); return captura; },
    },
    'expo-image-manipulator': {
      ImageManipulator: { manipulate: (uri, opcoes) => {
        chamadas.push({ uri, ...opcoes });
        return {
          renderAsync: async () => ({
            saveAsync: async (salvar) => {
              chamadas.push(salvar);
              return { uri: 'cache://comprovante.jpg', base64: JPEG_BASE64 };
            },
            release() { chamadas.push('imagem liberada'); },
          }),
          release() { chamadas.push('manipulador liberado'); },
        };
      } },
      SaveFormat: { JPEG: 'jpeg' },
    },
  });
  return { fotografarComprovante: modulo.fotografarComprovante, chamadas };
}

test('captura da câmera converte e valida um JPEG antes de devolvê-lo', async () => {
  const c = preparar();
  const foto = await c.fotografarComprovante();
  assert.equal(foto.uri, 'cache://comprovante.jpg');
  assert.equal(foto.arquivo.type, 'image/jpeg');
  assert.deepEqual([...new Uint8Array(await foto.arquivo.arrayBuffer())], [0xff, 0xd8, 0xff, 0xd9]);
  assert.ok(c.chamadas.includes('imagem liberada'));
  assert.ok(c.chamadas.includes('manipulador liberado'));
});

test('captura cancelada não cria arquivo', async () => {
  const c = preparar({ granted: true }, { canceled: true, assets: [] });
  assert.equal(await c.fotografarComprovante(), null);
});

test('permissão de câmera negada retorna orientação para o usuário', async () => {
  const c = preparar({ granted: false, canAskAgain: true });
  await assert.rejects(c.fotografarComprovante(), /Permita o acesso à câmera/);
  assert.equal(c.chamadas.length, 0);
});
