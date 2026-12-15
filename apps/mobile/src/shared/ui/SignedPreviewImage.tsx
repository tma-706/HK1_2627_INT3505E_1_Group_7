import { useEffect, useMemo, useState } from 'react';
import { Image, type ImageProps } from 'react-native';
import { previewResource } from './preview-resource';

type Props = Omit<ImageProps, 'source'> & { uri: string };

/** Keep an already loaded bitmap when polling rotates only the signed URL. */
export default function SignedPreviewImage(props: Props) {
  return <LoadedPreview key={previewResource(props.uri)} {...props} />;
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
