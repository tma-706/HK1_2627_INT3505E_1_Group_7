import { registerRootComponent } from 'expo';
import App from './App';
import { registerLocalGateway } from './identity-api';
import { offlineFetch } from './offline/api';

registerLocalGateway(offlineFetch);

registerRootComponent(App);
