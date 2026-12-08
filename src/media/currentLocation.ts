import * as Location from 'expo-location';
import type { GeoPoint } from '../domain/types';

/** A problem the member can fix (permission off, GPS off). The message is safe to show as is. */
export class LocationError extends Error {}

const TIMEOUT_MS = 15000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
}

/**
 * Asks for "while using the app" location permission (only now, when the member taps the button)
 * and returns where the phone is. Never asks for background location.
 */
export async function getCurrentPoint(): Promise<GeoPoint> {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== 'granted') {
    throw new LocationError(
      perm.canAskAgain === false
        ? 'Location permission is off. Turn it on for GIA Connect in your phone settings.'
        : 'Allow location to pin the exact spot.',
    );
  }
  let pos: Location.LocationObject | null = null;
  try {
    pos = await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), TIMEOUT_MS);
  } catch {
    pos = null;
  }
  // A fix taken in the last two minutes is close enough when a fresh one is slow (indoors, weak signal).
  if (!pos) pos = await Location.getLastKnownPositionAsync({ maxAge: 2 * 60 * 1000 }).catch(() => null);
  if (!pos) throw new LocationError('Could not find your location. Turn on GPS (Location) and try again, ideally outdoors.');
  const { latitude, longitude, accuracy } = pos.coords;
  return { lat: latitude, lng: longitude, accuracyM: accuracy == null ? null : Math.round(accuracy) };
}
