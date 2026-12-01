import { SafeAreaProvider } from 'react-native-safe-area-context';
import RegistrationFlow from './RegistrationFlow';
import Feed from './Feed';
import GeoDevScreen from './geo/GeoDevScreen';

export default function App() {
  return (
    <SafeAreaProvider>
      {__DEV__ && process.env.EXPO_PUBLIC_GEO_DEV === '1'
        ? <GeoDevScreen />
        : <RegistrationFlow feed={actions => <Feed {...actions} />} />}
    </SafeAreaProvider>
  );
}
