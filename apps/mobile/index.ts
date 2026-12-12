import { registerRootComponent } from 'expo';
import App from './src/application/App';
import { configureGateway } from './src/shared/api/gateway';

configureGateway(process.env.EXPO_PUBLIC_GATEWAY_URL);
registerRootComponent(App);
