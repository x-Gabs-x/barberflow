import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesDaBase64(base64: string) {
  const conteudo = base64.replace(/=+$/, '');
  const bytes = new Uint8Array(Math.floor(conteudo.length * 3 / 4));
  let buffer = 0;
  let bits = 0;
  let indiceByte = 0;
  for (const caractere of conteudo) {
    const valor = BASE64.indexOf(caractere);
    if (valor < 0) throw new Error('A câmera retornou uma imagem inválida.');
    buffer = (buffer << 6) | valor;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[indiceByte++] = (buffer >> bits) & 0xff;
    }
  }
  return bytes.slice(0, indiceByte);
}

export async function fotografarComprovante() {
  const permissao = await ImagePicker.requestCameraPermissionsAsync();
  if (!permissao.granted) {
    throw new Error(permissao.canAskAgain
      ? 'Permita o acesso à câmera para fotografar o comprovante.'
      : 'O acesso à câmera está bloqueado. Habilite-o nas configurações do dispositivo.');
  }
  const resultado = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 });
  if (resultado.canceled || !resultado.assets.length) return null;

  const foto = resultado.assets[0];
  const contexto = ImageManipulator.manipulate(foto.uri, { maxWidth: 2048, maxHeight: 2048 });
  try {
    const imagem = await contexto.renderAsync();
    try {
      const jpeg = await imagem.saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true });
      if (!jpeg.base64) throw new Error('Não foi possível converter a foto para JPEG.');
      const bytes = bytesDaBase64(jpeg.base64);
      if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
        throw new Error('A câmera não gerou um JPEG válido. Tente tirar a foto novamente.');
      }
      const arquivo = new Blob([bytes], { type: 'image/jpeg' });
      return { uri: jpeg.uri, nome: `comprovante-${Date.now()}.jpg`, arquivo };
    } finally {
      imagem.release();
    }
  } finally {
    contexto.release();
  }
}
