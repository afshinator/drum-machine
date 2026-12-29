import { Text, View } from 'react-native';
import { appStyles } from './src/ui/styles';

export default function App() {
  return (
    <View style={appStyles.screen} testID="app-screen">
      <Text accessibilityRole="header" style={appStyles.title}>
        Drum Machine
      </Text>
      <Text style={appStyles.subtitle}>Scaffold ready</Text>
    </View>
  );
}
