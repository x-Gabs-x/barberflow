import { useState } from 'react';
import { View, Text, TextInput, StyleSheet, KeyboardTypeOptions, TextInputProps, Pressable } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { cores, raio } from '../theme';

type Props = {
  rotulo: string;
  valor: string;
  onChangeText: (t: string) => void;
  placeholder?: string;
  secureTextEntry?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: TextInputProps['autoCapitalize'];
  erro?: string;
  editavel?: boolean;
  maxLength?: number;
  onSubmitEditing?: TextInputProps['onSubmitEditing'];
  returnKeyType?: TextInputProps['returnKeyType'];
};

export default function Campo({ rotulo, valor, onChangeText, placeholder, secureTextEntry, keyboardType, autoCapitalize, erro, editavel = true, maxLength, onSubmitEditing, returnKeyType }: Props) {
  const [senhaVisivel, setSenhaVisivel] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={estilos.rotulo}>{rotulo}</Text>
      <View style={estilos.campoComAcao}>
        <TextInput
          editable={editavel}
          maxLength={maxLength}
          onSubmitEditing={onSubmitEditing}
          returnKeyType={returnKeyType}
          value={valor}
          onChangeText={onChangeText}
          placeholder={placeholder}
          secureTextEntry={secureTextEntry && !senhaVisivel}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize ?? 'none'}
          style={[estilos.campo, secureTextEntry && estilos.campoSenha, erro ? { borderColor: cores.erro } : null]}
        />
        {secureTextEntry ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={senhaVisivel ? 'Ocultar senha' : 'Mostrar senha'}
            onPress={() => setSenhaVisivel((visivel) => !visivel)}
            style={estilos.botaoVisibilidadeSenha}
            hitSlop={8}
          >
            <SymbolView
              name={senhaVisivel
                ? { ios: 'eye.slash', android: 'visibility_off', web: 'visibility_off' }
                : { ios: 'eye', android: 'visibility', web: 'visibility' }}
              size={20}
              tintColor={cores.textoSuave}
              aria-hidden
            />
          </Pressable>
        ) : null}
      </View>
      {erro ? <Text style={estilos.erro}>{erro}</Text> : null}
    </View>
  );
}

const estilos = StyleSheet.create({
  rotulo: { fontSize: 14, fontWeight: '500', color: cores.textoSuave },
  campo: {
    height: 48, borderWidth: 1, borderColor: cores.borda, borderRadius: raio.campo,
    paddingHorizontal: 14, fontSize: 16, color: cores.texto, backgroundColor: cores.branco,
  },
  campoComAcao: { position: 'relative', justifyContent: 'center' },
  campoSenha: { paddingRight: 48 },
  botaoVisibilidadeSenha: { position: 'absolute', right: 12, height: 44, width: 36, alignItems: 'center', justifyContent: 'center' },
  erro: { fontSize: 13, color: cores.erro },
});
