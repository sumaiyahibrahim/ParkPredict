const sameOrigin = import.meta.env.DEV || import.meta.env.VITE_LOCAL_GATEWAY === '1';

export function gatewayRoot() {
  const configured = import.meta.env.VITE_IOT_API_URL?.trim().replace(/\/+$/, '');
  if (sameOrigin && (!configured || /^https?:\/\/(localhost|127\.0\.0\.1):8000$/.test(configured)))
    return location.origin;
  return configured || '';
}

export function liveUrl() {
  const explicit = import.meta.env.VITE_IOT_WS_URL?.trim();
  if (
    explicit &&
    !(sameOrigin && /^ws:\/\/(localhost|127\.0\.0\.1):8000\/ws\/live$/.test(explicit))
  )
    return explicit;
  const root = gatewayRoot();
  return root ? root.replace(/^http/, 'ws') + '/ws/live' : '';
}
