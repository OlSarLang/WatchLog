import { img } from '../lib/tmdb';
import type { Provider } from '../lib/watch';

/** Small logo on a poster thumbnail, e.g. "On Netflix" among your own picked services. */
export function ServiceBadge({ provider }: { provider?: Provider }) {
  if (!provider) return null;
  return (
    <span className="service-badge" title={`On ${provider.provider_name}`}>
      {provider.logo_path ? (
        <img src={img(provider.logo_path, 'w92')} alt="" loading="lazy" />
      ) : (
        <span className="logo-fallback small">{provider.provider_name[0]}</span>
      )}
    </span>
  );
}
