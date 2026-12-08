import { describe, expect, it } from 'vitest';
import * as E from '../src/domain/engine';
import { validateGeo } from '../src/domain/validation';
import { fromComplaint, toComplaint } from '../src/data/supabase/rows';
import { seedDb, testCtx } from './helpers';

const input = (geo?: E.NewComplaintInput['geo']): E.NewComplaintInput => ({
  category: 'water',
  subCategory: 'Pipe leakage',
  location: 'Sector C lane 4',
  description: 'Water is leaking from the main pipe',
  geo,
});

describe('GPS location on complaints', () => {
  it('is optional', () => {
    const c = E.createComplaint(seedDb(), testCtx(), 'u_member', input());
    expect(c.geo).toBeNull();
  });

  it('stores the point rounded to about 10 cm and whole metres', () => {
    const c = E.createComplaint(seedDb(), testCtx(), 'u_member', input({ lat: 23.25432198765, lng: 77.45123456789, accuracyM: 12.7 }));
    expect(c.geo).toEqual({ lat: 23.254322, lng: 77.451235, accuracyM: 13 });
  });

  it('accepts a point without accuracy', () => {
    const c = E.createComplaint(seedDb(), testCtx(), 'u_member', input({ lat: 23.2, lng: 77.4, accuracyM: null }));
    expect(c.geo).toEqual({ lat: 23.2, lng: 77.4, accuracyM: null });
  });

  it('rejects impossible or malformed points', () => {
    expect(validateGeo({ lat: 91, lng: 77, accuracyM: null })).toMatch(/GPS/);
    expect(validateGeo({ lat: 23, lng: -181, accuracyM: null })).toMatch(/GPS/);
    expect(validateGeo({ lat: Number.NaN, lng: 77, accuracyM: null })).toMatch(/GPS/);
    expect(validateGeo({ lat: '23', lng: 77, accuracyM: null })).toMatch(/GPS/);
    expect(validateGeo({ lat: 23, lng: 77, accuracyM: -5 })).toMatch(/GPS/);
    expect(() => E.createComplaint(seedDb(), testCtx(), 'u_member', input({ lat: 200, lng: 0, accuracyM: null }))).toThrow(/GPS/);
  });

  it('survives the trip to a database row and back', () => {
    const c = E.createComplaint(seedDb(), testCtx(), 'u_member', input({ lat: 23.25, lng: 77.45, accuracyM: 8 }));
    expect(toComplaint(fromComplaint(c)).geo).toEqual(c.geo);
  });
});
