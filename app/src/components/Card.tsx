import { Platform, View, StyleSheet, ViewStyle } from 'react-native';
import { ReactNode } from 'react';
import { cores, raio } from '../theme';

export default function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[estilos.card, Platform.OS === 'web' && estilos.cardWeb, style]}>{children}</View>;
}

const estilos = StyleSheet.create({
  card: {
    backgroundColor: cores.branco, borderWidth: 1, borderColor: '#D9DEE6',
    borderRadius: raio.card, padding: 16, gap: 10,
  },
  cardWeb: {
    borderColor: '#D4DCE8', borderRadius: 18, padding: 20,
    shadowColor: '#15243A', shadowOpacity: 0.07, shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
  },
});
