import { useEffect, useMemo, useState } from 'react';
import { Image, type ImageProps } from 'react-native';
import { previewResource } from './preview-resource';

type Props = Omit<ImageProps, 'source'> & { uri: string; resourceKey?: string };

/** Keep an already loaded bitmap when polling rotates only the signed URL. */
export default function SignedPreviewImage({ resourceKey, ...props }: Props) {
  // Use an immutable image/job identity for opaque tokens such as /_media/preview.
  // Only the component key is stable; authenticated requests keep the full signed URL.
  return <LoadedPreview key={resourceKey ?? previewResource(props.uri)} {...props} />;
}

function LoadedPreview({ uri, onError, ...props }: Props) {
  const [requestUri, setRequestUri] = useState(uri);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    // A fresh signature can recover a failed/expired request. Never strip it from the request.
    if (failed && uri !== requestUri) {
      setFailed(false);
      setRequestUri(uri);
    }
  }, [failed, uri, requestUri]);
  const source = useMemo(() => ({ uri: requestUri }), [requestUri]);
  return <Image {...props} source={source} onError={event => {
    setFailed(true);
    if (requestUri === uri) onError?.(event);
  }} />;
}
