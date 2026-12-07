import { registerRootComponent } from 'expo';
import App from './src/App';
import { configureGateway } from './src/api/gateway';

configureGateway(process.env.EXPO_PUBLIC_GATEWAY_URL);

registerRootComponent(App);
