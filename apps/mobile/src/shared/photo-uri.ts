export function displayablePhoto(uri: string | null | undefined): uri is string {
  return Boolean(uri && uri.startsWith('https://'));
}
