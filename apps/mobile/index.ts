import { registerRootComponent } from 'expo';
import App from './App';
import { configureGateway, gatewayMode, registerLocalGateway } from './identity-api';
import { offlineFetch } from './offline/api';

configureGateway(process.env.EXPO_PUBLIC_TRANSPORT, process.env.EXPO_PUBLIC_GATEWAY_URL);
if (gatewayMode === 'offline') registerLocalGateway(offlineFetch);

registerRootComponent(App);
