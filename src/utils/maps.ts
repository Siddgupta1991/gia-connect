import { Linking } from 'react-native';
import type { GeoPoint } from '../domain/types';

/** A link that opens Google Maps (app or website) at the point, on Android, iOS and web. */
export function mapsUrl(g: GeoPoint): string {
  return `https://www.google.com/maps/search/?api=1&query=${g.lat},${g.lng}`;
}

export function openInMaps(g: GeoPoint): Promise<void> {
  return Linking.openURL(mapsUrl(g));
}

/** "within 12 m", or an empty string when the phone did not say. */
export function accuracyText(g: GeoPoint): string {
  if (g.accuracyM == null) return '';
  return g.accuracyM >= 1000 ? `within ${(g.accuracyM / 1000).toFixed(1)} km` : `within ${g.accuracyM} m`;
}
