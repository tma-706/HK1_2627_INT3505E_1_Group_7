import { SafeAreaProvider } from 'react-native-safe-area-context';
import AppRouter from './AppRouter';
import Feed from '../features/discovery/Feed';
import GeoDevScreen from '../features/geo/GeoDevScreen';

export default function App() {
  return (
    <SafeAreaProvider>
      {__DEV__ && process.env.EXPO_PUBLIC_GEO_DEV === '1'
        ? <GeoDevScreen />
        : <AppRouter feed={actions => <Feed {...actions} />} />}
    </SafeAreaProvider>
  );
}
