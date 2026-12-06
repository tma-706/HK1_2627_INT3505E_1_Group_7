import { registerRootComponent } from 'expo';
import App from './App';
import { configureGateway } from './identity-api';

configureGateway(process.env.EXPO_PUBLIC_GATEWAY_URL);

registerRootComponent(App);
