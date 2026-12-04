export function displayablePhoto(uri: string | null | undefined): uri is string {
  return Boolean(uri && (uri.startsWith('file:///') || /^asset:\/demo-posts\/[a-z0-9-]+\.jpg$/.test(uri)));
}
