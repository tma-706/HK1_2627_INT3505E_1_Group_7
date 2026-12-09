import { existsSync, readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const mobile = new URL('../../../apps/mobile/', import.meta.url);
const fixture = new URL('../mobile-native-fixture.mjs', import.meta.url).href;
const expoRequire = createRequire(import.meta.url);
const expoPackage = pathToFileURL(expoRequire.resolve('expo/package.json'));
const expoFormData = new URL('./src/winter/FormData.ts', expoPackage).href;
const expoMultipart = new URL('./src/winter/fetch/convertFormData.ts', expoPackage).href;
const expoBlobUtils = new URL('./src/utils/blobUtils.ts', expoPackage).href;
const expoSources = new Set([expoFormData, expoMultipart, expoBlobUtils]);
const bridges = new Set(['expo-crypto', 'expo-file-system', 'expo-image-manipulator', 'expo/fetch']);
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.startsWith(mobile.href)) {
      if (bridges.has(specifier)) return nextResolve(fixture, context);
      if (specifier.startsWith('.') && existsSync(new URL(specifier + '.ts', context.parentURL))) {
        return nextResolve(new URL(specifier + '.ts', context.parentURL).href, context);
      }
    }
    if (context.parentURL === expoMultipart && specifier === '../../utils/blobUtils') return nextResolve(expoBlobUtils, context);
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if ((url.startsWith(mobile.href) && url.endsWith('.ts')) || expoSources.has(url)) {
      return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText };
    }
    return nextLoad(url, context);
  },
});
export const [gateway, drafts, profile, images, photoUri, native, expoForm, expoEncoder] =
  await Promise.all([
    ...['src/shared/api/gateway.ts', 'src/features/posts/found-post-api.ts', 'src/features/profile/profile-api.ts',
      'src/features/media/image-upload.ts', 'src/features/media/photo-uri.ts']
      .map(path => new URL(path, mobile).href),
    fixture, expoFormData, expoMultipart,
  ].map(url => import(url))).finally(() => hooks.deregister());
